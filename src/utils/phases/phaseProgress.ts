/**
 * Where a phase stands today: its stage, its forecast, its days and one
 * verdict. Every screen reads the same `PhaseProgress`, so the Home card, the
 * Logbook and the detail screen can never disagree.
 */
import { KCAL_PER_KG_BODYWEIGHT } from '../../constants/goals/goalDefinitions.ts';
import {
  DAYS_PER_CHECK_IN,
  FIRST_CHECK_IN_DAYS,
  MAINTAIN_RANGE_SHARE,
  REVIEW_GRACE_DAYS,
} from '../../constants/phases/phasePaces.ts';
import {
  hasLoggedFood,
  resolveSnapshotGoalTarget,
} from '../calculations/dailySnapshots.ts';
import { toSurplusKcal } from '../calculations/energySign.ts';
import {
  addDays,
  countBreakDays,
  currentRevision,
  daysBetween,
  directionSign,
  isBreakDay,
  MAX_PHASE_SPAN_DAYS,
  plannedEnd,
  plannedKgPerDay,
  plannedWeightOn,
} from './phasePlanning.ts';
import {
  activeDayOf,
  findTargetReachedDate,
  PACE_WINDOW_DAYS,
  paceOn,
  phaseStart,
  trendWeightOn,
} from './phaseTrend.ts';
import type { WeightEntry } from '../../types/measurements.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { DateKey, SurplusKcal } from '../../types/primitives.ts';
import type { DailySnapshot, DailySnapshots } from '../../types/snapshots.ts';

export interface PhaseData {
  /** Sorted by date, oldest first. */
  weightEntries: readonly WeightEntry[];
  dailySnapshots: Readonly<DailySnapshots>;
  /** The user's "on target" tolerance (kcal). */
  tolerance: number;
}

export type PhaseStage =
  /** Waits for the phase before it. */
  | 'queued'
  /** Has a start date still to come. */
  | 'scheduled'
  | 'active'
  | 'break'
  /** Finished; the plan keeps running while the review waits. */
  | 'review'
  /** The review went unanswered: maintenance until it is. */
  | 'lapsed'
  | 'closed';

export type PhaseDayStatus =
  'on' | 'over' | 'under' | 'unlogged' | 'today' | 'break' | 'future';

export interface PhaseDay {
  date: DateKey;
  status: PhaseDayStatus;
  /** Intake minus that day's target (kcal); `null` when it was not judged. */
  gap: number | null;
}

export interface PhaseDayTotals {
  loggedDays: number;
  onTargetDays: number;
  avgIntake: number | null;
  avgTarget: number | null;
  /** Average intake minus average target (kcal). */
  avgGap: number | null;
}

export type PhaseForecast =
  /** Under two weeks in, or too few weigh-ins. */
  | { kind: 'none' }
  /** Not moving toward the target. */
  | { kind: 'stalled' }
  /** `weight` is the forecast on `endDate`. */
  | { kind: 'finish'; endDate: DateKey; weight: number; daysBehind: number };

export type PhaseVerdict =
  | 'early'
  | 'onTrack'
  | 'behind'
  | 'ahead'
  | 'stalled'
  | 'inRange'
  | 'aboveRange'
  | 'belowRange'
  | 'paused'
  | 'finished'
  | 'waiting';

export interface PhaseProgress {
  stage: PhaseStage;
  verdict: PhaseVerdict;
  startDate: DateKey;
  plannedEnd: DateKey;
  /** Counts from 1; the first day is day 1. */
  dayNumber: number;
  totalDays: number;
  daysLeft: number;
  startWeight: number;
  /** Trend weight (kg). */
  weight: number;
  targetWeight: number | null;
  /** 0 to 1 toward the target weight, or through the days of a maintain. */
  share: number;
  /** Measured, signed; `null` until it can be told. */
  kgPerWeek: number | null;
  plannedKgPerWeek: number;
  forecast: PhaseForecast;
  days: PhaseDayTotals;
  finishedOn: DateKey | null;
  /** The next day a check-in falls due. */
  nextCheckIn: DateKey | null;
}

