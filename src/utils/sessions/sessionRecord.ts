/**
 * Rules for writing cardio / training session records (pure; Node-tested in
 * tests/utils/sessionRecord.test.ts).
 */
import { hasSameSessionTiming, omitWindowMetrics } from './sessionTiming.ts';
import type { AnySessionFields, SessionDraft } from '../../types/sessions.ts';

/** Set by the app, not by the forms: an edit must never lose them. */
const PROVENANCE_FIELDS = [
  'createdAt',
  'healthWorkoutId',
  'importMeta',
] as const;

/** Measurements and identity of one workout; meaningless on a template. */
const SINGLE_WORKOUT_FIELDS: (keyof SessionDraft)[] = [
  'id',
  'createdAt',
  'updatedAt',
  'startedAt',
  'endedAt',
  'healthWorkoutId',
  'importMeta',
  'hasDetails',
  'pendingDetails',
  'stepOverlapMode',
  'manualSteps',
  'maxHeartRate',
  'heartRateSource',
  'heartRateCoverage',
  'heartRateZoneSeconds',
];

export const createSessionId = (prefix: string, nowMs = Date.now()): string =>
  `${prefix}_${nowMs}_${globalThis.crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`;

/**
 * An edited session REPLACES the stored one, so a field the user cleared stays
 * cleared. Only the record's identity and provenance carry over, plus
 * `hasDetails` while it is the same workout with the timing its laps and
 * telemetry describe.
 */
export const buildReplacementSession = <S extends AnySessionFields>(
  existing: S,
  edited: Partial<S>,
  nowMs = Date.now()
): S => {
  const next = { ...edited };
  PROVENANCE_FIELDS.forEach((field) => {
    if (next[field] == null && existing?.[field] != null) {
      Object.assign(next, { [field]: existing[field] });
    }
  });
  if (
    existing?.hasDetails &&
    next.healthWorkoutId === existing.healthWorkoutId &&
    hasSameSessionTiming(existing, next)
  ) {
    next.hasDetails = true;
  } else {
    delete next.hasDetails;
  }
  return { ...next, id: existing.id, updatedAt: nowMs } as S;
};

/** A session as a reusable favourite, without the workout it came from. */
export const toFavouriteTemplate = <S extends SessionDraft>(session: S): S => {
  const template = omitWindowMetrics({ ...session, pausedSeconds: 0 });
  SINGLE_WORKOUT_FIELDS.forEach((field) => {
    delete template[field];
  });
  return template;
};
