/**
 * Writes a confirmed import into the user's data, and takes one back (pure;
 * Node-tested in tests/utils/imports/applyImport.test.ts). The store wraps
 * these with persistence, phase links and snapshots.
 *
 * Undo is by value: a record is only reverted while it still holds what the
 * import wrote, so anything the user changed since survives.
 */
import { shiftDateKey } from '../data/dateKeys.ts';
import { repairDayEntryIds, resolveEntryId } from '../food/entryIds.ts';
import { sortBodyFatEntries } from '../measurements/bodyFat.ts';
import {
  mergeSyncedHeartRateEntry,
  sortHeartRateEntries,
} from '../measurements/heartRate.ts';
import { sortWeightEntries } from '../measurements/weight.ts';
import { createSessionId } from '../sessions/sessionRecord.ts';
import type { DayMeals, FoodEntry } from '../../types/food.ts';
import type { ImportBatch, ImportWrite } from '../../types/imports.ts';
import type { DateKey, EntityId } from '../../types/primitives.ts';
import type {
  CardioSession,
  SessionBase,
  SessionDetails,
  SessionDraft,
  TrainingSession,
} from '../../types/sessions.ts';
import type { UserData } from '../../types/userData.ts';

interface Dated {
  date: DateKey;
}

/** Days whose snapshot an import or undo touches. */
export interface SnapshotDays {
  /** Gained or lost food or a workout, so they deserve a snapshot. */
  logged: Set<DateKey>;
  /** Only refreshed when they already have one. */
  affected: Set<DateKey>;
}

export interface PreparedSession<S extends SessionBase> {
  record: S;
  details: SessionDetails | null;
}

/** Sessions get their id first: their details are saved before anything else. */
export interface PreparedSessions {
  cardio: PreparedSession<CardioSession>[];
  training: PreparedSession<TrainingSession>[];
}

export const prepareSessions = (
  write: ImportWrite,
  now: number
): PreparedSessions => {
  const prepare = <S extends SessionBase>(
    prefix: string,
    sessions: { session: SessionDraft<S>; details: SessionDetails | null }[]
  ): PreparedSession<S>[] =>
    sessions.map(({ session, details }) => ({
      // `resolveImportWrite` sanitized the draft, so it is a whole session.
      record: {
        ...session,
        id: createSessionId(prefix, now),
        createdAt: now,
      } as unknown as S,
      details,
    }));
  return {
    cardio: prepare<CardioSession>('crd', write.cardio),
    training: prepare<TrainingSession>('trn', write.training),
  };
};

const replaceByDate = <Entry extends Dated>(
  entries: readonly Entry[] | null | undefined,
  replacements: ReadonlyMap<DateKey, Entry | null>
): Entry[] => [
  ...(entries ?? []).filter((entry) => !replacements.has(entry.date)),
  ...Array.from(replacements.values()).filter((entry) => entry !== null),
];

const byDate = <Entry extends Dated>(
  entries: readonly Entry[] | null | undefined
): Map<DateKey, Entry> =>
  new Map((entries ?? []).map((entry) => [entry.date, entry]));

const sortByDate = <Entry extends Dated>(entries: Entry[]): Entry[] =>
  entries.sort((a, b) => a.date.localeCompare(b.date));

const hasEntries = (day: DayMeals | null | undefined): boolean =>
  Object.values(day ?? {}).some((entries) => entries?.length > 0);

const withIds = (
  meals: Record<string, Omit<FoodEntry, 'id'>[]>,
  now: number
): DayMeals => {
  const takenIds = new Set<EntityId>();
  return Object.fromEntries(
    Object.entries(meals).map(([mealType, entries]) => [
      mealType,
      entries.map((entry) => {
        const id = resolveEntryId(null, takenIds, now);
        takenIds.add(id);
        return { ...entry, id };
      }),
    ])
  );
};

/** A session's burn reaches the next day too, through carried-over EPOC. */
const markSessionDays = (days: SnapshotDays, date: DateKey): void => {
  days.logged.add(date);
  const nextDay = shiftDateKey(date, 1);
  if (nextDay) {
    days.affected.add(nextDay);
  }
};

const createSnapshotDays = (): SnapshotDays => ({
  logged: new Set(),
  affected: new Set(),
});

