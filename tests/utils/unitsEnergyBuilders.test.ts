import test from 'node:test';
import assert from 'node:assert/strict';

import { goals } from '../../src/constants/goals/goals.ts';
import { DEFAULT_UNIT_PREFERENCES } from '../../src/constants/units/units.ts';
import { createUnitFormatter } from '../../src/utils/units/unitFormatter.ts';
import {
  describeActiveGoalTarget,
  describeGoal,
} from '../../src/utils/units/goalDescription.ts';
import { describeGoalTarget } from '../../src/utils/calculations/dayLedgerPresentation.ts';
import { buildHeroActionModel } from '../../src/utils/calculations/heroActionMetrics.ts';
import { formatEnergyFieldValue } from '../../src/utils/food/nutrientPicker.ts';
import { getSortLabel } from '../../src/utils/food/foodListing.ts';
import type { UnitPreferences, UserData } from '../../src/types/userData.ts';
import type { DeficitKcal } from '../../src/types/primitives.ts';

type HeroInput = NonNullable<Parameters<typeof buildHeroActionModel>[0]>;

const KJ_PREFERENCES = {
  ...DEFAULT_UNIT_PREFERENCES,
  energy: 'kJ',
} as Partial<UnitPreferences>;
const KJ = createUnitFormatter(KJ_PREFERENCES);
const METRIC = createUnitFormatter(DEFAULT_UNIT_PREFERENCES);

const hero = (
  metric: string,
  inputs: Partial<HeroInput> = {},
  userData: HeroInput['userData'] = {}
) =>
  buildHeroActionModel({
    metric,
    userData: {
      unitPreferences: KJ_PREFERENCES,
      ...userData,
    } as Partial<UserData>,
    todayKey: '2026-03-10',
    ...inputs,
  });

test('hero energy metrics are written in kilojoules', () => {
  const calories = hero('calories', { consumed: 500, calorieTarget: 2000 });
  assert.equal(calories.value, '2,092 / 8,368');
  assert.equal(calories.unit, 'kJ');
  assert.equal(calories.shortLabel, 'Energy logged');
  assert.equal(calories.primaryUnit, 'kJ');
  assert.equal(calories.caption, '6,276 left');
  // Progress is a ratio of the stored kcal.
  assert.equal(calories.progress, 25);

  const caloriesOver = hero('calories', {
    consumed: 2500,
    calorieTarget: 2000,
  });
  assert.equal(caloriesOver.caption, '2,092 over target');
  assert.equal(caloriesOver.tone, 'over');

  const left = hero('caloriesLeft', { consumed: 500.4, calorieTarget: 2000 });
  // The exact 1499.6 kcal, not the rounded 1500.
  assert.equal(left.value, '6,274');
  assert.equal(left.unit, 'kJ left');

  const leftOver = hero('caloriesLeft', {
    consumed: 2500,
    calorieTarget: 2000,
  });
  assert.equal(leftOver.shortLabel, 'Energy over target');
  assert.equal(leftOver.unit, 'kJ over target');
  assert.equal(leftOver.tone, 'over');

  const burn = hero('burn', { exerciseBurn: 100 });
  assert.equal(burn.unit, 'kJ burned');
  assert.equal(burn.value, '418');
});

test('hero energy metrics are unchanged in kcal', () => {
  const model = buildHeroActionModel({
    metric: 'calories',
    userData: {},
    consumed: 500.4,
    calorieTarget: 2000,
  });
  assert.equal(model.value, '500 / 2,000');
  assert.equal(model.ariaLabel, 'Calories today, 500 of 2000 kcal. Add meal');
});

test('ledger text converts from kcal', () => {
  assert.equal(METRIC.energy.value(300, { signed: true }), '+300');
  assert.equal(KJ.energy.value(300, { signed: true }), '+1,255');
  assert.equal(KJ.energy.value(-120, { signed: true }), '-502');
  assert.equal(KJ.energy.value(null, { signed: true }), '—');
  assert.equal(describeGoalTarget(300), '300 kcal deficit');
  assert.equal(describeGoalTarget(-500, KJ), '2,092 kJ surplus');
});

test('goal descriptions keep their text in kcal and convert in kJ', () => {
  assert.equal(
    describeGoal('cutting', goals.cutting, METRIC),
    '-300 kcal deficit'
  );
  assert.equal(describeGoal('cutting', goals.cutting, KJ), '-1,255 kJ deficit');
  assert.equal(
    describeGoal('aggressive_bulk', goals.aggressive_bulk, KJ),
    '+2,092 kJ surplus'
  );
  assert.equal(describeGoal('maintenance', goals.maintenance, KJ), 'At TDEE');
});

test('the active goal target writes a phase-owned delta out', () => {
  // Matches the goal: identical to describeGoal.
  assert.equal(
    describeActiveGoalTarget(
      'cutting',
      goals.cutting,
      METRIC,
      300 as DeficitKcal
    ),
    '-300 kcal deficit'
  );
  assert.equal(
    describeActiveGoalTarget('cutting', goals.cutting, METRIC, null),
    '-300 kcal deficit'
  );
  // A phase's smart delta differs from the nominal one.
  assert.equal(
    describeActiveGoalTarget(
      'cutting',
      goals.cutting,
      METRIC,
      550 as DeficitKcal
    ),
    '-550 kcal deficit'
  );
  assert.equal(
    describeActiveGoalTarget('bulking', goals.bulking, KJ, -400 as DeficitKcal),
    '+1,674 kJ surplus'
  );
  assert.equal(
    describeActiveGoalTarget(
      'cutting',
      goals.cutting,
      METRIC,
      0 as DeficitKcal
    ),
    'At TDEE'
  );
});

test('form energy fields and sort labels follow the unit', () => {
  assert.equal(formatEnergyFieldValue('250', METRIC.energy), '250 kcal');
  assert.equal(formatEnergyFieldValue('202.2', KJ.energy), '846 kJ');
  assert.equal(formatEnergyFieldValue('', KJ.energy), '0 kJ');
  assert.equal(getSortLabel('calories', 'asc', KJ.energy.noun), 'Energy ↑');
  assert.equal(getSortLabel('protein', 'desc', KJ.energy.noun), 'Protein ↓');
  assert.equal(getSortLabel('calories', 'asc'), 'Calories ↑');
});
