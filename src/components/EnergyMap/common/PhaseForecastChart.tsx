import { memo, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useGraphRefresh } from '../../../hooks/useContentRefresh.ts';
import { useRevealOnce } from '../../../hooks/useRevealOnce.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import {
  buildChartRuns,
  CHART_LINE_WIDTH,
} from '../../../utils/visuals/chartLine.ts';
import {
  buildPhaseChart,
  toPolyline,
} from '../../../utils/phases/phaseChart.ts';
import {
  describeVerdict,
  formatPhaseDate,
  PHASE_LINE_COLORS,
} from '../../../utils/phases/phasePresentation.ts';
import {
  ChartEndPoint,
  ChartForecastLine,
  ChartLine,
  ChartPlanLine,
  ChartValueTag,
} from './ChartLine.tsx';
import type {
  PhaseData,
  PhaseProgress,
} from '../../../utils/phases/phaseProgress.ts';
import type { PhasePlan } from '../../../types/phasePlan.ts';
import type { DateKey } from '../../../types/primitives.ts';

interface PhaseForecastChartProps {
  phase: PhasePlan;
  data: PhaseData;
  progress: PhaseProgress;
  today: DateKey;
  /** `card` is the short version in the Logbook, without a legend. */
  size?: 'full' | 'card';
  /** Makes the full chart a button to the weight tracker. */
  onOpenTracker?: () => void;
}

const FRAMES = {
  full: { width: 320, height: 176, top: 30, bottom: 17, side: 6 },
  card: { width: 320, height: 104, top: 28, bottom: 12, side: 6 },
} as const;

/** The full chart draws on mount, the card when it is first on screen. */
const DRAW_CLASSES = {
  full: {
    frame: 'phase-chart-frame',
    lines: 'phase-chart-lines',
    now: 'phase-chart-now',
  },
  card: {
    frame: 'chart-reveal-frame',
    lines: 'chart-reveal-lines',
    now: 'chart-reveal-now',
  },
} as const;

const LEGEND_LINE = 'inline-block w-4 border-t-2';

/**
 * Weight so far, the plan, and where the current pace leads. Its lines draw once:
 * on the full chart when it opens, on the card once per phase while the app is
 * open. After that a new plan or weight refreshes it.
 */
