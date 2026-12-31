/**
 * What the phase screens say. One place for the words, so the Home card, the
 * Logbook, the detail screen and the notifications describe a phase the same
 * way. Weights and energy go through the unit formatter.
 */
import {
  FIRST_CHECK_IN_DAYS,
  PHASE_PACES,
} from '../../constants/phases/phasePaces.ts';
import { formatDateLabel } from '../measurements/weight.ts';
import { addDays, daysBetween, isBreakDay } from './phasePlanning.ts';
import { explainPhase } from './phaseCheckIn.ts';
import { breakEndsOn } from './phaseRecords.ts';
import type { PlanProblem, PlanWarning } from './phasePlanning.ts';
import type { PhaseCheckIn, PhaseCheckInOutcome } from './phaseCheckIn.ts';
import type { PhaseData, PhaseProgress } from './phaseProgress.ts';
import type { PhaseDirection, PhasePlan } from '../../types/phasePlan.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

export type PhaseTone = 'good' | 'warn' | 'info' | 'neutral';

export const PHASE_TONE_CLASSES: Readonly<
  Record<PhaseTone, { text: string; pill: string; badge: string }>
> = {
  good: {
    text: 'text-accent-green',
    pill: 'text-accent-green bg-accent-green/15 border-accent-green/40',
    badge: 'bg-accent-green/15 text-accent-green',
  },
  warn: {
    text: 'text-accent-yellow',
    pill: 'text-accent-yellow bg-accent-yellow/15 border-accent-yellow/40',
    badge: 'bg-accent-yellow/15 text-accent-yellow',
  },
  info: {
    text: 'text-accent-blue',
    pill: 'text-accent-blue bg-accent-blue/15 border-accent-blue/40',
    badge: 'bg-accent-blue/15 text-accent-blue',
  },
  neutral: {
    text: 'text-muted',
    pill: 'text-muted bg-surface-highlight border-border',
    badge: 'bg-surface-highlight text-muted',
  },
};

/** The measured line takes the verdict's colour; the plan stays grey. Not
 *  judged yet is blue: grey would read as a second plan line. */
export const PHASE_LINE_COLORS: Readonly<Record<PhaseTone, string>> = {
  good: 'rgb(var(--accent-green))',
  warn: 'rgb(var(--accent-yellow))',
  info: 'rgb(var(--accent-blue))',
  neutral: 'rgb(var(--accent-blue))',
};

export const PHASE_DIRECTION_META: Readonly<
  Record<PhaseDirection, { label: string; description: string; dot: string }>
> = {
  cut: {
    label: 'Cut',
    description: 'Lose weight, below your TDEE',
    dot: 'bg-accent-orange',
  },
  bulk: {
    label: 'Bulk',
    description: 'Gain weight, above your TDEE',
    dot: 'bg-accent-green',
  },
  maintain: {
    label: 'Maintain',
    description: 'Hold weight for a set time',
    dot: 'bg-accent-blue',
  },
};

export const countOf = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

/** `Feb 10`, with the year once the month alone could be misread. */
export const formatPhaseDate = (date: DateKey, today: DateKey): string =>
  formatDateLabel(
    date,
    Math.abs(daysBetween(today, date)) > 300
      ? { month: 'short', day: 'numeric', year: 'numeric' }
      : { month: 'short', day: 'numeric' }
  );

/** Weekly pace without its sign: `0.56 kg/wk`. */
export const formatPace = (
  kgPerWeek: number,
  { bodyWeight }: UnitFormatter
): string => `${bodyWeight.formatAmount(kgPerWeek, { digits: 2 })}/wk`;

/** `10 weeks`, or days under two weeks. */
export const formatPhaseLength = (days: number): string =>
  days < 14 ? countOf(days, 'day') : countOf(Math.round(days / 7), 'week');

/** The pace a plan asks for: `-0.62 kg/wk`, or `hold weight`. */
export const describePlannedPace = (
  kgPerWeek: number,
  { bodyWeight }: UnitFormatter
): string =>
  kgPerWeek === 0 ? 'hold weight' : bodyWeight.formatRate(kgPerWeek);

