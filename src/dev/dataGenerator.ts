import { getWindowDateKeys, getTodayDateKey } from '../utils/data/dateKeys.ts';
import {
  minutesToSeconds,
  resolveSessionTiming,
} from '../utils/sessions/sessionTiming.ts';
import { cardioTypes } from '../constants/cardio/cardioTypes.ts';
import { createDevRng } from './rng.ts';
import { dateKeyToLocalEpochMs } from './dateUtils.ts';
import { entriesOf } from '../utils/data/typedObject.ts';
import type {
  DayMeals,
  FoodEntry,
  NutritionData,
  NutritionValues,
} from '../types/food.ts';
import type { RestingHrMethod, StepEntry } from '../types/measurements.ts';
import type { DateKey, EntityId } from '../types/primitives.ts';
import type {
  CardioSession,
  Intensity,
  TrainingSession,
} from '../types/sessions.ts';
import type { HistoryData, UserData } from '../types/userData.ts';

/** Form fields hold text until `normalizeBulkOptions` reads them. */
type NumberInput = number | string;

interface BulkGroupInput {
  enabled?: boolean;
  count?: NumberInput;
}

export interface BulkOptionsInput {
  seed?: string;
  days?: NumberInput;
  steps?: BulkGroupInput & {
    minSteps?: NumberInput;
    maxSteps?: NumberInput;
    source?: string;
    includeMetrics?: boolean;
  };
  cardio?: BulkGroupInput & {
    types?: string[];
    minDuration?: NumberInput;
    maxDuration?: NumberInput;
    heartRateEffort?: boolean;
  };
  training?: BulkGroupInput & {
    types?: string[];
    minHours?: NumberInput;
    maxHours?: NumberInput;
    heartRateEffort?: boolean;
  };
  food?: { enabled?: boolean; perDay?: NumberInput };
  weight?: BulkGroupInput & {
    trendKgPerWeek?: NumberInput;
    noiseKg?: NumberInput;
  };
  bodyFat?: BulkGroupInput & {
    trendPercentPerWeek?: NumberInput;
    noisePercent?: NumberInput;
  };
  heartRate?: BulkGroupInput;
}
export type BulkOptions = ReturnType<typeof normalizeBulkOptions>;

/** The history a run adds; a dataset that was off is absent. */
export type DevAdditions = Partial<HistoryData>;

export interface BulkStats {
  days: number;
  steps: number;
  cardio: number;
  training: number;
  foodEntries: number;
  weight: number;
  bodyFat: number;
  heartRate: number;
  totalEntries: number;
  endDateKey?: string;
}

interface BulkRequest {
  endDateKey?: string;
  currentUserData?: Partial<UserData>;
  options?: BulkOptionsInput;
  nowMs?: number;
}

interface SyntheticFood {
  id: string;
  name: string;
  per100g: { [Key in keyof NutritionValues]: number };
}

interface SyntheticFoodRequest {
  food: SyntheticFood;
  grams: number;
  id: EntityId;
  timestamp: number;
}

type DevRng = ReturnType<typeof createDevRng>;

interface SessionRequest<Options> {
  rng: DevRng;
  dateKey: DateKey;
  type: string;
  id: EntityId;
  options: Options;
}

interface QuickSessionRequest {
  dateKey?: DateKey;
  type?: string;
  intensity?: Intensity;
  effortType?: string;
  averageHeartRate?: unknown;
}

interface QuickFoodRequest {
  dateKey?: string;
  foodIndex?: number;
  mealType?: string;
  grams?: number;
}

export const MAX_BULK_DAYS = 3650;
export const MAX_BULK_FOOD_ENTRIES = 50000;
export const MAX_BULK_SESSIONS = 5000;

export const QUICK_CARDIO_TYPES = [
  'treadmill_walk',
  'treadmill_jog',
  'treadmill_run',
  'bike_stationary',
  'bike_outdoor',
  'elliptical',
  'rowing',
  'walking_outdoor',
  'stairmaster',
  'hiking_daypack',
];

export const MEAL_TYPE_KEYS = [
  'breakfast',
  'morning_snack',
  'lunch',
  'afternoon_snack',
  'dinner',
  'evening_snack',
];

