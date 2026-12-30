/** The end of a phase: what was planned, what happened, and what it teaches. */
import {
  addDays,
  currentRevision,
  daysBetween,
  paceForDelta,
  plannedEndOf,
} from './phasePlanning.ts';
import { buildPhaseDays, finishedOn, totalPhaseDays } from './phaseProgress.ts';
import { phaseStart, trendWeightOn } from './phaseTrend.ts';
import {
  DISCARD_BEFORE_DAYS,
  PHASE_PACES,
  REVIEW_GRACE_DAYS,
} from '../../constants/phases/phasePaces.ts';
import type { BodyFatEntry } from '../../types/measurements.ts';
import type { PhaseClosing, PhasePlan } from '../../types/phasePlan.ts';
import type { GoalKey } from '../../types/phases.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { PhaseData, PhaseDayTotals } from './phaseProgress.ts';

export interface PhaseReview {
  lastDay: DateKey;
  /** When the ignored plan switches to maintenance. */
  runsUntil: DateKey;
  startWeight: number;
  endWeight: number;
  change: number;
  /** From the plan the phase started with; `null` for a maintain phase. */
  plannedChange: number | null;
  lengthDays: number;
  plannedDays: number;
  /** Days later than first planned; negative when earlier. */
  daysLate: number;
  /** Percent of body weight a week in the phase's direction. */
  pacePercent: number | null;
  plannedPacePercent: number | null;
  days: PhaseDayTotals;
  bodyFat: { start: number; end: number } | null;
}

const DAYS_NEAR = 14;

/** Body fat near the start and near the end; `null` unless both were taken. */
export const readPhaseBodyFat = (
  entries: readonly BodyFatEntry[],
  start: DateKey,
  lastDay: DateKey
): PhaseReview['bodyFat'] => {
  const first =
    entries.findLast(
      ({ date }) => date <= start && daysBetween(date, start) <= DAYS_NEAR
    ) ??
    entries.find(
      ({ date }) => date > start && daysBetween(start, date) <= DAYS_NEAR
    );
  const last = entries.findLast(({ date }) => date <= lastDay);
  return first &&
    last &&
    last.date > first.date &&
    daysBetween(last.date, lastDay) <= DAYS_NEAR
    ? { start: first.bodyFat, end: last.bodyFat }
    : null;
};

/** `null` for a phase that has not started. */
export const buildPhaseReview = (
  phase: PhasePlan,
  data: PhaseData & { bodyFatEntries: readonly BodyFatEntry[] },
  today: DateKey
): PhaseReview | null => {
  if (phase.startDate === null || phase.startDate > today) {
    return null;
  }
  const start = phaseStart(phase);
  const finished = finishedOn(phase, data.weightEntries, today);
  const lastDay = phase.closing?.lastDay ?? finished ?? today;
  const first = phase.revisions[0];
  const endWeight = trendWeightOn(phase, data.weightEntries, lastDay);
  const change = endWeight - first.weight;
  const lengthDays = daysBetween(start, lastDay) + 1;
  // Breaks taken since are not part of the first plan.
  const firstEnd = plannedEndOf({ ...phase, breaks: [] }, first);
  const isMaintain = phase.direction === 'maintain';
  const weeks = daysBetween(start, lastDay) / 7;

  return {
    lastDay,
    runsUntil: addDays(finished ?? lastDay, REVIEW_GRACE_DAYS),
    startWeight: first.weight,
    endWeight,
    change,
    plannedChange:
      first.targetWeight === null ? null : first.targetWeight - first.weight,
    lengthDays,
    plannedDays: daysBetween(start, firstEnd) + 1,
    daysLate: daysBetween(firstEnd, lastDay),
    pacePercent:
      isMaintain || weeks < 1
        ? null
        : ((change / first.weight) *
            100 *
            (phase.direction === 'cut' ? -1 : 1)) /
          weeks,
    plannedPacePercent: isMaintain
      ? null
      : paceForDelta(first.weight, first.dailyDelta),
    days: totalPhaseDays(
      buildPhaseDays(phase, data, start, lastDay, today),
      data.dailySnapshots
    ),
    bodyFat: readPhaseBodyFat(data.bodyFatEntries, start, lastDay),
  };
};

/**
 * The pace the last phase of a direction really ran at, as the suggestion for
 * the next one: held inside the preset range, and only from a phase long
 * enough to say something.
 */
export const suggestPacePercent = (
  phases: readonly PhasePlan[],
  direction: 'cut' | 'bulk',
  data: PhaseData,
  today: DateKey
): number | null => {
  const last = phases
    .filter(
      (phase) =>
        phase.direction === direction &&
        phase.closing !== null &&
        phase.startDate !== null &&
        daysBetween(phase.startDate, phase.closing.lastDay) >= 28
    )
    .sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? ''))
    .pop();
  const pace = last
    ? buildPhaseReview(last, { ...data, bodyFatEntries: [] }, today)
        ?.pacePercent
    : null;
  if (pace == null || pace <= 0) {
    return null;
  }
  const percents = PHASE_PACES[direction].paces.map(({ percent }) => percent);
  const held = Math.min(
    Math.max(pace, Math.min(...percents)),
    Math.max(...percents)
  );
  return Math.round(held * 100) / 100;
};

/** Ending this early, the phase is better thrown away than kept. */
export const canDiscard = (phase: PhasePlan, today: DateKey): boolean =>
  phase.startDate === null ||
  daysBetween(phase.startDate, today) < DISCARD_BEFORE_DAYS;

/**
 * How a phase closes today. The last day is the one it finished on when that
 * is today, else yesterday, so that whatever comes next can own today.
 */
export const closePhase = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey,
  now: number,
  nextGoal: GoalKey = 'maintenance'
): PhasePlan => {
  const finished = finishedOn(phase, data.weightEntries, today);
  const closing: PhaseClosing = {
    lastDay: finished === today ? today : addDays(today, -1),
    reason: finished ? 'finished' : 'endedEarly',
    nextGoal,
  };
  return { ...phase, closing, updatedAt: now };
};

/** The day the next phase can start once this one is closed. */
export const nextPhaseStart = (closed: PhasePlan, today: DateKey): DateKey =>
  closed.closing?.lastDay === today ? addDays(today, 1) : today;

/**
 * A queued phase, started: its plan is worked out again from the weight on the
 * day it starts, keeping the pace (or the length) it was made with.
 */
export const startQueuedPhase = (
  phase: PhasePlan,
  startDate: DateKey,
  weight: number,
  now: number
): PhasePlan => {
  const planned = currentRevision(phase);
  const { targetWeight, weight: plannedFrom, span } = planned;
  const perDay =
    targetWeight === null ? 0 : (targetWeight - plannedFrom) / span;
  const remaining = targetWeight === null ? 0 : targetWeight - weight;
  // By weight: same pace, new length. By date: same length, new weight.
  const revision =
    phase.finishBy === 'weight' && perDay !== 0 && remaining / perDay > 0
      ? {
          ...planned,
          from: startDate,
          weight,
          span: Math.ceil(remaining / perDay),
        }
      : {
          ...planned,
          from: startDate,
          weight,
          targetWeight:
            targetWeight === null || phase.finishBy === 'weight'
              ? targetWeight
              : Math.round((weight + perDay * span) * 100) / 100,
        };
  return { ...phase, startDate, revisions: [revision], updatedAt: now };
};
