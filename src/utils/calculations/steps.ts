import { normalizeSessionHeartRate } from '../../constants/health/heartRate.ts';
import {
  FLIGHT_ELEVATION_NET_KCAL_PER_KG,
  SYNCED_DISTANCE_MAX_STEP_LENGTH_RATIO,
  SYNCED_DISTANCE_MIN_STEP_LENGTH_RATIO,
  getStepPaceOption,
  normalizeCustomStepLengthCm,
  normalizeFlightsClimbed,
  normalizeSyncedDistanceMeters,
} from '../../constants/activity/stepBurn.ts';
import {
  getDateKeyDayDifference,
  getTodayDateKey,
  normalizeDateKey,
} from '../data/dateKeys.ts';
import {
  resolveHeartRateIntensity,
  resolveHeartRateProfile,
} from './heartRate.ts';
import { normalizeSessionStepCount } from '../sessions/sessionFields.ts';
import { getSessionActiveMinutes } from '../sessions/sessionTiming.ts';
import type { StepEntry } from '../../types/measurements.ts';
import type { DateKey, EntityId, Untrusted } from '../../types/primitives.ts';
import type {
  CardioSession,
  CardioType,
  CardioTypeCatalog,
  EffortType,
  SessionDraft,
} from '../../types/sessions.ts';
import type { DailySnapshot, StepSource } from '../../types/snapshots.ts';
import type {
  AverageStepWindow,
  CalorieTargetSelection,
  CalorieTargetType,
  UserData,
  UserDataInput,
} from '../../types/userData.ts';

type StepSession = SessionDraft<CardioSession>;
type StepCountSource = 'manual' | 'recorded' | 'estimate';

/** A saved session or a form's draft, and the user's cardio types. */
type Catalog = CardioTypeCatalog | null | undefined;

export interface StepRange {
  min: number;
  max: number | null;
  operator: 'lt' | 'gt' | 'range' | 'exact';
}

/** Distance and stairs synced with a step count; `null` = not known. */
export interface StepMetrics {
  distanceMeters?: number | null;
  flightsClimbed?: number | null;
}

type StepProfile = Untrusted<
  Pick<
    UserData,
    'weight' | 'height' | 'gender' | 'stepPace' | 'customStepLengthCm'
  >
>;

interface StepOverlapSession {
  id: EntityId | null;
  type: string | null;
  label: string;
  durationMinutes: number;
  effortType: EffortType;
  enabled: boolean;
  sessionSteps: number;
  stepSource: StepCountSource;
}

export interface StepAverage {
  windowKey: AverageStepWindow;
  label: string;
  days: number;
  averageSteps: number;
  dayCount: number;
}

export interface CalorieTargetSteps {
  available: boolean;
  isLiveTarget: boolean;
  steps: number | null;
  targetType: CalorieTargetType;
  sourceLabel: string | null;
}

export interface FallbackPlannedTargetSteps extends CalorieTargetSteps {
  isImplicitRangeFallback: boolean;
}

export type EatingTargetMode =
  | 'live'
  | 'planned'
  | 'auto_bumped'
  | 'est_fallback';

export interface EatingTargetResolution {
  mode: EatingTargetMode;
  steps: number | null;
  plannedSteps: number | null;
  targetType: CalorieTargetType;
  sourceLabel: string | null;
  shortLabel: string;
  isImplicitRangeFallback: boolean;
}

export interface StepInput {
  steps: number;
  /** `null` when the steps are a target, not a tracked count. */
  stepMetrics: StepMetrics | null;
  stepSource: StepSource;
  stepSourceLabel: string | null;
  trackedSteps: number;
}

const KM_PER_MILE = 1.609344;
const LBS_PER_KG = 2.20462;

