import assert from 'node:assert/strict';
import test from 'node:test';

import { cardioTypes } from '../../src/constants/cardio/cardioTypes.ts';
import {
  resolveCardioPricing,
  resolveTrainingPricing,
} from '../../src/utils/calculations/calculations.ts';
import type { AnySessionFields } from '../../src/types/sessions.ts';
import type { UserData } from '../../src/types/userData.ts';
import type { Loose } from '../../src/tests/types.ts';

// Expected calories are worked out by hand, not read back from the code.
// This user's BMR is 1,699 kcal/day = 1.1799 kcal/min.
const USER: Loose<UserData> = {
  age: 30,
  weight: 75,
  height: 175,
  gender: 'male',
};
const HOUR = 3600;

const cardio = (session: Loose<AnySessionFields>, user = USER) =>
  resolveCardioPricing(
    {
      activeDurationSeconds: HOUR,
      date: '2026-03-10',
      ...session,
    } as AnySessionFields,
    user as UserData,
    cardioTypes
  );
const expectPrice = (
  result: { tier: string | null; calories: number },
  tier: string | null,
  calories: number
) => assert.deepEqual([result.tier, result.calories], [tier, calories]);

test('MET sessions are net of the resting 1.0', () => {
  expectPrice(
    cardio({ type: 'treadmill_walk', activeDurationSeconds: 1800 }),
    'met',
    113 // (4 - 1) x 75 x 0.5
  );
});

test('power prices cycling and ergs at their own efficiency', () => {
  const metrics = { avgPowerWatts: 200, distanceMeters: 30000 };
  expectPrice(cardio({ type: 'bike_outdoor', metrics }), 'power', 717);
  expectPrice(cardio({ type: 'rowing', metrics }), 'power', 860);
  // Running power is not mechanical work, so it is ignored.
  expectPrice(
    cardio({ type: 'road_run', metrics: { avgPowerWatts: 200 } }),
    'met',
    585 // 7.8 x 75
  );
});

const heartRate = { effortType: 'heartRate', averageHeartRate: 150 };

test('distance outranks heart rate only when the climb is known', () => {
  const run = { type: 'road_run', activeDurationSeconds: 3000 };
  const metrics = { distanceMeters: 10000 };

  // (14.4596 gross - 1.1799 resting) x 50 min
  expectPrice(cardio({ ...run, ...heartRate, metrics }), 'heartRate', 664);
  expectPrice(
    cardio({
      ...run,
      ...heartRate,
      metrics: { ...metrics, elevationGainMeters: 0 },
    }),
    'distance',
    750
  );
  expectPrice(
    cardio({
      ...run,
      ...heartRate,
      metrics: { ...metrics, avgInclinePercent: 1 },
    }),
    'distance',
    784 // + 100 m x 0.0045 x 75
  );
  // Without heart rate the same distance is assumed flat, and says so.
  const flat = cardio({ ...run, metrics });
  expectPrice(flat, 'distance', 750);
  assert.ok(flat.tier === 'distance');
  assert.equal(flat.inputs.climbKnown, false);
});

test('walking distance uses the step pace cost plus the climb', () => {
  const metrics = { distanceMeters: 5800 };
  expectPrice(
    cardio({
      type: 'treadmill_walk',
      metrics: { ...metrics, avgInclinePercent: 0 },
    }),
    'distance',
    270 // 5.8 km x 0.62 x 75
  );
  expectPrice(
    cardio({
      type: 'treadmill_walk',
      metrics: { ...metrics, avgInclinePercent: 5 },
    }),
    'distance',
    465 // + 290 m x 0.009 x 75
  );
});

test('distance is ignored where it would mislead', () => {
  // An incline walk with no recorded incline is never priced as flat.
  assert.equal(
    cardio({
      type: 'treadmill_incline_walk',
      metrics: { distanceMeters: 5000 },
    }).tier,
    'met'
  );
  // Step-based, but not walking or running.
  expectPrice(
    cardio({
      type: 'inline_skating',
      metrics: { distanceMeters: 15000, elevationGainMeters: 0 },
    }),
    'met',
    488
  );
  // 40 km in an hour on foot is a bad reading.
  assert.equal(
    cardio({
      type: 'road_run',
      metrics: { distanceMeters: 40000, elevationGainMeters: 0 },
    }).tier,
    'met'
  );
});

test('a heart-rate session without a usable reading prices at 0', () => {
  expectPrice(
    cardio({
      type: 'road_run',
      effortType: 'heartRate',
      averageHeartRate: 300,
    }),
    null,
    0
  );
});

const TYPES = { lift: { label: 'Lift', caloriesPerHour: 220 } };
const training = (session: Loose<AnySessionFields>, user = USER) =>
  resolveTrainingPricing(
    {
      type: 'lift',
      activeDurationSeconds: HOUR,
      date: '2026-03-10',
      ...session,
    } as AnySessionFields,
    user as UserData,
    TYPES
  );

test('training scales the 75 kg rate by body size', () => {
  expectPrice(training({}), 'intensity', 220);
  expectPrice(training({}, { ...USER, weight: 90 }), 'intensity', 264);
  expectPrice(training({}, { ...USER, weight: 200 }), 'intensity', 396);
  // 80 kg at 20% body fat = 64 kg lean; 64 / 62 x 220
  const lean = {
    ...USER,
    weight: 80,
    bodyFatTrackingEnabled: true,
    bodyFatEntries: [{ date: '2026-03-01', bodyFat: 20 }],
  };
  expectPrice(training({}, lean), 'intensity', 227);
  expectPrice(
    training({}, { ...lean, bodyFatTrackingEnabled: false }),
    'intensity',
    235
  );
});

test('RPE refines intensity in half steps and never exceeds vigorous', () => {
  const at = (rpe: number) => training({ rpe, intensity: 'light' }).calories;
  assert.deepEqual(
    [1, 4, 5, 7, 7.5, 8, 9, 10].map(at),
    [143, 143, 165, 209, 220, 231, 253, 275]
  );
  assert.equal(training({ intensity: 'vigorous' }).calories, 275);
  // Not a half step: fall back to the picked intensity.
  expectPrice(training({ rpe: 7.3, intensity: 'light' }), 'intensity', 165);
});

test('body region is an optional last multiplier', () => {
  assert.deepEqual(
    ['lower', 'full_body', 'upper', 'arms_core', 'unknown', undefined].map(
      (bodyRegion) => training({ bodyRegion }).calories
    ),
    [253, 238, 209, 176, 220, 220]
  );
});

test('heart-rate lifting is a smooth multiplier, with or without zones', () => {
  const session = { effortType: 'heartRate', averageHeartRate: 140, rpe: 10 };
  // 140 / 187 max -> 0.88 + 1.85 x 0.1087
  const max = training(session);
  expectPrice(max, 'heartRate', 238);
  assert.ok(max.tier === 'heartRate');
  assert.equal(max.inputs.heartRateModel, 'max');
  // (140 - 60) / (187 - 60) -> 0.4 + 1.2 x 0.6299
  const zones = training(session, {
    ...USER,
    heartRateEntries: ['08', '09', '10'].map((day) => ({
      date: `2026-03-${day}`,
      restingHr: 60,
    })),
  });
  expectPrice(zones, 'heartRate', 254);
  assert.ok(zones.tier === 'heartRate');
  assert.equal(zones.inputs.heartRateModel, 'hrr');
  expectPrice(training({ ...session, averageHeartRate: 300 }), null, 0);
});
