import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computeAdaptiveThermogenesis,
  getAdaptiveThermogenesisSmartModeDataStatus,
  resolveAdaptiveThermogenesisMode,
  SMART_WEIGHT_STALENESS_MAX_AGE_DAYS,
} from '../../src/utils/calculations/adaptiveThermogenesis.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type { DailySnapshots } from '../../src/types/snapshots.ts';
import type { Loose } from '../../src/tests/types.ts';

/** `selectedGoal` was only written by old versions. */
type DetailedResult = ReturnType<typeof computeAdaptiveThermogenesis> & {
  details: Record<
    | 'balancePressure'
    | 'cutPressure'
    | 'surplusPressure'
    | 'windowDays'
    | 'validDays',
    number
  >;
};
type StoredSnapshots = Record<
  string,
  Loose<DailySnapshots[DateKey]> & { selectedGoal?: string }
>;

const padDay = (day: number) => String(day).padStart(2, '0');
const makeDateKey = (day: number) => `2026-03-${padDay(day)}`;

const buildGoalHistory = ({
  days,
  endDay,
  dayGoal,
}: {
  days: number;
  endDay: number;
  dayGoal: (day: number) => string;
}) => {
  const snapshots: StoredSnapshots = {};
  for (let offset = 0; offset < days; offset += 1) {
    const day = endDay - days + 1 + offset;
    const dateKey = makeDateKey(day);
    snapshots[dateKey] = {
      date: dateKey,
      goalAtSnapshot: dayGoal(day),
      baselineTdee: 2500,
      tdee: 2500,
      intake: 2000,
    };
  }
  return { snapshots, endDateKey: makeDateKey(endDay) };
};

test('resolveAdaptiveThermogenesisMode respects explicit context mode overrides', () => {
  const mode = resolveAdaptiveThermogenesisMode({
    userData: {
      adaptiveThermogenesisEnabled: false,
      adaptiveThermogenesisSmartMode: false,
    },
    adaptiveThermogenesisContext: {
      mode: 'smart',
    },
  });

  assert.equal(mode, 'smart');
});

test('computeAdaptiveThermogenesis crude mode returns staged negative correction during extended cut', () => {
  const { snapshots, endDateKey } = buildGoalHistory({
    days: 28,
    endDay: 28,
    dayGoal: () => 'cutting',
  });

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'cutting',
    dateKey: endDateKey,
    dailySnapshots: snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]);

  assert.equal(result.mode, 'crude');
  assert.equal(result.correction, -250);
  assert.equal(result.active, true);
});

