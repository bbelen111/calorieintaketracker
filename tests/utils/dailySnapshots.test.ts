import assert from 'node:assert/strict';
import test from 'node:test';

import {
  areDailySnapshotsEquivalent,
  buildDailySnapshot,
  getPreviousDateKey,
  hasLoggedFood,
  reconcileSnapshotGoalsWithPhases,
  resolveSnapshotBreakdownContexts,
  resolveSnapshotGoalTarget,
} from '../../src/utils/calculations/dailySnapshots.ts';
import { calculateGoalSeededBreakdown } from '../../src/utils/calculations/calculations.ts';
import { getNutritionTotalsForDate } from '../../src/utils/phases/phases.ts';
import { DEFAULT_ACTIVITY_MULTIPLIERS } from '../../src/constants/activity/activityPresets.ts';
import type {
  DailySnapshots,
  DailySnapshot,
} from '../../src/types/snapshots.ts';
import type {
  CalorieTargetSelection,
  UserData,
} from '../../src/types/userData.ts';
import type { Phase } from '../../src/types/phases.ts';
import type { DateKey } from '../../src/types/primitives.ts';

const dateKey = '2026-03-21';

const userData = {
  age: 30,
  weight: 80,
  height: 180,
  gender: 'male',
  bodyFatEntries: [],
  bodyFatTrackingEnabled: false,
  selectedGoal: 'cutting',
  goalChangedAt: 1700000000000,
  smartTefEnabled: true,
  adaptiveThermogenesisEnabled: true,
  adaptiveThermogenesisSmartMode: false,
  activityMultipliers: {
    ...DEFAULT_ACTIVITY_MULTIPLIERS,
  },
  stepEntries: [
    {
      date: dateKey,
      steps: 11234,
      source: 'manual',
    },
  ],
  nutritionData: {
    [dateKey]: {
      breakfast: [
        {
          id: 'food-1',
          calories: 500,
          protein: 40,
          carbs: 50,
          fats: 18,
        },
      ],
      dinner: [
        {
          id: 'food-2',
          calories: 700,
          protein: 55,
          carbs: 75,
          fats: 20,
        },
      ],
    },
  },
  trainingSessions: [
    {
      id: 'tr-1',
      date: dateKey,
      type: 'trainingtype_1',
      activeDurationSeconds: 4500,
      effortType: 'intensity',
      intensity: 'moderate',
    },
  ],
  cardioSessions: [
    {
      id: 'ca-1',
      date: dateKey,
      type: 'treadmill_walk',
      activeDurationSeconds: 2100,
      effortType: 'intensity',
      intensity: 'moderate',
      stepOverlapEnabled: true,
    },
  ],
} as unknown as Partial<UserData>;

const trainingTypes = {
  trainingtype_1: {
    label: 'Bodybuilding',
    caloriesPerHour: 220,
  },
};

const cardioTypes = {
  treadmill_walk: {
    label: 'Treadmill Walk',
    met: {
      light: 3.5,
      moderate: 4,
      vigorous: 4.5,
    },
    ambulatory: true,
    cadence: 118,
  },
};

test('buildDailySnapshot produces a complete date-scoped snapshot', () => {
  const snapshot = buildDailySnapshot({
    dateKey,
    userData,
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
  });

  assert.equal(snapshot!.date, dateKey);
  assert.equal(snapshot!.goalAtSnapshot, 'cutting');
  assert.equal(snapshot!.intake, 1200);
  assert.equal(snapshot!.stepCount, 11234);
  assert.equal(snapshot!.isTrainingDay, true);
  assert.ok(Number.isFinite(snapshot!.tdee));
  assert.ok(Number.isFinite(snapshot!.deficit));
  assert.ok(Number.isFinite(snapshot!.bmr));
  assert.ok(Number.isFinite(snapshot!.stepCalories));
  assert.ok(Number.isFinite(snapshot!.trainingBurn));
  assert.ok(Number.isFinite(snapshot!.cardioBurn));
  assert.ok(Number.isFinite(snapshot!.tef));
  assert.ok(Number.isFinite(snapshot!.baselineTdee));
  assert.ok(Number.isFinite(snapshot!.adaptiveThermogenesisCorrection));
  assert.equal(snapshot!.adaptiveThermogenesisMode, 'crude');
});

