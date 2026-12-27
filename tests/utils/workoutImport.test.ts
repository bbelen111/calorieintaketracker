import assert from 'node:assert/strict';
import test from 'node:test';

import { cardioTypes } from '../../src/constants/cardio/cardioTypes.ts';
import {
  INDOOR_WORKOUT_CARDIO_TYPE,
  WORKOUT_TYPE_TO_CARDIO_TYPE,
} from '../../src/constants/health/workoutTypeMap.ts';
import { sanitizeCardioDraft } from '../../src/utils/sessions/cardioSessionDraft.ts';
import { clipIntervals } from '../../src/utils/sessions/intervals.ts';
import { applySessionTimingEdit } from '../../src/utils/sessions/sessionTiming.ts';
import {
  applyWorkoutImport,
  buildWorkoutImport,
  isStrengthWorkout,
  mapWorkoutTypeToCardioType,
  resolveWorkoutCounts,
  resolveWorkoutTiming,
} from '../../src/utils/sessions/workoutImport.ts';
import type { TelemetrySample, TimeWindow } from '../../src/types/sessions.ts';

type QuantitySamples = Parameters<
  typeof resolveWorkoutCounts
>[1]['stepSamples'];

const START = new Date(2026, 2, 10, 18, 18, 42).getTime();
const at = (seconds: number) => START + seconds * 1000;
const iso = (seconds: number) => new Date(at(seconds)).toISOString();

const WORKOUT = {
  id: 'w1',
  workoutType: 'running',
  startMs: START,
  endMs: at(1800),
  durationSeconds: 1800,
  distanceMeters: 5000,
  totalEnergyBurned: 410,
  sourceId: 'com.watch',
  sourceName: 'Watch',
  title: null,
  isIndoor: false,
  laps: [],
};

const NO_DETAILS = {
  title: null,
  notes: null,
  distanceMeters: null,
  elevationGainMeters: null,
  pauses: [],
  laps: [],
  speed: [],
  power: [],
  route: [],
};

const importOf = ({
  workout = {},
  heartRate = null,
  counts = {},
  native = {},
}: {
  workout?: object;
  heartRate?: object | null;
  counts?: object;
  native?: object;
} = {}) => {
  const merged = { ...WORKOUT, ...workout };
  return buildWorkoutImport({
    workout: merged,
    native: { ...NO_DETAILS, ...native },
    timing: resolveWorkoutTiming(merged, (native as typeof NO_DETAILS).pauses),
    heartRate,
    counts,
    platform: 'healthConnect',
    nowMs: 5,
  } as Parameters<typeof buildWorkoutImport>[0]);
};

test('every workout mapping targets a real cardio type', () => {
  Object.values({
    ...WORKOUT_TYPE_TO_CARDIO_TYPE,
    ...INDOOR_WORKOUT_CARDIO_TYPE,
  }).forEach((key) => assert.ok(cardioTypes[key], key));

  const map = (type: string, isIndoor?: boolean) =>
    mapWorkoutTypeToCardioType(type, cardioTypes, isIndoor);
  assert.equal(map('running'), 'road_run');
  assert.equal(map('running', true), 'treadmill_run');
  assert.equal(map('swimming', true), 'swimming_laps');
  assert.equal(map('yoga'), null);
  assert.equal(isStrengthWorkout('traditionalStrengthTraining'), true);
  assert.equal(isStrengthWorkout('cycling'), false);
});

test('timing: known pauses, HealthKit active time, or the whole window', () => {
  const timing = (workout?: Partial<typeof WORKOUT>, pauses?: TimeWindow[]) => {
    const { activeDurationSeconds, pausedSeconds } = resolveWorkoutTiming(
      { ...WORKOUT, ...workout },
      pauses
    );
    return [activeDurationSeconds, pausedSeconds];
  };
  assert.deepEqual(timing(), [1800, 0]);
  assert.deepEqual(timing({ durationSeconds: 1799 }), [1800, 0]);
  assert.deepEqual(timing({ durationSeconds: 1500 }), [1500, 300]);
  // Overlapping pauses count once, and only inside the workout.
  assert.deepEqual(
    timing({}, [
      { startMs: at(100), endMs: at(200) },
      { startMs: at(150), endMs: at(250) },
      { startMs: at(1750), endMs: at(9999) },
    ]),
    [1600, 200]
  );
  assert.deepEqual(clipIntervals(undefined, 0, 1), []);
});

test('steps come from the source behind the daily total, prorated', () => {
  const sample = (
    sourceId: string,
    from: number,
    to: number,
    value: number
  ) => ({
    sourceId,
    startDate: iso(from),
    endDate: iso(to),
    value,
  });
  const counts = (
    stepSamples: QuantitySamples,
    floorSamples: QuantitySamples = null
  ) => resolveWorkoutCounts(WORKOUT, { stepSamples, floorSamples });

  assert.deepEqual(
    counts([
      sample('phone', -3600, -1800, 6000),
      // Half of this record is before the workout.
      sample('phone', -600, 600, 1000),
      sample('phone', 600, 1200, 900),
      sample('watch', 0, 1800, 3000),
    ]),
    { recordedSteps: 1400, recordedStepsSource: 'phone' }
  );
  // Counted that day but not during the workout: a real zero.
  assert.equal(counts([sample('phone', -99, -9, 500)]).recordedSteps, 0);
  // Nothing readable at all: unknown.
  assert.deepEqual(counts([]), {});
  assert.deepEqual(counts(null), {});
  assert.equal(
    counts(
      [sample('phone', 0, 60, 100)],
      [sample('watch', 0, 60, 3), sample('watch', 60, 120, 2)]
    ).floorsClimbed,
    5
  );
});