export const applyImportWrite = (
  userData: UserData,
  write: ImportWrite,
  sessions: PreparedSessions,
  { id, now }: { id: string; now: number }
): { userData: UserData; batch: ImportBatch; days: SnapshotDays } => {
  const days = createSnapshotDays();
  const batch: ImportBatch = {
    id,
    createdAt: now,
    sourceLabel: write.sourceLabel,
    counts: {},
    weight: [],
    bodyFat: [],
    food: [],
    steps: [],
    heartRate: [],
    cardioIds: sessions.cardio.map(({ record }) => record.id),
    trainingIds: sessions.training.map(({ record }) => record.id),
    previousWeight: userData.weight,
    previousSnapshots: {},
  };
  const next: UserData = { ...userData };

  if (write.weight.length > 0) {
    const current = byDate(userData.weightEntries);
    write.weight.forEach(({ date, weight }) => {
      batch.weight.push({
        date,
        added: weight,
        previous: current.get(date)?.weight ?? null,
      });
    });
    next.weightEntries = sortWeightEntries(
      replaceByDate(userData.weightEntries, byDate(write.weight))
    );
    next.weight = next.weightEntries.at(-1)?.weight ?? userData.weight;
    batch.counts.weight = write.weight.length;
  }

  if (write.bodyFat.length > 0) {
    const current = byDate(userData.bodyFatEntries);
    write.bodyFat.forEach(({ date, bodyFat }) => {
      batch.bodyFat.push({
        date,
        added: bodyFat,
        previous: current.get(date)?.bodyFat ?? null,
      });
    });
    next.bodyFatEntries = sortBodyFatEntries(
      replaceByDate(userData.bodyFatEntries, byDate(write.bodyFat))
    );
    batch.counts.bodyFat = write.bodyFat.length;
  }

  if (write.food.length > 0) {
    const nutritionData = { ...userData.nutritionData };
    write.food.forEach(({ date, meals }) => {
      const previous = nutritionData[date];
      const added = withIds(meals, now);
      nutritionData[date] = added;
      batch.food.push({
        date,
        added,
        previous: hasEntries(previous) ? previous : null,
      });
      days.logged.add(date);
    });
    next.nutritionData = nutritionData;
    batch.counts.food = write.food.length;
  }

  if (write.steps.length > 0) {
    const current = byDate(userData.stepEntries);
    write.steps.forEach((added) => {
      batch.steps.push({
        date: added.date,
        added,
        previous: current.get(added.date) ?? null,
      });
      days.affected.add(added.date);
    });
    next.stepEntries = sortByDate(
      replaceByDate(userData.stepEntries, byDate(write.steps))
    );
    batch.counts.steps = write.steps.length;
  }

  if (write.heartRate.length > 0) {
    const entries = byDate(userData.heartRateEntries);
    write.heartRate.forEach((incoming) => {
      const previous = entries.get(incoming.date) ?? null;
      const added = mergeSyncedHeartRateEntry(previous, incoming, now);
      if (added && added !== previous) {
        entries.set(added.date, added);
        batch.heartRate.push({ date: added.date, added, previous });
        days.affected.add(added.date);
      }
    });
    if (batch.heartRate.length > 0) {
      next.heartRateEntries = sortHeartRateEntries(
        Array.from(entries.values())
      );
      batch.counts.heartRate = batch.heartRate.length;
    }
  }

  const sessionCount = sessions.cardio.length + sessions.training.length;
  if (sessionCount > 0) {
    next.cardioSessions = [
      ...(userData.cardioSessions ?? []),
      ...sessions.cardio.map(({ record }) => record),
    ];
    next.trainingSessions = [
      ...(userData.trainingSessions ?? []),
      ...sessions.training.map(({ record }) => record),
    ];
    [...sessions.cardio, ...sessions.training].forEach(({ record }) =>
      markSessionDays(days, record.date)
    );
    batch.counts.workouts = sessionCount;
  }

  return { userData: next, batch, days };
};

const isSameRecord = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** Dates whose value is still the imported one, with what to put back. */
const collectReverts = <Value, Entry extends Dated>(
  replaced: { date: DateKey; added: Value; previous: Value | null }[],
  current: ReadonlyMap<DateKey, Entry>,
  getValue: (entry: Entry) => Value,
  toEntry: (date: DateKey, value: Value) => Entry
): Map<DateKey, Entry | null> =>
  new Map(
    replaced
      .filter(({ date, added }) => {
        const entry = current.get(date);
        return entry !== undefined && isSameRecord(getValue(entry), added);
      })
      .map(({ date, previous }) => [
        date,
        previous === null ? null : toEntry(date, previous),
      ])
  );

