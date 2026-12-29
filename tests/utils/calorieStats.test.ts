import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDaySlots,
  buildMonthSlots,
  buildStatsDays,
  describeNutrientCoverage,
  describeStatsSlot,
  formatStatsAmount,
  formatStatsDeviation,
  getBreakdownDays,
  getMacroSplitPercents,
  getStatsAxis,
  getStatsMacroSplit,
  getStatsSources,
  getStatsWeekdays,
  summarizeStatsDays,
} from '../../src/utils/calculations/calorieStats.ts';
import type { CalorieStatsInput } from '../../src/utils/calculations/calorieStats.ts';
import type { NutritionData } from '../../src/types/food.ts';

// A Thursday.
const TODAY = '2026-03-12';
const LIVE_MACROS = { protein: 150, carbs: 200, fats: 60 };
const OWN_MACROS = { protein: 180, carbs: 220, fats: 70 };

let nextId = 1;
const food = (
  name: string,
  calories: number,
  { protein = 0, carbs = 0, fats = 0, brand = null as string | null } = {}
) => ({ id: nextId++, name, brand, calories, protein, carbs, fats, grams: 1 });

const dayWith = (calories: number, protein = 100) => ({
  lunch: [food('Meal', calories, { protein, carbs: 200, fats: 50 })],
});

// Saved calorie target 2200, so the range is 2100 – 2300.
const snapshot = { tdee: 2500, goalTarget: 300, goalAtSnapshot: 'cutting' };

const inputFor = (
  nutritionData: Record<string, unknown>,
  dailySnapshots: Record<string, unknown> = {}
): CalorieStatsInput => ({
  nutritionData: nutritionData as NutritionData,
  dailySnapshots: dailySnapshots as CalorieStatsInput['dailySnapshots'],
  liveTargetCalories: 2000,
  liveMacroTargets: LIVE_MACROS,
  tolerance: 100,
  todayKey: TODAY,
});

test('buildStatsDays runs from the first logged day to today without gaps', () => {
  const days = buildStatsDays(
    inputFor(
      {
        // Opened but never filled in: not a first log.
        '2026-03-01': { lunch: [] },
        '2026-03-09': dayWith(2200),
        '2026-03-11': dayWith(2500),
        '2026-03-20': dayWith(9999),
      },
      { '2026-03-09': { ...snapshot, macroTargets: OWN_MACROS } }
    )
  );
  assert.deepEqual(
    days.map(({ date, isLogged }) => [date, isLogged]),
    [
      ['2026-03-09', true],
      ['2026-03-10', false],
      ['2026-03-11', true],
      ['2026-03-12', false],
    ]
  );
  // A finished day never borrows the live calorie target.
  assert.deepEqual(
    days.map(({ targetCalories }) => targetCalories),
    [2200, null, null, 2000]
  );
  assert.deepEqual(days[0].macroTargets, OWN_MACROS);
  assert.equal(days[0].hasOwnMacroTargets, true);
  assert.deepEqual(days[2].macroTargets, LIVE_MACROS);
  assert.equal(days[2].hasOwnMacroTargets, false);
  assert.equal(days[3].hasOwnMacroTargets, true);

  assert.deepEqual(buildStatsDays(inputFor({})), []);
});

test('summarizeStatsDays leaves today and days without food out of every average', () => {
  const days = buildStatsDays(
    inputFor(
      {
        '2026-03-08': dayWith(2200, 100),
        '2026-03-10': dayWith(2600, 140),
        '2026-03-11': dayWith(2000, 120),
        [TODAY]: dayWith(500, 10),
      },
      {
        '2026-03-08': { ...snapshot, macroTargets: OWN_MACROS },
        '2026-03-10': snapshot,
      }
    )
  );
  const summary = summarizeStatsDays(days, 100);
  assert.equal(summary.finishedDays, 4);
  assert.equal(summary.loggedDays, 3);
  assert.equal(Math.round(summary.averages!.calories), 2267);
  assert.equal(summary.averages!.protein, 120);
  // March 11 has no saved target: averaged, but not judged.
  assert.equal(summary.targets.calories, 2200);
  assert.equal(summary.deviations.calories, 200);
  assert.equal(summary.judgedDays, 2);
  assert.equal(summary.onTargetDays, 1);
  // One day against its own 180 g, two against today's 150 g.
  assert.equal(summary.targets.protein, 160);
  assert.equal(summary.deviations.protein, -40);
  assert.equal(summary.borrowedMacroDays, 2);

  const nothing = summarizeStatsDays(days.filter((day) => !day.isLogged));
  assert.equal(nothing.averages, null);
  assert.equal(nothing.deviations.calories, null);
});