/** The bare number of a pace, beside one that already names the unit. */
export const formatPaceNumber = (
  kgPerWeek: number,
  { bodyWeight }: UnitFormatter
): string => Math.abs(bodyWeight.toNumber(kgPerWeek) ?? 0).toFixed(2);

/** `-0.62`: a signed pace beside one that already names the unit. */
export const formatSignedPaceNumber = (
  kgPerWeek: number,
  units: UnitFormatter
): string =>
  `${kgPerWeek > 0 ? '+' : kgPerWeek < 0 ? '-' : ''}${formatPaceNumber(kgPerWeek, units)}`;

/** Where the phase is in its days: `Day 35 of 70`. */
export const describePhaseDay = (progress: PhaseProgress): string => {
  const { stage, totalDays, dayNumber, startDate } = progress;
  if (stage === 'queued' || stage === 'scheduled') {
    return formatPhaseLength(totalDays);
  }
  const isOver = stage === 'review' || stage === 'lapsed';
  if (isOver || stage === 'closed') {
    const days =
      isOver && progress.finishedOn
        ? daysBetween(startDate, progress.finishedOn) + 1
        : dayNumber;
    return `${countOf(days, 'day')}, planned ${totalDays}`;
  }
  return `Day ${dayNumber} of ${totalDays}`;
};

/** The day the plan goes on after the running break, or `null`. */
export const breakResumesOn = (
  phase: PhasePlan,
  today: DateKey
): DateKey | null => {
  const last = breakEndsOn(phase, today);
  return last && addDays(last, 1);
};

export const describeVerdict = (
  phase: PhasePlan,
  progress: PhaseProgress,
  today: DateKey
): { label: string; tone: PhaseTone } => {
  const { verdict, forecast } = progress;
  const daysOff =
    forecast.kind === 'finish' ? Math.abs(forecast.daysBehind) : 0;
  switch (verdict) {
    case 'onTrack':
      return { label: 'On track', tone: 'good' };
    case 'behind':
      return { label: `${countOf(daysOff, 'day')} behind`, tone: 'warn' };
    case 'ahead':
      return { label: `${countOf(daysOff, 'day')} ahead`, tone: 'info' };
    case 'stalled':
      return { label: 'Off track', tone: 'warn' };
    case 'inRange':
      return { label: 'In range', tone: 'good' };
    case 'aboveRange':
      return { label: 'Above range', tone: 'warn' };
    case 'belowRange':
      return { label: 'Below range', tone: 'warn' };
    case 'paused':
      return { label: 'On a break', tone: 'info' };
    case 'waiting':
      return {
        label: phase.startDate
          ? `Starts ${formatPhaseDate(phase.startDate, today)}`
          : 'Queued',
        tone: 'neutral',
      };
    case 'finished':
      return phase.closing?.reason === 'endedEarly'
        ? { label: 'Ended early', tone: 'neutral' }
        : { label: 'Complete', tone: 'good' };
    default:
      return { label: 'Too early to judge', tone: 'neutral' };
  }
};

/** The day the phase is expected to end, by forecast when there is one. */
export const expectedEnd = (progress: PhaseProgress): DateKey =>
  progress.forecast.kind === 'finish'
    ? progress.forecast.endDate
    : (progress.finishedOn ?? progress.plannedEnd);

export interface PhaseHeadline {
  label: string;
  value: string;
  detail: string;
}

