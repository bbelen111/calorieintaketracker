import { getNutritionTotalsForDate } from '../food/nutritionTotals.ts';
import type { NutritionData } from '../../types/food.ts';
import type { PhaseDay } from './phaseProgress.ts';

/**
 * Average grams over the phase's judged days; `null` when none was recorded,
 * as for days imported with calories only.
 */
export const averageLoggedProtein = (
  days: readonly PhaseDay[],
  nutritionData: NutritionData
): number | null => {
  const judged = days.filter(({ gap }) => gap !== null);
  if (judged.length === 0) {
    return null;
  }
  const total = judged.reduce(
    (sum, { date }) =>
      sum + getNutritionTotalsForDate(nutritionData, date).protein,
    0
  );
  return total > 0 ? Math.round(total / judged.length) : null;
};
