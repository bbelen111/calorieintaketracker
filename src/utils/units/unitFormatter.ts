// The one place units are converted and written out.
//
// Canonical values are kg, cm, km, g and kcal. Everything here converts FROM a
// canonical value for display, or back TO one from a picker. Rules:
//
// - Convert from the unrounded canonical value and round last.
// - Formatters never clamp; range limits belong to the pickers and sanitizers.
// - Metric output matches what the app printed before units existed.
// - `fromPicker(value, original)` returns `original` untouched when the picker
//   still shows it, so opening an entry and saving it never changes it.
import {
  DEFAULT_UNIT_PREFERENCES,
  normalizeUnitPreferences,
} from '../../constants/units/units.ts';
import {
  STEP_LENGTH_MAX_CM,
  STEP_LENGTH_MIN_CM,
} from '../../constants/activity/stepBurn.ts';
import { formatOne } from '../formatting/format.ts';
import { MAX_WEIGHT_KG, MIN_WEIGHT_KG } from '../measurements/weight.ts';
import { HEIGHT_MAX, HEIGHT_MIN } from '../measurements/profile.ts';
import type { UnitPreferences } from '../../types/userData.ts';

interface TextOptions {
  digits?: number;
  space?: boolean;
  fallback?: string;
}

interface PartsOptions {
  /** Decimals to always show; `null` trims a trailing `.0`. */
  fixed?: number | null;
}

interface EnergyOptions {
  grouping?: boolean;
  signed?: boolean;
  fallback?: string;
}

export const KG_PER_LB = 0.45359237;
export const LB_PER_STONE = 14;
export const CM_PER_INCH = 2.54;
export const INCHES_PER_FOOT = 12;
export const FEET_PER_METRE = 3.28084;
export const KM_PER_MILE = 1.609344;
export const GRAMS_PER_OUNCE = 28.349523125;
export const KJ_PER_KCAL = 4.184;

const DASH = '—';

const toFinite = (value: unknown): number | null => {
  if (value == null || value === '') {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

/** Half-up rounding shared by displays and pickers so they always agree. */
export const roundTo = (value: unknown, decimals = 0): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return NaN;
  }
  const factor = 10 ** decimals;
  const rounded =
    Math.round((numeric + Math.sign(numeric) * Number.EPSILON) * factor) /
    factor;
  return rounded === 0 ? 0 : rounded;
};

/** Up to one decimal, without a trailing `.0`. */
const trimOne = (value: number): string => {
  const rounded = roundTo(value, 1);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
};

const withUnit = (value: string, unit: string, space = true): string =>
  `${value}${space ? ' ' : ''}${unit}`;

// --- Body weight -------------------------------------------------------------

/** Whole stone + remaining pounds (1 decimal); 13.96 lb carries a stone. */
export const kgToStoneParts = (
  kg: unknown
): { stone: number; pounds: number } => {
  const totalPounds = roundTo(Number(kg) / KG_PER_LB, 1);
  const stone = Math.floor(totalPounds / LB_PER_STONE);
  return {
    stone,
    pounds: roundTo(totalPounds - stone * LB_PER_STONE, 1),
  };
};

