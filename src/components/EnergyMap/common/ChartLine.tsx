/**
 * The parts every line graph is made of, so the trackers, the phase charts and
 * the Insights sparklines look the same. Geometry: `utils/visuals/chartLine.ts`.
 */
import { Fragment, useId } from 'react';
import type { ReactNode } from 'react';
import type { ChartPoint as Point } from '../../../utils/visuals/bezierPath.ts';
import type { ChartRun } from '../../../utils/visuals/chartLine.ts';

const COLOR_FADE = 'transition-colors duration-300';
const SURFACE = 'rgb(var(--surface))';

/** Dashed lines at the axis numbers, and a solid baseline at the last one. */
export const ChartGrid = ({
  lines,
  width,
}: {
  lines: readonly number[];
  width: number;
}) =>
  lines.map((y, index) => {
    const isBaseline = index === lines.length - 1;
    return (
      <line
        key={y}
        x1={0}
        x2={width}
        y1={y}
        y2={y}
        stroke={isBaseline ? 'rgb(var(--foreground) / 0.6)' : 'currentColor'}
        strokeWidth={isBaseline ? 2 : 1}
        strokeDasharray={isBaseline ? 'none' : '4 6'}
        className={isBaseline ? 'opacity-80' : 'text-muted opacity-60'}
      />
    );
  });

interface ChartLineProps {
  runs: readonly ChartRun[];
  color: string;
  strokeWidth: number;
  /** The baseline: the fill fades from the top of the plot down to it. */
  height: number;
  topOpacity?: number;
  bottomOpacity?: number;
}

/** The readings: fill and line. One gradient spans the plot, so the pieces
 *  between long gaps share it. */
export const ChartLine = ({
  runs,
  color,
  strokeWidth,
  height,
  topOpacity = 0.3,
  bottomOpacity = 0.05,
}: ChartLineProps) => {
  const gradientId = useId();
  return (
    <>
      <defs>
        <linearGradient
          id={gradientId}
          gradientUnits="userSpaceOnUse"
          x1="0"
          x2="0"
          y1="0"
          y2={height}
        >
          <stop offset="0%" stopColor={color} stopOpacity={topOpacity} />
          <stop offset="100%" stopColor={color} stopOpacity={bottomOpacity} />
        </linearGradient>
      </defs>
      {runs.map((run, index) => (
        <Fragment key={index}>
          {run.areaData && (
            <path d={run.areaData} fill={`url(#${gradientId})`} />
          )}
          {run.pathData && (
            <path
              data-testid="chart-line"
              d={run.pathData}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={run.dashArray ?? 'none'}
              className={COLOR_FADE}
            />
          )}
        </Fragment>
      ))}
    </>
  );
};

/** One reading: a ring on the line, filled blue while it is selected. */
export const ChartPoint = ({
  x,
  y,
  radius,
  color,
  isSelected = false,
}: Point & { radius: number; color: string; isSelected?: boolean }) => (
  <circle
    cx={x}
    cy={y}
    r={isSelected ? radius + 2 : radius}
    fill={isSelected ? 'rgb(var(--accent-blue))' : SURFACE}
    stroke={isSelected ? SURFACE : color}
    strokeWidth={isSelected ? 3 : radius < 3 ? 1.6 : 2}
    className="tracker-graph-point"
  />
);

/** The latest reading, where a forecast takes over from the line. */
export const ChartEndPoint = ({
  x,
  y,
  radius,
  color,
}: Point & { radius: number; color: string }) => (
  <circle
    cx={x}
    cy={y}
    r={radius}
    fill={color}
    stroke={SURFACE}
    strokeWidth={2}
    className={COLOR_FADE}
  />
);

/** A phase's plan: grey dashes on every graph. */
export const ChartPlanLine = ({
  points,
  strokeWidth = 2,
  testId,
}: {
  points: string;
  strokeWidth?: number;
  testId?: string;
}) => (
  <polyline
    data-testid={testId}
    points={points}
    fill="none"
    strokeWidth={strokeWidth}
    strokeDasharray="7 5"
    strokeLinejoin="round"
    className="stroke-muted"
  />
);

