import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createUnitFormatter } from '../../src/utils/units/unitFormatter.ts';
import {
  buildCalendarDayTargetVerdict,
  buildDayLedgerCardSummary,
  buildDayLedgerRows,
  buildLedgerListDays,
  resolveDayCalorieTarget,
  getDayIntakeAgainstTarget,
  getMonthBalanceThrough,
  describeGoalTarget,
  describeIntakeRemaining,
  formatIntakeRange,
  buildDaySnapshotPreview,
  formatSignedBalance,
  getAdjacentTrackedDates,
  getDayIntakeProgress,
  getMeasurementForDate,
  INTAKE_TARGET_STATUS,
  isDayOnTarget,
  judgeIntakeAgainstTarget,
  isValidDaySnapshot,
  summarizeMonthSnapshots,
} from '../../src/utils/calculations/dayLedgerPresentation.ts';
import type { DateKey, DeficitKcal } from '../../src/types/primitives.ts';
import type { DatedEntry } from '../../src/utils/measurements/weight.ts';
import type {
  BodyFatEntry,
  WeightEntry,
} from '../../src/types/measurements.ts';
import type { DayLedgerDetailInput } from '../../src/utils/calculations/dayLedgerPresentation.ts';
import type { DailySnapshot } from '../../src/types/snapshots.ts';
import type { UnitFormatter } from '../../src/utils/units/unitFormatter.ts';
import type { Loose } from '../../src/tests/types.ts';

const makeSnapshot = (overrides: Loose<DailySnapshot> = {}) =>
  ({
    date: '2026-03-10',
    goalAtSnapshot: 'cutting',
    tdee: 2540,
    baselineTdee: 2600,
    intake: 2000,
    deficit: 540,
    bmr: 1650,
    stepCalories: 150,
    trainingBurn: 300,
    cardioBurn: 100,
    stepCount: 8000,
    isTrainingDay: true,
    tef: 100,
    tefMode: 'dynamic',
    epoc: 60,
    epocTraining: 40,
    epocCardio: 20,
    epocFromTodaySessions: 60,
    epocCarryInCalories: 25,
    adaptiveThermogenesisCorrection: -120,
    adaptiveThermogenesisMode: 'smart',
    createdAt: 1000,
    updatedAt: 2000,
    ...overrides,
  }) as DailySnapshot;

test('isValidDaySnapshot accepts only well-formed records', () => {
  assert.equal(isValidDaySnapshot(makeSnapshot()), true);
  assert.equal(isValidDaySnapshot(null), false);
  assert.equal(isValidDaySnapshot(undefined), false);
  assert.equal(
    isValidDaySnapshot('nope' as Parameters<typeof isValidDaySnapshot>[0]),
    false
  );
  assert.equal(
    isValidDaySnapshot({ ...makeSnapshot(), date: 'not-a-date' }),
    false
  );
  assert.equal(isValidDaySnapshot({ date: '2026-03-10' }), false);
  assert.equal(
    isValidDaySnapshot({ ...makeSnapshot(), intake: Number.NaN }),
    false
  );
});

test('buildDayLedgerRows derives NEAT and orders core rows first', () => {
  const { rows, neatCalories } = buildDayLedgerRows(makeSnapshot());

  // NEAT = baseline(2600) - bmr(1650) - steps(150) - training(300)
  //        - cardio(100) - tef(100) = 300
  assert.equal(neatCalories, 300);

  assert.deepEqual(
    rows.map((row) => row.key),
    ['bmr', 'neat', 'steps', 'training', 'cardio', 'epoc', 'tef', 'adaptive']
  );
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  assert.equal(byKey.bmr, 1650);
  assert.equal(byKey.neat, 300);
  assert.equal(byKey.epoc, 60);
  assert.equal(byKey.tef, 100);
  assert.equal(byKey.adaptive, -120);
});

test('buildDayLedgerRows conditionally includes optional rows', () => {
  const minimal = makeSnapshot({
    epoc: 0,
    tefMode: 'off',
    adaptiveThermogenesisCorrection: 0,
    adaptiveThermogenesisMode: 'off',
  });
  const { rows } = buildDayLedgerRows(minimal);
  assert.deepEqual(
    rows.map((row) => row.key),
    ['bmr', 'neat', 'steps', 'training', 'cardio']
  );

  // AT correction present even while mode is off -> row included.
  const atOffWithCorrection = makeSnapshot({
    adaptiveThermogenesisMode: 'off',
  });
  const { rows: atRows } = buildDayLedgerRows(atOffWithCorrection);
  assert.ok(atRows.some((row) => row.key === 'adaptive'));
});

test('buildDayLedgerRows handles missing baseline and clamps NEAT drift', () => {
  const noBaseline = makeSnapshot({ baselineTdee: undefined });
  assert.equal(buildDayLedgerRows(noBaseline).neatCalories, 0);

  // Component sums exceeding baseline clamp NEAT at zero (never negative).
  const overCommitted = makeSnapshot({
    baselineTdee: 100,
    bmr: 500,
    stepCalories: 400,
    trainingBurn: 300,
    cardioBurn: 200,
    tef: 100,
  });
  assert.equal(buildDayLedgerRows(overCommitted).neatCalories, 0);

  assert.deepEqual(buildDayLedgerRows(null), { rows: [], neatCalories: 0 });
});

test('summarizeMonthSnapshots aggregates tracked days only', () => {
  const snapshots = {
    '2026-03-01': { date: '2026-03-01', tdee: 2000, intake: 1500 },
    '2026-03-02': { date: '2026-03-02', tdee: 2000, intake: 2400 },
    '2026-03-03': { date: '2026-03-03', tdee: 2050, intake: 2020 },
    // Malformed record: unavailable, never zero-filled.
    '2026-03-04': { date: '2026-03-04', tdee: 'oops', intake: 100 },
    // Future relative to asOfDate: excluded.
    '2026-03-20': { date: '2026-03-20', tdee: 9999, intake: 1 },
  };

  const summary = summarizeMonthSnapshots(
    snapshots as unknown as Parameters<typeof summarizeMonthSnapshots>[0],
    2026,
    2, // March (0-indexed)
    '2026-03-15'
  );

  assert.equal(summary.daysInMonth, 31);
  assert.equal(summary.daysTracked, 3);
  assert.equal(summary.totalTdee, 6050);
  assert.equal(summary.totalIntake, 5920);
  assert.equal(summary.totalBalance, 130);
  assert.equal(summary.avgTdee, Math.round(6050 / 3));
  assert.equal(summary.avgIntake, Math.round(5920 / 3));
  assert.equal(summary.avgBalance, Math.round(130 / 3));
  assert.equal(summary.deficitDays, 1);
  assert.equal(summary.surplusDays, 1);
  assert.equal(summary.maintenanceDays, 1);
  assert.equal(summary.estimatedWeightChangeKg, 0.02); // 130/7700 rounded
});

test('summarizeMonthSnapshots leaves the day in progress out of every total', () => {
  const finished = {
    '2026-03-01': {
      date: '2026-03-01',
      tdee: 2500,
      intake: 2000,
      stepCount: 9000,
    },
    '2026-03-02': {
      date: '2026-03-02',
      tdee: 2400,
      intake: 0,
      stepCount: 7000,
    },
  };
  const snapshots = {
    ...finished,
    // Breakfast only: a whole day's burn against a fraction of its food.
    '2026-03-04': {
      date: '2026-03-04',
      tdee: 2500,
      intake: 300,
      stepCount: 500,
    },
  };
  const weightEntries = [
    { date: '2026-03-01', weight: 82 },
    { date: '2026-03-04', weight: 81 },
  ] as WeightEntry[];
  const summarize = (days: object) =>
    summarizeMonthSnapshots(
      days as Parameters<typeof summarizeMonthSnapshots>[0],
      2026,
      2,
      '2026-03-04',
      { weightEntries }
    );

  const summary = summarize(snapshots);
  assert.deepEqual(summary, summarize(finished));
  assert.equal(summary.finishedDays, 3); // 1st to 3rd, the unrecorded 3rd too
  assert.equal(summary.daysTracked, 2);
  assert.equal(summary.foodLoggedDays, 1);
  assert.equal(summary.totalBalance, 500);
  assert.equal(summary.avgSteps, 8000);
  // Today's weigh-in is complete, so it still counts.
  assert.equal(summary.avgWeightKg, 81.5);

  // A past month is all finished; on the 1st nothing is.
  const at = (asOf: string) =>
    summarizeMonthSnapshots({}, 2026, 2, asOf).finishedDays;
  assert.equal(at('2026-04-09'), 31);
  assert.equal(at('2026-03-01'), 0);
});