const createBodyWeight = (unit: UnitPreferences['bodyWeight']) => {
  const isStone = unit === 'st';
  // Absolute values in stone mode are written "11 st 10.2 lb"; changes, rates
  // and picker values are in pounds.
  const linearUnit = unit === 'kg' ? 'kg' : 'lb';
  const kgPerLinear = unit === 'kg' ? 1 : KG_PER_LB;

  const toNumber = (kg: unknown): number | null => {
    const numeric = toFinite(kg);
    return numeric == null ? null : numeric / kgPerLinear;
  };

  /** `{ value, unit }` for surfaces that style the number and unit apart. */
  const parts = (
    kg: unknown,
    { fixed = null }: PartsOptions = {}
  ): { value: string; unit: string } | null => {
    const numeric = toFinite(kg);
    if (numeric == null) {
      return null;
    }
    if (isStone) {
      const { stone, pounds } = kgToStoneParts(numeric);
      const poundsText =
        fixed != null ? pounds.toFixed(fixed) : trimOne(pounds);
      return { value: `${stone} st ${poundsText}`, unit: 'lb' };
    }
    const converted = numeric / kgPerLinear;
    return {
      value: fixed != null ? converted.toFixed(fixed) : trimOne(converted),
      unit: linearUnit,
    };
  };

  const format = (
    kg: unknown,
    {
      space = true,
      fixed = null,
      fallback = DASH,
    }: Omit<TextOptions, 'digits'> & PartsOptions = {}
  ): string => {
    const resolved = parts(kg, { fixed });
    if (!resolved) {
      return fallback;
    }
    return withUnit(resolved.value, resolved.unit, isStone ? true : space);
  };

  /** Unsigned magnitude of a change, e.g. `0.15 kg`. */
  const formatAmount = (
    kg: unknown,
    { digits = 1, space = true }: TextOptions = {}
  ): string => {
    const converted = toNumber(kg);
    return converted == null
      ? ''
      : withUnit(Math.abs(converted).toFixed(digits), linearUnit, space);
  };

  /** Signed change, e.g. `+0.4 kg`. Empty for non-finite input. */
  const formatDelta = (
    kg: unknown,
    { digits = 1, space = true }: TextOptions = {}
  ): string => {
    const converted = toNumber(kg);
    if (converted == null) {
      return '';
    }
    const sign = converted > 0 ? '+' : converted < 0 ? '-' : '';
    return withUnit(
      `${sign}${Math.abs(converted).toFixed(digits)}`,
      linearUnit,
      space
    );
  };

  /** Signed weekly rate, e.g. `+0.25 kg/wk`; zero reads `0.0 kg/wk`. */
  const formatRate = (
    kgPerWeek: unknown,
    { digits = 2, per = 'wk' }: { digits?: number; per?: string } = {}
  ): string => {
    const converted = toNumber(kgPerWeek);
    if (converted == null || converted === 0) {
      return `0.0 ${linearUnit}/${per}`;
    }
    const sign = converted > 0 ? '+' : '';
    return `${sign}${converted.toFixed(digits)} ${linearUnit}/${per}`;
  };

  /** Chart axis label (no unit in kg / lb, compact stone otherwise). */
  const formatTick = (kg: unknown): string => {
    const numeric = toFinite(kg);
    if (numeric == null) {
      return '';
    }
    if (isStone) {
      const total = Math.round(numeric / KG_PER_LB);
      return `${Math.floor(total / LB_PER_STONE)}st ${total % LB_PER_STONE}`;
    }
    return trimOne(numeric / kgPerLinear);
  };

  const pickerStep = isStone ? 0.5 : 0.1;
  const targetStep = unit === 'kg' ? 0.5 : 1;

  /** The value a picker shows for a canonical weight (lb in stone mode). */
  const toPicker = (kg: unknown): number | null => {
    const converted = toNumber(kg);
    if (converted == null) {
      return null;
    }
    return isStone ? roundTo(converted * 2, 0) / 2 : roundTo(converted, 1);
  };

  const fromPicker = (
    value: unknown,
    originalKg: unknown = null
  ): number | null => {
    const numeric = toFinite(value);
    if (numeric == null) {
      return toFinite(originalKg);
    }
    const original = toFinite(originalKg);
    if (original != null && toPicker(original) === numeric) {
      return original;
    }
    const kg = roundTo(numeric * kgPerLinear, 2);
    return Math.min(Math.max(kg, MIN_WEIGHT_KG), MAX_WEIGHT_KG);
  };

  /** The next round target up or down from a weight, in the user's unit. */
  const stepTarget = (kg: number, direction: 1 | -1): number => {
    const steps = (toPicker(kg) ?? 0) / targetStep;
    const next =
      direction > 0
        ? Math.floor(steps + 0.001) + 1
        : Math.ceil(steps - 0.001) - 1;
    return fromPicker(next * targetStep) ?? kg;
  };

  return {
    unit,
    linearUnit,
    isStone,
    stepTarget,
    // Decimals the averaging helpers keep: kg keeps today's one decimal, other
    // units need two so the converted figure rounds correctly.
    mathPrecision: unit === 'kg' ? 1 : 2,
    pickerStep,
    pickerRange: {
      min: toPicker(MIN_WEIGHT_KG) ?? MIN_WEIGHT_KG,
      max: toPicker(MAX_WEIGHT_KG) ?? MAX_WEIGHT_KG,
    },
    toNumber,
    parts,
    format,
    formatAmount,
    formatDelta,
    formatRate,
    formatTick,
    toPicker,
    fromPicker,
  };
};

