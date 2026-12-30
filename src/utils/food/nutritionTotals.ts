import { MEAL_TYPE_ORDER } from '../../constants/meal/mealTypes.ts';
import {
  NUTRIENT_KEYS,
  accumulateNutrientTotals,
  computeNutrientCoverage,
} from '../../constants/nutrients/nutrients.ts';
import { isDateKey } from '../data/dateKeys.ts';
import { isRecord, recordOf } from '../data/typedObject.ts';
import type {
  FoodEntry,
  MicroValues,
  NutrientKey,
  NutritionData,
  NutritionValues,
} from '../../types/food.ts';

interface NutrientCoverage {
  knownCount: number;
  untrackedCount: number;
  hasUntracked: boolean;
}

export type NutritionTotals = NutritionValues & {
  microCoverage: Record<NutrientKey, NutrientCoverage>;
};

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
    recordOf(NUTRIENT_KEYS, () => ({
      knownCount: 0,
      untrackedCount: 0,
      hasUntracked: false,
    }))
  );

export const hasNutritionEntriesForDate = (
  nutritionData: NutritionData | null = {},
  dateKey?: string | null
): boolean => {
  if (!isDateKey(dateKey) || !isRecord(nutritionData)) {
    return false;
  }

  const mealsForDate = nutritionData[dateKey];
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
  const mealsForDate = isDateKey(dateKey) ? nutritionData?.[dateKey] : null;
  if (!mealsForDate || !hasNutritionEntriesForDate(nutritionData, dateKey)) {
    return {
      ...EMPTY_NUTRITION_TOTALS,
      microCoverage: { ...EMPTY_MICRO_COVERAGE },
    };
  }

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
  };
};