const DEFAULT_RESULT: StepRange = { min: 0, max: null, operator: 'exact' };
const INTENSITY_CADENCE_MULTIPLIER = {
  light: 0.9,
  moderate: 1,
  vigorous: 1.1,
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

const resolveCadenceFromCardioType = (
  cardioType: Partial<CardioType> | null
): number => {
  const explicitCadence = Number(cardioType?.cadence);
  if (Number.isFinite(explicitCadence) && explicitCadence > 0) {
    return Math.round(explicitCadence);
  }

  // Fallback for custom types that may define MET but not cadence.
  const moderateMet = Number(cardioType?.met?.moderate);
  if (!Number.isFinite(moderateMet) || moderateMet <= 0) {
    return 0;
  }

  return Math.round(clamp(80 + moderateMet * 9, 0, 220));
};

const getHeartRateCadenceMultiplier = (
  heartRate: unknown,
  heartRateProfile: ReturnType<typeof resolveHeartRateProfile> | null = null
): number => {
  // Out-of-range averages are typos (see constants/health/heartRate.ts); they
  // stay neutral instead of pinning the cadence to its ceiling.
  const safeHeartRate = normalizeSessionHeartRate(heartRate);
  if (safeHeartRate == null) {
    return 1;
  }

  if (heartRateProfile) {
    const hrIntensity = resolveHeartRateIntensity({
      heartRate: safeHeartRate,
      profile: heartRateProfile,
    });
    if (hrIntensity?.model === 'hrr') {
      // Personal %HRR: 30% -> 0.90x, 50% -> 1.00x, 70% -> 1.10x, capped [0.85, 1.20].
      return clamp(1 + ((hrIntensity.percent - 50) / 100) * 0.5, 0.85, 1.2);
    }
    if (hrIntensity?.model === 'legacy') {
      // %HRmax: 62.5% -> 0.90x, 77.5% -> 1.00x, 92.5% -> 1.10x, capped [0.85, 1.20].
      return clamp(1 + ((hrIntensity.percent - 77.5) / 75) * 0.5, 0.85, 1.2);
    }
  }

  // Fallback when no user HR profile is available.
  return clamp(safeHeartRate / 140, 0.85, 1.2);
};

export const isStepBasedCardioType = (
  typeKey: string | null | undefined,
  cardioType: Partial<CardioType> | null | undefined
): boolean => {
  if (!typeKey || !cardioType || typeof cardioType !== 'object') {
    return false;
  }
  return Boolean(cardioType.ambulatory);
};

export const estimateSessionStepsFromCardio = (
  session: StepSession | null | undefined,
  cardioTypes: Catalog = {},
  userData: UserDataInput = null
): number => {
  if (!session || typeof session !== 'object') {
    return 0;
  }

  const cardioType = cardioTypes?.[session.type ?? ''] ?? null;
  if (!isStepBasedCardioType(session.type, cardioType)) {
    return 0;
  }

  const durationMinutes = getSessionActiveMinutes(session);
  if (durationMinutes <= 0) {
    return 0;
  }

  const baseCadence = resolveCadenceFromCardioType(cardioType);
  if (!Number.isFinite(baseCadence) || baseCadence <= 0) {
    return 0;
  }
  const isHeartRateSession = session.effortType === 'heartRate';
  // A heart-rate session keeps whatever `intensity` the form held before the
  // user switched to HR; that value is stale. HR alone sets the cadence, so the
  // intensity factor stays neutral instead of being stacked on top of it.
  const intensityMultiplier = isHeartRateSession
    ? 1
    : (INTENSITY_CADENCE_MULTIPLIER[session.intensity ?? 'moderate'] ?? 1);

  const heartRateProfile =
    isHeartRateSession && userData
      ? resolveHeartRateProfile(userData, session?.date)
      : null;

  const heartRateMultiplier = isHeartRateSession
    ? getHeartRateCadenceMultiplier(session.averageHeartRate, heartRateProfile)
    : 1;

  const cadence = baseCadence * intensityMultiplier * heartRateMultiplier;
  return Math.round(Math.max(0, cadence * durationMinutes));
};

/**
 * The steps a session took out of the daily total: the user's own count, then
 * the count recorded during the workout, then the cadence estimate. A known 0
 * is a real answer and deducts nothing.
 */
export const resolveSessionSteps = (
  session: StepSession | null | undefined,
  cardioTypes: Catalog,
  userData: UserDataInput = null
): { steps: number; source: StepCountSource } => {
  const manual =
    session?.stepOverlapMode === 'manual'
      ? normalizeSessionStepCount(session.manualSteps)
      : null;
  if (manual != null) {
    return { steps: manual, source: 'manual' };
  }
  const recorded = normalizeSessionStepCount(session?.metrics?.recordedSteps);
  if (recorded != null) {
    return { steps: recorded, source: 'recorded' };
  }
  return {
    steps: estimateSessionStepsFromCardio(session, cardioTypes, userData),
    source: 'estimate',
  };
};

/** Below this share of the cadence estimate, a recorded count looks partial. */
const SUSPICIOUS_STEP_SHARE = 0.3;

/**
 * A recorded count the user should check: a walk or run with none or very few
 * steps usually means the phone or watch had not finished syncing. Null when
 * the count looks right, is not recorded, or does not decide the deduction.
 */
export const getSuspiciousStepCount = (
  session: StepSession,
  cardioTypes: Catalog,
  userData: UserDataInput
): { recordedSteps: number; estimatedSteps: number } | null => {
  const { steps, source } = resolveSessionSteps(session, cardioTypes, userData);
  if (source !== 'recorded' || !cardioTypes?.[session.type ?? '']?.gait) {
    return null;
  }
  const estimatedSteps = estimateSessionStepsFromCardio(
    session,
    cardioTypes,
    userData
  );
  return steps < estimatedSteps * SUSPICIOUS_STEP_SHARE
    ? { recordedSteps: steps, estimatedSteps }
    : null;
};

export const getStepOverlapFromCardioSessions = ({
  estimatedSteps,
  cardioSessions,
  cardioTypes,
  userData = null,
}: {
  estimatedSteps: number;
  cardioSessions?: StepSession[] | null;
  cardioTypes?: Catalog;
  userData?: UserDataInput;
}) => {
  const safeEstimatedSteps = Number.isFinite(estimatedSteps)
    ? Math.max(0, Math.round(estimatedSteps))
    : 0;
  const sessions = Array.isArray(cardioSessions) ? cardioSessions : [];

  let rawDeductedSteps = 0;
  const sessionDetails: StepOverlapSession[] = [];

  sessions.forEach((session) => {
    const cardioType = cardioTypes?.[session?.type ?? ''] ?? null;
    const isStepBased = isStepBasedCardioType(session?.type, cardioType);
    if (!isStepBased) {
      return;
    }

    const enabled = session?.stepOverlapEnabled ?? true;
    const { steps: sessionSteps, source: stepSource } = resolveSessionSteps(
      session,
      cardioTypes,
      userData
    );

    sessionDetails.push({
      id: session?.id ?? null,
      type: session?.type ?? null,
      label: cardioType?.label ?? session?.type ?? 'Cardio',
      durationMinutes: getSessionActiveMinutes(session),
      effortType: session?.effortType ?? 'intensity',
      enabled,
      sessionSteps,
      stepSource,
    });

    if (enabled) {
      rawDeductedSteps += sessionSteps;
    }
  });

  const deductedSteps = Math.min(safeEstimatedSteps, rawDeductedSteps);
  const remainingEstimatedSteps = Math.max(
    0,
    safeEstimatedSteps - deductedSteps
  );

  return {
    originalEstimatedSteps: safeEstimatedSteps,
    rawDeductedSteps,
    deductedSteps,
    remainingEstimatedSteps,
    stepOverlapSessionsCount: sessionDetails.filter((detail) => detail.enabled)
      .length,
    stepOverlapApplicableSessionsCount: sessionDetails.length,
    sessionDetails,
  };
};

export const parseStepRange = (
  rawRange: string | number | null | undefined
): StepRange => {
  if (!rawRange) {
    return { ...DEFAULT_RESULT };
  }

  const normalized = rawRange.toString().trim().toLowerCase();
  if (!normalized) {
    return { ...DEFAULT_RESULT };
  }

  const operator = normalized.includes('<')
    ? 'lt'
    : normalized.includes('>') || normalized.includes('+')
      ? 'gt'
      : 'range';

  const numericParts = normalized
    .replace(/[<>+\s]/g, '')
    .split(/(?:-|–|—|to)/)
    .map((part) => part.trim())
    .filter(Boolean);

  const parseValue = (value: string | undefined): number | null => {
    if (!value) {
      return null;
    }
    const match = value.match(/(\d+(?:\.\d+)?)/);
    if (!match) {
      return null;
    }
    let numeric = parseFloat(match[1]);
    if (value.includes('k')) {
      numeric *= 1000;
    }
    return Math.round(numeric);
  };

  if (operator === 'lt') {
    const max = parseValue(numericParts[numericParts.length - 1]);
    return { min: 0, max: max ?? null, operator };
  }

  if (operator === 'gt') {
    const min = parseValue(numericParts[0]);
    return { min: min ?? 0, max: null, operator };
  }

  if (numericParts.length >= 2) {
    const min = parseValue(numericParts[0]);
    const max = parseValue(numericParts[1]);
    if (min != null && max != null) {
      return {
        min: Math.min(min, max),
        max: Math.max(min, max),
        operator: 'range',
      };
    }
  }

  const value = parseValue(numericParts[0]);
  return {
    min: value ?? 0,
    max: value ?? null,
    operator: 'exact',
  };
};

export const estimateStepsFromRange = (
  rangeDetails: StepRange | null | undefined
): number => {
  if (!rangeDetails) {
    return 0;
  }

  const { min, max, operator } = rangeDetails;

  if (operator === 'lt') {
    const effectiveMax = max ?? 10000;
    return Math.round(effectiveMax * 0.75);
  }

  if (operator === 'gt') {
    const baseline = min ?? 20000;
    return Math.round(baseline * 1.15);
  }

  if (min != null && max != null) {
    return Math.round((min + max) / 2);
  }

  if (min != null) {
    return Math.round(min);
  }

  if (max != null) {
    return Math.round(max * 0.75);
  }

  return 0;
};

export const getStepCaloriesDetails = (
  stepCount: unknown,
  profile: StepProfile = {},
  options: StepMetrics | null = {}
) => {
  const { weight, height, gender, stepPace, customStepLengthCm } =
    profile ?? {};
  const safeSteps =
    Number.isFinite(Number(stepCount)) && Number(stepCount) > 0
      ? Number(stepCount)
      : 0;
  const weightKg = Number(weight) > 0 ? Number(weight) : 70;
  const heightCm = Number(height) > 0 ? Number(height) : 175;
  const heightMeters = heightCm / 100;
  const resolvedGender = gender === 'female' ? 'female' : 'male';
  const paceOption = getStepPaceOption(stepPace);
  const normalizedCustomStepLengthCm =
    normalizeCustomStepLengthCm(customStepLengthCm);

  const autoStepLengthMeters =
    heightMeters > 0
      ? heightMeters * paceOption.stepLengthFactor[resolvedGender]
      : 0.72;
  const configuredStepLengthMeters =
    normalizedCustomStepLengthCm != null
      ? normalizedCustomStepLengthCm / 100
      : autoStepLengthMeters > 0
        ? autoStepLengthMeters
        : 0.72;

  const rawSyncedDistanceMeters = normalizeSyncedDistanceMeters(
    options?.distanceMeters
  );
  let distanceSource = 'estimated';
  let syncedDistanceRejected = false;
  let effectiveStepLengthMeters = configuredStepLengthMeters;
  let distanceKm = 0;

  if (safeSteps > 0) {
    if (rawSyncedDistanceMeters != null) {
      const impliedStepLength = rawSyncedDistanceMeters / safeSteps;
      const minStepLength =
        heightMeters * SYNCED_DISTANCE_MIN_STEP_LENGTH_RATIO;
      const maxStepLength =
        heightMeters * SYNCED_DISTANCE_MAX_STEP_LENGTH_RATIO;

      if (
        impliedStepLength >= minStepLength &&
        impliedStepLength <= maxStepLength
      ) {
        distanceSource = 'synced';
        effectiveStepLengthMeters = impliedStepLength;
        distanceKm = rawSyncedDistanceMeters / 1000;
      } else {
        syncedDistanceRejected = true;
        distanceKm = (safeSteps * configuredStepLengthMeters) / 1000;
      }
    } else {
      distanceKm = (safeSteps * configuredStepLengthMeters) / 1000;
    }
  }

  const distanceMiles = distanceKm / KM_PER_MILE;
  const stepsPerKm =
    effectiveStepLengthMeters > 0 ? 1000 / effectiveStepLengthMeters : 0;
  const stepsPerMile =
    effectiveStepLengthMeters > 0
      ? (KM_PER_MILE * 1000) / effectiveStepLengthMeters
      : 0;
  const weightLbs = weightKg * LBS_PER_KG;
  const netKcalPerKgKm = paceOption.netKcalPerKgKm;
  const caloriesPerKm = weightKg * netKcalPerKgKm;
  const caloriesPerMile = caloriesPerKm * KM_PER_MILE;
  const walkingCalories = distanceKm * caloriesPerKm;

  const safeFlightsClimbed =
    safeSteps > 0 ? (normalizeFlightsClimbed(options?.flightsClimbed) ?? 0) : 0;
  const elevationCalories =
    safeFlightsClimbed > 0
      ? safeFlightsClimbed * weightKg * FLIGHT_ELEVATION_NET_KCAL_PER_KG
      : 0;
  const calories = walkingCalories + elevationCalories;

  return {
    stepCount: safeSteps,
    weightKg,
    heightCm,
    gender: resolvedGender,
    stepPace: paceOption.id,
    stepPaceLabel: paceOption.label,
    netKcalPerKgKm,
    stepLengthMeters: effectiveStepLengthMeters,
    // Backwards-compatible alias kept for callers/tests reading the legacy key.
    strideLengthMeters: effectiveStepLengthMeters,
    stepLengthSource:
      distanceSource === 'synced'
        ? 'synced'
        : normalizedCustomStepLengthCm != null
          ? 'custom'
          : 'estimated',
    customStepLengthCm: normalizedCustomStepLengthCm,
    stepsPerKm,
    stepsPerMile,
    distanceMiles,
    distanceKm,
    distanceSource,
    syncedDistanceRejected,
    weightLbs,
    caloriesPerKm,
    caloriesPerMile,
    walkingCalories,
    flightsClimbed: safeFlightsClimbed,
    elevationCalories,
    calories,
    burnModel: 'net',
  };
};

/**
 * How long a number of steps takes to walk at the profile's pace, and what it
 * burns. Used for "steps to go" copy; never feeds a TDEE.
 */
export const estimateWalkForSteps = (
  stepCount: unknown,
  profile: StepProfile = {}
): { minutes: number; calories: number; distanceKm: number } => {
  const { distanceKm, calories } = getStepCaloriesDetails(stepCount, profile);
  const { speedKmh } = getStepPaceOption(profile?.stepPace);
  return {
    minutes: Math.round((distanceKm / speedKmh) * 60),
    calories: Math.round(calories),
    distanceKm,
  };
};

export const getStepDetails = (
  stepRange: string | number | null | undefined,
  userData: StepProfile = {},
  options: StepMetrics | null = {}
) => {
  const parsedRange = parseStepRange(stepRange);
  const estimatedSteps = estimateStepsFromRange(parsedRange);
  const calorieDetails = getStepCaloriesDetails(
    estimatedSteps,
    userData,
    options
  );
  const calories = Math.round(calorieDetails.calories);

  return {
    parsedRange,
    estimatedSteps,
    ...calorieDetails,
    calories,
  };
};

/**
 * Canonical day-scoped step burn resolver shared by `calculateCalorieBreakdown`
 * and `StepTrackerModal` so step calories, synced distance/stairs, and
 * ambulatory-cardio overlap deductions always agree across every surface.
 *
 * Pass `stepMetrics: null` for hypothetical/planning step counts (Step Estimator,
 * step range rows) so they never borrow today's synced distance or flights.
 */
export const resolveStepDetailsForDay = ({
  steps,
  stepEntry = null,
  stepMetrics,
  dateKey = null,
  userData = {},
  cardioSessions = null,
  cardioTypes = {},
}: {
  steps?: string | number | null;
  stepEntry?: Partial<StepEntry> | null;
  stepMetrics?: StepMetrics | null;
  dateKey?: unknown;
  userData?: UserDataInput;
  cardioSessions?: StepSession[] | null;
  cardioTypes?: Catalog;
} = {}) => {
  const normalizedDateKey = normalizeDateKey(dateKey ?? stepEntry?.date);
  const resolvedStepInput =
    steps !== undefined && steps !== null ? steps : (stepEntry?.steps ?? 0);

  const parsedRange = parseStepRange(resolvedStepInput);
  const rawEstimatedSteps = estimateStepsFromRange(parsedRange);

  let rawDistanceMeters: number | null = null;
  let rawFlightsClimbed: number | null = null;

  if (stepMetrics !== null) {
    if (stepMetrics && typeof stepMetrics === 'object') {
      rawDistanceMeters = normalizeSyncedDistanceMeters(
        stepMetrics.distanceMeters
      );
      rawFlightsClimbed = normalizeFlightsClimbed(stepMetrics.flightsClimbed);
    } else {
      const candidateEntry =
        stepEntry && typeof stepEntry === 'object'
          ? stepEntry
          : normalizedDateKey && typeof resolvedStepInput === 'number'
            ? Array.isArray(userData?.stepEntries)
              ? userData.stepEntries.find(
                  (entry) => normalizeDateKey(entry?.date) === normalizedDateKey
                )
              : null
            : null;

      if (
        candidateEntry &&
        Math.round(Number(candidateEntry.steps)) === rawEstimatedSteps
      ) {
        rawDistanceMeters = normalizeSyncedDistanceMeters(
          candidateEntry.distanceMeters
        );
        rawFlightsClimbed = normalizeFlightsClimbed(
          candidateEntry.flightsClimbed
        );
      }
    }
  }

  const sessionsForDay = Array.isArray(cardioSessions)
    ? cardioSessions
    : normalizedDateKey && Array.isArray(userData?.cardioSessions)
      ? userData.cardioSessions.filter(
          (session) => normalizeDateKey(session?.date) === normalizedDateKey
        )
      : [];

  const baseStepDetails = getStepDetails(resolvedStepInput, userData, {
    distanceMeters: rawDistanceMeters,
    flightsClimbed: rawFlightsClimbed,
  });

  const stepOverlap = getStepOverlapFromCardioSessions({
    estimatedSteps: baseStepDetails.estimatedSteps,
    cardioSessions: sessionsForDay,
    cardioTypes,
    userData,
  });

  const remainingFraction =
    stepOverlap.originalEstimatedSteps > 0
      ? stepOverlap.remainingEstimatedSteps / stepOverlap.originalEstimatedSteps
      : 0;

  const adjustedDistanceMeters =
    rawDistanceMeters != null && stepOverlap.originalEstimatedSteps > 0
      ? stepOverlap.deductedSteps > 0
        ? rawDistanceMeters * remainingFraction
        : rawDistanceMeters
      : null;

  const adjustedFlightsClimbed =
    rawFlightsClimbed != null && stepOverlap.originalEstimatedSteps > 0
      ? stepOverlap.deductedSteps > 0
        ? Math.round(rawFlightsClimbed * remainingFraction)
        : rawFlightsClimbed
      : null;

  const adjustedStepCalorieDetails = getStepCaloriesDetails(
    stepOverlap.remainingEstimatedSteps,
    userData,
    {
      distanceMeters: adjustedDistanceMeters,
      flightsClimbed: adjustedFlightsClimbed,
    }
  );

  return {
    ...baseStepDetails,
    ...adjustedStepCalorieDetails,
    calories: Math.round(adjustedStepCalorieDetails.calories),
    estimatedSteps: stepOverlap.remainingEstimatedSteps,
    originalEstimatedSteps: stepOverlap.originalEstimatedSteps,
    deductedSteps: stepOverlap.deductedSteps,
    rawDeductedSteps: stepOverlap.rawDeductedSteps,
    remainingEstimatedSteps: stepOverlap.remainingEstimatedSteps,
    originalDistanceMeters: rawDistanceMeters,
    originalFlightsClimbed: rawFlightsClimbed,
    stepOverlapSessionsCount: stepOverlap.stepOverlapSessionsCount,
    stepOverlapApplicableSessionsCount:
      stepOverlap.stepOverlapApplicableSessionsCount,
    stepOverlapSessions: stepOverlap.sessionDetails,
  };
};

export const DEFAULT_STEP_RANGES = [
  '<10k',
  '10k',
  '12k',
  '14k',
  '16k',
  '18k',
  '20k',
  '>20k',
];

export const STEP_RANGE_MIN_STEPS = 1000;
export const STEP_RANGE_MAX_STEPS = 50000;
export const STEP_RANGE_WHEEL_INCREMENT = 500;
export const STEP_RANGE_NUDGE_INCREMENT = 1000;

export const STEP_RANGE_PRESETS = [
  {
    id: 'standard',
    label: 'Standard (2k)',
    description: 'Default 2,000-step ladder from under 10k to over 20k',
    ranges: DEFAULT_STEP_RANGES,
  },
  {
    id: 'everyday',
    label: 'Everyday',
    description: 'Lower to moderate daily movement',
    ranges: ['<6k', '6k', '8k', '10k', '12k', '15k', '>15k'],
  },
  {
    id: 'banded',
    label: 'Banded',
    description: 'Grouped step brackets estimated at each midpoint',
    ranges: ['<6k', '6k-8k', '8k-10k', '10k-12k', '12k-15k', '>15k'],
  },
  {
    id: 'high_volume',
    label: 'High Volume',
    description: 'Higher step milestones for active or cutting phases',
    ranges: ['<10k', '10k', '12.5k', '15k', '17.5k', '20k', '25k', '>25k'],
  },
];

export const formatCompactStepCount = (steps: unknown): string => {
  const numeric = Math.round(Number(steps));
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return '';
  }

  if (numeric < 1000) {
    return String(numeric);
  }

  const thousands = numeric / 1000;
  const formatted = Number.isInteger(thousands)
    ? String(thousands)
    : thousands.toFixed(2).replace(/\.?0+$/, '');
  return `${formatted}k`;
};

