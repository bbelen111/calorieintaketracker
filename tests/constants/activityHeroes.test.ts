import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ACTIVITY_HERO_DEFINITIONS,
  DEFAULT_ACTIVITY_HERO_ORDER,
  isSameActivityHeroOrder,
  moveActivityHero,
  normalizeActivityHeroOrder,
} from '../../src/constants/activity/activityHeroes.ts';
import type { ActivityHeroKey } from '../../src/types/userData.ts';

const ORDER = [...DEFAULT_ACTIVITY_HERO_ORDER];

test('every activity hero has a label and a description', () => {
  for (const key of DEFAULT_ACTIVITY_HERO_ORDER) {
    assert.ok(ACTIVITY_HERO_DEFINITIONS[key].label, key);
    assert.ok(ACTIVITY_HERO_DEFINITIONS[key].description, key);
  }
});

test('normalizeActivityHeroOrder keeps a valid re-order', () => {
  const reordered = [...ORDER].reverse();
  assert.deepEqual(normalizeActivityHeroOrder(reordered), reordered);
});

test('normalizeActivityHeroOrder falls back to default for unusable values', () => {
  for (const value of [undefined, null, 'steps', {}, []]) {
    assert.deepEqual(normalizeActivityHeroOrder(value), ORDER);
  }
});

test('normalizeActivityHeroOrder drops duplicates and unknown keys and appends missing heroes', () => {
  assert.deepEqual(
    normalizeActivityHeroOrder(['cardio', 'cardio', 'made-up']),
    ['cardio', 'steps', 'workout']
  );
});

test('moveActivityHero moves one hero and shifts the others', () => {
  assert.deepEqual(moveActivityHero(ORDER, 'cardio', 0), [
    'cardio',
    'steps',
    'workout',
  ]);
  assert.deepEqual(moveActivityHero(ORDER, 'steps', 2), [
    'workout',
    'cardio',
    'steps',
  ]);
});

test('moveActivityHero returns the same order when nothing would move', () => {
  assert.equal(moveActivityHero(ORDER, 'steps', -1), ORDER);
  assert.equal(moveActivityHero(ORDER, 'cardio', 9), ORDER);
  assert.equal(moveActivityHero(ORDER, 'made-up' as ActivityHeroKey, 1), ORDER);
});

test('isSameActivityHeroOrder compares order, not just membership', () => {
  assert.equal(isSameActivityHeroOrder(ORDER, [...ORDER]), true);
  assert.equal(isSameActivityHeroOrder(ORDER, [...ORDER].reverse()), false);
  assert.equal(isSameActivityHeroOrder(undefined, ORDER), false);
});
