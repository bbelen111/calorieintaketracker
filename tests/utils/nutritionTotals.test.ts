import assert from 'node:assert/strict';
import test from 'node:test';

import {
  getNutritionTotalsForDate,
  hasNutritionEntriesForDate,
} from '../../src/utils/food/nutritionTotals.ts';

test('nutrition helpers detect linked day entries and totals', () => {
  const nutritionData = {
    '2026-03-10': {
      breakfast: [{ calories: 450, protein: 35, carbs: 45, fats: 12 }],
      lunch: [{ calories: 300, protein: 20, carbs: 30, fats: 10 }],
      dinner: [],
      snacks: [],
    },
  };

  assert.equal(hasNutritionEntriesForDate(nutritionData, '2026-03-10'), true);
  assert.equal(hasNutritionEntriesForDate(nutritionData, '2026-03-11'), false);

  const totals = getNutritionTotalsForDate(nutritionData, '2026-03-10');
  assert.equal(totals.calories, 750);
  assert.equal(totals.protein, 55);
  assert.equal(totals.carbs, 75);
  assert.equal(totals.fats, 22);
});

test('nutrition totals include micro nutrients and coverage (partial sums flagged)', () => {
  const nutritionData = {
    '2026-03-10': {
      breakfast: [
        {
          calories: 200,
          protein: 10,
          carbs: 30,
          fats: 5,
          fiber: 3,
          sodium: 200,
          saturatedFats: 1,
          sugars: 6,
        },
      ],
      lunch: [
        {
          calories: 300,
          protein: 15,
          carbs: 40,
          fats: 8,
          fiber: null,
          sodium: null,
          saturatedFats: null,
          sugars: null,
        },
      ],
      dinner: [],
      snacks: [],
    },
  };

  const totals = getNutritionTotalsForDate(nutritionData, '2026-03-10');

  assert.equal(totals.calories, 500);
  assert.equal(totals.fiber, 3);
  assert.equal(totals.sodium, 200);
  assert.equal(totals.saturatedFats, 1);
  assert.equal(totals.sugars, 6);
  assert.equal(totals.microCoverage.fiber.hasUntracked, true);
  assert.equal(totals.microCoverage.fiber.knownCount, 1);
  assert.equal(totals.microCoverage.fiber.untrackedCount, 1);

  const empty = getNutritionTotalsForDate(nutritionData, '2026-03-11');
  assert.equal(empty.fiber, null);
  assert.equal(empty.microCoverage.fiber.hasUntracked, false);
});
