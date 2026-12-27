import {
  clampCustomActivityMultiplier,
  DEFAULT_ACTIVITY_MULTIPLIERS,
} from '../../constants/activity/activityPresets.ts';
import {
  GOAL_DEFINITIONS,
  isGoalKey,
} from '../../constants/goals/goalDefinitions.ts';
import { resolveStepDetailsForDay } from './steps.ts';
import {
  normalizeCustomStepLengthCm,
  normalizeStepPace,
} from '../../constants/activity/stepBurn.ts';
import {
  computeAdaptiveThermogenesis,
  resolveAdaptiveThermogenesisMode,
} from './adaptiveThermogenesis.ts';
import {
  calculateCustomTdeeModifierCalories,
  resolveCustomTdeeModifier,
} from './customTdeeModifier.ts';
import {
  resolveCardioSessionEpoc,
  resolveTrainingSessionEpoc,
} from './epoc.ts';
import { getCarryoverForDateFromSessions } from './sessionCarryover.ts';
import { getTodayDateKey } from '../data/dateKeys.ts';
import {
  normalizeSessionHeartRate,
  normalizeVo2Max,
} from '../../constants/health/heartRate.ts';
import { resolveHeartRateProfile } from './heartRate.ts';
import { calculateMacroRecommendations } from './macroRecommendations.ts';
import {
  getSessionActiveHours,
  getSessionActiveMinutes,
  getSessionActiveSeconds,
} from '../sessions/sessionTiming.ts';
import {
  getBodyRegion,
  getMaxEffortMultiplier,
  getReserveEffortMultiplier,
  getRpeMultiplier,
  normalizeRpe,
  TRAINING_INTENSITY_MULTIPLIERS,
  TRAINING_MASS_FACTOR_BOUNDS,
  TRAINING_REFERENCE_LEAN_MASS_KG,
  TRAINING_REFERENCE_WEIGHT_KG,
} from '../../constants/activity/trainingEffort.ts';
import {
  calculateLocomotionCalories,
  isPlausibleClimb,
  isPlausibleSpeed,
} from './locomotionCost.ts';
import type { MacroKey } from '../../types/food.ts';
import type { DateKey, Gender, SurplusKcal } from '../../types/primitives.ts';
import type {
  CardioSession,
  CardioType,
  CardioTypeCatalog,
  Session,
  SessionDraft,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../types/sessions.ts';
import type { TefMode } from '../../types/snapshots.ts';
import type { UserData, UserDataInput } from '../../types/userData.ts';
import type { AdaptiveThermogenesisContext } from './adaptiveThermogenesis.ts';
import type { StepMetrics } from './steps.ts';

type CardioTypes = CardioTypeCatalog | null | undefined;
type TrainingTypes = TrainingTypeCatalog | null | undefined;

type MacroGrams = Partial<
  Record<'proteinGrams' | 'carbsGrams' | 'fatsGrams', unknown>
>;
/** Logged totals, under either name for each macro. */
export type NutritionTotalsInput = MacroGrams &
  Partial<Record<MacroKey, unknown>>;

export interface TefContext {
  mode?: TefMode;
  enabled?: boolean;
  /** `dynamic` mode: what was eaten. */
  totals?: NutritionTotalsInput | null;
  /** `target` mode: worked out from the day's burn when absent. */
  targetCalories?: unknown;
  target?: unknown;
  weightKg?: unknown;
}

export interface CustomTdeeModifierContext {
  enabled?: boolean;
  percent?: number | null;
}

type BodyInput = Partial<
  Pick<
    UserData,
    | 'age'
    | 'weight'
    | 'height'
    | 'gender'
    | 'bodyFatEntries'
    | 'bodyFatTrackingEnabled'
  >
>;

interface BmrDetails {
  method: 'mifflin-st-jeor' | 'katch-mcardle';
  age: number;
  weight: number;
  height: number;
  gender: Gender;
  bodyFat: number | null;
  leanMass: number | null;
}

/** A session's burn, the signal that priced it, and what went into it. */
export interface SessionPricing<Tier extends string> {
  calories: number;
  tier: Tier | null;
  inputs: Record<string, unknown>;
}
export type CardioTier = 'power' | 'distance' | 'heartRate' | 'met';
export type TrainingTier = 'heartRate' | 'rpe' | 'intensity';

interface TrainingEffort {
  multiplier: number;
  rpe?: number;
  heartRate?: number;
  heartRatePercent?: number;
  heartRateModel?: 'hrr' | 'max';
}

export interface BreakdownOptions {
  /** A count, or a step range such as `10k-12k`. */
  steps?: string | number | null;
  stepMetrics?: StepMetrics | null;
  isTrainingDay?: boolean;
  userData: UserDataInput;
  bmr: number;
  cardioTypes?: CardioTypes;
  trainingTypes?: TrainingTypes;
  tefContext?: TefContext | null;
  adaptiveThermogenesisContext?: AdaptiveThermogenesisContext | null;
  customTdeeModifierContext?: CustomTdeeModifierContext | null;
  dateKey?: unknown;
}

export type CalorieBreakdown = ReturnType<typeof calculateCalorieBreakdown>;

/** One session of the breakdown; `tier` says which inputs it carries. */
type PricedSession<Tier extends string | null, Inputs = object> = Omit<
  ReturnType<typeof resolveSessionDetails>[number],
  'tier'
> & { tier: Tier } & Inputs;

export type CardioMetDetail = PricedSession<
  'met',
  { met: number; weightKg: number }
>;
export type CardioDetail =
  | PricedSession<'power', { watts: number; efficiency: number }>
  | PricedSession<
      'distance',
      {
        distanceMeters: number;
        speedMps: number;
        climbMeters: number;
        climbKnown: boolean;
        levelCost: number;
        climbCost: number;
        weightKg: number;
      }
    >
  | PricedSession<
      'heartRate',
      {
        heartRate: number;
        vo2Max: number | null;
        grossPerMinute: number;
        restingPerMinute: number;
      }
    >
  | CardioMetDetail
  | PricedSession<null>;

interface TrainingInputs {
  baseCaloriesPerHour: number;
  massFactor: number;
  effortMultiplier: number;
  regionLabel: string | null;
  regionMultiplier: number;
}
export type TrainingDetail =
  | PricedSession<
      'heartRate',
      TrainingInputs & {
        heartRate: number;
        heartRatePercent: number;
        heartRateModel: 'hrr' | 'max';
      }
    >
  | PricedSession<'rpe', TrainingInputs & { rpe: number }>
  | PricedSession<'intensity', TrainingInputs>
  | PricedSession<null>;

interface BodyCategory {
  label: string;
  color: string;
}

const HEART_RATE_COEFFICIENTS = {
  male: {
    base: -55.0969,
    heartRate: 0.6309,
    weight: 0.1988,
    age: 0.2017,
  },
  female: {
    base: -20.4022,
    heartRate: 0.4472,
    weight: -0.1263,
    age: 0.074,
  },
};

// Keytel et al. 2005 mixed model including VO2 max (kJ/min).
const HEART_RATE_VO2_MAX_COEFFICIENTS = {
  male: {
    base: -95.7735,
    heartRate: 0.634,
    vo2Max: 0.404,
    weight: 0.394,
    age: 0.271,
  },
  female: {
    base: -59.3954,
    heartRate: 0.45,
    vo2Max: 0.38,
    weight: 0.103,
    age: 0.274,
  },
};

export const TEF_MULTIPLIER_OFFSET = 0.1;
export const TEF_PROTEIN_RATE = 0.25;
export const TEF_CARB_RATE = 0.08;
export const TEF_FAT_RATE = 0.02;

const PROTEIN_CALORIES_PER_GRAM = 4;
const CARB_CALORIES_PER_GRAM = 4;
const FAT_CALORIES_PER_GRAM = 9;
const DEFAULT_CALCULATION_PROFILE = {
  age: 21,
  weight: 70,
  height: 170,
  gender: 'male',
};
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const normalizeSessionDateKey = (value: unknown): DateKey | null => {
  if (value == null) {
    return null;
  }

  const stringValue = typeof value === 'string' ? value : String(value);
  const trimmed = stringValue.trim();
  if (!DATE_KEY_REGEX.test(trimmed)) {
    return null;
  }

  return trimmed as DateKey;
};

const getSessionsForDate = <S extends { date?: unknown }>(
  sessions: S[] | null | undefined,
  dateKey: unknown
): S[] => {
  const normalizedDateKey =
    normalizeSessionDateKey(dateKey) ?? getTodayDateKey();
  if (!Array.isArray(sessions)) {
    return [];
  }

  return sessions.filter((session) => {
    const sessionDate = normalizeSessionDateKey(session?.date);
    return sessionDate === normalizedDateKey;
  });
};

const normalizeNonNegativeNumber = (value: unknown): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return numeric;
};

