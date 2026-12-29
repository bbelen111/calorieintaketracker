import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AVERAGE_STEP_WINDOWS,
  DEFAULT_CALORIE_TARGET_SELECTION,
  DEFAULT_STEP_RANGES,
  STEP_RANGE_PRESETS,
  STEP_SOURCES,
  areStepRangesEquivalent,
  buildStepRangeLabel,
  calculateStepAverages,
  compareStepRanges,
  estimateSessionStepsFromCardio,
  estimateWalkForSteps,
  findActiveStepRangePreset,
  findMatchingStepRange,
  formatCompactStepCount,
  formatStepRangeEstimate,
  getNextSuggestedStepCount,
  getStepCaloriesDetails,
  getStepDetails,
  getStepOverlapFromCardioSessions,
  isStepBasedCardioType,
  normalizeCalorieTargetSelection,
  resolveCalorieTargetSteps,
  resolveClosestStepRange,
  resolveEatingTargetSteps,
  resolveFallbackPlannedTargetSteps,
  resolveStepDetailsForDay,
  resolveStepInputForDate,
  sortAndDedupeStepRanges,
} from '../../src/utils/calculations/steps.ts';
import { describeActiveTargetCue } from '../../src/utils/calculations/calorieTargetPresentation.ts';
import {
  DEFAULT_STEP_PACE,
  estimateAutoStepLengthCm,
  normalizeCustomStepLengthCm,
  normalizeFlightsClimbed,
  normalizeStepPace,
  normalizeSyncedDistanceMeters,
} from '../../src/constants/activity/stepBurn.ts';
import { getDefaultEnergyMapData } from '../../src/utils/data/storage.ts';
import type {
  CardioType,
  CardioTypeCatalog,
} from '../../src/types/sessions.ts';
import type { StepRange } from '../../src/utils/calculations/steps.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type {
  CalorieTargetSelection,
  UserData,
} from '../../src/types/userData.ts';

test('getStepDetails keeps rounded calories value', () => {
  const userData = { weight: 74, height: 168, gender: 'male' };
  const details = getStepDetails('10k', userData);
  const expectedRoundedCalories = Math.round(
    getStepCaloriesDetails(details.estimatedSteps, userData).calories
  );

  assert.equal(details.calories, expectedRoundedCalories);
  assert.equal(Number.isInteger(details.calories), true);
});

test('getStepDetails still exposes full calorie details payload', () => {
  const details = getStepDetails('12k-14k', {
    weight: 80,
    height: 180,
    gender: 'male',
  });

  assert.ok(Number.isFinite(details.distanceKm));
  assert.ok(Number.isFinite(details.caloriesPerMile));
  assert.ok(Number.isFinite(details.stepCount));
});

test('isStepBasedCardioType identifies ambulatory types and rejects non-ambulatory types', () => {
  assert.equal(
    isStepBasedCardioType('treadmill_walk', {
      label: 'Treadmill Walk',
      ambulatory: true,
      cadence: 118,
    }),
    true
  );
  assert.equal(
    isStepBasedCardioType('running_trail', {
      label: 'Trail Running',
      ambulatory: true,
      cadence: 164,
    }),
    true
  );
  assert.equal(
    isStepBasedCardioType('bike_stationary', {
      label: 'Stationary Bike',
      ambulatory: false,
      cadence: 0,
    }),
    false
  );
  assert.equal(
    isStepBasedCardioType('rowing', {
      label: 'Rowing Machine',
      ambulatory: false,
      cadence: 0,
    }),
    false
  );
});

test('getStepOverlapFromCardioSessions deducts only enabled relevant sessions and clamps at zero', () => {
  const overlap = getStepOverlapFromCardioSessions({
    estimatedSteps: 8000,
    cardioTypes: {
      treadmill_walk: {
        label: 'Treadmill Walk',
        ambulatory: true,
        cadence: 118,
      } as CardioType,
      running_trail: {
        label: 'Trail Running',
        ambulatory: true,
        cadence: 164,
      } as CardioType,
      bike_stationary: {
        label: 'Stationary Bike',
        ambulatory: false,
        cadence: 0,
      } as CardioType,
    },
    cardioSessions: [
      {
        id: 1,
        type: 'treadmill_walk',
        activeDurationSeconds: 1800,
        intensity: 'moderate',
        effortType: 'intensity',
        stepOverlapEnabled: true,
      },
      {
        id: 2,
        type: 'running_trail',
        activeDurationSeconds: 1200,
        intensity: 'vigorous',
        effortType: 'heartRate',
        averageHeartRate: 170,
        stepOverlapEnabled: false,
      },
      {
        id: 3,
        type: 'bike_stationary',
        activeDurationSeconds: 2400,
        intensity: 'moderate',
        effortType: 'intensity',
      },
    ],
  });

  assert.equal(overlap.originalEstimatedSteps, 8000);
  assert.ok(overlap.rawDeductedSteps > 0);
  assert.equal(overlap.stepOverlapApplicableSessionsCount, 2);
  assert.equal(overlap.stepOverlapSessionsCount, 1);
  assert.equal(overlap.remainingEstimatedSteps, 8000 - overlap.deductedSteps);
  assert.ok(overlap.remainingEstimatedSteps >= 0);
});

