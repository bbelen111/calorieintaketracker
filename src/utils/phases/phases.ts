import { MEAL_TYPE_ORDER } from '../../constants/meal/mealTypes.ts';
import {
  formatDateKeyUtc,
  getDateKeyDayDifference,
  getTodayDateKey,
} from '../data/dateKeys.ts';
import {
  getRestingHrSeries,
  resolveRestingHrTrendFamily,
  sortHeartRateEntries,
} from '../measurements/heartRate.ts';
import {
  NUTRIENT_KEYS,
  accumulateNutrientTotals,
  computeNutrientCoverage,
} from '../../constants/nutrients/nutrients.ts';
import type {
  FoodEntry,
  MicroValues,
  NutrientKey,
  NutritionData,
  NutritionValues,
} from '../../types/food.ts';
import type { HeartRateEntry, WeightEntry } from '../../types/measurements.ts';
import type { PhaseDailyLog, PhaseView } from '../../types/phases.ts';
import type { DateKey } from '../../types/primitives.ts';

interface NutrientCoverage {
  knownCount: number;
  untrackedCount: number;
  hasUntracked: boolean;
}

export type NutritionTotals = NutritionValues & {
  microCoverage: Record<NutrientKey, NutrientCoverage>;
};

interface PhaseRestingHeartRate {
  restingHrStart: number | null;
  restingHrEnd: number | null;
  restingHrChange: number | null;
  restingHrReadings: number;
}

export interface PhaseMetrics extends Partial<PhaseRestingHeartRate> {
  totalDays: number;
  activeDays: number;
  avgCalories: number;
  avgProtein: number;
  avgCarbs: number;
  avgFats: number;
  avgFiber: number | null;
  avgSodium: number | null;
  avgSaturatedFats: number | null;
  avgSugars: number | null;
  nutritionDays: number;
  avgSteps: number;
  weightChange: number;
  avgWeeklyRate: number;
  currentWeight: number | null;
  completionRate: number;
}

interface PhaseCalendarDay {
  date: DateKey;
  dayOfWeek: number;
  dayOfMonth: number;
  status: 'empty' | 'partial' | 'completed';
  log: PhaseDailyLog | undefined;
}

interface PhaseMetricsCacheEntry {
  weightEntries: WeightEntry[];
  nutritionData: NutritionData;
  heartRateEntries: HeartRateEntry[];
  todayKey: DateKey | null;
  result: PhaseMetrics;
}

interface PhaseCalendarCacheEntry {
  nutritionData: NutritionData | null;
  todayKey: DateKey | null;
  result: PhaseCalendarDay[];
}

const EMPTY_ARRAY: never[] = Object.freeze([]) as unknown as never[];
const phaseMetricsCache: WeakMap<PhaseView, PhaseMetricsCacheEntry> =
  new WeakMap();
const phaseCalendarCache: WeakMap<PhaseView, PhaseCalendarCacheEntry> =
  new WeakMap();

const arrayMatchesOrBothEmpty = (a: unknown, b: unknown): boolean =>
  a === b ||
  (Array.isArray(a) && a.length === 0 && Array.isArray(b) && b.length === 0);

const EMPTY_NUTRITION_TOTALS: NutritionValues = {
  calories: 0,
  protein: 0,
  carbs: 0,
  fats: 0,
  // Micro nutrients: null = untracked (rendered as —), number = sum of known.
  fiber: null,
  sodium: null,
  saturatedFats: null,
  sugars: null,
};

const EMPTY_MICRO_COVERAGE: Readonly<Record<NutrientKey, NutrientCoverage>> =
  Object.freeze(
    (NUTRIENT_KEYS as NutrientKey[]).reduce(
      (acc, key) => {
        acc[key] = {
          knownCount: 0,
          untrackedCount: 0,
          hasUntracked: false,
        };
        return acc;
      },
      {} as Record<NutrientKey, NutrientCoverage>
    )
  );

