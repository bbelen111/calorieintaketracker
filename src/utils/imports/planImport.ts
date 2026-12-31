/**
 * Compares what a source offers with what the user already has (pure;
 * Node-tested in tests/utils/imports/planImport.test.ts).
 *
 * The user's own records win: anything that would replace one is a `clash`,
 * off until they switch it on. Nothing here writes; `resolveImportWrite` turns
 * the confirmed items into what the store's `applyImportBatch` saves.
 */
import {
  normalizeFlightsClimbed,
  normalizeSyncedDistanceMeters,
} from '../../constants/activity/stepBurn.ts';
import { MEAL_TYPE_ORDER } from '../../constants/meal/mealTypes.ts';
import { normalizeNutrients } from '../../constants/nutrients/nutrients.ts';
import {
  getDateKeyDayDifference,
  getTodayDateKey,
  normalizeDateKey,
} from '../data/dateKeys.ts';
import { entriesOf } from '../data/typedObject.ts';
import {
  MAX_BODY_FAT_PERCENT,
  MIN_BODY_FAT_PERCENT,
  clampBodyFat,
} from '../measurements/bodyFat.ts';
import {
  mergeSyncedHeartRateEntry,
  normalizeHeartRateEntry,
} from '../measurements/heartRate.ts';
import {
  MAX_WEIGHT_KG,
  MIN_WEIGHT_KG,
  clampWeight,
} from '../measurements/weight.ts';
import { sanitizeCardioDraft } from '../sessions/cardioSessionDraft.ts';
import { getOverlapMs } from '../sessions/intervals.ts';
import {
  getSessionActiveSeconds,
  getSessionElapsedSeconds,
  resolveSessionTiming,
} from '../sessions/sessionTiming.ts';
import { sanitizeTrainingSession } from '../sessions/trainingSessionDraft.ts';
import type { DayMeals, FoodEntry } from '../../types/food.ts';
import type {
  FoodCandidate,
  ImportCandidates,
  ImportPlan,
  ImportPlanItem,
  ImportProblem,
  ImportStatus,
  ImportWrite,
  ImportedMeals,
  ReadingCandidate,
  StepCandidate,
  WorkoutCandidate,
} from '../../types/imports.ts';
import type { HeartRateEntry, StepEntry } from '../../types/measurements.ts';
import type { DateKey, Untrusted } from '../../types/primitives.ts';
import type {
  CardioTypeCatalog,
  Session,
  TimeWindow,
} from '../../types/sessions.ts';
import type { UserData } from '../../types/userData.ts';

/** Two readings this close are one reading, rounded differently. */
const SAME_WEIGHT_KG = 0.05;
const MAX_ENTRY_KCAL = 15_000;
const MAX_DAILY_STEPS = 200_000;
/** Share of the shorter workout that must overlap to be the same one. */
const SAME_WORKOUT_OVERLAP = 0.5;
/** Durations this close match when only the day is known. */
const SAME_DURATION_RATIO = 0.1;
/** Written by the health sync, so not something the user typed. */
const SYNCED_STEP_SOURCE = 'healthConnect';
const FALLBACK_MEAL_TYPE = 'other';

interface Reader {
  todayKey: DateKey;
  problems: ImportProblem[];
}

/** A real day that is not in the future, or `null` with a problem noted. */
const readDate = (
  value: unknown,
  kind: ImportProblem['kind'],
  { todayKey, problems }: Reader
): DateKey | null => {
  const dateKey = normalizeDateKey(value);
  if (!dateKey || getDateKeyDayDifference(dateKey, dateKey) === null) {
    problems.push({
      kind,
      label: String(value ?? '').trim() || 'No date',
      reason: "The date couldn't be read",
    });
    return null;
  }
  if (dateKey > todayKey) {
    problems.push({
      kind,
      label: dateKey,
      reason: 'The date is in the future',
    });
    return null;
  }
  return dateKey;
};

const groupBy = <Item, Key>(
  items: readonly Item[],
  getKey: (item: Item) => Key
): Map<Key, Item[]> => {
  const groups = new Map<Key, Item[]>();
  items.forEach((item) => {
    const key = getKey(item);
    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  });
  return groups;
};

