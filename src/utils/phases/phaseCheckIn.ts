/**
 * The weekly check-in: reads the week that ended, says why the phase is off
 * its plan, and offers a change. It never changes the plan by itself.
 *
 * Intake explains most misses, and lowering a target nobody hit would only
 * make it harder to hit. So calories are up for a change only when the weight
 * missed the plan and the intake does not explain it.
 */
import { KCAL_PER_KG_BODYWEIGHT } from '../../constants/goals/goalDefinitions.ts';
import {
  CHECK_IN_MIN_LOGGED_DAYS,
  CHECK_IN_MIN_WEIGH_INS,
  DAYS_PER_CHECK_IN,
  FIRST_CHECK_IN_DAYS,
} from '../../constants/phases/phasePaces.ts';
import { toSurplusKcal } from '../calculations/energySign.ts';
import {
  addDays,
  countBreakDays,
  currentRevision,
  daysBetween,
  directionSign,
  judgePlan,
  plannedEnd,
  plannedKgPerDay,
} from './phasePlanning.ts';
import {
  buildPaceWindowDays,
  buildPhaseDays,
  buildPhaseProgress,
  resolvePhaseStage,
  totalPhaseDays,
} from './phaseProgress.ts';
import { paceOn, phaseStart, trendWeightOn } from './phaseTrend.ts';
import type { PlanWarning } from './phasePlanning.ts';
import type {
  PhaseData,
  PhaseDayTotals,
  PhaseProgress,
} from './phaseProgress.ts';
import type {
  PhaseCheckInChoice,
  PhasePlan,
  PhaseRevision,
} from '../../types/phasePlan.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { DailySnapshot } from '../../types/snapshots.ts';

/** Share of an energy miss that intake must cover to explain it. */
const EXPLAINED_SHARE = 0.5;
/** A miss smaller than this (kcal/day) means the pace now fits the plan. */
const PACE_MATCH_KCAL = 40;
/** Largest TDEE error a check-in corrects for (kcal/day). */
const MAX_TDEE_ERROR_KCAL = 500;
/** Too few days left for new calories to change the finish. */
const MIN_DAYS_TO_ADJUST = 7;
/** Weight needs this long to show what a changed target does. */
const SETTLING_DAYS = 14;

export type PhaseCheckInOutcome =
  | 'onTrack'
  /** Off the plan, and intake explains it: the target stays. */
  | 'intakeOff'
  /** Off the plan although intake matched: a change is offered. */
  | 'weightOff'
  /** The pace fits now, but earlier weeks left the phase off its plan. */
  | 'earlierWeeks'
  /** The target changed too recently to judge. */
  | 'settling';

export interface PhaseCheckInOption {
  choice: Exclude<PhaseCheckInChoice, 'keep'>;
  revision: PhaseRevision;
  endDate: DateKey;
  /** Average daily target the option gives (kcal). */
  averageTarget: number;
  warnings: PlanWarning[];
}

export interface PhaseCheckIn {
  /** The day it fell due. */
  date: DateKey;
  weekNumber: number;
  weekStart: DateKey;
  weekEnd: DateKey;
  outcome: PhaseCheckInOutcome;
  /** Average intake minus target over the days the pace came from (kcal). */
  avgGap: number;
  progress: PhaseProgress;
  week: PhaseDayTotals;
  weighIns: number;
  weightChange: number;
  plannedChange: number;
  /** Measured and planned pace (kg/week, signed). */
  kgPerWeek: number | null;
  plannedKgPerWeek: number;
  /** Actual TDEE minus the estimate (kcal/day), when the weight tells. */
  tdeeError: number | null;
  averageTarget: number;
  options: PhaseCheckInOption[];
}

/** The last check-in day on or before `today`, or `null` before the first. */
export const lastCheckInDate = (
  phase: PhasePlan,
  today: DateKey
): DateKey | null => {
  const start = phaseStart(phase);
  const elapsed = daysBetween(start, today);
  return elapsed < FIRST_CHECK_IN_DAYS
    ? null
    : addDays(
        start,
        Math.floor(elapsed / DAYS_PER_CHECK_IN) * DAYS_PER_CHECK_IN
      );
};

const averageOf = (
  snapshots: readonly DailySnapshot[],
  read: (snapshot: DailySnapshot) => number
): number =>
  snapshots.reduce((sum, snapshot) => sum + read(snapshot), 0) /
  snapshots.length;

/**
 * How far the TDEE estimate is off, from what was eaten and what the weight
 * did. Smart AT already moves the estimate the same way, so its share on the
 * latest day is taken as given and only the rest is reported.
 */