/** The big answer at the top of the detail screen: will it finish in time? */
export const describeHeadline = (
  phase: PhasePlan,
  progress: PhaseProgress,
  today: DateKey,
  { bodyWeight }: UnitFormatter
): PhaseHeadline => {
  const { forecast, plannedEnd, stage } = progress;
  const day = (date: DateKey) => formatPhaseDate(date, today);

  if (stage === 'closed') {
    return {
      label: phase.closing?.reason === 'endedEarly' ? 'Ended' : 'Finished',
      value: day(phase.closing?.lastDay ?? plannedEnd),
      detail: `planned ${day(plannedEnd)}`,
    };
  }
  if (stage === 'review' || stage === 'lapsed') {
    return {
      label: 'Finished',
      value: day(progress.finishedOn ?? plannedEnd),
      detail: `planned ${day(plannedEnd)}`,
    };
  }
  const breakEnd = breakEndsOn(phase, today);
  if (breakEnd) {
    return {
      label: 'Break ends',
      value: day(breakEnd),
      detail: `planned finish ${day(plannedEnd)}`,
    };
  }
  if (phase.direction === 'maintain') {
    return {
      label: stage === 'active' ? 'Time left' : 'Length',
      value: countOf(
        stage === 'active' ? progress.daysLeft : progress.totalDays,
        'day'
      ),
      detail: phase.startDate ? `ends ${day(plannedEnd)}` : '',
    };
  }
  if (forecast.kind === 'finish') {
    return phase.finishBy === 'date'
      ? {
          label: `Forecast on ${day(plannedEnd)}`,
          value: bodyWeight.format(forecast.weight, { fixed: 1 }),
          detail: `planned ${bodyWeight.format(progress.targetWeight, { fixed: 1 })}`,
        }
      : {
          label: 'Forecast finish',
          value: day(forecast.endDate),
          detail: `planned ${day(plannedEnd)}`,
        };
  }
  if (stage === 'queued') {
    return {
      label: 'Planned length',
      value: formatPhaseLength(progress.totalDays),
      detail: 'starts after the current phase',
    };
  }
  return {
    label: 'Planned finish',
    value: day(plannedEnd),
    detail:
      forecast.kind === 'stalled'
        ? 'no forecast at this pace'
        : stage === 'scheduled'
          ? formatPhaseLength(progress.totalDays)
          : progress.dayNumber <= FIRST_CHECK_IN_DAYS
            ? `forecast from day ${FIRST_CHECK_IN_DAYS + 1}`
            : 'forecast needs more weigh-ins',
  };
};

/**
 * The headline as one short line under the card's verdict. The chart above it
 * shows the last day, and the verdict why there is no forecast.
 */
export const describeCardFinish = (
  phase: PhasePlan,
  progress: PhaseProgress,
  today: DateKey,
  units: UnitFormatter
): string => {
  const { forecast, stage, targetWeight } = progress;
  if (phase.direction === 'maintain') {
    return `Ends ${formatPhaseDate(expectedEnd(progress), today)}`;
  }
  const { label, value, detail } = describeHeadline(
    phase,
    progress,
    today,
    units
  );
  if (stage === 'review' || stage === 'lapsed') {
    return `${label} ${value}, ${detail}`;
  }
  if (forecast.kind !== 'finish' || stage === 'break') {
    return `${label} ${value}`;
  }
  if (phase.finishBy === 'date') {
    const planned = units.bodyWeight.parts(targetWeight, { fixed: 1 });
    return `Forecast ${value}${planned ? `, planned ${planned.value}` : ''}`;
  }
  return `Finish ${value}, ${detail}`;
};

const describeOutcome = (
  phase: PhasePlan,
  progress: PhaseProgress,
  outcome: PhaseCheckInOutcome,
  avgGap: number,
  today: DateKey,
  { energy }: UnitFormatter
): string => {
  const { verdict } = progress;
  const isAhead = verdict === 'ahead';
  const gap = `Intake averages ${energy.format(Math.abs(avgGap))}/day ${
    avgGap > 0 ? 'above' : 'below'
  } target.`;
  const isMaintain = phase.direction === 'maintain';

  switch (outcome) {
    case 'intakeOff':
      return isMaintain
        ? `${gap} This accounts for the change in weight.`
        : `${gap} This accounts for the ${isAhead ? 'faster pace' : 'delay'}.`;
    case 'weightOff':
      return isMaintain
        ? 'Intake does not explain the change in weight. The next check-in offers a new target.'
        : `Intake does not explain the ${
            isAhead ? 'faster pace' : 'delay'
          }. The next check-in offers a change of plan.`;
    case 'earlierWeeks':
      return `The pace now matches the plan. Earlier weeks left it ${
        isAhead ? 'ahead' : 'behind'
      }.`;
    case 'settling': {
      const changed = phase.revisions[phase.revisions.length - 1].from;
      return `The target changed on ${formatPhaseDate(changed, today)}. Weight needs two weeks to show the effect.`;
    }
    default:
      return Math.abs(avgGap) < 50
        ? 'Intake and weight both match the plan. No change needed.'
        : 'Weight matches the plan. No change needed.';
  }
};

