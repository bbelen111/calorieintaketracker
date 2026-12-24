/**
 * Rules for writing cardio / training session records (pure; Node-tested in
 * tests/utils/sessionRecord.test.js).
 */
import { hasSameSessionTiming, omitWindowMetrics } from './sessionTiming.js';

/** Set by the app, not by the forms: an edit must never lose them. */
const PROVENANCE_FIELDS = ['createdAt', 'healthWorkoutId', 'importMeta'];

/** Measurements and identity of one workout; meaningless on a template. */
const SINGLE_WORKOUT_FIELDS = [
  'id',
  'createdAt',
  'updatedAt',
  'startedAt',
  'endedAt',
  'healthWorkoutId',
  'importMeta',
  'hasDetails',
  'maxHeartRate',
  'heartRateSource',
  'heartRateCoverage',
  'heartRateZoneSeconds',
];

export const createSessionId = (prefix, nowMs = Date.now()) =>
  `${prefix}_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;

/**
 * An edited session REPLACES the stored one, so a field the user cleared stays
 * cleared. Only the record's identity and provenance carry over, plus:
 * - `hasDetails`, while the timing its laps / telemetry describe is unchanged
 * - the heart-rate pricing model of an edited heart-rate training session
 */
export const buildReplacementSession = (
  existing,
  edited,
  nowMs = Date.now()
) => {
  const next = { ...edited };
  PROVENANCE_FIELDS.forEach((field) => {
    if (next[field] == null && existing?.[field] != null) {
      next[field] = existing[field];
    }
  });
  if (hasSameSessionTiming(existing, next)) {
    if (existing?.hasDetails && next.hasDetails == null) {
      next.hasDetails = true;
    }
  } else if (next.healthWorkoutId === existing?.healthWorkoutId) {
    delete next.hasDetails;
  }
  if (
    next.effortType === 'heartRate' &&
    next.hrBurnModel == null &&
    existing?.hrBurnModel != null
  ) {
    next.hrBurnModel = existing.hrBurnModel;
  }
  return { ...next, id: existing.id, updatedAt: nowMs };
};

/** A session as a reusable favourite, without the workout it came from. */
export const toFavouriteTemplate = (session) => {
  const template = omitWindowMetrics({ ...session, pausedSeconds: 0 });
  SINGLE_WORKOUT_FIELDS.forEach((field) => {
    delete template[field];
  });
  return template;
};