test('a session deducts its manual count, then recorded steps, then the estimate', () => {
  const cardioTypes = {
    walk: { label: 'Walk', ambulatory: true, cadence: 100 },
  };
  const overlapOf = (fields: object, estimatedSteps = 8000) =>
    getStepOverlapFromCardioSessions({
      estimatedSteps,
      cardioTypes,
      cardioSessions: [
        { id: 1, type: 'walk', activeDurationSeconds: 1800, ...fields },
      ],
    } as unknown as Parameters<typeof getStepOverlapFromCardioSessions>[0]);
  const recorded = { metrics: { recordedSteps: 2500 } };
  const manual = { stepOverlapMode: 'manual', manualSteps: 1200 };
  const cases = [
    [{}, 3000, 'estimate'],
    [recorded, 2500, 'recorded'],
    [{ ...recorded, ...manual }, 1200, 'manual'],
    // A known zero is an answer, not a missing value.
    [{ metrics: { recordedSteps: 0 } }, 0, 'recorded'],
    [{ ...recorded, ...manual, manualSteps: 0 }, 0, 'manual'],
    // Auto mode ignores a leftover count; manual without one falls through.
    [{ ...manual, stepOverlapMode: 'auto' }, 3000, 'estimate'],
    [{ ...recorded, stepOverlapMode: 'manual' }, 2500, 'recorded'],
    [{ metrics: { recordedSteps: -5 } }, 3000, 'estimate'],
  ];
  cases.forEach(([fields, steps, source]) => {
    const overlap = overlapOf(fields as object);
    assert.equal(overlap.deductedSteps, steps, JSON.stringify(fields));
    assert.equal(overlap.sessionDetails[0].stepSource, source);
  });

  // Never more than the day has, and nothing when the switch is off.
  assert.equal(overlapOf(recorded, 900).remainingEstimatedSteps, 0);
  assert.equal(
    overlapOf({ ...recorded, stepOverlapEnabled: false }).deductedSteps,
    0
  );
});

test('DEFAULT_STEP_RANGES stays in sync with storage defaults and Standard preset', () => {
  const defaults = getDefaultEnergyMapData();
  assert.deepEqual(DEFAULT_STEP_RANGES, defaults.stepRanges);
  assert.equal(findActiveStepRangePreset(DEFAULT_STEP_RANGES), 'standard');
  assert.equal(STEP_RANGE_PRESETS.length, 4);
});

test('formatCompactStepCount and buildStepRangeLabel produce parseable compact strings', () => {
  assert.equal(formatCompactStepCount(500), '500');
  assert.equal(formatCompactStepCount(10000), '10k');
  assert.equal(formatCompactStepCount(12500), '12.5k');
  assert.equal(formatCompactStepCount(0), '');

  assert.equal(
    buildStepRangeLabel({ mode: 'exact', primarySteps: 15000 }),
    '15k'
  );
  assert.equal(
    buildStepRangeLabel({ mode: 'under', primarySteps: 8000 }),
    '<8k'
  );
  assert.equal(
    buildStepRangeLabel({ mode: 'over', primarySteps: 25000 }),
    '>25k'
  );
  assert.equal(
    buildStepRangeLabel({
      mode: 'range',
      primarySteps: 10000,
      secondarySteps: 12000,
    }),
    '10k-12k'
  );
  assert.equal(
    buildStepRangeLabel({
      mode: 'range',
      primarySteps: 12000,
      secondarySteps: 12000,
    }),
    null
  );
});

test('sortAndDedupeStepRanges and compareStepRanges order ranges deterministically', () => {
  const sorted = sortAndDedupeStepRanges([
    '>20k',
    '10k-12k',
    '10k',
    '<10k',
    '10k',
    '  ',
    '12k',
  ]);
  assert.deepEqual(sorted, ['<10k', '10k', '10k-12k', '12k', '>20k']);
  assert.ok(compareStepRanges('10k', '10k-12k') < 0);
});