export const buildStepRangeLabel = ({
  mode = 'exact',
  primarySteps,
  secondarySteps,
}: {
  mode?: 'exact' | 'under' | 'over' | 'range';
  primarySteps: unknown;
  secondarySteps?: unknown;
}): string | null => {
  const primary = Math.round(Number(primarySteps));
  if (!Number.isFinite(primary) || primary <= 0) {
    return null;
  }

  if (mode === 'under') {
    return `<${formatCompactStepCount(primary)}`;
  }

  if (mode === 'over') {
    return `>${formatCompactStepCount(primary)}`;
  }

  if (mode === 'range') {
    const secondary = Math.round(Number(secondarySteps));
    if (!Number.isFinite(secondary) || secondary <= primary) {
      return null;
    }
    return `${formatCompactStepCount(primary)}-${formatCompactStepCount(secondary)}`;
  }

  return formatCompactStepCount(primary);
};

export const getStepRangeSortValue = (
  range: string | null | undefined
): number => {
  const parsed = parseStepRange(range);
  if (parsed.operator === 'lt') {
    return (parsed.max ?? 0) - 1000;
  }
  if (parsed.operator === 'gt') {
    return (parsed.min ?? 0) + 1000;
  }
  if (parsed.min != null) {
    return parsed.min;
  }
  if (parsed.max != null) {
    return parsed.max;
  }
  return 0;
};

