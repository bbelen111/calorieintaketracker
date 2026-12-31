import assert from 'node:assert/strict';
import test from 'node:test';

import '../../helpers/capacitorShims.ts';
import { cardioTypes } from '../../../src/constants/cardio/cardioTypes.ts';
import { getDefaultEnergyMapData } from '../../../src/utils/data/storage.ts';
import {
  chooseFoodApp,
  countImportWrite,
  getDefaultSelection,
  getWorkoutTypeKey,
  planImport,
  resolveImportWrite,
} from '../../../src/utils/imports/planImport.ts';
import type {
  ImportCandidates,
  WorkoutCandidate,
} from '../../../src/types/imports.ts';
import type { DateKey } from '../../../src/types/primitives.ts';
import type { UserData } from '../../../src/types/userData.ts';

const TODAY = '2026-06-15' as DateKey;
const HOUR = 3_600_000;
const START = new Date(2026, 5, 10, 18, 0).getTime();

const user = (overrides: Record<string, unknown> = {}) =>
  ({ ...getDefaultEnergyMapData(), ...overrides }) as UserData;

const plan = (
  candidates: Partial<ImportCandidates>,
  overrides: Record<string, unknown> = {}
) => planImport({ sourceLabel: 'Test', ...candidates }, user(overrides), TODAY);

const statuses = (result: ReturnType<typeof plan>) =>
  Object.fromEntries(result.items.map(({ id, status }) => [id, status]));

const run = (fields: Partial<WorkoutCandidate> = {}): WorkoutCandidate => ({
  key: 'watch-1',
  kind: 'cardio',
  date: '2026-06-10',
  startMs: START,
  label: 'Running',
  type: 'road_run',
  draft: {
    startTime: '18:00',
    startedAt: START,
    activeDurationSeconds: 3600,
  },
  ...fields,
});

const session = (startTime: string, seconds: number, fields = {}) => ({
  id: `crd_${startTime}`,
  date: '2026-06-10',
  type: 'road_run',
  startTime,
  activeDurationSeconds: seconds,
  intensity: 'moderate',
  effortType: 'intensity',
  ...fields,
});

const food = (fields = {}) => ({
  date: '2026-06-10',
  mealType: 'lunch',
  name: 'Rice',
  grams: 200,
  calories: 260,
  protein: 5,
  carbs: 56,
  fats: 1,
  ...fields,
});

test('weigh-ins are new, already there or a clash', () => {
  const result = plan(
    {
      weight: [
        { date: '2026-06-01', value: 80 },
        { date: '2026-06-02', value: 79.98 },
        { date: '2026-06-03', value: 82 },
      ],
    },
    {
      weightEntries: [
        { date: '2026-06-02', weight: 80 },
        { date: '2026-06-03', weight: 80 },
      ],
    }
  );
  assert.deepEqual(statuses(result), {
    'weight:2026-06-01': 'new',
    'weight:2026-06-02': 'same',
    'weight:2026-06-03': 'clash',
  });
  assert.deepEqual([...getDefaultSelection(result)], ['weight:2026-06-01']);
});

test('one reading a day: the first, from the source with the most days', () => {
  const reading = (
    date: string,
    value: number,
    hour: number,
    source: string
  ) => ({
    date,
    value,
    timeMs: Date.parse(`${date}T00:00:00Z`) + hour * HOUR,
    source,
  });
  const { items } = plan({
    weight: [
      reading('2026-06-01', 81, 20, 'scale'),
      reading('2026-06-01', 80, 7, 'scale'),
      reading('2026-06-01', 75, 5, 'other'),
      reading('2026-06-02', 79, 7, 'scale'),
      reading('2026-06-03', 70, 7, 'other'),
      reading('2026-06-04', 78, 7, 'scale'),
    ],
  });
  assert.deepEqual(
    items.map(({ incoming }) => incoming),
    [80, 79, 70, 78]
  );
});

