import test from 'node:test';
import assert from 'node:assert/strict';

import {
  describeCardioTier,
  describeTrainingTier,
} from '../../src/utils/formatting/burnTier.ts';

type CardioPricing = Parameters<typeof describeCardioTier>[0];
type TrainingPricing = Parameters<typeof describeTrainingTier>[0];

test('each cardio tier is named, and a flat distance says it is assumed', () => {
  const cardio = (tier: string | null, inputs: object = {}) =>
    describeCardioTier({ tier, inputs } as CardioPricing);
  assert.equal(cardio('power'), 'Based on power');
  assert.equal(
    cardio('distance', { climbKnown: true }),
    'Based on distance and climb'
  );
  assert.equal(
    cardio('distance', { climbKnown: false }),
    'Based on distance, assumed flat'
  );
  assert.equal(cardio('heartRate'), 'Based on heart rate');
  assert.equal(cardio('met'), 'Based on intensity');
  assert.equal(cardio(null), 'Not enough data to estimate');
});

test('each training tier is named', () => {
  const training = (tier: string | null, inputs: object = {}) =>
    describeTrainingTier({ tier, inputs } as TrainingPricing);
  assert.equal(training('heartRate'), 'Based on heart rate');
  assert.equal(training('rpe', { rpe: 8.5 }), 'Based on RPE 8.5');
  assert.equal(training('intensity'), 'Based on intensity');
  assert.equal(training(null), 'Not enough data to estimate');
});