test('summarizeMonthSnapshots compares weight only across a covered month', () => {
  const at = (days: [number, number][], asOf = '2026-04-10', logged = 31) => {
    const pad = (day: number) => String(day).padStart(2, '0');
    const snapshots = Object.fromEntries(
      Array.from({ length: logged }, (_, index) => {
        const date = `2026-03-${pad(index + 1)}` as DateKey;
        return [date, { date, tdee: 2500, intake: 2000 }];
      })
    );
    const summary = summarizeMonthSnapshots(snapshots, 2026, 2, asOf, {
      // Newest first: the entries' own order must not matter.
      weightEntries: days
        .map(([day, weight]) => ({ date: `2026-03-${pad(day)}`, weight }))
        .reverse() as WeightEntry[],
    });
    return [summary.weightChangeKg, summary.isWeightChangeComparable];
  };

  assert.deepEqual(
    at([
      [2, 82.9],
      [15, 82.6],
      [29, 82],
    ]),
    [-0.9, true]
  );
  // Too late a start, too early an end, a single reading.
  assert.equal(
    at([
      [6, 82.9],
      [29, 82],
    ])[0],
    null
  );
  assert.equal(
    at([
      [2, 82.9],
      [26, 82],
    ])[0],
    null
  );
  assert.equal(at([[2, 82.9]])[0], null);
  // A running month ends today, and needs a week between its readings.
  assert.equal(
    at(
      [
        [1, 82.9],
        [12, 82.5],
      ],
      '2026-03-12'
    )[0],
    -0.4
  );
  assert.equal(
    at(
      [
        [1, 82.9],
        [6, 82.5],
      ],
      '2026-03-06'
    )[0],
    null
  );
  // 25 of 31 days is above 80%, 24 is below.
  assert.equal(at([], '2026-04-10', 25)[1], true);
  assert.equal(at([], '2026-04-10', 24)[1], false);
});

test('getMonthBalanceThrough runs over finished days with food only', () => {
  const day = (date: string, tdee: number, intake: number) => ({
    [date]: { date: date as DateKey, tdee, intake },
  });
  const snapshots = {
    ...day('2026-02-28', 2500, 1000),
    ...day('2026-03-01', 2500, 2000),
    ...day('2026-03-02', 2500, 0),
    ...day('2026-03-03', 2500, 2700),
    ...day('2026-03-04', 2500, 300),
  };
  const through = (date: string) =>
    getMonthBalanceThrough(snapshots, date, '2026-03-04');

  assert.equal(through('2026-03-01'), 500);
  assert.equal(through('2026-03-02'), 500);
  assert.equal(through('2026-03-03'), 300);
  assert.equal(through('2026-03-04'), 300); // today waits
  assert.equal(
    through('2026-03-04'),
    summarizeMonthSnapshots(snapshots, 2026, 2, '2026-03-04').totalBalance
  );
  assert.equal(getMonthBalanceThrough({}, '2026-03-04', '2026-03-04'), null);
});

test('buildLedgerListDays lists every recorded day with the running month balance', () => {
  const day = (
    date: string,
    tdee: number,
    intake: number,
    goalTarget = 500
  ) => ({
    [date]: {
      date: date as DateKey,
      tdee,
      intake,
      deficit: (tdee - intake) as DeficitKcal,
      goalTarget: goalTarget as DeficitKcal,
    },
  });
  const snapshots = {
    ...day('2026-03-03', 2500, 2700),
    ...day('2026-02-28', 2500, 1000),
    ...day('2026-03-01', 2500, 2000),
    ...day('2026-03-02', 2500, 0),
    ...day('2026-03-04', 2500, 300), // today
    ...day('2026-03-05', 2500, 300), // later than today
    '2026-03-06': null,
    nonsense: { date: '2026-03-01' as DateKey, tdee: 1, intake: 1 },
  };
  const days = buildLedgerListDays(snapshots, {
    todayKey: '2026-03-04',
    tolerance: 100,
  });

  assert.deepEqual(
    days.map((d) => [d.date, d.balance, d.kind, d.isOnTarget, d.monthBalance]),
    [
      ['2026-03-04', null, null, false, 300],
      ['2026-03-03', -200, 'surplus', false, 300],
      ['2026-03-02', null, null, false, 500],
      ['2026-03-01', 500, 'deficit', true, 500],
      ['2026-02-28', 1500, 'deficit', false, 1500], // each month starts over
    ]
  );
  for (const { date, monthBalance } of days) {
    assert.equal(
      monthBalance,
      getMonthBalanceThrough(snapshots, date, '2026-03-04')
    );
  }
  assert.deepEqual(buildLedgerListDays(null), []);
});

test('getDayIntakeAgainstTarget fills to the target and keeps an empty day’s range', () => {
  const at = (intake: number, dateKey = '2026-03-10', snapshot = {}) =>
    getDayIntakeAgainstTarget({
      dateKey,
      todayKey: '2026-03-12',
      intake,
      snapshot: makeSnapshot({ tdee: 2540, goalTarget: 540, ...snapshot }),
      liveTargetCalories: 1800,
      tolerance: 100,
    });

  const range = { low: 1900, high: 2100 };
  assert.deepEqual(at(1980), { status: 'onTarget', range, percent: 99 });
  assert.deepEqual(at(1500), { status: 'under', range, percent: 75 });
  assert.deepEqual(at(2400), { status: 'over', range, percent: 120 });
  assert.deepEqual(at(0), { status: null, range, percent: 0 });
  // Today uses the live target; a past day never borrows it.
  assert.equal(at(900, '2026-03-12')?.percent, 50);
  assert.equal(
    at(900, '2026-03-10', { goalAtSnapshot: null, goalTarget: null }),
    null
  );
});

test('summarizeMonthSnapshots returns zeroed summary for empty months', () => {
  const summary = summarizeMonthSnapshots({}, 2026, 1, '2026-02-28');
  assert.equal(summary.daysInMonth, 28);
  assert.equal(summary.daysTracked, 0);
  assert.equal(summary.foodLoggedDays, 0);
  assert.equal(summary.avgTdee, 0);
  assert.equal(summary.avgIntake, null);
  assert.equal(summary.avgBalance, null);
  assert.equal(summary.totalBalance, null);
  assert.equal(summary.estimatedWeightChangeKg, 0);
});

test('summarizeMonthSnapshots excludes intake: 0 snapshots from intake/balance/kind averages while keeping TDEE/steps', () => {
  const snapshots = {
    '2026-03-01': {
      date: '2026-03-01',
      tdee: 2000,
      intake: 1500,
      stepCount: 8000,
    },
    '2026-03-02': {
      date: '2026-03-02',
      tdee: 2400,
      intake: 0,
      deficit: 2400,
      stepCount: 10000,
    },
    '2026-03-03': {
      date: '2026-03-03',
      tdee: 2200,
      intake: 2500,
      stepCount: 6000,
    },
  };

  const mixed = summarizeMonthSnapshots(
    snapshots as unknown as Parameters<typeof summarizeMonthSnapshots>[0],
    2026,
    2,
    '2026-03-15'
  );
  assert.equal(mixed.daysTracked, 3);
  assert.equal(mixed.foodLoggedDays, 2);
  assert.equal(mixed.avgTdee, Math.round((2000 + 2400 + 2200) / 3));
  assert.equal(mixed.avgSteps, Math.round((8000 + 10000 + 6000) / 3));
  assert.equal(mixed.totalIntake, 4000);
  assert.equal(mixed.avgIntake, 2000);
  assert.equal(mixed.totalBalance, 200); // 500 + (-300)
  assert.equal(mixed.avgBalance, 100);
  assert.equal(mixed.deficitDays, 1);
  assert.equal(mixed.surplusDays, 1);
  assert.equal(mixed.maintenanceDays, 0);
  assert.equal(mixed.estimatedWeightChangeKg, 0.03); // 200/7700 rounded

  const unloggedOnly = summarizeMonthSnapshots(
    {
      '2026-03-02': snapshots['2026-03-02'] as Partial<DailySnapshot>,
      '2026-03-04': {
        date: '2026-03-04' as DateKey,
        tdee: 2600,
        intake: 0,
        deficit: 2600 as DeficitKcal,
        stepCount: 12000,
      },
    },
    2026,
    2,
    '2026-03-15'
  );
  assert.equal(unloggedOnly.daysTracked, 2);
  assert.equal(unloggedOnly.foodLoggedDays, 0);
  assert.equal(unloggedOnly.avgTdee, 2500);
  assert.equal(unloggedOnly.avgSteps, 11000);
  assert.equal(unloggedOnly.avgIntake, null);
  assert.equal(unloggedOnly.avgBalance, null);
  assert.equal(unloggedOnly.totalBalance, null);
  assert.equal(unloggedOnly.deficitDays, 0);
  assert.equal(unloggedOnly.estimatedWeightChangeKg, 0);
});