test('areStepRangesEquivalent and findMatchingStepRange detect semantic duplicates', () => {
  assert.equal(areStepRangesEquivalent('10k', '10000'), true);
  assert.equal(areStepRangesEquivalent('>20k', '20k+'), true);
  assert.equal(areStepRangesEquivalent('10k-12k', '10k–12k'), true);
  assert.equal(areStepRangesEquivalent('<10k', '10k'), false);

  assert.equal(
    findMatchingStepRange(['<10k', '10000', '20k+'], '10k'),
    '10000'
  );
  assert.equal(
    findMatchingStepRange(['<10k', '10000', '20k+'], '>20k'),
    '20k+'
  );
  assert.equal(findMatchingStepRange(['<10k', '10k'], '15k'), null);
});

test('getNextSuggestedStepCount skips existing ranges', () => {
  assert.equal(getNextSuggestedStepCount(DEFAULT_STEP_RANGES), 15000);
  assert.equal(
    getNextSuggestedStepCount([...DEFAULT_STEP_RANGES, '15k']),
    8000
  );
});

test('formatStepRangeEstimate distinguishes exact counts from approximations', () => {
  assert.equal(
    formatStepRangeEstimate({ operator: 'exact' } as StepRange, 10000),
    '10,000 steps'
  );
  assert.equal(
    formatStepRangeEstimate({ operator: 'lt' } as StepRange, 7500),
    '~7,500 steps'
  );
  assert.equal(
    formatStepRangeEstimate({ operator: 'exact' } as StepRange, 0),
    '—'
  );
});

test('resolveClosestStepRange preserves exact/equivalent matches and remaps cleanly on preset switch', () => {
  const everyday = ['<6k', '6k', '8k', '10k', '12k', '15k', '>15k'];
  const banded = ['<6k', '6k-8k', '8k-10k', '10k-12k', '12k-15k', '>15k'];

  // Exact match preserved
  assert.equal(resolveClosestStepRange(everyday, '12k'), '12k');
  // Semantically equivalent match preserved
  assert.equal(resolveClosestStepRange(everyday, '10000'), '10k');
  // Containing bracket preferred
  assert.equal(resolveClosestStepRange(banded, '14k'), '12k-15k');
  assert.equal(resolveClosestStepRange(banded, '10k'), '10k-12k');
  // Nearest estimated step count when outside exact/bracket matches
  assert.equal(resolveClosestStepRange(everyday, '18k'), '>15k');
  assert.equal(resolveClosestStepRange(everyday, '<10k'), '8k');
  // Empty / missing fallbacks
  assert.equal(resolveClosestStepRange([], '12k'), null);
  assert.equal(resolveClosestStepRange(everyday, ''), '<6k');
});

test('net walking model scales sensibly across casual, normal, and brisk paces', () => {
  const base = { weight: 75, height: 175, gender: 'male' };
  const casual = getStepCaloriesDetails(10000, { ...base, stepPace: 'casual' });
  const normal = getStepCaloriesDetails(10000, { ...base, stepPace: 'normal' });
  const brisk = getStepCaloriesDetails(10000, { ...base, stepPace: 'brisk' });

  assert.equal(normal.burnModel, 'net');
  assert.equal(normal.stepPace, DEFAULT_STEP_PACE);
  assert.ok(casual.calories < normal.calories);
  assert.ok(normal.calories < brisk.calories);
  assert.ok(casual.stepLengthMeters < normal.stepLengthMeters);
  assert.ok(normal.stepLengthMeters < brisk.stepLengthMeters);
  // Net burn for 75 kg / 175 cm at 10k normal steps sits near ~289 kcal (not ~425 gross).
  assert.ok(normal.calories > 270 && normal.calories < 310);
});

test('customStepLengthCm overrides auto step length and invalid values fall back to auto', () => {
  const auto = getStepCaloriesDetails(10000, {
    weight: 75,
    height: 175,
    gender: 'male',
    stepPace: 'normal',
  });
  const custom = getStepCaloriesDetails(10000, {
    weight: 75,
    height: 175,
    gender: 'male',
    stepPace: 'normal',
    customStepLengthCm: 80,
  });

  assert.equal(auto.stepLengthSource, 'estimated');
  assert.equal(custom.stepLengthSource, 'custom');
  assert.equal(custom.stepLengthMeters, 0.8);
  assert.equal(custom.distanceKm, 8);
  assert.ok(custom.calories > auto.calories);

  assert.equal(normalizeCustomStepLengthCm(30), null);
  assert.equal(normalizeCustomStepLengthCm(150), null);
  assert.equal(normalizeCustomStepLengthCm(72.44), 72.4);
  assert.equal(normalizeStepPace('BRISK'), 'brisk');
  assert.equal(normalizeStepPace('unknown'), DEFAULT_STEP_PACE);
  assert.ok(estimateAutoStepLengthCm({ height: 175, gender: 'male' }) > 70);
});

