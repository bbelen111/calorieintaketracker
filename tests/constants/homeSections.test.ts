import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_HOME_SECTION_ORDER,
  HOME_SECTION_DEFINITIONS,
  isSameHomeSectionOrder,
  moveHomeSection,
  normalizeHomeSectionOrder,
} from '../../src/constants/appearance/homeSections.ts';
import type { HomeSectionKey } from '../../src/types/userData.ts';

const ORDER = [...DEFAULT_HOME_SECTION_ORDER];

test('every home section has a label and a description', () => {
  for (const key of DEFAULT_HOME_SECTION_ORDER) {
    assert.ok(HOME_SECTION_DEFINITIONS[key].label, key);
    assert.ok(HOME_SECTION_DEFINITIONS[key].description, key);
  }
});

test('normalizeHomeSectionOrder keeps a valid re-order', () => {
  const reordered = [...ORDER].reverse();
  assert.deepEqual(normalizeHomeSectionOrder(reordered), reordered);
});

test('normalizeHomeSectionOrder falls back to default for unusable values', () => {
  for (const value of [undefined, null, 'progress', {}, []]) {
    assert.deepEqual(normalizeHomeSectionOrder(value), ORDER);
  }
});

test('normalizeHomeSectionOrder drops duplicates and unknown keys and appends missing sections', () => {
  assert.deepEqual(
    normalizeHomeSectionOrder(['calorieMap', 'calorieMap', 'made-up']),
    ['calorieMap', 'progress', 'quickStart']
  );
});

test('moveHomeSection moves one section and shifts the others', () => {
  assert.deepEqual(moveHomeSection(ORDER, 'calorieMap', 0), [
    'calorieMap',
    'progress',
    'quickStart',
  ]);
  assert.deepEqual(moveHomeSection(ORDER, 'progress', 2), [
    'quickStart',
    'calorieMap',
    'progress',
  ]);
});

test('moveHomeSection returns the same order when nothing would move', () => {
  assert.equal(moveHomeSection(ORDER, 'progress', -1), ORDER);
  assert.equal(moveHomeSection(ORDER, 'calorieMap', 9), ORDER);
  assert.equal(moveHomeSection(ORDER, 'made-up' as HomeSectionKey, 1), ORDER);
});

test('isSameHomeSectionOrder compares order, not just membership', () => {
  assert.equal(isSameHomeSectionOrder(ORDER, [...ORDER]), true);
  assert.equal(isSameHomeSectionOrder(ORDER, [...ORDER].reverse()), false);
  assert.equal(isSameHomeSectionOrder(undefined, ORDER), false);
});
