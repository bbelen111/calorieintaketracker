import assert from 'node:assert/strict';
import test from 'node:test';

import {
  sanitizeCardioFields,
  sanitizeCardioMetrics,
  sanitizeTrainingFields,
} from '../../src/utils/sessions/sessionFields.js';

test('metrics keep recorded zeros and drop anything unusable', () => {
  assert.deepEqual(
    sanitizeCardioMetrics({
      distanceMeters: '5000',
      elevationGainMeters: 0,
      avgInclinePercent: '',
      avgPowerWatts: 0,
      recordedSteps: 0,
      recordedStepsSource: 'Watch',
      floorsClimbed: 2.5,
      madeUp: 1,
    }),
    {
      distanceMeters: 5000,
      elevationGainMeters: 0,
      recordedSteps: 0,
      recordedStepsSource: 'Watch',
    }
  );
  // The source describes the count, so it goes with it.
  assert.deepEqual(sanitizeCardioMetrics({ recordedStepsSource: 'Watch' }), {});
});

test('empty optional cardio fields are absent, not null', () => {
  assert.deepEqual(
    sanitizeCardioFields({
      type: 'road_run',
      title: '  ',
      notes: ' Easy ',
      metrics: { distanceMeters: null },
    }),
    { type: 'road_run', notes: 'Easy' }
  );
});

test('RPE sets the stored intensity, and only in intensity mode', () => {
  const at = (rpe) =>
    sanitizeTrainingFields({ rpe, intensity: 'moderate' }).intensity;
  assert.deepEqual([6, 6.5, 8.5, 9].map(at), [
    'light',
    'moderate',
    'moderate',
    'vigorous',
  ]);
  assert.deepEqual(
    sanitizeTrainingFields({
      effortType: 'heartRate',
      intensity: 'light',
      rpe: 9,
      bodyRegion: 'legs',
    }),
    { effortType: 'heartRate', intensity: 'light' }
  );
});
