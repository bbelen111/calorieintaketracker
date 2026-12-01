import test from 'node:test';
import assert from 'node:assert/strict';

import {
  checkEntryNutritionIntegrity,
  checkPer100gPlausibility,
  formatAiFoodEntryName,
  formatFoodTitleCase,
  normalizeFoodSpelling,
  stripQuantityForLookup,
} from '../../src/utils/food/aiEntryNormalization.js';

test('formatFoodTitleCase capitalizes food names cleanly while keeping minor connectors and acronyms', () => {
  assert.equal(formatFoodTitleCase('pepperoni pizza'), 'Pepperoni Pizza');
  assert.equal(formatFoodTitleCase('3 egg omelette'), '3 Egg Omelette');
  assert.equal(formatFoodTitleCase('3-egg omelette'), '3-Egg Omelette');
  assert.equal(
    formatFoodTitleCase('chicken sandwich and medium fries'),
    'Chicken Sandwich and Medium Fries'
  );
  assert.equal(
    formatFoodTitleCase('bbq chicken with rice'),
    'BBQ Chicken with Rice'
  );
  assert.equal(
    formatFoodTitleCase('pepperoni pizza (2 large slices)'),
    'Pepperoni Pizza (2 Large Slices)'
  );
  assert.equal(formatFoodTitleCase('McChicken'), 'McChicken');
});

test('formatAiFoodEntryName preserves explicit counts and sizes dropped by the LLM', () => {
  assert.equal(
    formatAiFoodEntryName('pepperoni pizza', {
      userMessage: '2 slices pepperoni pizza, large slice size',
      assumptions: ['large slice ≈ 80 g', '2 slices total'],
      entryCount: 1,
    }),
    'Pepperoni Pizza (2 Large Slices)'
  );

  // Recovers count from assumptions when user message is multi-item.
  assert.equal(
    formatAiFoodEntryName('pepperoni pizza', {
      userMessage: 'dinner',
      assumptions: ['large slice ≈ 120 g', '2 slices total'],
      entryCount: 2,
    }),
    'Pepperoni Pizza (2 Large Slices)'
  );

  // Avoids duplicate counts when already in the name.
  assert.equal(
    formatAiFoodEntryName('3 egg omelette', {
      userMessage: '3 egg omelette',
      assumptions: ['3 large eggs'],
      entryCount: 1,
    }),
    '3 Egg Omelette'
  );

  // Avoids awkward "Egg (3 Eggs)" duplication when the unit IS the food name.
  assert.equal(
    formatAiFoodEntryName('egg', {
      userMessage: '3 large eggs',
      entryCount: 1,
    }),
    '3 Large Eggs'
  );

  // Captures adjacent quantity in multi-item prompts.
  assert.equal(
    formatAiFoodEntryName('pepperoni pizza', {
      userMessage: '2 slices pepperoni pizza and 1 can coke',
      entryCount: 2,
    }),
    'Pepperoni Pizza (2 Slices)'
  );
});

test('stripQuantityForLookup removes counts and portion units without stripping food nouns', () => {
  assert.equal(
    stripQuantityForLookup('Pepperoni Pizza (2 Large Slices)'),
    'Pepperoni Pizza'
  );
  assert.equal(stripQuantityForLookup('3 Egg Omelette'), 'Egg Omelette');
  assert.equal(stripQuantityForLookup('3-Egg Omelette'), 'Egg Omelette');
  assert.equal(stripQuantityForLookup('3 Eggs'), 'Eggs');
  assert.equal(stripQuantityForLookup('150g chicken breast'), 'chicken breast');
  assert.equal(stripQuantityForLookup('2 cups of white rice'), 'white rice');
});

test('normalizeFoodSpelling maps unambiguous regional spellings to USDA forms', () => {
  assert.equal(normalizeFoodSpelling('Egg Omelette'), 'Egg omelet');
  assert.equal(normalizeFoodSpelling('Greek Yoghurt'), 'Greek yogurt');
  assert.equal(normalizeFoodSpelling('Glazed Doughnut'), 'Glazed donut');
});

test('checkPer100gPlausibility rejects physically impossible database rows while allowing alcohol', () => {
  // Valid USDA whole egg omelet
  assert.equal(
    checkPer100gPlausibility(
      { calories: 154, protein: 10.57, carbs: 0.64, fats: 11.66 },
      'Egg, whole, cooked, omelet'
    ).valid,
    true
  );

  // Contradictory low-fat 103 kcal/100g egg row (macro calories ~43 kcal)
  assert.equal(
    checkPer100gPlausibility(
      { calories: 103, protein: 8.6, carbs: 0.86, fats: 0.57 },
      'Egg'
    ).valid,
    false
  );

  // Dry macros > 105g in 100g sample
  assert.equal(
    checkPer100gPlausibility(
      { calories: 500, protein: 30, carbs: 60, fats: 25 },
      'Corrupted Pizza'
    ).valid,
    false
  );

  // Spirits carry calories from alcohol without protein/carbs/fat
  assert.equal(
    checkPer100gPlausibility(
      { calories: 231, protein: 0, carbs: 0, fats: 0 },
      'Vodka, 80 proof'
    ).valid,
    true
  );
});

test('checkEntryNutritionIntegrity catches contradictory hallucinated egg omelette macros', () => {
  // Exact failure from production screenshot: 216 kcal vs 90 kcal from macros.
  const broken = checkEntryNutritionIntegrity({
    name: '3 Egg Omelette',
    grams: 210,
    calories: 216,
    protein: 18,
    carbs: 1.8,
    fats: 1.2,
  });
  assert.equal(broken.valid, false);
  assert.equal(broken.reason, 'macro_calorie_mismatch');

  // Real 3-egg omelette (150g): 231 kcal, 15.9g P, 1g C, 17.5g F -> ~225 kcal
  const real = checkEntryNutritionIntegrity({
    name: '3 Egg Omelette',
    grams: 150,
    calories: 231,
    protein: 15.9,
    carbs: 1,
    fats: 17.5,
  });
  assert.equal(real.valid, true);
});
