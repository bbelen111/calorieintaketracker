import { normalizeSessionHeartRate } from '../../constants/health/heartRate.js';
import {
  clearHeartRateFields,
  resolveTrainingHrBurnModel,
  sanitizeSessionHeartRateDetails,
} from '../calculations/sessionHeartRate.js';
import { getTodayDateKey } from '../data/dateKeys.js';
import {
  getCurrentLocalTimeString,
  normalizeTimeOfDay,
} from '../formatting/time.js';
import { normalizeDateKey } from '../measurements/weight.js';
import {
  getSessionActiveSeconds,
  hoursToSeconds,
  resolveSessionTiming,
} from './sessionTiming.js';

export const DEFAULT_TRAINING_INTENSITY = 'moderate';
export const FALLBACK_TRAINING_TYPE = 'trainingtype_1';

export const defaultTrainingSession = {
  date: '',
  type: FALLBACK_TRAINING_TYPE,
  startTime: '12:00',
  activeDurationSeconds: 7200,
  intensity: 'moderate',
  effortType: 'intensity',
  averageHeartRate: '',
};

export const getDefaultTrainingDraftForType = (typeKey, userData = {}) => {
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

export const sanitizeTrainingSession = (draft) => {
  if (!draft || typeof draft !== 'object') {
    return null;
  }

  if (getSessionActiveSeconds(draft) <= 0) {
    return null;
  }

  const effortType = draft.effortType ?? 'intensity';
  const date = normalizeDateKey(draft.date) ?? getTodayDateKey();

  const session = {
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
      Number.parseInt(draft.averageHeartRate, 10)
    );

    if (heartRate == null) {
      return null;
    }

    Object.assign(session, sanitizeSessionHeartRateDetails(session));
    session.averageHeartRate = heartRate;
    // New HR lifting sessions let HR pick the intensity; a session loaded for
    // editing carries its stored model, so history never switches formula.
    session.hrBurnModel = resolveTrainingHrBurnModel(draft);
  } else {
    const cleared = clearHeartRateFields(session);
    Object.keys(session).forEach((key) => {
      if (!(key in cleared)) {
        delete session[key];
      }
    });
  }

  if (session.id !== undefined) {
    delete session.id;
  }

  return session;
};
