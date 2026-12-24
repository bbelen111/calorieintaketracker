import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clearManualSteps,
  dropRecordedSteps,
  setManualSteps,
  setSessionMetric,
} from '../../src/utils/sessions/sessionEdits.js';
import {
  getSuspiciousStepCount,
  resolveSessionSteps,
} from '../../src/utils/calculations/steps.js';
import {
  describeCardioTier,
  describeTrainingTier,
} from '../../src/utils/formatting/burnTier.js';
import {
  resolveCardioPricing,
  resolveTrainingPricing,
} from '../../src/utils/calculations/calculations.js';
import { cardioTypes } from '../../src/constants/cardio/cardioTypes.js';

const USER = { weight: 75, age: 30, height: 175, gender: 'male' };

const session = (overrides = {}) => ({
  type: 'road_run',
  date: '2026-03-10',
  effortType: 'intensity',
  intensity: 'moderate',
  activeDurationSeconds: 1800,
  ...overrides,
});

test('a typed incline replaces the recorded climb; other edits keep it', () => {
  const imported = session({
    metrics: { distanceMeters: 5000, elevationGainMeters: 80 },
  });
  assert.deepEqual(setSessionMetric(imported, 'distanceMeters', 6000).metrics, {
    distanceMeters: 6000,
    elevationGainMeters: 80,
  });
  assert.deepEqual(setSessionMetric(imported, 'avgInclinePercent', 0).metrics, {
    distanceMeters: 5000,
    avgInclinePercent: 0,
  });
  assert.deepEqual(
    setSessionMetric(imported, 'avgInclinePercent', null).metrics,
    { distanceMeters: 5000, elevationGainMeters: 80 }
  );
  assert.equal(imported.metrics.elevationGainMeters, 80);
});

test('manual, recorded and estimated steps take over from each other', () => {
  const recorded = session({
    metrics: { recordedSteps: 0, recordedStepsSource: 'phone' },
  });
  const source = (draft) => resolveSessionSteps(draft, cardioTypes, USER);

  assert.deepEqual(source(setManualSteps(recorded, 4000)), {
    steps: 4000,
    source: 'manual',
  });
  // An empty manual field is not a count of zero
  assert.equal(source(setManualSteps(recorded, null)).source, 'recorded');
  assert.equal(
    source(clearManualSteps(setManualSteps(recorded, 4000))).source,
    'recorded'
  );
  const estimated = dropRecordedSteps(recorded);
  assert.deepEqual(estimated.metrics, {});
  assert.equal(source(estimated).source, 'estimate');
});

test('only a recorded walk or run count far below the estimate is suspicious', () => {
  const estimate = resolveSessionSteps(session(), cardioTypes, USER).steps;
  const check = (recordedSteps, overrides = {}) =>
    getSuspiciousStepCount(
      session({ metrics: { recordedSteps }, ...overrides }),
      cardioTypes,
      USER
    );

  assert.deepEqual(check(0), { recordedSteps: 0, estimatedSteps: estimate });
  assert.ok(check(Math.floor(estimate * 0.29)));
  assert.equal(check(Math.ceil(estimate * 0.3)), null);
  assert.equal(getSuspiciousStepCount(session(), cardioTypes, USER), null);
  assert.equal(check(0, { stepOverlapMode: 'manual', manualSteps: 10 }), null);
  assert.equal(check(0, { type: 'bike_outdoor' }), null);
});

test('the estimate names the signal that priced it', () => {
  const cardio = (overrides) =>
    describeCardioTier(
      resolveCardioPricing(session(overrides), USER, cardioTypes)
    );
  assert.equal(cardio(), 'Based on intensity');
  assert.equal(
    cardio({ metrics: { distanceMeters: 5000 } }),
    'Based on distance, assumed flat'
  );
  assert.equal(
    cardio({ metrics: { distanceMeters: 5000, avgInclinePercent: 0 } }),
    'Based on distance and climb'
  );
  assert.equal(
    cardio({ effortType: 'heartRate', averageHeartRate: 150 }),
    'Based on heart rate'
  );
  assert.equal(
    cardio({ type: 'bike_outdoor', metrics: { avgPowerWatts: 200 } }),
    'Based on power'
  );
  assert.equal(
    cardio({ effortType: 'heartRate' }),
    'Not enough data to estimate'
  );

  const training = (overrides) =>
    describeTrainingTier(
      resolveTrainingPricing(session({ type: 'lift', ...overrides }), USER, {
        lift: { caloriesPerHour: 220 },
      })
    );
  assert.equal(training(), 'Based on intensity');
  assert.equal(training({ rpe: 8.5 }), 'Based on RPE 8.5');
});
