import assert from 'node:assert/strict';
import test from 'node:test';

import { getTodayDateKey } from '../../src/utils/data/dateKeys.js';
import {
  createDefaultPhaseDraft,
  parseNullablePhaseNumber,
} from '../../src/utils/phases/phaseDraft.js';

test('createDefaultPhaseDraft returns the expected default shape with today startDate', () => {
  assert.deepEqual(createDefaultPhaseDraft(), {
    name: '',
    creationMode: 'goal',
    startDate: getTodayDateKey(),
    endDate: '',
    goalType: 'maintenance',
    targetWeight: '',
    targetBodyFat: '',
  });
});

test('parseNullablePhaseNumber parses finite values and returns null for empty or invalid input', () => {
  assert.equal(parseNullablePhaseNumber(null), null);
  assert.equal(parseNullablePhaseNumber(undefined), null);
  assert.equal(parseNullablePhaseNumber(''), null);
  assert.equal(parseNullablePhaseNumber('   '), null);
  assert.equal(parseNullablePhaseNumber('abc'), null);
  assert.equal(parseNullablePhaseNumber(Infinity), null);
  assert.equal(parseNullablePhaseNumber(-Infinity), null);
  assert.equal(parseNullablePhaseNumber(NaN), null);
  assert.equal(parseNullablePhaseNumber('72.5'), 72.5);
  assert.equal(parseNullablePhaseNumber(' 0 '), 0);
  assert.equal(parseNullablePhaseNumber(18.2), 18.2);
  assert.equal(parseNullablePhaseNumber(0), 0);
});