test('crude mode maps cut pressure tiers to milestone corrections', () => {
  const expectations = [
    { days: 1, cutPressure: 1, correction: 0 },
    { days: 2, cutPressure: 2, correction: 0 },
    { days: 3, cutPressure: 3, correction: -50 },
    { days: 7, cutPressure: 7, correction: -100 },
    { days: 14, cutPressure: 14, correction: -175 },
    { days: 21, cutPressure: 21, correction: -250 },
    { days: 28, cutPressure: 28, correction: -250 },
  ];

  expectations.forEach(({ days, cutPressure, correction }) => {
    const { snapshots, endDateKey } = buildGoalHistory({
      days,
      endDay: days,
      dayGoal: () => 'cutting',
    });
    const result = computeAdaptiveThermogenesis({
      mode: 'crude',
      selectedGoal: 'cutting',
      dateKey: endDateKey,
      dailySnapshots: snapshots,
    } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

    assert.equal(
      result.details!.balancePressure,
      -cutPressure,
      `net pressure after ${days} cut days`
    );
    assert.equal(
      result.details!.cutPressure,
      cutPressure,
      `cut pressure after ${days} cut days`
    );
    assert.equal(
      result.details!.surplusPressure,
      0,
      `surplus pressure after ${days} cut days`
    );
    assert.equal(
      result.correction,
      correction,
      `correction after ${days} cut days`
    );
  });
});

test('crude mode maps surplus pressure tiers to milestone corrections', () => {
  const expectations = [
    { days: 9, surplusPressure: 6.75, correction: 0 },
    { days: 10, surplusPressure: 7.5, correction: 50 },
    { days: 18, surplusPressure: 13.5, correction: 50 },
    { days: 19, surplusPressure: 14.25, correction: 100 },
    { days: 27, surplusPressure: 20.25, correction: 100 },
    { days: 28, surplusPressure: 21, correction: 150 },
  ];

  expectations.forEach(({ days, surplusPressure, correction }) => {
    const { snapshots, endDateKey } = buildGoalHistory({
      days,
      endDay: days,
      dayGoal: () => 'bulking',
    });
    const result = computeAdaptiveThermogenesis({
      mode: 'crude',
      selectedGoal: 'bulking',
      dateKey: endDateKey,
      dailySnapshots: snapshots,
    } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

    assert.equal(
      result.details!.balancePressure,
      surplusPressure,
      `net pressure after ${days} surplus days`
    );
    assert.equal(
      result.details!.surplusPressure,
      surplusPressure,
      `surplus pressure after ${days} surplus days`
    );
    assert.equal(
      result.details!.cutPressure,
      0,
      `cut pressure after ${days} surplus days`
    );
    assert.equal(
      result.correction,
      correction,
      `correction after ${days} surplus days`
    );
  });
});

test('crude keeps a non-zero high-tier correction on an isolated maintenance day after a long cut', () => {
  const { snapshots, endDateKey } = buildGoalHistory({
    days: 21,
    endDay: 21,
    dayGoal: (day) => (day === 21 ? 'maintenance' : 'cutting'),
  });

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'maintenance',
    dateKey: endDateKey,
    dailySnapshots: snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  assert.equal(result.details!.balancePressure, -19.75);
  assert.equal(result.details!.cutPressure, 19.75);
  assert.equal(result.details!.surplusPressure, 0);
  assert.equal(result.correction, -175);
  assert.equal(result.active, true);
});

test('crude preserves the accumulated deficit into the cut days that follow a maintenance day', () => {
  const { snapshots, endDateKey } = buildGoalHistory({
    days: 22,
    endDay: 22,
    dayGoal: (day) => (day === 21 ? 'maintenance' : 'cutting'),
  });

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'cutting',
    dateKey: endDateKey,
    dailySnapshots: snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  assert.equal(result.details!.balancePressure, -20.75);
  assert.equal(result.correction, -175);
});

test('crude unwinds negative pressure faster with surplus than with maintenance', () => {
  const singleSurplus = buildGoalHistory({
    days: 21,
    endDay: 21,
    dayGoal: (day) => (day === 21 ? 'bulking' : 'cutting'),
  });
  const singleMaintenance = buildGoalHistory({
    days: 21,
    endDay: 21,
    dayGoal: (day) => (day === 21 ? 'maintenance' : 'cutting'),
  });

  const afterSurplus = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'bulking',
    dateKey: singleSurplus.endDateKey,
    dailySnapshots: singleSurplus.snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;
  const afterMaintenance = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'maintenance',
    dateKey: singleMaintenance.endDateKey,
    dailySnapshots: singleMaintenance.snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  assert.equal(afterSurplus.details!.balancePressure, -18);
  assert.equal(afterMaintenance.details!.balancePressure, -19.75);
  assert.ok(
    afterSurplus.details!.balancePressure >
      afterMaintenance.details!.balancePressure
  );
  assert.equal(afterSurplus.correction, -175);
  assert.equal(afterMaintenance.correction, -175);
});

test('crude surplus clears a deep cut deficit within the lookback window while maintenance lingers', () => {
  const cutThenSurplus = buildGoalHistory({
    days: 28,
    endDay: 28,
    dayGoal: (day) => (day <= 18 ? 'cutting' : 'bulking'),
  });
  const cutThenMaintenance = buildGoalHistory({
    days: 28,
    endDay: 28,
    dayGoal: (day) => (day <= 18 ? 'cutting' : 'maintenance'),
  });

  const surplusResult = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'bulking',
    dateKey: cutThenSurplus.endDateKey,
    dailySnapshots: cutThenSurplus.snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;
  const maintenanceResult = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'maintenance',
    dateKey: cutThenMaintenance.endDateKey,
    dailySnapshots: cutThenMaintenance.snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  // 18 cut + 10 surplus: cut unwound at +2/day to 0, then surplus +0.75.
  assert.equal(surplusResult.details!.cutPressure, 0);
  assert.equal(surplusResult.details!.surplusPressure, 0.75);
  assert.equal(surplusResult.details!.balancePressure, 0.75);
  assert.equal(surplusResult.correction, 0);
  // 18 cut + 10 maintenance: cut decays by +0.25/day to 15.5 -> still -175.
  assert.equal(maintenanceResult.details!.cutPressure, 15.5);
  assert.equal(maintenanceResult.details!.surplusPressure, 0);
  assert.equal(maintenanceResult.details!.balancePressure, -15.5);
  assert.equal(maintenanceResult.correction, -175);
});

test('crude resets to -1.0 when a cut day follows positive (surplus) pressure', () => {
  const { snapshots, endDateKey } = buildGoalHistory({
    days: 11,
    endDay: 11,
    dayGoal: (day) => (day === 11 ? 'cutting' : 'bulking'),
  });

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'cutting',
    dateKey: endDateKey,
    dailySnapshots: snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  assert.equal(result.details!.cutPressure, 1);
  assert.equal(result.details!.surplusPressure, 0);
  assert.equal(result.details!.balancePressure, -1);
  assert.equal(result.correction, 0);
});

test('crude prefers snapshot.selectedGoal over goalAtSnapshot', () => {
  const { snapshots, endDateKey } = buildGoalHistory({
    days: 5,
    endDay: 5,
    dayGoal: () => 'cutting',
  });
  const lastKey = makeDateKey(5);
  snapshots[lastKey].selectedGoal = 'bulking';
  snapshots[lastKey].goalAtSnapshot = 'cutting';

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'bulking',
    dateKey: endDateKey,
    dailySnapshots: snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  // Days 1-4 cut (-4), day 5 surplus (+2) => -2, still neutral zone.
  assert.equal(result.details!.balancePressure, -2);
  assert.equal(result.correction, 0);
});

test('crude falls back to goalAtSnapshot and skips snapshots without a goal', () => {
  const snapshots = {
    [makeDateKey(1)]: { date: makeDateKey(1), goalAtSnapshot: 'cutting' },
    [makeDateKey(2)]: { date: makeDateKey(2) },
    [makeDateKey(3)]: { date: makeDateKey(3), goalAtSnapshot: 'cutting' },
  };

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'cutting',
    dateKey: makeDateKey(3),
    dailySnapshots: snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  assert.equal(result.details!.windowDays, 2);
  assert.equal(result.details!.balancePressure, -2);
  assert.equal(result.correction, 0);
});

test('crude stays neutral with maintenance-only goal history', () => {
  const { snapshots, endDateKey } = buildGoalHistory({
    days: 10,
    endDay: 10,
    dayGoal: () => 'maintenance',
  });

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'maintenance',
    dateKey: endDateKey,
    dailySnapshots: snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]) as DetailedResult;

  assert.equal(result.details!.balancePressure, 0);
  assert.equal(result.correction, 0);
  assert.equal(result.active, false);
});