test('summarizeMonthSnapshots tolerates invalid month input', () => {
  const summary = summarizeMonthSnapshots({}, 2026, 13, '2026-01-31');
  assert.equal(summary.daysInMonth, 0);
  assert.equal(summary.daysTracked, 0);
});

test('getAdjacentTrackedDates skips malformed and gap days', () => {
  const snapshots = {
    '2026-03-01': makeSnapshot({ date: '2026-03-01' }),
    '2026-03-04': { date: '2026-03-04', tdee: null, intake: 10 },
    '2026-03-05': makeSnapshot({ date: '2026-03-05' }),
    '2026-03-10': makeSnapshot({ date: '2026-03-10' }),
  };

  assert.deepEqual(
    getAdjacentTrackedDates(
      snapshots as unknown as Parameters<typeof getAdjacentTrackedDates>[0],
      '2026-03-05'
    ),
    {
      prev: '2026-03-01',
      next: '2026-03-10',
    }
  );
  // Gap day brackets to nearest tracked neighbours.
  assert.deepEqual(
    getAdjacentTrackedDates(
      snapshots as unknown as Parameters<typeof getAdjacentTrackedDates>[0],
      '2026-03-07'
    ),
    {
      prev: '2026-03-05',
      next: '2026-03-10',
    }
  );
  assert.deepEqual(
    getAdjacentTrackedDates(
      snapshots as unknown as Parameters<typeof getAdjacentTrackedDates>[0],
      '2026-03-01'
    ),
    {
      prev: null,
      next: '2026-03-05',
    }
  );
  assert.deepEqual(
    getAdjacentTrackedDates(
      snapshots as unknown as Parameters<typeof getAdjacentTrackedDates>[0],
      '2026-03-10'
    ),
    {
      prev: '2026-03-05',
      next: null,
    }
  );
  assert.deepEqual(
    getAdjacentTrackedDates(
      snapshots as unknown as Parameters<typeof getAdjacentTrackedDates>[0],
      'garbage'
    ),
    {
      prev: null,
      next: null,
    }
  );
  assert.deepEqual(getAdjacentTrackedDates({}, '2026-03-01'), {
    prev: null,
    next: null,
  });
});

test('buildDaySnapshotPreview builds a consistent compact model', () => {
  const preview = buildDaySnapshotPreview(makeSnapshot());

  assert.equal(preview!.date, '2026-03-10');
  assert.equal(preview!.hasLoggedFood, true);
  assert.equal(preview!.goalAtSnapshot, 'cutting');
  assert.equal(preview!.isTrainingDay, true);
  assert.equal(preview!.tdee, 2540);
  assert.equal(preview!.intake, 2000);
  assert.equal(preview!.deficit, 540);
  assert.equal(preview!.balanceKind, 'deficit');
  assert.equal(preview!.stepCount, 8000);
  assert.equal(preview!.epocCarryInCalories, 25);

  // Negative AT correction is excluded from bar segments but kept in rawRows.
  const segmentKeys = preview!.barSegments.map((segment) => segment.key);
  assert.ok(!segmentKeys.includes('adaptive'));
  assert.ok(preview!.rawRows.some((row) => row.key === 'adaptive'));
  // Positive EPOC appears in both.
  assert.ok(segmentKeys.includes('epoc'));
  assert.ok(preview!.rawRows.some((row) => row.key === 'epoc'));
});

test('buildDaySnapshotPreview classifies balance within epsilon', () => {
  const kindOf = (deficit: number) =>
    buildDaySnapshotPreview(makeSnapshot({ deficit }))!.balanceKind;

  assert.equal(kindOf(50), 'maintenance');
  assert.equal(kindOf(51), 'deficit');
  assert.equal(kindOf(0), 'maintenance');
  assert.equal(kindOf(-50), 'maintenance');
  assert.equal(kindOf(-51), 'surplus');
});

test('buildDaySnapshotPreview returns null for unavailable days', () => {
  assert.equal(buildDaySnapshotPreview(null), null);
  assert.equal(
    buildDaySnapshotPreview({ date: '2026-03-10' as DateKey }),
    null
  );
  assert.equal(
    buildDaySnapshotPreview(makeSnapshot({ tdee: Number.POSITIVE_INFINITY })),
    null
  );
});

test('getMeasurementForDate resolves tracker entries per exact date', () => {
  const weightEntries = [
    { date: '2026-03-08', weight: 82.4 },
    { date: '2026-03-10', weight: 82.5 },
  ];
  const bodyFatEntries = [{ date: '2026-03-10', bodyFat: 17.8 }];

  assert.equal(
    getMeasurementForDate(weightEntries, '2026-03-10', 'weight'),
    82.5
  );
  assert.equal(
    getMeasurementForDate(bodyFatEntries, '2026-03-10', 'bodyFat'),
    17.8
  );
  // No entry on that date -> unavailable, never borrowed from neighbours.
  assert.equal(
    getMeasurementForDate(weightEntries, '2026-03-09', 'weight'),
    null
  );
  // Zero/negative/garbage values are unavailable, not zero-filled.
  assert.equal(
    getMeasurementForDate(
      [{ date: '2026-03-10', weight: 0 }],
      '2026-03-10',
      'weight'
    ),
    null
  );
  assert.equal(
    getMeasurementForDate(
      [{ date: '2026-03-10', weight: Number.NaN }],
      '2026-03-10',
      'weight'
    ),
    null
  );
  assert.equal(
    getMeasurementForDate(
      'nope' as unknown as DatedEntry<'weight'>[],
      '2026-03-10',
      'weight'
    ),
    null
  );
  assert.equal(
    getMeasurementForDate(weightEntries, 'bad-date', 'weight'),
    null
  );
});

test('formatSignedBalance renders display-sign labels (surplus +, deficit -)', () => {
  assert.equal(formatSignedBalance(500), '-500');
  assert.equal(formatSignedBalance(-120), '+120');
  assert.equal(formatSignedBalance(0), '0');
  assert.equal(formatSignedBalance(-0), '0');
  assert.equal(formatSignedBalance(null), '\u2014');
  assert.equal(formatSignedBalance(undefined), '\u2014');
  assert.equal(formatSignedBalance(Number.NaN), '\u2014');

  const kJ = createUnitFormatter({ energy: 'kJ' });
  assert.equal(formatSignedBalance(300, kJ), '-1,255');
  assert.equal(formatSignedBalance(-120, kJ), '+502');
});

test('buildDaySnapshotPreview exposes clamped session burn fields', () => {
  const preview = buildDaySnapshotPreview(makeSnapshot());
  assert.equal(preview!.cardioBurn, 100);
  assert.equal(preview!.trainingBurn, 300);

  // Missing/garbage burn fields clamp to 0 instead of surfacing NaN.
  const bare = buildDaySnapshotPreview(
    makeSnapshot({
      cardioBurn: undefined,
      trainingBurn: Number.NaN,
      epoc: 0,
    })
  );
  assert.equal(bare!.cardioBurn, 0);
  assert.equal(bare!.trainingBurn, 0);
});

