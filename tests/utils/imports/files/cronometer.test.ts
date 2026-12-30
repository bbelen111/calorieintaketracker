import assert from 'node:assert/strict';
import test from 'node:test';
import { cardioTypes } from '../../../../src/constants/cardio/cardioTypes.ts';
import {
  isCronometer,
  readCronometer,
} from '../../../../src/utils/imports/files/cronometer.ts';
import { toFileTable } from '../../../../src/utils/imports/files/fileTable.ts';
import { parseCsv } from '../../../../src/utils/imports/files/parseCsv.ts';

// Made-up rows under the real headers.
const table = (text: string) => {
  const result = toFileTable('test.csv', parseCsv(text));
  assert.ok(result);
  return result;
};

const servings =
  table(`Day,Time,Group,Food Name,Amount,Energy (kcal),Fiber (g),Carbs (g),Fat (g),Protein (g),Sodium (mg),Category
2026-06-01,,Breakfast,"Oats, rolled",60.00 g,227.40,6.1,40.6,3.9,7.9,3.6,Cereal
2026-06-01,,Snacks,Banana,"1.00 medium, 7""",105.02,,26.95,0.39,1.29,,Fruit
2026-06-02,,Lunch,Mystery,1.00 bowl,,,,,,,`);
const biometrics = table(`Day,Time,Metric,Unit,Amount
2026-06-01,07:10,Weight,lbs,180
2026-06-02,,Weight,kg,81.5
2026-06-02,,Body Fat,%,18.2
2026-06-02,,Blood Pressure,mmHg,120/80`);
const exercises = table(`Day,Time,Exercise,Minutes,Calories Burned,Group
2026-06-01,07:30,Running,30.00,-310.5,
soon,,Yoga,20,-60,`);

test('recognises its three lists and nothing else', () => {
  assert.ok([servings, biometrics, exercises].every(isCronometer));
  assert.equal(isCronometer(table('Date,Weight\n2026-06-01,80')), false);
});

test('servings: grams only for weights, missing nutrients stay unknown', () => {
  const { food = [] } = readCronometer([servings], cardioTypes);
  const [oats, banana, mystery] = food;
  assert.deepEqual(
    [oats?.date, oats?.mealType, oats?.name, oats?.grams, oats?.calories],
    ['2026-06-01', 'breakfast', 'Oats, rolled', 60, 227.4]
  );
  assert.deepEqual(
    [banana?.mealType, banana?.grams, banana?.fiber, banana?.sodium],
    ['other', null, null, null]
  );
  // The header isn't there at all.
  assert.equal(oats?.sugars, null);
  assert.ok(Number.isNaN(mystery?.calories));
});

test('biometrics: weight in kg, body fat, nothing else', () => {
  const { weight = [], bodyFat } = readCronometer([biometrics], cardioTypes);
  assert.equal(weight[0]?.value.toFixed(2), '81.65');
  assert.ok(weight[0]?.timeMs);
  assert.equal(weight[1]?.value, 81.5);
  assert.deepEqual(bodyFat, [
    { date: '2026-06-02', timeMs: null, value: 18.2 },
  ]);
});

test('exercises become workouts, an unreadable line is reported', () => {
  const { workouts = [], problems } = readCronometer([exercises], cardioTypes);
  assert.equal(workouts.length, 1);
  const [run] = workouts;
  assert.deepEqual(
    [
      run?.type,
      run?.draft.activeDurationSeconds,
      run?.draft.importMeta?.sourceCalories,
    ],
    ['road_run', 1800, 310.5]
  );
  assert.deepEqual(
    problems?.map(({ label }) => label),
    ['soon']
  );
});
