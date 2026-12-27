/**
 * The one-line hints under the session form's fields: what each input measures
 * and what it scales (pure; Node-tested in tests/utils/sessionHints.test.js).
 * `tier` is the signal that priced the session, so an input that does not set
 * the burn says so.
 */
import {
  HRR_MODERATE_THRESHOLD,
  HRR_VIGOROUS_THRESHOLD,
} from '../calculations/heartRate.ts';
import type { Intensity } from '../../types/sessions.ts';

type SessionKind = 'cardio' | 'training';

interface HintContext {
  kind: SessionKind;
  tier: string | null;
  epocEnabled: boolean;
}

const MODERATE_PERCENT = Math.round(HRR_MODERATE_THRESHOLD * 100);
const VIGOROUS_PERCENT = Math.round(HRR_VIGOROUS_THRESHOLD * 100);

const INTENSITY_DEFINITION: Record<SessionKind, Record<Intensity, string>> = {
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

const describeEffect = (tier: string | null, epocEnabled: boolean) => {
  if (tier === 'power' || tier === 'distance') {
    return epocEnabled
      ? `Affects EPOC only; burn is set by ${tier}.`
      : `No effect; burn is set by ${tier}.`;
  }
  return epocEnabled ? 'Scales burn and EPOC.' : 'Scales burn.';
};

/** One line for start and duration together. */
export const describeTimeHint = (epocEnabled: boolean): string =>
  epocEnabled
    ? 'Start sets EPOC carryover; duration scales burn and EPOC.'
    : 'Duration scales burn.';

export const EFFORT_TYPE_HINT =
  'Measured heart rate is more precise than an intensity level.';

/** @param {{ kind: 'cardio'|'training', intensity: string, tier: string|null, epocEnabled: boolean }} params */
export const describeIntensityHint = ({
  kind,
  intensity,
  tier,
  epocEnabled,
}: HintContext & { intensity: Intensity }): string => {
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
}: HintContext & { hasHeartRate: boolean }): string => {
  const definition =
    kind === 'training'
      ? 'Session average, including rest periods.'
      : 'Session average, not peak.';
  // Without a reading, `tier` is only what prices the session in its place.
  return `${definition} ${describeEffect(hasHeartRate ? tier : null, epocEnabled)}`;
};
