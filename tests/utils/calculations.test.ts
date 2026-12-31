import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildDisplayTefContext,
  buildTefContextForMode,
  calculateBMR,
  calculateCalorieBreakdown,
  calculateCardioCalories,
  calculateGoalCalories,
  calculateGoalSeededBreakdown,
  calculateTrainingSessionCalories,
  getTotalTrainingBurnForDate,
  resolveGoalCalorieDelta,
  resolveUserTefDisplayMode,
} from '../../src/utils/calculations/calculations.ts';
import { DEFAULT_ACTIVITY_MULTIPLIERS } from '../../src/constants/activity/activityPresets.ts';
import type { TefContext } from '../../src/utils/calculations/calculations.ts';
import type { DailySnapshots } from '../../src/types/snapshots.ts';
import type { UserData } from '../../src/types/userData.ts';
import type { Loose } from '../../src/tests/types.ts';
import type {
  DateKey,
  Gender,
  SurplusKcal,
} from '../../src/types/primitives.ts';
import type { AdaptiveThermogenesisContext } from '../../src/utils/calculations/adaptiveThermogenesis.ts';

const getTodayDateKey = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const todayDateKey = getTodayDateKey();

const baseUserData = {
  age: 30,
  weight: 80,
  height: 180,
  gender: 'male',
  bodyFatEntries: [],
  bodyFatTrackingEnabled: false,
  selectedTrainingType: 'trainingtype_1',
  trainingType: {
    trainingtype_1: {
      label: 'Bodybuilding',
      caloriesPerHour: 220,
    },
  },
  trainingDuration: 1.5,
  trainingEffortType: 'intensity',
  trainingIntensity: 'moderate',
  trainingHeartRate: '',
  activityMultipliers: {
    ...DEFAULT_ACTIVITY_MULTIPLIERS,
  },
  cardioSessions: [],
  trainingSessions: [],
  smartTefEnabled: true,
  selectedGoal: 'cutting',
  goalChangedAt: Date.now() - 90 * 86_400_000,
  adaptiveThermogenesisEnabled: true,
  adaptiveThermogenesisSmartMode: false,
} as Partial<UserData>;

const buildCrudeCutSnapshots = (endDateKey: string) => {
  const snapshots: Loose<DailySnapshots> = {};
  const endDate = new Date(`${endDateKey}T00:00:00Z`);
  if (Number.isNaN(endDate.getTime())) {
    return snapshots;
  }

  for (let offset = 27; offset >= 0; offset -= 1) {
    const day = new Date(endDate);
    day.setUTCDate(day.getUTCDate() - offset);
    const year = day.getUTCFullYear();
    const month = String(day.getUTCMonth() + 1).padStart(2, '0');
    const dayNumber = String(day.getUTCDate()).padStart(2, '0');
    const dateKey = `${year}-${month}-${dayNumber}`;
    snapshots[dateKey] = {
      date: dateKey,
      goalAtSnapshot: 'cutting',
      baselineTdee: 2500,
      tdee: 2500,
      intake: 2000,
    };
  }

  return snapshots;
};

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

test('calculateBMR uses normalized details and remains stable for invalid inputs', () => {
  const bmr = calculateBMR({
    age: undefined,
    weight: null as unknown as number,
    height: 'not-a-number' as unknown as number,
    gender: 'unknown' as Gender,
    bodyFatEntries: [],
    bodyFatTrackingEnabled: false,
  });

  assert.equal(bmr, 1663);
});

test('heart-rate calorie calculations reject out-of-range bpm values', () => {
  const outOfRangeCardioCalories = calculateCardioCalories(
    {
      effortType: 'heartRate',
      averageHeartRate: 300,
      activeDurationSeconds: 1800,
      type: 'run',
    },
    baseUserData,
    {}
  );

  const validCardioCalories = calculateCardioCalories(
    {
      effortType: 'heartRate',
      averageHeartRate: 150,
      activeDurationSeconds: 1800,
      type: 'run',
    },
    baseUserData,
    {}
  );

  assert.equal(outOfRangeCardioCalories, 0);
  assert.ok(validCardioCalories > 0);
});

