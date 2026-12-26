/**
 * Canonical constants and normalizers for net step-burn estimation.
 *
 * Walking burn is modeled as **net** energy expenditure above resting
 * metabolism (BMR), because `calculateCalorieBreakdown()` already includes
 * full 24-hour BMR. Using gross walking cost (~0.78 kcal/kg/km, 0.57 kcal/lb/mi)
 * double-counts resting metabolism for the entire walk (~30-35% inflation).
 *
 * Net level-walking coefficients follow Pandolf (1977), Hall et al. (2004),
 * and Ludlow & Weyand (2016): ~0.48 kcal/kg/km at casual everyday pace,
 * ~0.53 kcal/kg/km at normal mixed pace, and ~0.62 kcal/kg/km at brisk pace.
 *
 * Elevation work from synced flights climbed (~3.0 m vertical rise per flight)
 * uses ACSM vertical oxygen cost minus the shorter-tread horizontal over-credit
 * already captured by the flat step count (~0.023 kcal/kg/flight net).
 */

import type { Gender } from '../../types/primitives.ts';
import type { StepPace, UserDataInput } from '../../types/userData.ts';

export interface StepPaceOption {
  readonly id: StepPace;
  readonly label: string;
  readonly description: string;
  readonly speedKmh: number;
  readonly stepLengthFactor: Readonly<Record<Gender, number>>;
  readonly netKcalPerKgKm: number;
}

export const DEFAULT_STEP_PACE: StepPace = 'normal';

export const STEP_PACE_PRESETS: readonly StepPaceOption[] = Object.freeze([
  Object.freeze({
    id: 'casual',
    label: 'Casual',
    description:
      'Mostly indoor or everyday steps — slower pace and shorter steps.',
    speedKmh: 4.0,
    stepLengthFactor: Object.freeze({ male: 0.376, female: 0.374 }),
    netKcalPerKgKm: 0.48,
  }),
  Object.freeze({
    id: 'normal',
    label: 'Normal',
    description:
      'Mix of everyday movement and steady walking at a comfortable pace.',
    speedKmh: 4.7,
    stepLengthFactor: Object.freeze({ male: 0.415, female: 0.413 }),
    netKcalPerKgKm: 0.53,
  }),
  Object.freeze({
    id: 'brisk',
    label: 'Brisk',
    description:
      'Purposeful, fast-paced walking with a longer step and higher output.',
    speedKmh: 5.8,
    stepLengthFactor: Object.freeze({ male: 0.445, female: 0.443 }),
    netKcalPerKgKm: 0.62,
  }),
]);

export const STEP_PACE_BY_ID: Readonly<Record<StepPace, StepPaceOption>> =
  Object.freeze(
    Object.fromEntries(
      STEP_PACE_PRESETS.map((preset) => [preset.id, preset])
    ) as Record<StepPace, StepPaceOption>
  );

export const STEP_LENGTH_MIN_CM = 40;
export const STEP_LENGTH_MAX_CM = 120;

/** Net vertical climb cost above flat walking per flight (~3 m ascent). */
export const FLIGHT_ELEVATION_NET_KCAL_PER_KG = 0.023;

/**
 * Height-relative bounds on implied step length (`distanceMeters / steps`)
 * when deciding whether an OS-synced distance record is genuinely ambulatory.
 * Rejects Health Connect `DistanceRecord` totals polluted by cycling/driving
 * or broken pedometer metadata.
 */
export const SYNCED_DISTANCE_MIN_STEP_LENGTH_RATIO = 0.25;
export const SYNCED_DISTANCE_MAX_STEP_LENGTH_RATIO = 0.7;

export const MAX_REASONABLE_FLIGHTS_PER_DAY = 500;
export const MAX_REASONABLE_DISTANCE_METERS_PER_DAY = 250_000;

export const normalizeStepPace = (value: unknown): StepPace => {
  const key = String(value ?? '')
    .trim()
    .toLowerCase();
  return Object.prototype.hasOwnProperty.call(STEP_PACE_BY_ID, key)
    ? (key as StepPace)
    : DEFAULT_STEP_PACE;
};

export const getStepPaceOption = (value: unknown): StepPaceOption =>
  STEP_PACE_BY_ID[normalizeStepPace(value)];

/**
 * Custom step length in cm (`[40, 120]`), or `null` for automatic estimation.
 * Rejects out-of-range values to `null` (matching `normalizeMaxHeartRate`).
 */
export const normalizeCustomStepLengthCm = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const numeric = Number(value);
  if (
    !Number.isFinite(numeric) ||
    numeric < STEP_LENGTH_MIN_CM ||
    numeric > STEP_LENGTH_MAX_CM
  ) {
    return null;
  }
  return Math.round(numeric * 10) / 10;
};

export const normalizeSyncedDistanceMeters = (
  value: unknown
): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const numeric = Number(value);
  if (
    !Number.isFinite(numeric) ||
    numeric <= 0 ||
    numeric > MAX_REASONABLE_DISTANCE_METERS_PER_DAY
  ) {
    return null;
  }
  return Math.round(numeric * 10) / 10;
};

export const normalizeFlightsClimbed = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return Math.min(Math.round(numeric), MAX_REASONABLE_FLIGHTS_PER_DAY);
};

export const estimateAutoStepLengthCm = ({
  height,
  gender = 'male',
  stepPace = DEFAULT_STEP_PACE,
}: Pick<
  NonNullable<UserDataInput>,
  'height' | 'gender' | 'stepPace'
> = {}): number => {
  const heightCm = Number(height) > 0 ? Number(height) : 175;
  const paceOption = getStepPaceOption(stepPace);
  const genderKey = gender === 'female' ? 'female' : 'male';
  return (
    Math.round(heightCm * paceOption.stepLengthFactor[genderKey] * 10) / 10
  );
};