test('crude only evaluates snapshots inside the 28-day window', () => {
  const snapshots = {
    '2026-02-28': { date: '2026-02-28', goalAtSnapshot: 'cutting' },
  };

  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'cutting',
    dateKey: '2026-03-28',
    dailySnapshots: snapshots,
  } as unknown as Parameters<
    typeof computeAdaptiveThermogenesis
  >[0]) as DetailedResult;

  assert.equal(result.details!.windowDays, 0);
  assert.equal(result.correction, 0);
  assert.equal(result.active, false);
});

test('crude returns an invalid-date state for an unparseable dateKey', () => {
  const result = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'cutting',
    dateKey: 'not-a-date',
    dailySnapshots: {},
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]);

  assert.equal(result.correction, 0);
  assert.equal(result.active, false);
  assert.equal(result.details!.reason, 'invalid-date');
});

test('crude corrections stay bounded at the lookback extremes', () => {
  const cut = buildGoalHistory({
    days: 28,
    endDay: 28,
    dayGoal: () => 'cutting',
  });
  const surplus = buildGoalHistory({
    days: 28,
    endDay: 28,
    dayGoal: () => 'bulking',
  });

  const cutResult = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'cutting',
    dateKey: cut.endDateKey,
    dailySnapshots: cut.snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]);
  const surplusResult = computeAdaptiveThermogenesis({
    mode: 'crude',
    selectedGoal: 'bulking',
    dateKey: surplus.endDateKey,
    dailySnapshots: surplus.snapshots,
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]);

  assert.equal(cutResult.correction, -250);
  assert.equal(surplusResult.correction, 150);
});