test('areDailySnapshotsEquivalent ignores createdAt/updatedAt metadata', () => {
  const base = {
    date: dateKey,
    tdee: 3000,
    intake: 2200,
    deficit: 800,
    stepCount: 10000,
    isTrainingDay: true,
    bmr: 1700,
    stepCalories: 250,
    trainingBurn: 400,
    cardioBurn: 200,
    tef: 150,
    tefMode: 'dynamic',
    createdAt: 1,
    updatedAt: 2,
  };

  const updatedMeta = {
    ...base,
    createdAt: 10,
    updatedAt: 20,
  };

  assert.equal(areDailySnapshotsEquivalent(base, updatedMeta), true);
  assert.equal(
    areDailySnapshotsEquivalent(base, { ...updatedMeta, deficit: 700 }),
    false
  );
});

test('getPreviousDateKey returns previous UTC day for valid date keys', () => {
  assert.equal(getPreviousDateKey('2026-03-01'), '2026-02-28');
  assert.equal(getPreviousDateKey('invalid-date'), null);
});

test('buildDailySnapshot applies carryover calories allocated from prior-day timestamped sessions', () => {
  const sessionStart = new Date('2026-03-21T23:30:00').getTime();
  const withCarryover = {
    ...userData,
    epocEnabled: true,
    epocCarryoverHours: 12,
    cardioSessions: [
      {
        id: 'carryover-cardio',
        date: '2026-03-21',
        type: 'treadmill_walk',
        startTime: '23:30',
        startedAt: sessionStart,
        endedAt: sessionStart + 30 * 60 * 1000,
        activeDurationSeconds: 1800,
        effortType: 'intensity',
        intensity: 'moderate',
        stepOverlapEnabled: true,
      },
    ],
    trainingSessions: [],
    stepEntries: [
      {
        date: '2026-03-22',
        steps: 5000,
        source: 'manual',
      },
    ],
    nutritionData: {
      '2026-03-22': {},
    },
  } as unknown as Partial<UserData>;

  const snapshot = buildDailySnapshot({
    dateKey: '2026-03-22',
    userData: withCarryover,
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
  });

  assert.ok(snapshot!.epocCarryInCalories > 0);
  assert.ok(snapshot!.epoc > 0);
  assert.equal(snapshot!.epoc, snapshot!.epocCardio + snapshot!.epocTraining);
});

test('snapshot persists micro totals and partial coverage', () => {
  const snapshotUser = {
    ...userData,
    nutritionData: {
      [dateKey]: {
        breakfast: [
          {
            id: 'm1',
            calories: 200,
            protein: 10,
            carbs: 30,
            fats: 5,
            fiber: 3,
            sodium: 200,
            saturatedFats: 1,
            sugars: 6,
          },
          {
            id: 'm2',
            calories: 100,
            protein: 5,
            carbs: 15,
            fats: 2,
          },
        ],
        lunch: [],
        dinner: [],
      },
    },
  };

  const snapshot = buildDailySnapshot({
    dateKey,
    userData: snapshotUser,
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
  });

  assert.equal(snapshot!.micros.sodium, 200);
  assert.equal(snapshot!.micros.fiber, 3);
  assert.equal(snapshot!.micros.saturatedFats, 1);
  assert.equal(snapshot!.micros.sugars, 6);
  // Second entry has no micros -> the day sum is partial.
  assert.equal(snapshot!.microsCoverage.sodium, true);
  assert.equal(snapshot!.microsCoverage.fiber, true);
});