export const compareStepRanges = (a: string, b: string): number => {
  const sortDiff = getStepRangeSortValue(a) - getStepRangeSortValue(b);
  if (sortDiff !== 0) {
    return sortDiff;
  }

  const estA = estimateStepsFromRange(parseStepRange(a));
  const estB = estimateStepsFromRange(parseStepRange(b));
  if (estA !== estB) {
    return estA - estB;
  }

  return String(a ?? '').localeCompare(String(b ?? ''));
};

export const sortAndDedupeStepRanges = (ranges: unknown): string[] => {
  if (!Array.isArray(ranges)) {
    return [];
  }

  const seen = new Set();
  const unique: string[] = [];

  ranges.forEach((raw) => {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed || seen.has(trimmed)) {
      return;
    }
    seen.add(trimmed);
    unique.push(trimmed);
  });

  return unique.sort(compareStepRanges);
};

export const areStepRangesEquivalent = (
  rangeA: unknown,
  rangeB: unknown
): boolean => {
  const trimmedA = String(rangeA ?? '').trim();
  const trimmedB = String(rangeB ?? '').trim();
  if (!trimmedA || !trimmedB) {
    return false;
  }
  if (trimmedA === trimmedB) {
    return true;
  }

  const parsedA = parseStepRange(trimmedA);
  const parsedB = parseStepRange(trimmedB);
  return (
    parsedA.operator === parsedB.operator &&
    parsedA.min === parsedB.min &&
    parsedA.max === parsedB.max
  );
};