const measureTdeeError = (
  snapshots: readonly DailySnapshot[],
  kgPerDay: number
): number | null => {
  const latest = snapshots[snapshots.length - 1];
  if (!latest) {
    return null;
  }
  const actual =
    averageOf(snapshots, ({ intake }) => intake) -
    kgPerDay * KCAL_PER_KG_BODYWEIGHT;
  const correction = (snapshot: DailySnapshot) =>
    Number(snapshot.adaptiveThermogenesisCorrection) || 0;
  const estimate =
    averageOf(snapshots, (snapshot) => snapshot.tdee - correction(snapshot)) +
    correction(latest);
  const error = Math.round(actual - estimate);
  return Math.min(Math.max(error, -MAX_TDEE_ERROR_KCAL), MAX_TDEE_ERROR_KCAL);
};

const buildOptions = ({
  phase,
  data,
  today,
  progress,
  tdeeError,
  tdee,
  bmr,
}: {
  phase: PhasePlan;
  data: PhaseData;
  today: DateKey;
  progress: PhaseProgress;
  tdeeError: number;
  tdee: number;
  bmr: number;
}): PhaseCheckInOption[] => {
  const revision = currentRevision(phase);
  const { targetWeight } = revision;
  const weight = trendWeightOn(phase, data.weightEntries, today);
  const targetFor = (delta: number) => Math.round((tdee + delta) / 10) * 10;
  const options: PhaseCheckInOption[] = [];
  const end = plannedEnd(phase);

  const daysLeft = daysBetween(today, end);
  const activeLeft = daysLeft - countBreakDays(phase.breaks, today, end);
  if (daysLeft >= MIN_DAYS_TO_ADJUST && activeLeft > 0) {
    const required =
      targetWeight === null
        ? 0
        : ((targetWeight - weight) / activeLeft) * KCAL_PER_KG_BODYWEIGHT;
    const dailyDelta = toSurplusKcal(
      0 + Math.round((required + tdeeError) / 10) * 10
    );
    const averageTarget = targetFor(dailyDelta);
    const { problem, warnings } = judgePlan(
      phase.direction,
      weight,
      required,
      averageTarget,
      bmr
    );
    if (!problem && dailyDelta !== revision.dailyDelta) {
      options.push({
        choice: 'calories',
        revision: {
          from: today,
          weight,
          targetWeight,
          dailyDelta,
          span: phase.finishBy === 'date' ? daysLeft : activeLeft,
        },
        endDate: end,
        averageTarget,
        warnings,
      });
    }
  }

  const { forecast } = progress;
  const planned = plannedKgPerDay(revision);
  if (forecast.kind === 'finish' && targetWeight !== null && planned) {
    const endDate =
      phase.finishBy === 'weight'
        ? forecast.endDate
        : addDays(end, forecast.daysBehind);
    const days = daysBetween(today, endDate);
    const span =
      phase.finishBy === 'date'
        ? days
        : days - countBreakDays(phase.breaks, today);
    if (span > 0 && endDate !== end) {
      options.push({
        choice: 'date',
        revision: {
          from: today,
          weight,
          targetWeight,
          dailyDelta: revision.dailyDelta,
          span,
        },
        endDate,
        averageTarget: targetFor(revision.dailyDelta),
        warnings: [],
      });
    }
  }
  return options;
};

/** Intake covers at least half of the miss, in the same direction. */
const explains = (gap: number, miss: number): boolean =>
  Math.sign(gap) === Math.sign(miss) &&
  Math.abs(gap) >= Math.abs(miss) * EXPLAINED_SHARE;

/**
 * Why the phase is where it is: the one judgement behind the check-in and the
 * detail screen's assessment.
 */
export const explainPhase = (
  phase: PhasePlan,
  data: PhaseData,
  progress: PhaseProgress,
  today: DateKey
): { outcome: PhaseCheckInOutcome; avgGap: number } => {
  const revision = currentRevision(phase);
  const measured = paceOn(phase, data.weightEntries, today);
  const avgGap =
    totalPhaseDays(buildPaceWindowDays(phase, data, today), data.dailySnapshots)
      .avgGap ?? 0;
  const { verdict } = progress;
  if (
    measured === null ||
    verdict === 'onTrack' ||
    verdict === 'inRange' ||
    verdict === 'early'
  ) {
    return { outcome: 'onTrack', avgGap };
  }

  const previous = phase.revisions[phase.revisions.length - 2];
  if (
    previous !== undefined &&
    previous.dailyDelta !== revision.dailyDelta &&
    daysBetween(revision.from, today) < SETTLING_DAYS
  ) {
    return { outcome: 'settling', avgGap };
  }

  // Positive when the weight ran higher than the plan.
  const miss = (measured - plannedKgPerDay(revision)) * KCAL_PER_KG_BODYWEIGHT;
  if (phase.direction !== 'maintain') {
    const towardTarget = miss * directionSign(phase.direction);
    const missesPlan =
      verdict === 'ahead' ? towardTarget > 0 : towardTarget < 0;
    if (!missesPlan || Math.abs(miss) < PACE_MATCH_KCAL) {
      return { outcome: 'earlierWeeks', avgGap };
    }
  }
  return {
    outcome: explains(avgGap, miss) ? 'intakeOff' : 'weightOff',
    avgGap,
  };
};