test('impossible values and dates are reported, never clamped', () => {
  const { items, problems } = plan({
    weight: [
      { date: '2026-06-01', value: 500 },
      { date: '2026-02-31', value: 80 },
      { date: 'soon', value: 80 },
      { date: '2026-06-16', value: 80 },
      { date: '2026-06-02', value: Number.NaN },
    ],
    bodyFat: [{ date: '2026-06-01', value: 0.2 }],
    food: [food({ calories: Number.NaN }), food({ calories: 90_000 })],
  });
  assert.equal(items.length, 0);
  assert.equal(problems.length, 8);
});

test('food is decided a whole day at a time', () => {
  const logged = {
    '2026-06-10': { lunch: [{ id: 1, name: 'Rice', calories: 260 }] },
    '2026-06-11': { lunch: [{ id: 1, name: 'Soup', calories: 100 }] },
    '2026-06-12': { lunch: [] },
  };
  const result = plan(
    {
      food: ['2026-06-10', '2026-06-11', '2026-06-12', '2026-06-13'].map(
        (date) => food({ date })
      ),
    },
    { nutritionData: logged }
  );
  assert.deepEqual(Object.values(statuses(result)), [
    'same',
    'clash',
    'new',
    'new',
  ]);
});

test('a day takes the food of one app, and the user can switch it', () => {
  const result = plan({
    food: [
      food({ date: '2026-06-10', name: 'Once', app: 'Rare' }),
      food({ date: '2026-06-10', app: 'Main' }),
      food({ date: '2026-06-11', app: 'Main' }),
      food({ date: '2026-06-12', app: 'Rare' }),
      food({ date: '2026-06-13', app: 'Main' }),
    ],
  });
  const read = (current: typeof result) =>
    current.items.map((item) => {
      assert.ok(item.kind === 'food');
      return [item.app, item.apps.length, item.incoming.lunch.length];
    });
  assert.deepEqual(read(result), [
    ['Main', 2, 1],
    ['Main', 0, 1],
    ['Rare', 0, 1],
    ['Main', 0, 1],
  ]);
  const switched = chooseFoodApp(result, 'Rare');
  assert.deepEqual(read(switched)[0], ['Rare', 2, 1]);
  assert.deepEqual(read(switched)[1], ['Main', 0, 1]);
  assert.deepEqual(chooseFoodApp(result, 'Rare', 'food:2026-06-11'), result);

  const [saved] = resolveImportWrite(
    switched,
    getDefaultSelection(switched)
  ).food;
  assert.equal(saved.meals.lunch.length, 1);
  assert.equal(saved.meals.lunch[0].name, 'Once');
  assert.ok(!('app' in saved.meals.lunch[0]));
});

test('a day already taken from either app has nothing left to import', () => {
  const { items } = plan(
    {
      food: [
        food({ name: 'Mine', app: 'A' }),
        food({ name: 'Other', app: 'B' }),
      ],
    },
    {
      nutritionData: {
        [food().date]: {
          lunch: [{ id: 1, name: 'Other', calories: food().calories }],
        },
      },
    }
  );
  assert.equal(items[0].status, 'same');
});

test('missing nutrients stay unknown and unknown meals go to Other', () => {
  const { items } = plan({
    food: [food({ mealType: 'snacks', sodium: 0, grams: null })],
  });
  const [item] = items;
  assert.ok(item.kind === 'food');
  const [entry] = item.incoming.other;
  assert.equal(entry.fiber, null);
  assert.equal(entry.sodium, 0);
  assert.equal(entry.grams, null);
  assert.ok(!('mealType' in entry));
});

test('a workout overlapping a logged one is a clash; a nearby one is not', () => {
  const status = (startTime: string, seconds: number, fields = {}) =>
    plan(
      { workouts: [run()] },
      { cardioSessions: [session(startTime, seconds, fields)] }
    ).items[0].status;
  assert.equal(status('18:10', 3000), 'clash');
  assert.equal(status('18:45', 3600), 'new');
  assert.equal(status('08:00', 3600), 'new');
  assert.equal(status('08:00', 60, { healthWorkoutId: 'watch-1' }), 'same');
});

