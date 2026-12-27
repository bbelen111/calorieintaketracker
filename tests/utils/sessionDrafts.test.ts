import assert from 'node:assert/strict';
import test from 'node:test';

import { getTodayDateKey } from '../../src/utils/data/dateKeys.ts';
import {
  defaultCardioSession,
  getDefaultCardioSessionForType,
  sanitizeCardioDraft,
} from '../../src/utils/sessions/cardioSessionDraft.ts';
import {
  DEFAULT_TRAINING_INTENSITY,
  FALLBACK_TRAINING_TYPE,
  defaultTrainingSession,
  getDefaultTrainingDraftForType,
  sanitizeTrainingSession,
} from '../../src/utils/sessions/trainingSessionDraft.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  SessionDraft,
  TrainingSession,
  TrainingType,
} from '../../src/types/sessions.ts';

const CARDIO_TYPES = {
  treadmill_walk: { label: 'Treadmill Walk', cadence: 110, ambulatory: true },
  walking_outdoor: { label: 'Outdoor Walk', cadence: 105, ambulatory: true },
  cycling_stationary: { label: 'Stationary Bike', ambulatory: false },
} as unknown as CardioTypeCatalog;

test('getDefaultCardioSessionForType resolves valid types and falls back for unknown keys', () => {
  const today = getTodayDateKey();

  const walk = getDefaultCardioSessionForType('walking_outdoor', CARDIO_TYPES);
  assert.equal(walk.type, 'walking_outdoor');
  assert.equal(walk.date, today);
  assert.match(walk.startTime!, /^([01]\d|2[0-3]):[0-5]\d$/);
  assert.equal(walk.stepOverlapEnabled, true);
  assert.equal(
    (walk as { duration?: number }).duration,
    (defaultCardioSession as { duration?: number }).duration
  );
  assert.equal(walk.effortType, 'intensity');

  const cycling = getDefaultCardioSessionForType(
    'cycling_stationary',
    CARDIO_TYPES
  );
  assert.equal(cycling.type, 'cycling_stationary');
  assert.equal(cycling.stepOverlapEnabled, false);

  const fallback = getDefaultCardioSessionForType('unknown_type', CARDIO_TYPES);
  assert.equal(fallback.type, defaultCardioSession.type);
  assert.equal(fallback.stepOverlapEnabled, true);

  const empty = getDefaultCardioSessionForType('', CARDIO_TYPES);
  assert.equal(empty.type, defaultCardioSession.type);
});

test('sanitizeCardioDraft rejects null, invalid dates, and non-positive durations', () => {
  assert.equal(sanitizeCardioDraft(null, CARDIO_TYPES), null);
  assert.equal(
    sanitizeCardioDraft(
      { date: 'not-a-date', activeDurationSeconds: 1800 },
      CARDIO_TYPES
    ),
    null
  );
  assert.equal(
    sanitizeCardioDraft(
      { date: '', activeDurationSeconds: 1800 },
      CARDIO_TYPES
    ),
    null
  );
  assert.equal(
    sanitizeCardioDraft(
      { date: '2026-04-01', activeDurationSeconds: 0 },
      CARDIO_TYPES
    ),
    null
  );
  assert.equal(
    sanitizeCardioDraft(
      { date: '2026-04-01', duration: -15 } as SessionDraft<CardioSession>,
      CARDIO_TYPES
    ),
    null
  );
  assert.equal(
    sanitizeCardioDraft(
      { date: '2026-04-01', duration: 'abc' } as SessionDraft<CardioSession>,
      CARDIO_TYPES
    ),
    null
  );
});

test('sanitizeCardioDraft clears heart-rate fields in intensity mode and strips id', () => {
  const sanitized = sanitizeCardioDraft(
    {
      id: 'legacy-id',
      date: '2026-04-01',
      type: 'treadmill_walk',
      startTime: 'bad-time',
      activeDurationSeconds: '2700' as unknown as number,
      effortType: 'intensity',
      intensity: 'vigorous',
      averageHeartRate: 150,
      maxHeartRate: 175,
      heartRateSource: 'ble',
      heartRateCoverage: 0.9,
      heartRateZoneSeconds: [0, 100, 200, 300, 0],
      stepOverlapEnabled: false,
    },
    CARDIO_TYPES
  );

  assert.equal('id' in sanitized!, false);
  assert.equal(sanitized!.date, '2026-04-01');
  assert.equal(sanitized!.startTime, '12:00');
  assert.equal(sanitized!.activeDurationSeconds, 2700);
  assert.equal(sanitized!.intensity, 'vigorous');
  assert.equal(sanitized!.stepOverlapEnabled, false);
  assert.equal(typeof sanitized!.startedAt, 'number');
  assert.equal(typeof sanitized!.endedAt, 'number');
  assert.equal(sanitized!.endedAt! - sanitized!.startedAt!, 45 * 60 * 1000);
  for (const field of [
    'averageHeartRate',
    'maxHeartRate',
    'heartRateSource',
    'heartRateCoverage',
    'heartRateZoneSeconds',
  ]) {
    assert.equal(field in sanitized!, false, `${field} should be cleared`);
  }
});