test('synced distance overrides estimated distance when plausible and rejects polluted records', () => {
  const profile = { weight: 75, height: 175, gender: 'male' };

  // Valid ambulatory distance: 6.4 km for 10,000 steps (0.64 m/step, inside [0.44, 1.225] m).
  const validSynced = getStepCaloriesDetails(10000, profile, {
    distanceMeters: 6400,
  });
  assert.equal(validSynced.distanceSource, 'synced');
  assert.equal(validSynced.stepLengthSource, 'synced');
  assert.equal(validSynced.syncedDistanceRejected, false);
  assert.equal(validSynced.distanceKm, 6.4);
  assert.equal(validSynced.stepLengthMeters, 0.64);

  // Polluted DistanceRecord (e.g. 40 km bike ride with 2,000 steps -> 20 m/step).
  const polluted = getStepCaloriesDetails(2000, profile, {
    distanceMeters: 40000,
  });
  assert.equal(polluted.distanceSource, 'estimated');
  assert.equal(polluted.syncedDistanceRejected, true);
  assert.ok(polluted.distanceKm < 2);

  assert.equal(normalizeSyncedDistanceMeters(-5), null);
  assert.equal(normalizeSyncedDistanceMeters(500_000), null);
});

test('flights climbed adds net vertical elevation calories and zeros out at zero steps', () => {
  const profile = { weight: 80, height: 180, gender: 'male' };
  const flat = getStepCaloriesDetails(8000, profile);
  const hilly = getStepCaloriesDetails(8000, profile, { flightsClimbed: 20 });
  const zeroSteps = getStepCaloriesDetails(0, profile, { flightsClimbed: 20 });

  assert.equal(hilly.flightsClimbed, 20);
  assert.ok(hilly.elevationCalories > 30 && hilly.elevationCalories < 45);
  assert.equal(hilly.calories, hilly.walkingCalories + hilly.elevationCalories);
  assert.ok(hilly.calories > flat.calories);
  assert.equal(zeroSteps.calories, 0);
  assert.equal(zeroSteps.elevationCalories, 0);
  assert.equal(normalizeFlightsClimbed(9999), 500);
});

test('HR cardio overlap scales cadence from the user HR profile rather than hardcoded 140 bpm', () => {
  const types = {
    road_run: { label: 'Road Running', ambulatory: true, cadence: 164 },
  } as unknown as CardioTypeCatalog;
  const session = {
    id: 'run-1',
    date: '2026-03-10',
    type: 'road_run',
    activeDurationSeconds: 1800,
    effortType: 'heartRate',
    averageHeartRate: 150,
    stepOverlapEnabled: true,
  };

  // Older runner (age 60, max ~160): 150 bpm is very hard -> higher cadence multiplier.
  const olderSteps = estimateSessionStepsFromCardio(
    session as Parameters<typeof estimateSessionStepsFromCardio>[0],
    types,
    {
      age: 60,
      heartRateEntries: [],
    }
  );
  // Young runner (age 20, max ~200): 150 bpm is moderate -> lower cadence multiplier.
  const youngerSteps = estimateSessionStepsFromCardio(
    session as Parameters<typeof estimateSessionStepsFromCardio>[0],
    types,
    {
      age: 20,
      heartRateEntries: [],
    }
  );

  assert.ok(olderSteps > youngerSteps);
});

test('resolveStepDetailsForDay scales synced metrics on overlap and ignores them when stepMetrics is null', () => {
  const userData = {
    age: 30,
    weight: 75,
    height: 175,
    gender: 'male',
    stepPace: 'normal',
    stepEntries: [
      {
        date: '2026-03-10',
        steps: 10000,
        source: 'healthConnect',
        distanceMeters: 6500,
        flightsClimbed: 20,
      },
    ],
    cardioSessions: [
      {
        id: 'c1',
        date: '2026-03-10',
        type: 'treadmill_walk',
        activeDurationSeconds: 1800,
        intensity: 'moderate',
        effortType: 'intensity',
        stepOverlapEnabled: true,
      },
    ],
  } as Partial<UserData>;
  const cardioTypes = {
    treadmill_walk: { label: 'Treadmill Walk', ambulatory: true, cadence: 118 },
  } as unknown as CardioTypeCatalog;

  const dayActual = resolveStepDetailsForDay({
    steps: 10000,
    dateKey: '2026-03-10',
    userData,
    cardioTypes,
  });
  assert.equal(dayActual.distanceSource, 'synced');
  assert.ok(dayActual.deductedSteps > 0);
  assert.ok(dayActual.flightsClimbed > 0 && dayActual.flightsClimbed < 20);
  assert.ok(dayActual.distanceKm < 6.5);

  // Hypothetical estimator (`stepMetrics: null`) must NOT borrow today's synced distance or flights.
  const hypothetical = resolveStepDetailsForDay({
    steps: 10000,
    stepMetrics: null,
    dateKey: '2026-03-10',
    userData,
    cardioTypes,
  });
  assert.equal(hypothetical.distanceSource, 'estimated');
  assert.equal(hypothetical.flightsClimbed, 0);
});