export const findMatchingStepRange = (
  ranges: string[] | null | undefined,
  candidateRange: string | null | undefined
): string | null => {
  if (!Array.isArray(ranges) || !candidateRange) {
    return null;
  }

  return (
    ranges.find((existing) =>
      areStepRangesEquivalent(existing, candidateRange)
    ) ?? null
  );
};

export const findActiveStepRangePreset = (
  ranges: string[] | null | undefined
): string | null => {
  if (!Array.isArray(ranges) || ranges.length === 0) {
    return null;
  }

  const match = STEP_RANGE_PRESETS.find(
    (preset) =>
      preset.ranges.length === ranges.length &&
      preset.ranges.every((range, index) => range === ranges[index])
  );

  return match?.id ?? null;
};

const SUGGESTED_STEP_COUNTS = [
  15000, 8000, 25000, 6000, 10000, 12000, 5000, 22000, 7500, 12500, 30000,
];

export const getNextSuggestedStepCount = (
  ranges: string[] | null | undefined
): number => {
  const safeRanges = Array.isArray(ranges) ? ranges : [];

  for (const steps of SUGGESTED_STEP_COUNTS) {
    const label = buildStepRangeLabel({ mode: 'exact', primarySteps: steps });
    if (label && !findMatchingStepRange(safeRanges, label)) {
      return steps;
    }
  }

  return 15000;
};

export const formatStepRangeEstimate = (
  parsedRange: StepRange | null | undefined,
  estimatedSteps: unknown
): string => {
  const safeSteps = Math.round(Number(estimatedSteps));
  if (!Number.isFinite(safeSteps) || safeSteps <= 0) {
    return '—';
  }

  if (parsedRange?.operator === 'exact') {
    return `${safeSteps.toLocaleString()} steps`;
  }

  return `~${safeSteps.toLocaleString()} steps`;
};

/**
 * Resolve which range in `ranges` should become the active step-range target
 * when the list changes (e.g. switching presets). Preserves exact or
 * semantically equivalent matches, then prefers a containing bracket, and
 * finally picks the range with the nearest estimated step count.
 */
export const resolveClosestStepRange = (
  ranges: unknown[] | null | undefined,
  targetRange: unknown
): string | null => {
  const safeRanges = Array.isArray(ranges)
    ? ranges.map((item) => String(item ?? '').trim()).filter(Boolean)
    : [];
  if (safeRanges.length === 0) {
    return null;
  }

  const trimmedTarget = String(targetRange ?? '').trim();
  if (!trimmedTarget) {
    return safeRanges[0];
  }

  if (safeRanges.includes(trimmedTarget)) {
    return trimmedTarget;
  }

  const equivalent = findMatchingStepRange(safeRanges, trimmedTarget);
  if (equivalent) {
    return equivalent;
  }

  const targetSteps = estimateStepsFromRange(parseStepRange(trimmedTarget));

  const halfOpenBracket = safeRanges.find((candidate) => {
    const parsed = parseStepRange(candidate);
    return (
      parsed.operator === 'range' &&
      parsed.min != null &&
      parsed.max != null &&
      targetSteps >= parsed.min &&
      targetSteps < parsed.max
    );
  });
  if (halfOpenBracket) {
    return halfOpenBracket;
  }

  const closedBracket = safeRanges.find((candidate) => {
    const parsed = parseStepRange(candidate);
    return (
      parsed.operator === 'range' &&
      parsed.min != null &&
      parsed.max != null &&
      targetSteps >= parsed.min &&
      targetSteps <= parsed.max
    );
  });
  if (closedBracket) {
    return closedBracket;
  }

  let closest = safeRanges[0];
  let smallestDiff = Math.abs(
    estimateStepsFromRange(parseStepRange(closest)) - targetSteps
  );

  for (let i = 1; i < safeRanges.length; i += 1) {
    const candidate = safeRanges[i];
    const diff = Math.abs(
      estimateStepsFromRange(parseStepRange(candidate)) - targetSteps
    );
    if (diff < smallestDiff) {
      smallestDiff = diff;
      closest = candidate;
    }
  }

  return closest;
};