test('snapshot micros are null when no micro data is logged that day', () => {
  const plainUser = {
    ...userData,
    nutritionData: {
      [dateKey]: {
        breakfast: [
          { id: 'p1', calories: 300, protein: 20, carbs: 40, fats: 8 },
        ],
        lunch: [],
        dinner: [],
      },
    },
  };

  const snapshot = buildDailySnapshot({
    dateKey,
    userData: plainUser,
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
  });

  assert.equal(snapshot!.micros.fiber, null);
  assert.equal(snapshot!.micros.sodium, null);
  assert.equal(snapshot!.microsCoverage.fiber, false);
});

test('buildDailySnapshot records the user TEF display mode', () => {
  // smartTefEnabled + default target flag -> target (the non-logger case).
  const targetSnapshot = buildDailySnapshot({
    dateKey,
    userData,
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
  });
  assert.equal(targetSnapshot!.tefMode, 'target');
  assert.ok(targetSnapshot!.tef > 0);

  const dynamicSnapshot = buildDailySnapshot({
    dateKey,
    userData: {
      ...userData,
      smartTefQuickEstimatesTargetMode: false,
    },
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
  });
  assert.equal(dynamicSnapshot!.tefMode, 'dynamic');

  const offSnapshot = buildDailySnapshot({
    dateKey,
    userData: {
      ...userData,
      smartTefEnabled: false,
    },
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
  });
  assert.equal(offSnapshot!.tefMode, 'off');
  assert.equal(offSnapshot!.tef, 0);
});

test('snapshot TDEE matches the ledger recompute for the recorded mode', () => {
  const snapshot = buildDailySnapshot({
    dateKey,
    userData,
    trainingTypes,
    cardioTypes,
    existingSnapshot: null,
    goalKey: 'cutting',
  });

  const { tefContext, adaptiveThermogenesisContext } =
    resolveSnapshotBreakdownContexts(snapshot, {
      nutritionTotals: getNutritionTotalsForDate(
        userData.nutritionData,
        dateKey
      ),
    });

  const recomputed = calculateGoalSeededBreakdown({
    steps: snapshot!.stepCount,
    isTrainingDay: snapshot!.isTrainingDay,
    userData,
    bmr: snapshot!.bmr,
    cardioTypes,
    trainingTypes,
    tefContext,
    adaptiveThermogenesisContext,
    dateKey,
    goalKey: 'cutting',
  });

  assert.equal(recomputed.total, snapshot!.tdee);
  assert.equal(recomputed.tefMode, snapshot!.tefMode);
  assert.equal(Math.round(recomputed.smartTefCalories), snapshot!.tef);
});

test('resolveSnapshotBreakdownContexts rebuilds recorded modes with pinned enabled flags', () => {
  assert.deepEqual(
    resolveSnapshotBreakdownContexts({
      tefMode: 'target',
      adaptiveThermogenesisMode: 'smart',
    }),
    {
      tefContext: { mode: 'target', enabled: true },
      adaptiveThermogenesisContext: { mode: 'smart' },
      customTdeeModifierContext: { enabled: false, percent: 0 },
    }
  );

  assert.deepEqual(
    resolveSnapshotBreakdownContexts(
      { tefMode: 'dynamic', adaptiveThermogenesisMode: 'off' },
      { nutritionTotals: { protein: 1, carbs: 2, fats: 3 } }
    ),
    {
      tefContext: {
        mode: 'dynamic',
        enabled: true,
        totals: { protein: 1, carbs: 2, fats: 3 },
      },
      adaptiveThermogenesisContext: { mode: 'off', enabled: false },
      customTdeeModifierContext: { enabled: false, percent: 0 },
    }
  );

  assert.deepEqual(resolveSnapshotBreakdownContexts({}), {
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'off', enabled: false },
    customTdeeModifierContext: { enabled: false, percent: 0 },
  });
});

const buildFor = (overrides = {}) =>
  buildDailySnapshot({
    dateKey,
    userData,
    trainingTypes: {},
    cardioTypes: {},
    todayKey: dateKey,
    ...overrides,
  });