test('calculateStepAverages computes 7d, 30d, and 12m rolling calendar averages', () => {
  assert.deepEqual(
    AVERAGE_STEP_WINDOWS.map((w) => w.key),
    ['7d', '30d', '12m']
  );

  const entries = [
    { date: '2026-12-01', steps: 10000 }, // dayDiff 0 -> 7d, 30d, 12m
    { date: '2026-11-28', steps: 8000 }, // dayDiff 3 -> 7d, 30d, 12m
    { date: '2026-11-25', steps: 6000 }, // dayDiff 6 -> 7d, 30d, 12m (inclusive edge of 7d)
    { date: '2026-11-24', steps: 14000 }, // dayDiff 7 -> 30d, 12m (excluded from 7d)
    { date: '2026-11-02', steps: 12000 }, // dayDiff 29 -> 30d, 12m (inclusive edge of 30d)
    { date: '2026-11-01', steps: 4000 }, // dayDiff 30 -> 12m only (excluded from 30d)
    { date: '2025-12-02', steps: 16000 }, // dayDiff 364 -> 12m (inclusive edge of 12m)
    { date: '2025-12-01', steps: 50000 }, // dayDiff 365 -> outside 12m
    { date: '2026-12-02', steps: 99999 }, // future date -> ignored
  ];

  const averages = calculateStepAverages(entries, '2026-12-01' as DateKey);
  assert.deepEqual(
    averages.map((item) => ({
      windowKey: item.windowKey,
      averageSteps: item.averageSteps,
      dayCount: item.dayCount,
    })),
    [
      // 7d: (10000 + 8000 + 6000) / 3 = 8000
      { windowKey: '7d', averageSteps: 8000, dayCount: 3 },
      // 30d: (10000 + 8000 + 6000 + 14000 + 12000) / 5 = 10000
      { windowKey: '30d', averageSteps: 10000, dayCount: 5 },
      // 12m: (10000 + 8000 + 6000 + 14000 + 12000 + 4000 + 16000) / 7 = 10000
      { windowKey: '12m', averageSteps: 10000, dayCount: 7 },
    ]
  );
});

test('calculateStepAverages omits empty windows, deduplicates by date, and ignores invalid entries', () => {
  assert.deepEqual(calculateStepAverages([], '2026-12-01' as DateKey), []);
  assert.deepEqual(calculateStepAverages(null, '2026-12-01' as DateKey), []);
  assert.deepEqual(
    calculateStepAverages(
      [{ date: '2026-12-01', steps: 5000 }],
      'bad-date' as DateKey
    ),
    []
  );

  // Entries only in 30d & 12m (none in last 7d), plus duplicate/invalid entries
  const averages = calculateStepAverages(
    [
      { date: '2026-11-15', steps: 6000 },
      { date: '2026-11-15', steps: 9000 }, // latest duplicate wins
      { date: '2026-11-10', steps: 11000 },
      { date: '2026-12-01', steps: 0 }, // non-positive ignored
      { date: '2026-11-30', steps: -500 }, // negative ignored
      { date: '2026-11-29', steps: Number.NaN }, // NaN ignored
      { date: 'invalid', steps: 8000 },
    ],
    '2026-12-01' as DateKey
  );

  assert.deepEqual(
    averages.map((item) => ({
      windowKey: item.windowKey,
      averageSteps: item.averageSteps,
      dayCount: item.dayCount,
    })),
    [
      { windowKey: '30d', averageSteps: 10000, dayCount: 2 },
      { windowKey: '12m', averageSteps: 10000, dayCount: 2 },
    ]
  );
});

test('normalizeCalorieTargetSelection preserves valid fields and repairs corrupt values', () => {
  assert.deepEqual(
    normalizeCalorieTargetSelection(null),
    DEFAULT_CALORIE_TARGET_SELECTION
  );
  assert.deepEqual(
    normalizeCalorieTargetSelection({
      type: 'average_steps',
      stepRange: '16k',
      averageWindow: '30d',
    }),
    { type: 'average_steps', stepRange: '16k', averageWindow: '30d' }
  );
  // Partial update preserves fallback fields
  assert.deepEqual(
    normalizeCalorieTargetSelection(
      { type: 'step_goal' },
      { type: 'step_range', stepRange: '14k', averageWindow: '12m' }
    ),
    { type: 'step_goal', stepRange: '14k', averageWindow: '12m' }
  );
  // Corrupt fields fall back individually
  assert.deepEqual(
    normalizeCalorieTargetSelection({
      type: 'unknown',
      stepRange: '   ',
      averageWindow: '99d',
    }),
    DEFAULT_CALORIE_TARGET_SELECTION
  );
});