/** One or two plain sentences: the state, and what explains it. */
export const describeAssessment = (
  phase: PhasePlan,
  data: PhaseData,
  progress: PhaseProgress,
  today: DateKey,
  units: UnitFormatter
): string => {
  const { stage, verdict, dayNumber, startWeight, weight } = progress;
  const day = (date: DateKey) => formatPhaseDate(date, today);

  if (stage === 'queued') {
    return 'Starts when the current phase has been reviewed. The plan is worked out again from your weight on that day.';
  }
  if (stage === 'scheduled') {
    return `Your target does not change until ${day(progress.startDate)}.`;
  }
  if (stage === 'break') {
    const last = breakEndsOn(phase, today) ?? today;
    return `Target calories are at your TDEE. Progress is not judged, and the plan resumes on ${day(addDays(last, 1))}.`;
  }
  if (stage === 'lapsed') {
    return 'The review is still open. Target calories are at maintenance until it is done.';
  }
  if (stage === 'review') {
    const until = day(addDays(progress.finishedOn ?? today, 7));
    return phase.finishBy === 'weight'
      ? `Target weight reached. Without a review the plan runs until ${until}, then switches to maintenance.`
      : `The last planned day has passed. Without a review the plan runs until ${until}, then switches to maintenance.`;
  }
  if (verdict === 'early') {
    return dayNumber <= FIRST_CHECK_IN_DAYS
      ? 'Water weight changes too much in the first two weeks to judge pace.'
      : 'Too few weigh-ins to judge pace. Three a week are enough.';
  }

  const { outcome, avgGap } = explainPhase(phase, data, progress, today);
  if (phase.direction === 'maintain') {
    const drift = weight - startWeight;
    const position = `Weight is ${units.bodyWeight.formatAmount(drift)} ${
      drift >= 0 ? 'above' : 'below'
    } the start, ${verdict === 'inRange' ? 'inside' : 'outside'} the 1% range.`;
    return verdict === 'inRange'
      ? position
      : `${position} ${describeOutcome(phase, progress, outcome, avgGap, today, units)}`;
  }
  return describeOutcome(phase, progress, outcome, avgGap, today, units);
};

/** `Next check-in: tomorrow`; empty when none is coming. */
export const describeNextCheckIn = (
  progress: PhaseProgress,
  today: DateKey
): string => {
  const { nextCheckIn, dayNumber } = progress;
  if (!nextCheckIn) {
    return '';
  }
  const name =
    dayNumber <= FIRST_CHECK_IN_DAYS ? 'First check-in' : 'Next check-in';
  return daysBetween(today, nextCheckIn) === 1
    ? `${name}: tomorrow`
    : `${name}: ${formatPhaseDate(nextCheckIn, today)}`;
};