test('summarizeMonthSnapshots averages month-scoped measurements', () => {
  const snapshots = {
    '2026-03-10': makeSnapshot({ stepCount: 8000 }),
    '2026-03-11': makeSnapshot({ date: '2026-03-11', stepCount: 4000 }),
    // Malformed day: excluded from all averages.
    '2026-03-12': { date: '2026-03-12', tdee: 'oops' },
  };
  const weightEntries = [
    { date: '2026-03-08', weight: 82 },
    { date: '2026-03-10', weight: 82.5 },
    // Different month -> ignored.
    { date: '2026-04-02', weight: 99 },
    // Garbage value -> ignored.
    { date: '2026-03-15', weight: Number.NaN },
  ] as WeightEntry[];
  const bodyFatEntries = [
    { date: '2026-03-11', bodyFat: 17.5 },
  ] as BodyFatEntry[];

  const summary = summarizeMonthSnapshots(
    snapshots as unknown as Parameters<typeof summarizeMonthSnapshots>[0],
    2026,
    2,
    '2026-03-31',
    {
      weightEntries,
      bodyFatEntries,
    }
  );

  assert.equal(summary.daysTracked, 2);
  assert.equal(summary.avgSteps, Math.round((8000 + 4000) / 2));
  assert.equal(summary.avgWeightKg, 82.3); // (82 + 82.5) / 2
  assert.equal(summary.weightSampleCount, 2);
  assert.equal(summary.avgBodyFatPercent, 17.5);
  assert.equal(summary.bodyFatSampleCount, 1);
});

test('summarizeMonthSnapshots keeps measurement fields null without input', () => {
  const summary = summarizeMonthSnapshots({}, 2026, 2, '2026-03-31');

  assert.equal(summary.avgWeightKg, null);
  assert.equal(summary.weightSampleCount, 0);
  assert.equal(summary.avgBodyFatPercent, null);
  assert.equal(summary.bodyFatSampleCount, 0);
  assert.equal(summary.avgSteps, 0);
  assert.equal(summary.daysTracked, 0);

  // Non-array and garbage entry inputs degrade to null, never throw.
  const degraded = summarizeMonthSnapshots({}, 2026, 2, '2026-03-31', {
    weightEntries: 'nope' as unknown as WeightEntry[],
    bodyFatEntries: [{ date: 'bad-date', bodyFat: 20 }] as BodyFatEntry[],
  });
  assert.equal(degraded.avgWeightKg, null);
  assert.equal(degraded.avgBodyFatPercent, null);
});
import { buildDayLedgerDetailModel } from '../../src/utils/calculations/dayLedgerPresentation.ts';

const detailSnapshot = (overrides = {}) => ({
  date: '2026-03-10',
  goalAtSnapshot: 'cutting',
  tdee: 2540,
  baselineTdee: 2600,
  intake: 2000,
  deficit: 540,
  bmr: 1650,
  stepCalories: 150,
  trainingBurn: 300,
  cardioBurn: 100,
  stepCount: 8000,
  isTrainingDay: true,
  tef: 100,
  tefMode: 'dynamic',
  epoc: 60,
  epocTraining: 40,
  epocCardio: 20,
  epocFromTodaySessions: 60,
  epocCarryInCalories: 25,
  adaptiveThermogenesisCorrection: -120,
  adaptiveThermogenesisMode: 'smart',
  createdAt: 1000,
  updatedAt: 2000,
  ...overrides,
});

const detailInput = (overrides = {}) => ({
  snapshot: detailSnapshot(),
  dateKey: '2026-03-10',
  nutritionData: {
    '2026-03-10': {
      breakfast: [
        {
          id: 'f1',
          name: 'Oats',
          grams: 60,
          calories: 230,
          protein: 8,
          carbs: 40,
          fats: 4,
          fiber: 6,
          sodium: 2,
        },
      ],
      lunch: [
        {
          id: 'f2',
          name: 'Chicken breast',
          grams: 180,
          calories: 297,
          protein: 56,
          carbs: 0,
          fats: 6,
          fiber: null,
          sodium: null,
        },
        {
          id: 'f3',
          name: 'Rice',
          grams: 150,
          calories: 195,
          protein: 4,
          carbs: 43,
          fats: 0.5,
          fiber: 1,
          sodium: 5,
        },
      ],
    },
  },
  userData: { age: 30, weight: 74, height: 178, gender: 'male' },
  cardioSessions: [
    {
      id: 'c1',
      date: '2026-03-10',
      type: 'running',
      activeDurationSeconds: 1800,
      intensity: 'moderate',
      effortType: 'intensity',
      startTime: '18:00',
      stepOverlapEnabled: true,
    },
    {
      id: 'c2',
      date: '2026-03-11',
      type: 'running',
      activeDurationSeconds: 1800,
      intensity: 'moderate',
      effortType: 'intensity',
    },
  ],
  trainingSessions: [
    {
      id: 't1',
      date: '2026-03-10',
      type: 'trainingtype_1',
      activeDurationSeconds: 4500,
      intensity: 'vigorous',
      effortType: 'intensity',
      startTime: '07:30',
    },
  ],
  cardioTypes: {
    running: { label: 'Running', met: { moderate: 8 }, ambulatory: true },
  },
  trainingTypes: {
    trainingtype_1: { label: 'Bodybuilding', caloriesPerHour: 220 },
  },
  weightEntries: [
    { date: '2026-03-05', weight: 74.2 },
    { date: '2026-03-10', weight: 74 },
  ],
  bodyFatEntries: [{ date: '2026-03-10', bodyFat: 15.2 }],
  stepEntries: [{ date: '2026-03-10', steps: 8000, source: 'healthConnect' }],
  neatOverride: null,
  phaseLogV2: null,
  bodyFatTrackingEnabled: true,
  ...overrides,
});
test('buildDayLedgerDetailModel assembles sessions, meals and measurements', () => {
  const model = buildDayLedgerDetailModel(
    detailInput() as unknown as DayLedgerDetailInput
  );

  assert.ok(model);
  assert.equal(model.date, '2026-03-10');

  // Sessions: only this date's, both kinds, calories via canonical formulas
  assert.equal(model.sessions.length, 2);
  const cardio = model.sessions.find((row) => row.kind === 'cardio');
  const training = model.sessions.find((row) => row.kind === 'training');
  assert.equal(cardio!.label, 'Running');
  assert.equal(cardio!.effortDisplay, 'Moderate');
  assert.equal(cardio!.stepOverlapEnabled, true);
  assert.equal(training!.label, 'Bodybuilding');
  assert.equal(training!.effortDisplay, 'Vigorous');
  // (MET 8 - 1 resting) x 74kg x 0.5h = 259
  assert.equal(cardio!.calories, 259);
  // 220 cal/h x 74/75 kg x 1.25 (vigorous) x 1.25h = 339.2 -> 339
  assert.equal(training!.calories, 339);
  assert.equal(model.sessionsTotal, 259 + 339);

  // Nutrition: meal rows in MEAL_TYPE_ORDER, only non-empty meals
  assert.equal(model.nutrition.hasEntries, true);
  assert.deepEqual(
    model.nutrition.meals.map((meal) => meal.key),
    ['breakfast', 'lunch']
  );
  const lunch = model.nutrition.meals[1];
  assert.equal(lunch.calories, 297 + 195);
  assert.equal(lunch.entryCount, 2);
  assert.equal(model.nutrition.totals.calories, 230 + 297 + 195);
  // Fiber: chicken entry has fiber:null (untracked) -> partial; sodium missing on 2 of 3
  assert.equal(model.nutrition.microCoverage.fiber, true);
  assert.equal(model.nutrition.microCoverage.sodium, true);

  // Measurements: exact-date value + honest vs-prev delta
  assert.equal(model.measurements.weight.value, 74);
  assert.equal(model.measurements.weight.delta!.delta, -0.2);
  assert.equal(model.measurements.weight.delta!.spanDays, 5);
  assert.equal(model.measurements.bodyFat.value, 15.2);
  assert.equal(model.measurements.bodyFat.delta, null);

  // Step provenance + snapshot-context chips
  assert.equal(model.stepProvenance!.source, 'healthConnect');
  assert.equal(model.stepProvenance!.steps, 8000);
  assert.equal(model.dayShape.tefMode, 'dynamic');
  assert.equal(model.dayShape.atMode, 'smart');
  assert.equal(model.dayShape.atCorrection, -120);
  assert.equal(model.epoc.total, 60);
  assert.equal(model.epoc.carryIn, 25);
  assert.equal(model.epoc.fromToday, 60);
});