// Synthetic but realistic per-100g foods so generated meals have honest macros
// and micro nutrients without loading the SQLite catalog.
export const SYNTHETIC_FOODS: SyntheticFood[] = [
  {
    id: 'dev_food_oats',
    name: 'Rolled Oats',
    per100g: {
      calories: 389,
      protein: 16.9,
      carbs: 66.3,
      fats: 6.9,
      fiber: 10.6,
      sodium: 2,
      saturatedFats: 1.2,
      sugars: 1,
    },
  },
  {
    id: 'dev_food_chicken',
    name: 'Chicken Breast',
    per100g: {
      calories: 165,
      protein: 31,
      carbs: 0,
      fats: 3.6,
      fiber: 0,
      sodium: 74,
      saturatedFats: 1,
      sugars: 0,
    },
  },
  {
    id: 'dev_food_rice',
    name: 'White Rice (Cooked)',
    per100g: {
      calories: 130,
      protein: 2.7,
      carbs: 28.2,
      fats: 0.3,
      fiber: 0.4,
      sodium: 1,
      saturatedFats: 0.1,
      sugars: 0.1,
    },
  },
  {
    id: 'dev_food_banana',
    name: 'Banana',
    per100g: {
      calories: 89,
      protein: 1.1,
      carbs: 22.8,
      fats: 0.3,
      fiber: 2.6,
      sodium: 1,
      saturatedFats: 0.1,
      sugars: 12.2,
    },
  },
  {
    id: 'dev_food_yogurt',
    name: 'Greek Yogurt',
    per100g: {
      calories: 97,
      protein: 9,
      carbs: 3.6,
      fats: 5,
      fiber: 0,
      sodium: 36,
      saturatedFats: 3.2,
      sugars: 3,
    },
  },
  {
    id: 'dev_food_egg',
    name: 'Whole Egg',
    per100g: {
      calories: 143,
      protein: 12.6,
      carbs: 0.7,
      fats: 9.5,
      fiber: 0,
      sodium: 142,
      saturatedFats: 3.1,
      sugars: 0.4,
    },
  },
  {
    id: 'dev_food_olive_oil',
    name: 'Olive Oil',
    per100g: {
      calories: 884,
      protein: 0,
      carbs: 0,
      fats: 100,
      fiber: 0,
      sodium: 2,
      saturatedFats: 13.8,
      sugars: 0,
    },
  },
  {
    id: 'dev_food_broccoli',
    name: 'Broccoli',
    per100g: {
      calories: 34,
      protein: 2.8,
      carbs: 6.6,
      fats: 0.4,
      fiber: 2.6,
      sodium: 33,
      saturatedFats: 0.1,
      sugars: 1.7,
    },
  },
  {
    id: 'dev_food_salmon',
    name: 'Salmon Fillet',
    per100g: {
      calories: 208,
      protein: 20,
      carbs: 0,
      fats: 13,
      fiber: 0,
      sodium: 59,
      saturatedFats: 3.1,
      sugars: 0,
    },
  },
  {
    id: 'dev_food_almonds',
    name: 'Almonds',
    per100g: {
      calories: 579,
      protein: 21.2,
      carbs: 21.6,
      fats: 49.9,
      fiber: 12.5,
      sodium: 1,
      saturatedFats: 3.8,
      sugars: 4.4,
    },
  },
  {
    id: 'dev_food_bread',
    name: 'Whole Wheat Bread',
    per100g: {
      calories: 247,
      protein: 13,
      carbs: 41,
      fats: 3.4,
      fiber: 6,
      sodium: 400,
      saturatedFats: 0.7,
      sugars: 6,
    },
  },
  {
    id: 'dev_food_milk',
    name: 'Milk',
    per100g: {
      calories: 61,
      protein: 3.2,
      carbs: 4.8,
      fats: 3.3,
      fiber: 0,
      sodium: 43,
      saturatedFats: 1.9,
      sugars: 5.1,
    },
  },
];

const MEAL_HOURS: Record<string, number> = {
  breakfast: 8,
  morning_snack: 10,
  lunch: 12,
  afternoon_snack: 15,
  dinner: 19,
  evening_snack: 21,
};

const clampNumber = (
  value: unknown,
  min: number,
  max: number,
  fallback: number
) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(Math.max(numeric, min), max);
};

const clampInt = (value: unknown, min: number, max: number, fallback: number) =>
  Math.round(clampNumber(value, min, max, fallback));