test('sanitizeCardioDraft validates heart-rate mode and forces step overlap off for non-step types', () => {
  const base = {
    date: '2026-04-01',
    type: 'cycling_stationary',
    startTime: '08:30',
    activeDurationSeconds: 1800,
    effortType: 'heartRate',
    stepOverlapEnabled: true,
  };

  assert.equal(
    sanitizeCardioDraft(
      { ...base, averageHeartRate: 59 } as SessionDraft<CardioSession>,
      CARDIO_TYPES
    ),
    null
  );
  assert.equal(
    sanitizeCardioDraft(
      { ...base, averageHeartRate: 221 } as SessionDraft<CardioSession>,
      CARDIO_TYPES
    ),
    null
  );
  assert.equal(
    sanitizeCardioDraft(
      { ...base, averageHeartRate: '' } as SessionDraft<CardioSession>,
      CARDIO_TYPES
    ),
    null
  );

  const valid = sanitizeCardioDraft(
    {
      ...base,
      id: 42,
      averageHeartRate: '145' as number | '',
      maxHeartRate: 172,
      heartRateSource: 'healthConnect',
      heartRateCoverage: 1.5,
      heartRateZoneSeconds: [10, 20, 30, 40, 50],
    } as SessionDraft<CardioSession>,
    CARDIO_TYPES
  );

  assert.equal('id' in valid!, false);
  assert.equal(valid!.averageHeartRate, 145);
  assert.equal(valid!.maxHeartRate, 172);
  assert.equal(valid!.heartRateSource, 'healthConnect');
  // Pre-existing verbatim behavior: Object.assign keeps keys deleted by
  // sanitizeSessionHeartRateDetails on `session`.
  assert.equal(valid!.heartRateCoverage, 1.5);
  assert.deepEqual(valid!.heartRateZoneSeconds, [10, 20, 30, 40, 50]);
  assert.equal(valid!.stepOverlapEnabled, false);
});

test('getDefaultTrainingDraftForType respects custom types and duration fallback', () => {
  const today = getTodayDateKey();

  assert.equal(DEFAULT_TRAINING_INTENSITY, 'moderate');
  assert.equal(FALLBACK_TRAINING_TYPE, 'trainingtype_1');

  const fallback = getDefaultTrainingDraftForType('missing_type', {
    trainingType: { custom_push: { label: 'Push' } as TrainingType },
    trainingDuration: 'invalid' as unknown as number,
  });
  assert.equal(fallback.type, defaultTrainingSession.type);
  assert.equal(fallback.date, today);
  assert.match(fallback.startTime!, /^([01]\d|2[0-3]):[0-5]\d$/);
  assert.equal(
    fallback.activeDurationSeconds,
    defaultTrainingSession.activeDurationSeconds
  );

  const custom = getDefaultTrainingDraftForType('custom_push', {
    trainingType: { custom_push: { label: 'Push' } as TrainingType },
    trainingDuration: 1.5,
  });
  assert.equal(custom.type, 'custom_push');
  assert.equal(custom.activeDurationSeconds, 5400);

  const explicitFallback = getDefaultTrainingDraftForType(
    FALLBACK_TRAINING_TYPE,
    { trainingType: {}, trainingDuration: 1 }
  );
  assert.equal(explicitFallback.type, FALLBACK_TRAINING_TYPE);
  assert.equal(explicitFallback.activeDurationSeconds, 3600);
});

test('sanitizeTrainingSession validates duration, keeps a past date, and handles HR fields', () => {
  const today = getTodayDateKey();

  assert.equal(sanitizeTrainingSession(null), null);
  assert.equal(
    sanitizeTrainingSession('not-an-object' as SessionDraft<TrainingSession>),
    null
  );
  assert.equal(sanitizeTrainingSession({ activeDurationSeconds: 0 }), null);
  assert.equal(sanitizeTrainingSession({ activeDurationSeconds: -3600 }), null);
  assert.equal(
    sanitizeTrainingSession({
      activeDurationSeconds: 'abc' as unknown as number,
    }),
    null
  );

  const intensitySession = sanitizeTrainingSession({
    id: 't1',
    date: '2025-01-01',
    type: 'trainingtype_1',
    startTime: 'invalid',
    activeDurationSeconds: 4500,
    effortType: 'intensity',
    intensity: 'light',
    averageHeartRate: 140,
    maxHeartRate: 165,
    heartRateSource: 'ble',
  });

  assert.equal('id' in intensitySession!, false);
  assert.equal(intensitySession!.date, '2025-01-01');
  assert.equal(
    sanitizeTrainingSession({ activeDurationSeconds: 3600 })!.date,
    today
  );
  assert.equal(intensitySession!.startTime, '12:00');
  assert.equal(intensitySession!.activeDurationSeconds, 4500);
  assert.equal(intensitySession!.intensity, 'light');
  assert.equal(
    intensitySession!.endedAt! - intensitySession!.startedAt!,
    75 * 60 * 1000
  );
  assert.equal('averageHeartRate' in intensitySession!, false);
  assert.equal('maxHeartRate' in intensitySession!, false);
  assert.equal('heartRateSource' in intensitySession!, false);

  assert.equal(
    sanitizeTrainingSession({
      activeDurationSeconds: 3600,
      effortType: 'heartRate',
      averageHeartRate: 50,
    }),
    null
  );

  const newHrSession = sanitizeTrainingSession({
    id: 't2',
    activeDurationSeconds: 3600,
    effortType: 'heartRate',
    averageHeartRate: '132' as number | '',
    maxHeartRate: 160,
    heartRateSource: 'manual',
  });
  assert.equal('id' in newHrSession!, false);
  assert.equal(newHrSession!.averageHeartRate, 132);
  assert.equal(newHrSession!.maxHeartRate, 160);
});
