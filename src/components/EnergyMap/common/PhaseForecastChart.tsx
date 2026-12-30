import { memo, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useGraphRefresh } from '../../../hooks/useContentRefresh.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import {
  buildPhaseChart,
  toPolyline,
} from '../../../utils/phases/phaseChart.ts';
import {
  describeVerdict,
  formatPhaseDate,
  PHASE_LINE_CLASSES,
} from '../../../utils/phases/phasePresentation.ts';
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
  /** `card` is the short version in the Logbook: no weigh-ins, no legend. */
  size?: 'full' | 'card';
  /** Makes the full chart a button to the weight tracker. */
  onOpenTracker?: () => void;
}

const FRAMES = {
  full: { width: 320, height: 158, top: 16, bottom: 17, side: 6 },
  card: { width: 320, height: 94, top: 14, bottom: 17, side: 6 },
} as const;

const LEGEND_LINE = 'inline-block w-4 border-t-2';

/**
 * Weight so far, the plan, and where the current pace leads. The full chart draws
 * its lines once when it opens; after that a new plan or weight refreshes it.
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
  const [plan, trend, forecast] = useMemo(
    () => [chart.plan, chart.trend, chart.forecast].map(toPolyline),
    [chart]
  );
  const chartRef = useGraphRefresh(`${plan}|${trend}|${forecast}`);
  const tone = PHASE_LINE_CLASSES[describeVerdict(phase, progress, today).tone];
  const { width, height, now, nowLabel, range } = chart;
  const weight = units.bodyWeight.format(progress.weight, { fixed: 1 });
  const day = (date: DateKey) => formatPhaseDate(date, today);
  // "Today" gives way to the dates at the ends.
  const todayShare = chart.today ? chart.today.x / width : null;
  const showToday =
    todayShare !== null && todayShare > 0.22 && todayShare < 0.78;

  const viewBox = `0 0 ${width} ${height}`;

  const label = `Weight from ${day(chart.start.date)} to ${day(chart.end.date)}, now ${weight}`;
  const content = (
    <div ref={chartRef} data-testid="phase-chart">
      <div className="relative">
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
          {isFull && now && chart.today && (
            <line
              x1={now.x}
              x2={now.x}
              y1={0}
              y2={height}
              strokeDasharray="2 4"
              className="stroke-border"
            />
          )}
          <polyline
            points={plan}
            fill="none"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-muted/60"
          />
          {isFull &&
            chart.weighIns.map((point) => (
              <circle
                key={point.x}
                cx={point.x}
                cy={point.y}
                r={1.6}
                className={`transition-colors duration-300 ${tone.dot}`}
              />
            ))}
        </svg>
        <div
          className={`pointer-events-none absolute inset-0 overflow-hidden ${isFull ? 'phase-chart-frame' : ''}`}
        >
          <svg
            viewBox={viewBox}
            aria-hidden="true"
            className={`block h-full w-full ${isFull ? 'phase-chart-lines' : ''}`}
          >
            {chart.forecast.length > 0 && (
              <polyline
                points={forecast}
                fill="none"
                strokeWidth={2}
                strokeDasharray="5 5"
                strokeLinecap="round"
                className={`transition-colors duration-300 ${tone.stroke}`}
              />
            )}
            {chart.trend.length > 1 && (
              <polyline
                points={trend}
                fill="none"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`transition-colors duration-300 ${tone.stroke}`}
              />
            )}
          </svg>
        </div>
        <svg
          viewBox={viewBox}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 h-full w-full ${isFull ? 'phase-chart-now' : ''}`}
        >
          {now && (
            <circle
              cx={now.x}
              cy={now.y}
              r={4}
              strokeWidth={2}
              className={`transition-colors duration-300 stroke-surface ${tone.fill}`}
            />
          )}
          {nowLabel && (
            <text
              x={nowLabel.x}
              y={nowLabel.y}
              textAnchor={nowLabel.anchor}
              fontSize={12}
              className="fill-foreground font-bold"
            >
              {weight}
            </text>
          )}
        </svg>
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
          <span className="inline-flex items-center gap-1.5">
            <span className={`${LEGEND_LINE} ${tone.legend}`} />
            Trend
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={`${LEGEND_LINE} border-muted/60`} />
            Plan
          </span>
          {chart.forecast.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className={`${LEGEND_LINE} border-dashed ${tone.legend}`} />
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