// --- Height ------------------------------------------------------------------

export const cmToFeetInches = (
  cm: unknown
): { feet: number; inches: number } => {
  const totalInches = Math.round(Number(cm) / CM_PER_INCH);
  return {
    feet: Math.floor(totalInches / INCHES_PER_FOOT),
    inches: totalInches % INCHES_PER_FOOT,
  };
};

const createHeight = (unit: UnitPreferences['height']) => {
  const isFeet = unit === 'ft';

  const format = (
    cm: unknown,
    { fallback = DASH }: Pick<TextOptions, 'fallback'> = {}
  ): string => {
    const numeric = toFinite(cm);
    if (numeric == null) {
      return fallback;
    }
    if (isFeet) {
      const { feet, inches } = cmToFeetInches(numeric);
      return `${feet}′${inches}″`;
    }
    return `${numeric} cm`;
  };

  const fromParts = (
    feet: unknown,
    inches: unknown,
    originalCm: unknown = null
  ): number => {
    const total = Number(feet) * INCHES_PER_FOOT + Number(inches);
    const original = toFinite(originalCm);
    if (original != null && Math.round(original / CM_PER_INCH) === total) {
      return original;
    }
    const cm = Math.round(total * CM_PER_INCH);
    return Math.min(Math.max(cm, HEIGHT_MIN), HEIGHT_MAX);
  };

  return {
    unit,
    isFeet,
    inchRange: {
      min: Math.round(HEIGHT_MIN / CM_PER_INCH),
      max: Math.round(HEIGHT_MAX / CM_PER_INCH),
    },
    toParts: cmToFeetInches,
    fromParts,
    format,
  };
};

// --- Distance ----------------------------------------------------------------

const createDistance = (unit: UnitPreferences['distance']) => {
  const kmPerUnit = unit === 'mi' ? KM_PER_MILE : 1;
  const speedUnit = unit === 'mi' ? 'mph' : 'km/h';

  const toNumber = (km: unknown): number | null => {
    const numeric = toFinite(km);
    return numeric == null ? null : numeric / kmPerUnit;
  };

  return {
    unit,
    speedUnit,
    kmPerUnit,
    toNumber,
    format: (
      km: unknown,
      { digits = 1, fallback = DASH }: Omit<TextOptions, 'space'> = {}
    ): string => {
      const converted = toNumber(km);
      return converted == null
        ? fallback
        : `${converted.toFixed(digits)} ${unit}`;
    },
    formatSpeed: (
      kmh: unknown,
      { digits = 1, fallback = DASH }: Omit<TextOptions, 'space'> = {}
    ): string => {
      const converted = toNumber(kmh);
      return converted == null
        ? fallback
        : `${converted.toFixed(digits)} ${speedUnit}`;
    },
    paceUnit: `/${unit}`,
    /** Minutes and seconds for one unit of distance; `null` when standing. */
    pace: (kmh: unknown): string | null => {
      const converted = toNumber(kmh);
      if (converted == null || converted <= 0) {
        return null;
      }
      const seconds = Math.round(3600 / converted);
      return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    },
  };
};

// --- Step length -------------------------------------------------------------