test('buildDayLedgerDetailModel HR effort copy matches HomeScreen (no "0 bpm")', () => {
  const hrSession = (averageHeartRate: unknown) => ({
    id: `hr-${String(averageHeartRate)}`,
    date: '2026-03-10',
    type: 'running',
    activeDurationSeconds: 1800,
    intensity: 'moderate',
    effortType: 'heartRate',
    averageHeartRate,
    startTime: '18:00',
  });
  const effortFor = (averageHeartRate: unknown) =>
    buildDayLedgerDetailModel(
      detailInput({
        cardioSessions: [hrSession(averageHeartRate)],
        trainingSessions: [],
      }) as unknown as DayLedgerDetailInput
    )!.sessions[0].effortDisplay;

  assert.equal(effortFor(152), '152 bpm');
  assert.equal(effortFor(0), 'N/A bpm');
  assert.equal(effortFor(''), 'N/A bpm');
  assert.equal(effortFor(null), 'N/A bpm');
  assert.equal(effortFor(undefined), 'N/A bpm');
});

test('buildDayLedgerDetailModel rejects a stale dateKey and malformed snapshots', () => {
  assert.equal(
    buildDayLedgerDetailModel(
      detailInput({ dateKey: '2026-03-09' }) as unknown as DayLedgerDetailInput
    ),
    null
  );
  assert.equal(
    buildDayLedgerDetailModel(
      detailInput({ snapshot: null }) as unknown as DayLedgerDetailInput
    ),
    null
  );
  assert.equal(
    buildDayLedgerDetailModel(
      detailInput({
        snapshot: { date: '2026-03-10' },
      }) as unknown as DayLedgerDetailInput
    ),
    null
  );
  // No food logged that day -> honest empty state
  assert.equal(
    buildDayLedgerDetailModel(
      detailInput({ nutritionData: {} }) as unknown as DayLedgerDetailInput
    )!.nutrition.hasEntries,
    false
  );
});

test('buildDayLedgerDetailModel honors BF-off, NEAT override and phase context', () => {
  const model = buildDayLedgerDetailModel(
    detailInput({
      bodyFatTrackingEnabled: false,
      neatOverride: {
        multiplier: 0.3,
        presetKey: 'active',
        label: 'Highly Active',
        updatedAt: 1,
      },
      phaseLogV2: {
        version: 2,
        phasesById: {
          p1: {
            id: 'p1',
            name: 'Summer cut',
            goalType: 'cutting',
            startDate: '2026-03-01',
            status: 'active',
          },
        },
        phaseOrder: ['p1'],
        activePhaseId: 'p1',
        logsById: {
          'p1:2026-03-10': {
            id: 'p1:2026-03-10',
            phaseId: 'p1',
            date: '2026-03-10',
            links: {},
            notes: 'Felt strong today.',
            createdAt: 1,
            updatedAt: 1,
          },
        },
        logIdsByPhaseId: { p1: ['p1:2026-03-10'] },
        logIdByPhaseDate: { p1: { '2026-03-10': 'p1:2026-03-10' } },
      },
    }) as unknown as DayLedgerDetailInput
  );

  assert.equal(model!.measurements.bodyFat.value, null);
  assert.equal(model!.neatOverride!.label, 'Highly Active');
  assert.equal(model!.neatOverride!.multiplier, 0.3);
  assert.ok(model!.phaseContext);
  assert.equal(model!.phaseContext.name, 'Summer cut');
  assert.equal(model!.phaseContext.notes, 'Felt strong today.');
  // links empty + notes -> PARTIAL (never COMPLETE)
  assert.equal(model!.phaseContext.complete, false);
  assert.equal(model!.phaseContext.partial, true);
});

// Card fixtures: "today" is 2026-03-20, so the 14-day window is 03-06..03-19.
const TODAY = '2026-03-20';
const logged = (
  date: string,
  deficit: number,
  overrides: Loose<DailySnapshot> = {}
) =>
  makeSnapshot({
    date,
    deficit,
    tdee: 2500,
    intake: 2500 - deficit,
    goalAtSnapshot: 'cutting',
    goalTarget: 300,
    ...overrides,
  });

test('isDayOnTarget: inclusive band, unknown deviation is never on target', () => {
  assert.equal(isDayOnTarget(100, 100), true);
  assert.equal(isDayOnTarget(-100, 100), true);
  assert.equal(isDayOnTarget(101, 100), false);
  assert.equal(isDayOnTarget(null, 100), false);
  assert.equal(isDayOnTarget(undefined, 100), false);
});

const judge = (
  intake: unknown,
  overrides: { targetCalories?: unknown; tolerance?: number } = {}
) =>
  judgeIntakeAgainstTarget({
    intake,
    targetCalories: 2500,
    tolerance: 100,
    ...overrides,
  });

test('judgeIntakeAgainstTarget: the band is inclusive on both sides', () => {
  assert.deepEqual(judge(2300), {
    status: INTAKE_TARGET_STATUS.UNDER,
    deviation: 200,
    range: { low: 2400, high: 2600 },
  });
  assert.equal(judge(2399).status, INTAKE_TARGET_STATUS.UNDER);
  assert.equal(judge(2400).status, INTAKE_TARGET_STATUS.ON_TARGET);
  assert.equal(judge(2600).status, INTAKE_TARGET_STATUS.ON_TARGET);
  assert.equal(judge(2601).status, INTAKE_TARGET_STATUS.OVER);
  assert.equal(judge(2601).deviation, -101);
});

test('judgeIntakeAgainstTarget: judges the whole-kcal numbers on screen', () => {
  assert.equal(judge(2600.4).status, INTAKE_TARGET_STATUS.ON_TARGET);
  assert.equal(judge(2600.5).status, INTAKE_TARGET_STATUS.OVER);
  assert.deepEqual(judge(2500, { targetCalories: 2499.6 }).range, {
    low: 2400,
    high: 2600,
  });
});

test('judgeIntakeAgainstTarget: the tolerance sets the range and verdict', () => {
  const strict = judge(2300, { tolerance: 50 });
  assert.deepEqual(strict.range, { low: 2450, high: 2550 });
  assert.equal(strict.status, INTAKE_TARGET_STATUS.UNDER);

  const loose = judge(2300, { tolerance: 250 });
  assert.deepEqual(loose.range, { low: 2250, high: 2750 });
  assert.equal(loose.status, INTAKE_TARGET_STATUS.ON_TARGET);

  // Default band is the setting's default (100).
  assert.deepEqual(
    judgeIntakeAgainstTarget({ intake: 2400, targetCalories: 2500 }).range,
    { low: 2400, high: 2600 }
  );
});

test('judgeIntakeAgainstTarget: nothing eaten keeps the range, no verdict', () => {
  [0, null, undefined, NaN].forEach((intake) => {
    assert.deepEqual(judge(intake), {
      status: null,
      deviation: null,
      range: { low: 2400, high: 2600 },
    });
  });
});

test('judgeIntakeAgainstTarget: an unusable target gives neither', () => {
  [0, -200, null, undefined, NaN].forEach((targetCalories) => {
    assert.deepEqual(judge(2000, { targetCalories }), {
      status: null,
      deviation: null,
      range: null,
    });
  });
  // A tiny target never produces a negative lower bound.
  assert.equal(judge(0, { targetCalories: 40 }).range!.low, 0);
});

// A cut day saved with a 2,200 target (TDEE 2,500, 300 deficit).
const savedDay = { tdee: 2500, goalTarget: 300, goalAtSnapshot: 'cutting' };
const dayTarget = (
  dateKey: string,
  snapshot: Loose<DailySnapshot> | undefined
) =>
  resolveDayCalorieTarget({
    dateKey,
    todayKey: '2026-03-20',
    snapshot,
    liveTargetCalories: 3000,
  } as Parameters<typeof resolveDayCalorieTarget>[0]);

