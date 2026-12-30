/**
 * The arithmetic of a phase's plan: pace to calories, calories to a date, and
 * the plan line. Pure; nothing here reads what the user actually did (that is
 * `phaseProgress.ts`).
 *
 * The plan fixes the daily GAP (`dailyDelta`), not the calories: a day's
 * target is that day's TDEE plus the gap.
 */
import {
  GOAL_DEFINITIONS,
  KCAL_PER_KG_BODYWEIGHT,
} from '../../constants/goals/goalDefinitions.ts';
import {
  BLOCKED_BELOW_BMR_SHARE,
  PHASE_PACES,
} from '../../constants/phases/phasePaces.ts';
import { toSurplusKcal } from '../calculations/energySign.ts';
import {
  formatDateKeyUtc,
  getDateKeyDayDifference,
  shiftDateKey,
} from '../data/dateKeys.ts';
import type { GoalKey } from '../../types/phases.ts';
import type {
  PhaseBreak,
  PhaseDirection,
  PhasePlan,
  PhaseRevision,
} from '../../types/phasePlan.ts';
import type { DateKey, SurplusKcal } from '../../types/primitives.ts';

const DELTA_STEP_KCAL = 10;

/** Longest plan that can be saved or forecast. */
export const MAX_PHASE_SPAN_DAYS = 730;

/** +1 when the phase gains weight, -1 when it loses, 0 when it holds. */
export const directionSign = (direction: PhaseDirection): -1 | 0 | 1 =>
  direction === 'cut' ? -1 : direction === 'bulk' ? 1 : 0;

/** `date` moved by whole days; both sides are known to be real days. */
export const addDays = (date: DateKey, days: number): DateKey =>
  shiftDateKey(date, days) ?? date;

/** Days from `from` to `to`; negative when `to` is earlier. */
export const daysBetween = (from: DateKey, to: DateKey): number =>
  getDateKeyDayDifference(from, to) ?? 0;

const laterOf = (a: DateKey, b: DateKey): DateKey => (a > b ? a : b);
const earlierOf = (a: DateKey, b: DateKey): DateKey => (a < b ? a : b);

/** The daily change a weekly pace asks for, rounded to 10 kcal. */
export const deltaForPace = (
  direction: PhaseDirection,
  weightKg: number,
  percentPerWeek: number
): SurplusKcal => {
  const kgPerDay = (weightKg * percentPerWeek) / 100 / 7;
  const kcal =
    Math.round((kgPerDay * KCAL_PER_KG_BODYWEIGHT) / DELTA_STEP_KCAL) *
    DELTA_STEP_KCAL;
  // `0 +` turns -0 into 0.
  return toSurplusKcal(0 + directionSign(direction) * kcal);
};

/** The weekly pace (percent of body weight, positive) of a daily change. */
export const paceForDelta = (weightKg: number, delta: number): number =>
  weightKg > 0
    ? ((Math.abs(delta) * 7) / KCAL_PER_KG_BODYWEIGHT / weightKg) * 100
    : 0;

/** The goal whose rules (staged AT, verdict bands) a phase day falls under. */
export const resolvePhaseGoalKey = (
  direction: PhaseDirection,
  delta: number
): GoalKey => {
  if (direction === 'maintain') {
    return 'maintenance';
  }
  const [moderate, aggressive]: readonly [GoalKey, GoalKey] =
    direction === 'cut'
      ? ['cutting', 'aggressive_cut']
      : ['bulking', 'aggressive_bulk'];
  return Math.abs(delta) >= Math.abs(GOAL_DEFINITIONS[aggressive].calorieDelta)
    ? aggressive
    : moderate;
};

export type PlanProblem =
  /** The target weight is not on the phase's side of the current weight. */
  | 'wrongDirection'
  /** The end date is not after the start. */
  | 'noDays'
  | 'tooLong'
  | 'paceBlocked'
  | 'targetBlocked';

export type PlanWarning = 'aboveFastest' | 'belowBmr';

export interface PlanInput {
  direction: PhaseDirection;
  from: DateKey;
  weight: number;
  /** Percent of body weight a week; ignored for a maintain phase. */
  pacePercent: number;
  /** Average daily TDEE and BMR (kcal), for the target shown and its limits. */
  tdee: number;
  bmr: number;
  finish:
    { by: 'weight'; targetWeight: number } | { by: 'date'; endDate: DateKey };
}