test('the overlap check spans both session lists and the import itself', () => {
  assert.equal(
    plan({ workouts: [run()] }, { trainingSessions: [session('18:00', 3600)] })
      .items[0].status,
    'clash'
  );
  const result = plan({
    workouts: [run(), run({ key: 'strava-1', startMs: START + 5000 })],
  });
  assert.deepEqual(Object.values(statuses(result)), ['new', 'clash']);
});

test('without a clock time, day and length decide', () => {
  const untimed = (seconds: number) =>
    plan(
      {
        workouts: [
          run({ startMs: null, draft: { activeDurationSeconds: seconds } }),
        ],
      },
      { cardioSessions: [session('07:00', 3600)] }
    ).items[0].status;
  assert.equal(untimed(3500), 'clash');
  assert.equal(untimed(1200), 'new');
});

test('steps: today is left alone, a partial sync is completed', () => {
  const result = plan(
    {
      steps: [
        '2026-06-11',
        '2026-06-12',
        '2026-06-13',
        '2026-06-14',
        TODAY,
      ].map((date) => ({ date, steps: 9000 })),
    },
    {
      stepEntries: [
        // More than the store's total, which leaves overlaps out.
        { date: '2026-06-11', steps: 9400, source: 'healthConnect' },
        { date: '2026-06-12', steps: 4000, source: 'healthConnect' },
        { date: '2026-06-13', steps: 4000, source: 'manual' },
        { date: '2026-06-14', steps: 9000, source: 'healthConnect' },
      ],
    }
  );
  assert.deepEqual(Object.values(statuses(result)), [
    'same',
    'new',
    'clash',
    'same',
  ]);
});

test('a manual resting heart rate is not up for replacement', () => {
  const manual = {
    date: '2026-06-10',
    restingHr: 55,
    restingHrMethod: 'manual',
    avgHr: null,
    minHr: null,
    maxHr: null,
    wakingAvgHr: null,
    vo2Max: null,
    updatedAt: 1,
  };
  const status = (fields: object) =>
    plan(
      { heartRate: [{ date: '2026-06-10', ...fields }] },
      { heartRateEntries: [manual] }
    ).items[0].status;
  assert.equal(status({ restingHr: 60, restingHrMethod: 'device' }), 'same');
  assert.equal(status({ avgHr: 80 }), 'new');
});

test('only ticked items are written, and a workout needs a type', () => {
  const padel = run({ key: 'padel', label: 'Padel', type: null });
  const result = plan({
    weight: [{ date: '2026-06-01', value: 80 }],
    workouts: [padel],
  });
  const all = new Set(result.items.map(({ id }) => id));
  assert.equal(countImportWrite(resolveImportWrite(result, new Set())), 0);
  assert.equal(countImportWrite(resolveImportWrite(result, all)), 1);

  const write = resolveImportWrite(result, all, {
    cardioTypes,
    chosenTypes: { [getWorkoutTypeKey(padel)]: 'road_run' },
  });
  assert.equal(write.cardio[0].session.type, 'road_run');
  assert.equal(write.cardio[0].session.healthWorkoutId, 'padel');
  assert.equal(write.cardio[0].session.endedAt, START + HOUR);
});

test('a file asks before it replaces a synced resting heart rate or VO2 max', () => {
  const status = (
    current: Record<string, unknown>,
    incoming: Record<string, unknown>,
    isFromFile = true
  ) =>
    plan(
      { isFromFile, heartRate: [{ date: '2026-06-10', ...incoming }] },
      { heartRateEntries: [{ date: '2026-06-10', ...current }] }
    ).items[0].status;
  const synced = { restingHr: 52, restingHrMethod: 'device' };
  assert.equal(status(synced, { restingHr: 55 }), 'clash');
  assert.equal(status(synced, { restingHr: 55 }, false), 'new');
  assert.equal(status(synced, { restingHr: 52 }), 'same');
  assert.equal(status(synced, { vo2Max: 48 }), 'new');
  assert.equal(status({ vo2Max: 47 }, { vo2Max: 48 }), 'clash');
  assert.equal(
    status({ ...synced, restingHrMethod: 'manual' }, { restingHr: 55 }),
    'same'
  );
});
