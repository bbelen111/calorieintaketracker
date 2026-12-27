import type { DeficitKcal, SurplusKcal } from '../../types/primitives.ts';

/**
 * The only places a plain number becomes a signed kcal figure. Persisted
 * balances and targets are positive for a deficit; a goal's `calorieDelta` and
 * anything shown with a sign are positive for a surplus.
 */
export const toDeficitKcal = (value: number): DeficitKcal =>
  value as DeficitKcal;

export const toSurplusKcal = (value: number): SurplusKcal =>
  value as SurplusKcal;

// `0 - x` rather than `-x`: a zero must not become -0.
export const surplusToDeficit = (value: SurplusKcal): DeficitKcal =>
  toDeficitKcal(0 - value);