const roundTo = (value: number, decimals = 1) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const sortByDate = <T extends { date?: string }>(entries: T[]) =>
  [...entries].sort((left, right) =>
    String(left?.date ?? '').localeCompare(String(right?.date ?? ''))
  );

/** Normalize caller-supplied bulk options into bounded, safe values. */
export const normalizeBulkOptions = (
  raw: BulkOptionsInput = {},
  currentUserData: Partial<UserData> = {}
) => {
  const source = raw && typeof raw === 'object' ? raw : {};
  const days = clampInt(source.days, 1, MAX_BULK_DAYS, 28);
  const steps = source.steps ?? {};
  const cardio = source.cardio ?? {};
  const training = source.training ?? {};
  const food = source.food ?? {};
  const weight = source.weight ?? {};
  const bodyFat = source.bodyFat ?? {};
  const heartRate = source.heartRate ?? {};

  const trainingCatalogKeys = Object.keys(
    currentUserData?.trainingType ?? {}
  ).filter(Boolean);
  const trainingTypes = Array.isArray(training.types)
    ? training.types.filter((key) => typeof key === 'string' && key.trim())
    : trainingCatalogKeys;
  const cardioKeys = Array.isArray(cardio.types)
    ? cardio.types.filter((key) => Boolean(cardioTypes[key]))
    : QUICK_CARDIO_TYPES.filter((key) => Boolean(cardioTypes[key]));

  const minSteps = clampInt(steps.minSteps, 0, 100000, 4000);
  const maxSteps = Math.max(
    minSteps,
    clampInt(steps.maxSteps, 0, 100000, 12000)
  );
  const minDuration = clampInt(cardio.minDuration, 5, 600, 20);
  const maxDuration = Math.max(
    minDuration,
    clampInt(cardio.maxDuration, 5, 600, 60)
  );
  const minHours = clampNumber(training.minHours, 0.25, 8, 0.75);
  const maxHours = Math.max(
    minHours,
    clampNumber(training.maxHours, 0.25, 8, 2)
  );
  const perDayLimit = Math.max(
    1,
    Math.min(5000, Math.floor(MAX_BULK_FOOD_ENTRIES / days))
  );

  return {
    seed: String(source.seed ?? 'dev-seed').slice(0, 80) || 'dev-seed',
    days,
    steps: {
      enabled: Boolean(steps.enabled),
      count: clampInt(steps.count, 0, days, days),
      minSteps,
      maxSteps,
      source: steps.source === 'manual' ? 'manual' : 'healthConnect',
      includeMetrics: steps.includeMetrics !== false,
    },
    cardio: {
      enabled: Boolean(cardio.enabled),
      count: clampInt(cardio.count, 0, MAX_BULK_SESSIONS, 10),
      types: cardioKeys.length ? cardioKeys : QUICK_CARDIO_TYPES.slice(0, 6),
      minDuration,
      maxDuration,
      heartRateEffort: Boolean(cardio.heartRateEffort),
    },
    training: {
      enabled: Boolean(training.enabled),
      count: clampInt(training.count, 0, MAX_BULK_SESSIONS, 10),
      types: trainingTypes.length ? trainingTypes : ['trainingtype_1'],
      minHours,
      maxHours,
      heartRateEffort: Boolean(training.heartRateEffort),
    },
    food: {
      enabled: Boolean(food.enabled),
      perDay: clampInt(food.perDay, 0, perDayLimit, Math.min(3, perDayLimit)),
    },
    weight: {
      enabled: Boolean(weight.enabled),
      count: clampInt(weight.count, 0, days, Math.min(days, 15)),
      trendKgPerWeek: clampNumber(weight.trendKgPerWeek, -5, 5, -0.4),
      noiseKg: clampNumber(weight.noiseKg, 0, 10, 0.15),
    },
    bodyFat: {
      enabled: Boolean(bodyFat.enabled),
      count: clampInt(bodyFat.count, 0, days, Math.min(days, 8)),
      trendPercentPerWeek: clampNumber(
        bodyFat.trendPercentPerWeek,
        -5,
        5,
        -0.1
      ),
      noisePercent: clampNumber(bodyFat.noisePercent, 0, 10, 0.12),
    },
    heartRate: {
      enabled: Boolean(heartRate.enabled),
      count: clampInt(heartRate.count, 0, days, Math.min(days, 20)),
    },
  };
};

