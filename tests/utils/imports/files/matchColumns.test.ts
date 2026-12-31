import assert from 'node:assert/strict';
import test from 'node:test';
import { cardioTypes } from '../../../../src/constants/cardio/cardioTypes.ts';
import { toFileTable } from '../../../../src/utils/imports/files/fileTable.ts';
import {
  getDateOrder,
  getMissing,
  getUnits,
  needsTimeZone,
  readMatchedTable,
  suggestMatch,
} from '../../../../src/utils/imports/files/matchColumns.ts';
import { parseCsv } from '../../../../src/utils/imports/files/parseCsv.ts';
import type { ColumnMatch } from '../../../../src/utils/imports/files/matchColumns.ts';
import type { FileTable } from '../../../../src/utils/imports/files/fileTable.ts';

const table = (text: string): FileTable => {
  const result = toFileTable('test.csv', parseCsv(text));
  assert.ok(result);
  return result;
};
const read = (list: FileTable, match: Partial<ColumnMatch> = {}) =>
  readMatchedTable(
    list,
    { ...suggestMatch(list), ...match },
    { sourceLabel: 'test.csv', cardioTypes, isHeartRateTracked: true }
  );

test('a clear list needs no answers', () => {
  const list = table(
    'Date,Weight (lbs),Body fat %\n2026-06-01,180,18.2\n2026-06-02,,18'
  );
  const match = suggestMatch(list);
  assert.deepEqual(match.kinds, ['weight', 'bodyFat']);
  assert.deepEqual(getMissing(list, match), []);
  const { weight, bodyFat } = read(list);
  assert.equal(weight?.length, 1);
  assert.equal(weight?.[0]?.value.toFixed(1), '81.6');
  assert.equal(bodyFat?.length, 2);
});

test('an unclear unit and date order have to be answered', () => {
  const list = table('Date,Weight\n03/04/2026,180\n04/05/2026,179');
  const match = suggestMatch(list);
  assert.equal(getDateOrder(list, match), 'unclear');
  assert.deepEqual(getMissing(list, match), [
    'the date order',
    'the weight unit',
  ]);
  const answered: ColumnMatch = {
    ...match,
    dateOrder: 'mdy',
    units: { weight: 'kg' },
  };
  assert.deepEqual(getMissing(list, answered), []);
  assert.deepEqual(
    read(list, answered).weight?.map(({ date, value }) => [date, value]),
    [
      ['2026-03-04', 180],
      ['2026-04-05', 179],
    ]
  );
});

test('a unit in the cells counts too', () => {
  const list = table('Date,Weight\n2026-06-01,82.4kg');
  assert.deepEqual(getUnits(list, suggestMatch(list), 'weight'), ['kg']);
  assert.equal(read(list).weight?.[0]?.value, 82.4);
});

test('food per meal: one entry each, unknown nutrients stay unknown', () => {
  const list = table(
    'Date,Meal,Calories,Fat (g),Carbohydrates (g),Protein (g)\n2026-06-01,Lunch,640,20,70,40\n2026-06-01,Snacks,200,,,'
  );
  assert.deepEqual(suggestMatch(list).kinds, ['food']);
  const [lunch, snacks] = read(list).food ?? [];
  assert.deepEqual(
    [lunch?.name, lunch?.mealType, lunch?.grams, lunch?.calories, lunch?.fiber],
    ['Lunch (imported)', 'lunch', null, 640, null]
  );
  assert.equal(snacks?.mealType, 'other');
});

test('energy in kJ is converted', () => {
  const list = table('Date,Energy (kJ)\n2026-06-01,8368');
  const [day] = read(list).food ?? [];
  assert.equal(Math.round(day?.calories ?? 0), 2000);
  assert.equal(day?.name, 'Daily total (imported)');
});