test('resolveCalorieTargetSteps resolves non-live targets and rejects live_steps / empty inputs', () => {
  const todayKey = '2026-12-09' as DateKey;
  const base = {
    stepGoal: 9500,
    stepRanges: ['<10k', '10k', '12k'],
    stepEntries: [
      { date: '2026-12-08', steps: 8000 },
      { date: '2026-12-07', steps: 10000 },
    ],
  };

  assert.deepEqual(
    resolveCalorieTargetSteps(
      {
        ...base,
        calorieTargetSelection: {
          type: 'step_range',
          stepRange: '12k',
        },
      } as Partial<UserData>,
      todayKey
    ),
    {
      available: true,
      isLiveTarget: false,
      steps: 12000,
      targetType: 'step_range',
      sourceLabel: '12k steps',
    }
  );

  assert.deepEqual(
    resolveCalorieTargetSteps(
      {
        ...base,
        calorieTargetSelection: { type: 'step_goal' },
      } as Partial<UserData>,
      todayKey
    ),
    {
      available: true,
      isLiveTarget: false,
      steps: 9500,
      targetType: 'step_goal',
      sourceLabel: 'Daily Step Target',
    }
  );

  assert.deepEqual(
    resolveCalorieTargetSteps(
      {
        ...base,
        calorieTargetSelection: {
          type: 'average_steps',
          averageWindow: '7d',
        },
      } as Partial<UserData>,
      todayKey
    ),
    {
      available: true,
      isLiveTarget: false,
      steps: 9000,
      targetType: 'average_steps',
      sourceLabel: '7d avg',
    }
  );

  assert.deepEqual(
    resolveCalorieTargetSteps(
      {
        ...base,
        calorieTargetSelection: {
          type: 'live_steps',
        },
      } as Partial<UserData>,
      todayKey
    ),
    {
      available: false,
      isLiveTarget: true,
      steps: null,
      targetType: 'live_steps',
      sourceLabel: null,
    }
  );

  assert.equal(
    resolveCalorieTargetSteps(
      {
        stepRanges: [],
        calorieTargetSelection: {
          type: 'step_range',
          stepRange: '12k',
        } as CalorieTargetSelection,
      },
      todayKey
    ).available,
    false
  );

  assert.equal(
    resolveCalorieTargetSteps(
      {
        stepEntries: [],
        calorieTargetSelection: {
          type: 'average_steps',
          averageWindow: '7d',
        } as CalorieTargetSelection,
      },
      todayKey
    ).available,
    false
  );
});

test('resolveStepInputForDate handles today injection, live/manual precedence, and past snapshot freezing', () => {
  const todayKey = '2026-12-09';
  const yesterdayKey = '2026-12-08';
  const twoDaysAgoKey = '2026-12-07';

  const userData = {
    injectCalorieTargetStepsToTdee: true,
    stepGoal: 11000,
    stepRanges: ['10k', '12k'],
    calorieTargetSelection: { type: 'step_range', stepRange: '12k' },
    stepEntries: [
      {
        date: todayKey,
        steps: 3400,
        source: 'healthConnect',
        distanceMeters: 2500,
        flightsClimbed: 5,
      },
      {
        date: yesterdayKey,
        steps: 4200,
        source: 'manual',
        distanceMeters: 3000,
        flightsClimbed: 2,
      },
      {
        date: twoDaysAgoKey,
        steps: 5000,
        source: 'healthConnect',
      },
    ],
  } as unknown as Partial<UserData>;

  // Today with legacy injectCalorieTargetStepsToTdee=true while connected still uses tracked steps.
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: todayKey,
      todayKey,
      userData,
      healthSyncConnected: true,
    }),
    {
      steps: 3400,
      stepMetrics: { distanceMeters: 2500, flightsClimbed: 5 },
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      trackedSteps: 3400,
    }
  );

  // Cold boot (healthSyncConnected: null) with 0 tracked steps stays tracked.
  const zeroToday = {
    ...userData,
    stepGoal: 10000,
    stepEntries: [],
  } as Partial<UserData>;
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: todayKey,
      todayKey,
      userData: zeroToday,
      healthSyncConnected: null,
    }),
    {
      steps: 0,
      stepMetrics: { distanceMeters: null, flightsClimbed: null },
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      trackedSteps: 0,
    }
  );

  // Connected 0-step morning stays tracked (0), never stamped Est.
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: todayKey,
      todayKey,
      userData: zeroToday,
      healthSyncConnected: true,
    }),
    {
      steps: 0,
      stepMetrics: { distanceMeters: null, flightsClimbed: null },
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      trackedSteps: 0,
    }
  );

  // Explicitly disconnected with 0 tracked steps auto-injects fallback planned target (Est.).
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: todayKey,
      todayKey,
      userData: zeroToday,
      healthSyncConnected: false,
    }),
    {
      steps: 12000,
      stepMetrics: null,
      stepSource: STEP_SOURCES.CALORIE_TARGET,
      stepSourceLabel: '12k steps',
      trackedSteps: 0,
    }
  );

  // Explicitly disconnected when tracked steps already exist keeps tracked steps.
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: todayKey,
      todayKey,
      userData,
      healthSyncConnected: false,
    }),
    {
      steps: 3400,
      stepMetrics: { distanceMeters: 2500, flightsClimbed: 5 },
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      trackedSteps: 3400,
    }
  );

  // Past existing snapshot with calorie_target freezes its recorded steps & label.
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: yesterdayKey,
      todayKey,
      userData,
      existingSnapshot: {
        date: yesterdayKey,
        stepCount: 10000,
        stepSource: STEP_SOURCES.CALORIE_TARGET,
        stepSourceLabel: '10k steps',
      },
      healthSyncConnected: false,
    }),
    {
      steps: 10000,
      stepMetrics: null,
      stepSource: STEP_SOURCES.CALORIE_TARGET,
      stepSourceLabel: '10k steps',
      trackedSteps: 4200,
    }
  );

  // Past existing snapshot with tracked keeps tracked even when disconnected today.
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: yesterdayKey,
      todayKey,
      userData,
      existingSnapshot: {
        date: yesterdayKey,
        stepCount: 4200,
        stepSource: STEP_SOURCES.TRACKED,
        stepSourceLabel: null,
      },
      healthSyncConnected: false,
    }),
    {
      steps: 4200,
      stepMetrics: { distanceMeters: 3000, flightsClimbed: 2 },
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      trackedSteps: 4200,
    }
  );

  // Un-snapshotted past day stays tracked even when disconnected today.
  assert.deepEqual(
    resolveStepInputForDate({
      dateKey: twoDaysAgoKey,
      todayKey,
      userData,
      existingSnapshot: null,
      healthSyncConnected: false,
    }),
    {
      steps: 5000,
      stepMetrics: { distanceMeters: null, flightsClimbed: null },
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      trackedSteps: 5000,
    }
  );
});