test('resolveDayCalorieTarget: a finished day uses its saved target', () => {
  assert.deepEqual(dayTarget('2026-03-19', savedDay), {
    targetCalories: 2200,
    isSaved: true,
  });
  // A surplus is a negative deficit target.
  assert.equal(
    dayTarget('2026-03-19', { tdee: 2500, goalTarget: -500 }).targetCalories,
    3000
  );
  // A snapshot older than `goalTarget` uses its goal's nominal delta.
  assert.deepEqual(
    dayTarget('2026-03-19', { tdee: 2500, goalAtSnapshot: 'cutting' }),
    { targetCalories: 2200, isSaved: true }
  );
});

test('resolveDayCalorieTarget: today, the future and unsaved days stay live', () => {
  const live = { targetCalories: 3000, isSaved: false };
  assert.deepEqual(dayTarget('2026-03-20', savedDay), live);
  assert.deepEqual(dayTarget('2026-03-21', savedDay), live);
  assert.deepEqual(dayTarget('2026-03-19', undefined), live);
  assert.deepEqual(dayTarget('2026-03-19', { tdee: 2500 }), live);
  assert.deepEqual(dayTarget('2026-03-19', { ...savedDay, tdee: 0 }), live);
});

const progressFor = (
  dateKey: string,
  intake: number,
  snapshot: Loose<DailySnapshot> | null = savedDay
) =>
  getDayIntakeProgress({
    dateKey,
    todayKey: '2026-03-20',
    intake,
    snapshot,
    liveTargetCalories: 3000,
  } as Parameters<typeof getDayIntakeProgress>[0]);

test('getDayIntakeProgress: fills against the day’s own target', () => {
  assert.equal(progressFor('2026-03-19', 1100), 50); // saved 2,200
  assert.equal(progressFor('2026-03-19', 2400), 100); // over stays full
  // The same intake against today's live 3,000.
  assert.equal(progressFor('2026-03-20', 2400), 80);
});

test('getDayIntakeProgress: no rim without something honest to show', () => {
  assert.equal(progressFor('2026-03-21', 2000), null); // future
  assert.equal(progressFor('2026-03-19', 0), null); // nothing eaten
  assert.equal(progressFor('2026-03-20', 0), null);
  // `null`, not `undefined`, which would pick up the helper's default.
  assert.equal(progressFor('2026-03-19', 2000, null), null); // no saved target
});

const remainingFor = (intake: number, units?: UnitFormatter) =>
  describeIntakeRemaining({ intake, range: { low: 2400, high: 2600 } }, units);

test('formatIntakeRange: both ends in the energy unit', () => {
  const range = { low: 2400, high: 2600 };
  assert.equal(formatIntakeRange(range), '2,400 – 2,600');
  assert.equal(
    formatIntakeRange(range, createUnitFormatter({ energy: 'kJ' })),
    '10,042 – 10,878'
  );
});

test('describeIntakeRemaining: a span below the range', () => {
  assert.deepEqual(remainingFor(0), {
    prefix: null,
    amount: '2,400 – 2,600',
    caption: 'remaining',
  });
  assert.equal(remainingFor(2000)!.amount, '400 – 600');
  assert.equal(remainingFor(2399)!.amount, '1 – 201');
});

test('describeIntakeRemaining: only the top is left inside the range', () => {
  assert.deepEqual(remainingFor(2400), {
    prefix: 'up to',
    amount: '200',
    caption: 'remaining',
  });
  assert.equal(remainingFor(2560)!.amount, '40');
  // Nothing left at the very top, so no "up to".
  assert.deepEqual(remainingFor(2600.4), {
    prefix: null,
    amount: '0',
    caption: 'remaining',
  });
});

test('describeIntakeRemaining: over is measured from the top', () => {
  assert.deepEqual(remainingFor(2700), {
    prefix: null,
    amount: '100',
    caption: 'over target',
  });
  assert.equal(
    remainingFor(2700, createUnitFormatter({ energy: 'kJ' }))!.amount,
    '418'
  );
});

test('describeIntakeRemaining: no range, nothing to say', () => {
  assert.equal(describeIntakeRemaining({ intake: 100, range: null }), null);
});

test('buildDayLedgerCardSummary: nothing logged yields gaps, never zeros', () => {
  const empty = buildDayLedgerCardSummary({ snapshots: {}, todayKey: TODAY });
  assert.equal(empty.trackedDays, 0);
  assert.equal(empty.days.length, 14);
  assert.equal(empty.days.at(-1)!.date, '2026-03-19');
  assert.ok(
    empty.days.every((day) => day.kind === null && day.balance === null)
  );
  assert.equal(empty.avgBalance7, null);
  assert.equal(empty.avgBalance14, null);
  assert.equal(empty.yesterday, null);
  assert.equal(empty.streak, 0);

  const invalidToday = buildDayLedgerCardSummary({
    snapshots: { '2026-03-19': logged('2026-03-19', 300) },
    todayKey: 'nope',
  });
  assert.equal(invalidToday.trackedDays, 1);
  assert.deepEqual(invalidToday.days, []);
});

test('buildDayLedgerCardSummary: a seeded snapshot with no intake is not a logged day', () => {
  const summary = buildDayLedgerCardSummary({
    snapshots: {
      '2026-03-18': logged('2026-03-18', 300),
      // The app seeds yesterday on launch: valid snapshot, nothing eaten.
      '2026-03-19': makeSnapshot({
        date: '2026-03-19',
        intake: 0,
        deficit: 2500,
        tdee: 2500,
      }),
    },
    todayKey: TODAY,
  });

  assert.equal(summary.trackedDays, 1);
  assert.equal(summary.loggedDays, 1);
  assert.equal(summary.yesterday, null);
  assert.equal(summary.yesterdayKey, '2026-03-19');
  assert.equal(summary.yesterdayPreview?.hasLoggedFood, false);
  assert.equal(summary.yesterdayPreview?.tdee, 2500);
  assert.equal(summary.yesterdayPreview?.deficit, null);
  assert.equal(summary.yesterdayPreview?.balanceKind, null);
  assert.equal(summary.days.at(-1)!.kind, null);

  const emptyHistory = buildDayLedgerCardSummary({
    snapshots: {
      '2026-03-19': makeSnapshot({
        date: '2026-03-19',
        intake: 0,
        deficit: 2500,
        tdee: 2500,
      }),
    },
    todayKey: TODAY,
  });
  assert.equal(emptyHistory.trackedDays, 0);
  assert.equal(emptyHistory.yesterday, null);
  assert.equal(emptyHistory.yesterdayKey, '2026-03-19');
  assert.equal(emptyHistory.yesterdayPreview?.tdee, 2500);
  assert.equal(emptyHistory.yesterdayPreview?.hasLoggedFood, false);
});

test('buildDayLedgerCardSummary: today never feeds the window', () => {
  const summary = buildDayLedgerCardSummary({
    snapshots: {
      '2026-03-19': logged('2026-03-19', 280),
      [TODAY]: logged(TODAY, 2000),
    },
    todayKey: TODAY,
  });
  assert.equal(
    summary.days.some((day) => day.date === TODAY),
    false
  );
  assert.equal(summary.avgBalance14, 280);
  assert.equal(summary.yesterday!.balance, 280);
});

test('buildDayLedgerCardSummary: deviation, on-target count and 7d/14d averages', () => {
  const summary = buildDayLedgerCardSummary({
    snapshots: {
      '2026-03-19': logged('2026-03-19', 340), // +40  on target
      '2026-03-18': logged('2026-03-18', 150), // -150 off
      '2026-03-17': logged('2026-03-17', 300), //  0   on target
      '2026-03-08': logged('2026-03-08', 600), // +300 off (outside the 7d window)
    },
    todayKey: TODAY,
    tolerance: 100,
  });

  assert.equal(summary.yesterday!.deviation, 40);
  assert.equal(summary.yesterday!.target, 300);
  assert.equal(summary.loggedDays, 4);
  assert.equal(summary.judgedDays, 4);
  assert.equal(summary.onTargetDays, 2);
  assert.equal(summary.avgBalance7, 263); // (340 + 150 + 300) / 3
  assert.equal(summary.avgBalance14, 348); // (340 + 150 + 300 + 600) / 4

  const strict = buildDayLedgerCardSummary({
    snapshots: { '2026-03-19': logged('2026-03-19', 340) },
    todayKey: TODAY,
    tolerance: 30,
  });
  assert.equal(strict.onTargetDays, 0);
});

