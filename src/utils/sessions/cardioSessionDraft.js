import { normalizeSessionHeartRate } from '../../constants/health/heartRate.js';
import {
  clearHeartRateFields,
  sanitizeSessionHeartRateDetails,
} from '../calculations/sessionHeartRate.js';
import { isStepBasedCardioType } from '../calculations/steps.js';
import { getTodayDateKey } from '../data/dateKeys.js';
import {
  getCurrentLocalTimeString,
  normalizeTimeOfDay,
} from '../formatting/time.js';
import { normalizeDateKey } from '../measurements/weight.js';
import { sanitizeCardioFields } from './sessionFields.js';
import {
  getSessionActiveSeconds,
  resolveSessionTiming,
} from './sessionTiming.js';

export const defaultCardioSession = {
  date: '',
  type: 'treadmill_walk',
  startTime: '12:00',
  activeDurationSeconds: 1800,
  intensity: 'moderate',
  effortType: 'intensity',
  averageHeartRate: '',
  stepOverlapEnabled: true,
};

export const getDefaultCardioSessionForType = (typeKey, cardioTypes = {}) => {
  const normalizedTypeKey = String(typeKey ?? '').trim();
  const resolvedType = cardioTypes?.[normalizedTypeKey]
    ? normalizedTypeKey
    : defaultCardioSession.type;

  return {
    ...defaultCardioSession,
    date: getTodayDateKey(),
    startTime: getCurrentLocalTimeString(),
    type: resolvedType,
    stepOverlapEnabled: isStepBasedCardioType(
      resolvedType,
      cardioTypes?.[resolvedType]
    )
      ? true
      : false,
  };
};

export const sanitizeCardioDraft = (draft, cardioTypes = {}) => {
  if (!draft) {
    return null;
  }

  const normalizedDate = normalizeDateKey(draft.date);
  if (!normalizedDate) {
    return null;
  }

  if (getSessionActiveSeconds(draft) <= 0) {
    return null;
  }

  const effortType = draft.effortType ?? 'intensity';
  const session = {
    ...defaultCardioSession,
    ...draft,
    date: normalizedDate,
    ...resolveSessionTiming({
      ...draft,
      date: normalizedDate,
      startTime: normalizeTimeOfDay(draft.startTime, '12:00'),
    }),
    intensity: draft.intensity ?? 'moderate',
    effortType,
  };

  if (effortType === 'heartRate') {
    // Out-of-range averages would price at 0 kcal; reject them at save time
    // with the same bounds every calculation uses.
    const heartRate = normalizeSessionHeartRate(
      Number.parseInt(draft.averageHeartRate, 10)
    );

    if (heartRate == null) {
      return null;
    }

    Object.assign(session, sanitizeSessionHeartRateDetails(session));
    session.averageHeartRate = heartRate;
  } else {
    // Intensity sessions carry no heart-rate fields (average, peak, source…).
    const cleared = clearHeartRateFields(session);
    Object.keys(session).forEach((key) => {
      if (!(key in cleared)) {
        delete session[key];
      }
    });
  }

  const selectedType = cardioTypes?.[session.type];
  const isStepBased = isStepBasedCardioType(session.type, selectedType);
  session.stepOverlapEnabled = isStepBased
    ? Boolean(session.stepOverlapEnabled ?? true)
    : false;

  // Draft-only: the store writes the details of an import separately.
  delete session.id;
  delete session.pendingDetails;

  return sanitizeCardioFields(session);
};
