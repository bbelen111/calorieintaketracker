import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildReplacementSession,
  createSessionId,
  toFavouriteTemplate,
} from '../../src/utils/sessions/sessionRecord.ts';
import type { AnySessionFields } from '../../src/types/sessions.ts';

const EXISTING = {
  id: 'crd_1',
  createdAt: 100,
  date: '2026-04-10',
  startTime: '18:18',
  activeDurationSeconds: 1800,
  pausedSeconds: 300,
  type: 'treadmill_walk',
  effortType: 'intensity',
  title: 'Evening walk',
  metrics: { distanceMeters: 2500 },
  healthWorkoutId: 'hc-1',
  importMeta: { platform: 'healthConnect' },
  hasDetails: true,
} as AnySessionFields;

const editOf = (
  changes: Record<string, unknown> = {},
  removed: string[] = []
) => {
  const draft: Record<string, unknown> = { ...EXISTING, ...changes };
  ['id', 'createdAt', 'healthWorkoutId', 'importMeta', 'hasDetails']
    .concat(removed)
    .forEach((key) => delete draft[key]);
  return draft;
};

test('ids are unique within a millisecond and carry their type', () => {
  assert.notEqual(createSessionId('crd', 5), createSessionId('crd', 5));
  assert.match(createSessionId('trn', 5), /^trn_5_\w+$/);
});

test('cleared fields stay cleared; identity and provenance survive', () => {
  const next = buildReplacementSession(
    EXISTING,
    editOf({}, ['title', 'metrics']),
    200
  );
  assert.equal('title' in next, false);
  assert.equal('metrics' in next, false);
  assert.equal(next.id, 'crd_1');
  assert.equal(next.createdAt, 100);
  assert.equal(next.updatedAt, 200);
  assert.equal(next.healthWorkoutId, 'hc-1');
  assert.deepEqual(next.importMeta, { platform: 'healthConnect' });
});

test('details stay linked only while the timing is unchanged', () => {
  assert.equal(
    buildReplacementSession(EXISTING, editOf({ title: 'New' })).hasDetails,
    true
  );
  assert.equal(
    'hasDetails' in
      buildReplacementSession(EXISTING, {
        ...editOf({ activeDurationSeconds: 2400 }),
        hasDetails: true,
      }),
    false
  );
  // Another workout's import replaces them, even at the same time.
  assert.equal(
    'hasDetails' in
      buildReplacementSession(EXISTING, {
        ...editOf(),
        healthWorkoutId: 'hc-2',
      }),
    false
  );
});

test('a favourite keeps the plan, not the workout it came from', () => {
  const template = toFavouriteTemplate({
    ...EXISTING,
    startedAt: 1,
    endedAt: 2,
    updatedAt: 3,
    effortType: 'heartRate',
    averageHeartRate: 140,
    maxHeartRate: 171,
    stepOverlapMode: 'manual',
    manualSteps: 3100,
    metrics: {
      distanceMeters: 2500,
      recordedSteps: 3000,
      recordedStepsSource: 'watch',
      floorsClimbed: 4,
    },
  });
  assert.deepEqual(template, {
    date: '2026-04-10',
    startTime: '18:18',
    activeDurationSeconds: 1800,
    pausedSeconds: 0,
    type: 'treadmill_walk',
    effortType: 'heartRate',
    averageHeartRate: 140,
    title: 'Evening walk',
    metrics: { distanceMeters: 2500 },
  });
});