/** Position of each source, the one with the most days first. */
const rankSourcesByDays = (
  records: readonly { date: DateKey; source?: string | null }[]
): Map<string, number> =>
  new Map(
    Array.from(
      groupBy(records, ({ source }) => source ?? ''),
      ([source, group]) => ({
        source,
        days: new Set(group.map(({ date }) => date)).size,
      })
    )
      .sort((a, b) => b.days - a.days)
      .map(({ source }, index) => [source, index])
  );

/**
 * One reading per day: the first of the day, from the source with the most
 * days. Mixing a scale with an app that copies it, or morning with evening
 * weigh-ins, would add noise the trend reads as real change.
 */
const pickDailyReadings = (
  readings: (ReadingCandidate & { date: DateKey })[]
): (ReadingCandidate & { date: DateKey })[] => {
  const rank = rankSourcesByDays(readings);

  return Array.from(
    groupBy(readings, (reading) => reading.date).values(),
    (group) =>
      group.reduce((best, reading) => {
        const byRank =
          (rank.get(reading.source ?? '') ?? 0) -
          (rank.get(best.source ?? '') ?? 0);
        const byTime = (reading.timeMs ?? 0) - (best.timeMs ?? 0);
        return byRank < 0 || (byRank === 0 && byTime < 0) ? reading : best;
      })
  );
};

const planReadings = (
  kind: 'weight' | 'bodyFat',
  candidates: ReadingCandidate[],
  currentByDate: Map<DateKey, number>,
  reader: Reader
): ImportPlanItem[] => {
  const [min, max, clamp, tolerance] =
    kind === 'weight'
      ? [MIN_WEIGHT_KG, MAX_WEIGHT_KG, clampWeight, SAME_WEIGHT_KG]
      : [MIN_BODY_FAT_PERCENT, MAX_BODY_FAT_PERCENT, clampBodyFat, 0.01];

  const readable = candidates.flatMap((candidate) => {
    const date = readDate(candidate.date, kind, reader);
    if (!date) {
      return [];
    }
    const value = Number(candidate.value);
    // Checked before clamping, which would turn a 500 kg typo into 210 kg.
    if (!(value >= min && value <= max)) {
      reader.problems.push({
        kind,
        label: date,
        reason: 'The value is outside the range the app accepts',
      });
      return [];
    }
    return [{ ...candidate, date, value: clamp(value) ?? value }];
  });

  return pickDailyReadings(readable).map(({ date, value }) => {
    const current = currentByDate.get(date) ?? null;
    const status: ImportStatus =
      current == null
        ? 'new'
        : Math.abs(current - value) < tolerance
          ? 'same'
          : 'clash';
    return {
      id: `${kind}:${date}`,
      kind,
      date,
      status,
      incoming: value,
      current,
    };
  });
};

const toAmount = (value: unknown): number => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0
    ? Math.round(amount * 10) / 10
    : 0;
};

const readFoodEntry = (
  candidate: FoodCandidate,
  dateKey: DateKey,
  { problems }: Reader
): Omit<FoodEntry, 'id'> | null => {
  const entry: Omit<FoodEntry, 'id'> & Partial<FoodCandidate> = {
    ...candidate,
  };
  delete entry.date;
  delete entry.mealType;
  delete entry.app;
  const name = String(entry.name ?? '').trim();
  const calories = Number(entry.calories);
  if (!(calories >= 0 && calories <= MAX_ENTRY_KCAL)) {
    problems.push({
      kind: 'food',
      label: name ? `${dateKey} · ${name}` : dateKey,
      reason: 'The calories are missing or impossible',
    });
    return null;
  }
  const protein = toAmount(entry.protein);
  const carbs = toAmount(entry.carbs);
  const fats = toAmount(entry.fats);
  const grams = Number(entry.grams);
  const { nutrients } = normalizeNutrients(entry, {
    parentTotals: { carbs, fats },
  });
  return {
    ...entry,
    ...nutrients,
    name: name || 'Imported food',
    grams: entry.grams != null && grams > 0 ? toAmount(grams) : null,
    calories: Math.round(calories),
    protein,
    carbs,
    fats,
  };
};

