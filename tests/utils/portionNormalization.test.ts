import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseStoredPortions,
  normalizePortionUnit,
  resolveEntryGrams,
  scaleMacrosFromPer100g,
} from '../../src/utils/food/portionNormalization.ts';

test('parseStoredPortions reads a list or its JSON text and drops unusable rows', () => {
  const rows = [
    { id: 'cup', label: '1 cup', grams: '240' },
    { id: 'bad', label: 'No weight', grams: 0 },
    { label: 'No id', grams: 10 },
    null,
  ];
  const expected = [{ id: 'cup', label: '1 cup', grams: 240 }];
  assert.deepEqual(parseStoredPortions(rows), expected);
  assert.deepEqual(parseStoredPortions(JSON.stringify(rows)), expected);
  for (const value of [null, '', 'not json', '{}', 5]) {
    assert.deepEqual(parseStoredPortions(value), []);
  }
});

test('normalizePortionUnit lowercases and trims values', () => {
  assert.equal(normalizePortionUnit('  TbSp  '), 'tbsp');
  assert.equal(normalizePortionUnit('tasang-gatas'), 'tasang gatas');
  assert.equal(normalizePortionUnit(null), '');
});

test('resolveEntryGrams prioritizes explicit grams', () => {
  const resolved = resolveEntryGrams({ grams: 185, quantity: 2, unit: 'cup' });

  assert.equal(resolved.grams, 185);
  assert.equal(resolved.method, 'explicit_grams');
  assert.equal(resolved.assumed, false);
});

test('resolveEntryGrams resolves quantity and unit when grams missing', () => {
  const resolved = resolveEntryGrams({ quantity: 2, unit: 'tbsp' });

  assert.equal(resolved.grams, 30);
  assert.equal(resolved.method, 'quantity_unit:tbsp');
  assert.equal(resolved.assumed, true);
});

test('resolveEntryGrams falls back to default grams for unknown units', () => {
  const resolved = resolveEntryGrams(
    { quantity: 3, unit: 'scoop' },
    { fallbackGrams: 120 }
  );

  assert.equal(resolved.grams, 120);
  assert.equal(resolved.method, 'fallback_default');
  assert.equal(resolved.assumed, true);
});

test('resolveEntryGrams resolves PH locale units and plating conventions', () => {
  const tasa = resolveEntryGrams({ quantity: 1, unit: 'tasa' });
  const kutsara = resolveEntryGrams({ quantity: 2, unit: 'kutsara' });
  const kutsarita = resolveEntryGrams({ quantity: 3, unit: 'kutsarita' });
  const tasangGatas = resolveEntryGrams({ quantity: 1, unit: 'tasang-gatas' });
  const pulutan = resolveEntryGrams({ quantity: 1, unit: 'pulutan portion' });
  const bilao = resolveEntryGrams({ quantity: 1, unit: 'bilao' });

  assert.equal(tasa.grams, 240);
  assert.equal(kutsara.grams, 30);
  assert.equal(kutsarita.grams, 15);
  assert.equal(tasangGatas.grams, 240);
  assert.equal(pulutan.grams, 90);
  assert.equal(bilao.grams, 1400);
});

test('scaleMacrosFromPer100g scales and rounds correctly', () => {
  const scaled = scaleMacrosFromPer100g(
    { calories: 165, protein: 31, carbs: 0, fats: 3.6 },
    150
  );

  assert.deepEqual(scaled, {
    calories: 248,
    protein: 46.5,
    carbs: 0,
    fats: 5.4,
    fiber: null,
    sodium: null,
    saturatedFats: null,
    sugars: null,
  });
});

test('scaleMacrosFromPer100g scales micro nutrients and preserves untracked nulls', () => {
  const scaled = scaleMacrosFromPer100g(
    {
      calories: 200,
      protein: 10,
      carbs: 30,
      fats: 5,
      fiber: 3.25,
      sodium: 42.8,
      saturatedFats: 1.5,
      sugars: 7,
    },
    50
  );

  assert.equal(scaled.calories, 100);
  assert.equal(scaled.fiber, 1.6);
  assert.equal(scaled.sodium, 21);
  assert.equal(scaled.saturatedFats, 0.8);
  assert.equal(scaled.sugars, 3.5);
});