test("buildDailySnapshot records the day's goal target (positive = deficit)", () => {
  assert.equal(buildFor()!.goalTarget, 300); // userData.selectedGoal = cutting
  assert.equal(buildFor({ goalKey: 'aggressive_bulk' })!.goalTarget, -500);
  assert.equal(buildFor({ goalKey: 'maintenance' })!.goalTarget, 0);
});

test('buildDailySnapshot records an active phase delta instead of the nominal one', () => {
  // Phase deltas are signed calorie deltas (negative = cut), like the store's.
  assert.equal(buildFor({ goalDeltaOverride: -420 })!.goalTarget, 420);
  assert.equal(buildFor({ goalDeltaOverride: 250 })!.goalTarget, -250);
});

test('buildDailySnapshot: a past day keeps its recorded goal and target on rebuild', () => {
  const recorded = buildFor({ goalKey: 'aggressive_cut' });
  assert.equal(recorded!.goalTarget, 500);

  // Later, the user is on a different goal and edits a meal on that old day.
  const rebuilt = buildFor({
    existingSnapshot: { ...recorded, goalAtSnapshot: 'aggressive_cut' },
    goalKey: 'maintenance',
    userData: { ...userData, selectedGoal: 'maintenance' },
    todayKey: '2026-03-25',
  });
  assert.equal(rebuilt!.goalAtSnapshot, 'aggressive_cut');
  assert.equal(rebuilt!.goalTarget, 500);
});

test('buildDailySnapshot: today follows the live goal on rebuild', () => {
  const morning = buildFor({ goalKey: 'cutting' });
  const evening = buildFor({
    existingSnapshot: morning,
    goalKey: 'maintenance',
    userData: { ...userData, selectedGoal: 'maintenance' },
    todayKey: dateKey,
  });
  assert.equal(evening!.goalAtSnapshot, 'maintenance');
  assert.equal(evening!.goalTarget, 0);
});

test('buildDailySnapshot: a legacy past snapshot keeps its goal and leaves the target unknown', () => {
  const legacy = {
    ...buildFor({ goalKey: 'cutting' }),
    goalAtSnapshot: 'bulking',
  };
  delete legacy.goalTarget;

  const rebuilt = buildFor({
    existingSnapshot: legacy,
    goalKey: 'maintenance',
    userData: { ...userData, selectedGoal: 'maintenance' },
    todayKey: '2026-03-25',
  });
  assert.equal(rebuilt!.goalAtSnapshot, 'bulking');
  assert.equal(rebuilt!.goalTarget, null);
  assert.deepEqual(resolveSnapshotGoalTarget(rebuilt), {
    target: -300,
    source: 'nominal',
  });
});

test('resolveSnapshotGoalTarget: recorded wins, nominal is the legacy fallback, else unknown', () => {
  assert.deepEqual(
    resolveSnapshotGoalTarget({ goalTarget: 420.4, goalAtSnapshot: 'cutting' }),
    { target: 420, source: 'recorded' }
  );
  assert.deepEqual(resolveSnapshotGoalTarget({ goalTarget: 0 }), {
    target: 0,
    source: 'recorded',
  });
  assert.deepEqual(
    resolveSnapshotGoalTarget({ goalAtSnapshot: 'maintenance' }),
    { target: 0, source: 'nominal' }
  );
  assert.equal(resolveSnapshotGoalTarget({ goalTarget: null }), null);
  assert.equal(resolveSnapshotGoalTarget({ goalAtSnapshot: 'nonsense' }), null);
  assert.equal(resolveSnapshotGoalTarget(null), null);
});

// A target bulk phase (+692 kcal/day) started while the goal said maintenance.
const bulkPhase = {
  id: 1,
  goalType: 'bulking',
  creationMode: 'target',
  startDate: '2026-11-20',
  endDate: '2027-02-18',
  smartCaloriePlan: { requiredDailyDeltaCalories: 692 },
} as Phase;
const recorded = (
  goalAtSnapshot: string,
  goalTarget: number,
  extra: Record<string, unknown> = {}
) => ({
  goalAtSnapshot,
  goalTarget,
  tdee: 2600,
  intake: 3200,
  deficit: -600,
  ...extra,
});