test("buildDayLedgerCardSummary: a legacy snapshot is judged against its goal's nominal delta", () => {
  const legacy: Loose<DailySnapshot> = logged('2026-03-19', 320);
  delete legacy.goalTarget;
  const summary = buildDayLedgerCardSummary({
    snapshots: { '2026-03-19': legacy },
    todayKey: TODAY,
  } as Parameters<typeof buildDayLedgerCardSummary>[0]);
  assert.equal(summary.yesterday!.target, 300);
  assert.equal(summary.yesterday!.onTarget, true);

  const noGoal: Loose<DailySnapshot> = logged('2026-03-19', 320);
  delete noGoal.goalTarget;
  delete noGoal.goalAtSnapshot;
  const unjudged = buildDayLedgerCardSummary({
    snapshots: { '2026-03-19': noGoal },
    todayKey: TODAY,
  } as Parameters<typeof buildDayLedgerCardSummary>[0]);
  assert.equal(unjudged.yesterday!.target, null);
  assert.equal(unjudged.judgedDays, 0);
  assert.equal(unjudged.onTargetDays, 0);
});

test('buildDayLedgerCardSummary: streak = consecutive on-target days under the current goal', () => {
  const snapshots = {
    '2026-03-19': logged('2026-03-19', 310),
    '2026-03-18': logged('2026-03-18', 290),
    '2026-03-17': logged('2026-03-17', 300),
    '2026-03-16': logged('2026-03-16', 900), // off target: breaks the run
    '2026-03-15': logged('2026-03-15', 300),
  };

  const summary = buildDayLedgerCardSummary({
    snapshots,
    todayKey: TODAY,
    currentGoal: 'cutting',
  });
  assert.equal(summary.streak, 3);
  assert.equal(summary.streakGoal, 'cutting');

  // The user switched goals: the old goal's run is not their streak.
  assert.equal(
    buildDayLedgerCardSummary({
      snapshots,
      todayKey: TODAY,
      currentGoal: 'maintenance',
    }).streak,
    0
  );

  // A goal change inside the run ends it at the change.
  const switched = buildDayLedgerCardSummary({
    snapshots: {
      ...snapshots,
      '2026-03-17': logged('2026-03-17', 0, {
        goalAtSnapshot: 'maintenance',
        goalTarget: 0,
      }),
    },
    todayKey: TODAY,
    currentGoal: 'cutting',
  });
  assert.equal(switched.streak, 2);

  // A missed (unlogged) day also ends it.
  const gap: Partial<typeof snapshots> = { ...snapshots };
  delete gap['2026-03-18'];
  assert.equal(
    buildDayLedgerCardSummary({
      snapshots: gap,
      todayKey: TODAY,
      currentGoal: 'cutting',
    }).streak,
    1
  );
});

test('buildDayLedgerCardSummary: balance counts and balance-kind streak over finished window', () => {
  const summary = buildDayLedgerCardSummary({
    snapshots: {
      '2026-03-19': logged('2026-03-19', -200), // surplus
      '2026-03-18': logged('2026-03-18', -150), // surplus
      '2026-03-17': logged('2026-03-17', 0), // maintenance
      '2026-03-16': logged('2026-03-16', 300), // deficit
      '2026-03-15': logged('2026-03-15', 400), // deficit
      [TODAY]: logged(TODAY, 900), // today excluded
    },
    todayKey: TODAY,
  });
  assert.equal(summary.deficitDays, 2);
  assert.equal(summary.surplusDays, 2);
  assert.equal(summary.maintenanceDays, 1);
  assert.equal(summary.balanceStreak, 2);
  assert.equal(summary.balanceStreakKind, 'surplus');

  // Unlogged yesterday breaks the balance streak to 0 / null.
  const noYesterday = buildDayLedgerCardSummary({
    snapshots: {
      '2026-03-18': logged('2026-03-18', 300),
      '2026-03-17': logged('2026-03-17', 300),
      [TODAY]: logged(TODAY, 300),
    },
    todayKey: TODAY,
  });
  assert.equal(noYesterday.deficitDays, 2);
  assert.equal(noYesterday.surplusDays, 0);
  assert.equal(noYesterday.maintenanceDays, 0);
  assert.equal(noYesterday.balanceStreak, 0);
  assert.equal(noYesterday.balanceStreakKind, null);

  // Gap inside the run ends the balance streak at the gap.
  const gapped = buildDayLedgerCardSummary({
    snapshots: {
      '2026-03-19': logged('2026-03-19', 300),
      '2026-03-17': logged('2026-03-17', 300),
    },
    todayKey: TODAY,
  });
  assert.equal(gapped.balanceStreak, 1);
  assert.equal(gapped.balanceStreakKind, 'deficit');
});

test("buildDaySnapshotPreview: exposes the day's target and its deviation", () => {
  const preview = buildDaySnapshotPreview(
    makeSnapshot({
      deficit: 340,
      goalTarget: 300,
      goalAtSnapshot: 'cutting',
    })
  );
  assert.equal(preview!.goalTarget, 300);
  assert.equal(preview!.targetDeviation, 40);

  const unknown = buildDaySnapshotPreview(
    makeSnapshot({
      goalAtSnapshot: undefined,
      goalTarget: undefined,
    })
  );
  assert.equal(unknown!.goalTarget, null);
  assert.equal(unknown!.targetDeviation, null);
});

test('describeGoalTarget words a daily target by direction', () => {
  assert.equal(describeGoalTarget(300), '300 kcal deficit');
  assert.equal(describeGoalTarget(-500), '500 kcal surplus');
  assert.equal(describeGoalTarget(0), 'at TDEE');
  assert.equal(describeGoalTarget(null), 'at TDEE');
});

test('buildDaySnapshotPreview: a day with nothing eaten keeps TDEE and burn bars, with null balance/kind/verdict', () => {
  const unlogged = buildDaySnapshotPreview(
    makeSnapshot({
      intake: 0,
      tdee: 2062,
      deficit: 2062,
      bmr: 1600,
      stepCalories: 462,
      trainingBurn: 0,
      cardioBurn: 0,
      tef: 0,
      epoc: 0,
      adaptiveThermogenesisCorrection: 0,
      goalAtSnapshot: 'maintenance',
      goalTarget: 0,
    })
  );
  assert.equal(unlogged!.hasLoggedFood, false);
  assert.equal(unlogged!.tdee, 2062);
  assert.equal(unlogged!.intake, 0);
  assert.equal(unlogged!.deficit, null);
  assert.equal(unlogged!.balanceKind, null);
  assert.equal(unlogged!.goalTarget, 0);
  assert.equal(unlogged!.targetDeviation, null);
  assert.ok(unlogged!.barSegments.length > 0);
});

test('summarizeMonthSnapshots counts finished, logged days that hit their own target', () => {
  const day = (
    date: string,
    deficit: number,
    overrides: Loose<DailySnapshot> = {}
  ) => ({
    date,
    tdee: 2500,
    intake: 2500 - deficit,
    deficit,
    goalAtSnapshot: 'cutting',
    goalTarget: 300,
    ...overrides,
  });
  const snapshots = {
    '2026-03-01': day('2026-03-01', 320), // +20  on target
    '2026-03-02': day('2026-03-02', 150), // -150 off
    '2026-03-03': day('2026-03-03', 380), // +80  on target
    // Recorded under a different target: judged against ITS target, not 300.
    '2026-03-04': day('2026-03-04', 0, {
      goalTarget: 0,
      goalAtSnapshot: 'maintenance',
    }),
    // Nothing eaten (launch-seeded): never judged.
    '2026-03-05': day('2026-03-05', 2500, { intake: 0 }),
    // Today is still in progress: never judged.
    '2026-03-06': day('2026-03-06', 300),
  };

  const summary = summarizeMonthSnapshots(
    snapshots as unknown as Parameters<typeof summarizeMonthSnapshots>[0],
    2026,
    2,
    '2026-03-06',
    {
      tolerance: 100,
    }
  );
  assert.equal(summary.judgedDays, 4);
  assert.equal(summary.onTargetDays, 3);

  const strict = summarizeMonthSnapshots(
    snapshots as unknown as Parameters<typeof summarizeMonthSnapshots>[0],
    2026,
    2,
    '2026-03-06',
    {
      tolerance: 50,
    }
  );
  assert.equal(strict.onTargetDays, 2); // the +80 day drops out
});