/** The day without its untouched imported entries, or as it was before. */
const revertFoodDay = (
  day: DayMeals | undefined,
  added: DayMeals,
  previous: DayMeals | null
): DayMeals | null => {
  const importedById = new Map(
    Object.entries(added).flatMap(([mealType, entries]) =>
      entries.map((entry) => [entry.id, { mealType, entry }] as const)
    )
  );
  let removedCount = 0;
  const kept = Object.fromEntries(
    Object.entries(day ?? {})
      .map(([mealType, entries]): [string, FoodEntry[]] => [
        mealType,
        entries.filter((entry) => {
          const imported = importedById.get(entry.id);
          const isUntouched =
            imported?.mealType === mealType &&
            isSameRecord(imported.entry, entry);
          removedCount += isUntouched ? 1 : 0;
          return !isUntouched;
        }),
      ])
      .filter(([, entries]) => entries.length > 0)
  );
  if (!hasEntries(kept)) {
    return previous;
  }
  // None of the import is left: the day belongs to whatever replaced it.
  if (!previous || removedCount === 0) {
    return kept;
  }
  // Food the user added or edited since joins the day the import had replaced.
  const merged = { ...previous };
  Object.entries(kept).forEach(([mealType, entries]) => {
    merged[mealType] = [...(merged[mealType] ?? []), ...entries];
  });
  return repairDayEntryIds(merged);
};

export interface UndoResult {
  userData: UserData;
  days: SnapshotDays;
  /** Removed sessions that may still own a details record. */
  removedSessionIds: EntityId[];
  removedWeightDates: Set<DateKey>;
  removedBodyFatDates: Set<DateKey>;
}

export const revertImportBatch = (
  userData: UserData,
  batch: ImportBatch
): UndoResult => {
  const days = createSnapshotDays();
  const next: UserData = { ...userData };
  const removedDates = (reverts: ReadonlyMap<DateKey, unknown>) =>
    new Set(
      Array.from(reverts)
        .filter(([, entry]) => entry === null)
        .map(([date]) => date)
    );

  const weights = collectReverts(
    batch.weight,
    byDate(userData.weightEntries),
    (entry) => entry.weight,
    (date, weight) => ({ date, weight })
  );
  if (weights.size > 0) {
    next.weightEntries = sortWeightEntries(
      replaceByDate(userData.weightEntries, weights)
    );
    next.weight = next.weightEntries.at(-1)?.weight ?? batch.previousWeight;
  }

  const bodyFats = collectReverts(
    batch.bodyFat,
    byDate(userData.bodyFatEntries),
    (entry) => entry.bodyFat,
    (date, bodyFat) => ({ date, bodyFat })
  );
  if (bodyFats.size > 0) {
    next.bodyFatEntries = sortBodyFatEntries(
      replaceByDate(userData.bodyFatEntries, bodyFats)
    );
  }

  if (batch.food.length > 0) {
    const nutritionData = { ...userData.nutritionData };
    batch.food.forEach(({ date, added, previous }) => {
      const day = revertFoodDay(nutritionData[date], added, previous);
      if (day) {
        nutritionData[date] = day;
      } else {
        delete nutritionData[date];
      }
      days.logged.add(date);
    });
    next.nutritionData = nutritionData;
  }

  const steps = collectReverts(
    batch.steps,
    byDate(userData.stepEntries),
    (entry) => entry,
    (_date, entry) => entry
  );
  if (steps.size > 0) {
    next.stepEntries = sortByDate(replaceByDate(userData.stepEntries, steps));
    steps.forEach((_entry, date) => days.affected.add(date));
  }

  const heartRates = collectReverts(
    batch.heartRate,
    byDate(userData.heartRateEntries),
    (entry) => entry,
    (_date, entry) => entry
  );
  if (heartRates.size > 0) {
    next.heartRateEntries = sortHeartRateEntries(
      replaceByDate(userData.heartRateEntries, heartRates)
    );
    heartRates.forEach((_entry, date) => days.affected.add(date));
  }

  const importedIds = new Set([...batch.cardioIds, ...batch.trainingIds]);
  const removedSessionIds: EntityId[] = [];
  // An edited session (`updatedAt`) is the user's by now.
  const keepSession = (session: SessionBase): boolean => {
    if (!importedIds.has(session.id) || session.updatedAt != null) {
      return true;
    }
    removedSessionIds.push(session.id);
    markSessionDays(days, session.date);
    return false;
  };
  if (importedIds.size > 0) {
    next.cardioSessions = (userData.cardioSessions ?? []).filter(keepSession);
    next.trainingSessions = (userData.trainingSessions ?? []).filter(
      keepSession
    );
  }

  return {
    userData: next,
    days,
    removedSessionIds,
    removedWeightDates: removedDates(weights),
    removedBodyFatDates: removedDates(bodyFats),
  };
};