/** The day the phase's end was reached, or `null` while it is running. */
export const finishedOn = (
  phase: PhasePlan,
  entries: readonly WeightEntry[],
  today: DateKey
): DateKey | null => {
  if (phase.startDate === null) {
    return null;
  }
  if (phase.finishBy === 'weight') {
    return findTargetReachedDate(phase, entries, today);
  }
  const end = plannedEnd(phase);
  return end < today ? end : null;
};

export const resolvePhaseStage = (
  phase: PhasePlan,
  entries: readonly WeightEntry[],
  today: DateKey
): PhaseStage => {
  if (phase.closing) {
    return 'closed';
  }
  if (phase.startDate === null) {
    return 'queued';
  }
  if (phase.startDate > today) {
    return 'scheduled';
  }
  const finished = finishedOn(phase, entries, today);
  if (finished) {
    return daysBetween(finished, today) <= REVIEW_GRACE_DAYS
      ? 'review'
      : 'lapsed';
  }
  return isBreakDay(phase.breaks, today) ? 'break' : 'active';
};

/**
 * The daily change a phase applies on `today`, or `null` when it sets none (it
 * has not started, or is over).
 */
export const phaseDeltaToday = (
  phase: PhasePlan,
  entries: readonly WeightEntry[],
  today: DateKey
): SurplusKcal | null => {
  switch (resolvePhaseStage(phase, entries, today)) {
    case 'active':
    case 'review':
      return currentRevision(phase).dailyDelta;
    case 'break':
    case 'lapsed':
      return toSurplusKcal(0);
    case 'closed':
      // Closed on its last day: the plan still covers the rest of that day.
      return phase.startDate !== null &&
        phase.startDate <= today &&
        phase.closing?.lastDay === today
        ? currentRevision(phase).dailyDelta
        : null;
    default:
      return null;
  }
};

/** The started phase that is not closed; there is never more than one. */
export const findCurrentPhase = (
  phases: readonly PhasePlan[],
  today: DateKey
): PhasePlan | null =>
  phases.find(
    (phase) =>
      phase.closing === null &&
      phase.startDate !== null &&
      phase.startDate <= today
  ) ?? null;

/** A phase's days, one by one, from `from` to `to`. */
export const buildPhaseDays = (
  phase: PhasePlan,
  { dailySnapshots, tolerance }: PhaseData,
  from: DateKey,
  to: DateKey,
  today: DateKey
): PhaseDay[] => {
  const count = daysBetween(from, to) + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, index): PhaseDay => {
    const date = addDays(from, index);
    if (date > today) {
      return { date, status: 'future', gap: null };
    }
    if (isBreakDay(phase.breaks, date)) {
      return { date, status: 'break', gap: null };
    }
    if (date === today) {
      return { date, status: 'today', gap: null };
    }
    const snapshot = dailySnapshots[date];
    const target = resolveSnapshotGoalTarget(snapshot);
    if (!hasLoggedFood(snapshot) || !target) {
      return { date, status: 'unlogged', gap: null };
    }
    const gap = target.target - snapshot.deficit;
    return {
      date,
      status: Math.abs(gap) <= tolerance ? 'on' : gap > 0 ? 'over' : 'under',
      gap,
    };
  });
};

/** Intake as a share (0-100) of the target saved with a day, if it has both. */
export const readIntakeProgress = (
  snapshot: DailySnapshot | undefined
): number | null => {
  const target = resolveSnapshotGoalTarget(snapshot);
  if (!snapshot || !hasLoggedFood(snapshot) || !target) {
    return null;
  }
  const targetIntake = snapshot.tdee - target.target;
  return targetIntake > 0
    ? Math.min((snapshot.intake / targetIntake) * 100, 100)
    : null;
};

