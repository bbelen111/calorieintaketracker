import assert from 'node:assert/strict';
import test from 'node:test';
import { cardioTypes } from '../../../src/constants/cardio/cardioTypes.ts';
import { toKnownWorkoutCandidate } from '../../../src/utils/imports/workoutCandidate.ts';
import type { HealthWorkout } from '../../../src/utils/sessions/workoutImport.ts';

const START = new Date(2026, 5, 10, 23, 40).getTime();

const candidate = (workout: Partial<HealthWorkout>) =>
  toKnownWorkoutCandidate(
    {
      id: 'w1',
      workoutType: 'running',
      startMs: START,
      endMs: START + 40 * 60_000,
      durationSeconds: 2400,
      ...workout,
    },
    cardioTypes
  );

test('a workout keeps its id, its starting day and a matching type', () => {
  const { key, kind, date, startMs, type, draft } = candidate({});
  assert.deepEqual(
    [key, kind, date, startMs, type],
    ['w1', 'cardio', '2026-06-10', START, 'road_run']
  );
  assert.equal(draft.healthWorkoutId, 'w1');
  assert.equal(draft.activeDurationSeconds, 2400);
});

test('an activity without an honest match has no type', () => {
  const golf = candidate({ workoutType: 'golf' });
  assert.equal(golf.kind, 'cardio');
  assert.equal(golf.type, null);
  assert.ok(golf.label);
});

test('a strength workout is training, and the user names the split', () => {
  const lift = candidate({ workoutType: 'strengthTraining' });
  assert.equal(lift.kind, 'training');
  assert.equal(lift.type, null);
});

test('without heart rate no average is invented', () => {
  const { draft } = candidate({});
  assert.ok(draft.averageHeartRate == null || draft.averageHeartRate === '');
  assert.notEqual(draft.effortType, 'heartRate');
});