export interface PlanResult {
  revision: PhaseRevision;
  endDate: DateKey;
  averageTarget: number;
  kgPerWeek: number;
  warnings: PlanWarning[];
  /** The plan can be saved only when this is `null`. */
  problem: PlanProblem | null;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** The warnings for a pace and target, and whether it may be saved at all. */
export const judgePlan = (
  direction: PhaseDirection,
  weight: number,
  delta: number,
  averageTarget: number,
  bmr: number
): Pick<PlanResult, 'warnings' | 'problem'> => {
  const warnings: PlanWarning[] = [];
  if (direction === 'maintain') {
    return { warnings, problem: null };
  }
  const { paces, blockedAbovePercent } = PHASE_PACES[direction];
  const fastest = Math.max(...paces.map((pace) => pace.percent));
  // The rounding of the daily change must not push a preset over its own edge.
  const roundingShare = paceForDelta(weight, DELTA_STEP_KCAL / 2);
  const pace = paceForDelta(weight, delta);
  if (pace > fastest + roundingShare) {
    warnings.push('aboveFastest');
  }
  if (averageTarget < bmr) {
    warnings.push('belowBmr');
  }
  if (pace > blockedAbovePercent + roundingShare) {
    return { warnings, problem: 'paceBlocked' };
  }
  return {
    warnings,
    problem:
      averageTarget < bmr * BLOCKED_BELOW_BMR_SHARE ? 'targetBlocked' : null,
  };
};

/**
 * Works out a plan: from a target weight the last day, from an end date the
 * weight to expect on it.
 */
export const buildPlan = ({
  direction,
  from,
  weight,
  pacePercent,
  tdee,
  bmr,
  finish,
}: PlanInput): PlanResult => {
  const delta = deltaForPace(direction, weight, pacePercent);
  const kgPerDay = delta / KCAL_PER_KG_BODYWEIGHT;
  const averageTarget = Math.round((tdee + delta) / 10) * 10;
  const judged = judgePlan(direction, weight, delta, averageTarget, bmr);
  let problem = judged.problem;
  let span: number;
  let targetWeight: number | null;

  if (finish.by === 'weight') {
    targetWeight = finish.targetWeight;
    const change = targetWeight - weight;
    if (kgPerDay === 0 || Math.sign(change) !== Math.sign(kgPerDay)) {
      problem = 'wrongDirection';
      span = 0;
    } else {
      span = Math.ceil(change / kgPerDay);
    }
  } else {
    span = daysBetween(from, finish.endDate);
    targetWeight =
      direction === 'maintain'
        ? null
        : round2(weight + kgPerDay * Math.max(span, 0));
    if (span < 1) {
      problem = 'noDays';
      span = 0;
    }
  }
  if (span > MAX_PHASE_SPAN_DAYS) {
    problem ??= 'tooLong';
    span = MAX_PHASE_SPAN_DAYS;
  }

  return {
    revision: { from, weight, targetWeight, dailyDelta: delta, span },
    endDate: addDays(from, span),
    averageTarget,
    kgPerWeek: kgPerDay * 7,
    warnings: judged.warnings,
    problem,
  };
};

export const isBreakDay = (
  breaks: readonly PhaseBreak[],
  date: DateKey
): boolean =>
  breaks.some((pause) => pause.startDate <= date && date <= pause.endDate);

/** Break days in `[from, before)`; breaks never overlap. */
export const countBreakDays = (
  breaks: readonly PhaseBreak[],
  from: DateKey,
  before?: DateKey
): number =>
  breaks.reduce((total, pause) => {
    const first = laterOf(pause.startDate, from);
    const last = before
      ? earlierOf(pause.endDate, addDays(before, -1))
      : pause.endDate;
    return total + Math.max(daysBetween(first, last) + 1, 0);
  }, 0);

export const currentRevision = (phase: PhasePlan): PhaseRevision =>
  phase.revisions[phase.revisions.length - 1];

/** The revision in force on a day; the first one for any earlier day. */
export const revisionOn = (phase: PhasePlan, date: DateKey): PhaseRevision =>
  phase.revisions.findLast((revision) => revision.from <= date) ??
  phase.revisions[0];

/** The last planned day of a revision, breaks included. */
export const plannedEndOf = (
  phase: Pick<PhasePlan, 'finishBy' | 'breaks'>,
  revision: PhaseRevision
): DateKey => {
  const end = addDays(revision.from, revision.span);
  if (phase.finishBy === 'date') {
    return end;
  }
  // A break pushes the end back, which can bring a later break inside it.
  return [...phase.breaks]
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .reduce(
      (last, pause) =>
        pause.startDate <= last
          ? addDays(last, countBreakDays([pause], revision.from))
          : last,
      end
    );
};

export const plannedEnd = (phase: PhasePlan): DateKey =>
  plannedEndOf(phase, currentRevision(phase));

/** The weight (kg) the plan expects on a day; flat during breaks. */
export const plannedWeightOn = (phase: PhasePlan, date: DateKey): number => {
  const revision = revisionOn(phase, date);
  if (revision.targetWeight === null || revision.span < 1) {
    return revision.weight;
  }
  const activeDays =
    daysBetween(revision.from, date) -
    countBreakDays(phase.breaks, revision.from, date);
  // A date phase loses its break days, so it covers the change in fewer.
  const activeSpan =
    phase.finishBy === 'date'
      ? Math.max(
          revision.span -
            countBreakDays(
              phase.breaks,
              revision.from,
              addDays(revision.from, revision.span)
            ),
          1
        )
      : revision.span;
  const share = Math.min(Math.max(activeDays / activeSpan, 0), 1);
  return revision.weight + (revision.targetWeight - revision.weight) * share;
};

/**
 * The weight change a revision plans, kg per active day (signed). Read from
 * its weights rather than `dailyDelta`: after an accepted check-in the delta
 * also makes up for a TDEE estimate that was off.
 */
export const plannedKgPerDay = (revision: PhaseRevision): number =>
  revision.targetWeight === null || revision.span < 1
    ? 0
    : (revision.targetWeight - revision.weight) / revision.span;

const DIRECTION_LABEL: Readonly<Record<PhaseDirection, string>> = {
  cut: 'Cut',
  bulk: 'Bulk',
  maintain: 'Maintain',
};

/** `Cut · Nov 2026` */
export const defaultPhaseName = (
  direction: PhaseDirection,
  startDate: DateKey
): string => {
  const date = new Date(`${startDate}T00:00:00Z`);
  const month = formatDateKeyUtc(date)
    ? date.toLocaleString('en', {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : '';
  return month
    ? `${DIRECTION_LABEL[direction]} · ${month}`
    : DIRECTION_LABEL[direction];
};