export const totalPhaseDays = (
  days: readonly PhaseDay[],
  dailySnapshots: Readonly<DailySnapshots>
): PhaseDayTotals => {
  const judged = days.filter((day) => day.gap !== null);
  if (judged.length === 0) {
    return {
      loggedDays: 0,
      onTargetDays: 0,
      avgIntake: null,
      avgTarget: null,
      avgGap: null,
    };
  }
  const average = (read: (day: PhaseDay) => number) =>
    judged.reduce((sum, day) => sum + read(day), 0) / judged.length;
  const avgIntake = average(({ date }) => dailySnapshots[date].intake);
  const avgGap = average(({ gap }) => gap ?? 0);
  return {
    loggedDays: judged.length,
    onTargetDays: judged.filter(({ status }) => status === 'on').length,
    avgIntake: Math.round(avgIntake),
    avgTarget: Math.round(avgIntake - avgGap),
    avgGap: Math.round(avgGap),
  };
};

/** The logged days the measured pace came from. */
export const buildPaceWindowDays = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey
): PhaseDay[] => {
  const start = phaseStart(phase);
  const from = addDays(today, -PACE_WINDOW_DAYS);
  return buildPhaseDays(
    phase,
    data,
    from > start ? from : start,
    addDays(today, -1),
    today
  ).filter((day) => day.gap !== null);
};

/**
 * The pace to expect from here on: the measured one, corrected for a change of
 * plan inside the days it was measured over.
 */
const expectedKgPerDay = (
  phase: PhasePlan,
  data: PhaseData,
  measured: number,
  today: DateKey
): number => {
  const planned = buildPaceWindowDays(phase, data, today).flatMap(
    ({ date }) =>
      resolveSnapshotGoalTarget(data.dailySnapshots[date])?.target ?? []
  );
  if (planned.length === 0) {
    return measured;
  }
  const averageDelta =
    -planned.reduce<number>((sum, target) => sum + target, 0) / planned.length;
  return (
    measured +
    (currentRevision(phase).dailyDelta - averageDelta) / KCAL_PER_KG_BODYWEIGHT
  );
};

const buildForecast = (
  phase: PhasePlan,
  data: PhaseData,
  weight: number,
  measured: number | null,
  today: DateKey
): PhaseForecast => {
  const revision = currentRevision(phase);
  if (
    measured === null ||
    revision.targetWeight === null ||
    activeDayOf(phase, today) < FIRST_CHECK_IN_DAYS
  ) {
    return { kind: 'none' };
  }

  const pace = expectedKgPerDay(phase, data, measured, today);
  const planEnd = plannedEnd(phase);

  if (phase.finishBy === 'date') {
    const activeLeft =
      Math.max(daysBetween(today, planEnd), 0) -
      countBreakDays(phase.breaks, today, planEnd);
    const atEnd = weight + pace * activeLeft;
    const planned = plannedKgPerDay(revision);
    return {
      kind: 'finish',
      endDate: planEnd,
      weight: atEnd,
      daysBehind: planned
        ? Math.round((revision.targetWeight - atEnd) / planned)
        : 0,
    };
  }

  const remaining = revision.targetWeight - weight;
  const towardTarget = pace * directionSign(phase.direction);
  if (remaining * directionSign(phase.direction) <= 0) {
    return {
      kind: 'finish',
      endDate: today,
      weight,
      daysBehind: daysBetween(planEnd, today),
    };
  }
  const daysLeft = towardTarget > 0 ? Math.ceil(remaining / pace) : Infinity;
  if (daysLeft > MAX_PHASE_SPAN_DAYS) {
    return { kind: 'stalled' };
  }
  const endDate = addDays(
    today,
    daysLeft + countBreakDays(phase.breaks, today)
  );
  return {
    kind: 'finish',
    endDate,
    weight: revision.targetWeight,
    daysBehind: daysBetween(planEnd, endDate),
  };
};

