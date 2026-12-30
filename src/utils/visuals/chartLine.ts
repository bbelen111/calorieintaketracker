/**
 * The one line every line graph draws: a curve through the readings, filled to
 * the baseline and dashed across long gaps. Drawn by `common/ChartLine.tsx`.
 */
import { buildBezierPaths, buildGapAwarePathRuns } from './bezierPath.ts';
import type { ChartPoint, PathRun, TaggedPoint } from './bezierPath.ts';

export interface ChartRun extends PathRun {
  pathData: string;
  areaData: string;
}

interface ChartRunOptions {
  width: number;
  /** The baseline the fill ends on. */
  height: number;
  /** Run the first and last value on to the edges of the plot. */
  toEdges?: boolean;
}

/** Line widths: a full-screen plot, and a graph on a card. */
export const CHART_LINE_WIDTH = { screen: 3, card: 2.5 } as const;

export const buildChartRuns = (
  points: (TaggedPoint | null)[],
  { width, height, toEdges = true }: ChartRunOptions
): ChartRun[] => {
  const runs = buildGapAwarePathRuns(points);
  // The edges belong to the first and last run, so a run between two gaps
  // never reaches for them. A lone reading becomes a flat line end to end.
  return runs.map((run, index) => {
    const left = toEdges && index === 0;
    const right = toEdges && index === runs.length - 1;
    return {
      ...run,
      ...buildBezierPaths(run.points, {
        chartWidth: width,
        chartHeight: height,
        extendToEdges:
          left && right ? true : left ? 'left' : right ? 'right' : false,
        singlePointStretch: left && right,
      }),
    };
  });
};

/**
 * Ring size for readings that share a width: smaller as they get closer, and
 * none (0) once they would touch and hide the line.
 */
export const chartPointRadius = (points: readonly ChartPoint[]): number => {
  if (points.length < 2) return 4;
  const spacing =
    (points[points.length - 1].x - points[0].x) / (points.length - 1);
  if (spacing >= 24) return 6;
  if (spacing >= 10) return 4;
  return spacing >= 7 ? 3 : 0;
};

/** Room an axis tag needs from the next one, centre to centre. */
export const AXIS_TAG_GAP_PX = 32;
/** An axis number closer than this to a tag would show through it. */
const AXIS_TICK_CLEAR_PX = 20;

/** Where the plan's tag goes: at its height, or beside the current value. */
export const placePlanTag = (planY: number, currentY: number): number => {
  if (Math.abs(planY - currentY) >= AXIS_TAG_GAP_PX) return planY;
  return currentY + (planY >= currentY ? AXIS_TAG_GAP_PX : -AXIS_TAG_GAP_PX);
};

export const isClearOfTags = (
  y: number,
  tags: readonly (number | null | undefined)[]
): boolean =>
  tags.every((tag) => tag == null || Math.abs(y - tag) > AXIS_TICK_CLEAR_PX);
