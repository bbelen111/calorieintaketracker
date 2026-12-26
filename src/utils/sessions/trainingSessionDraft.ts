import { normalizeSessionHeartRate } from '../../constants/health/heartRate.js';
import {
  clearHeartRateFields,
  sanitizeSessionHeartRateDetails,
} from '../calculations/sessionHeartRate.ts';
import { getTodayDateKey } from '../data/dateKeys.ts';
import {
  getCurrentLocalTimeString,
  normalizeTimeOfDay,
} from '../formatting/time.js';
import { normalizeDateKey } from '../measurements/weight.ts';
import { sanitizeTrainingFields } from './sessionFields.ts';
import {
  getSessionActiveSeconds,
  hoursToSeconds,
  resolveSessionTiming,
} from './sessionTiming.ts';
import type {
  Intensity,
  SessionDraft,
  TrainingSession,
} from '../../types/sessions.ts';
import type { UserDataInput } from '../../types/userData.ts';

export const DEFAULT_TRAINING_INTENSITY: Intensity = 'moderate';
export const FALLBACK_TRAINING_TYPE = 'trainingtype_1';

export const defaultTrainingSession: SessionDraft<TrainingSession> & {
  activeDurationSeconds: number;
} = {
  date: '',
  type: FALLBACK_TRAINING_TYPE,
  startTime: '12:00',
  activeDurationSeconds: 7200,
  intensity: 'moderate',
  effortType: 'intensity',
  averageHeartRate: '',
};

export const getDefaultTrainingDraftForType = (
  typeKey: unknown,
  userData: NonNullable<UserDataInput> = {}
): SessionDraft<TrainingSession> => {
  const normalizedTypeKey = String(typeKey ?? '').trim();
  const selectedType =
    Object.prototype.hasOwnProperty.call(
      userData.trainingType ?? {},
      normalizedTypeKey
    ) || normalizedTypeKey === FALLBACK_TRAINING_TYPE
      ? normalizedTypeKey
      : defaultTrainingSession.type;

  return {
    ...defaultTrainingSession,
    date: getTodayDateKey(),
    startTime: getCurrentLocalTimeString(),
    type: selectedType,
    // The saved default is a preference in hours, not a session field.
    activeDurationSeconds: Number.isFinite(Number(userData.trainingDuration))
      ? hoursToSeconds(userData.trainingDuration)
      : defaultTrainingSession.activeDurationSeconds,
  };
};

export const sanitizeTrainingSession = (
  draft: SessionDraft<TrainingSession> | null | undefined
): SessionDraft<TrainingSession> | null => {
  if (!draft || typeof draft !== 'object') {
    return null;
  }

  if (getSessionActiveSeconds(draft) <= 0) {
    return null;
  }

  const effortType = draft.effortType ?? 'intensity';
  const date = normalizeDateKey(draft.date) ?? getTodayDateKey();

  const session: SessionDraft<TrainingSession> = {
    ...defaultTrainingSession,
    ...draft,
    date,
    ...resolveSessionTiming({
      ...draft,
      date,
      startTime: normalizeTimeOfDay(draft.startTime, '12:00'),
    }),
    intensity: draft.intensity ?? 'moderate',
    effortType,
  };

  if (effortType === 'heartRate') {
    const heartRate = normalizeSessionHeartRate(
      Number.parseInt(draft.averageHeartRate as string, 10)
    );

    if (heartRate == null) {
      return null;
    }

    Object.assign(session, sanitizeSessionHeartRateDetails(session));
    session.averageHeartRate = heartRate;
  } else {
    const cleared = clearHeartRateFields(session);
    Object.keys(session).forEach((key) => {
      if (!(key in cleared)) {
        delete session[key as keyof typeof session];
      }
    });
  }

  // Draft-only: the store writes the details of an import separately.
  delete session.id;
  delete session.pendingDetails;

  return sanitizeTrainingFields(session);
};