test('training heart-rate effort also enforces bpm sanity bounds', () => {
  const caloriesAt = (averageHeartRate: number) =>
    calculateTrainingSessionCalories(
      {
        type: 'trainingtype_1',
        activeDurationSeconds: 5400,
        effortType: 'heartRate',
        averageHeartRate,
      },
      baseUserData,
      trainingTypes
    );

  assert.equal(caloriesAt(250), 0);
  assert.ok(caloriesAt(160) > 0);
});

test('target smart TEF uses seeded refinement when target calories are not provided', () => {
  const bmr = calculateBMR(baseUserData);
  const breakdown = calculateCalorieBreakdown({
    steps: '10k',
    isTrainingDay: true,
    userData: baseUserData,
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: {
      mode: 'target',
      enabled: true,
    },
  });

  assert.equal(breakdown.tefMode, 'target');
  assert.equal(
    breakdown.smartTefDetails?.targetCaloriesSource,
    'subtotal-seeded'
  );
  assert.equal(breakdown.smartTefDetails?.refinementPasses, 2);
  assert.ok(breakdown.smartTefCalories > 0);
});

test('target smart TEF honors explicit target calories without refinement passes', () => {
  const bmr = calculateBMR(baseUserData);
  const breakdown = calculateCalorieBreakdown({
    steps: '10k',
    isTrainingDay: true,
    userData: baseUserData,
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: {
      mode: 'target',
      enabled: true,
      targetCalories: 3000,
    },
  });

  assert.equal(breakdown.tefMode, 'target');
  assert.equal(breakdown.smartTefDetails?.targetCaloriesSource, 'context');
  assert.equal(breakdown.smartTefDetails?.refinementPasses, 0);
  assert.equal(breakdown.smartTefDetails?.targetCalories, 3000);
});

test('target smart TEF uses bounded macro anchors in target details', () => {
  const bmr = calculateBMR({
    ...baseUserData,
    weight: 80,
    macroRecommendationSplit: {
      protein: 0.1,
      carbs: 0.8,
      fats: 0.1,
    },
  } as Parameters<typeof calculateBMR>[0]);
  const breakdown = calculateCalorieBreakdown({
    steps: 0,
    isTrainingDay: false,
    userData: {
      ...baseUserData,
      weight: 80,
      macroRecommendationSplit: {
        protein: 0.1,
        carbs: 0.8,
        fats: 0.1,
      },
    },
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: {
      mode: 'target',
      enabled: true,
      targetCalories: 900,
    },
  });

  assert.equal(breakdown.tefMode, 'target');
  assert.ok(breakdown.smartTefDetails?.proteinGrams! >= 128);
  assert.ok(breakdown.smartTefDetails?.fatsGrams! >= 48);
  assert.ok(breakdown.smartTefDetails?.carbsGrams! < 50);
  assert.ok(breakdown.smartTefDetails?.bounds);
  assert.ok(
    Array.isArray(breakdown.smartTefDetails?.warnings) &&
      breakdown.smartTefDetails.warnings.includes('carb_soft_floor_relaxed')
  );
});

test('step overlap deduction lowers step calories while preserving cardio burn', () => {
  const userWithCardio = {
    ...baseUserData,
    cardioSessions: [
      {
        id: 1,
        date: todayDateKey,
        type: 'treadmill_walk',
        activeDurationSeconds: 1800,
        intensity: 'moderate',
        effortType: 'intensity',
        stepOverlapEnabled: true,
      },
    ],
  } as Partial<UserData>;
  const bmr = calculateBMR(userWithCardio);

  const overlapOn = calculateCalorieBreakdown({
    steps: '10k',
    isTrainingDay: false,
    userData: userWithCardio,
    bmr,
    cardioTypes,
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
  });

  const overlapOff = calculateCalorieBreakdown({
    steps: '10k',
    isTrainingDay: false,
    userData: {
      ...userWithCardio,
      cardioSessions: [
        {
          ...userWithCardio.cardioSessions![0],
          stepOverlapEnabled: false,
        },
      ],
    },
    bmr,
    cardioTypes,
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
  });

  assert.equal(overlapOn.cardioBurn, overlapOff.cardioBurn);
  assert.ok(overlapOn.deductedSteps > 0);
  assert.ok(overlapOn.stepCalories < overlapOff.stepCalories);
  assert.ok(
    overlapOn.remainingEstimatedSteps < overlapOn.originalEstimatedSteps
  );
});