const createStepLength = (distanceUnit: UnitPreferences['distance']) => {
  const isImperial = distanceUnit === 'mi';
  const unit = isImperial ? 'in' : 'cm';
  const pickerStep = isImperial ? 0.5 : 1;

  const toNumber = (cm: unknown): number | null => {
    const numeric = toFinite(cm);
    return numeric == null
      ? null
      : isImperial
        ? numeric / CM_PER_INCH
        : numeric;
  };

  const toPicker = (cm: unknown): number | null => {
    const converted = toNumber(cm);
    if (converted == null) {
      return null;
    }
    return isImperial ? Math.round(converted * 2) / 2 : Math.round(converted);
  };

  const fromPicker = (
    picked: unknown,
    originalCm: unknown = null
  ): number | null => {
    const numeric = toFinite(picked);
    const original = toFinite(originalCm);
    if (numeric == null) {
      return original;
    }
    if (original != null && toPicker(original) === numeric) {
      return original;
    }
    const cm = isImperial ? numeric * CM_PER_INCH : numeric;
    return roundTo(
      Math.min(Math.max(cm, STEP_LENGTH_MIN_CM), STEP_LENGTH_MAX_CM),
      1
    );
  };

  const format = (
    cm: unknown,
    { fallback = DASH }: Pick<TextOptions, 'fallback'> = {}
  ): string => {
    const converted = toNumber(cm);
    if (converted == null) {
      return fallback;
    }
    const text = isImperial
      ? trimOne(converted)
      : String(Math.round(converted));
    return `${text} ${unit}`;
  };

  /** Compact length from metres for equation footers (`0.73 m` vs `2.38 ft`). */
  const formatMeters = (
    meters: unknown,
    { digits = 2, fallback = DASH }: Omit<TextOptions, 'space'> = {}
  ): string => {
    const numeric = toFinite(meters);
    if (numeric == null) {
      return fallback;
    }
    return isImperial
      ? `${(numeric * FEET_PER_METRE).toFixed(digits)} ft`
      : `${numeric.toFixed(digits)} m`;
  };

  return {
    unit,
    isImperial,
    pickerStep,
    pickerRange: {
      min: isImperial
        ? Math.ceil((STEP_LENGTH_MIN_CM / CM_PER_INCH) * 2) / 2
        : STEP_LENGTH_MIN_CM,
      max: isImperial
        ? Math.floor((STEP_LENGTH_MAX_CM / CM_PER_INCH) * 2) / 2
        : STEP_LENGTH_MAX_CM,
    },
    toNumber,
    toPicker,
    fromPicker,
    format,
    formatMeters,
  };
};

// --- Food weight -------------------------------------------------------------

export const createFoodUnit = (unit: UnitPreferences['foodWeight']) => {
  const isOunce = unit === 'oz';
  const gramsPerUnit = isOunce ? GRAMS_PER_OUNCE : 1;
  const basisGrams = isOunce ? GRAMS_PER_OUNCE : 100;

  const toNumber = (grams: unknown): number | null => {
    const numeric = toFinite(grams);
    return numeric == null ? null : numeric / gramsPerUnit;
  };

  /** The number alone: `174`, `6.1`. */
  const value = (grams: unknown): string => {
    const converted = toNumber(grams);
    if (converted == null) {
      return DASH;
    }
    return isOunce ? trimOne(converted) : formatOne(converted);
  };

  const format = (
    grams: unknown,
    { space = true }: Pick<TextOptions, 'space'> = {}
  ): string => {
    if (toFinite(grams) == null) {
      return DASH;
    }
    return withUnit(value(grams), unit, space);
  };

  /** A per-100g value restated for the display basis (per 100 g or per oz). */
  const perBasis = (per100gValue: number | null | undefined): number | null => {
    const numeric = toFinite(per100gValue);
    if (numeric == null) {
      return per100gValue ?? null;
    }
    return isOunce ? (numeric * GRAMS_PER_OUNCE) / 100 : numeric;
  };

  /** Re-writes a label that is only a weight ("100g"); "1 cup" is kept. */
  const formatPortionLabel = (label: string): string => {
    if (!isOunce) {
      return label;
    }
    const match = /^\s*(\d+(?:\.\d+)?)\s*(?:g|grams?|grammes?)\s*$/i.exec(
      String(label ?? '')
    );
    return match ? format(Number(match[1])) : label;
  };

  const toPicker = (grams: unknown): number | null => {
    const converted = toNumber(grams);
    return converted == null ? null : roundTo(converted, 1);
  };

  const fromPicker = (
    picked: unknown,
    originalGrams: unknown = null
  ): number | null => {
    const numeric = toFinite(picked);
    const original = toFinite(originalGrams);
    if (numeric == null) {
      return original;
    }
    if (original != null && toPicker(original) === numeric) {
      return original;
    }
    return roundTo(numeric * gramsPerUnit, 1);
  };

  return {
    unit,
    isOunce,
    gramsPerUnit,
    basisGrams,
    basisLabel: isOunce ? 'per oz' : 'per 100g',
    basisAmountLabel: isOunce ? '1 oz' : '100 g',
    toNumber,
    value,
    format,
    perBasis,
    formatPortionLabel,
    toPicker,
    fromPicker,
  };
};