export const AVERAGE_STEP_WINDOWS: {
  key: AverageStepWindow;
  label: string;
  days: number;
}[] = [
  { key: '7d', label: '7-Day Avg', days: 7 },
  { key: '30d', label: '30-Day Avg', days: 30 },
  { key: '12m', label: '12-Month Avg', days: 365 },
];

export const CALORIE_TARGET_TYPES: CalorieTargetType[] = [
  'step_range',
  'live_steps',
  'step_goal',
  'average_steps',
];

export const DEFAULT_CALORIE_TARGET_SELECTION: CalorieTargetSelection = {
  type: 'live_steps',
  stepRange: '12k',
  averageWindow: '7d',
};

const VALID_AVERAGE_WINDOW_KEYS = new Set(
  AVERAGE_STEP_WINDOWS.map((windowDef) => windowDef.key)
);

export const normalizeCalorieTargetSelection = (
  value: Untrusted<CalorieTargetSelection>,
  fallback: CalorieTargetSelection | null = DEFAULT_CALORIE_TARGET_SELECTION
): CalorieTargetSelection => {
  const safeFallback =
    fallback && typeof fallback === 'object'
      ? {
          type: CALORIE_TARGET_TYPES.includes(fallback.type)
            ? fallback.type
            : DEFAULT_CALORIE_TARGET_SELECTION.type,
          stepRange:
            typeof fallback.stepRange === 'string' && fallback.stepRange.trim()
              ? fallback.stepRange.trim()
              : DEFAULT_CALORIE_TARGET_SELECTION.stepRange,
          averageWindow: VALID_AVERAGE_WINDOW_KEYS.has(fallback.averageWindow)
            ? fallback.averageWindow
            : DEFAULT_CALORIE_TARGET_SELECTION.averageWindow,
        }
      : DEFAULT_CALORIE_TARGET_SELECTION;

  if (!value || typeof value !== 'object') {
    return { ...safeFallback };
  }

  const rawType = typeof value.type === 'string' ? value.type.trim() : '';
  const type = CALORIE_TARGET_TYPES.includes(rawType)
    ? rawType
    : safeFallback.type;

  const rawRange =
    typeof value.stepRange === 'string' ? value.stepRange.trim() : '';
  const stepRange = rawRange || safeFallback.stepRange;

  const rawWindow =
    typeof value.averageWindow === 'string' ? value.averageWindow.trim() : '';
  const averageWindow = VALID_AVERAGE_WINDOW_KEYS.has(rawWindow)
    ? rawWindow
    : safeFallback.averageWindow;

  return { type, stepRange, averageWindow };
};

/**
 * Compute daily average step counts across rolling calendar windows ending at
 * `referenceDateKey` (7d, 30d, 12m). Deduplicates entries by date (latest
 * entry wins), ignores non-positive/invalid entries and future dates, and omits
 * windows with no qualifying entries.
 *
 * @param referenceDateKey Anchor date key (`YYYY-MM-DD`).
 */
export const calculateStepAverages = (
  stepEntries: Untrusted<StepEntry>[] | null | undefined,
  referenceDateKey = getTodayDateKey()
): StepAverage[] => {
  if (!Array.isArray(stepEntries) || stepEntries.length === 0) {
    return [];
  }

  const normalizedReference = normalizeDateKey(referenceDateKey);
  if (!normalizedReference) {
    return [];
  }

  const stepsByDate = new Map<DateKey, number>();
  for (const entry of stepEntries) {
    const dateKey = normalizeDateKey(entry?.date);
    if (!dateKey) {
      continue;
    }
    const rawSteps = Number(entry?.steps);
    if (!Number.isFinite(rawSteps) || rawSteps <= 0) {
      continue;
    }
    stepsByDate.set(dateKey, Math.round(rawSteps));
  }

  if (stepsByDate.size === 0) {
    return [];
  }

  const datedEntries: { dayDiff: number; steps: number }[] = [];
  for (const [dateKey, steps] of stepsByDate.entries()) {
    const dayDiff = getDateKeyDayDifference(dateKey, normalizedReference);
    if (dayDiff === null || dayDiff < 0) {
      continue;
    }
    datedEntries.push({ dayDiff, steps });
  }

  if (datedEntries.length === 0) {
    return [];
  }

  const results: StepAverage[] = [];
  for (const windowDef of AVERAGE_STEP_WINDOWS) {
    let sum = 0;
    let count = 0;
    for (const item of datedEntries) {
      if (item.dayDiff < windowDef.days) {
        sum += item.steps;
        count += 1;
      }
    }
    if (count > 0) {
      results.push({
        windowKey: windowDef.key,
        label: windowDef.label,
        days: windowDef.days,
        averageSteps: Math.round(sum / count),
        dayCount: count,
      });
    }
  }

  return results;
};

export const STEP_SOURCES = Object.freeze({
  TRACKED: 'tracked',
  CALORIE_TARGET: 'calorie_target',
});

/**
 * Resolve the step count and display label implied by the user's active
 * Calorie Target (`calorieTargetSelection`).
 *
 * Returns `available: false` when the active target is `live_steps` (which
 * cannot be injected because it tracks live pedometer data) or when the
 * target lacks resolvable steps (e.g., empty ranges or missing step averages).
 */
