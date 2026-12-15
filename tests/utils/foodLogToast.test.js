import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FOOD_LOG_TOAST_DURATION_MS,
  buildFoodLogToast,
  mergeFoodLogToast,
} from '../../src/utils/food/foodLogToast.js';
import { createUnitFormatter } from '../../src/utils/units/unitFormatter.js';

const TODAY = '2026-12-16';
const YESTERDAY = '2026-12-15';
const LAST_YEAR = '2025-12-15';

test('buildFoodLogToast formats single log with grams, manual log, zero kcal, and fallback name', () => {
  const withGrams = buildFoodLogToast(
    {
      action: 'logged',
      name: 'Chicken breast',
      mealType: 'lunch',
      grams: 170,
      calories: 287,
      dateKey: TODAY,
    },
    { todayKey: TODAY, now: 1000, id: 't1' }
  );

  assert.equal(withGrams.id, 't1');
  assert.equal(withGrams.tone, 'success');
  assert.equal(withGrams.title, 'Logged Chicken breast');
  assert.equal(withGrams.detail, 'Lunch · 170 g · 287 kcal');

  const manualZero = buildFoodLogToast(
    {
      action: 'logged',
      name: '   ',
      mealType: 'morning_snack',
      grams: null,
      calories: 0,
      dateKey: TODAY,
    },
    { todayKey: TODAY, now: 1000 }
  );

  assert.equal(manualZero.title, 'Logged Food');
  assert.equal(manualZero.detail, 'Morning Snack · 0 kcal');
});

test('buildFoodLogToast respects kJ and oz unit formatters', () => {
  const kjUnits = createUnitFormatter({ energy: 'kJ' });
  const ozUnits = createUnitFormatter({ foodWeight: 'oz' });
  const imperialKjUnits = createUnitFormatter({
    energy: 'kJ',
    foodWeight: 'oz',
  });

  const kjToast = buildFoodLogToast(
    {
      action: 'logged',
      name: 'Chicken breast',
      mealType: 'lunch',
      grams: 170,
      calories: 287,
      dateKey: TODAY,
    },
    { units: kjUnits, todayKey: TODAY, now: 1000 }
  );
  assert.equal(kjToast.detail, `Lunch · 170 g · ${kjUnits.energy.format(287)}`);

  const ozToast = buildFoodLogToast(
    {
      action: 'logged',
      name: 'Chicken breast',
      mealType: 'lunch',
      grams: 170,
      calories: 287,
      dateKey: TODAY,
    },
    { units: ozUnits, todayKey: TODAY, now: 1000 }
  );
  assert.equal(
    ozToast.detail,
    `Lunch · ${ozUnits.food.format(170)} · 287 kcal`
  );

  const combined = buildFoodLogToast(
    {
      action: 'logged',
      name: 'Chicken breast',
      mealType: 'lunch',
      grams: 170,
      calories: 287,
      dateKey: TODAY,
    },
    { units: imperialKjUnits, todayKey: TODAY, now: 1000 }
  );
  assert.equal(
    combined.detail,
    `Lunch · ${imperialKjUnits.food.format(170)} · ${imperialKjUnits.energy.format(287)}`
  );
});

test('buildFoodLogToast includes date prefix for non-today dates and year across years', () => {
  const yesterdayToast = buildFoodLogToast(
    {
      action: 'logged',
      name: 'Chicken breast',
      mealType: 'lunch',
      grams: 170,
      calories: 287,
      dateKey: YESTERDAY,
    },
    { todayKey: TODAY, now: 1000 }
  );
  assert.equal(yesterdayToast.detail, 'Tue, Dec 15 · Lunch · 170 g · 287 kcal');

  const lastYearToast = buildFoodLogToast(
    {
      action: 'logged',
      name: 'Oats',
      mealType: 'breakfast',
      calories: 320,
      dateKey: LAST_YEAR,
    },
    { todayKey: TODAY, now: 1000 }
  );
  assert.equal(
    lastYearToast.detail,
    'Mon, Dec 15, 2025 · Breakfast · 320 kcal'
  );
});