// --- Energy ------------------------------------------------------------------

// `toLocaleString()` would build a formatter for every number.
const WHOLE_NUMBER = new Intl.NumberFormat();

const createEnergy = (unit: UnitPreferences['energy']) => {
  const isKj = unit === 'kJ';
  const factor = isKj ? KJ_PER_KCAL : 1;

  const toNumber = (kcal: unknown): number | null => {
    const numeric = toFinite(kcal);
    return numeric == null ? null : numeric * factor;
  };

  /** Whole number, optionally signed (`+350`) or without separators. */
  const value = (
    kcal: unknown,
    { grouping = true, signed = false, fallback = DASH }: EnergyOptions = {}
  ): string => {
    const converted = toNumber(kcal);
    if (converted == null) {
      return fallback;
    }
    const rounded = Math.round(converted) || 0;
    const text = grouping ? WHOLE_NUMBER.format(rounded) : String(rounded);
    return signed && rounded > 0 ? `+${text}` : text;
  };

  const format = (kcal: unknown, options: EnergyOptions = {}): string => {
    if (toFinite(kcal) == null) {
      return options.fallback ?? DASH;
    }
    return `${value(kcal, options)} ${unit}`;
  };

  /**
   * Food amounts: kcal keep one decimal (`formatOne`), kJ are whole numbers.
   */
  const compact = (kcal: unknown): string => {
    if (!isKj) {
      return typeof kcal === 'number' ? formatOne(kcal) : String(kcal ?? '');
    }
    return value(kcal);
  };

  /** Fixed decimals for formula lines. */
  const decimal = (kcal: unknown, digits = 1): string => {
    const converted = toNumber(kcal);
    return converted == null ? DASH : converted.toFixed(digits);
  };

  const toPicker = (kcal: unknown): number | null => {
    const converted = toNumber(kcal);
    if (converted == null) {
      return null;
    }
    return isKj ? Math.round(converted) : converted;
  };

  const fromPicker = (
    picked: unknown,
    originalKcal: unknown = null
  ): number | null => {
    const numeric = toFinite(picked);
    const original = toFinite(originalKcal);
    if (numeric == null) {
      return original;
    }
    if (original != null && toPicker(original) === numeric) {
      return original;
    }
    return isKj ? roundTo(numeric / KJ_PER_KCAL, 2) : numeric;
  };

  return {
    unit,
    isKj,
    noun: isKj ? 'Energy' : 'Calories',
    // The word some cards print after a bare number.
    shortUnit: isKj ? 'kJ' : 'cal',
    longUnit: isKj ? 'kJ' : 'calories',
    toNumber,
    value,
    format,
    compact,
    decimal,
    toPicker,
    fromPicker,
  };
};

// --- Formatter ---------------------------------------------------------------

export type UnitFormatter = ReturnType<typeof build>;

const build = (preferences: UnitPreferences) =>
  Object.freeze({
    preferences,
    bodyWeight: createBodyWeight(preferences.bodyWeight),
    height: createHeight(preferences.height),
    distance: createDistance(preferences.distance),
    stepLength: createStepLength(preferences.distance),
    food: createFoodUnit(preferences.foodWeight),
    energy: createEnergy(preferences.energy),
  });

export const METRIC_UNITS = build({ ...DEFAULT_UNIT_PREFERENCES });

const cache: WeakMap<object, UnitFormatter> = new WeakMap();

/**
 * Formatter for a stored preference object, cached by reference so components
 * can use it as a stable `useMemo` dependency.
 */
export const createUnitFormatter = (
  preferences?: Partial<UnitPreferences> | null
): UnitFormatter => {
  if (!preferences || typeof preferences !== 'object') {
    return METRIC_UNITS;
  }
  let formatter = cache.get(preferences);
  if (!formatter) {
    formatter = build(normalizeUnitPreferences(preferences));
    cache.set(preferences, formatter);
  }
  return formatter;
};