test('training session calories are day-scoped and summed by date', () => {
  const dateA = todayDateKey;
  const dateB = '2099-01-01';
  const userWithTrainingSessions = {
    ...baseUserData,
    trainingSessions: [
      {
        id: 1,
        date: dateA,
        type: 'trainingtype_1',
        activeDurationSeconds: 3600,
        effortType: 'intensity',
        intensity: 'moderate',
      },
      {
        id: 2,
        date: dateA,
        type: 'trainingtype_1',
        activeDurationSeconds: 1800,
        effortType: 'intensity',
        intensity: 'vigorous',
      },
      {
        id: 3,
        date: dateB,
        type: 'trainingtype_1',
        activeDurationSeconds: 7200,
        effortType: 'intensity',
        intensity: 'moderate',
      },
    ],
  } as Partial<UserData>;

  const singleSessionCalories = calculateTrainingSessionCalories(
    userWithTrainingSessions.trainingSessions![0],
    userWithTrainingSessions,
    trainingTypes
  );
  assert.ok(singleSessionCalories > 0);

  const totalForDateA = getTotalTrainingBurnForDate(
    userWithTrainingSessions,
    trainingTypes,
    dateA
  );
  const totalForDateB = getTotalTrainingBurnForDate(
    userWithTrainingSessions,
    trainingTypes,
    dateB
  );

  assert.ok(totalForDateA > 0);
  assert.ok(totalForDateB > 0);
  assert.ok(totalForDateA !== totalForDateB);
});

test('epoc allocation includes carry-in from prior-day sessions', () => {
  const sessionStart = new Date('2026-03-21T23:30:00').getTime();
  const userWithEpocSession = {
    ...baseUserData,
    epocEnabled: true,
    epocCarryoverHours: 12,
    cardioSessions: [
      {
        id: 'epoc-carryover-cardio',
        date: '2026-03-21',
        type: 'treadmill_walk',
        activeDurationSeconds: 1800,
        effortType: 'intensity',
        intensity: 'vigorous',
        startedAt: sessionStart,
        endedAt: sessionStart + 30 * 60 * 1000,
      },
    ],
  } as Partial<UserData>;

  const bmr = calculateBMR(userWithEpocSession);
  const breakdown = calculateCalorieBreakdown({
    steps: 0,
    isTrainingDay: false,
    userData: userWithEpocSession,
    bmr,
    cardioTypes,
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    dateKey: '2026-03-22',
  });

  assert.ok(breakdown.epocCalories > 0);
  assert.ok(breakdown.epocCarryInCalories > 0);
  assert.equal(breakdown.epocFromTodaySessions, 0);
  assert.equal(breakdown.cardioBurn, 0);
});

test('epoc can be disabled in settings', () => {
  const sessionStart = new Date('2026-03-21T23:30:00').getTime();
  const userWithEpocDisabled = {
    ...baseUserData,
    epocEnabled: false,
    cardioSessions: [
      {
        id: 'epoc-disabled-cardio',
        date: '2026-03-21',
        type: 'treadmill_walk',
        activeDurationSeconds: 1800,
        effortType: 'intensity',
        intensity: 'vigorous',
        startedAt: sessionStart,
        endedAt: sessionStart + 30 * 60 * 1000,
      },
    ],
  } as Partial<UserData>;

  const bmr = calculateBMR(userWithEpocDisabled);
  const breakdown = calculateCalorieBreakdown({
    steps: 0,
    isTrainingDay: false,
    userData: userWithEpocDisabled,
    bmr,
    cardioTypes,
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    dateKey: '2026-03-22',
  });

  assert.equal(breakdown.epocCalories, 0);
  assert.equal(breakdown.epocCarryInCalories, 0);
  assert.equal(breakdown.epocFromTodaySessions, 0);
});

test('adaptive thermogenesis crude mode adjusts final tdee while preserving baseline total', () => {
  const bmr = calculateBMR(baseUserData);
  const breakdown = calculateCalorieBreakdown({
    steps: '10k',
    isTrainingDay: false,
    userData: {
      ...baseUserData,
      dailySnapshots: buildCrudeCutSnapshots(todayDateKey) as DailySnapshots,
    },
    bmr,
    cardioTypes,
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'crude' },
    dateKey: todayDateKey,
  });

  assert.equal(breakdown.adaptiveThermogenesisMode, 'crude');
  assert.equal(breakdown.adaptiveThermogenesisCorrection, -250);
  assert.equal(
    breakdown.total,
    breakdown.baselineTotal + breakdown.adaptiveThermogenesisCorrection
  );
});

