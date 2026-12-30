import type { PhaseDirection } from '../../types/phasePlan.ts';

export type PhasePaceKey = 'slow' | 'standard' | 'fast';

export interface PhasePace {
  readonly key: PhasePaceKey;
  readonly label: string;
  /** Percent of body weight a week, always positive. */
  readonly percent: number;
}

interface PaceSet {
  readonly paces: readonly PhasePace[];
  /** Above this the plan cannot be saved. */
  readonly blockedAbovePercent: number;
}

const paceSet = (
  [slow, standard, fast]: readonly [number, number, number],
  blockedAbovePercent: number
): PaceSet => ({
  paces: [
    { key: 'slow', label: 'Slow', percent: slow },
    { key: 'standard', label: 'Standard', percent: standard },
    { key: 'fast', label: 'Fast', percent: fast },
  ],
  blockedAbovePercent,
});

export const PHASE_PACES: Readonly<
  Record<Exclude<PhaseDirection, 'maintain'>, PaceSet>
> = {
  cut: paceSet([0.5, 0.75, 1], 1.5),
  bulk: paceSet([0.15, 0.25, 0.5], 1),
};

/** An average target below this share of BMR cannot be saved. */
export const BLOCKED_BELOW_BMR_SHARE = 0.7;

/** Maintain phases: in range within this share of the starting weight. */
export const MAINTAIN_RANGE_SHARE = 0.01;

export const DAYS_PER_CHECK_IN = 7;
/** Water weight hides the pace before this many days have passed. */
export const FIRST_CHECK_IN_DAYS = 14;
export const CHECK_IN_MIN_LOGGED_DAYS = 4;
export const CHECK_IN_MIN_WEIGH_INS = 3;

/** How long a finished plan keeps running while its review is ignored. */
export const REVIEW_GRACE_DAYS = 7;

/** Ending a phase sooner than this offers to discard it. */
export const DISCARD_BEFORE_DAYS = 7;