/** `Dec 24 – 30`, or `Nov 26 – Dec 2` across a month. */
export const formatDateRange = (from: DateKey, to: DateKey): string => {
  const start = formatDateLabel(from, { month: 'short', day: 'numeric' });
  const end = formatDateLabel(to, { month: 'short', day: 'numeric' });
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${start} – ${formatDateLabel(to, { day: 'numeric' })}`
    : `${start} – ${end}`;
};

/** Whether a break may start on this day. */
export const canTakeBreak = (phase: PhasePlan, date: DateKey): boolean =>
  phase.closing === null && !isBreakDay(phase.breaks, date);

/** The part of a phase's plan a problem names, in words the user can act on. */
export const describePlanProblem = (
  problem: PlanProblem,
  direction: PhaseDirection
): string => {
  switch (problem) {
    case 'wrongDirection':
      return `Choose a target ${
        direction === 'cut' ? 'below' : 'above'
      } your current weight.`;
    case 'noDays':
      return 'Choose an end date after the start date.';
    case 'tooLong':
      return 'This plan takes more than two years. Choose a closer target or a faster pace.';
    case 'paceBlocked':
      return direction === 'maintain'
        ? 'This pace is too fast.'
        : `This pace is above the limit of ${PHASE_PACES[direction].blockedAbovePercent}% of body weight a week.`;
    default:
      return 'This target is too far below your BMR. Choose a slower pace.';
  }
};

export const describePlanWarning = (
  warning: PlanWarning,
  direction: PhaseDirection,
  { averageTarget, bmr }: { averageTarget: number; bmr: number },
  { energy }: UnitFormatter
): string =>
  warning === 'belowBmr'
    ? `Average target of ${energy.format(averageTarget)} is below your BMR (${energy.format(bmr)}).`
    : direction === 'bulk'
      ? 'Above the fastest suggested pace. More of the gain is likely to be fat.'
      : 'Above the fastest suggested pace. More of the loss is likely to be muscle.';

/** `Standard, 0.75%`, or just the percent of a custom pace. */
export const formatPacePercent = (
  direction: PhaseDirection,
  percent: number
): string => {
  const text = `${Number(percent.toFixed(2))}%`;
  const preset =
    direction === 'maintain'
      ? undefined
      : PHASE_PACES[direction].paces.find(
          (pace) => Math.abs(pace.percent - percent) < 0.02
        );
  return preset ? `${preset.label}, ${preset.percent}%` : text;
};

const MATCHED_GAP_KCAL = 60;
/** A TDEE error smaller than this is noise, and is not mentioned. */
const TDEE_ERROR_SHOWN_KCAL = 30;

/** The check-in's title and its reason. */
export const describeCheckIn = (
  phase: PhasePlan,
  checkIn: PhaseCheckIn,
  { energy }: UnitFormatter
): { title: string; text: string } => {
  const { outcome, avgGap, progress, tdeeError } = checkIn;
  const { verdict } = progress;
  const isAhead = verdict === 'ahead';
  switch (outcome) {
    case 'intakeOff':
      return {
        title: `Intake ${avgGap > 0 ? 'above' : 'below'} target`,
        text:
          phase.direction === 'maintain'
            ? 'The change in weight is explained by intake, so the target stays the same.'
            : `The ${isAhead ? 'faster' : 'slower'} pace is explained by intake, so the target stays the same.`,
      };
    case 'weightOff': {
      const movement =
        phase.direction === 'maintain'
          ? `weight ${verdict === 'aboveRange' ? 'rose' : 'fell'} out of range`
          : `weight ${phase.direction === 'cut' ? 'fell' : 'rose'} ${
              isAhead ? 'faster' : 'more slowly'
            } than planned`;
      const intake =
        Math.abs(avgGap) < MATCHED_GAP_KCAL
          ? `Intake matched the target, but ${movement}.`
          : `Intake does not explain why ${movement}.`;
      const error = Math.round((tdeeError ?? 0) / 10) * 10;
      return {
        title: 'Plan needs a change',
        text:
          Math.abs(error) < TDEE_ERROR_SHOWN_KCAL
            ? intake
            : `${intake} Your TDEE is likely about ${energy.format(Math.abs(error))}/day ${
                error < 0 ? 'below' : 'above'
              } the estimate.`,
      };
    }
    case 'earlierWeeks':
      return {
        title: 'Pace matches the plan',
        text: `Earlier weeks left the phase ${
          isAhead ? 'ahead' : 'behind'
        }. The plan can stay as it is, or change to fit.`,
      };
    case 'settling':
      return {
        title: 'New target, too early to judge',
        text: 'Weight needs two weeks to show what a changed target does.',
      };
    default:
      return {
        title: verdict === 'early' ? 'Too early to judge' : 'On plan',
        text:
          verdict === 'early'
            ? 'There are too few weigh-ins to judge pace. The target stays the same.'
            : 'Weight matches the plan. No change needed.',
      };
  }
};