test('computeAdaptiveThermogenesis smart mode returns negative correction when observed loss is slower than expected', () => {
  const dailySnapshots: StoredSnapshots = {};
  for (let day = 1; day <= 28; day += 1) {
    const dateKey = `2026-03-${String(day).padStart(2, '0')}`;
    dailySnapshots[dateKey] = {
      date: dateKey,
      baselineTdee: 2500,
      tdee: 2500,
      intake: 2000,
    };
  }

  const weightEntries = [
    { date: '2026-03-01', weight: 80.0 },
    { date: '2026-03-08', weight: 79.8 },
    { date: '2026-03-15', weight: 79.5 },
    { date: '2026-03-28', weight: 79.0 },
  ];

  const result = computeAdaptiveThermogenesis({
    mode: 'smart',
    selectedGoal: 'cutting',
    dateKey: '2026-03-28',
    dailySnapshots,
    weightEntries,
  });

  assert.equal(result.mode, 'smart');
  assert.equal(result.insufficientData, false);
  assert.ok(result.correction < 0);
});

test('computeAdaptiveThermogenesis smart mode returns insufficientData when snapshot window is sparse', () => {
  const result = computeAdaptiveThermogenesis({
    mode: 'smart',
    selectedGoal: 'cutting',
    dateKey: '2026-03-28',
    dailySnapshots: {
      '2026-03-28': {
        date: '2026-03-28',
        baselineTdee: 2400,
        intake: 2000,
      },
    },
    weightEntries: [
      { date: '2026-03-01', weight: 80 },
      { date: '2026-03-28', weight: 79 },
    ],
  } as Parameters<typeof computeAdaptiveThermogenesis>[0]);

  assert.equal(result.mode, 'smart');
  assert.equal(result.insufficientData, true);
  assert.equal(result.correction, 0);
});

test('computeAdaptiveThermogenesis smart mode supports optional smoothing and exposes applied smoothing metadata', () => {
  const dailySnapshots: StoredSnapshots = {};
  for (let day = 1; day <= 28; day += 1) {
    const dateKey = `2026-03-${String(day).padStart(2, '0')}`;
    dailySnapshots[dateKey] = {
      date: dateKey,
      baselineTdee: 2500,
      tdee: 2500,
      intake: 2050,
    };
  }

  const weightEntries = [
    { date: '2026-03-01', weight: 80.0 },
    { date: '2026-03-08', weight: 79.7 },
    { date: '2026-03-15', weight: 80.3 },
    { date: '2026-03-22', weight: 79.2 },
    { date: '2026-03-28', weight: 78.9 },
  ];

  const result = computeAdaptiveThermogenesis({
    mode: 'smart',
    selectedGoal: 'cutting',
    dateKey: '2026-03-28',
    dailySnapshots,
    weightEntries,
    adaptiveSmoothingEnabled: true,
    adaptiveSmoothingMethod: 'sma',
    adaptiveSmoothingWindowDays: 7,
  });

  assert.equal(result.mode, 'smart');
  assert.equal(result.insufficientData, false);
  assert.equal(result.signal?.smoothingEnabled, true);
  assert.equal(result.signal?.smoothingMethod, 'sma');
  assert.equal(result.signal?.smoothingWindowDays, 7);
});

