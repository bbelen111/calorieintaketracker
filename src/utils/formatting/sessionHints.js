/**
 * The one-line hints under the session form's fields: what each input measures
 * and what it scales (pure; Node-tested in tests/utils/sessionHints.test.js).
 * `tier` is the signal that priced the session, so an input that does not set
 * the burn says so.
 */
import {
  HRR_MODERATE_THRESHOLD,
  HRR_VIGOROUS_THRESHOLD,
} from '../calculations/heartRate.js';

const MODERATE_PERCENT = Math.round(HRR_MODERATE_THRESHOLD * 100);
const VIGOROUS_PERCENT = Math.round(HRR_VIGOROUS_THRESHOLD * 100);

const INTENSITY_DEFINITION = {
  cardio: {
    light: `Under ${MODERATE_PERCENT}% heart rate reserve.`,
    moderate: `${MODERATE_PERCENT}–${VIGOROUS_PERCENT - 1}% heart rate reserve.`,
    vigorous: `${VIGOROUS_PERCENT}% heart rate reserve or higher.`,
  },
  training: {
    light: '4 or more reps in reserve per set.',
    moderate: '2–3 reps in reserve per set.',
    vigorous: '0–1 reps in reserve per set.',
  },
};

const describeEffect = (tier, epocEnabled) => {
  if (tier === 'power' || tier === 'distance') {
    return epocEnabled
      ? `Affects EPOC only; burn is set by ${tier}.`
      : `No effect; burn is set by ${tier}.`;
  }
  return epocEnabled ? 'Scales burn and EPOC.' : 'Scales burn.';
};

export const describeStartHint = (epocEnabled) =>
  epocEnabled
    ? 'Determines EPOC carryover into the next day.'
    : 'Session start time.';

export const describeDurationHint = (epocEnabled) =>
  epocEnabled ? 'Scales burn and EPOC. No EPOC under 10 min.' : 'Scales burn.';

export const EFFORT_TYPE_HINT =
  'Measured heart rate is more precise than an intensity level.';

/** @param {{ kind: 'cardio'|'training', intensity: string, tier: string|null, epocEnabled: boolean }} params */
export const describeIntensityHint = ({
  kind,
  intensity,
  tier,
  epocEnabled,
}) => {
  if (tier === 'rpe') {
    return 'Set by RPE.';
  }
  const definitions = INTENSITY_DEFINITION[kind];
  return `${definitions[intensity] ?? definitions.moderate} ${describeEffect(tier, epocEnabled)}`;
};

/** @param {{ kind: 'cardio'|'training', hasHeartRate: boolean, tier: string|null, epocEnabled: boolean }} params */
export const describeHeartRateHint = ({
  kind,
  hasHeartRate,
  tier,
  epocEnabled,
}) => {
  const definition =
    kind === 'training'
      ? 'Session average, including rest periods.'
      : 'Session average, not peak.';
  // Without a reading, `tier` is only what prices the session in its place.
  return `${definition} ${describeEffect(hasHeartRate ? tier : null, epocEnabled)}`;
};
