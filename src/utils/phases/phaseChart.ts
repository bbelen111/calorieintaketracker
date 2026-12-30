/** Geometry of a phase's weight chart: trend, plan and forecast. */
import { MAINTAIN_RANGE_SHARE } from '../../constants/phases/phasePaces.ts';
import {
  addDays,
  daysBetween,
  isBreakDay,
  plannedWeightOn,
} from './phasePlanning.ts';
import { trendWeightOn } from './phaseTrend.ts';
import type { PhaseData, PhaseProgress } from './phaseProgress.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { DateKey } from '../../types/primitives.ts';

export interface ChartPoint {
  x: number;
  y: number;
}

interface LineLabel extends ChartPoint {
  text: 'Plan' | 'Forecast';
  anchor: 'start' | 'end';
}

export interface PhaseChart {
  width: number;
  height: number;
  weighIns: (ChartPoint & { date: DateKey })[];
  trend: ChartPoint[];
  plan: ChartPoint[];
  /** From today to the forecast end; empty without a forecast. */
  forecast: ChartPoint[];
  now: ChartPoint | null;
  /** Where the current weight is written: clear of the trend and the plan. */
  nowLabel: { x: number; y: number; anchor: 'start' | 'end' } | null;
  /** Break days, as x ranges. */
  breaks: { x: number; width: number }[];
  /** The 1% range of a maintain phase. */
  range: { y: number; height: number } | null;
  start: { x: number; date: DateKey };
  today: { x: number } | null;
  end: { x: number; date: DateKey };
  /** "Plan" and "Forecast", written clear of each other's line. */
  labels: LineLabel[];
  place: (date: DateKey, weight: number) => ChartPoint;
  /** The weight (kg) at a height of the chart. */
  weightAt: (y: number) => number;
}