test('DEFAULT_CALORIE_TARGET_SELECTION defaults to live_steps', () => {
  assert.equal(DEFAULT_CALORIE_TARGET_SELECTION.type, 'live_steps');
  assert.equal(DEFAULT_CALORIE_TARGET_SELECTION.stepRange, '12k');
  assert.equal(DEFAULT_CALORIE_TARGET_SELECTION.averageWindow, '7d');
});

test('resolveFallbackPlannedTargetSteps orders step_goal -> step_range -> average_steps for live_steps', () => {
  const todayKey = '2026-12-09' as DateKey;
  const stepEntries = [
    { date: '2026-12-08' as DateKey, steps: 9200, source: 'healthConnect' },
    { date: '2026-12-07' as DateKey, steps: 9200, source: 'healthConnect' },
  ];

  // Prefers step_goal over step_range.
  const goalWin = resolveFallbackPlannedTargetSteps(
    {
      calorieTargetSelection: {
        type: 'live_steps',
        stepRange: '12k',
        averageWindow: '7d',
      },
      stepGoal: 10000,
      stepRanges: ['12k'],
      stepEntries,
    },
    todayKey
  );
  assert.equal(goalWin.targetType, 'step_goal');
  assert.equal(goalWin.steps, 10000);
  assert.equal(goalWin.isImplicitRangeFallback, false);

  // Falls back to nearest step_range when step_goal is unset, flagging implicit fallback.
  const rangeWin = resolveFallbackPlannedTargetSteps(
    {
      calorieTargetSelection: {
        type: 'live_steps',
        stepRange: '12k',
        averageWindow: '7d',
      },
      stepGoal: 0,
      stepRanges: ['12k'],
      stepEntries,
    },
    todayKey
  );
  assert.equal(rangeWin.targetType, 'step_range');
  assert.equal(rangeWin.steps, 12000);
  assert.equal(rangeWin.isImplicitRangeFallback, true);

  // Falls back to first available average_steps window when both goal and ranges are empty.
  const avgWin = resolveFallbackPlannedTargetSteps(
    {
      calorieTargetSelection: {
        type: 'live_steps',
        stepRange: '12k',
        averageWindow: '7d',
      },
      stepGoal: 0,
      stepRanges: [],
      stepEntries,
    },
    todayKey
  );
  assert.equal(avgWin.targetType, 'average_steps');
  assert.equal(avgWin.steps, 9200);
  assert.equal(avgWin.isImplicitRangeFallback, false);
});