/** The week a due check-in looks at, or `null` when none waits for an answer. */
const readCheckInWeek = (phase: PhasePlan, data: PhaseData, today: DateKey) => {
  const date = lastCheckInDate(phase, today);
  if (
    resolvePhaseStage(phase, data.weightEntries, today) !== 'active' ||
    date === null ||
    phase.checkIns.some((record) => record.date === date)
  ) {
    return null;
  }
  const weekStart = addDays(date, -DAYS_PER_CHECK_IN);
  const weekEnd = addDays(date, -1);
  const week = totalPhaseDays(
    buildPhaseDays(phase, data, weekStart, weekEnd, today),
    data.dailySnapshots
  );
  const weighIns = data.weightEntries.filter(
    (entry) => entry.date >= weekStart && entry.date <= weekEnd
  ).length;
  return week.loggedDays < CHECK_IN_MIN_LOGGED_DAYS ||
    weighIns < CHECK_IN_MIN_WEIGH_INS
    ? null
    : { date, weekStart, weekEnd, week, weighIns };
};

export const isCheckInReady = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey
): boolean => readCheckInWeek(phase, data, today) !== null;

/**
 * The check-in waiting for an answer, or `null`: none is due, it was answered,
 * or the week has too little logged to judge. `tdee` and `bmr` are today's.
 */
export const buildPhaseCheckIn = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey,
  { tdee, bmr }: { tdee: number; bmr: number }
): PhaseCheckIn | null => {
  const checked = readCheckInWeek(phase, data, today);
  if (!checked) {
    return null;
  }
  const { date, weekStart, weekEnd, week, weighIns } = checked;
  const progress = buildPhaseProgress(phase, data, today);
  const revision = currentRevision(phase);
  const measured = paceOn(phase, data.weightEntries, today);
  const planned = plannedKgPerDay(revision);
  const windowSnapshots = buildPaceWindowDays(phase, data, today).map(
    (day) => data.dailySnapshots[day.date]
  );
  const tdeeError =
    measured === null ? null : measureTdeeError(windowSnapshots, measured);
  const { outcome, avgGap } = explainPhase(phase, data, progress, today);

  return {
    date,
    weekNumber: daysBetween(phaseStart(phase), date) / DAYS_PER_CHECK_IN,
    weekStart,
    weekEnd,
    outcome,
    avgGap,
    progress,
    week,
    weighIns,
    weightChange:
      trendWeightOn(phase, data.weightEntries, weekEnd) -
      trendWeightOn(phase, data.weightEntries, addDays(weekStart, -1)),
    plannedChange: planned * DAYS_PER_CHECK_IN,
    kgPerWeek: measured === null ? null : measured * 7,
    plannedKgPerWeek: planned * 7,
    tdeeError,
    averageTarget: Math.round((tdee + revision.dailyDelta) / 10) * 10,
    options:
      outcome === 'weightOff' || outcome === 'earlierWeeks'
        ? buildOptions({
            phase,
            data,
            today,
            progress,
            tdeeError: tdeeError ?? 0,
            tdee,
            bmr,
          })
        : [],
  };
};

/** The phase after a check-in was answered. */
export const answerCheckIn = (
  phase: PhasePlan,
  checkIn: Pick<PhaseCheckIn, 'date' | 'options'>,
  choice: PhaseCheckInChoice,
  now: number
): PhasePlan => {
  const option = checkIn.options.find((entry) => entry.choice === choice);
  if (choice !== 'keep' && !option) {
    return phase;
  }
  return {
    ...phase,
    checkIns: [...phase.checkIns, { date: checkIn.date, choice }],
    revisions: option
      ? withRevision(phase.revisions, option.revision)
      : phase.revisions,
    updatedAt: now,
  };
};

/** Adds a revision; one made earlier the same day is replaced. */
export const withRevision = (
  revisions: readonly PhaseRevision[],
  next: PhaseRevision
): PhaseRevision[] => [
  ...revisions.filter((revision) => revision.from < next.from),
  next,
];