test('adaptive thermogenesis smart mode returns correction from snapshot + weight divergence', () => {
  const dailySnapshots: Loose<DailySnapshots> = {};
  for (let day = 1; day <= 28; day += 1) {
    const dateKey = `2026-03-${String(day).padStart(2, '0')}`;
    dailySnapshots[dateKey] = {
      date: dateKey,
      baselineTdee: 2500,
      tdee: 2500,
      intake: 2000,
    };
  }

  const userData = {
    ...baseUserData,
    goalChangedAt: Date.now() - 40 * 86_400_000,
    adaptiveThermogenesisSmartMode: true,
    dailySnapshots,
    weightEntries: [
      { date: '2026-03-01', weight: 80.0 },
      { date: '2026-03-10', weight: 79.8 },
      { date: '2026-03-18', weight: 79.5 },
      { date: '2026-03-28', weight: 79.0 },
    ],
  } as Partial<UserData>;

  const bmr = calculateBMR(userData);
  const breakdown = calculateCalorieBreakdown({
    steps: '10k',
    isTrainingDay: false,
    userData,
    bmr,
    cardioTypes,
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'smart' },
    dateKey: '2026-03-28',
  });

  assert.equal(breakdown.adaptiveThermogenesisMode, 'smart');
  assert.ok(Number.isFinite(breakdown.adaptiveThermogenesisCorrection));
  assert.ok(breakdown.adaptiveThermogenesisCorrection < 0);
});

test('goal calorie mapping remains stable with no override', () => {
  assert.equal(resolveGoalCalorieDelta('aggressive_bulk'), 500);
  assert.equal(resolveGoalCalorieDelta('bulking'), 300);
  assert.equal(resolveGoalCalorieDelta('maintenance'), 0);
  assert.equal(resolveGoalCalorieDelta('cutting'), -300);
  assert.equal(resolveGoalCalorieDelta('aggressive_cut'), -500);
});

test('calculateGoalCalories supports explicit delta override', () => {
  const tdee = 2500;
  assert.equal(
    calculateGoalCalories(tdee, 'maintenance', -420 as SurplusKcal),
    2080
  );
  assert.equal(
    calculateGoalCalories(tdee, 'bulking', 275 as SurplusKcal),
    2775
  );
  assert.equal(calculateGoalCalories(tdee, 'cutting'), 2200);
});

const buildNeatBreakdown = (
  userData: Loose<UserData> & { isTrainingDayOverride?: boolean },
  dateKey: string
) => {
  const bmr = calculateBMR({
    ...baseUserData,
    ...userData,
  } as Parameters<typeof calculateBMR>[0]);
  return calculateCalorieBreakdown({
    steps: 0,
    isTrainingDay: userData.isTrainingDayOverride ?? false,
    userData: {
      ...baseUserData,
      ...userData,
    } as Partial<UserData>,
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'off' },
    dateKey,
  });
};

test('daily NEAT override replaces the training/rest multiplier for the matching date', () => {
  const breakdown = buildNeatBreakdown(
    {
      dailyNeatOverrides: {
        [todayDateKey]: {
          multiplier: 0.5,
          presetKey: 'active',
          label: 'High Activity',
        },
      },
    },
    todayDateKey
  );

  assert.equal(breakdown.rawActivityMultiplier, 0.5);
  assert.equal(breakdown.dailyNeatOverrideApplied, true);
  assert.equal(breakdown.dailyNeatOverridePresetKey, 'active');
  assert.equal(breakdown.dailyNeatOverrideLabel, 'High Activity');
  assert.equal(breakdown.baseActivity, Math.round(breakdown.bmr * 0.5));
});

test('daily NEAT override only applies to the requested dateKey', () => {
  const breakdown = buildNeatBreakdown(
    {
      dailyNeatOverrides: {
        [todayDateKey]: {
          multiplier: 0.5,
        },
      },
    },
    '2026-01-01'
  );

  assert.equal(breakdown.dailyNeatOverrideApplied, false);
  assert.equal(breakdown.rawActivityMultiplier, 0.22);
});