export const hasNutritionEntriesForDate = (
  nutritionData: NutritionData | null = {},
  dateKey?: string | null
): boolean => {
  if (!dateKey || !nutritionData || typeof nutritionData !== 'object') {
    return false;
  }

  const mealsForDate = nutritionData[dateKey as DateKey];
  if (!mealsForDate || typeof mealsForDate !== 'object') {
    return false;
  }

  return MEAL_TYPE_ORDER.some((mealTypeId) => {
    const entries = Array.isArray(mealsForDate[mealTypeId])
      ? mealsForDate[mealTypeId]
      : [];
    return entries.length > 0;
  });
};

export const getNutritionTotalsForDate = (
  nutritionData: NutritionData | null = {},
  dateKey?: string | null
): NutritionTotals => {
  if (!hasNutritionEntriesForDate(nutritionData, dateKey)) {
    return {
      ...EMPTY_NUTRITION_TOTALS,
      microCoverage: { ...EMPTY_MICRO_COVERAGE },
    };
  }

  const mealsForDate = nutritionData![dateKey as DateKey];
  const totals = { ...EMPTY_NUTRITION_TOTALS };
  const allEntries: FoodEntry[] = [];

  MEAL_TYPE_ORDER.forEach((mealTypeId) => {
    const entries = Array.isArray(mealsForDate[mealTypeId])
      ? mealsForDate[mealTypeId]
      : [];

    entries.forEach((entry) => {
      totals.calories += Number(entry?.calories) || 0;
      totals.protein += Number(entry?.protein) || 0;
      totals.carbs += Number(entry?.carbs) || 0;
      totals.fats += Number(entry?.fats) || 0;
      allEntries.push(entry);
    });
  });

  let microTotals: Partial<MicroValues> = {};
  allEntries.forEach((entry) => {
    microTotals = accumulateNutrientTotals(microTotals, entry);
  });

  return {
    ...totals,
    ...microTotals,
    microCoverage: computeNutrientCoverage(allEntries),
  } as NutritionTotals;
};

/**
 * Which day of the phase today is: 1 on the start date. Counts calendar dates
 * from the user's local today, so it changes at local midnight.
 */
export const getPhaseDayNumber = (
  startDate: string | null | undefined
): number =>
  Math.max(1, (getDateKeyDayDifference(startDate, getTodayDateKey()) ?? 0) + 1);

/**
 * Calculate comprehensive metrics for a phase based on daily logs and weight entries
 * NOTE: Uses reference-based system - logs store weightRef/nutritionRef, not raw data
 */