export const resolveCalorieTargetSteps = (
  userData: UserDataInput = {},
  referenceDateKey = getTodayDateKey()
): CalorieTargetSteps => {
  const selection = normalizeCalorieTargetSelection(
    userData?.calorieTargetSelection
  );

  if (selection.type === 'live_steps') {
    return {
      available: false,
      isLiveTarget: true,
      steps: null,
      targetType: 'live_steps',
      sourceLabel: null,
    };
  }

  if (selection.type === 'step_goal') {
    const numericGoal = Math.round(Number(userData?.stepGoal));
    if (Number.isFinite(numericGoal) && numericGoal > 0) {
      return {
        available: true,
        isLiveTarget: false,
        steps: numericGoal,
        targetType: 'step_goal',
        sourceLabel: 'Daily Step Target',
      };
    }
    return {
      available: false,
      isLiveTarget: false,
      steps: null,
      targetType: 'step_goal',
      sourceLabel: null,
    };
  }

  if (selection.type === 'average_steps') {
    const averages = calculateStepAverages(
      userData?.stepEntries,
      referenceDateKey
    );
    const matchingWindow =
      averages.find((item) => item.windowKey === selection.averageWindow) ??
      averages[0] ??
      null;
    if (
      matchingWindow &&
      Number.isFinite(matchingWindow.averageSteps) &&
      matchingWindow.averageSteps > 0
    ) {
      return {
        available: true,
        isLiveTarget: false,
        steps: Math.round(matchingWindow.averageSteps),
        targetType: 'average_steps',
        sourceLabel: `${matchingWindow.windowKey} avg`,
      };
    }
    return {
      available: false,
      isLiveTarget: false,
      steps: null,
      targetType: 'average_steps',
      sourceLabel: null,
    };
  }

  const resolvedRange = resolveClosestStepRange(
    userData?.stepRanges,
    selection.stepRange
  );
  if (resolvedRange) {
    const estimatedSteps = estimateStepsFromRange(
      parseStepRange(resolvedRange)
    );
    if (Number.isFinite(estimatedSteps) && estimatedSteps > 0) {
      return {
        available: true,
        isLiveTarget: false,
        steps: Math.round(estimatedSteps),
        targetType: 'step_range',
        sourceLabel: `${resolvedRange} steps`,
      };
    }
  }

  return {
    available: false,
    isLiveTarget: false,
    steps: null,
    targetType: selection.type,
    sourceLabel: null,
  };
};

const getShortLabelForPlannedTarget = (
  target: CalorieTargetSteps,
  userData: UserDataInput
): string => {
  if (target.targetType === 'step_goal') {
    return target.steps != null ? formatCompactStepCount(target.steps) : '';
  }
  if (target.targetType === 'average_steps') {
    return target.sourceLabel ?? '';
  }
  if (target.targetType === 'step_range') {
    const selection = normalizeCalorieTargetSelection(
      userData?.calorieTargetSelection
    );
    const resolvedRange = resolveClosestStepRange(
      userData?.stepRanges,
      selection.stepRange
    );
    return (
      resolvedRange ??
      (target.steps != null ? formatCompactStepCount(target.steps) : '')
    );
  }
  return target.steps != null ? formatCompactStepCount(target.steps) : '';
};

/**
 * Resolve the planned (non-live) step target to fall back to when live steps
 * are unavailable.
 *
 * When the active selection is explicitly non-live (`step_goal`,
 * `average_steps`, `step_range`), that choice wins first. Otherwise (including
 * default `live_steps`), fallback order is:
 * `step_goal` (> 0) -> nearest `step_range` -> first available `average_steps`.
 */
export const resolveFallbackPlannedTargetSteps = (
  userData: UserDataInput = {},
  referenceDateKey = getTodayDateKey()
): FallbackPlannedTargetSteps => {
  const selection = normalizeCalorieTargetSelection(
    userData?.calorieTargetSelection
  );

  if (selection.type !== 'live_steps') {
    const explicit = resolveCalorieTargetSteps(userData, referenceDateKey);
    if (explicit.available && explicit.steps != null && explicit.steps > 0) {
      return {
        ...explicit,
        isImplicitRangeFallback: false,
      };
    }
  }

  const numericGoal = Math.round(Number(userData?.stepGoal));
  if (Number.isFinite(numericGoal) && numericGoal > 0) {
    return {
      available: true,
      isLiveTarget: false,
      steps: numericGoal,
      targetType: 'step_goal',
      sourceLabel: 'Daily Step Target',
      isImplicitRangeFallback: false,
    };
  }

  const resolvedRange = resolveClosestStepRange(
    userData?.stepRanges,
    selection.stepRange
  );
  if (resolvedRange) {
    const estimatedSteps = estimateStepsFromRange(
      parseStepRange(resolvedRange)
    );
    if (Number.isFinite(estimatedSteps) && estimatedSteps > 0) {
      return {
        available: true,
        isLiveTarget: false,
        steps: Math.round(estimatedSteps),
        targetType: 'step_range',
        sourceLabel: `${resolvedRange} steps`,
        isImplicitRangeFallback: selection.type !== 'step_range',
      };
    }
  }

  const averages = calculateStepAverages(
    userData?.stepEntries,
    referenceDateKey
  );
  const firstAvg =
    averages.find(
      (item) => Number.isFinite(item.averageSteps) && item.averageSteps > 0
    ) ?? null;
  if (firstAvg) {
    return {
      available: true,
      isLiveTarget: false,
      steps: Math.round(firstAvg.averageSteps),
      targetType: 'average_steps',
      sourceLabel: `${firstAvg.windowKey} avg`,
      isImplicitRangeFallback: false,
    };
  }

  return {
    available: false,
    isLiveTarget: false,
    steps: null,
    targetType: selection.type,
    sourceLabel: null,
    isImplicitRangeFallback: false,
  };
};

/**
 * Resolve Option A eating-target steps:
 * - Connected + `live_steps` -> `live`
 * - Connected + planned basis -> `planned` when `liveSteps <= plannedSteps`,
 *   or `auto_bumped` to `liveSteps` when `liveSteps > plannedSteps`
 * - Disconnected / no live reading -> `est_fallback` using
 *   `resolveFallbackPlannedTargetSteps`
 */