test('reconcileSnapshotGoalsWithPhases relabels days that recorded the phase delta under the old goal', () => {
  const snapshots = {
    '2026-11-21': recorded('maintenance', -692),
    '2026-11-22': recorded('maintenance', -692, { updatedAt: 5 }),
  };

  const result = reconcileSnapshotGoalsWithPhases(snapshots, [bulkPhase]);

  assert.notEqual(result, snapshots);
  assert.equal(result['2026-11-21' as DateKey].goalAtSnapshot, 'bulking');
  // Only the goal changes: the target and every number stay as recorded.
  assert.deepEqual(result['2026-11-22' as DateKey], {
    ...snapshots['2026-11-22'],
    goalAtSnapshot: 'bulking',
  });
  assert.equal(snapshots['2026-11-21'].goalAtSnapshot, 'maintenance');
});

test('reconcileSnapshotGoalsWithPhases keeps every record it cannot prove wrong', () => {
  const snapshots = {
    // Before the phase's dates.
    '2026-11-19': recorded('maintenance', -692),
    // After the phase ended.
    '2027-02-19': recorded('maintenance', -692),
    // A day under the goal's own nominal target.
    '2026-11-23': recorded('maintenance', 0),
    // Legacy snapshot: no recorded target.
    '2026-11-24': recorded('maintenance', null as unknown as number),
    // Already right.
    '2026-11-25': recorded('bulking', -692),
    // A target nobody planned.
    '2026-11-26': recorded('maintenance', -250),
  };

  assert.equal(
    reconcileSnapshotGoalsWithPhases(snapshots, [bulkPhase]),
    snapshots
  );
});

test('reconcileSnapshotGoalsWithPhases: a nominal target its own goal explains is not proof', () => {
  // A +500 plan classified as `bulking`; a day under Aggressive Bulk (-500) is
  // explained by that goal, so it is left alone.
  const phase = {
    ...bulkPhase,
    smartCaloriePlan: { requiredDailyDeltaCalories: 500 },
  } as Phase;
  const snapshots = { '2026-11-21': recorded('aggressive_bulk', -500) };

  assert.equal(reconcileSnapshotGoalsWithPhases(snapshots, [phase]), snapshots);
});

test('reconcileSnapshotGoalsWithPhases ignores goal-mode, zero-delta and unknown-goal phases', () => {
  const snapshots = { '2026-11-21': recorded('maintenance', -692) };
  const phases = [
    { ...bulkPhase, creationMode: 'goal', smartCaloriePlan: null },
    { ...bulkPhase, smartCaloriePlan: { requiredDailyDeltaCalories: 0 } },
    { ...bulkPhase, goalType: 'bulk' },
  ] as readonly Phase[];

  assert.equal(reconcileSnapshotGoalsWithPhases(snapshots, phases), snapshots);
  assert.equal(reconcileSnapshotGoalsWithPhases(snapshots, []), snapshots);
  assert.equal(
    reconcileSnapshotGoalsWithPhases(null as unknown as DailySnapshots, [
      bulkPhase,
    ]),
    null
  );
});