test('daily NEAT override falls back to training/rest multiplier when absent', () => {
  const restBreakdown = buildNeatBreakdown({}, todayDateKey);
  assert.equal(restBreakdown.dailyNeatOverrideApplied, false);
  assert.equal(restBreakdown.rawActivityMultiplier, 0.22);

  const trainingBreakdown = buildNeatBreakdown(
    { isTrainingDayOverride: true },
    todayDateKey
  );
  assert.equal(trainingBreakdown.dailyNeatOverrideApplied, false);
  assert.equal(trainingBreakdown.rawActivityMultiplier, 0.2);
});

test('daily NEAT override clamps out-of-range multipliers', () => {
  const highBreakdown = buildNeatBreakdown(
    {
      dailyNeatOverrides: {
        [todayDateKey]: { multiplier: 5 },
      },
    },
    todayDateKey
  );
  assert.equal(highBreakdown.rawActivityMultiplier, 1);

  const lowBreakdown = buildNeatBreakdown(
    {
      dailyNeatOverrides: {
        [todayDateKey]: { multiplier: 0.01 },
      },
    },
    todayDateKey
  );
  assert.equal(lowBreakdown.rawActivityMultiplier, 0.1);
});

test('daily NEAT override multiplier feeds the effective multiplier used for base activity', () => {
  const breakdown = buildNeatBreakdown(
    {
      dailyNeatOverrides: {
        [todayDateKey]: { multiplier: 0.35 },
      },
    },
    todayDateKey
  );

  assert.equal(breakdown.rawActivityMultiplier, 0.35);
  assert.ok(breakdown.baseActivity > 0);
});

test('resolveUserTefDisplayMode mirrors the Smart TEF display settings', () => {
  assert.equal(resolveUserTefDisplayMode({ smartTefEnabled: false }), 'off');
  assert.equal(resolveUserTefDisplayMode({ smartTefEnabled: true }), 'target');
  assert.equal(
    resolveUserTefDisplayMode({
      smartTefEnabled: true,
      smartTefQuickEstimatesTargetMode: true,
    }),
    'target'
  );
  assert.equal(
    resolveUserTefDisplayMode({
      smartTefEnabled: true,
      smartTefQuickEstimatesTargetMode: false,
    }),
    'dynamic'
  );
});

test('buildTefContextForMode pins enabled so off/dynamic cannot fall back to current settings', () => {
  assert.deepEqual(buildTefContextForMode('target'), {
    mode: 'target',
    enabled: true,
  });
  assert.deepEqual(
    buildTefContextForMode('dynamic', { nutritionTotals: { protein: 5 } }),
    { mode: 'dynamic', enabled: true, totals: { protein: 5 } }
  );
  assert.deepEqual(buildTefContextForMode('off'), {
    mode: 'off',
    enabled: false,
  });
  assert.deepEqual(buildTefContextForMode('nonsense'), {
    mode: 'off',
    enabled: false,
  });
});

test('buildDisplayTefContext resolves the user mode and totals', () => {
  const context = buildDisplayTefContext(
    { smartTefEnabled: true, smartTefQuickEstimatesTargetMode: false },
    { nutritionTotals: { protein: 10 } }
  );
  assert.deepEqual(context, {
    mode: 'dynamic',
    enabled: true,
    totals: { protein: 10 },
  });
});

test('calculateGoalSeededBreakdown goal-seeds target-mode TEF like the live target path', () => {
  const targetUser = {
    ...baseUserData,
    smartTefEnabled: true,
    selectedGoal: 'cutting',
  } as Partial<UserData>;
  const tefContext = { mode: 'target', enabled: true } as TefContext;
  const args = {
    steps: 8000,
    isTrainingDay: false,
    userData: targetUser,
    bmr: Math.round(calculateBMR(targetUser)),
    cardioTypes: {},
    trainingTypes,
    tefContext,
    adaptiveThermogenesisContext: { mode: 'off', enabled: false },
    goalKey: 'cutting',
  };

  const seeded = calculateGoalSeededBreakdown(
    args as Parameters<typeof calculateGoalSeededBreakdown>[0]
  );
  const unseeded = calculateCalorieBreakdown({
    steps: args.steps,
    isTrainingDay: args.isTrainingDay,
    userData: targetUser,
    bmr: args.bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext,
    adaptiveThermogenesisContext:
      args.adaptiveThermogenesisContext as AdaptiveThermogenesisContext,
  });

  assert.equal(seeded.tefMode, 'target');
  assert.ok(seeded.smartTefCalories > 0);
  // Goal-seeding lowers target-mode TEF versus the self-seeded subtotal.
  assert.notEqual(seeded.total, unseeded.total);
  // Deterministic across calls.
  assert.equal(
    seeded.total,
    calculateGoalSeededBreakdown(
      args as Parameters<typeof calculateGoalSeededBreakdown>[0]
    ).total
  );
});

