import test from 'node:test';
import assert from 'node:assert/strict';

import { describeTargetSwitchConfirmation } from '../../src/utils/calculations/calorieTargetPresentation.ts';
import { createUnitFormatter } from '../../src/utils/units/unitFormatter.ts';

const kcalEnergy = createUnitFormatter({ energy: 'kcal' }).energy;
const kjEnergy = createUnitFormatter({ energy: 'kJ' }).energy;

test('describeTargetSwitchConfirmation formats connected step_range with positive, negative, and zero deltas', () => {
  const positive = describeTargetSwitchConfirmation({
    option: { type: 'step_range', steps: '12k', targetCalories: 3074 },
    currentTargetCalories: 3019,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(positive.targetName, '12k steps');
  assert.equal(positive.title, 'Switch to 12k steps?');
  assert.equal(positive.comparisonText, '3,019 → 3,074 kcal');
  assert.equal(positive.deltaText, '+55');
  assert.match(positive.impactMessage, /live steps pass 12k/i);
  assert.match(positive.impactMessage, /Past days aren't affected/i);

  const negative = describeTargetSwitchConfirmation({
    option: { type: 'step_range', steps: '8k', targetCalories: 2950 },
    currentTargetCalories: 3019,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(negative.comparisonText, '3,019 → 2,950 kcal');
  assert.equal(negative.deltaText, '-69');

  const zero = describeTargetSwitchConfirmation({
    option: { type: 'step_range', steps: '10k', targetCalories: 3019 },
    currentTargetCalories: 3019,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(zero.comparisonText, '3,019 → 3,019 kcal');
  assert.equal(zero.deltaText, null);
});

test('describeTargetSwitchConfirmation tailors copy for live_steps, step_goal, average_steps, and offline', () => {
  const live = describeTargetSwitchConfirmation({
    option: { type: 'live_steps', steps: 6420, targetCalories: 2292 },
    currentTargetCalories: 2435,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(live.title, 'Switch to Live Steps?');
  assert.match(live.impactMessage, /real time/i);
  assert.match(live.impactMessage, /matching your Daily Ledger/i);

  const goal = describeTargetSwitchConfirmation({
    option: { type: 'step_goal', steps: 10000, targetCalories: 2435 },
    currentTargetCalories: 2292,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(goal.title, 'Switch to Daily Step Goal?');
  assert.match(goal.impactMessage, /live steps pass your plan/i);

  const avg7d = describeTargetSwitchConfirmation({
    option: {
      type: 'average_steps',
      windowKey: '7d',
      steps: 9200,
      targetCalories: 2403,
    },
    currentTargetCalories: 2292,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(avg7d.title, 'Switch to 7d avg?');

  const avg30d = describeTargetSwitchConfirmation({
    option: {
      type: 'average_steps',
      windowKey: '30d',
      steps: 8600,
      targetCalories: 2379,
    },
    currentTargetCalories: 2403,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(avg30d.title, 'Switch to 30d avg?');

  const avgNoWindow = describeTargetSwitchConfirmation({
    option: { type: 'average_steps', steps: 8600, targetCalories: 2379 },
    currentTargetCalories: 2403,
    healthSyncConnected: true,
    energy: kcalEnergy,
  });
  assert.equal(avgNoWindow.title, 'Switch to Average Steps?');

  const offline = describeTargetSwitchConfirmation({
    option: { type: 'step_range', steps: '12k', targetCalories: 3074 },
    currentTargetCalories: 3019,
    healthSyncConnected: false,
    energy: kcalEnergy,
  });
  assert.match(offline.impactMessage, /Est\./);
  assert.match(offline.impactMessage, /TDEE and Daily Ledger/i);
});

test('describeTargetSwitchConfirmation handles missing current target and kJ units', () => {
  const noCurrent = describeTargetSwitchConfirmation({
    option: { type: 'step_goal', steps: 10000, targetCalories: 2435 },
    currentTargetCalories: null,
    healthSyncConnected: null,
    energy: kcalEnergy,
  });
  assert.equal(noCurrent.comparisonText, '2,435 kcal');
  assert.equal(noCurrent.deltaText, null);

  const kj = describeTargetSwitchConfirmation({
    option: { type: 'step_range', steps: '12k', targetCalories: 2500 },
    currentTargetCalories: 2000,
    healthSyncConnected: true,
    energy: kjEnergy,
  });
  assert.equal(
    kj.comparisonText,
    `${kjEnergy.value(2000)} → ${kjEnergy.value(2500)} kJ`
  );
  assert.equal(kj.deltaText, kjEnergy.value(500, { signed: true }));
});