test('buildDailySnapshot injects Calorie Target steps for today, applies cardio overlap, and freezes past snapshots', () => {
  const today = '2026-12-09';
  const yesterday = '2026-12-08';
  const cardio = {
    treadmill_walk: {
      label: 'Treadmill Walk',
      ambulatory: true,
      cadence: 118,
      met: { light: 2.8, moderate: 3.5, vigorous: 4.5 },
    },
  };
  const baseUser = {
    ...userData,
    stepGoal: 10000,
    stepRanges: ['10k', '12k'],
    calorieTargetSelection: { type: 'step_range', stepRange: '12k' },
    stepEntries: [
      {
        date: yesterday,
        steps: 3000,
        source: 'healthConnect',
      },
    ],
    cardioSessions: [
      {
        id: 'c-1',
        date: today,
        type: 'treadmill_walk',
        activeDurationSeconds: 1800,
        intensity: 'moderate',
        effortType: 'intensity',
        stepOverlapEnabled: true,
      },
    ],
  } as Partial<UserData>;

  // Disconnected today with 0 tracked steps auto-injects 12,000 steps (Est.) and applies cardio overlap.
  const todaySnap = buildDailySnapshot({
    dateKey: today,
    todayKey: today,
    userData: baseUser,
    trainingTypes,
    cardioTypes: cardio,
    existingSnapshot: null,
    healthSyncConnected: false,
  });
  assert.equal(todaySnap!.stepCount, 12000);
  assert.equal(todaySnap!.stepSource, 'calorie_target');
  assert.equal(todaySnap!.stepSourceLabel, '12k steps');

  const expectedBreakdown = calculateGoalSeededBreakdown({
    steps: 12000,
    stepMetrics: null,
    isTrainingDay: false,
    userData: baseUser,
    bmr: todaySnap!.bmr,
    cardioTypes: cardio,
    trainingTypes,
    tefContext: { mode: 'target', enabled: true },
    adaptiveThermogenesisContext: { mode: 'crude' },
    dateKey: today,
    goalKey: baseUser.selectedGoal,
  });
  assert.equal(todaySnap!.tdee, Math.round(expectedBreakdown.total));
  assert.equal(
    todaySnap!.stepCalories,
    Math.round(expectedBreakdown.stepCalories)
  );

  // Connected or unknown (cold boot) today with 0 tracked steps stays tracked (0).
  const coldBootSnap = buildDailySnapshot({
    dateKey: today,
    todayKey: today,
    userData: baseUser,
    trainingTypes,
    cardioTypes: cardio,
    existingSnapshot: null,
    healthSyncConnected: null,
  });
  assert.equal(coldBootSnap!.stepSource, 'tracked');
  assert.equal(coldBootSnap!.stepCount, 0);

  const connectedZeroSnap = buildDailySnapshot({
    dateKey: today,
    todayKey: today,
    userData: baseUser,
    trainingTypes,
    cardioTypes: cardio,
    existingSnapshot: null,
    healthSyncConnected: true,
  });
  assert.equal(connectedZeroSnap!.stepSource, 'tracked');
  assert.equal(connectedZeroSnap!.stepCount, 0);

  // Connected today with tracked steps ignores planned step_range target.
  const connectedTrackedSnap = buildDailySnapshot({
    dateKey: today,
    todayKey: today,
    userData: {
      ...baseUser,
      stepEntries: [
        ...baseUser.stepEntries!,
        {
          date: today as DateKey,
          steps: 2500,
          source: 'healthConnect',
          distanceMeters: 2000,
          flightsClimbed: 25,
        },
      ],
    },
    trainingTypes,
    cardioTypes: cardio,
    existingSnapshot: null,
    healthSyncConnected: true,
  });
  assert.equal(connectedTrackedSnap!.stepSource, 'tracked');
  assert.equal(connectedTrackedSnap!.stepCount, 2500);

  // Un-snapshotted past day stays tracked (3,000), not injected.
  const missedPastSnap = buildDailySnapshot({
    dateKey: yesterday,
    todayKey: today,
    userData: baseUser,
    trainingTypes,
    cardioTypes: cardio,
    existingSnapshot: null,
    healthSyncConnected: false,
  });
  assert.equal(missedPastSnap!.stepSource, 'tracked');
  assert.equal(missedPastSnap!.stepSourceLabel, null);
  assert.equal(missedPastSnap!.stepCount, 3000);

  // Midnight rebuild of an existing injected past snapshot freezes its recorded steps & label.
  const frozenPast = {
    ...todaySnap,
    date: yesterday,
    stepCount: 10000,
    stepSource: 'calorie_target',
    stepSourceLabel: '10k steps',
  } as Partial<DailySnapshot>;
  const rebuiltPast = buildDailySnapshot({
    dateKey: yesterday,
    todayKey: today,
    userData: {
      ...baseUser,
      calorieTargetSelection: {
        type: 'step_range',
        stepRange: '12k',
      } as CalorieTargetSelection,
    },
    trainingTypes,
    cardioTypes: cardio,
    existingSnapshot: frozenPast,
    healthSyncConnected: true,
  });
  assert.equal(rebuiltPast!.stepCount, 10000);
  assert.equal(rebuiltPast!.stepSource, 'calorie_target');
  assert.equal(rebuiltPast!.stepSourceLabel, '10k steps');
});

