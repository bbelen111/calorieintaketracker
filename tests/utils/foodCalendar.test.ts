import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildFoodListDays,
  getFoodDay,
  getMacroEnergyShare,
  summarizeFoodMonth,
} from '../../src/utils/calculations/foodCalendar.ts';
import type { FoodCalendarInput } from '../../src/utils/calculations/foodCalendar.ts';
import type { NutritionData } from '../../src/types/food.ts';
import type { DateKey } from '../../src/types/primitives.ts';

const TODAY = '2026-03-12';

const meal = (calories: number, protein = 100, carbs = 200, fats = 50) => ({
  lunch: [{ id: 1, name: 'Meal', calories, protein, carbs, fats }],
});

// Saved calorie target = 2200, so the range is 2100 – 2300.
const snapshot = { tdee: 2500, goalTarget: 300, goalAtSnapshot: 'cutting' };

const inputFor = (
  nutritionData: Record<string, unknown>,
  dailySnapshots: Record<string, unknown> = {}
): FoodCalendarInput => ({
  nutritionData: nutritionData as NutritionData,
  dailySnapshots: dailySnapshots as FoodCalendarInput['dailySnapshots'],
  liveTargetCalories: 2000,
  tolerance: 100,
  todayKey: TODAY,
});

const dayOf = (
  date: string,
  calories: number | null,
  { hasSnapshot = true, tolerance = 100 } = {}
) =>
  getFoodDay(date as DateKey, {
    ...inputFor(
      calories === null ? {} : { [date]: meal(calories) },
      hasSnapshot ? { [date]: snapshot } : {}
    ),
    tolerance,
  });

test('getFoodDay judges a finished day by the target saved with it', () => {
  const onTarget = dayOf('2026-03-10', 2180);
  assert.equal(onTarget.isOnTarget, true);
  assert.equal(onTarget.isNoFood, false);
  assert.equal(onTarget.entryCount, 1);
  assert.deepEqual(onTarget.target, {
    status: 'onTarget',
    range: { low: 2100, high: 2300 },
    percent: 99,
    distanceFromRange: 0,
  });

  // Distances are to the range's ends, not to the target in its middle.
  const over = dayOf('2026-03-10', 2440);
  assert.equal(over.target?.status, 'over');
  assert.equal(over.target?.distanceFromRange, 140);
  assert.equal(over.progress, 100);
  assert.equal(over.isOverTarget, true);
  const under = dayOf('2026-03-10', 1750);
  assert.equal(under.target?.status, 'under');
  assert.equal(under.target?.distanceFromRange, 350);
  assert.equal(under.isOverTarget, false);
  assert.equal(onTarget.isOverTarget, false);

  const strict = dayOf('2026-03-10', 2120, { tolerance: 50 });
  assert.equal(strict.isOnTarget, false);
  assert.equal(strict.target?.distanceFromRange, 30);
});

test('getFoodDay never borrows the live target for a finished day', () => {
  const day = dayOf('2026-03-10', 2000, { hasSnapshot: false });
  assert.equal(day.target, null);
  assert.equal(day.progress, null);
  assert.equal(day.isOnTarget, false);
  assert.equal(day.isNoFood, false);
});

test('getFoodDay keeps today and future days without a verdict of their own', () => {
  const today = dayOf(TODAY, 2000, { hasSnapshot: false });
  assert.equal(today.target?.status, 'onTarget');
  assert.equal(today.progress, 100);
  assert.equal(today.isOnTarget, false, 'today is still being eaten');
  assert.equal(today.isOverTarget, false);
  assert.equal(
    dayOf(TODAY, 3500, { hasSnapshot: false }).isOverTarget,
    true,
    'eating more cannot undo it'
  );
  assert.equal(dayOf(TODAY, null).isNoFood, false);

  const future = dayOf('2026-03-20', 2200);
  assert.equal(future.target, null);
  assert.equal(future.progress, null);
  assert.equal(future.isOnTarget, false);
  assert.equal(dayOf('2026-03-20', 5000).isOverTarget, false);
});

test('getFoodDay tells a day without entries from one with zero-calorie entries', () => {
  const empty = dayOf('2026-03-10', null);
  assert.equal(empty.isNoFood, true);
  assert.equal(empty.target?.status, null);
  assert.deepEqual(empty.target?.range, { low: 2100, high: 2300 });

  const water = dayOf('2026-03-10', 0);
  assert.equal(water.isNoFood, false);
  assert.equal(water.entryCount, 1);
  assert.equal(water.target?.status, null);
});

test('buildFoodListDays lists days with food up to today, newest first', () => {
  const days = buildFoodListDays(
    inputFor({
      '2026-02-28': meal(1800),
      '2026-03-10': meal(2000),
      '2026-03-11': { lunch: [] },
      [TODAY]: meal(300),
      '2026-03-20': meal(2000),
      nonsense: meal(1),
    })
  );
  assert.deepEqual(
    days.map((day) => day.date),
    [TODAY, '2026-03-10', '2026-02-28']
  );
  assert.deepEqual(buildFoodListDays({ nutritionData: null }), []);
});

test('summarizeFoodMonth averages finished days with food only', () => {
  const input = inputFor({
    '2026-02-28': meal(9000),
    '2026-03-01': meal(2000, 100, 200, 50),
    '2026-03-02': meal(2200, 200, 100, 70),
    '2026-03-03': { lunch: [] },
    [TODAY]: meal(300),
  });
  const march = { year: 2026, month: 2, todayKey: TODAY };
  assert.deepEqual(summarizeFoodMonth(buildFoodListDays(input), march), {
    loggedDays: 2,
    calories: 2100,
    protein: 150,
    carbs: 150,
    fats: 60,
  });
  assert.equal(summarizeFoodMonth([], march).loggedDays, 0);
  assert.equal(summarizeFoodMonth([], march).calories, 0);
});

test('getMacroEnergyShare is a share of the eaten energy', () => {
  const totals = { calories: 2000, protein: 150, carbs: 200, fats: 60 };
  assert.equal(getMacroEnergyShare('protein', totals), 30);
  assert.equal(getMacroEnergyShare('carbs', totals), 40);
  assert.equal(getMacroEnergyShare('fats', totals), 27);
  assert.equal(getMacroEnergyShare('fats', { ...totals, calories: 0 }), null);
});
