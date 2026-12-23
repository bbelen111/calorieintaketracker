import assert from 'node:assert/strict';
import test from 'node:test';

import { clampBodyFat } from '../../src/utils/measurements/bodyFat.js';
import {
  buildAddMetricDraft,
  buildEditMetricDraft,
  hasDatedMetricConflict,
  validateDatedMetricSave,
} from '../../src/utils/measurements/datedMetricEntry.js';
import { clampWeight } from '../../src/utils/measurements/weight.js';

test('hasDatedMetricConflict detects collisions and ignores originalDateKey during edit', () => {
  const entries = [
    { date: '2026-04-01', weight: 75 },
    { date: '2026-04-02', weight: 74.5 },
    { date: null, weight: 74 },
  ];

  assert.equal(hasDatedMetricConflict(null, '2026-04-01'), false);
  assert.equal(hasDatedMetricConflict(entries, '2026-04-03'), false);
  assert.equal(hasDatedMetricConflict(entries, '2026-04-01'), true);
  assert.equal(
    hasDatedMetricConflict(entries, '2026-04-01', '2026-04-01'),
    false
  );
  assert.equal(
    hasDatedMetricConflict(entries, '2026-04-02', '2026-04-01'),
    true
  );
});

test('buildAddMetricDraft picks prefill date or today and clamps fallback value', () => {
  assert.deepEqual(
    buildAddMetricDraft({
      prefillDate: '2026-04-05',
      todayDateKey: '2026-04-10',
      clampValue: clampWeight,
      fallbackValue: 250,
      defaultValue: 75,
    }),
    { date: '2026-04-05', value: 210 }
  );

  assert.deepEqual(
    buildAddMetricDraft({
      prefillDate: '',
      todayDateKey: '2026-04-10',
      clampValue: clampBodyFat,
      fallbackValue: undefined,
      defaultValue: 18,
    }),
    { date: '2026-04-10', value: 18 }
  );
});

test('buildEditMetricDraft validates entry/date and locks today entries only', () => {
  assert.equal(
    buildEditMetricDraft({
      entry: null,
      valueKey: 'weight',
      todayDateKey: '2026-04-10',
      clampValue: clampWeight,
      defaultValue: 75,
    }),
    null
  );
  assert.equal(
    buildEditMetricDraft({
      entry: { date: 'bad-date', weight: 75 },
      valueKey: 'weight',
      todayDateKey: '2026-04-10',
      clampValue: clampWeight,
      defaultValue: 75,
    }),
    null
  );

  assert.deepEqual(
    buildEditMetricDraft({
      entry: { date: '2026-04-10', weight: 76.25 },
      valueKey: 'weight',
      todayDateKey: '2026-04-10',
      clampValue: clampWeight,
      defaultValue: 75,
    }),
    {
      date: '2026-04-10',
      value: 76.25,
      originalDate: '2026-04-10',
      isDateLocked: true,
    }
  );

  assert.deepEqual(
    buildEditMetricDraft({
      entry: { date: '2026-04-08', bodyFat: 'invalid' },
      valueKey: 'bodyFat',
      todayDateKey: '2026-04-10',
      clampValue: clampBodyFat,
      defaultValue: 18,
    }),
    {
      date: '2026-04-08',
      value: 18,
      originalDate: '2026-04-08',
      isDateLocked: false,
    }
  );
});

test('validateDatedMetricSave prefers finite nextValue and returns exact error messages', () => {
  assert.deepEqual(
    validateDatedMetricSave({
      date: 'invalid',
      value: 75,
      clampValue: clampWeight,
      invalidDateError: 'Select a valid date.',
      invalidValueError: 'Select a valid weight.',
    }),
    { ok: false, error: 'Select a valid date.' }
  );

  assert.deepEqual(
    validateDatedMetricSave({
      date: '2026-04-10',
      value: NaN,
      nextValue: undefined,
      clampValue: clampBodyFat,
      invalidDateError: 'Select a valid date.',
      invalidValueError: 'Select a valid body fat percentage.',
    }),
    { ok: false, error: 'Select a valid body fat percentage.' }
  );

  assert.deepEqual(
    validateDatedMetricSave({
      date: '2026-04-10',
      value: 75,
      nextValue: 72.34,
      clampValue: clampWeight,
    }),
    { ok: true, date: '2026-04-10', value: 72.34 }
  );

  assert.deepEqual(
    validateDatedMetricSave({
      date: '2026-04-10',
      value: 16.4,
      nextValue: undefined,
      clampValue: clampBodyFat,
    }),
    { ok: true, date: '2026-04-10', value: 16.4 }
  );
});