test('hasLoggedFood returns true only for snapshot objects with positive finite intake', () => {
  assert.equal(hasLoggedFood({ intake: 1 }), true);
  assert.equal(hasLoggedFood({ intake: '1850' }), true);

  assert.equal(hasLoggedFood({ intake: 0 }), false);
  assert.equal(hasLoggedFood({ intake: -50 }), false);
  assert.equal(hasLoggedFood({ intake: null }), false);
  assert.equal(hasLoggedFood({ intake: undefined }), false);
  assert.equal(hasLoggedFood({ intake: '' }), false);
  assert.equal(hasLoggedFood({ intake: Number.NaN }), false);
  assert.equal(hasLoggedFood(null), false);
  assert.equal(hasLoggedFood(undefined), false);
  assert.equal(
    hasLoggedFood('str' as Parameters<typeof hasLoggedFood>[0]),
    false
  );
  assert.equal(hasLoggedFood([] as Parameters<typeof hasLoggedFood>[0]), false);
});

test('buildDailySnapshot records custom TDEE modifier for today and freezes past snapshots on rebuild', () => {
  const today = '2026-12-09';
  const yesterday = '2026-12-08';

  const todaySnap = buildDailySnapshot({
    dateKey: today,
    todayKey: today,
    userData: {
      ...userData,
      customTdeeModifierEnabled: true,
      customTdeeModifierPercent: 10,
    },
    trainingTypes,
    cardioTypes: {},
    existingSnapshot: null,
  });

  assert.equal(todaySnap!.customTdeeModifierPercent, 10);
  assert.ok(todaySnap!.customTdeeModifierCalories > 0);
  assert.equal(
    todaySnap!.tdee,
    todaySnap!.baselineTdee + todaySnap!.adaptiveThermogenesisCorrection
  );

  // Rebuilding an existing past snapshot freezes its recorded modifier (-3%),
  // ignoring today's +10% setting.
  const pastWithMinusThree = buildDailySnapshot({
    dateKey: yesterday,
    todayKey: today,
    userData: {
      ...userData,
      customTdeeModifierEnabled: true,
      customTdeeModifierPercent: -3,
    },
    trainingTypes,
    cardioTypes: {},
    existingSnapshot: null,
  });

  const rebuiltPast = buildDailySnapshot({
    dateKey: yesterday,
    todayKey: today,
    userData: {
      ...userData,
      customTdeeModifierEnabled: true,
      customTdeeModifierPercent: 10,
    },
    trainingTypes,
    cardioTypes: {},
    existingSnapshot: pastWithMinusThree,
  });

  assert.equal(rebuiltPast!.customTdeeModifierPercent, -3);
  assert.equal(
    rebuiltPast!.customTdeeModifierCalories,
    pastWithMinusThree!.customTdeeModifierCalories
  );
  assert.equal(rebuiltPast!.tdee, pastWithMinusThree!.tdee);

  // Legacy past snapshot without modifier fields stays at 0%.
  const legacyPast = {
    date: yesterday,
    goalAtSnapshot: 'cutting',
    tdee: 2400,
    baselineTdee: 2400,
    intake: 2000,
    tefMode: 'off',
    adaptiveThermogenesisMode: 'off',
  } as Partial<DailySnapshot>;
  const rebuiltLegacy = buildDailySnapshot({
    dateKey: yesterday,
    todayKey: today,
    userData: {
      ...userData,
      customTdeeModifierEnabled: true,
      customTdeeModifierPercent: 10,
    },
    trainingTypes,
    cardioTypes: {},
    existingSnapshot: legacyPast,
  });
  assert.equal(rebuiltLegacy!.customTdeeModifierPercent, 0);
  assert.equal(rebuiltLegacy!.customTdeeModifierCalories, 0);

  // resolveSnapshotBreakdownContexts reconstructs recorded modifier state.
  assert.deepEqual(
    resolveSnapshotBreakdownContexts(todaySnap).customTdeeModifierContext,
    { enabled: true, percent: 10 }
  );
  assert.deepEqual(
    resolveSnapshotBreakdownContexts(pastWithMinusThree)
      .customTdeeModifierContext,
    { enabled: true, percent: -3 }
  );
  assert.deepEqual(
    resolveSnapshotBreakdownContexts(legacyPast).customTdeeModifierContext,
    { enabled: false, percent: 0 }
  );
});