test('calculateGoalSeededBreakdown leaves non-target modes untouched', () => {
  const offBreakdown = calculateGoalSeededBreakdown({
    steps: 8000,
    isTrainingDay: false,
    userData: { ...baseUserData, smartTefEnabled: false },
    bmr: 1800,
    cardioTypes: {},
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'off', enabled: false },
    goalKey: 'cutting',
  });
  assert.equal(offBreakdown.tefMode, 'off');
  assert.equal(offBreakdown.smartTefCalories, 0);
});

test('calculateCalorieBreakdown applies custom TDEE modifier to baseline before adaptive thermogenesis', () => {
  const bmr = Math.round(calculateBMR(baseUserData));
  const atSnapshots: Loose<DailySnapshots> = {};
  for (let i = 0; i < 10; i += 1) {
    const day = new Date('2026-03-01T00:00:00Z');
    day.setUTCDate(day.getUTCDate() + i);
    const key = day.toISOString().slice(0, 10);
    atSnapshots[key] = { date: key, goalAtSnapshot: 'cutting' };
  }

  const baseBreakdown = calculateCalorieBreakdown({
    steps: 8000,
    isTrainingDay: false,
    userData: {
      ...baseUserData,
      smartTefEnabled: false,
      adaptiveThermogenesisEnabled: true,
      adaptiveThermogenesisSmartMode: false,
      selectedGoal: 'cutting',
      dailySnapshots: atSnapshots as DailySnapshots,
      customTdeeModifierEnabled: false,
      customTdeeModifierPercent: 10,
    },
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'crude', enabled: true },
    dateKey: '2026-03-10',
  });

  assert.equal(baseBreakdown.customTdeeModifierEnabled, false);
  assert.equal(baseBreakdown.customTdeeModifierPercent, 0);
  assert.equal(baseBreakdown.customTdeeModifierCalories, 0);
  assert.equal(
    baseBreakdown.baselineTotal,
    baseBreakdown.unmodifiedBaselineTotal
  );

  const plusTenBreakdown = calculateCalorieBreakdown({
    steps: 8000,
    isTrainingDay: false,
    userData: {
      ...baseUserData,
      smartTefEnabled: false,
      adaptiveThermogenesisEnabled: true,
      adaptiveThermogenesisSmartMode: false,
      selectedGoal: 'cutting',
      dailySnapshots: atSnapshots as DailySnapshots,
      customTdeeModifierEnabled: true,
      customTdeeModifierPercent: 10,
    },
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'crude', enabled: true },
    dateKey: '2026-03-10',
  });

  const expectedPlusTen = Math.round(
    baseBreakdown.unmodifiedBaselineTotal * 0.1
  );
  assert.equal(plusTenBreakdown.customTdeeModifierEnabled, true);
  assert.equal(plusTenBreakdown.customTdeeModifierPercent, 10);
  assert.equal(plusTenBreakdown.customTdeeModifierCalories, expectedPlusTen);
  assert.equal(
    plusTenBreakdown.baselineTotal,
    baseBreakdown.unmodifiedBaselineTotal + expectedPlusTen
  );
  assert.equal(
    plusTenBreakdown.total,
    plusTenBreakdown.baselineTotal +
      plusTenBreakdown.adaptiveThermogenesisCorrection
  );

  const minusThreeBreakdown = calculateCalorieBreakdown({
    steps: 8000,
    isTrainingDay: false,
    userData: {
      ...baseUserData,
      smartTefEnabled: false,
      customTdeeModifierEnabled: true,
      customTdeeModifierPercent: -3,
    },
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
    adaptiveThermogenesisContext: { mode: 'off', enabled: false },
    dateKey: '2026-03-10',
  });

  const expectedMinusThree = Math.round(
    minusThreeBreakdown.unmodifiedBaselineTotal * -0.03
  );
  assert.equal(minusThreeBreakdown.customTdeeModifierPercent, -3);
  assert.equal(
    minusThreeBreakdown.customTdeeModifierCalories,
    expectedMinusThree
  );
  assert.equal(
    minusThreeBreakdown.total,
    minusThreeBreakdown.unmodifiedBaselineTotal + expectedMinusThree
  );
});

