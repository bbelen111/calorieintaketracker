import { useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useElementSize } from '../../../../hooks/useElementSize.ts';
import { useSelectionCardRoom } from '../../../../hooks/useSelectionCardRoom.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import {
  buildPhaseChart,
  phaseReadings,
  toPolyline,
} from '../../../../utils/phases/phaseChart.ts';
import { comparedWeightOn } from '../../../../utils/phases/phaseComparison.ts';
import {
  addDays,
  daysBetween,
  isBreakDay,
} from '../../../../utils/phases/phasePlanning.ts';
import {
  describeHeadline,
  describePhaseDay,
  PHASE_DIRECTION_META,
  PHASE_LINE_COLORS,
  PHASE_TONE_CLASSES,
} from '../../../../utils/phases/phasePresentation.ts';
import { trendWeightOn } from '../../../../utils/phases/phaseTrend.ts';
import {
  buildChartRuns,
  CHART_LINE_WIDTH,
  chartPointRadius,
  isClearOfTags,
  placePlanTag,
} from '../../../../utils/visuals/chartLine.ts';
import {
  formatPanelDate,
  formatTimelineLabel,
} from '../../../../utils/visuals/trackerHelpers.tsx';
import {
  AxisPlanTag,
  AxisValueTag,
  ChartEndPoint,
  ChartForecastLine,
  ChartGrid,
  ChartLine,
  ChartPlanLine,
  ChartPoint,
} from '../../common/ChartLine.tsx';
import { RefreshText } from '../../common/RefreshText.tsx';
import { TrackerGuideLine } from '../../common/TrackerGuideLine.tsx';
import {
  TrackerCardMetric,
  TrackerSelectionCard,
} from '../../common/TrackerSelectionCard.tsx';
import type { PointerEvent } from 'react';
import type { WeightEntry } from '../../../../types/measurements.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { PhaseComparison } from '../../../../utils/phases/phaseComparison.ts';
import type { PhaseData } from '../../../../utils/phases/phaseProgress.ts';

const Y_TICK_COUNT = 7;
const TIMELINE_TRACK_HEIGHT = 36;
/** Where every tracker's chart layer starts. */
const PLOT_TOP_PX = 8;
const PLOT_SIDE_PX = 12;
/** Room under the lowest weight, so the line lies in the plot as in the other
 *  tabs instead of starting on the baseline. */
const PLOT_BOTTOM_SHARE = 0.18;
/** The marker of a selected day where the weigh-ins are too close for rings. */
const MIN_SELECTED_RADIUS = 4;
/** A tap this near a weigh-in means that weigh-in; a day can be 4px wide. */
const SNAP_PX = 10;
/** A press that moves further than this reads the days under it. */
const SCRUB_PX = 6;

interface WeightPhaseSummaryProps {
  comparison: PhaseComparison;
  data: PhaseData;
  today: DateKey;
  onOpenPhase?: (phaseId: string) => void;
}

/** What the Phase tab says above its chart: which phase, and how it stands. */
export const WeightPhaseSummary = ({
  comparison,
  data,
  today,
  onOpenPhase,
}: WeightPhaseSummaryProps) => {
  const units = useUnits();
  const { bodyWeight } = units;
  const { phase, progress, verdict } = comparison;
  const headline = describeHeadline(phase, progress, today, units);
  const latest =
    phaseReadings(phase, data, progress, today).at(-1)?.weight ??
    progress.weight;

  return (
    <div className="bg-surface px-4 pb-3 pt-3">
      <button
        type="button"
        onClick={() => onOpenPhase?.(phase.id)}
        className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-surface-highlight/50 px-3 py-2 text-left pressable-card focus-ring"
      >
        <span
          aria-hidden="true"
          className={`h-2.5 w-2.5 shrink-0 rounded-full ${PHASE_DIRECTION_META[phase.direction].dot}`}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">
            {phase.name}
          </span>
          <span className="block text-xs text-muted">
            {describePhaseDay(progress)}
          </span>
        </span>
        <span className="shrink-0 text-xs text-muted">Open phase</span>
        <ChevronRight
          size={16}
          aria-hidden="true"
          className="shrink-0 text-muted"
        />
      </button>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <p className="mb-1 text-xs uppercase tracking-wide text-muted">
            {progress.stage === 'closed' ? 'Final Weight' : 'Current Weight'}
          </p>
          <p className="text-2xl font-bold text-foreground">
            <RefreshText text={bodyWeight.format(latest, { fixed: 1 })} />
          </p>
          <p className="mt-1 text-[11px] text-muted">
            Trend {bodyWeight.format(progress.weight, { fixed: 1 })}
          </p>
        </div>
        <div>
          <p className="mb-1 text-xs uppercase tracking-wide text-muted">
            {headline.label}
          </p>
          <p className="text-2xl font-bold text-foreground">
            <RefreshText text={headline.value} />
          </p>
          <p
            className={`mt-1 text-xs font-medium ${PHASE_TONE_CLASSES[verdict.tone].text}`}
          >
            {verdict.label}
          </p>
        </div>
      </div>
    </div>
  );
};