/** How many days off the plan still counts as on track. */
const trackTolerance = (daysLeft: number): number =>
  Math.max(3, Math.ceil(daysLeft * 0.1));

const judgePhase = (
  phase: PhasePlan,
  stage: PhaseStage,
  forecast: PhaseForecast,
  weight: number,
  daysLeft: number
): PhaseVerdict => {
  if (stage === 'queued' || stage === 'scheduled') {
    return 'waiting';
  }
  if (stage === 'closed' || stage === 'review' || stage === 'lapsed') {
    return 'finished';
  }
  if (stage === 'break') {
    return 'paused';
  }
  if (phase.direction === 'maintain') {
    const startWeight = phase.revisions[0].weight;
    const drift = weight - startWeight;
    if (Math.abs(drift) <= startWeight * MAINTAIN_RANGE_SHARE) {
      return 'inRange';
    }
    return drift > 0 ? 'aboveRange' : 'belowRange';
  }
  if (forecast.kind === 'none') {
    return 'early';
  }
  if (forecast.kind === 'stalled') {
    return 'stalled';
  }
  if (Math.abs(forecast.daysBehind) <= trackTolerance(daysLeft)) {
    return 'onTrack';
  }
  return forecast.daysBehind > 0 ? 'behind' : 'ahead';
};

const findNextCheckIn = (
  phase: PhasePlan,
  stage: PhaseStage,
  today: DateKey
): DateKey | null => {
  if (stage !== 'active' && stage !== 'break') {
    return null;
  }
  const start = phaseStart(phase);
  const weeks = Math.floor(daysBetween(start, today) / DAYS_PER_CHECK_IN) + 1;
  const next = addDays(
    start,
    Math.max(weeks * DAYS_PER_CHECK_IN, FIRST_CHECK_IN_DAYS)
  );
  return phase.finishBy === 'date' && next > plannedEnd(phase) ? null : next;
};

export const buildPhaseProgress = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey
): PhaseProgress => {
  const stage = resolvePhaseStage(phase, data.weightEntries, today);
  const startDate = phaseStart(phase);
  const revision = currentRevision(phase);
  const end = plannedEnd(phase);
  // A closed phase is read as of its last day, a future one as of its first.
  const lastDay = phase.closing?.lastDay ?? today;
  const readOn = lastDay < startDate ? startDate : lastDay;

  const weight = trendWeightOn(phase, data.weightEntries, readOn);
  const measured = paceOn(phase, data.weightEntries, readOn);
  const forecast =
    stage === 'active' || stage === 'break'
      ? buildForecast(phase, data, weight, measured, readOn)
      : { kind: 'none' as const };

  const startWeight = phase.revisions[0].weight;
  const totalDays = daysBetween(startDate, end) + 1;
  const dayNumber = daysBetween(startDate, readOn) + 1;
  const daysLeft = Math.max(daysBetween(readOn, end), 0);
  const change =
    revision.targetWeight === null ? 0 : revision.targetWeight - startWeight;
  const share = change
    ? (weight - startWeight) / change
    : dayNumber / Math.max(totalDays, 1);

  return {
    stage,
    verdict: judgePhase(phase, stage, forecast, weight, daysLeft),
    startDate,
    plannedEnd: end,
    dayNumber,
    totalDays,
    daysLeft,
    startWeight,
    weight,
    targetWeight: revision.targetWeight,
    share: Math.min(Math.max(share, 0), 1),
    kgPerWeek: measured === null ? null : measured * 7,
    plannedKgPerWeek: plannedKgPerDay(revision) * 7,
    forecast,
    days: totalPhaseDays(
      buildPhaseDays(
        phase,
        data,
        startDate,
        // Today is still being eaten; a closed phase's last day is not.
        phase.closing && readOn < today ? readOn : addDays(today, -1),
        today
      ),
      data.dailySnapshots
    ),
    finishedOn: finishedOn(phase, data.weightEntries, today),
    nextCheckIn: findNextCheckIn(phase, stage, today),
  };
};