const roundToTenth = (value: number): number => Math.round(value * 10) / 10;

const normalizePositiveNumber = (value: unknown, fallback: number): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return fallback;
  }
  return numeric;
};

const normalizeCalculationProfile = (
  userData: UserDataInput = {}
): Pick<UserData, keyof BodyInput | 'stepPace' | 'customStepLengthCm'> => ({
  age: normalizePositiveNumber(userData?.age, DEFAULT_CALCULATION_PROFILE.age),
  weight: normalizePositiveNumber(
    userData?.weight,
    DEFAULT_CALCULATION_PROFILE.weight
  ),
  height: normalizePositiveNumber(
    userData?.height,
    DEFAULT_CALCULATION_PROFILE.height
  ),
  gender: userData?.gender === 'female' ? 'female' : 'male',
  stepPace: normalizeStepPace(userData?.stepPace),
  customStepLengthCm: normalizeCustomStepLengthCm(userData?.customStepLengthCm),
  bodyFatEntries: Array.isArray(userData?.bodyFatEntries)
    ? userData.bodyFatEntries
    : [],
  bodyFatTrackingEnabled: Boolean(userData?.bodyFatTrackingEnabled),
});

// Session HR bounds are canonical in constants/health/heartRate.ts.
const normalizeHeartRate = normalizeSessionHeartRate;

const resolveTefMacroDetails = ({
  proteinGrams,
  carbsGrams,
  fatsGrams,
}: MacroGrams) => {
  const safeProteinGrams = normalizeNonNegativeNumber(proteinGrams);
  const safeCarbsGrams = normalizeNonNegativeNumber(carbsGrams);
  const safeFatsGrams = normalizeNonNegativeNumber(fatsGrams);
  const proteinCalories = safeProteinGrams * PROTEIN_CALORIES_PER_GRAM;
  const carbCalories = safeCarbsGrams * CARB_CALORIES_PER_GRAM;
  const fatCalories = safeFatsGrams * FAT_CALORIES_PER_GRAM;
  const proteinTefCalories = proteinCalories * TEF_PROTEIN_RATE;
  const carbTefCalories = carbCalories * TEF_CARB_RATE;
  const fatTefCalories = fatCalories * TEF_FAT_RATE;
  const rawTotalCalories =
    proteinTefCalories + carbTefCalories + fatTefCalories;

  return {
    proteinGrams: roundToTenth(safeProteinGrams),
    carbsGrams: roundToTenth(safeCarbsGrams),
    fatsGrams: roundToTenth(safeFatsGrams),
    proteinCalories: roundToTenth(proteinCalories),
    carbCalories: roundToTenth(carbCalories),
    fatCalories: roundToTenth(fatCalories),
    proteinTefCalories: roundToTenth(proteinTefCalories),
    carbTefCalories: roundToTenth(carbTefCalories),
    fatTefCalories: roundToTenth(fatTefCalories),
    rawTotalCalories: roundToTenth(rawTotalCalories),
    totalCalories: Math.round(rawTotalCalories),
  };
};

const resolveTargetMacroDetails = ({
  targetCalories,
  weightKg,
  userData,
}: {
  targetCalories: unknown;
  weightKg?: unknown;
  userData?: UserDataInput;
}) => {
  const safeTargetCalories = normalizeNonNegativeNumber(targetCalories);
  const safeWeightKg = normalizeNonNegativeNumber(
    weightKg ?? userData?.weight ?? DEFAULT_CALCULATION_PROFILE.weight
  );
  const recommendation = calculateMacroRecommendations({
    targetCalories: safeTargetCalories,
    macroSplit: userData?.macroRecommendationSplit,
    userData: {
      ...userData,
      weight: safeWeightKg,
    },
  });
  const proteinGrams = recommendation.grams.protein;
  const carbsGrams = recommendation.grams.carbs;
  const fatsGrams = recommendation.grams.fats;
  const carbCalories = carbsGrams * CARB_CALORIES_PER_GRAM;
  const remainingCaloriesForCarbs = roundToTenth(carbCalories);

  return {
    targetCalories: Math.round(safeTargetCalories),
    weightKg: roundToTenth(safeWeightKg),
    proteinGrams: roundToTenth(proteinGrams),
    carbsGrams: roundToTenth(carbsGrams),
    fatsGrams: roundToTenth(fatsGrams),
    remainingCaloriesForCarbs: roundToTenth(remainingCaloriesForCarbs),
    bounds: recommendation.bounds,
    constrainedSplit: recommendation.constrainedSplit,
    isConstrained: recommendation.isConstrained,
    warnings: recommendation.warnings,
    calorieDelta: recommendation.calorieDelta,
  };
};

export const calculateTefFromMacros = ({
  proteinGrams,
  carbsGrams,
  fatsGrams,
}: MacroGrams): number =>
  resolveTefMacroDetails({
    proteinGrams,
    carbsGrams,
    fatsGrams,
  }).totalCalories;