test('buildDailySnapshot saves the macro targets the day was eaten under', () => {
  const macroData = {
    ...userData,
    macroRecommendationSplit: { protein: 0.3, carbs: 0.4, fats: 0.3 },
    macroLocks: { protein: null, carbs: null, fats: null },
  };
  const live = buildDailySnapshot({
    dateKey,
    todayKey: dateKey,
    userData: macroData,
    trainingTypes,
    cardioTypes,
  })!;
  const targetCalories = live.tdee - live.goalTarget!;
  const { protein, carbs, fats } = live.macroTargets!;
  assert.deepEqual(live.macroSplit, macroData.macroRecommendationSplit);
  assert.ok(Math.abs(protein * 4 + carbs * 4 + fats * 9 - targetCalories) < 2);

  // The next day the split changes, and a late step sync moves the TDEE.
  const nextDay = '2026-03-22';
  const changed = {
    ...macroData,
    macroRecommendationSplit: { protein: 0.4, carbs: 0.2, fats: 0.4 },
    macroLocks: { protein: 200, carbs: null, fats: null },
    stepEntries: [
      { date: dateKey as DateKey, steps: 18000, source: 'manual' as const },
    ],
  };
  const rebuilt = buildDailySnapshot({
    dateKey,
    todayKey: nextDay,
    userData: changed,
    trainingTypes,
    cardioTypes,
    existingSnapshot: live,
  })!;
  assert.deepEqual(rebuilt.macroSplit, live.macroSplit);
  assert.deepEqual(rebuilt.macroLocks, live.macroLocks);
  assert.ok(rebuilt.tdee > live.tdee);
  const grams = rebuilt.macroTargets!;
  assert.ok(
    Math.abs(
      grams.protein * 4 +
        grams.carbs * 4 +
        grams.fats * 9 -
        (rebuilt.tdee - rebuilt.goalTarget!)
    ) < 2
  );

  // Rebuilding with nothing new stays a no-op, so the store does not write.
  const again = buildDailySnapshot({
    dateKey,
    todayKey: nextDay,
    userData: changed,
    trainingTypes,
    cardioTypes,
    existingSnapshot: rebuilt,
  });
  assert.equal(areDailySnapshotsEquivalent(rebuilt, again), true);
});

test('buildDailySnapshot leaves macro targets unknown on a day saved without them', () => {
  const { macroSplit, macroLocks, macroTargets, ...legacy } =
    buildDailySnapshot({
      dateKey,
      todayKey: dateKey,
      userData,
      trainingTypes,
      cardioTypes,
    })!;
  assert.ok(macroSplit && macroLocks && macroTargets);

  const rebuilt = buildDailySnapshot({
    dateKey,
    todayKey: '2026-03-22',
    userData,
    trainingTypes,
    cardioTypes,
    existingSnapshot: legacy,
  })!;
  assert.equal(rebuilt.macroSplit, null);
  assert.equal(rebuilt.macroLocks, null);
  assert.equal(rebuilt.macroTargets, null);
});