interface WeightPhaseChartProps {
  comparison: PhaseComparison;
  data: PhaseData;
  today: DateKey;
  onAddEntry?: (date: string) => void;
  onEditEntry?: (entry: WeightEntry) => void;
}

/**
 * The whole phase in the space the other tabs give their chart: weigh-ins,
 * plan and forecast on one screen, with the trackers' selection card.
 */
export const WeightPhaseChart = ({
  comparison,
  data,
  today,
  onAddEntry,
  onEditEntry,
}: WeightPhaseChartProps) => {
  const { bodyWeight } = useUnits();
  const { phase, progress, verdict } = comparison;
  const {
    ref: plotRef,
    width: measuredWidth,
    height: measuredHeight,
  } = useElementSize('weight-tracker-phase');
  const width = measuredWidth || 300;
  const height =
    measuredHeight > 0
      ? Math.max(measuredHeight - TIMELINE_TRACK_HEIGHT - 24, 100)
      : 200;
  const top = useSelectionCardRoom(height);
  const chart = useMemo(
    () =>
      buildPhaseChart(phase, data, progress, today, {
        width,
        height,
        top,
        side: PLOT_SIDE_PX,
        bottom: Math.round(height * PLOT_BOTTOM_SHARE),
      }),
    [phase, data, progress, today, width, height, top]
  );
  const [plan, forecast] = useMemo(
    () => [chart.plan, chart.forecast].map(toPolyline),
    [chart]
  );
  const runs = useMemo(
    () => buildChartRuns(chart.line, { width, height, toEdges: false }),
    [chart, width, height]
  );
  const pointRadius = chartPointRadius(chart.weighIns);
  const entries = useMemo(
    () => new Map(data.weightEntries.map((entry) => [entry.date, entry])),
    [data.weightEntries]
  );

  // The card keeps its last day while it fades out.
  const [selected, setSelected] = useState<DateKey | null>(null);
  const [shown, setShown] = useState<DateKey | null>(null);
  if (selected && selected !== shown) setShown(selected);
  const press = useRef<{ x: number; scrubs: boolean } | null>(null);

  const lastDay = phase.closing?.lastDay ?? today;
  const { startDate, targetWeight } = progress;
  const color = PHASE_LINE_COLORS[verdict.tone];

  const dayAt = (event: PointerEvent<HTMLElement>): DateKey | null => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const near = chart.weighIns.reduce<(typeof chart.weighIns)[number] | null>(
      (best, point) =>
        Math.abs(point.x - x) <= SNAP_PX &&
        (!best || Math.abs(point.x - x) < Math.abs(best.x - x))
          ? point
          : best,
      null
    );
    if (near) return near.date;
    const perDay =
      (chart.end.x - chart.start.x) /
      Math.max(daysBetween(chart.start.date, chart.end.date), 1);
    const date = addDays(
      startDate,
      Math.max(Math.round((x - chart.start.x) / perDay), 0)
    );
    return date > lastDay ? null : date;
  };

  const openEntry = (date: DateKey) => {
    const entry = entries.get(date);
    if (entry) onEditEntry?.(entry);
    else onAddEntry?.(date);
    setSelected(null);
  };

  const entry = shown ? (entries.get(shown) ?? null) : null;
  const dayTrend = shown
    ? trendWeightOn(phase, data.weightEntries, shown)
    : null;
  const dayPlan = shown ? comparedWeightOn(comparison, shown) : null;
  // Like the other tabs: a guide on every day, a marker on a weigh-in.
  const guideX = selected ? chart.place(selected, progress.weight).x : null;
  const selectedPoint = chart.weighIns.find(({ date }) => date === selected);

  const ticks = Array.from({ length: Y_TICK_COUNT }, (_, index) => {
    const y = (height / (Y_TICK_COUNT - 1)) * index;
    return { y, weight: chart.weightAt(y) };
  });
  const { latest, today: todayMark, range } = chart;
  const planWeight = comparedWeightOn(comparison, lastDay);
  const planTagY =
    planWeight === null || !latest
      ? null
      : placePlanTag(chart.place(lastDay, planWeight).y, latest.y);
  const showsToday =
    todayMark !== null &&
    todayMark.x > width * 0.2 &&
    todayMark.x < width * 0.8;
  const targetY =
    targetWeight === null ? null : chart.place(startDate, targetWeight).y;

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onClick={() => setSelected(null)}
    >
      <div className="flex flex-1 overflow-hidden pb-1 pr-2">
        <div
          ref={plotRef}
          data-testid="phase-tab-plot"
          className="relative flex-1 touch-pan-y select-none overflow-hidden rounded-l-lg"
          onPointerDown={(event) => {
            press.current = { x: event.clientX, scrubs: false };
          }}
          onPointerMove={(event) => {
            const pressed = press.current;
            if (!pressed) return;
            if (Math.abs(event.clientX - pressed.x) > SCRUB_PX) {
              pressed.scrubs = true;
            }
            const date = pressed.scrubs ? dayAt(event) : null;
            if (date) setSelected(date);
          }}
          onPointerLeave={() => {
            press.current = null;
          }}
          onPointerCancel={() => {
            press.current = null;
          }}
          onPointerUp={(event) => {
            const pressed = press.current;
            press.current = null;
            if (!pressed || pressed.scrubs) return;
            const date = dayAt(event);
            setSelected((current) => (current === date ? null : date));
          }}
          // The tap was handled on `pointerup`; the graph would dismiss it.
          onClick={(event) => event.stopPropagation()}
        >
          <div
            className="absolute inset-x-0 isolate"
            style={{ top: PLOT_TOP_PX, height }}
          >
            <TrackerGuideLine x={guideX} height={height} />
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`${phase.name}: ${bodyWeight.format(latest?.weight ?? progress.weight, { fixed: 1 })}, ${verdict.label}`}
              className="block"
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
              <ChartGrid lines={ticks.map(({ y }) => y)} width={width} />
              {targetY !== null && (
                <>
                  <line
                    x1={0}
                    x2={width}
                    y1={targetY}
                    y2={targetY}
                    className="stroke-muted"
                  />
                  <text
                    x={10}
                    y={targetY - 7}
                    fontSize={12}
                    className="fill-muted font-semibold"
                  >
                    Target {bodyWeight.format(targetWeight, { fixed: 1 })}
                  </text>
                </>
              )}
              <ChartPlanLine points={plan} />
            </svg>
            <div className="phase-chart-frame pointer-events-none absolute inset-0 overflow-hidden">
              <svg
                width={width}
                height={height}
                aria-hidden="true"
                className="phase-chart-lines block"
              >
                <ChartLine
                  runs={runs}
                  color={color}
                  strokeWidth={CHART_LINE_WIDTH.screen}
                  height={height}
                />
                {chart.forecast.length > 0 && (
                  <ChartForecastLine
                    points={forecast}
                    color={color}
                    strokeWidth={CHART_LINE_WIDTH.screen}
                  />
                )}
                {pointRadius > 0 &&
                  chart.weighIns.map((weighIn) => (
                    <ChartPoint
                      key={weighIn.date}
                      x={weighIn.x}
                      y={weighIn.y}
                      radius={pointRadius}
                      color={color}
                    />
                  ))}
              </svg>
            </div>
            <svg
              width={width}
              height={height}
              aria-hidden="true"
              className="phase-chart-now pointer-events-none absolute inset-0"
            >
              {chart.labels.map((label) => (
                <text
                  key={label.text}
                  x={label.x}
                  y={label.y}
                  textAnchor={label.anchor}
                  // A clear edge: the target line can run behind a name.
                  stroke="rgb(var(--surface))"
                  strokeWidth={4}
                  paintOrder="stroke"
                  fontSize={12}
                  fill={label.text === 'Plan' ? 'rgb(var(--muted))' : color}
                  className="font-semibold transition-colors duration-300"
                >
                  {label.text}
                </text>
              ))}
              {latest && (
                <ChartEndPoint
                  x={latest.x}
                  y={latest.y}
                  radius={6}
                  color={color}
                />
              )}
              {selectedPoint && (
                <g key={selectedPoint.date} className="tracker-fade-in">
                  <ChartPoint
                    x={selectedPoint.x}
                    y={selectedPoint.y}
                    radius={Math.max(pointRadius, MIN_SELECTED_RADIUS)}
                    color={color}
                    isSelected
                  />
                </g>
              )}
            </svg>
          </div>
          <div
            className="absolute inset-x-0 bottom-2 text-[13px] font-semibold text-muted"
            style={{ height: TIMELINE_TRACK_HEIGHT }}
          >
            <span className="absolute left-3 top-1/2 -translate-y-1/2">
              {formatTimelineLabel(chart.start.date)}
            </span>
            {showsToday && (
              <span
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-accent-blue"
                style={{ left: todayMark.x }}
              >
                Today
              </span>
            )}
            <span className="absolute right-3 top-1/2 -translate-y-1/2">
              {formatTimelineLabel(chart.end.date)}
            </span>
          </div>
        </div>
        <div
          className={`relative shrink-0 rounded-r-lg ${bodyWeight.isStone ? 'w-18' : 'w-16'}`}
        >
          <div
            className="absolute inset-x-0 px-1"
            style={{ top: PLOT_TOP_PX, height }}
          >
            {ticks
              .filter(({ y }) => isClearOfTags(y, [latest?.y, planTagY]))
              .map(({ y, weight }) => (
                <div
                  key={y}
                  className={`absolute text-right font-semibold tracking-tight text-foreground/70 ${
                    bodyWeight.isStone
                      ? 'right-1 whitespace-nowrap text-[11px]'
                      : 'right-2 text-sm'
                  }`}
                  style={{ top: y, transform: 'translateY(-50%)' }}
                >
                  {bodyWeight.formatTick(weight)}
                </div>
              ))}
            {planTagY !== null && (
              <AxisPlanTag
                y={planTagY}
                value={bodyWeight.formatTick(planWeight)}
              />
            )}
            {latest && (
              <AxisValueTag
                y={latest.y}
                color={color}
                value={bodyWeight.formatTick(latest.weight)}
                unit={` ${bodyWeight.linearUnit}`}
                isCompact={bodyWeight.isStone}
              />
            )}
          </div>
        </div>
      </div>
      <TrackerSelectionCard
        isOpen={selected !== null}
        contentKey={shown}
        actionLabel={entry ? 'Tap to edit entry' : 'Tap to add entry'}
        onAction={() => selected && openEntry(selected)}
        ariaLabel={entry ? 'Edit weight entry' : 'Add weight entry'}
      >
        <p className="truncate text-[11px] text-muted">
          {shown ? formatPanelDate(shown) : ''}
          {shown && isBreakDay(phase.breaks, shown) ? ' · Break' : ''}
        </p>
        <div className="mt-0.5 flex flex-wrap items-end justify-between gap-2">
          <p className="text-xl font-bold leading-tight text-foreground">
            {entry ? bodyWeight.format(entry.weight) : 'No entry'}
          </p>
          <span className="flex flex-wrap items-center gap-2 pb-0.5">
            {dayTrend !== null && (
              <TrackerCardMetric
                label="Trend"
                value={bodyWeight.parts(dayTrend, { fixed: 1 })?.value}
              />
            )}
            {dayPlan !== null && (
              <TrackerCardMetric
                label="Plan"
                value={bodyWeight.parts(dayPlan, { fixed: 1 })?.value}
              />
            )}
            {dayTrend !== null && dayPlan !== null && (
              <TrackerCardMetric
                label="vs plan"
                value={bodyWeight.formatDelta(dayTrend - dayPlan)}
              />
            )}
          </span>
        </div>
      </TrackerSelectionCard>
    </div>
  );
};