const listFoods = (
  day: DayMeals | ImportedMeals | null | undefined
): string[] =>
  Object.entries(day ?? {})
    .flatMap(([mealType, entries]) =>
      (Array.isArray(entries) ? entries : []).map(
        (entry) =>
          `${mealType}|${entry?.name}|${Math.round(Number(entry?.calories) || 0)}`
      )
    )
    .sort();

/**
 * Whole days. Food from two apps is mostly the same meals twice, so a day takes
 * one app: the one with the most days, until the user switches it.
 */
const planFood = (
  candidates: FoodCandidate[],
  userData: UserData,
  reader: Reader
): ImportPlanItem[] => {
  const foods = candidates.flatMap((candidate) => {
    const date = readDate(candidate.date, 'food', reader);
    const entry = date && readFoodEntry(candidate, date, reader);
    if (!entry) {
      return [];
    }
    const mealType = MEAL_TYPE_ORDER.includes(candidate.mealType)
      ? candidate.mealType
      : FALLBACK_MEAL_TYPE;
    return [{ date, mealType, entry, source: candidate.app ?? '' }];
  });
  const rank = rankSourcesByDays(foods);

  return Array.from(
    groupBy(foods, ({ date }) => date),
    ([date, group]): ImportPlanItem => {
      const apps = Array.from(
        groupBy(group, ({ source }) => source),
        ([name, entries]) => {
          const meals: ImportedMeals = {};
          entries.forEach(({ mealType, entry }) => {
            (meals[mealType] ??= []).push(entry);
          });
          return { name, meals };
        }
      ).sort((a, b) => (rank.get(a.name) ?? 0) - (rank.get(b.name) ?? 0));
      const current = userData.nutritionData?.[date] ?? null;
      const logged = listFoods(current).join('\n');
      const status: ImportStatus = !logged
        ? 'new'
        : apps.some(({ meals }) => listFoods(meals).join('\n') === logged)
          ? 'same'
          : 'clash';
      return {
        id: `food:${date}`,
        kind: 'food',
        date,
        status,
        incoming: apps[0]?.meals ?? {},
        current,
        app: apps[0]?.name || null,
        apps: apps.length > 1 ? apps : [],
      };
    }
  );
};

interface KnownWorkout {
  key: string | null;
  date: string;
  window: TimeWindow | null;
  seconds: number;
  label: string;
}

const isSameWorkout = (a: KnownWorkout, b: KnownWorkout): boolean => {
  if (a.window && b.window) {
    const shorter = Math.min(
      a.window.endMs - a.window.startMs,
      b.window.endMs - b.window.startMs
    );
    return (
      getOverlapMs([a.window], b.window.startMs, b.window.endMs) >=
      shorter * SAME_WORKOUT_OVERLAP
    );
  }
  // One side only knows the day: a similar length is the best evidence left.
  return (
    a.date === b.date &&
    Math.abs(a.seconds - b.seconds) <=
      Math.max(a.seconds, b.seconds) * SAME_DURATION_RATIO
  );
};

const toKnownSession = (session: Session): KnownWorkout => {
  // Sessions from older versions may lack the derived timestamps.
  const { startedAt, endedAt } = resolveSessionTiming(session);
  return {
    key: session.healthWorkoutId ?? null,
    date: session.date,
    window:
      startedAt != null && endedAt != null && endedAt > startedAt
        ? { startMs: startedAt, endMs: endedAt }
        : null,
    seconds: getSessionActiveSeconds(session),
    label: session.startTime
      ? `your ${session.startTime} session`
      : 'a session you logged that day',
  };
};

const planWorkouts = (
  candidates: WorkoutCandidate[],
  userData: UserData,
  reader: Reader
): ImportPlanItem[] => {
  const known = [
    ...(userData.cardioSessions ?? []),
    ...(userData.trainingSessions ?? []),
  ].map(toKnownSession);
  const knownKeys = new Set(known.map(({ key }) => key));

  return [...candidates]
    .sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
    .flatMap((candidate): ImportPlanItem[] => {
      const date = readDate(candidate.date, 'workouts', reader);
      if (!date) {
        return [];
      }
      const seconds = getSessionActiveSeconds(candidate.draft);
      if (seconds <= 0) {
        reader.problems.push({
          kind: 'workouts',
          label: `${date} · ${candidate.label}`,
          reason: 'It has no duration',
        });
        return [];
      }
      const { startMs } = candidate;
      const workout: KnownWorkout = {
        key: candidate.key,
        date,
        window:
          startMs == null
            ? null
            : {
                startMs,
                endMs:
                  startMs + getSessionElapsedSeconds(candidate.draft) * 1000,
              },
        seconds,
        label: `another ${candidate.label} in this import`,
      };
      const isImported = knownKeys.has(candidate.key);
      const match = known.find((other) => isSameWorkout(workout, other));
      if (!isImported) {
        known.push(workout);
        knownKeys.add(candidate.key);
      }
      return [
        {
          id: `workouts:${candidate.key}`,
          kind: 'workouts',
          date,
          status: isImported ? 'same' : match ? 'clash' : 'new',
          incoming: { ...candidate, date },
          current: isImported ? null : (match?.label ?? null),
        },
      ];
    });
};