export const calculateTargetTef = ({
  targetCalories,
  weightKg,
}: {
  targetCalories: unknown;
  weightKg?: unknown;
}): number => {
  const macroTargets = resolveTargetMacroDetails({ targetCalories, weightKg });
  return calculateTefFromMacros(macroTargets);
};

export const calculateDynamicTef = ({
  totals,
}: {
  totals?: NutritionTotalsInput | null;
}): number =>
  calculateTefFromMacros({
    proteinGrams: totals?.proteinGrams ?? totals?.protein ?? 0,
    carbsGrams: totals?.carbsGrams ?? totals?.carbs ?? 0,
    fatsGrams: totals?.fatsGrams ?? totals?.fats ?? 0,
  });

const resolveSmartTef = ({
  tefContext,
  userData,
  targetCaloriesSeed,
}: {
  tefContext: TefContext | null | undefined;
  userData: UserDataInput;
  targetCaloriesSeed: number;
}): {
  tefMode: TefMode;
  smartTefCalories: number;
  details:
    | (ReturnType<typeof resolveTefMacroDetails> &
        Partial<ReturnType<typeof resolveTargetMacroDetails>> & {
          source: 'logged-macros' | 'target-macros';
          targetCaloriesSource?: 'context' | 'subtotal-seeded';
          targetCaloriesSeed?: number;
          refinementPasses?: number;
        })
    | null;
} => {
  const smartTefEnabled =
    tefContext?.enabled ?? Boolean(userData?.smartTefEnabled);
  const requestedMode = tefContext?.mode ?? 'off';
  const tefMode = smartTefEnabled ? requestedMode : 'off';

  if (tefMode === 'dynamic') {
    const dynamicDetails = resolveTefMacroDetails({
      proteinGrams:
        tefContext?.totals?.proteinGrams ?? tefContext?.totals?.protein,
      carbsGrams: tefContext?.totals?.carbsGrams ?? tefContext?.totals?.carbs,
      fatsGrams: tefContext?.totals?.fatsGrams ?? tefContext?.totals?.fats,
    });

    return {
      tefMode,
      smartTefCalories: dynamicDetails.totalCalories,
      details: {
        ...dynamicDetails,
        source: 'logged-macros',
      },
    };
  }

  if (tefMode === 'target') {
    const explicitTargetCalories = normalizeNonNegativeNumber(
      tefContext?.targetCalories ?? tefContext?.target
    );
    const hasExplicitTargetCalories = explicitTargetCalories > 0;

    const targetCaloriesBase = normalizeNonNegativeNumber(targetCaloriesSeed);
    let resolvedTargetCalories = hasExplicitTargetCalories
      ? explicitTargetCalories
      : targetCaloriesBase;

    // When no explicit target is provided, iteratively seed TEF from the
    // pre-TEF subtotal to avoid a hidden circular dependency.
    if (!hasExplicitTargetCalories) {
      for (let pass = 0; pass < 2; pass += 1) {
        const seededMacroDetails = resolveTargetMacroDetails({
          targetCalories: resolvedTargetCalories,
          weightKg: tefContext?.weightKg ?? userData?.weight,
          userData,
        });
        const seededTefDetails = resolveTefMacroDetails(seededMacroDetails);
        resolvedTargetCalories =
          targetCaloriesBase + seededTefDetails.totalCalories;
      }
    }

    const targetMacroDetails = resolveTargetMacroDetails({
      targetCalories: resolvedTargetCalories,
      weightKg: tefContext?.weightKg ?? userData?.weight,
      userData,
    });
    const targetTefDetails = resolveTefMacroDetails(targetMacroDetails);

    return {
      tefMode,
      smartTefCalories: targetTefDetails.totalCalories,
      details: {
        ...targetMacroDetails,
        ...targetTefDetails,
        source: 'target-macros',
        targetCaloriesSource: hasExplicitTargetCalories
          ? 'context'
          : 'subtotal-seeded',
        targetCaloriesSeed: Math.round(targetCaloriesBase),
        refinementPasses: hasExplicitTargetCalories ? 0 : 2,
      },
    };
  }

  return {
    tefMode: 'off',
    smartTefCalories: 0,
    details: null,
  };
};

/**
 * Keytel et al. 2005 energy expenditure from heart rate, in kcal/min.
 * With a valid VO2 max the fitness-adjusted ("mixed model") equation is used;
 * otherwise the HR / weight / age-only equation. Both are kJ/min / 4.184.
 */
export const calculateCaloriesPerMinuteFromHeartRate = ({
  heartRate,
  weightKg,
  ageYears,
  gender,
  vo2Max = null,
}: {
  heartRate: unknown;
  weightKg: unknown;
  ageYears: unknown;
  gender?: unknown;
  vo2Max?: unknown;
}): number => {
  const safeHeartRate = normalizeHeartRate(heartRate);
  if (safeHeartRate == null) {
    return 0;
  }

  const safeWeight = normalizeNonNegativeNumber(weightKg);
  const safeAge = normalizeNonNegativeNumber(ageYears);
  const genderKey = gender === 'female' ? 'female' : 'male';
  const safeVo2Max = normalizeVo2Max(vo2Max);

  if (safeVo2Max != null) {
    const vo2Coefficients = HEART_RATE_VO2_MAX_COEFFICIENTS[genderKey];
    const rawVo2Calories =
      vo2Coefficients.base +
      vo2Coefficients.heartRate * safeHeartRate +
      vo2Coefficients.vo2Max * safeVo2Max +
      vo2Coefficients.weight * safeWeight +
      vo2Coefficients.age * safeAge;
    return Math.max(0, rawVo2Calories / 4.184);
  }

  const coefficients = HEART_RATE_COEFFICIENTS[genderKey];
  const rawCalories =
    coefficients.base +
    coefficients.heartRate * safeHeartRate +
    coefficients.weight * safeWeight +
    coefficients.age * safeAge;

  return Math.max(0, rawCalories / 4.184);
};

/** VO2 max that prices an HR cardio session (as of its date), or null. */
export const resolveSessionVo2Max = (
  session: SessionDraft<CardioSession> | null | undefined,
  userData: UserDataInput
): number | null =>
  resolveHeartRateProfile(userData, session?.date).vo2Max ?? null;