const buildFullSmartWindow = () => {
  const dailySnapshots: StoredSnapshots = {};
  for (let day = 1; day <= 28; day += 1) {
    const dateKey = `2026-03-${String(day).padStart(2, '0')}`;
    dailySnapshots[dateKey] = {
      date: dateKey,
      baselineTdee: 2500,
      tdee: 2500,
      intake: 2000,
    };
  }
  return dailySnapshots;
};

test('smart-mode data status flags stale weigh-ins via weight-data-stale with age metadata', () => {
  const status = getAdaptiveThermogenesisSmartModeDataStatus({
    dateKey: '2026-03-28',
    dailySnapshots: buildFullSmartWindow(),
    // Enough entries inside the window, but the newest is 8 days old.
    weightEntries: [
      { date: '2026-03-01', weight: 80 },
      { date: '2026-03-08', weight: 79.8 },
      { date: '2026-03-15', weight: 79.5 },
      { date: '2026-03-20', weight: 79.2 },
    ],
  });

  assert.equal(status.isSufficient, false);
  assert.equal(status.reason, 'weight-data-stale');
  assert.equal(status.latestWeightEntryAgeDays, 8);
  assert.equal(status.stalenessMaxAgeDays, SMART_WEIGHT_STALENESS_MAX_AGE_DAYS);
});

test('smart-mode data status stays sufficient when the newest weigh-in is within the staleness window', () => {
  const status = getAdaptiveThermogenesisSmartModeDataStatus({
    dateKey: '2026-03-28',
    dailySnapshots: buildFullSmartWindow(),
    weightEntries: [
      { date: '2026-03-08', weight: 80 },
      { date: '2026-03-15', weight: 79.8 },
      { date: '2026-03-22', weight: 79.5 },
      { date: '2026-03-27', weight: 79.2 },
    ],
  });

  assert.equal(status.isSufficient, true);
  assert.equal(status.reason, null);
  assert.equal(status.latestWeightEntryAgeDays, 1);
});

test('computeAdaptiveThermogenesis surfaces weight-data-stale through smart-mode details', () => {
  const result = computeAdaptiveThermogenesis({
    mode: 'smart',
    selectedGoal: 'cutting',
    dateKey: '2026-03-28',
    dailySnapshots: buildFullSmartWindow(),
    weightEntries: [
      { date: '2026-03-01', weight: 80 },
      { date: '2026-03-10', weight: 79.8 },
      { date: '2026-03-18', weight: 79.5 },
      { date: '2026-03-24', weight: 79.2 },
    ],
  });

  assert.equal(result.mode, 'smart');
  assert.equal(result.insufficientData, true);
  assert.equal(result.correction, 0);
  assert.equal(result.details.reason, 'weight-data-stale');
  assert.equal(result.details.latestWeightEntryAgeDays, 4);
});

test('smart mode excludes intake <= 0 snapshots from the 28-day regression window', () => {
  const dailySnapshots: StoredSnapshots = {};
  for (let day = 1; day <= 13; day += 1) {
    const dateKey = `2026-03-${String(day).padStart(2, '0')}`;
    dailySnapshots[dateKey] = {
      date: dateKey,
      baselineTdee: 2500,
      tdee: 2500,
      intake: 2000,
    };
  }
  for (let day = 14; day <= 18; day += 1) {
    const dateKey = `2026-03-${String(day).padStart(2, '0')}`;
    dailySnapshots[dateKey] = {
      date: dateKey,
      baselineTdee: 2800,
      tdee: 2800,
      intake: 0,
    };
  }

  const result = computeAdaptiveThermogenesis({
    mode: 'smart',
    selectedGoal: 'cutting',
    dateKey: '2026-03-18',
    dailySnapshots,
    weightEntries: [
      { date: '2026-03-01', weight: 80 },
      { date: '2026-03-07', weight: 79.7 },
      { date: '2026-03-13', weight: 79.4 },
      { date: '2026-03-18', weight: 79.1 },
    ],
  }) as DetailedResult;

  // 13 logged days + 5 unlogged (intake: 0) days must stay insufficient (< 14).
  assert.equal(result.insufficientData, true);
  assert.equal(result.details!.reason, 'insufficient-intake-days');
  assert.equal(result.details!.validDays, 13);
});

