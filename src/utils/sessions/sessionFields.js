/**
 * Save-time validation of the optional session fields (pure; Node-tested in
 * tests/utils/sessionFields.test.js). Unusable values are dropped, never
 * clamped, and an unknown field is absent rather than null.
 */
import {
  getBodyRegion,
  getRpeIntensity,
  normalizeRpe,
} from '../../constants/activity/trainingEffort.js';

const MAX_TITLE_LENGTH = 80;
const MAX_NOTES_LENGTH = 1000;

const positive = { min: Number.MIN_VALUE };
const atLeastZero = { min: 0 };
const count = { min: 0, whole: true };

/** Every key `cardioSession.metrics` may hold, with its accepted range. */
const METRIC_RULES = {
  distanceMeters: positive,
  avgSpeedMps: positive,
  maxSpeedMps: positive,
  // Cumulative ascent. 0 means "recorded as flat"; absent means "unknown".
  elevationGainMeters: atLeastZero,
  elevationLossMeters: atLeastZero,
  avgInclinePercent: { min: 0, max: 50 },
  avgPowerWatts: { min: Number.MIN_VALUE, max: 2000 },
  avgCadenceSpm: positive,
  recordedSteps: count,
  floorsClimbed: count,
  lapsCount: count,
};

const isAccepted = (value, { min, max = Infinity, whole = false }) =>
  Number.isFinite(value) &&
  value >= min &&
  value <= max &&
  (!whole || Number.isInteger(value));

export const sanitizeCardioMetrics = (metrics) => {
  const next = {};
  Object.entries(METRIC_RULES).forEach(([key, rule]) => {
    const raw = metrics?.[key];
    const value = raw == null || raw === '' ? NaN : Number(raw);
    if (isAccepted(value, rule)) {
      next[key] = value;
    }
  });
  if (
    next.recordedSteps != null &&
    typeof metrics.recordedStepsSource === 'string'
  ) {
    next.recordedStepsSource = metrics.recordedStepsSource;
  }
  return next;
};

const assignText = (session, field, maxLength) => {
  const text = String(session[field] ?? '')
    .trim()
    .slice(0, maxLength);
  if (text) {
    session[field] = text;
  } else {
    delete session[field];
  }
};

const withSessionText = (session) => {
  const next = { ...session };
  assignText(next, 'title', MAX_TITLE_LENGTH);
  assignText(next, 'notes', MAX_NOTES_LENGTH);
  return next;
};

export const sanitizeCardioFields = (session) => {
  const next = withSessionText(session);
  const metrics = sanitizeCardioMetrics(session.metrics);
  if (Object.keys(metrics).length > 0) {
    next.metrics = metrics;
  } else {
    delete next.metrics;
  }
  return next;
};

/**
 * RPE belongs to intensity effort only, and decides the stored `intensity` so
 * EPOC, the ledger, the calendar and notifications never read a stale level.
 */
export const sanitizeTrainingFields = (session) => {
  const next = withSessionText(session);
  const rpe =
    session.effortType === 'heartRate' ? null : normalizeRpe(session.rpe);
  if (rpe == null) {
    delete next.rpe;
  } else {
    next.rpe = rpe;
    next.intensity = getRpeIntensity(rpe);
  }
  if (!getBodyRegion(session.bodyRegion)) {
    delete next.bodyRegion;
  }
  return next;
};