const resolveBmrDetails = ({
  age,
  weight,
  height,
  gender,
  bodyFatEntries,
  bodyFatTrackingEnabled,
}: BodyInput): BmrDetails => {
  const normalizedProfile = normalizeCalculationProfile({
    age,
    weight,
    height,
    gender,
    bodyFatEntries,
    bodyFatTrackingEnabled,
  });

  const details: BmrDetails = {
    method: 'mifflin-st-jeor',
    age: normalizedProfile.age,
    weight: normalizedProfile.weight,
    height: normalizedProfile.height,
    gender: normalizedProfile.gender,
    bodyFat: null,
    leanMass: null,
  };

  if (
    normalizedProfile.bodyFatTrackingEnabled &&
    normalizedProfile.bodyFatEntries.length
  ) {
    const latestEntry =
      normalizedProfile.bodyFatEntries[
        normalizedProfile.bodyFatEntries.length - 1
      ];
    const bodyFat = Number(latestEntry?.bodyFat);
    if (Number.isFinite(bodyFat)) {
      const leanMass = normalizedProfile.weight * (1 - bodyFat / 100);
      if (Number.isFinite(leanMass) && leanMass > 0) {
        details.method = 'katch-mcardle';
        details.bodyFat = bodyFat;
        details.leanMass = leanMass;
      }
    }
  }

  return details;
};

export const calculateBMR = ({
  age,
  weight,
  height,
  gender,
  bodyFatEntries,
  bodyFatTrackingEnabled,
}: BodyInput): number => {
  const details = resolveBmrDetails({
    age,
    weight,
    height,
    gender,
    bodyFatEntries,
    bodyFatTrackingEnabled,
  });

  if (details.method === 'katch-mcardle' && details.leanMass != null) {
    return Math.round(370 + 21.6 * details.leanMass);
  }

  if (details.gender === 'male') {
    return Math.round(
      10 * details.weight + 6.25 * details.height - 5 * details.age + 5
    );
  }
  return Math.round(
    10 * details.weight + 6.25 * details.height - 5 * details.age - 161
  );
};

const MAX_PLAUSIBLE_POWER_WATTS = 2000;
const JOULES_PER_KCAL = 4184;
const MINUTES_PER_DAY = 1440;