const buildSmartWindowRange = ({
  startDay,
  endDay,
  baselineTdee = 2500,
  intake = 2000,
}: {
  startDay: number;
  endDay: number;
  baselineTdee?: number;
  intake?: number;
}): StoredSnapshots => {
  const dailySnapshots: StoredSnapshots = {};
  for (let day = startDay; day <= endDay; day += 1) {
    const dateKey = makeDateKey(day);
    dailySnapshots[dateKey] = {
      date: dateKey,
      baselineTdee,
      tdee: baselineTdee,
      intake,
    };
  }
  return dailySnapshots;
};

const buildLinearWeightEntries = ({
  days,
  startDay,
  startWeightKg,
  slopeKgPerDay,
}: {
  days: number[];
  startDay: number;
  startWeightKg: number;
  slopeKgPerDay: number;
}) =>
  days.map((day) => ({
    date: makeDateKey(day),
    weight: startWeightKg + (day - startDay) * slopeKgPerDay,
  }));

test('smart mode projects mean energy balance across 28 days when only 14 valid days are logged', () => {
  const slopeKgPerDay = -500 / 7700;
  const result = computeAdaptiveThermogenesis({
    mode: 'smart',
    selectedGoal: 'cutting',
    dateKey: '2026-03-28',
    dailySnapshots: buildSmartWindowRange({ startDay: 15, endDay: 28 }),
    weightEntries: buildLinearWeightEntries({
      days: [15, 19, 24, 28],
      startDay: 15,
      startWeightKg: 80,
      slopeKgPerDay,
    }),
  });

  assert.equal(result.mode, 'smart');
  assert.equal(result.insufficientData, false);
  assert.ok(result.signal);
  assert.equal(result.signal.validDays, 14);
  assert.ok(
    Math.abs(result.signal.divergenceKg) < 0.01,
    `expected divergenceKg near 0, got ${result.signal.divergenceKg}`
  );
  assert.equal(result.correction === 0, true);
  assert.equal(result.signal.rawKcalPerDay === 0, true);
  assert.equal(result.signal.appliedKcalPerDay === 0, true);
  assert.equal(result.signal.noiseSuppressed, true);
  assert.equal(result.active, false);

  const details = result.details as {
    cumulativeEnergyBalance: number;
    expectedRateKgPerWeek: number;
    observedRateKgPerWeek: number;
  };
  assert.equal(details.cumulativeEnergyBalance, -7000);
  assert.equal(details.expectedRateKgPerWeek, -0.45);
  assert.equal(details.observedRateKgPerWeek, -0.45);
});

test('smart mode matches expected and observed deltas across a full 28-day window', () => {
  const slopeKgPerDay = -500 / 7700;
  const result = computeAdaptiveThermogenesis({
    mode: 'smart',
    selectedGoal: 'cutting',
    dateKey: '2026-03-28',
    dailySnapshots: buildFullSmartWindow(),
    weightEntries: buildLinearWeightEntries({
      days: [1, 10, 19, 28],
      startDay: 1,
      startWeightKg: 80,
      slopeKgPerDay,
    }),
  });

  assert.equal(result.mode, 'smart');
  assert.equal(result.insufficientData, false);
  assert.ok(result.signal);
  assert.equal(result.signal.validDays, 28);
  assert.equal(result.signal.expectedWeightDeltaKg, -1.82);
  assert.equal(result.signal.observedWeightDeltaKg, -1.82);
  assert.ok(Math.abs(result.signal.divergenceKg) < 0.01);
  assert.equal(result.correction === 0, true);
  assert.equal(result.signal.rawKcalPerDay === 0, true);
  assert.equal(result.active, false);

  const details = result.details as {
    cumulativeEnergyBalance: number;
    expectedRateKgPerWeek: number;
    observedRateKgPerWeek: number;
  };
  assert.equal(details.cumulativeEnergyBalance, -14000);
  assert.equal(details.expectedRateKgPerWeek, -0.45);
  assert.equal(details.observedRateKgPerWeek, -0.45);
});
