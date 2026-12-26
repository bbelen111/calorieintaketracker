/**
 * Canonical training-effort tables: intensity, RPE and body region. Training
 * type rates (`caloriesPerHour`) are NET kcal/hr for a 75 kg person (or 62 kg
 * of lean mass) at moderate effort; everything here scales that rate.
 */

import type { BodyRegionId, Intensity } from '../../types/sessions.ts';

interface BodyRegion {
  readonly id: BodyRegionId;
  readonly label: string;
  readonly multiplier: number;
}

export const TRAINING_REFERENCE_WEIGHT_KG = 75;
export const TRAINING_REFERENCE_LEAN_MASS_KG = 62;
export const TRAINING_MASS_FACTOR_BOUNDS = Object.freeze({
  min: 0.6,
  max: 1.8,
});

export const TRAINING_INTENSITY_MULTIPLIERS: Record<Intensity, number> = {
  light: 0.75,
  moderate: 1.0,
  vigorous: 1.25,
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

export const RPE_MIN = 1;
export const RPE_MAX = 10;
export const RPE_STEP = 0.5;

/** 1-10 in half steps, or null. Rejects, never clamps. */
export const normalizeRpe = (value: unknown): number | null => {
  if (value == null || value === '') {
    return null;
  }
  const numeric = Number(value);
  return Number.isInteger(numeric / RPE_STEP) &&
    numeric >= RPE_MIN &&
    numeric <= RPE_MAX
    ? numeric
    : null;
};

export const getRpeMultiplier = (rpe: number): number =>
  clamp(0.25 + 0.1 * rpe, 0.65, 1.25);

/** The intensity whose multiplier the RPE's is closest to. */
export const getRpeIntensity = (rpe: number): Intensity =>
  rpe <= 6 ? 'light' : rpe < 9 ? 'moderate' : 'vigorous';

/** Heart-rate effort with personal zones: share of heart-rate reserve. */
export const getReserveEffortMultiplier = (reserveShare: number): number =>
  clamp(0.4 + 1.2 * reserveShare, 0.65, 1.35);

/**
 * Heart-rate effort without a resting baseline: share of max heart rate. Maps
 * ACSM's matching cutpoints (64 / 77% of max = 40 / 60% of reserve) onto the
 * reserve curve above.
 */
export const getMaxEffortMultiplier = (maxShare: number): number =>
  clamp(0.88 + 1.85 * (maxShare - 0.64), 0.65, 1.35);

export const BODY_REGIONS: readonly BodyRegion[] = Object.freeze([
  Object.freeze({ id: 'lower', label: 'Lower', multiplier: 1.15 }),
  Object.freeze({ id: 'full_body', label: 'Full Body', multiplier: 1.08 }),
  Object.freeze({ id: 'upper', label: 'Upper', multiplier: 0.95 }),
  Object.freeze({ id: 'arms_core', label: 'Arms / Core', multiplier: 0.8 }),
]);

/** The region's table entry, or null when unset / unknown. */
export const getBodyRegion = (id: unknown): BodyRegion | null =>
  BODY_REGIONS.find((region) => region.id === id) ?? null;