const planSteps = (
  candidates: StepCandidate[],
  userData: UserData,
  reader: Reader
): ImportPlanItem[] => {
  const currentByDate = new Map(
    (userData.stepEntries ?? []).map((entry) => [entry.date, entry])
  );
  return candidates.flatMap((candidate): ImportPlanItem[] => {
    const date = readDate(candidate.date, 'steps', reader);
    // Today belongs to the live sync, which is still counting.
    if (!date || date === reader.todayKey) {
      return [];
    }
    const steps = Math.round(Number(candidate.steps));
    if (!(steps >= 0 && steps <= MAX_DAILY_STEPS)) {
      reader.problems.push({
        kind: 'steps',
        label: date,
        reason: 'The step count is impossible',
      });
      return [];
    }
    if (steps === 0) {
      return [];
    }
    const incoming: StepEntry = { date, steps, source: SYNCED_STEP_SOURCE };
    const distanceMeters = normalizeSyncedDistanceMeters(
      candidate.distanceMeters
    );
    const flightsClimbed = normalizeFlightsClimbed(candidate.flightsClimbed);
    if (distanceMeters != null) {
      incoming.distanceMeters = distanceMeters;
    }
    if (flightsClimbed) {
      incoming.flightsClimbed = flightsClimbed;
    }
    const current = currentByDate.get(date) ?? null;
    // A synced day the app was closed for is a partial count, not the user's
    // own entry, so the full day replaces it without asking. A synced day with
    // more steps is complete: the store only removed overlapping sources.
    const isSynced = current?.source === SYNCED_STEP_SOURCE;
    const isPartialSync = isSynced && current.steps < steps;
    return [
      {
        id: `steps:${date}`,
        kind: 'steps',
        date,
        status:
          !current || isPartialSync
            ? 'new'
            : isSynced || current.steps === steps
              ? 'same'
              : 'clash',
        incoming,
        current,
      },
    ];
  });
};

const planHeartRate = (
  candidates: Untrusted<HeartRateEntry>[],
  userData: UserData,
  reader: Reader,
  isFromFile: boolean
): ImportPlanItem[] => {
  const currentByDate = new Map(
    (userData.heartRateEntries ?? []).map((entry) => [entry.date, entry])
  );
  return candidates.flatMap((candidate): ImportPlanItem[] => {
    const date = readDate(candidate?.date, 'heartRate', reader);
    const incoming = date && normalizeHeartRateEntry(candidate);
    if (!incoming) {
      return [];
    }
    const current = currentByDate.get(date) ?? null;
    // The merge keeps a resting heart rate the user typed. Synced values follow
    // their own store, but another source only replaces them when asked.
    const merged = mergeSyncedHeartRateEntry(current, incoming);
    const isReplacing =
      isFromFile &&
      ((current?.restingHrMethod === 'device' &&
        merged?.restingHr !== current.restingHr) ||
        (current?.vo2Max != null && merged?.vo2Max !== current.vo2Max));
    return [
      {
        id: `heartRate:${date}`,
        kind: 'heartRate',
        date,
        status: merged === current ? 'same' : isReplacing ? 'clash' : 'new',
        incoming,
        current,
      },
    ];
  });
};