test('workouts: calories burned are not food, times can be UTC', () => {
  const list = table(
    'Activity Date,Activity Name,Activity Type,Elapsed Time,Distance,Calories,Average Heart Rate\n"Jun 1, 2026, 5:14:22 AM",Morning,Run,2400,6.5,480,148\n"Jun 2, 2026, 5:00:00 AM",Club,Padel,3600,,500'
  );
  const match = suggestMatch(list);
  assert.deepEqual(match.kinds, ['workouts']);
  assert.ok(needsTimeZone(list, match));
  assert.deepEqual(getMissing(list, match), [
    'the duration unit',
    'the distance unit',
  ]);
  const { workouts = [] } = read(list, {
    units: { duration: 's', distance: 'km' },
    isUtc: true,
  });
  const [run, padel] = workouts;
  assert.equal(run?.startMs, Date.UTC(2026, 5, 1, 5, 14, 22));
  assert.equal(run?.type, 'road_run');
  assert.equal(run?.draft.metrics?.distanceMeters, 6500);
  assert.equal(run?.draft.averageHeartRate, 148);
  assert.equal(run?.draft.heartRateSource, 'file');
  assert.equal(padel?.type, null);
  assert.equal(padel?.draft.averageHeartRate, undefined);
  assert.equal(padel?.draft.metrics, undefined);
});

test('the weight on the bar is not suggested as body weight', () => {
  const list = table(
    'Date,Workout Name,Duration,Exercise Name,Weight,Reps\n2026-06-01,Push,1:02:00,Bench,80,8'
  );
  assert.deepEqual(suggestMatch(list).kinds, ['workouts']);
});

test('a portion in grams is not body weight either', () => {
  const list = table('Date,Food,Weight (g),Calories\n2026-06-01,Rice,200,260');
  assert.deepEqual(suggestMatch(list).kinds, ['food']);
});

test('unreadable values stay visible to the plan', () => {
  const list = table('Date,Weight (kg)\nsoon,80\n2026-06-02,n/a');
  const { weight = [] } = read(list);
  assert.equal(weight[0]?.date, 'soon');
  assert.ok(Number.isNaN(weight[1]?.value));
});

test('resting heart rate and VO2 max: either column is enough', () => {
  const list = table(
    'Date,Resting Heart Rate (bpm),VO2Max\n2026-06-01,52,48.5\n2026-06-02,,49\n2026-06-03,53,'
  );
  const match = suggestMatch(list);
  assert.deepEqual(match.kinds, ['heartRate']);
  assert.deepEqual(getMissing(list, match), []);
  const { heartRate, problems } = read(list);
  assert.deepEqual(heartRate, [
    { date: '2026-06-01', restingHr: 52, vo2Max: 48.5 },
    { date: '2026-06-02', restingHr: null, vo2Max: 49 },
    { date: '2026-06-03', restingHr: 53, vo2Max: null },
  ]);
  assert.deepEqual(problems, []);
  assert.deepEqual(suggestMatch(table('Day,RHR\n2026-06-01,52')).kinds, [
    'heartRate',
  ]);
});

test('a plain heart rate column is not taken for the resting one', () => {
  const list = table('Date,Heart rate\n2026-06-01,71');
  const match = suggestMatch(list);
  assert.deepEqual(match.kinds, []);
  assert.deepEqual(getMissing(list, { ...match, kinds: ['heartRate'] }), [
    'the resting heart rate or VO2 max column',
  ]);
});

test('an average resting heart rate is not a workout average', () => {
  const list = table('Date,Average Resting Heart Rate\n2026-06-01,52');
  assert.deepEqual(suggestMatch(list).columns, { date: 0, restingHr: 1 });
});

test('one resting value per day: the first; a pulse log is reported', () => {
  const list = table(
    `Date,Time,Resting HR
2026-06-01,21:00,60
2026-06-01,07:00,52
2026-06-02,07:00,190
2026-06-03,07:00,oops
${[1, 2, 3, 4].map((hour) => `2026-06-04,0${hour}:00,5${hour}`).join('\n')}`
  );
  const { heartRate, problems = [] } = read(list);
  assert.deepEqual(heartRate, [
    { date: '2026-06-01', restingHr: 52, vo2Max: null },
  ]);
  assert.deepEqual(
    problems.map(({ kind, label }) => [kind, label]),
    [
      ['heartRate', '2026-06-02'],
      ['heartRate', '2026-06-03'],
      ['heartRate', '2026-06-04'],
    ]
  );
});

test('nothing recognised asks what is in the file', () => {
  const list = table('A,B\n1,2');
  assert.deepEqual(getMissing(list, suggestMatch(list)), [
    'what is in the file',
  ]);
});