export interface PhaseWeek {
  /** Counts from 1. */
  number: number;
  startDate: DateKey;
  endDate: DateKey;
  isCurrent: boolean;
  days: PhaseDay[];
  totals: PhaseDayTotals;
  weighIns: number;
  /** Trend change over the week (kg); `null` without a weigh-in in it. */
  weightChange: number | null;
  plannedChange: number;
}

/** Every started week of the phase, oldest first. */
export const buildPhaseWeeks = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey
): PhaseWeek[] => {
  const start = phaseStart(phase);
  const lastDay = phase.closing?.lastDay ?? today;
  const count = Math.floor(daysBetween(start, lastDay) / 7) + 1;

  return Array.from({ length: Math.max(count, 0) }, (_, index): PhaseWeek => {
    const startDate = addDays(start, index * 7);
    const endDate = addDays(startDate, 6);
    const readTo = endDate < lastDay ? endDate : lastDay;
    const days = buildPhaseDays(phase, data, startDate, endDate, today);
    const weighIns = data.weightEntries.filter(
      ({ date }) => date >= startDate && date <= readTo
    ).length;
    const before =
      index === 0
        ? phase.revisions[0].weight
        : trendWeightOn(phase, data.weightEntries, addDays(startDate, -1));
    return {
      number: index + 1,
      startDate,
      endDate,
      isCurrent: startDate <= today && today <= endDate && !phase.closing,
      days,
      totals: totalPhaseDays(days, data.dailySnapshots),
      weighIns,
      weightChange:
        weighIns > 0
          ? trendWeightOn(phase, data.weightEntries, readTo) - before
          : null,
      plannedChange:
        plannedWeightOn(phase, addDays(endDate, 1)) -
        plannedWeightOn(phase, startDate),
    };
  });
};

export interface PlannedWeek {
  number: number;
  startDate: DateKey;
  /** The last week ends with the phase. */
  endDate: DateKey;
  /** Planned weight at the end of the week (kg). */
  weight: number;
  plannedChange: number;
}

/** The weeks of the plan from week `from` (1-based) to the planned end. */
export const buildPlannedWeeks = (
  phase: PhasePlan,
  from: number
): PlannedWeek[] => {
  const start = phaseStart(phase);
  const end = plannedEnd(phase);
  const last = Math.floor(daysBetween(start, end) / 7) + 1;
  return Array.from({ length: Math.max(last - from + 1, 0) }, (_, index) => {
    const number = from + index;
    const startDate = addDays(start, (number - 1) * 7);
    const weekEnd = addDays(startDate, 6);
    const endDate = weekEnd < end ? weekEnd : end;
    const weight = plannedWeightOn(phase, addDays(endDate, 1));
    return {
      number,
      startDate,
      endDate,
      weight,
      plannedChange: weight - plannedWeightOn(phase, startDate),
    };
  });
};

const TDEE_WINDOW_DAYS = 14;

/**
 * Average TDEE of the recorded days in the last two weeks, for the targets a
 * plan shows. `null` when none was recorded.
 */
export const averageTdee = (
  dailySnapshots: Readonly<DailySnapshots>,
  today: DateKey
): number | null => {
  const recorded = Array.from({ length: TDEE_WINDOW_DAYS }, (_, index) =>
    Number(dailySnapshots[addDays(today, -1 - index)]?.tdee)
  ).filter((tdee) => tdee > 0);
  const values = recorded.length
    ? recorded
    : [Number(dailySnapshots[today]?.tdee)].filter((tdee) => tdee > 0);
  return values.length
    ? Math.round(values.reduce((sum, tdee) => sum + tdee, 0) / values.length)
    : null;
};
