/** Geometry of a phase's weight chart: weigh-ins, plan and forecast. */
import { MAINTAIN_RANGE_SHARE } from '../../constants/phases/phasePaces.ts';
import { addDays, daysBetween, plannedWeightOn } from './phasePlanning.ts';
import { trendWeightOn } from './phaseTrend.ts';
import type { WeightEntry } from '../../types/measurements.ts';
import type { ChartPoint, TaggedPoint } from '../visuals/bezierPath.ts';
import type { PhaseData, PhaseProgress } from './phaseProgress.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { DateKey } from '../../types/primitives.ts';

interface LineLabel extends ChartPoint {
  text: 'Plan' | 'Forecast';
  anchor: 'start' | 'end';
}

export interface PhaseChart {
  width: number;
  height: number;
  weighIns: (ChartPoint & { date: DateKey })[];
  /** From the starting weight through every weigh-in; long gaps are tagged. */
  line: TaggedPoint[];
  plan: ChartPoint[];
  /** From the latest weigh-in to the forecast end; empty without a forecast. */
  forecast: ChartPoint[];
  latest: (ChartPoint & { weight: number }) | null;
  /** Centre height and near edge of the latest weight's tag: clear of the line
   *  and the plan. */
  tag: (ChartPoint & { anchor: 'start' | 'end' }) | null;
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

/** Room the latest weight's tag needs beside its point. */
const TAG_WIDTH = 74;
const TAG_HALF_HEIGHT = 11;

const placeTag = (
  latest: ChartPoint,
  planY: number,
  isBulk: boolean,
  { width, height }: ChartFrame
): PhaseChart['tag'] => {
  // The line arrives from the upper left in a cut and the lower left in a
  // bulk, so the tag sits on the free diagonal that also avoids the plan.
  const wantsRight = latest.y <= planY !== isBulk;
  const fitsRight = latest.x + TAG_WIDTH <= width;
  const fitsLeft = latest.x >= TAG_WIDTH;
  const right = wantsRight ? fitsRight || !fitsLeft : !fitsLeft;
  const y = latest.y + (right !== isBulk ? -18 : 20);
  return {
    x: round1(latest.x + (right ? 7 : -7)),
    y: round1(Math.min(Math.max(y, TAG_HALF_HEIGHT), height - TAG_HALF_HEIGHT)),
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

/**
 * What the measured line runs through: the starting weight, then every weigh-in
 * of the phase. Breaks count here as in the other tabs; only the verdict and
 * the forecast leave them out.
 */
export const phaseReadings = (
  phase: PhasePlan,
  data: PhaseData,
  progress: PhaseProgress,
  today: DateKey
): WeightEntry[] => {
  const { startDate, startWeight, stage } = progress;
  if (stage === 'queued' || stage === 'scheduled') return [];
  const lastDay = phase.closing?.lastDay ?? today;
  const entries = data.weightEntries.filter(
    ({ date }) => date >= startDate && date <= lastDay
  );
  return entries[0]?.date === startDate
    ? entries
    : [{ date: startDate, weight: startWeight }, ...entries];
};

/** The scale spans at least this: a small change must not look like a cliff. */
const MIN_SPREAD_KG = 2;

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

  const readings = phaseReadings(phase, data, progress, today);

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
    ...readings.map(({ weight }) => weight),
    progress.startWeight,
    ...planWeights.map(({ weight }) => weight),
    ...(hasForecast ? [forecast.weight] : []),
    ...(band ? [progress.startWeight - band, progress.startWeight + band] : []),
  ];
  const low = Math.min(...shown);
  const high = Math.max(...shown);
  const spread = Math.max(high - low, MIN_SPREAD_KG);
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

  const line = readings.flatMap((reading, index): TaggedPoint[] => {
    const next = readings[index + 1];
    const gapLength = next ? daysBetween(reading.date, next.date) - 1 : 0;
    if (gapLength < 1) return [point(reading)];
    const step = (next.weight - reading.weight) / (gapLength + 1);
    return [
      point(reading),
      ...Array.from({ length: gapLength }, (_, gapDay) => ({
        ...point({
          date: addDays(reading.date, gapDay + 1),
          weight: reading.weight + step * (gapDay + 1),
        }),
        isInterpolated: true,
        gapLength,
      })),
    ];
  });
  const last = readings.at(-1);
  const latest = last ? { ...point(last), weight: last.weight } : null;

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
    hasForecast && latest
      ? point({ date: forecast.endDate, weight: forecast.weight })
      : null;
  const otherY =
    planDay > lastDay && forecastEnd && latest && forecastEnd.x > latest.x
      ? latest.y +
        ((forecastEnd.y - latest.y) * (planSpot.x - latest.x)) /
          (forecastEnd.x - latest.x)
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
  if (forecastEnd && latest && forecastEnd.x - latest.x >= MIN_LABEL_STRETCH) {
    const spot = {
      x: latest.x + (forecastEnd.x - latest.x) * 0.55,
      y: latest.y + (forecastEnd.y - latest.y) * 0.55,
    };
    labels.push(labelLine('Forecast', spot, isPlanLower, rises));
  }

  return {
    width,
    height,
    // The starting weight of the plan is not a weigh-in.
    weighIns: readings
      .filter((reading) => data.weightEntries.includes(reading))
      .map((entry) => ({ ...point(entry), date: entry.date })),
    line,
    plan: planWeights.map(point),
    forecast: latest && forecastEnd ? [latest, forecastEnd] : [],
    latest,
    tag: latest
      ? placeTag(
          latest,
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