/** Where the current pace leads: dots, so it is never taken for the plan. */
export const ChartForecastLine = ({
  points,
  color,
  strokeWidth,
}: {
  points: string;
  color: string;
  strokeWidth: number;
}) => (
  <polyline
    data-testid="chart-forecast"
    points={points}
    fill="none"
    stroke={color}
    strokeWidth={strokeWidth}
    strokeDasharray={`0.1 ${strokeWidth * 2.4}`}
    strokeLinecap="round"
    className={COLOR_FADE}
  />
);

/** A clear edge, since a grid or target line can run behind a name. */
const NAME_HALO = [
  '1px 1px',
  '1px -1px',
  '-1px 1px',
  '-1px -1px',
  '0 0 3px',
  '0 0 3px',
]
  .map((offset) => `${offset} rgb(var(--surface))`)
  .join(', ');

/**
 * The name of a line, written over the plot with its baseline at `y`. Text of
 * the page and not of the SVG: SVG text at a fixed size ignores Text size.
 */
export const ChartName = ({
  x,
  y,
  anchor = 'start',
  color,
  children,
}: {
  x: number;
  y: number;
  anchor?: 'start' | 'end';
  color?: string;
  children: ReactNode;
}) => (
  <span
    aria-hidden="true"
    data-testid="chart-name"
    className="pointer-events-none absolute whitespace-nowrap text-[12px] font-semibold leading-none text-muted transition-colors duration-300"
    style={{
      left: x,
      top: y,
      color,
      textShadow: NAME_HALO,
      transform: `translate(${anchor === 'end' ? '-100%' : '0'}, -82%)`,
    }}
  >
    {children}
  </span>
);

/** The latest value beside its point, where a graph has no axis. */
export const ChartValueTag = ({
  left,
  top,
  anchor,
  color,
  children,
}: {
  left: string;
  top: string;
  /** `start` puts the tag right of `left`, `end` left of it. */
  anchor: 'start' | 'end';
  color: string;
  children: ReactNode;
}) => (
  <div
    className="absolute whitespace-nowrap rounded-lg px-2 py-1 text-[12px] font-bold leading-none tabular-nums text-primary-foreground shadow-md transition-colors duration-300"
    style={{
      left,
      top,
      translate: `${anchor === 'start' ? '0' : '-100%'} -50%`,
      backgroundColor: color,
    }}
  >
    {children}
  </div>
);

/** The latest value on the axis, in the line's colour. */
export const AxisValueTag = ({
  y,
  color,
  value,
  unit,
  isCompact = false,
}: {
  y: number;
  color: string;
  value: ReactNode;
  unit: string;
  /** Stone needs more characters in the same column. */
  isCompact?: boolean;
}) => (
  <div
    data-testid="axis-value-tag"
    className={`absolute right-0.5 flex items-center justify-center whitespace-nowrap rounded-lg py-1 font-bold leading-none text-primary-foreground shadow-md transition-colors duration-300 ${
      isCompact ? 'px-1.5 text-[11px]' : 'px-2 text-[12px]'
    }`}
    style={{
      top: `${y}px`,
      transform: 'translateY(-50%)',
      backgroundColor: color,
    }}
  >
    <span>
      {value}
      <span
        className={`font-semibold opacity-90 ${isCompact ? 'text-[9px]' : 'text-[10px]'}`}
      >
        {unit}
      </span>
    </span>
  </div>
);

/** The plan's value on the axis. */
export const AxisPlanTag = ({ y, value }: { y: number; value: ReactNode }) => (
  <div
    data-testid="tracker-plan-tag"
    className="tracker-fade-in absolute right-0.5 whitespace-nowrap rounded-lg border border-border bg-surface-highlight px-2 py-0.5 text-center text-[11px] font-bold leading-tight text-foreground shadow-md"
    style={{ top: `${y}px`, translate: '0 -50%' }}
  >
    <span className="block text-[9px] font-semibold text-muted">Plan</span>
    {value}
  </div>
);