interface ChartFrame {
  width: number;
  height: number;
  top: number;
  bottom: number;
  side: number;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Room a weight label needs beside the dot. */
const LABEL_WIDTH = 74;

const placeNowLabel = (
  now: ChartPoint,
  planY: number,
  isBulk: boolean,
  { width, height }: ChartFrame
): PhaseChart['nowLabel'] => {
  // The trend arrives from the upper left in a cut and the lower left in a
  // bulk, so the label sits on the free diagonal that also avoids the plan.
  const wantsRight = now.y <= planY !== isBulk;
  const fitsRight = now.x + LABEL_WIDTH <= width;
  const fitsLeft = now.x >= LABEL_WIDTH;
  const right = wantsRight ? fitsRight || !fitsLeft : !fitsLeft;
  const y = right !== isBulk ? now.y - 9 : now.y + 16;
  return {
    x: round1(now.x + (right ? 4 : -4)),
    y: round1(Math.min(Math.max(y, 11), height - 4)),
    anchor: right ? 'start' : 'end',
  };
};

/**
 * Writes a line's name beside it, off the line whatever its slope: a falling
 * line is free at its upper right and lower left, a rising one the other way.
 */
const labelLine = (
  text: LineLabel['text'],
  spot: ChartPoint,
  isAbove: boolean,
  rises: boolean
): LineLabel => {
  const isRight = isAbove !== rises;
  return {
    text,
    x: round1(spot.x + (isRight ? 8 : -8)),
    y: round1(spot.y + (isAbove ? -6 : 16)),
    anchor: isRight ? 'start' : 'end',
  };
};

/** A stretch of plan shorter than this cannot carry its label. */
const MIN_LABEL_STRETCH = 64;

export const buildPhaseChart = (
  phase: PhasePlan,
  data: PhaseData,
  progress: PhaseProgress,
  today: DateKey,
  frame: ChartFrame
): PhaseChart => {
  const { width, height, top, bottom, side } = frame;
  const { startDate, plannedEnd, forecast, stage } = progress;
  const lastDay = phase.closing?.lastDay ?? today;
  const hasStarted = stage !== 'queued' && stage !== 'scheduled';
  const hasForecast = forecast.kind === 'finish' && stage !== 'closed';
  const endDate = [
    plannedEnd,
    ...(hasStarted ? [lastDay] : []),
    ...(hasForecast ? [forecast.endDate] : []),
  ].reduce((last, date) => (date > last ? date : last));
  const days = Math.max(daysBetween(startDate, endDate), 1);

  const entries = hasStarted
    ? data.weightEntries.filter(
        ({ date }) =>
          date >= startDate &&
          date <= lastDay &&
          !isBreakDay(phase.breaks, date)
      )
    : [];
  const trendWeights = [
    { date: startDate, weight: progress.startWeight },
    ...entries
      .filter(({ date }) => date > startDate)
      .map(({ date }) => ({
        date,
        weight: trendWeightOn(phase, data.weightEntries, date),
      })),
  ];

  // The plan bends where a break starts or ends and where it was changed.
  const planDates = new Set<DateKey>([startDate, plannedEnd]);
  for (const { from } of phase.revisions.slice(1)) {
    planDates.add(addDays(from, -1));
    planDates.add(from);
  }
  for (const pause of phase.breaks) {
    planDates.add(pause.startDate);
    planDates.add(addDays(pause.endDate, 1));
  }
  const planWeights = [...planDates]
    .filter((date) => date >= startDate && date <= plannedEnd)
    .sort()
    .map((date) => ({ date, weight: plannedWeightOn(phase, date) }));

  const band =
    phase.direction === 'maintain'
      ? progress.startWeight * MAINTAIN_RANGE_SHARE
      : 0;
  const shown = [
    ...entries.map(({ weight }) => weight),
    ...trendWeights.map(({ weight }) => weight),
    ...planWeights.map(({ weight }) => weight),
    ...(hasForecast ? [forecast.weight] : []),
    ...(band ? [progress.startWeight - band, progress.startWeight + band] : []),
  ];
  const low = Math.min(...shown);
  const high = Math.max(...shown);
  // A phase that has barely moved must not be drawn as a cliff.
  const spread = Math.max(high - low, 1);
  const middle = (high + low) / 2;
  const topWeight = middle + spread / 2;

  const x = (date: DateKey) =>
    round1(side + (daysBetween(startDate, date) / days) * (width - side * 2));
  const y = (weight: number) =>
    round1(top + ((topWeight - weight) / spread) * (height - top - bottom));
  const point = ({ date, weight }: { date: DateKey; weight: number }) => ({
    x: x(date),
    y: y(weight),
  });

  const now = hasStarted
    ? point({ date: lastDay, weight: progress.weight })
    : null;
  const trend = trendWeights.map(point);

  // "Plan" sits on what is still to come, or on the days so far when the plan
  // is over; on the side of its line that the other line is not on.
  const isAheadLong = x(plannedEnd) - x(lastDay) >= MIN_LABEL_STRETCH;
  const [from, to] =
    isAheadLong && !phase.closing
      ? [lastDay, plannedEnd]
      : [startDate, lastDay < plannedEnd ? lastDay : plannedEnd];
  const planDay = addDays(from, Math.round(daysBetween(from, to) / 2));
  const planSpot = point({
    date: planDay,
    weight: plannedWeightOn(phase, planDay),
  });
  const forecastEnd =
    hasForecast && now
      ? point({ date: forecast.endDate, weight: forecast.weight })
      : null;
  const otherY =
    planDay > lastDay && forecastEnd && now && forecastEnd.x > now.x
      ? now.y +
        ((forecastEnd.y - now.y) * (planSpot.x - now.x)) /
          (forecastEnd.x - now.x)
      : y(
          hasStarted
            ? trendWeightOn(
                phase,
                data.weightEntries,
                planDay < lastDay ? planDay : lastDay
              )
            : progress.startWeight
        );
  const isPlanLower = planSpot.y >= otherY;
  const rises = phase.direction === 'bulk';
  const labels = [labelLine('Plan', planSpot, !isPlanLower, rises)];
  if (forecastEnd && now && forecastEnd.x - now.x >= MIN_LABEL_STRETCH) {
    const spot = {
      x: now.x + (forecastEnd.x - now.x) * 0.55,
      y: now.y + (forecastEnd.y - now.y) * 0.55,
    };
    labels.push(labelLine('Forecast', spot, isPlanLower, rises));
  }

  return {
    width,
    height,
    weighIns: entries.map((entry) => ({ ...point(entry), date: entry.date })),
    trend: now ? [...trend, now] : trend,
    plan: planWeights.map(point),
    forecast: now && forecastEnd ? [now, forecastEnd] : [],
    now,
    nowLabel: now
      ? placeNowLabel(
          now,
          y(plannedWeightOn(phase, lastDay)),
          phase.direction === 'bulk',
          frame
        )
      : null,
    breaks: phase.breaks
      .filter(({ startDate: from }) => from <= endDate)
      .map((pause) => {
        const from = x(pause.startDate);
        const until = pause.endDate < endDate ? pause.endDate : endDate;
        return { x: from, width: round1(Math.max(x(until) - from, 2)) };
      }),
    range: band
      ? {
          y: y(progress.startWeight + band),
          height: round1(
            y(progress.startWeight - band) - y(progress.startWeight + band)
          ),
        }
      : null,
    start: { x: x(startDate), date: startDate },
    today: hasStarted && !phase.closing ? { x: x(today) } : null,
    end: { x: x(endDate), date: endDate },
    labels,
    place: (date, weight) => point({ date, weight }),
    weightAt: (atY) =>
      topWeight - ((atY - top) / (height - top - bottom)) * spread,
  };
};

export const toPolyline = (points: readonly ChartPoint[]): string =>
  points.map(({ x, y }) => `${x},${y}`).join(' ');