test('resolveEatingTargetSteps implements Option A live, planned, auto_bumped, and est_fallback modes', () => {
  const todayKey = '2026-12-09' as DateKey;
  const base = {
    stepGoal: 10000,
    stepRanges: ['10k', '12k'],
    stepEntries: [],
  };

  // Connected + live_steps
  const live = resolveEatingTargetSteps({
    userData: {
      ...base,
      calorieTargetSelection: {
        type: 'live_steps',
        stepRange: '12k',
        averageWindow: '7d',
      },
    },
    referenceDateKey: todayKey,
    liveSteps: 6420,
    healthSyncConnected: true,
  });
  assert.equal(live.mode, 'live');
  assert.equal(live.steps, 6420);
  assert.equal(live.plannedSteps, null);

  // Connected + planned step_goal (live <= plan)
  const planned = resolveEatingTargetSteps({
    userData: {
      ...base,
      calorieTargetSelection: {
        type: 'step_goal',
        stepRange: '12k',
        averageWindow: '7d',
      },
    },
    referenceDateKey: todayKey,
    liveSteps: 6420,
    healthSyncConnected: true,
  });
  assert.equal(planned.mode, 'planned');
  assert.equal(planned.steps, 10000);
  assert.equal(planned.plannedSteps, 10000);

  // Connected + planned step_goal (live > plan) -> auto-bumped
  const bumped = resolveEatingTargetSteps({
    userData: {
      ...base,
      calorieTargetSelection: {
        type: 'step_goal',
        stepRange: '12k',
        averageWindow: '7d',
      },
    },
    referenceDateKey: todayKey,
    liveSteps: 13200,
    healthSyncConnected: true,
  });
  assert.equal(bumped.mode, 'auto_bumped');
  assert.equal(bumped.steps, 13200);
  assert.equal(bumped.plannedSteps, 10000);

  // Disconnected + live_steps -> est_fallback to step_goal (10k)
  const est = resolveEatingTargetSteps({
    userData: {
      ...base,
      calorieTargetSelection: {
        type: 'live_steps',
        stepRange: '12k',
        averageWindow: '7d',
      },
    },
    referenceDateKey: todayKey,
    liveSteps: null,
    healthSyncConnected: false,
  });
  assert.equal(est.mode, 'est_fallback');
  assert.equal(est.steps, 10000);
  assert.equal(est.targetType, 'step_goal');
  assert.equal(est.isImplicitRangeFallback, false);
});

test('describeActiveTargetCue formats exact Option A copy and tone', () => {
  const liveCue = describeActiveTargetCue({
    mode: 'live',
    steps: 6420,
    shortLabel: '6.4k',
  });
  assert.equal(liveCue.shortText, 'Live steps');
  assert.equal(liveCue.tone, 'live');
  assert.equal(liveCue.isLiveDot, true);
  assert.equal(liveCue.homeSubtitle, 'at 6,420 live steps');

  const plannedCue = describeActiveTargetCue({
    mode: 'planned',
    steps: 10000,
    plannedSteps: 10000,
    shortLabel: '10k',
  });
  assert.equal(plannedCue.shortText, 'Planned · 10k');
  assert.equal(plannedCue.tone, 'planned');
  assert.equal(plannedCue.homeSubtitle, 'planned for 10,000 steps');

  const bumpedCue = describeActiveTargetCue({
    mode: 'auto_bumped',
    steps: 13200,
    plannedSteps: 10000,
    shortLabel: '10k',
  });
  assert.equal(bumpedCue.shortText, '↑ Live 13.2k');
  assert.equal(bumpedCue.tone, 'live');
  assert.equal(bumpedCue.isAutoBumped, true);
  assert.equal(bumpedCue.homeSubtitle, '13,200 live steps · above 10k plan');

  const estCue = describeActiveTargetCue({
    mode: 'est_fallback',
    steps: 10000,
    plannedSteps: 10000,
    shortLabel: '10k',
  });
  assert.equal(estCue.shortText, 'Est. · 10k');
  assert.equal(estCue.tone, 'estimate');
  assert.equal(estCue.isEstimated, true);
  assert.equal(estCue.homeSubtitle, 'est. at 10,000 steps');
});

test('estimateWalkForSteps prices the walk left to a goal at the profile pace', () => {
  const userData = { weight: 75, height: 175, gender: 'male' };
  const walk = estimateWalkForSteps(2500, userData);
  const details = getStepCaloriesDetails(2500, userData);

  assert.equal(walk.calories, Math.round(details.calories));
  assert.ok(Math.abs(walk.distanceKm - details.distanceKm) < 1e-9);
  assert.ok(walk.minutes >= 15 && walk.minutes <= 40, `${walk.minutes} min`);
  assert.ok(estimateWalkForSteps(5000, userData).minutes > walk.minutes);
  assert.equal(estimateWalkForSteps(0, userData).minutes, 0);
});
