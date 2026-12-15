import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  MAX_CUSTOM_TDEE_MODIFIER_PERCENT,
  MIN_CUSTOM_TDEE_MODIFIER_PERCENT,
  calculateCustomTdeeModifierCalories,
  clampCustomTdeeModifierPercent,
  formatCustomTdeeModifierPercent,
  resolveCustomTdeeModifier,
} from '../../src/utils/calculations/customTdeeModifier.js';

test('clampCustomTdeeModifierPercent clamps within [-25, 25], avoids -0, and falls back cleanly', () => {
  assert.equal(MIN_CUSTOM_TDEE_MODIFIER_PERCENT, -25);
  assert.equal(MAX_CUSTOM_TDEE_MODIFIER_PERCENT, 25);
  assert.equal(DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT, 0);

  assert.equal(clampCustomTdeeModifierPercent(10), 10);
  assert.equal(clampCustomTdeeModifierPercent(-3), -3);
  assert.equal(clampCustomTdeeModifierPercent(40), 25);
  assert.equal(clampCustomTdeeModifierPercent(-40), -25);
  assert.equal(clampCustomTdeeModifierPercent(10.6), 11);
  assert.equal(Object.is(clampCustomTdeeModifierPercent(-0.1), 0), true);
  assert.equal(Object.is(clampCustomTdeeModifierPercent(-0), 0), true);

  assert.equal(clampCustomTdeeModifierPercent(null), 0);
  assert.equal(clampCustomTdeeModifierPercent(undefined), 0);
  assert.equal(clampCustomTdeeModifierPercent(''), 0);
  assert.equal(clampCustomTdeeModifierPercent('abc', 5), 5);
});

test('formatCustomTdeeModifierPercent formats signed percentages', () => {
  assert.equal(formatCustomTdeeModifierPercent(10), '+10%');
  assert.equal(formatCustomTdeeModifierPercent(-3), '-3%');
  assert.equal(formatCustomTdeeModifierPercent(0), '0%');
  assert.equal(formatCustomTdeeModifierPercent(99), '+25%');
  assert.equal(formatCustomTdeeModifierPercent(-99), '-25%');
});

test('resolveCustomTdeeModifier reads userData and honors context overrides', () => {
  assert.deepEqual(resolveCustomTdeeModifier({}), {
    enabled: false,
    percent: 0,
  });

  assert.deepEqual(
    resolveCustomTdeeModifier({
      userData: {
        customTdeeModifierEnabled: false,
        customTdeeModifierPercent: 10,
      },
    }),
    { enabled: false, percent: 0 }
  );

  assert.deepEqual(
    resolveCustomTdeeModifier({
      userData: {
        customTdeeModifierEnabled: true,
        customTdeeModifierPercent: 10,
      },
    }),
    { enabled: true, percent: 10 }
  );

  assert.deepEqual(
    resolveCustomTdeeModifier({
      userData: {
        customTdeeModifierEnabled: true,
        customTdeeModifierPercent: 10,
      },
      customTdeeModifierContext: { enabled: false },
    }),
    { enabled: false, percent: 0 }
  );

  assert.deepEqual(
    resolveCustomTdeeModifier({
      userData: {
        customTdeeModifierEnabled: false,
        customTdeeModifierPercent: 10,
      },
      customTdeeModifierContext: { enabled: true, percent: -3 },
    }),
    { enabled: true, percent: -3 }
  );
});

test('calculateCustomTdeeModifierCalories scales baseline TDEE and rounds', () => {
  assert.equal(calculateCustomTdeeModifierCalories(2500, 10), 250);
  assert.equal(calculateCustomTdeeModifierCalories(2500, -3), -75);
  assert.equal(calculateCustomTdeeModifierCalories(2500, 0), 0);
  assert.equal(calculateCustomTdeeModifierCalories(0, 10), 0);
  assert.equal(calculateCustomTdeeModifierCalories(-100, 10), 0);
});