test('buildDayLedgerCardSummary: firstLoggedDate is the earliest logged day, ignoring empty and future ones', () => {
  const summary = buildDayLedgerCardSummary({
    snapshots: {
      // Seeded on launch, nothing eaten: not a logged day, so not "since".
      '2026-02-01': makeSnapshot({
        date: '2026-02-01',
        intake: 0,
        deficit: 2500,
      }),
      '2026-03-10': logged('2026-03-10', 300),
      '2026-03-19': logged('2026-03-19', 300),
      // After today: ignored.
      '2026-04-01': logged('2026-04-01', 300),
    },
    todayKey: TODAY,
  });
  assert.equal(summary.firstLoggedDate, '2026-03-10');
  assert.equal(summary.trackedDays, 2);

  const none = buildDayLedgerCardSummary({ snapshots: {}, todayKey: TODAY });
  assert.equal(none.firstLoggedDate, null);
});

test('buildCalendarDayTargetVerdict judges past days by saved target, today by live target, and skips future/unsaved/empty days', () => {
  const savedSnapshot = makeSnapshot({
    date: '2026-03-10',
    tdee: 2500,
    goalAtSnapshot: 'cutting',
    goalTarget: 300, // saved calorie target = 2200
  });

  // Past day inside range [2100, 2300] -> onTarget, distance 0
  const onTarget = buildCalendarDayTargetVerdict({
    dateKey: '2026-03-10',
    todayKey: TODAY,
    intake: 2180,
    snapshot: savedSnapshot,
    liveTargetCalories: 3000, // ignored on finished day with saved target
    tolerance: 100,
  });
  assert.deepEqual(onTarget, {
    status: INTAKE_TARGET_STATUS.ON_TARGET,
    deviation: 20,
    range: { low: 2100, high: 2300 },
    distanceFromRange: 0,
    isSaved: true,
  });

  // Past day above range -> over, distance from range.high (2440 - 2300 = 140)
  const over = buildCalendarDayTargetVerdict({
    dateKey: '2026-03-10',
    todayKey: TODAY,
    intake: 2440,
    snapshot: savedSnapshot,
    tolerance: 100,
  });
  assert.equal(over!.status, INTAKE_TARGET_STATUS.OVER);
  assert.equal(over!.distanceFromRange, 140);

  // Past day below range -> under, distance from range.low (2100 - 1750 = 350)
  const under = buildCalendarDayTargetVerdict({
    dateKey: '2026-03-10',
    todayKey: TODAY,
    intake: 1750,
    snapshot: savedSnapshot,
    tolerance: 100,
  });
  assert.equal(under!.status, INTAKE_TARGET_STATUS.UNDER);
  assert.equal(under!.distanceFromRange, 350);

  // Tighter tolerance flips the same 2180 kcal? No, 2120 kcal (+80) flips from onTarget at 100 to under at 50
  const tightened = buildCalendarDayTargetVerdict({
    dateKey: '2026-03-10',
    todayKey: TODAY,
    intake: 2120,
    snapshot: savedSnapshot,
    tolerance: 50,
  });
  assert.equal(tightened!.status, INTAKE_TARGET_STATUS.UNDER);
  assert.equal(tightened!.distanceFromRange, 30); // range [2150, 2250] -> 2150 - 2120

  // Past day with no usable snapshot is never judged against today's live target
  assert.equal(
    buildCalendarDayTargetVerdict({
      dateKey: '2026-03-10',
      todayKey: TODAY,
      intake: 2200,
      snapshot: null,
      liveTargetCalories: 2200,
      tolerance: 100,
    }),
    null
  );

  // Today uses liveTargetCalories (isSaved: false)
  const todayUnder = buildCalendarDayTargetVerdict({
    dateKey: TODAY,
    todayKey: TODAY,
    intake: 600,
    snapshot: null,
    liveTargetCalories: 2200,
    tolerance: 100,
  });
  assert.deepEqual(todayUnder, {
    status: INTAKE_TARGET_STATUS.UNDER,
    deviation: 1600,
    range: { low: 2100, high: 2300 },
    distanceFromRange: 1500,
    isSaved: false,
  });

  // Today without liveTargetCalories -> null
  assert.equal(
    buildCalendarDayTargetVerdict({
      dateKey: TODAY,
      todayKey: TODAY,
      intake: 600,
      snapshot: null,
      tolerance: 100,
    }),
    null
  );

  // Future date with pre-logged food -> never judged
  assert.equal(
    buildCalendarDayTargetVerdict({
      dateKey: '2026-03-25',
      todayKey: TODAY,
      intake: 2200,
      snapshot: null,
      liveTargetCalories: 2200,
      tolerance: 100,
    }),
    null
  );

  // Zero / empty intake -> never judged
  assert.equal(
    buildCalendarDayTargetVerdict({
      dateKey: '2026-03-10',
      todayKey: TODAY,
      intake: 0,
      snapshot: savedSnapshot,
      tolerance: 100,
    }),
    null
  );
});

test('buildDayLedgerRows subtracts customTdeeModifierCalories from NEAT and emits modifier row & preview fields', () => {
  const plusTenSnap = makeSnapshot({
    baselineTdee: 2860, // 2600 unmodified + 260 (+10%)
    tdee: 2740,
    customTdeeModifierPercent: 10,
    customTdeeModifierCalories: 260,
  });

  const { rows: plusRows, neatCalories: plusNeat } =
    buildDayLedgerRows(plusTenSnap);
  assert.equal(plusNeat, 300);
  assert.deepEqual(
    plusRows.map((row) => row.key),
    [
      'bmr',
      'neat',
      'steps',
      'training',
      'cardio',
      'epoc',
      'tef',
      'custom-tdee-modifier',
      'adaptive',
    ]
  );
  const modifierRow = plusRows.find((r) => r.key === 'custom-tdee-modifier');
  assert.equal(modifierRow!.label, 'Modifier (+10%)');
  assert.equal(modifierRow!.value, 260);
  assert.equal(modifierRow!.colorClass, 'bg-accent-amber');

  const plusPreview = buildDaySnapshotPreview(plusTenSnap);
  assert.equal(plusPreview!.customTdeeModifierPercent, 10);
  assert.equal(plusPreview!.customTdeeModifierCalories, 260);
  assert.ok(
    plusPreview!.barSegments.some(
      (seg) => seg.key === 'custom-tdee-modifier' && seg.value === 260
    )
  );

  // Negative modifier stays out of positive-only barSegments while keeping NEAT intact.
  const minusThreeSnap = makeSnapshot({
    baselineTdee: 2522, // 2600 - 78 (-3%)
    tdee: 2402,
    customTdeeModifierPercent: -3,
    customTdeeModifierCalories: -78,
  });
  const { rows: minusRows, neatCalories: minusNeat } =
    buildDayLedgerRows(minusThreeSnap);
  assert.equal(minusNeat, 300);
  const negRow = minusRows.find((r) => r.key === 'custom-tdee-modifier');
  assert.equal(negRow!.label, 'Modifier (-3%)');
  assert.equal(negRow!.value, -78);

  const minusPreview = buildDaySnapshotPreview(minusThreeSnap);
  assert.equal(
    minusPreview!.barSegments.some((seg) => seg.key === 'custom-tdee-modifier'),
    false
  );

  const detail = buildDayLedgerDetailModel({
    snapshot: plusTenSnap,
    dateKey: '2026-03-10',
  });
  assert.equal(detail!.dayShape.customTdeeModifierPercent, 10);
  assert.equal(detail!.dayShape.customTdeeModifierCalories, 260);
});