const getMaxNumericId = (values: EntityId[] = []) => {
  let max = 0;
  values.forEach((value) => {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > max) {
      max = numeric;
    }
  });
  return max;
};

const collectExistingIds = (
  currentUserData: Partial<UserData> = {},
  nowMs = Date.now()
) => {
  const sessionIds = [
    ...(currentUserData.cardioSessions ?? []).map((session) => session?.id),
    ...(currentUserData.trainingSessions ?? []).map((session) => session?.id),
  ];
  const nutritionIds: EntityId[] = [];
  const nutritionData = currentUserData.nutritionData ?? {};
  Object.values(nutritionData).forEach((meals) => {
    if (!meals || typeof meals !== 'object') return;
    Object.values(meals).forEach((entries) => {
      if (!Array.isArray(entries)) return;
      entries.forEach((entry) => nutritionIds.push(entry?.id));
    });
  });
  return {
    sessionIdStart: Math.max(nowMs, getMaxNumericId(sessionIds)) + 1,
    foodIdStart: Math.max(nowMs, getMaxNumericId(nutritionIds)) + 1,
  };
};

const createIdGenerator = (start: number) => {
  let next = start;
  return () => {
    const id = next;
    next += 1;
    return id;
  };
};

const buildSyntheticFoodEntry = ({
  food,
  grams,
  id,
  timestamp,
}: SyntheticFoodRequest): FoodEntry => {
  const factor = grams / 100;
  const per100g = food.per100g;
  return {
    id,
    foodId: food.id,
    name: food.name,
    grams,
    calories: Math.round(per100g.calories * factor),
    protein: roundTo(per100g.protein * factor, 1),
    carbs: roundTo(per100g.carbs * factor, 1),
    fats: roundTo(per100g.fats * factor, 1),
    fiber: roundTo(per100g.fiber * factor, 1),
    sodium: Math.round(per100g.sodium * factor),
    saturatedFats: roundTo(per100g.saturatedFats * factor, 1),
    sugars: roundTo(per100g.sugars * factor, 1),
    timestamp,
  };
};

