import { normalizeSessionHeartRate } from '../../constants/health/heartRate.ts';
import {
  clearHeartRateFields,
  sanitizeSessionHeartRateDetails,
} from '../calculations/sessionHeartRate.ts';
import { isStepBasedCardioType } from '../calculations/steps.ts';
import { getTodayDateKey } from '../data/dateKeys.ts';
import {
  getCurrentLocalTimeString,
  normalizeTimeOfDay,
} from '../formatting/time.ts';
import { normalizeDateKey } from '../measurements/weight.ts';
import { sanitizeCardioFields } from './sessionFields.ts';
import {
  getSessionActiveSeconds,
  resolveSessionTiming,
} from './sessionTiming.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  SessionDraft,
} from '../../types/sessions.ts';

export const defaultCardioSession: SessionDraft<CardioSession> & {
  type: string;
} = {
  date: '',
  type: 'treadmill_walk',
  startTime: '12:00',
  activeDurationSeconds: 1800,
  intensity: 'moderate',
  effortType: 'intensity',
  averageHeartRate: '',
  stepOverlapEnabled: true,
};

export const getDefaultCardioSessionForType = (
  typeKey: unknown,
  cardioTypes: CardioTypeCatalog | null = {}
): SessionDraft<CardioSession> => {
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

export const sanitizeCardioDraft = (
  draft: SessionDraft<CardioSession> | null | undefined,
  cardioTypes: CardioTypeCatalog | null = {}
): SessionDraft<CardioSession> | null => {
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
  const session: SessionDraft<CardioSession> & { type: string } = {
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
      Number.parseInt(draft.averageHeartRate as string, 10)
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
        delete session[key as keyof typeof session];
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
