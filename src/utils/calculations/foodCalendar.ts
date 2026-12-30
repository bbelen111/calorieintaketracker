import { MEAL_TYPE_ORDER } from '../../constants/meal/mealTypes.ts';
import { getTodayDateKey, isDateKey } from '../data/dateKeys.ts';
import { getNutritionTotalsForDate } from '../food/nutritionTotals.ts';
import {
  INTAKE_TARGET_STATUS,
  getDayIntakeAgainstTarget,
  getDayIntakeProgress,
} from './dayLedgerPresentation.ts';
import type { MacroKey, NutritionData } from '../../types/food.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { SnapshotsInput } from './dayLedgerPresentation.ts';

export interface FoodCalendarInput {
  nutritionData?: NutritionData | null;
  dailySnapshots?: SnapshotsInput;
  liveTargetCalories?: number;
  /** On-target band (kcal). */
  tolerance?: number;
  todayKey?: string;
}

/** One day's food against the target it was eaten under. */
export interface FoodDay extends Record<MacroKey, number> {
  date: DateKey;
  entryCount: number;
  calories: number;
  /** 0-100 for the cell's rim; `null` draws no rim. */
  progress: number | null;
  /** `null` when the day has no target of its own. */
  target: ReturnType<typeof getDayIntakeAgainstTarget>;
  /** Finished and on target; today is still being eaten. */
  isOnTarget: boolean;
  /** Above the target range; today too, since eating more cannot undo it. */
  isOverTarget: boolean;
  /** Finished without a single entry. */
  isNoFood: boolean;
}

export interface FoodMonthSummary extends Record<MacroKey, number> {
  /** Finished days with food: what the averages are over. */
  loggedDays: number;
  calories: number;
}

const KCAL_PER_GRAM: Record<MacroKey, number> = {
  protein: 4,
  carbs: 4,
  fats: 9,
};

const countEntries = (
  nutritionData: NutritionData | null | undefined,
  dateKey: DateKey
): number =>
  MEAL_TYPE_ORDER.reduce((count, mealTypeId) => {
    const entries = nutritionData?.[dateKey]?.[mealTypeId];
    return count + (Array.isArray(entries) ? entries.length : 0);
  }, 0);

/** What the food calendar and the Tracker's date popover say about a day. */
export const getFoodDay = (
  date: DateKey,
  {
    nutritionData,
    dailySnapshots,
    liveTargetCalories,
    tolerance,
    todayKey = getTodayDateKey(),
  }: FoodCalendarInput
): FoodDay => {
  const { calories, protein, carbs, fats } = getNutritionTotalsForDate(
    nutritionData,
    date
  );
  const entryCount = countEntries(nutritionData, date);
  const targetInput = {
    dateKey: date,
    todayKey,
    intake: calories,
    snapshot: dailySnapshots?.[date],
    liveTargetCalories,
  };
  const target =
    date <= todayKey
      ? getDayIntakeAgainstTarget({ ...targetInput, tolerance })
      : null;
  const isFinished = date < todayKey;
  return {
    date,
    entryCount,
    calories,
    protein,
    carbs,
    fats,
    progress: getDayIntakeProgress(targetInput),
    target,
    isOnTarget: isFinished && target?.status === INTAKE_TARGET_STATUS.ON_TARGET,
    isOverTarget: target?.status === INTAKE_TARGET_STATUS.OVER,
    isNoFood: isFinished && entryCount === 0,
  };
};

/** Every day with food up to today, newest first. */
export const buildFoodListDays = ({
  todayKey = getTodayDateKey(),
  ...input
}: FoodCalendarInput): FoodDay[] =>
  Object.keys(input.nutritionData ?? {})
    .filter(isDateKey)
    .filter(
      (date) => date <= todayKey && countEntries(input.nutritionData, date) > 0
    )
    .sort()
    .reverse()
    .map((date) => getFoodDay(date, { ...input, todayKey }));

/**
 * A month's daily averages over its finished days with food. Today is still
 * being eaten, so it joins once it is over.
 *
 * @param days from `buildFoodListDays`
 * @param month 0-based
 */
export const summarizeFoodMonth = (
  days: FoodDay[],
  {
    year,
    month,
    todayKey = getTodayDateKey(),
  }: { year: number; month: number; todayKey?: string }
): FoodMonthSummary => {
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  const logged = days.filter(
    ({ date }) => date.startsWith(prefix) && date < todayKey
  );
  const average = (key: 'calories' | MacroKey) =>
    logged.length > 0
      ? logged.reduce((sum, day) => sum + day[key], 0) / logged.length
      : 0;
  return {
    loggedDays: logged.length,
    calories: average('calories'),
    protein: average('protein'),
    carbs: average('carbs'),
    fats: average('fats'),
  };
};

/** Percent of the eaten energy a macro supplied; `null` with nothing eaten. */
export const getMacroEnergyShare = (
  macro: MacroKey,
  totals: Record<MacroKey, number> & { calories: number }
): number | null =>
  totals.calories > 0
    ? Math.round((totals[macro] * KCAL_PER_GRAM[macro] * 100) / totals.calories)
    : null;