export const PhaseForecastChart = memo(function PhaseForecastChart({
  phase,
  data,
  progress,
  today,
  size = 'full',
  onOpenTracker,
}: PhaseForecastChartProps) {
  const units = useUnits();
  const isFull = size === 'full';
  const chart = useMemo(
    () => buildPhaseChart(phase, data, progress, today, FRAMES[size]),
    [phase, data, progress, today, size]
  );
  const { width, height, latest, tag, range } = chart;
  const [plan, forecast] = useMemo(
    () => [chart.plan, chart.forecast].map(toPolyline),
    [chart]
  );
  const runs = useMemo(
    () => buildChartRuns(chart.line, { width, height, toEdges: false }),
    [chart, width, height]
  );
  const chartRef = useGraphRefresh(
    `${plan}|${runs.map(({ pathData }) => pathData).join('')}|${forecast}`
  );
  const { ref: revealRef, isRevealed } = useRevealOnce({
    playedKey: `phase-card:${phase.id}`,
    afterLanding: true,
  });
  const draw = DRAW_CLASSES[size];
  const color = PHASE_LINE_COLORS[describeVerdict(phase, progress, today).tone];
  const weight = units.bodyWeight.format(latest?.weight ?? progress.weight, {
    fixed: 1,
  });
  const day = (date: DateKey) => formatPhaseDate(date, today);
  // "Today" gives way to the dates at the ends.
  const todayShare = chart.today ? chart.today.x / width : null;
  const showToday =
    todayShare !== null && todayShare > 0.22 && todayShare < 0.78;

  const viewBox = `0 0 ${width} ${height}`;

  const label = `Weight from ${day(chart.start.date)} to ${day(chart.end.date)}, now ${weight}`;
  const content = (
    <div ref={chartRef} data-testid="phase-chart">
      <div
        ref={isFull ? undefined : revealRef}
        data-revealed={isFull || isRevealed}
        className="relative"
      >
        <svg
          viewBox={viewBox}
          className="block h-auto w-full"
          role="img"
          aria-label={label}
        >
          {range && (
            <rect
              x={0}
              y={range.y}
              width={width}
              height={range.height}
              rx={4}
              className="fill-accent-green/10"
            />
          )}
          {chart.breaks.map((pause) => (
            <rect
              key={pause.x}
              x={pause.x}
              y={0}
              width={pause.width}
              height={height}
              className="fill-accent-blue/10"
            />
          ))}
          <line
            x1={0}
            x2={width}
            y1={height - 0.5}
            y2={height - 0.5}
            className="stroke-border"
          />
          {isFull && chart.today && (
            <line
              x1={chart.today.x}
              x2={chart.today.x}
              y1={0}
              y2={height}
              strokeDasharray="2 4"
              className="stroke-border"
            />
          )}
          <ChartPlanLine points={plan} strokeWidth={1.75} />
        </svg>
        <div
          className={`pointer-events-none absolute inset-0 overflow-hidden ${draw.frame}`}
        >
          <svg
            viewBox={viewBox}
            aria-hidden="true"
            className={`block h-full w-full ${draw.lines}`}
          >
            <ChartLine
              runs={runs}
              color={color}
              strokeWidth={CHART_LINE_WIDTH.card}
              height={height}
            />
            {chart.forecast.length > 0 && (
              <ChartForecastLine
                points={forecast}
                color={color}
                strokeWidth={CHART_LINE_WIDTH.card}
              />
            )}
          </svg>
        </div>
        {latest && tag && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 ${draw.now}`}
          >
            <svg viewBox={viewBox} className="block h-full w-full">
              <ChartEndPoint
                x={latest.x}
                y={latest.y}
                radius={4}
                color={color}
              />
            </svg>
            <ChartValueTag
              left={`${(tag.x / width) * 100}%`}
              top={`${(tag.y / height) * 100}%`}
              anchor={tag.anchor}
              color={color}
            >
              {weight}
            </ChartValueTag>
          </div>
        )}
      </div>
      <div className="relative mt-1.5 flex justify-between text-[10px] text-muted">
        <span>{day(chart.start.date)}</span>
        {showToday && (
          <span
            className="absolute -translate-x-1/2"
            style={{ left: `${(todayShare ?? 0) * 100}%` }}
          >
            Today
          </span>
        )}
        <span>{day(chart.end.date)}</span>
      </div>
      {isFull && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
          {latest && (
            <span className="inline-flex items-center gap-1.5">
              <span className={LEGEND_LINE} style={{ borderColor: color }} />
              Weight
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className={`${LEGEND_LINE} border-dashed border-muted`} />
            Plan
          </span>
          {chart.forecast.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`${LEGEND_LINE} border-dotted`}
                style={{ borderColor: color }}
              />
              Forecast
            </span>
          )}
          {range && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-xs bg-accent-green/20" />
              1% range
            </span>
          )}
          {chart.breaks.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-xs bg-accent-blue/20" />
              Break
            </span>
          )}
          {onOpenTracker && (
            <span className="ml-auto inline-flex items-center gap-0.5 text-xs font-semibold text-accent-blue">
              Tracker
              <ChevronRight size={14} aria-hidden="true" />
            </span>
          )}
        </div>
      )}
    </div>
  );

  return onOpenTracker ? (
    <button
      type="button"
      onClick={onOpenTracker}
      aria-label={`${label}. Open in the weight tracker`}
      className="block w-full rounded-xl text-left pressable-card focus-ring"
    >
      {content}
    </button>
  ) : (
    content
  );
});