export const resolveEatingTargetSteps = ({
  userData = {},
  referenceDateKey = getTodayDateKey(),
  liveSteps = null,
  healthSyncConnected = null,
}: {
  userData?: UserDataInput;
  referenceDateKey?: DateKey | string;
  liveSteps?: number | null;
  healthSyncConnected?: boolean | null;
} = {}): EatingTargetResolution => {
  const selection = normalizeCalorieTargetSelection(
    userData?.calorieTargetSelection
  );
  const hasLiveSteps =
    healthSyncConnected === true &&
    liveSteps != null &&
    Number.isFinite(liveSteps) &&
    liveSteps >= 0;

  if (!hasLiveSteps) {
    const fallback = resolveFallbackPlannedTargetSteps(
      userData,
      referenceDateKey
    );
    return {
      mode: 'est_fallback',
      steps: fallback.steps,
      plannedSteps: fallback.steps,
      targetType: fallback.targetType,
      sourceLabel: fallback.sourceLabel,
      shortLabel: getShortLabelForPlannedTarget(fallback, userData),
      isImplicitRangeFallback: fallback.isImplicitRangeFallback,
    };
  }

  const safeLiveSteps = Math.round(liveSteps);
  if (selection.type === 'live_steps') {
    return {
      mode: 'live',
      steps: safeLiveSteps,
      plannedSteps: null,
      targetType: 'live_steps',
      sourceLabel: null,
      shortLabel: formatCompactStepCount(safeLiveSteps),
      isImplicitRangeFallback: false,
    };
  }

  const planned = resolveFallbackPlannedTargetSteps(userData, referenceDateKey);
  const plannedSteps = planned.steps;
  const plannedShortLabel = getShortLabelForPlannedTarget(planned, userData);

  if (plannedSteps == null || plannedSteps <= 0) {
    return {
      mode: 'live',
      steps: safeLiveSteps,
      plannedSteps: null,
      targetType: 'live_steps',
      sourceLabel: null,
      shortLabel: formatCompactStepCount(safeLiveSteps),
      isImplicitRangeFallback: false,
    };
  }

  if (safeLiveSteps > plannedSteps) {
    return {
      mode: 'auto_bumped',
      steps: safeLiveSteps,
      plannedSteps,
      targetType: planned.targetType,
      sourceLabel: planned.sourceLabel,
      shortLabel: plannedShortLabel,
      isImplicitRangeFallback: planned.isImplicitRangeFallback,
    };
  }

  return {
    mode: 'planned',
    steps: plannedSteps,
    plannedSteps,
    targetType: planned.targetType,
    sourceLabel: planned.sourceLabel,
    shortLabel: plannedShortLabel,
    isImplicitRangeFallback: planned.isImplicitRangeFallback,
  };
};

const getTrackedStepEntryForDate = (
  userData: UserDataInput,
  dateKey: DateKey | null
): { steps: number; stepMetrics: StepMetrics } => {
  if (!dateKey || !Array.isArray(userData?.stepEntries)) {
    return {
      steps: 0,
      stepMetrics: { distanceMeters: null, flightsClimbed: null },
    };
  }

  const entry = userData.stepEntries.find(
    (item) => normalizeDateKey(item?.date) === dateKey
  );
  const numericSteps = Number(entry?.steps);
  const steps =
    Number.isFinite(numericSteps) && numericSteps > 0
      ? Math.round(numericSteps)
      : 0;

  return {
    steps,
    stepMetrics: {
      distanceMeters: entry?.distanceMeters ?? null,
      flightsClimbed: entry?.flightsClimbed ?? null,
    },
  };
};

/**
 * Canonical resolver for the step input feeding TDEE, daily snapshots, and
 * calorie breakdowns on a given date (Option A: "planned target, real ledger").
 *
 * - Past days with an existing snapshot freeze their recorded `stepSource`
 *   (and `stepCount`/`stepSourceLabel` when `calorie_target`).
 * - Today (`dateKey === todayKey`) always trusts real tracked steps when
 *   `trackedSteps > 0`, when `healthSyncConnected === true` (even at 0 steps),
 *   or when `healthSyncConnected == null` (cold boot / pre-auth).
 * - Only when `healthSyncConnected === false` AND `trackedSteps === 0` does
 *   today auto-inject the fallback planned target steps marked
 *   `stepSource: 'calorie_target'` (with `stepMetrics: null`).
 * - Un-snapshotted past days stay `tracked`.
 *
 * Always exposes `trackedSteps` so Step Tracker / Steps Hero / Activity header
 * never leak injected target steps.
 */
export const resolveStepInputForDate = ({
  dateKey,
  todayKey = getTodayDateKey(),
  userData = {},
  existingSnapshot = null,
  healthSyncConnected = null,
}: {
  dateKey?: unknown;
  todayKey?: unknown;
  userData?: UserDataInput;
  existingSnapshot?: Untrusted<DailySnapshot>;
  healthSyncConnected?: boolean | null;
} = {}): StepInput => {
  const normalizedDateKey = normalizeDateKey(dateKey);
  const normalizedTodayKey = normalizeDateKey(todayKey);
  const tracked = getTrackedStepEntryForDate(userData, normalizedDateKey);
  const trackedSteps = tracked.steps;

  if (
    existingSnapshot &&
    normalizedDateKey &&
    normalizedTodayKey &&
    normalizedDateKey < normalizedTodayKey
  ) {
    if (existingSnapshot.stepSource === STEP_SOURCES.CALORIE_TARGET) {
      const frozenSteps = Number(existingSnapshot.stepCount);
      const safeSteps =
        Number.isFinite(frozenSteps) && frozenSteps > 0
          ? Math.round(frozenSteps)
          : 0;
      const rawLabel =
        typeof existingSnapshot.stepSourceLabel === 'string'
          ? existingSnapshot.stepSourceLabel.trim()
          : '';
      return {
        steps: safeSteps,
        stepMetrics: null,
        stepSource: STEP_SOURCES.CALORIE_TARGET,
        stepSourceLabel: rawLabel || null,
        trackedSteps,
      };
    }

    return {
      steps: trackedSteps,
      stepMetrics: tracked.stepMetrics,
      stepSource: STEP_SOURCES.TRACKED,
      stepSourceLabel: null,
      trackedSteps,
    };
  }

  if (
    normalizedDateKey &&
    normalizedTodayKey &&
    normalizedDateKey === normalizedTodayKey &&
    healthSyncConnected === false &&
    trackedSteps === 0
  ) {
    const target = resolveFallbackPlannedTargetSteps(
      userData,
      normalizedDateKey
    );
    if (target.available && target.steps != null && target.steps > 0) {
      return {
        steps: Math.round(target.steps),
        stepMetrics: null,
        stepSource: STEP_SOURCES.CALORIE_TARGET,
        stepSourceLabel: target.sourceLabel,
        trackedSteps,
      };
    }
  }

  return {
    steps: trackedSteps,
    stepMetrics: tracked.stepMetrics,
    stepSource: STEP_SOURCES.TRACKED,
    stepSourceLabel: null,
    trackedSteps,
  };
};