const randomTimeOfDay = (rng: DevRng) => {
  const hour = rng.int(6, 20);
  const minute = rng.pick([0, 15, 30, 45]);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

const buildCardioSession = ({
  rng,
  dateKey,
  type,
  id,
  options,
}: SessionRequest<BulkOptions['cardio']>) => {
  const duration = Math.max(
    5,
    Math.round(rng.int(options.minDuration, options.maxDuration) / 5) * 5
  );
  const startTime = randomTimeOfDay(rng);
  const timing = resolveSessionTiming({
    date: dateKey,
    startTime,
    activeDurationSeconds: minutesToSeconds(duration),
  });
  const effortType =
    options.heartRateEffort && rng.chance(0.25) ? 'heartRate' : 'intensity';
  const intensity = rng.pick<Intensity>(['light', 'moderate', 'vigorous']);
  const session: CardioSession = {
    id,
    date: dateKey,
    type,
    ...timing,
    intensity,
    effortType,
    stepOverlapEnabled: Boolean(cardioTypes[type]?.ambulatory),
  };
  if (effortType === 'heartRate') {
    session.averageHeartRate = rng.int(95, 165);
  }
  return session;
};

const buildTrainingSession = ({
  rng,
  dateKey,
  type,
  id,
  options,
}: SessionRequest<BulkOptions['training']>) => {
  const hours = roundTo(rng.float(options.minHours, options.maxHours), 2);
  const duration = Math.max(15, Math.round(hours * 60));
  const startTime = randomTimeOfDay(rng);
  const timing = resolveSessionTiming({
    date: dateKey,
    startTime,
    activeDurationSeconds: minutesToSeconds(duration),
  });
  const effortType =
    options.heartRateEffort && rng.chance(0.25) ? 'heartRate' : 'intensity';
  const intensity = rng.pick<Intensity>(['light', 'moderate', 'vigorous']);
  const session: TrainingSession = {
    id,
    date: dateKey,
    type,
    ...timing,
    intensity,
    effortType,
  };
  if (effortType === 'heartRate') {
    session.averageHeartRate = rng.int(90, 160);
  }
  return session;
};

/**
 * Deterministic bulk generator. Returns partial history additions plus counts
 * and the dates whose snapshots should be rebuilt after applying.
 */
export const generateBulkAdditions = ({
  endDateKey,
  currentUserData = {},
  options: rawOptions = {},
  nowMs = Date.now(),
}: BulkRequest = {}) => {
  const options = normalizeBulkOptions(rawOptions, currentUserData);
  const dates = getWindowDateKeys(endDateKey, options.days);
  const additions: DevAdditions = {};
  const affectedDateSet = new Set<DateKey>();
  const stats: BulkStats = {
    days: dates.length,
    steps: 0,
    cardio: 0,
    training: 0,
    foodEntries: 0,
    weight: 0,
    bodyFat: 0,
    heartRate: 0,
    totalEntries: 0,
  };
  if (!dates.length) {
    return { additions, affectedDates: [], stats };
  }

  const rng = createDevRng(options.seed);
  const { sessionIdStart, foodIdStart } = collectExistingIds(
    currentUserData,
    nowMs
  );
  const nextSessionId = createIdGenerator(sessionIdStart);
  const nextFoodId = createIdGenerator(foodIdStart);
  const lastDateKey = dates[dates.length - 1];

  if (options.steps.enabled && options.steps.count > 0) {
    const chosen = rng.shuffle(dates).slice(0, options.steps.count).sort();
    additions.stepEntries = chosen.map((date) => {
      const steps = rng.int(options.steps.minSteps, options.steps.maxSteps);
      const entry: StepEntry = {
        date,
        steps,
        source: options.steps.source,
      };
      if (options.steps.includeMetrics) {
        entry.distanceMeters = Math.round(steps * rng.float(0.55, 0.72));
        entry.flightsClimbed = Math.max(1, Math.round(steps / 2400));
      }
      affectedDateSet.add(date);
      stats.steps += 1;
      return entry;
    });
  }

  if (options.cardio.enabled && options.cardio.count > 0) {
    additions.cardioSessions = Array.from(
      { length: options.cardio.count },
      () => {
        const date = rng.pick(dates);
        const type = rng.pick(options.cardio.types);
        const session = buildCardioSession({
          rng,
          dateKey: date,
          type,
          id: nextSessionId(),
          options: options.cardio,
        });
        affectedDateSet.add(date);
        stats.cardio += 1;
        return session;
      }
    );
  }

  if (options.training.enabled && options.training.count > 0) {
    additions.trainingSessions = Array.from(
      { length: options.training.count },
      () => {
        const date = rng.pick(dates);
        const type = rng.pick(options.training.types);
        const session = buildTrainingSession({
          rng,
          dateKey: date,
          type,
          id: nextSessionId(),
          options: options.training,
        });
        affectedDateSet.add(date);
        stats.training += 1;
        return session;
      }
    );
  }

  if (options.food.enabled && options.food.perDay > 0) {
    const nutritionData: NutritionData = {};
    dates.forEach((date) => {
      const meals: DayMeals = {};
      for (let index = 0; index < options.food.perDay; index += 1) {
        const food = rng.pick(SYNTHETIC_FOODS);
        const mealType = rng.pick(MEAL_TYPE_KEYS);
        const grams = rng.int(40, 320);
        const baseHour = MEAL_HOURS[mealType] ?? 12;
        const timestamp = dateKeyToLocalEpochMs(
          date,
          baseHour,
          rng.int(0, 55),
          rng.int(0, 59)
        );
        if (timestamp === null) continue;
        const entry = buildSyntheticFoodEntry({
          food,
          grams,
          id: nextFoodId(),
          timestamp,
        });
        if (!meals[mealType]) meals[mealType] = [];
        meals[mealType].push(entry);
        stats.foodEntries += 1;
      }
      if (Object.keys(meals).length > 0) {
        nutritionData[date] = meals;
        affectedDateSet.add(date);
      }
    });
    additions.nutritionData = nutritionData;
  }

  if (options.weight.enabled && options.weight.count > 0) {
    const chosen = rng.shuffle(dates).slice(0, options.weight.count).sort();
    const baseline = clampNumber(currentUserData.weight, 30, 210, 74);
    additions.weightEntries = chosen.map((date) => {
      const dayIndex = dates.indexOf(date);
      const weeksFromEnd = (dayIndex - (dates.length - 1)) / 7;
      const raw =
        baseline +
        options.weight.trendKgPerWeek * weeksFromEnd +
        rng.float(-options.weight.noiseKg, options.weight.noiseKg);
      stats.weight += 1;
      return {
        date,
        weight: roundTo(clampNumber(raw, 30, 210, baseline), 2),
      };
    });
  }

  if (options.bodyFat.enabled && options.bodyFat.count > 0) {
    const chosen = rng.shuffle(dates).slice(0, options.bodyFat.count).sort();
    const existingBodyFat = Array.isArray(currentUserData.bodyFatEntries)
      ? [...currentUserData.bodyFatEntries]
          .filter((entry) => Number.isFinite(Number(entry?.bodyFat)))
          .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      : [];
    const baseline = clampNumber(
      existingBodyFat.length
        ? existingBodyFat[existingBodyFat.length - 1].bodyFat
        : 22,
      3,
      70,
      22
    );
    additions.bodyFatEntries = chosen.map((date) => {
      const dayIndex = dates.indexOf(date);
      const weeksFromEnd = (dayIndex - (dates.length - 1)) / 7;
      const raw =
        baseline +
        options.bodyFat.trendPercentPerWeek * weeksFromEnd +
        rng.float(-options.bodyFat.noisePercent, options.bodyFat.noisePercent);
      stats.bodyFat += 1;
      return {
        date,
        bodyFat: roundTo(clampNumber(raw, 3, 70, baseline), 1),
      };
    });
  }

  if (options.heartRate.enabled && options.heartRate.count > 0) {
    const chosen = rng.shuffle(dates).slice(0, options.heartRate.count).sort();
    const now = nowMs;
    additions.heartRateEntries = chosen.map((date) => {
      const restingHr = rng.int(48, 70);
      const avgHr = restingHr + rng.int(18, 40);
      const minHr = Math.max(30, restingHr - rng.int(2, 6));
      const maxHr = Math.min(190, avgHr + rng.int(25, 60));
      stats.heartRate += 1;
      return {
        date,
        restingHr,
        restingHrMethod: rng.pick<RestingHrMethod>([
          'device',
          'device',
          'estimated',
        ]),
        avgHr,
        minHr,
        maxHr,
        wakingAvgHr: restingHr + rng.int(8, 20),
        vo2Max: rng.chance(0.7) ? rng.int(36, 55) : null,
        updatedAt: now,
      };
    });
  }

  stats.totalEntries =
    stats.steps +
    stats.cardio +
    stats.training +
    stats.foodEntries +
    stats.weight +
    stats.bodyFat +
    stats.heartRate;
  // Keep endDateKey referenced for clarity when stats are inspected.
  stats.endDateKey = lastDateKey;

  return {
    additions,
    affectedDates: Array.from(affectedDateSet).sort(),
    stats,
  };
};

/** Merge generated additions onto existing data without dropping existing rows. */
export const mergeDevAdditions = (
  currentData: Partial<UserData> = {},
  additions: DevAdditions = {}
) => {
  const next = { ...currentData };

  const mergeByDate = (
    field:
      'stepEntries' | 'weightEntries' | 'bodyFatEntries' | 'heartRateEntries'
  ) => {
    const incoming = additions[field];
    if (!Array.isArray(incoming) || incoming.length === 0) return;
    const existing: { date: string }[] = Array.isArray(currentData[field])
      ? currentData[field]
      : [];
    const byDate = new Map<string, { date: string }>();
    existing.forEach((entry) => {
      if (entry?.date) byDate.set(String(entry.date), entry);
    });
    incoming.forEach((entry) => {
      if (entry?.date) byDate.set(String(entry.date), entry);
    });
    (next as Record<string, unknown>)[field] = sortByDate(
      Array.from(byDate.values())
    );
  };

  mergeByDate('stepEntries');
  mergeByDate('weightEntries');
  mergeByDate('bodyFatEntries');
  mergeByDate('heartRateEntries');

  if (
    additions.nutritionData &&
    Object.keys(additions.nutritionData).length > 0
  ) {
    const mergedNutrition: NutritionData = {
      ...(currentData.nutritionData ?? {}),
    };
    entriesOf(additions.nutritionData).forEach(([date, meals]) => {
      const existingDay = mergedNutrition[date] ?? {};
      const nextDay = { ...existingDay };
      Object.entries(meals).forEach(([mealType, entries]) => {
        nextDay[mealType] = [
          ...(Array.isArray(existingDay[mealType])
            ? existingDay[mealType]
            : []),
          ...entries,
        ];
      });
      mergedNutrition[date] = nextDay;
    });
    next.nutritionData = mergedNutrition;
  }

  if (Array.isArray(additions.cardioSessions)) {
    next.cardioSessions = [
      ...(Array.isArray(currentData.cardioSessions)
        ? currentData.cardioSessions
        : []),
      ...additions.cardioSessions,
    ];
  }

  if (Array.isArray(additions.trainingSessions)) {
    next.trainingSessions = [
      ...(Array.isArray(currentData.trainingSessions)
        ? currentData.trainingSessions
        : []),
      ...additions.trainingSessions,
    ];
  }

  return next;
};

/** Quick-add builders used by the Developer page's today controls. */
export const buildQuickCardioSession = ({
  dateKey = getTodayDateKey(),
  type = 'treadmill_walk',
  durationMinutes = 30,
  intensity = 'moderate',
  effortType = 'intensity',
  averageHeartRate = null,
}: QuickSessionRequest & { durationMinutes?: number } = {}) => {
  const resolvedType = cardioTypes[type] ? type : 'treadmill_walk';
  const duration = Math.max(1, Math.round(Number(durationMinutes) || 30));
  const startTime = '12:00';
  const timing = resolveSessionTiming({
    date: dateKey,
    startTime,
    activeDurationSeconds: minutesToSeconds(duration),
  });
  const session: Omit<CardioSession, 'id'> = {
    date: dateKey,
    type: resolvedType,
    ...timing,
    intensity,
    effortType: effortType === 'heartRate' ? 'heartRate' : 'intensity',
    stepOverlapEnabled: Boolean(cardioTypes[resolvedType]?.ambulatory),
  };
  if (session.effortType === 'heartRate') {
    session.averageHeartRate = clampInt(averageHeartRate, 60, 220, 130);
  }
  return session;
};

export const buildQuickTrainingSession = ({
  dateKey = getTodayDateKey(),
  type = 'trainingtype_1',
  durationHours = 1.5,
  intensity = 'moderate',
  effortType = 'intensity',
  averageHeartRate = null,
}: QuickSessionRequest & { durationHours?: number } = {}) => {
  const hours = clampNumber(durationHours, 0.25, 8, 1.5);
  const duration = Math.max(15, Math.round(hours * 60));
  const startTime = '12:00';
  const timing = resolveSessionTiming({
    date: dateKey,
    startTime,
    activeDurationSeconds: minutesToSeconds(duration),
  });
  const session: Omit<TrainingSession, 'id'> = {
    date: dateKey,
    type,
    ...timing,
    intensity,
    effortType: effortType === 'heartRate' ? 'heartRate' : 'intensity',
  };
  if (session.effortType === 'heartRate') {
    session.averageHeartRate = clampInt(averageHeartRate, 60, 220, 130);
  }
  return session;
};

export const buildQuickFoodEntry = ({
  dateKey,
  foodIndex = 0,
  mealType = 'lunch',
  grams = 150,
}: QuickFoodRequest = {}) => {
  const safeIndex =
    ((Math.floor(Number(foodIndex) || 0) % SYNTHETIC_FOODS.length) +
      SYNTHETIC_FOODS.length) %
    SYNTHETIC_FOODS.length;
  const food = SYNTHETIC_FOODS[safeIndex];
  const safeMeal = MEAL_TYPE_KEYS.includes(mealType) ? mealType : 'lunch';
  const safeGrams = clampInt(grams, 1, 5000, 150);
  const timestamp =
    dateKeyToLocalEpochMs(
      dateKey,
      MEAL_HOURS[safeMeal] ?? 12,
      new Date().getMinutes(),
      0
    ) ?? Date.now();
  return {
    mealType: safeMeal,
    entry: buildSyntheticFoodEntry({
      food,
      grams: safeGrams,
      id: Date.now(),
      timestamp,
    }),
  };
};