export const planImport = (
  candidates: ImportCandidates,
  userData: UserData,
  todayKey: DateKey = getTodayDateKey()
): ImportPlan => {
  const reader: Reader = {
    todayKey,
    problems: [...(candidates.problems ?? [])],
  };
  const items = [
    ...planReadings(
      'weight',
      candidates.weight ?? [],
      new Map(
        (userData.weightEntries ?? []).map(({ date, weight }) => [date, weight])
      ),
      reader
    ),
    ...planReadings(
      'bodyFat',
      candidates.bodyFat ?? [],
      new Map(
        (userData.bodyFatEntries ?? []).map(({ date, bodyFat }) => [
          date,
          bodyFat,
        ])
      ),
      reader
    ),
    ...planFood(candidates.food ?? [], userData, reader),
    ...planWorkouts(candidates.workouts ?? [], userData, reader),
    ...planSteps(candidates.steps ?? [], userData, reader),
    ...planHeartRate(
      candidates.heartRate ?? [],
      userData,
      reader,
      candidates.isFromFile ?? false
    ),
  ];
  return {
    sourceLabel: candidates.sourceLabel,
    items: items.sort((a, b) => a.date.localeCompare(b.date)),
    problems: reader.problems,
  };
};

/** What starts ticked: everything new that needs no decision. */
export const getDefaultSelection = (plan: ImportPlan): Set<string> =>
  new Set(
    plan.items.filter(({ status }) => status === 'new').map(({ id }) => id)
  );

/**
 * Takes the food of another app, for one day or for every day that app logged.
 * Whether a day is ticked or clashes does not depend on the app.
 */
export const chooseFoodApp = (
  plan: ImportPlan,
  app: string,
  itemId?: string
): ImportPlan => ({
  ...plan,
  items: plan.items.map((item) => {
    if (item.kind !== 'food' || (itemId && item.id !== itemId)) {
      return item;
    }
    const chosen = item.apps.find(({ name }) => name === app);
    return chosen ? { ...item, app, incoming: chosen.meals } : item;
  }),
});

/** Groups workouts the user must give a type, e.g. every "Padel" at once. */
export const getWorkoutTypeKey = ({ kind, label }: WorkoutCandidate): string =>
  `${kind}:${label}`;

export const createEmptyImportWrite = (sourceLabel: string): ImportWrite => ({
  sourceLabel,
  weight: [],
  bodyFat: [],
  food: [],
  cardio: [],
  training: [],
  steps: [],
  heartRate: [],
});

/**
 * The records to save for the ticked items. A workout whose type is still
 * undecided (`chosenTypes`, by `getWorkoutTypeKey`) is left out.
 */
export const resolveImportWrite = (
  plan: ImportPlan,
  selectedIds: ReadonlySet<string>,
  {
    chosenTypes = {},
    cardioTypes,
  }: {
    chosenTypes?: Record<string, string>;
    cardioTypes?: CardioTypeCatalog | null;
  } = {}
): ImportWrite => {
  const write = createEmptyImportWrite(plan.sourceLabel);
  plan.items.forEach((item) => {
    if (item.status === 'same' || !selectedIds.has(item.id)) {
      return;
    }
    const { date } = item;
    switch (item.kind) {
      case 'weight':
        write.weight.push({ date, weight: item.incoming });
        break;
      case 'bodyFat':
        write.bodyFat.push({ date, bodyFat: item.incoming });
        break;
      case 'food':
        write.food.push({ date, meals: item.incoming });
        break;
      case 'steps':
        write.steps.push(item.incoming);
        break;
      case 'heartRate':
        write.heartRate.push(item.incoming);
        break;
      case 'workouts': {
        const { incoming } = item;
        const type = incoming.type ?? chosenTypes[getWorkoutTypeKey(incoming)];
        if (!type) {
          break;
        }
        const draft = {
          ...incoming.draft,
          date,
          type,
          healthWorkoutId: incoming.key,
        };
        const details = incoming.details ?? null;
        if (incoming.kind === 'cardio') {
          const session = sanitizeCardioDraft(draft, cardioTypes);
          if (session) {
            write.cardio.push({ session, details });
          }
        } else {
          const session = sanitizeTrainingSession(draft);
          if (session) {
            write.training.push({ session, details });
          }
        }
        break;
      }
    }
  });
  return write;
};

export const countImportWrite = (write: ImportWrite): number =>
  entriesOf(write).reduce(
    (total, [, records]) =>
      total + (Array.isArray(records) ? records.length : 0),
    0
  );