/** A recorded metric, or null when absent (0 is a real reading). */
const readMetric = (value: unknown): number | null => {
  if (value == null || value === '') {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
};

/**
 * Distance pricing for a real walk / run type, or null when the session has no
 * usable distance. `climbKnown` separates "flat" from "nobody recorded it".
 */
const resolveDistancePricing = ({
  session,
  cardioType,
  weightKg,
}: {
  session: SessionDraft<CardioSession>;
  cardioType: CardioType | undefined;
  weightKg: number;
}) => {
  const seconds = getSessionActiveSeconds(session);
  const metrics = session.metrics ?? {};
  const distanceMeters =
    readMetric(metrics.distanceMeters) ??
    (readMetric(metrics.avgSpeedMps) ?? 0) * seconds;
  const speedMps = distanceMeters / seconds;
  if (!cardioType?.gait || !isPlausibleSpeed(speedMps)) {
    return null;
  }

  const inclinePercent = readMetric(metrics.avgInclinePercent);
  const recordedClimb =
    readMetric(metrics.elevationGainMeters) ??
    (inclinePercent != null ? (distanceMeters * inclinePercent) / 100 : null);
  const climbKnown =
    recordedClimb != null && isPlausibleClimb(recordedClimb, distanceMeters);
  const climbMeters = climbKnown ? recordedClimb : 0;
  const { calories, levelCost, climbCost } = calculateLocomotionCalories({
    gait: cardioType.gait,
    speedMps,
    distanceMeters,
    climbMeters,
    weightKg,
  });

  return {
    calories,
    climbKnown,
    inputs: {
      distanceMeters,
      speedMps,
      climbMeters,
      climbKnown,
      levelCost,
      climbCost,
      weightKg,
    },
  };
};

/**
 * Net burn of a cardio session (above the BMR the day already includes), with
 * the signal that priced it. First match wins:
 *
 * 1. `power`     - measured watts, on types with a known efficiency
 * 2. `distance`  - walk / run distance with a known climb
 * 3. `heartRate` - Keytel (or its VO2 max variant) minus the resting share
 * 4. `distance`  - the same distance assumed flat (never for hilly types)
 * 5. `met`       - the type's MET minus the resting 1.0
 *
 * @returns {{ calories: number, tier: string|null, inputs: object }}
 */
export const resolveCardioPricing = (
  session: SessionDraft<CardioSession>,
  userData: UserDataInput,
  cardioTypes: CardioTypes
): SessionPricing<CardioTier> => {
  const seconds = getSessionActiveSeconds(session);
  if (seconds <= 0) {
    return { calories: 0, tier: null, inputs: {} };
  }

  const price = (
    tier: CardioTier | null,
    calories: number,
    inputs: Record<string, unknown>
  ): SessionPricing<CardioTier> => ({
    calories: Math.max(0, Math.round(calories)),
    tier,
    inputs,
  });
  const minutes = seconds / 60;
  const cardioType = cardioTypes?.[session.type!];
  const {
    weight: weightKg,
    age,
    gender,
  } = normalizeCalculationProfile(userData);

  const watts = readMetric(session.metrics?.avgPowerWatts);
  const efficiency = cardioType?.powerEfficiency;
  if (efficiency && watts! > 0 && watts! <= MAX_PLAUSIBLE_POWER_WATTS) {
    return price('power', (watts! * seconds) / (JOULES_PER_KCAL * efficiency), {
      watts,
      efficiency,
    });
  }

  const distance = resolveDistancePricing({ session, cardioType, weightKg });
  if (distance?.climbKnown) {
    return price('distance', distance.calories, distance.inputs);
  }

  const usesHeartRate = session.effortType === 'heartRate';
  const heartRate = usesHeartRate
    ? normalizeHeartRate(session.averageHeartRate)
    : null;
  if (heartRate != null) {
    const vo2Max = resolveSessionVo2Max(session, userData);
    const grossPerMinute = calculateCaloriesPerMinuteFromHeartRate({
      heartRate,
      weightKg,
      ageYears: age,
      gender,
      vo2Max,
    });
    const restingPerMinute = calculateBMR(userData ?? {}) / MINUTES_PER_DAY;
    return price('heartRate', (grossPerMinute - restingPerMinute) * minutes, {
      heartRate,
      vo2Max,
      grossPerMinute,
      restingPerMinute,
    });
  }

  if (distance && !cardioType!.hilly) {
    return price('distance', distance.calories, distance.inputs);
  }

  // A heart-rate session without a usable reading has no intensity to price:
  // its stored level is a leftover from before the user switched modes.
  const met = usesHeartRate
    ? 0
    : Number(cardioType?.met?.[session.intensity ?? 'moderate']) || 0;
  if (met <= 0) {
    return price(null, 0, {});
  }
  const netMet = Math.max(0, met - 1);
  return price('met', (netMet * weightKg * minutes) / 60, {
    met,
    netMet,
    weightKg,
  });
};

export const calculateCardioCalories = (
  session: SessionDraft<CardioSession>,
  userData: UserDataInput,
  cardioTypes: CardioTypes
): number => resolveCardioPricing(session, userData, cardioTypes).calories;

const getTotalCardioBurnFromSessions = (
  sessionsForDate: CardioSession[],
  userData: UserDataInput,
  cardioTypes: CardioTypes
): number =>
  (Array.isArray(sessionsForDate) ? sessionsForDate : []).reduce(
    (total, session) =>
      total + calculateCardioCalories(session, userData, cardioTypes),
    0
  );

export const getTotalCardioBurnForDate = (
  userData: UserDataInput,
  cardioTypes: CardioTypes,
  dateKey: unknown
): number =>
  getTotalCardioBurnFromSessions(
    getSessionsForDate(userData?.cardioSessions, dateKey),
    userData,
    cardioTypes
  );

/**
 * How much heavier or lighter than the 75 kg reference this user lifts:
 * lean mass when body-fat tracking knows it, else body weight.
 */
export const resolveTrainingMassFactor = (userData: UserDataInput): number => {
  const { weight, leanMass } = resolveBmrDetails(userData ?? {});
  const { min, max } = TRAINING_MASS_FACTOR_BOUNDS;
  const ratio =
    leanMass != null
      ? leanMass / TRAINING_REFERENCE_LEAN_MASS_KG
      : weight / TRAINING_REFERENCE_WEIGHT_KG;
  return Math.min(Math.max(ratio, min), max);
};

/**
 * Effort of a heart-rate lifting session, or null without a usable reading.
 * Straining spikes heart rate without matching oxygen use, so heart rate only
 * scales the type's rate here; it never prices the session directly.
 */
const resolveTrainingHeartRateEffort = (
  session: SessionDraft<TrainingSession>,
  userData: UserDataInput
): TrainingEffort | null => {
  const heartRate = normalizeHeartRate(session.averageHeartRate);
  const profile = resolveHeartRateProfile(userData, session.date);
  if (heartRate == null || profile.maxHr == null) {
    return null;
  }
  const share = profile.hasPersonalZones
    ? (heartRate - profile.restingHr!) / (profile.maxHr - profile.restingHr!)
    : heartRate / profile.maxHr;
  return {
    multiplier: profile.hasPersonalZones
      ? getReserveEffortMultiplier(share)
      : getMaxEffortMultiplier(share),
    heartRate,
    heartRatePercent: Math.round(share * 100),
    heartRateModel: profile.hasPersonalZones ? 'hrr' : 'max',
  };
};

/**
 * Net burn of a training session (above the BMR the day already includes):
 * type rate at 75 kg x mass x effort x body region x active hours. Effort
 * comes from heart rate, else RPE, else the picked intensity.
 *
 * @returns {{ calories: number, tier: 'heartRate'|'rpe'|'intensity'|null, inputs: object }}
 */
export const resolveTrainingPricing = (
  session: SessionDraft<TrainingSession>,
  userData: UserDataInput,
  trainingTypes: TrainingTypes
): SessionPricing<TrainingTier> => {
  const hours = getSessionActiveHours(session);
  if (hours <= 0) {
    return { calories: 0, tier: null, inputs: {} };
  }

  let tier: TrainingTier;
  let effort: TrainingEffort | null;
  if (session.effortType === 'heartRate') {
    tier = 'heartRate';
    effort = resolveTrainingHeartRateEffort(session, userData);
    if (!effort) {
      return { calories: 0, tier: null, inputs: {} };
    }
  } else {
    const rpe = normalizeRpe(session.rpe);
    tier = rpe != null ? 'rpe' : 'intensity';
    effort =
      rpe != null
        ? { multiplier: getRpeMultiplier(rpe), rpe }
        : {
            multiplier:
              TRAINING_INTENSITY_MULTIPLIERS[session.intensity!] ??
              TRAINING_INTENSITY_MULTIPLIERS.moderate,
          };
  }

  const { multiplier: effortMultiplier, ...effortInputs } = effort;
  const region = getBodyRegion(session.bodyRegion);
  const baseCaloriesPerHour =
    Number(trainingTypes?.[session.type!]?.caloriesPerHour) || 0;
  const massFactor = resolveTrainingMassFactor(userData);
  const regionMultiplier = region?.multiplier ?? 1;

  return {
    calories: Math.round(
      baseCaloriesPerHour *
        massFactor *
        effortMultiplier *
        regionMultiplier *
        hours
    ),
    tier,
    inputs: {
      ...effortInputs,
      baseCaloriesPerHour,
      massFactor,
      effortMultiplier,
      regionLabel: region?.label ?? null,
      regionMultiplier,
    },
  };
};

export const calculateTrainingSessionCalories = (
  session: SessionDraft<TrainingSession>,
  userData: UserDataInput,
  trainingTypes: TrainingTypes
): number => resolveTrainingPricing(session, userData, trainingTypes).calories;

export const getTotalTrainingBurnForDate = (
  userData: UserDataInput,
  trainingTypes: TrainingTypes,
  dateKey: unknown
): number =>
  getTotalTrainingBurnFromSessions(
    getSessionsForDate(userData?.trainingSessions, dateKey),
    userData,
    trainingTypes
  );

const getTotalTrainingBurnFromSessions = (
  sessionsForDate: TrainingSession[],
  userData: UserDataInput,
  trainingTypes: TrainingTypes
): number =>
  (Array.isArray(sessionsForDate) ? sessionsForDate : []).reduce(
    (total, session) =>
      total +
      calculateTrainingSessionCalories(session, userData, trainingTypes),
    0
  );

const resolveStepDetailsForBreakdown = ({
  steps,
  stepMetrics,
  dateKey,
  normalizedUserData,
  cardioSessions,
  cardioTypes,
}: Pick<
  BreakdownOptions,
  'steps' | 'stepMetrics' | 'dateKey' | 'cardioTypes'
> & { normalizedUserData: UserDataInput; cardioSessions: CardioSession[] }) =>
  resolveStepDetailsForDay({
    steps,
    stepMetrics,
    dateKey,
    userData: normalizedUserData,
    cardioSessions,
    cardioTypes,
  });

/**
 * Per-session lines for the breakdown. Each one spreads the pricing result
 * that produced its calories, so the explanation can never disagree with
 * `cardioBurn` / `trainingBurn`.
 */
const resolveSessionDetails = <S extends Session>({
  sessions,
  types,
  fallbackLabel,
  resolvePricing,
}: {
  sessions: S[];
  types: Record<string, { label: string }> | null | undefined;
  fallbackLabel: string;
  resolvePricing: (session: S) => SessionPricing<string>;
}) =>
  sessions
    .filter((session) => getSessionActiveSeconds(session) > 0)
    .map((session) => {
      const { calories, tier, inputs } = resolvePricing(session);
      return {
        typeKey: session.type,
        typeLabel:
          types?.[session.type]?.label ?? session.type ?? fallbackLabel,
        effortType: session.effortType ?? 'intensity',
        intensityKey: session.intensity ?? 'moderate',
        heartRateSource: session.heartRateSource ?? null,
        durationMinutes: getSessionActiveMinutes(session),
        calories,
        tier,
        ...inputs,
      };
    });

const resolveEpocDetails = ({
  normalizedUserData,
  trainingTypes,
  cardioTypes,
  resolvedDateKey,
}: Pick<BreakdownOptions, 'cardioTypes' | 'trainingTypes'> & {
  normalizedUserData: UserDataInput;
  resolvedDateKey: DateKey;
}) => {
  const epocEnabled = normalizedUserData?.epocEnabled ?? true;

  const resolveTrainingSessionCarryover = (session: TrainingSession) => {
    if (!epocEnabled) {
      return { totalCalories: 0, windowMinutes: 0 };
    }

    const exerciseCalories = calculateTrainingSessionCalories(
      session,
      normalizedUserData,
      trainingTypes
    );

    return resolveTrainingSessionEpoc({
      session,
      exerciseCalories,
      trainingType: trainingTypes?.[session?.type],
      userData: normalizedUserData,
    });
  };

  const resolveCardioSessionCarryover = (session: CardioSession) => {
    if (!epocEnabled) {
      return { totalCalories: 0, windowMinutes: 0 };
    }

    const exerciseCalories = calculateCardioCalories(
      session,
      normalizedUserData,
      cardioTypes
    );

    return resolveCardioSessionEpoc({
      session,
      exerciseCalories,
      cardioType: cardioTypes?.[session?.type],
      userData: normalizedUserData,
    });
  };

  const trainingEpocAllocation = getCarryoverForDateFromSessions({
    dateKey: resolvedDateKey,
    sessions: normalizedUserData?.trainingSessions,
    resolveCarryover: resolveTrainingSessionCarryover,
  });
  const cardioEpocAllocation = getCarryoverForDateFromSessions({
    dateKey: resolvedDateKey,
    sessions: normalizedUserData?.cardioSessions,
    resolveCarryover: resolveCardioSessionCarryover,
  });

  const trainingEpoc = Math.round(
    Number(trainingEpocAllocation?.totalCalories) || 0
  );
  const cardioEpoc = Math.round(
    Number(cardioEpocAllocation?.totalCalories) || 0
  );
  const epocCalories = Math.round(trainingEpoc + cardioEpoc);

  const trainingEpocFromToday = Math.round(
    (trainingEpocAllocation?.allocations ?? [])
      .filter((allocation) => allocation?.sourceDate === resolvedDateKey)
      .reduce((sum, allocation) => sum + (Number(allocation?.calories) || 0), 0)
  );
  const cardioEpocFromToday = Math.round(
    (cardioEpocAllocation?.allocations ?? [])
      .filter((allocation) => allocation?.sourceDate === resolvedDateKey)
      .reduce((sum, allocation) => sum + (Number(allocation?.calories) || 0), 0)
  );
  const epocFromTodaySessions = Math.round(
    trainingEpocFromToday + cardioEpocFromToday
  );

  return {
    epocEnabled,
    epocCalories,
    trainingEpoc,
    cardioEpoc,
    epocFromTodaySessions,
    epocCarryInCalories: Math.round(epocCalories - epocFromTodaySessions),
    trainingEpocDetails: trainingEpocAllocation?.allocations ?? [],
    cardioEpocDetails: cardioEpocAllocation?.allocations ?? [],
  };
};

export const calculateCalorieBreakdown = ({
  steps,
  stepMetrics,
  isTrainingDay,
  userData,
  bmr,
  cardioTypes,
  trainingTypes,
  tefContext,
  adaptiveThermogenesisContext,
  customTdeeModifierContext,
  dateKey,
}: BreakdownOptions) => {
  void isTrainingDay;
  const normalizedProfile = normalizeCalculationProfile(userData);
  const normalizedUserData = {
    ...userData,
    ...normalizedProfile,
  };

  const bmrDetails = resolveBmrDetails(normalizedUserData);
  const resolvedDateKey = normalizeSessionDateKey(dateKey) ?? getTodayDateKey();
  const trainingSessions = getSessionsForDate(
    normalizedUserData?.trainingSessions,
    resolvedDateKey
  );
  const trainingDurationMinutes = trainingSessions.reduce(
    (total, session) => total + getSessionActiveMinutes(session),
    0
  );
  const trainingDuration = roundToTenth(trainingDurationMinutes / 60);
  const cardioSessions = getSessionsForDate(
    normalizedUserData?.cardioSessions,
    resolvedDateKey
  );
  const stepDetails = resolveStepDetailsForBreakdown({
    steps,
    stepMetrics,
    dateKey: resolvedDateKey,
    normalizedUserData,
    cardioSessions,
    cardioTypes,
  });
  const multipliers =
    normalizedUserData.activityMultipliers ?? DEFAULT_ACTIVITY_MULTIPLIERS;
  const dailyNeatOverride =
    normalizedUserData.dailyNeatOverrides?.[resolvedDateKey] ?? null;
  const hasDailyNeatOverride =
    dailyNeatOverride != null &&
    Number.isFinite(Number(dailyNeatOverride?.multiplier));
  const dailyNeatOverrideMultiplier = hasDailyNeatOverride
    ? clampCustomActivityMultiplier(Number(dailyNeatOverride.multiplier))
    : null;
  const rawActivityMultiplier = hasDailyNeatOverride
    ? dailyNeatOverrideMultiplier!
    : isTrainingDay
      ? (multipliers.training ?? DEFAULT_ACTIVITY_MULTIPLIERS.training)
      : (multipliers.rest ?? DEFAULT_ACTIVITY_MULTIPLIERS.rest);
  const trainingBurn = Math.round(
    getTotalTrainingBurnFromSessions(
      trainingSessions,
      normalizedUserData,
      trainingTypes
    )
  );
  const trainingCaloriesPerHour =
    trainingDuration > 0 ? Math.round(trainingBurn / trainingDuration) : 0;
  const trainingTypeLabel =
    trainingSessions.length === 0
      ? 'No Training'
      : trainingSessions.length === 1
        ? (trainingTypes?.[trainingSessions[0]?.type]?.label ??
          trainingSessions[0]?.type ??
          'Training')
        : `${trainingSessions.length} sessions`;
  const cardioBurn = Math.round(
    getTotalCardioBurnFromSessions(
      cardioSessions,
      normalizedUserData,
      cardioTypes
    )
  );
  const cardioDetails = resolveSessionDetails({
    sessions: cardioSessions,
    types: cardioTypes,
    fallbackLabel: 'Cardio',
    resolvePricing: (session) =>
      resolveCardioPricing(session, normalizedUserData, cardioTypes),
  });
  const trainingDetails = resolveSessionDetails({
    sessions: trainingSessions,
    types: trainingTypes,
    fallbackLabel: 'Training',
    resolvePricing: (session) =>
      resolveTrainingPricing(session, normalizedUserData, trainingTypes),
  });
  const epocDetails = resolveEpocDetails({
    normalizedUserData,
    trainingTypes,
    cardioTypes,
    resolvedDateKey,
  });
  const {
    epocEnabled,
    epocCalories,
    trainingEpoc,
    cardioEpoc,
    epocFromTodaySessions,
    epocCarryInCalories,
    trainingEpocDetails,
    cardioEpocDetails,
  } = epocDetails;
  const tefOffsetApplied =
    tefContext?.mode &&
    tefContext.mode !== 'off' &&
    (tefContext?.enabled ?? Boolean(userData?.smartTefEnabled))
      ? TEF_MULTIPLIER_OFFSET
      : 0;
  const effectiveActivityMultiplier = Math.max(
    0,
    rawActivityMultiplier - tefOffsetApplied
  );
  const baseActivity = Math.round(bmr * effectiveActivityMultiplier);
  const subtotalBeforeSmartTef = Math.round(
    bmr +
      baseActivity +
      stepDetails.calories +
      trainingBurn +
      cardioBurn +
      epocCalories
  );
  const {
    tefMode,
    smartTefCalories,
    details: smartTefDetails,
  } = resolveSmartTef({
    tefContext,
    userData: normalizedUserData,
    targetCaloriesSeed: subtotalBeforeSmartTef,
  });
  const unmodifiedBaselineTotal = Math.round(
    subtotalBeforeSmartTef + smartTefCalories
  );
  const customTdeeModifier = resolveCustomTdeeModifier({
    userData: normalizedUserData,
    customTdeeModifierContext,
  });
  const customTdeeModifierCalories = customTdeeModifier.enabled
    ? calculateCustomTdeeModifierCalories(
        unmodifiedBaselineTotal,
        customTdeeModifier.percent
      )
    : 0;
  const baselineTotal = Math.max(
    0,
    Math.round(unmodifiedBaselineTotal + customTdeeModifierCalories)
  );
  const adaptiveThermogenesisMode = resolveAdaptiveThermogenesisMode({
    userData: normalizedUserData,
    adaptiveThermogenesisContext,
  });
  const adaptiveThermogenesis = computeAdaptiveThermogenesis({
    mode: adaptiveThermogenesisMode,
    selectedGoal: normalizedUserData?.selectedGoal,
    goalDurationDays: (normalizedUserData as { goalDurationDays?: unknown })
      ?.goalDurationDays,
    goalChangedAt: normalizedUserData?.goalChangedAt,
    dateKey: resolvedDateKey,
    dailySnapshots: normalizedUserData?.dailySnapshots,
    weightEntries: normalizedUserData?.weightEntries,
    adaptiveSmoothingEnabled:
      normalizedUserData?.adaptiveThermogenesisSmoothingEnabled,
    adaptiveSmoothingMethod:
      normalizedUserData?.adaptiveThermogenesisSmoothingMethod,
    adaptiveSmoothingWindowDays:
      normalizedUserData?.adaptiveThermogenesisSmoothingWindowDays,
  });
  const adaptiveThermogenesisCorrection = Math.round(
    Number(adaptiveThermogenesis?.correction) || 0
  );
  const total = Math.round(baselineTotal + adaptiveThermogenesisCorrection);

  return {
    total,
    baselineTotal,
    unmodifiedBaselineTotal,
    customTdeeModifierEnabled: customTdeeModifier.enabled,
    customTdeeModifierPercent: customTdeeModifier.percent,
    customTdeeModifierCalories,
    adjustedTotal: total,
    adaptiveThermogenesisMode,
    adaptiveThermogenesisCorrection,
    adaptiveThermogenesis,
    bmr,
    baseActivity,
    activityMultiplier: rawActivityMultiplier,
    rawActivityMultiplier,
    dailyNeatOverrideApplied: hasDailyNeatOverride,
    dailyNeatOverrideMultiplier,
    dailyNeatOverridePresetKey: hasDailyNeatOverride
      ? String(dailyNeatOverride?.presetKey ?? '').trim() || null
      : null,
    dailyNeatOverrideLabel: hasDailyNeatOverride
      ? String(dailyNeatOverride?.label ?? '').trim() || null
      : null,
    effectiveActivityMultiplier,
    tefOffsetApplied,
    tefMode,
    smartTefCalories,
    smartTefDetails,
    stepCalories: stepDetails.calories,
    stepDetails,
    estimatedSteps: stepDetails.estimatedSteps,
    originalEstimatedSteps: stepDetails.originalEstimatedSteps,
    deductedSteps: stepDetails.deductedSteps,
    remainingEstimatedSteps: stepDetails.remainingEstimatedSteps,
    stepOverlapSessionsCount: stepDetails.stepOverlapSessionsCount,
    stepOverlapApplicableSessionsCount:
      stepDetails.stepOverlapApplicableSessionsCount,
    stepOverlapSessions: stepDetails.stepOverlapSessions,
    trainingBurn,
    trainingDuration,
    trainingCaloriesPerHour,
    trainingTypeLabel,
    trainingDetails: trainingDetails as TrainingDetail[],
    cardioBurn,
    cardioDetails: cardioDetails as CardioDetail[],
    epocEnabled,
    epocCalories,
    trainingEpoc,
    cardioEpoc,
    epocFromTodaySessions,
    epocCarryInCalories,
    trainingEpocDetails,
    cardioEpocDetails,
    bmrDetails,
  };
};

export const calculateTDEE = (options: BreakdownOptions): number =>
  calculateCalorieBreakdown(options).total;

export { isGoalKey };

export const resolveGoalCalorieDelta = (
  goal: unknown,
  deltaOverride: SurplusKcal | null = null
): SurplusKcal => {
  if (deltaOverride != null) {
    const numericOverride = Number(deltaOverride);
    if (!Number.isFinite(numericOverride)) {
      return 0 as SurplusKcal;
    }

    return Math.round(numericOverride) as SurplusKcal;
  }

  const normalizedGoal = String(goal ?? '').trim();
  return isGoalKey(normalizedGoal)
    ? GOAL_DEFINITIONS[normalizedGoal].calorieDelta
    : (0 as SurplusKcal);
};

export const calculateGoalCalories = (
  tdee: unknown,
  goal: unknown,
  deltaOverride: SurplusKcal | null = null
): number => {
  const normalizedTdee = Number.isFinite(Number(tdee)) ? Number(tdee) : 0;
  const calorieDelta = resolveGoalCalorieDelta(goal, deltaOverride);
  return Math.round(normalizedTdee + calorieDelta);
};

/**
 * Canonical "which TEF mode does this user actually see?" resolver.
 *
 * Smart TEF's Target option exists for users who only use the app to deduce
 * their expenditure (TDEE) and never log food: with no logged macros, dynamic
 * mode collapses to a zero TEF (only the NEAT offset applies), so those users
 * run target mode instead. This resolver mirrors the persisted display
 * settings (`smartTefQuickEstimatesTargetMode` is the master target flag;
 * `smartTefLiveCardTargetMode` only scopes the hero/live card) so the recorded
 * daily snapshot, the ledger breakdown, the hero and the quick estimates all
 * agree on one mode.
 *
 * @returns {'off' | 'dynamic' | 'target'}
 */
export const resolveUserTefDisplayMode = (userData: UserDataInput): TefMode => {
  if (!userData?.smartTefEnabled) {
    return 'off';
  }
  return (userData?.smartTefQuickEstimatesTargetMode ?? true)
    ? 'target'
    : 'dynamic';
};

/**
 * Build a `tefContext` for an explicit mode. Off/dynamic are pinned with
 * `enabled: false` / `enabled: true` because `resolveSmartTef` otherwise falls
 * back to the *current* `userData.smartTefEnabled` flag.
 */
export const buildTefContextForMode = (
  mode: unknown,
  { nutritionTotals }: { nutritionTotals?: NutritionTotalsInput | null } = {}
): TefContext => {
  if (mode === 'target') {
    return { mode: 'target', enabled: true };
  }
  if (mode === 'dynamic') {
    return { mode: 'dynamic', enabled: true, totals: nutritionTotals ?? {} };
  }
  return { mode: 'off', enabled: false };
};

/** Convenience wrapper: resolve this user's display mode, then build its context. */
export const buildDisplayTefContext = (
  userData: UserDataInput,
  options: { nutritionTotals?: NutritionTotalsInput | null } = {}
): TefContext =>
  buildTefContextForMode(resolveUserTefDisplayMode(userData), options);

/**
 * Single source of truth for the goal-seeded TEF refinement.
 *
 * In target mode the TEF is estimated from the goal's target macros, which are
 * derived from the goal-target calories — a chicken-and-egg loop. This runs the
 * bounded 2-pass refinement the store's `calculateTargetForGoal` action has
 * always used, so the daily snapshot, the ledger breakdown modal and the hero
 * all resolve the *same* target-mode TDEE.
 */
export const calculateGoalSeededBreakdown = ({
  steps,
  stepMetrics,
  isTrainingDay,
  userData,
  bmr,
  cardioTypes,
  trainingTypes,
  tefContext,
  adaptiveThermogenesisContext,
  customTdeeModifierContext,
  dateKey,
  goalKey,
  goalDeltaOverride = null,
}: BreakdownOptions & {
  goalKey?: string | null;
  goalDeltaOverride?: SurplusKcal | null;
}): CalorieBreakdown => {
  let breakdown = calculateCalorieBreakdown({
    steps,
    stepMetrics,
    isTrainingDay,
    userData,
    bmr,
    cardioTypes,
    trainingTypes,
    tefContext,
    adaptiveThermogenesisContext,
    customTdeeModifierContext,
    dateKey,
  });

  const shouldResolveTargetCalories =
    tefContext?.mode === 'target' &&
    !Number.isFinite(Number(tefContext?.targetCalories));

  if (shouldResolveTargetCalories) {
    for (let pass = 0; pass < 2; pass += 1) {
      const targetCaloriesForTef = calculateGoalCalories(
        breakdown.total,
        goalKey,
        goalDeltaOverride
      );

      breakdown = calculateCalorieBreakdown({
        steps,
        stepMetrics,
        isTrainingDay,
        userData,
        bmr,
        cardioTypes,
        trainingTypes,
        tefContext: { ...tefContext, targetCalories: targetCaloriesForTef },
        adaptiveThermogenesisContext,
        customTdeeModifierContext,
        dateKey,
      });
    }
  }

  return breakdown;
};

/**
 * Calculate BMI (Body Mass Index)
 * Formula: weight (kg) / height (m)²
 */
export const calculateBMI = (
  weight: unknown,
  height: unknown
): number | null => {
  const safeWeight = Number(weight);
  const safeHeight = Number(height);
  if (
    !Number.isFinite(safeWeight) ||
    !Number.isFinite(safeHeight) ||
    safeHeight <= 0
  ) {
    return null;
  }
  const heightInMeters = safeHeight / 100;
  return safeWeight / (heightInMeters * heightInMeters);
};

/**
 * Get BMI category based on value
 */
export const getBMICategory = (
  bmi: number | null | undefined
): BodyCategory => {
  if (!Number.isFinite(bmi)) return { label: 'Unknown', color: 'slate' };
  if (bmi < 18.5) return { label: 'Underweight', color: 'blue' };
  if (bmi < 25) return { label: 'Normal', color: 'green' };
  if (bmi < 30) return { label: 'Overweight', color: 'yellow' };
  return { label: 'Obese', color: 'red' };
};

/**
 * Calculate FFMI (Fat-Free Mass Index)
 * Formula: lean mass (kg) / height (m)² + 6.1 × (1.8 - height in m)
 * Requires body fat percentage to calculate lean mass
 */
export const calculateFFMI = (
  weight: unknown,
  height: unknown,
  bodyFatPercent: unknown
): { raw: number; normalized: number; leanMass: number } | null => {
  const safeWeight = Number(weight);
  const safeHeight = Number(height);
  const safeBodyFat = Number(bodyFatPercent);

  if (
    !Number.isFinite(safeWeight) ||
    !Number.isFinite(safeHeight) ||
    !Number.isFinite(safeBodyFat) ||
    safeHeight <= 0 ||
    safeBodyFat < 0 ||
    safeBodyFat >= 100
  ) {
    return null;
  }

  const heightInMeters = safeHeight / 100;
  const leanMass = safeWeight * (1 - safeBodyFat / 100);
  const rawFFMI = leanMass / (heightInMeters * heightInMeters);
  // Normalized FFMI (adjusted for height)
  const normalizedFFMI = rawFFMI + 6.1 * (1.8 - heightInMeters);

  return {
    raw: rawFFMI,
    normalized: normalizedFFMI,
    leanMass,
  };
};

/**
 * Get FFMI category based on normalized value (for males)
 * Female ranges are roughly 2-3 points lower
 */
export const getFFMICategory = (
  ffmi: number | null | undefined,
  gender: string = 'male'
): BodyCategory => {
  if (!Number.isFinite(ffmi)) return { label: 'Unknown', color: 'slate' };

  // Adjust thresholds for females (roughly 2-3 points lower)
  const offset = gender === 'female' ? 2.5 : 0;

  if (ffmi < 18 - offset) return { label: 'Below average', color: 'blue' };
  if (ffmi < 20 - offset) return { label: 'Average', color: 'slate' };
  if (ffmi < 22 - offset) return { label: 'Above average', color: 'green' };
  if (ffmi < 23 - offset) return { label: 'Excellent', color: 'emerald' };
  if (ffmi < 25 - offset) return { label: 'Elite', color: 'purple' };
  if (ffmi < 27 - offset) return { label: 'Pro-level', color: 'amber' };
  return { label: 'Suspiciously high', color: 'red' };
};