export const calculatePhaseMetrics = (
  phase: PhaseView | null | undefined,
  weightEntries: WeightEntry[] = EMPTY_ARRAY,
  nutritionData: NutritionData = {},
  heartRateEntries: HeartRateEntry[] = EMPTY_ARRAY
): PhaseMetrics => {
  if (!phase || !phase.dailyLogs) {
    return {
      totalDays: 0,
      activeDays: 0,
      avgCalories: 0,
      avgProtein: 0,
      avgCarbs: 0,
      avgFats: 0,
      avgFiber: null,
      avgSodium: null,
      avgSaturatedFats: null,
      avgSugars: null,
      nutritionDays: 0,
      avgSteps: 0,
      weightChange: 0,
      avgWeeklyRate: 0,
      currentWeight: null,
      completionRate: 0,
    };
  }

  const todayKey = phase.endDate ? null : getTodayDateKey();
  const cached = phaseMetricsCache.get(phase);
  if (
    cached &&
    cached.todayKey === todayKey &&
    cached.nutritionData === nutritionData &&
    arrayMatchesOrBothEmpty(cached.weightEntries, weightEntries) &&
    arrayMatchesOrBothEmpty(cached.heartRateEntries, heartRateEntries)
  ) {
    return cached.result;
  }

  const logs = Object.values(phase.dailyLogs);
  const activeDays = logs.length;

  let totalCalories = 0;
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFats = 0;
  let nutritionDays = 0;
  const nutrientTotals: Partial<Record<NutrientKey, number>> = {};
  const nutrientDays: Partial<Record<NutrientKey, number>> = {};

  for (const log of logs) {
    const nutritionRef = log?.nutritionRef;
    if (!hasNutritionEntriesForDate(nutritionData, nutritionRef)) {
      continue;
    }

    const totals = getNutritionTotalsForDate(nutritionData, nutritionRef);
    totalCalories += totals.calories;
    totalProtein += totals.protein;
    totalCarbs += totals.carbs;
    totalFats += totals.fats;
    nutritionDays += 1;

    // Per-nutrient averages use only the days where that nutrient was
    // actually logged (untracked nulls never dilute the average).
    for (const key of NUTRIENT_KEYS as NutrientKey[]) {
      if (totals[key] != null) {
        nutrientTotals[key] = (nutrientTotals[key] || 0) + totals[key];
        nutrientDays[key] = (nutrientDays[key] || 0) + 1;
      }
    }
  }

  const avgCalories = nutritionDays > 0 ? totalCalories / nutritionDays : 0;
  const avgProtein = nutritionDays > 0 ? totalProtein / nutritionDays : 0;
  const avgCarbs = nutritionDays > 0 ? totalCarbs / nutritionDays : 0;
  const avgFats = nutritionDays > 0 ? totalFats / nutritionDays : 0;

  const avgFiber =
    nutrientDays.fiber! > 0
      ? nutrientTotals.fiber! / nutrientDays.fiber!
      : null;
  const avgSodium =
    nutrientDays.sodium! > 0
      ? nutrientTotals.sodium! / nutrientDays.sodium!
      : null;
  const avgSaturatedFats =
    nutrientDays.saturatedFats! > 0
      ? nutrientTotals.saturatedFats! / nutrientDays.saturatedFats!
      : null;
  const avgSugars =
    nutrientDays.sugars! > 0
      ? nutrientTotals.sugars! / nutrientDays.sugars!
      : null;

  const avgSteps = 0;

  // Calculate total days (from start date to end date or today)
  const daySpan = getDateKeyDayDifference(
    phase.startDate,
    phase.endDate || todayKey
  );
  const totalDays = daySpan === null ? 0 : Math.abs(daySpan) + 1; // +1 to include start day

  // Calculate completion rate
  const completionRate =
    totalDays > 0 ? Math.round((activeDays / totalDays) * 100) : 0;

  // Calculate weight change using referenced weight entries
  const phaseWeightEntries = weightEntries.filter((entry) => {
    const entryDate = entry?.date;
    if (typeof entryDate !== 'string') return false;
    if (entryDate < phase.startDate) return false;
    return phase.endDate ? entryDate <= phase.endDate : true;
  });

  let weightChange = 0;
  let avgWeeklyRate = 0;
  let currentWeight = null;

  if (phaseWeightEntries.length > 0) {
    const sortedEntries = [...phaseWeightEntries].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const firstEntry = sortedEntries[0];
    const lastEntry = sortedEntries[sortedEntries.length - 1];

    currentWeight = lastEntry.weight;
    weightChange =
      lastEntry.weight - (phase.startingWeight || firstEntry.weight);

    // Calculate weekly rate
    const firstDate = new Date(firstEntry.date + 'T00:00:00Z');
    const lastDate = new Date(lastEntry.date + 'T00:00:00Z');
    const daysBetween = Math.max(
      ((lastDate as unknown as number) - (firstDate as unknown as number)) /
        (1000 * 60 * 60 * 24),
      1
    );
    avgWeeklyRate = (weightChange / daysBetween) * 7;
  } else if (phase.startingWeight) {
    // No weight entries in phase, use starting weight
    currentWeight = phase.startingWeight;
    weightChange = 0;
    avgWeeklyRate = 0;
  }

  const result = {
    totalDays,
    activeDays,
    avgCalories,
    avgProtein,
    avgCarbs,
    avgFats,
    avgFiber,
    avgSodium,
    avgSaturatedFats,
    avgSugars,
    nutritionDays,
    avgSteps,
    weightChange,
    avgWeeklyRate,
    currentWeight,
    completionRate,
    ...calculatePhaseRestingHeartRate(phase, heartRateEntries),
  };

  phaseMetricsCache.set(phase, {
    weightEntries,
    nutritionData,
    heartRateEntries,
    todayKey,
    result,
  });

  return result;
};

/**
 * Resting HR at the start and end of a phase (first / last reading inside the
 * phase window, one method family only — measured and estimated never mix).
 * Every field is `null` when the phase holds fewer than two readings; the
 * change is uncoloured, uninterpreted data.
 */