test('buildDaySlots pads a full window before the first day and never judges today', () => {
  const slots = buildDaySlots(
    buildStatsDays(
      inputFor(
        { '2026-03-11': dayWith(2700), [TODAY]: dayWith(2000) },
        { '2026-03-11': snapshot }
      )
    ),
    7,
    100
  );
  assert.equal(slots.length, 8);
  assert.equal(slots[0].key, '2026-03-05');
  assert.equal(slots[5].isPadding, true);
  assert.equal(slots[6].status, 'over');
  assert.deepEqual(slots[6].range, { low: 2100, high: 2300 });
  assert.equal(slots[7].isToday, true);
  assert.equal(slots[7].status, null);
  assert.deepEqual(slots[7].range, { low: 1900, high: 2100 });
});

test('buildMonthSlots averages the full days of each month', () => {
  const slots = buildMonthSlots(
    buildStatsDays(
      inputFor(
        {
          '2025-12-30': dayWith(2000),
          '2025-12-31': dayWith(2400),
          [TODAY]: dayWith(500),
        },
        { '2025-12-30': snapshot, '2025-12-31': snapshot }
      )
    ),
    12,
    100
  );
  assert.equal(slots.length, 15);
  assert.equal(slots[0].key, '2025-01');
  const [december, january, , march] = slots.slice(-4);
  assert.equal(december.key, '2025-12');
  assert.equal(december.totals?.calories, 2200);
  assert.equal(december.status, 'onTarget');
  assert.equal(january.totals, null);
  // Only today is logged in March, and it is not over yet.
  assert.equal(march.key, '2026-03');
  assert.equal(march.totals, null);
});

test('getStatsSources shares a metric out over meals and foods per logged day', () => {
  const nutritionData = {
    '2026-03-10': {
      breakfast: [food('Oats', 400, { protein: 10 })],
      morning_snack: [food('Banana', 100)],
      evening_snack: [food(' banana ', 100)],
    },
    '2026-03-11': {
      breakfast: [food('Oats', 400, { protein: 10 })],
      dinner: [food('Oats', 1000, { protein: 60, brand: 'Mill' })],
    },
  };
  const days = getBreakdownDays(buildStatsDays(inputFor(nutritionData)));
  assert.equal(days.length, 2);
  const { meals, foods } = getStatsSources(
    nutritionData as unknown as NutritionData,
    days,
    'calories'
  );
  assert.deepEqual(
    meals.map(({ key, amount, percent }) => [key, amount, percent]),
    [
      ['breakfast', 400, 40],
      ['lunch', 0, 0],
      ['dinner', 500, 50],
      ['snacks', 100, 10],
    ]
  );
  // The branded food is another food; spelling differences are not.
  assert.deepEqual(
    foods.map(({ label, count, amount }) => [label, count, amount]),
    [
      ['Oats', 1, 500],
      ['Oats', 2, 400],
      ['Banana', 2, 100],
    ]
  );

  const protein = getStatsSources(
    nutritionData as unknown as NutritionData,
    days,
    'protein'
  );
  assert.equal(protein.foods.length, 2);
  assert.equal(protein.foods[0].percent, 75);
});

test('getBreakdownDays shows today only when it is picked on its own', () => {
  const days = buildStatsDays(
    inputFor({ '2026-03-11': dayWith(2000), [TODAY]: dayWith(500) })
  );
  assert.deepEqual(
    getBreakdownDays(days).map(({ date }) => date),
    ['2026-03-11']
  );
  assert.equal(getBreakdownDays(days.slice(-1)).length, 0);
  assert.equal(
    getBreakdownDays(days.slice(-1), { includeToday: true }).length,
    1
  );
});

test('getStatsMacroSplit is in percent of energy', () => {
  assert.deepEqual(
    getMacroSplitPercents({ protein: 90, carbs: 90, fats: 20 }),
    { protein: 40, carbs: 40, fats: 20 }
  );
  assert.equal(getMacroSplitPercents({ protein: 0, carbs: 0, fats: 0 }), null);
  const { actual, target } = getStatsMacroSplit([]);
  assert.equal(actual, null);
  assert.equal(target, null);
});