test('calculateGoalSeededBreakdown converges target-mode TEF with active custom TDEE modifier', () => {
  const targetUser = {
    ...baseUserData,
    smartTefEnabled: true,
    selectedGoal: 'cutting',
    customTdeeModifierEnabled: true,
    customTdeeModifierPercent: 10,
  };
  const args = {
    steps: 8000,
    isTrainingDay: false,
    userData: targetUser,
    bmr: Math.round(calculateBMR(targetUser)),
    cardioTypes: {},
    trainingTypes,
    tefContext: { mode: 'target', enabled: true },
    adaptiveThermogenesisContext: { mode: 'off', enabled: false },
    goalKey: 'cutting',
  };

  const seeded = calculateGoalSeededBreakdown(
    args as Parameters<typeof calculateGoalSeededBreakdown>[0]
  );
  assert.equal(seeded.customTdeeModifierEnabled, true);
  assert.equal(seeded.customTdeeModifierPercent, 10);
  assert.equal(
    seeded.customTdeeModifierCalories,
    Math.round(seeded.unmodifiedBaselineTotal * 0.1)
  );
  assert.equal(
    seeded.baselineTotal,
    seeded.unmodifiedBaselineTotal + seeded.customTdeeModifierCalories
  );
});

test('target smart TEF reflects userData.macroLocks at identical target calories', () => {
  const sharedUser = {
    ...baseUserData,
    weight: 80,
    macroRecommendationSplit: {
      protein: 0.25,
      carbs: 0.5,
      fats: 0.25,
    },
  } as Partial<UserData>;
  const lockedUser = {
    ...sharedUser,
    macroLocks: {
      protein: 220,
      carbs: null,
      fats: null,
    },
  } as Partial<UserData>;
  const bmr = calculateBMR(sharedUser);
  const tefContext: TefContext = {
    mode: 'target',
    enabled: true,
    targetCalories: 2500,
  };

  const unlocked = calculateCalorieBreakdown({
    steps: 0,
    isTrainingDay: false,
    userData: sharedUser,
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext,
  });
  const locked = calculateCalorieBreakdown({
    steps: 0,
    isTrainingDay: false,
    userData: lockedUser,
    bmr,
    cardioTypes: {},
    trainingTypes,
    tefContext,
  });

  assert.equal(locked.tefMode, 'target');
  assert.equal(locked.smartTefDetails?.proteinGrams, 220);
  assert.ok(locked.smartTefCalories > unlocked.smartTefCalories);
});

test('resolveBmrDetails falls back to mifflin-st-jeor when latest bodyFat entry is negative', () => {
  const userWithNegativeBodyFat = {
    ...baseUserData,
    bodyFatTrackingEnabled: true,
    bodyFatEntries: [{ date: '2026-01-01' as DateKey, bodyFat: -5 }],
  } as Partial<UserData>;
  const userWithoutBodyFat = {
    ...baseUserData,
    bodyFatTrackingEnabled: false,
    bodyFatEntries: [],
  } as Partial<UserData>;

  const negativeBmr = calculateBMR(userWithNegativeBodyFat);
  const mifflinBmr = calculateBMR(userWithoutBodyFat);
  const breakdown = calculateCalorieBreakdown({
    steps: 0,
    isTrainingDay: false,
    userData: userWithNegativeBodyFat,
    bmr: negativeBmr,
    cardioTypes: {},
    trainingTypes,
    tefContext: { mode: 'off', enabled: false },
  });

  assert.equal(breakdown.bmrDetails.method, 'mifflin-st-jeor');
  assert.equal(breakdown.bmrDetails.bodyFat, null);
  assert.equal(breakdown.bmrDetails.leanMass, null);
  assert.equal(negativeBmr, mifflinBmr);
});
