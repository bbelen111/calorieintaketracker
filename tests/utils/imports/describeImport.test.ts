import assert from 'node:assert/strict';
import test from 'node:test';
import {
  describeImportCounts,
  describeImportItem,
  groupImportPlan,
  listFoodApps,
  listUntypedWorkouts,
} from '../../../src/utils/imports/describeImport.ts';
import { createUnitFormatter } from '../../../src/utils/units/unitFormatter.ts';
import type { ImportPlan, ImportPlanItem } from '../../../src/types/imports.ts';
import type { DateKey } from '../../../src/types/primitives.ts';

const weighIn = (
  date: string,
  status: ImportPlanItem['status']
): ImportPlanItem => ({
  id: `weight:${date}`,
  kind: 'weight',
  date: date as DateKey,
  status,
  incoming: 80,
  current: status === 'clash' ? 82 : null,
});

test('describeImportCounts names one record and several, in a fixed order', () => {
  assert.equal(
    describeImportCounts({ workouts: 2, bodyFat: 1, weight: 41, steps: 0 }),
    '41 weigh-ins, 1 body fat reading and 2 workouts'
  );
  assert.equal(describeImportCounts({}), '');
});

test('listFoodApps lists the apps of shared days and which one they all use', () => {
  const day = (date: string, app: string, names: string[]): ImportPlanItem => ({
    id: `food:${date}`,
    kind: 'food',
    date: date as DateKey,
    status: 'new',
    incoming: {},
    current: null,
    app,
    apps: names.map((name) => ({ name, meals: {} })),
  });
  assert.deepEqual(
    listFoodApps([
      day('2026-01-01', 'A', ['A', 'B']),
      day('2026-01-02', 'A', ['A', 'B', 'C']),
      day('2026-01-03', 'D', []),
      weighIn('2026-01-04', 'new'),
    ]),
    [
      { name: 'A', days: 2, isUsed: true },
      { name: 'B', days: 2, isUsed: false },
      { name: 'C', days: 1, isUsed: false },
    ]
  );
});

test('describeImportItem uses the chosen units', () => {
  const item = weighIn('2026-01-02', 'clash');
  assert.deepEqual(describeImportItem(item, createUnitFormatter(null)), {
    incoming: '80 kg',
    current: '82 kg',
  });
  assert.deepEqual(
    describeImportItem(item, createUnitFormatter({ bodyWeight: 'lb' })),
    { incoming: '176.4 lb', current: '180.8 lb' }
  );
});

test('groupImportPlan splits a kind by status, newest first', () => {
  const plan: ImportPlan = {
    sourceLabel: 'Health Connect',
    items: [
      weighIn('2026-01-01', 'new'),
      weighIn('2026-01-02', 'clash'),
      weighIn('2026-01-03', 'same'),
      weighIn('2026-01-04', 'new'),
    ],
    problems: [{ kind: 'bodyFat', label: '2026-01-05', reason: 'Too high' }],
  };
  const [weight, bodyFat, ...rest] = groupImportPlan(plan);

  assert.equal(rest.length, 0);
  assert.deepEqual(
    weight?.fresh.map(({ date }) => date),
    ['2026-01-04', '2026-01-01']
  );
  assert.equal(weight?.clashes.length, 1);
  assert.equal(weight?.sameCount, 1);
  assert.equal(bodyFat?.kind, 'bodyFat');
  assert.equal(bodyFat?.problems.length, 1);
});

test('listUntypedWorkouts asks once per activity, the most frequent first', () => {
  const workout = (
    key: string,
    label: string,
    type: string | null = null
  ): ImportPlanItem => ({
    id: `workouts:${key}`,
    kind: 'workouts',
    date: '2026-06-01' as DateKey,
    status: 'new',
    incoming: {
      key,
      kind: 'cardio',
      date: '2026-06-01',
      startMs: null,
      label,
      type,
      draft: {},
    },
    current: null,
  });
  const untyped = listUntypedWorkouts([
    workout('a', 'Running', 'road_run'),
    workout('b', 'Golf'),
    workout('c', 'Padel'),
    workout('d', 'Padel'),
    weighIn('2026-06-01', 'new'),
  ]);
  assert.deepEqual(
    untyped.map(({ label, count }) => [label, count]),
    [
      ['Padel', 2],
      ['Golf', 1],
    ]
  );
});