test('an import fills the draft and saves with exact seconds', () => {
  const draft = applyWorkoutImport(
    { type: 'treadmill_walk', effortType: 'intensity' },
    importOf({
      workout: {
        title: 'Evening run',
        laps: [{ startMs: at(0), endMs: at(900), distanceMeters: 2500 }],
      },
      native: { pauses: [{ startMs: at(600), endMs: at(700) }] },
      heartRate: { summary: { average: 151, max: 172 }, samples: [] },
      counts: { recordedSteps: 0, recordedStepsSource: 'phone' },
    }),
    { kind: 'cardio', cardioTypes }
  );
  assert.deepEqual(draft.pendingDetails!.laps, [
    { startOffsetSeconds: 0, durationSeconds: 800, distanceMeters: 2500 },
  ]);
  assert.deepEqual(draft.pendingDetails!.pauseIntervals, [
    { pausedAt: at(600), resumedAt: at(700) },
  ]);

  const saved = sanitizeCardioDraft(draft, cardioTypes);
  assert.equal('pendingDetails' in saved!, false);
  assert.equal(saved!.type, 'road_run');
  assert.equal(saved!.date, '2026-03-10');
  assert.equal(saved!.startTime, '18:18');
  assert.equal(saved!.startedAt, START);
  assert.equal(saved!.endedAt, at(1800));
  assert.equal(saved!.activeDurationSeconds, 1700);
  assert.equal(saved!.pausedSeconds, 100);
  assert.equal(saved!.title, 'Evening run');
  assert.equal(saved!.averageHeartRate, 151);
  assert.equal(saved!.healthWorkoutId, 'w1');
  assert.deepEqual(saved!.metrics, {
    distanceMeters: 5000,
    recordedSteps: 0,
    recordedStepsSource: 'phone',
    lapsCount: 1,
  });
  assert.deepEqual(saved!.importMeta, {
    platform: 'healthConnect',
    sourceApp: 'com.watch',
    sourceLabel: 'Watch',
    rawWorkoutType: 'running',
    sourceCalories: 410,
    importedAt: 5,
  });
});

test('native details fill the gaps without inventing any', () => {
  const everyTenSeconds = (value: number): TelemetrySample[] =>
    Array.from({ length: 181 }, (_, index) => [at(index * 10), value]);
  const { metrics, details, notes } = importOf({
    workout: { distanceMeters: null },
    heartRate: {
      summary: { average: 151 },
      samples: [{ startDate: iso(3), value: 150 }],
    },
    native: {
      notes: 'Windy',
      distanceMeters: 9000,
      elevationGainMeters: 0,
      pauses: [{ startMs: at(600), endMs: at(700) }],
      laps: [{ startMs: at(0), endMs: at(300) }],
      speed: everyTenSeconds(5),
      power: everyTenSeconds(180),
      route: [
        [0, 1, 50],
        [300, 1.01, 60],
        [650, 1.5, 70],
        [900, 1.02, 80],
        [1200, 1.03, null],
      ].map(([seconds, lat, altitude]) => ({
        timeMs: at(seconds!),
        lat,
        lng: 2,
        altitude,
      })),
    },
  });
  assert.equal(notes, 'Windy');
  assert.deepEqual(metrics, {
    distanceMeters: 9000,
    elevationGainMeters: 0,
    maxSpeedMps: 5,
    avgPowerWatts: 180,
    lapsCount: 1,
  });
  // One polyline a segment; the point recorded while paused is gone.
  assert.equal(details.route!.polylines.length, 2);
  assert.equal(details.route!.bounds.maxLat, 1.03);
  assert.equal(details.telemetry!.altitudeM!.includes(70), false);
  assert.equal(details.telemetry!.hr![0], 150);

  // Elevation is only known when a record says so.
  assert.equal('elevationGainMeters' in importOf().metrics, false);
});

test('a second import leaves nothing of the first behind', () => {
  const options = { kind: 'cardio', cardioTypes };
  const first = applyWorkoutImport(
    { type: 'treadmill_walk', effortType: 'intensity', intensity: 'light' },
    importOf({
      heartRate: { summary: { average: 151, max: 172 }, samples: [] },
      counts: { recordedSteps: 4000 },
    }),
    options as Parameters<typeof applyWorkoutImport>[2]
  );
  const second = applyWorkoutImport(
    first,
    importOf({ workout: { id: 'w2', distanceMeters: null } }),
    options as Parameters<typeof applyWorkoutImport>[2]
  );
  assert.equal(second.effortType, 'intensity');
  assert.equal('averageHeartRate' in second, false);
  assert.deepEqual(second.metrics, {});

  // A typed average is the user's, so an import without one keeps it.
  const typed = applyWorkoutImport(
    {
      effortType: 'heartRate',
      averageHeartRate: 130,
      heartRateSource: 'manual',
    },
    importOf(),
    options as Parameters<typeof applyWorkoutImport>[2]
  );
  assert.equal(typed.averageHeartRate, 130);
});

test('training imports keep their type and take no cardio metrics', () => {
  const draft = applyWorkoutImport({ type: 'trainingtype_1' }, importOf(), {
    kind: 'training',
  });
  assert.equal(draft.type, 'trainingtype_1');
  assert.equal('metrics' in draft, false);
  assert.equal(draft.activeDurationSeconds, 1800);
});

test('moving an imported draft in time drops its details', () => {
  const draft = applyWorkoutImport({ type: 'road_run' }, importOf(), {
    kind: 'cardio',
    cardioTypes,
  });
  assert.ok(applySessionTimingEdit(draft, { title: 'x' }).pendingDetails);
  assert.equal(
    'pendingDetails' in applySessionTimingEdit(draft, { startTime: '09:00' }),
    false
  );
});