export const calculatePhaseRestingHeartRate = (
  phase: Pick<PhaseView, 'startDate' | 'endDate'> | null | undefined,
  heartRateEntries: HeartRateEntry[] = []
): PhaseRestingHeartRate => {
  const empty = {
    restingHrStart: null,
    restingHrEnd: null,
    restingHrChange: null,
    restingHrReadings: 0,
  };
  if (!phase?.startDate) {
    return empty;
  }
  const startKey = phase.startDate;
  const endKey = phase.endDate ?? '9999-12-31';
  const entries = sortHeartRateEntries(heartRateEntries);
  const family = resolveRestingHrTrendFamily(entries, {
    startDateKey: startKey,
    endDateKey: endKey,
  });
  if (!family) {
    return empty;
  }
  const series = getRestingHrSeries(entries, { family }).filter(
    (entry) => entry.date >= startKey && entry.date <= endKey
  );
  if (series.length < 2) {
    return { ...empty, restingHrReadings: series.length };
  }
  const first = series[0].restingHr;
  const last = series[series.length - 1].restingHr;
  return {
    restingHrStart: first,
    restingHrEnd: last,
    restingHrChange: last - first,
    restingHrReadings: series.length,
  };
};

/**
 * Get calendar data for a phase - which days have logs and their status
 * NOTE: Status based on reference presence (weightRef, bodyFatRef, nutritionRef), not raw data
 */
export const getPhaseCalendarData = (
  phase: PhaseView | null | undefined,
  nutritionData: NutritionData | null = null
): PhaseCalendarDay[] => {
  if (!phase || !phase.startDate) {
    return [];
  }

  const todayKey = phase.endDate ? null : getTodayDateKey();
  const cached = phaseCalendarCache.get(phase);
  if (
    cached &&
    cached.todayKey === todayKey &&
    cached.nutritionData === nutritionData
  ) {
    return cached.result;
  }

  // UTC-midnight dates stepped and read in UTC: local getters would name the
  // previous day behind UTC and repeat a day when the clocks change.
  const startDate = new Date(phase.startDate + 'T00:00:00Z');
  const endDate = new Date((phase.endDate || todayKey) + 'T00:00:00Z');

  const calendar: PhaseCalendarDay[] = [];
  const currentDate = new Date(startDate);

  while (currentDate <= endDate) {
    const dateStr = formatDateKeyUtc(currentDate) as DateKey;
    const log = phase.dailyLogs?.[dateStr];

    let status: PhaseCalendarDay['status'] = 'empty';
    if (log) {
      // Check if references exist (weightRef, bodyFatRef, nutritionRef)
      const hasWeight = log.weightRef && log.weightRef.trim() !== '';
      const hasBodyFat = log.bodyFatRef && log.bodyFatRef.trim() !== '';
      const nutritionRef =
        typeof log.nutritionRef === 'string' ? log.nutritionRef.trim() : '';
      const hasNutrition = nutritionRef
        ? nutritionData == null
          ? true
          : hasNutritionEntriesForDate(nutritionData, nutritionRef)
        : false;
      const hasPrimaryMetric = hasWeight || hasBodyFat;

      // Completed if marked complete OR has a primary metric + nutrition.
      if (log.completed || (hasPrimaryMetric && hasNutrition)) {
        status = 'completed';
      } else if (hasPrimaryMetric || hasNutrition) {
        // Partial if at least one tracked reference exists.
        status = 'partial';
      }
    }

    calendar.push({
      date: dateStr,
      dayOfWeek: currentDate.getUTCDay(),
      dayOfMonth: currentDate.getUTCDate(),
      status,
      log,
    });

    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  phaseCalendarCache.set(phase, {
    nutritionData,
    todayKey,
    result: calendar,
  });

  return calendar;
};

/**
 * Get recent daily logs sorted by date (descending)
 */
export const getRecentDailyLogs = (
  phase: Pick<PhaseView, 'dailyLogs'> | null | undefined,
  limit = 7
): PhaseDailyLog[] => {
  if (!phase || !phase.dailyLogs) {
    return [];
  }

  const logs = Object.values(phase.dailyLogs)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, limit);

  return logs;
};