test('nutrients are averaged over the days that have them, never as zero', () => {
  const entry = (name: string, sodium: number | null) => ({
    ...food(name, 500),
    sodium,
  });
  const nutritionData = {
    '2026-03-08': { lunch: [entry('Soup', 900), entry('Tea', null)] },
    '2026-03-09': { lunch: [entry('Water', 0)] },
    '2026-03-10': { lunch: [entry('Mystery', null)] },
    [TODAY]: { lunch: [entry('Soup', 5000)] },
  };
  const days = buildStatsDays(inputFor(nutritionData));
  const { averages } = summarizeStatsDays(days);
  assert.equal(
    averages!.sodium,
    450,
    'a measured zero counts, no data does not'
  );
  assert.equal(averages!.fiber, null);

  const full = getBreakdownDays(days);
  const { meals, foods } = getStatsSources(
    nutritionData as unknown as NutritionData,
    full,
    'sodium'
  );
  assert.equal(foods[0].amount, 450, 'per the same days as the average');
  assert.equal(meals.find(({ key }) => key === 'lunch')!.amount, 450);
  assert.equal(
    describeNutrientCoverage(full, 'sodium'),
    'Recorded for 50% of entries'
  );
  assert.equal(describeNutrientCoverage(full, 'fiber'), 'No data recorded');
  assert.equal(formatStatsAmount(1240.4, 'sodium'), '1,240 mg');
  assert.equal(formatStatsAmount(16.25, 'fiber'), '16.3 g');
});

test('getStatsWeekdays compares the highest weekday with the other days', () => {
  const days = buildStatsDays(
    inputFor({
      '2026-03-07': dayWith(3000), // Saturday
      '2026-03-09': dayWith(2000),
      '2026-03-10': dayWith(2200),
      [TODAY]: dayWith(9000),
    })
  );
  const { averages, peak } = getStatsWeekdays(days, 'calories');
  assert.equal(averages[6], 3000);
  assert.equal(averages[4], null);
  assert.deepEqual(peak, { weekday: 6, difference: 900 });
  assert.equal(getStatsWeekdays(days.slice(0, 3), 'calories').peak, null);
});

test('getStatsAxis stays round and holds the peak', () => {
  assert.deepEqual(getStatsAxis(2800), { step: 500, top: 3000 });
  assert.deepEqual(getStatsAxis(0), { step: 10, top: 10 });
  for (const peak of [37, 160, 999, 3200, 13400]) {
    const { top, step } = getStatsAxis(peak);
    assert.ok(top >= peak && top / step <= 7);
  }
});

test('describeStatsSlot words a day by its distance from the range', () => {
  const describe = (calories: number, metric = 'calories' as const) => {
    const [slot] = buildDaySlots(
      buildStatsDays(
        inputFor(
          { '2026-03-11': dayWith(calories) },
          { '2026-03-11': snapshot }
        )
      ),
      1,
      100
    );
    return describeStatsSlot(slot, metric);
  };
  assert.equal(describe(2757), '457 kcal above range');
  assert.equal(describe(1950), '150 kcal below range');
  assert.equal(describe(2200), 'Within target range');

  const today = (calories: number) =>
    buildDaySlots(
      buildStatsDays(inputFor({ [TODAY]: dayWith(calories, 160) })),
      1,
      100
    )[0];
  assert.equal(
    describeStatsSlot(today(1000), 'calories'),
    '900 – 1,100 kcal remaining'
  );
  assert.equal(
    describeStatsSlot(today(2000), 'calories'),
    'Up to 100 kcal remaining'
  );
  assert.equal(
    describeStatsSlot(today(2500), 'calories'),
    '400 kcal above range'
  );
  assert.equal(describeStatsSlot(today(1000), 'protein'), '10 g above target');

  const days = buildStatsDays(
    inputFor(
      { '2026-03-10': dayWith(2300, 140), '2026-02-10': dayWith(2100) },
      { '2026-03-10': snapshot, '2026-02-10': snapshot }
    )
  );
  const daySlots = buildDaySlots(days, 1, 100);
  assert.equal(describeStatsSlot(daySlots[1], 'calories'), 'No food logged');
  const march = buildMonthSlots(days, 1, 100)[1];
  assert.equal(
    describeStatsSlot(march, 'calories'),
    'Avg deviation +100 kcal/day'
  );
  assert.equal(describeStatsSlot(march, 'protein'), 'Avg deviation -10 g/day');
  assert.equal(formatStatsDeviation(-0.2, 'protein'), '0 g');
});