test('buildFoodLogToast formats updated, removed, and removed_meal actions', () => {
  const updatedWithGrams = buildFoodLogToast(
    {
      action: 'updated',
      name: 'Chicken breast',
      mealType: 'lunch',
      grams: 200,
      calories: 310,
      dateKey: TODAY,
    },
    { todayKey: TODAY, now: 1000 }
  );
  assert.equal(updatedWithGrams.tone, 'success');
  assert.equal(updatedWithGrams.title, 'Updated Chicken breast');
  assert.equal(updatedWithGrams.detail, 'Lunch · 200 g · 310 kcal');

  const updatedNoGramsPastDate = buildFoodLogToast(
    {
      action: 'updated',
      name: 'Protein Shake',
      mealType: 'dinner',
      grams: null,
      calories: 180,
      dateKey: YESTERDAY,
    },
    { todayKey: TODAY, now: 1000 }
  );
  assert.equal(
    updatedNoGramsPastDate.detail,
    'Tue, Dec 15 · Dinner · 180 kcal'
  );

  const removed = buildFoodLogToast(
    {
      action: 'removed',
      name: 'Chicken breast',
      mealType: 'lunch',
      dateKey: TODAY,
    },
    { todayKey: TODAY, now: 1000 }
  );
  assert.equal(removed.tone, 'removed');
  assert.equal(removed.title, 'Removed Chicken breast');
  assert.equal(removed.detail, 'Lunch');

  const removedSingleMeal = buildFoodLogToast(
    {
      action: 'removed_meal',
      mealType: 'breakfast',
      count: 1,
      dateKey: TODAY,
    },
    { todayKey: TODAY, now: 1000 }
  );
  assert.equal(removedSingleMeal.tone, 'removed');
  assert.equal(removedSingleMeal.title, 'Removed Breakfast');
  assert.equal(removedSingleMeal.detail, '1 food');

  const removedPastMeal = buildFoodLogToast(
    {
      action: 'removed_meal',
      mealType: 'lunch',
      count: 3,
      dateKey: YESTERDAY,
    },
    { todayKey: TODAY, now: 1000 }
  );
  assert.equal(removedPastMeal.title, 'Removed Lunch');
  assert.equal(removedPastMeal.detail, 'Tue, Dec 15 · 3 foods');
});

test('mergeFoodLogToast coalesces rapid same-meal logs, sums raw kcal before kJ rounding, and preserves id', () => {
  const kjUnits = createUnitFormatter({ energy: 'kJ' });

  const first = mergeFoodLogToast(
    null,
    {
      action: 'logged',
      name: 'Egg',
      mealType: 'lunch',
      grams: 50,
      calories: 100.4,
      dateKey: TODAY,
    },
    { now: 1000, todayKey: TODAY, nextId: 'toast-1' }
  );

  const second = mergeFoodLogToast(
    first,
    {
      action: 'logged',
      name: 'Toast',
      mealType: 'lunch',
      grams: 40,
      calories: 100.4,
      dateKey: TODAY,
    },
    { now: 1500, todayKey: TODAY, units: kjUnits, nextId: 'toast-2' }
  );

  const third = mergeFoodLogToast(
    second,
    {
      action: 'logged',
      name: 'Butter',
      mealType: 'lunch',
      grams: 10,
      calories: 439.2,
      dateKey: TODAY,
    },
    { now: 2000, todayKey: TODAY, nextId: 'toast-3' }
  );

  assert.equal(second.id, 'toast-1');
  assert.equal(second.title, 'Logged 2 foods');
  // Raw sum 200.8 kcal -> 840 kJ (whereas rounding 100.4 separately twice would drift)
  assert.equal(second.detail, `Lunch · ${kjUnits.energy.format(200.8)}`);

  assert.equal(third.id, 'toast-1');
  assert.equal(third.count, 3);
  assert.equal(third.title, 'Logged 3 foods');
  assert.equal(third.detail, 'Lunch · 640 kcal');
});

