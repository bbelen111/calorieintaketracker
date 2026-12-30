/**
 * Weight inside a phase, measured by trend and never by one weigh-in.
 *
 * Time runs in ACTIVE days: a break takes no time and its weigh-ins are left
 * out, so the water weight of a holiday is not read as a change of pace.
 */
import {
  countBreakDays,
  currentRevision,
  daysBetween,
  isBreakDay,
} from './phasePlanning.ts';
import type { WeightEntry } from '../../types/measurements.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { DateKey } from '../../types/primitives.ts';

interface WeighIn {
  /** Active days since the phase started. */
  day: number;
  weight: number;
}

const LEVEL_WINDOW_DAYS = 14;
const LEVEL_MIN_POINTS = 4;
const LEVEL_MIN_SPAN_DAYS = 5;
const AVERAGE_WINDOW_DAYS = 7;

export const PACE_WINDOW_DAYS = 28;
const PACE_MIN_POINTS = 4;
const PACE_MIN_SPAN_DAYS = 10;

/** The phase's first day; for a queued phase, the day its plan was made. */
export const phaseStart = (phase: PhasePlan): DateKey =>
  phase.startDate ?? phase.revisions[0].from;

/** Active days from the start to `date`. */
export const activeDayOf = (phase: PhasePlan, date: DateKey): number => {
  const start = phaseStart(phase);
  return daysBetween(start, date) - countBreakDays(phase.breaks, start, date);
};

const collectWeighIns = (
  phase: PhasePlan,
  entries: readonly WeightEntry[],
  until: DateKey
): WeighIn[] => {
  const start = phaseStart(phase);
  const points = entries
    .filter(
      (entry) =>
        entry.date >= start &&
        entry.date <= until &&
        !isBreakDay(phase.breaks, entry.date)
    )
    .map((entry) => ({
      day: activeDayOf(phase, entry.date),
      weight: entry.weight,
    }));
  return points[0]?.day === 0
    ? points
    : [{ day: 0, weight: phase.revisions[0].weight }, ...points];
};

const fitLine = (
  points: readonly WeighIn[]
): { slope: number; at: (day: number) => number } => {
  const meanDay = points.reduce((sum, { day }) => sum + day, 0) / points.length;
  const meanWeight =
    points.reduce((sum, { weight }) => sum + weight, 0) / points.length;
  let covariance = 0;
  let variance = 0;
  for (const { day, weight } of points) {
    covariance += (day - meanDay) * (weight - meanWeight);
    variance += (day - meanDay) ** 2;
  }
  const slope = variance > 0 ? covariance / variance : 0;
  return { slope, at: (day) => meanWeight + slope * (day - meanDay) };
};

const levelOf = (points: readonly WeighIn[], today: number): number => {
  const last = points[points.length - 1];
  const recent = points.filter(({ day }) => day > today - LEVEL_WINDOW_DAYS);
  if (
    recent.length >= LEVEL_MIN_POINTS &&
    last.day - recent[0].day >= LEVEL_MIN_SPAN_DAYS
  ) {
    return fitLine(recent).at(last.day);
  }
  const week = points.filter(({ day }) => day > last.day - AVERAGE_WINDOW_DAYS);
  // In the first days the starting weight would hold the average back.
  const sample = week.length > 1 && week[0].day === 0 ? week.slice(1) : week;
  return sample.reduce((sum, { weight }) => sum + weight, 0) / sample.length;
};

/** Trend weight (kg) on a day; the starting weight before any weigh-in. */
export const trendWeightOn = (
  phase: PhasePlan,
  entries: readonly WeightEntry[],
  date: DateKey
): number =>
  levelOf(collectWeighIns(phase, entries, date), activeDayOf(phase, date));

/**
 * Measured weight change over the last four active weeks, kg per active day
 * (signed), or `null` while there is too little to go on.
 */
export const paceOn = (
  phase: PhasePlan,
  entries: readonly WeightEntry[],
  date: DateKey
): number | null => {
  const today = activeDayOf(phase, date);
  const points = collectWeighIns(phase, entries, date).filter(
    ({ day }) => day >= today - PACE_WINDOW_DAYS
  );
  const span = points.length
    ? points[points.length - 1].day - points[0].day
    : 0;
  return points.length >= PACE_MIN_POINTS && span >= PACE_MIN_SPAN_DAYS
    ? fitLine(points).slope
    : null;
};

/**
 * The first day the trend reached the plan's target weight, or `null`. Counts
 * from the plan in force, so moving the target reopens the phase.
 */
export const findTargetReachedDate = (
  phase: PhasePlan,
  entries: readonly WeightEntry[],
  today: DateKey
): DateKey | null => {
  const { from, weight, targetWeight } = currentRevision(phase);
  if (phase.finishBy !== 'weight' || targetWeight === null) {
    return null;
  }
  const gains = targetWeight > weight;
  const start = phaseStart(phase);
  const until = phase.closing ? phase.closing.lastDay : today;
  const hit = entries.find((entry) => {
    if (
      entry.date < from ||
      entry.date > until ||
      isBreakDay(phase.breaks, entry.date) ||
      daysBetween(start, entry.date) < LEVEL_MIN_SPAN_DAYS
    ) {
      return false;
    }
    const level = trendWeightOn(phase, entries, entry.date);
    return gains ? level >= targetWeight : level <= targetWeight;
  });
  return hit?.date ?? null;
};

/**
 * The weight a new phase starts from: the average of the week up to `date`,
 * else the nearest weigh-in within two weeks, else `fallback` (the profile).
 */
export const startingWeightOn = (
  entries: readonly WeightEntry[],
  date: DateKey,
  fallback: number
): number => {
  const near = entries
    .map((entry) => ({ ...entry, away: daysBetween(entry.date, date) }))
    .filter(({ away }) => Math.abs(away) <= LEVEL_WINDOW_DAYS);
  const week = near.filter(
    ({ away }) => away >= 0 && away < AVERAGE_WINDOW_DAYS
  );
  const sample = week.length
    ? week
    : near.sort((a, b) => Math.abs(a.away) - Math.abs(b.away)).slice(0, 1);
  return sample.length
    ? Math.round(
        (sample.reduce((sum, { weight }) => sum + weight, 0) / sample.length) *
          100
      ) / 100
    : fallback;
};