test('mergeFoodLogToast omits meal on mixed meals and preserves date prefix on same non-today date', () => {
  const first = mergeFoodLogToast(
    null,
    {
      action: 'logged',
      name: 'Oats',
      mealType: 'breakfast',
      calories: 300,
      dateKey: YESTERDAY,
    },
    { now: 1000, todayKey: TODAY, nextId: 'toast-1' }
  );

  const sameDateMixedMeal = mergeFoodLogToast(
    first,
    {
      action: 'logged',
      name: 'Chicken',
      mealType: 'lunch',
      calories: 340,
      dateKey: YESTERDAY,
    },
    { now: 1500, todayKey: TODAY, nextId: 'toast-2' }
  );

  assert.equal(sameDateMixedMeal.id, 'toast-1');
  assert.equal(sameDateMixedMeal.title, 'Logged 2 foods');
  assert.equal(sameDateMixedMeal.detail, 'Tue, Dec 15 · 640 kcal');
});

test('mergeFoodLogToast replaces on cross-date log, expired window, edit, or delete', () => {
  const active = buildFoodLogToast(
    {
      action: 'logged',
      name: 'Oats',
      mealType: 'breakfast',
      calories: 300,
      dateKey: TODAY,
    },
    { todayKey: TODAY, now: 1000, id: 'toast-1' }
  );

  const crossDate = mergeFoodLogToast(
    active,
    {
      action: 'logged',
      name: 'Chicken',
      mealType: 'lunch',
      calories: 280,
      dateKey: YESTERDAY,
    },
    { now: 1500, todayKey: TODAY, nextId: 'toast-2' }
  );
  assert.equal(crossDate.id, 'toast-2');
  assert.equal(crossDate.title, 'Logged Chicken');
  assert.equal(crossDate.detail, 'Tue, Dec 15 · Lunch · 280 kcal');

  const expired = mergeFoodLogToast(
    active,
    {
      action: 'logged',
      name: 'Banana',
      mealType: 'breakfast',
      calories: 105,
      dateKey: TODAY,
    },
    {
      now: 1000 + FOOD_LOG_TOAST_DURATION_MS + 1,
      todayKey: TODAY,
      nextId: 'toast-3',
    }
  );
  assert.equal(expired.id, 'toast-3');
  assert.equal(expired.title, 'Logged Banana');

  const edited = mergeFoodLogToast(
    active,
    {
      action: 'updated',
      name: 'Oats',
      mealType: 'breakfast',
      grams: 80,
      calories: 310,
      dateKey: TODAY,
    },
    { now: 1200, todayKey: TODAY, nextId: 'toast-4' }
  );
  assert.equal(edited.id, 'toast-4');
  assert.equal(edited.title, 'Updated Oats');

  const removed = mergeFoodLogToast(
    active,
    {
      action: 'removed',
      name: 'Oats',
      mealType: 'breakfast',
      dateKey: TODAY,
    },
    { now: 1300, todayKey: TODAY, nextId: 'toast-5' }
  );
  assert.equal(removed.id, 'toast-5');
  assert.equal(removed.tone, 'removed');
  assert.equal(removed.title, 'Removed Oats');

  const removedMeal = mergeFoodLogToast(
    active,
    {
      action: 'removed_meal',
      mealType: 'breakfast',
      count: 2,
      dateKey: TODAY,
    },
    { now: 1400, todayKey: TODAY, nextId: 'toast-6' }
  );
  assert.equal(removedMeal.id, 'toast-6');
  assert.equal(removedMeal.tone, 'removed');
  assert.equal(removedMeal.title, 'Removed Breakfast');
});
