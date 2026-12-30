import { useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useElementSize } from '../../../../hooks/useElementSize.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import {
  buildPhaseChart,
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
  PHASE_LINE_CLASSES,
  PHASE_TONE_CLASSES,
} from '../../../../utils/phases/phasePresentation.ts';
import { trendWeightOn } from '../../../../utils/phases/phaseTrend.ts';
import { buildBezierPaths } from '../../../../utils/visuals/bezierPath.ts';
import {
  formatPanelDate,
  formatTimelineLabel,
} from '../../../../utils/visuals/trackerHelpers.tsx';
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
const PLOT_FRAME = { top: 34, bottom: 26, side: 12 };
/** A tap this near a weigh-in means that weigh-in; a day can be 4px wide. */
const SNAP_PX = 10;
/** A press that moves further than this reads the days under it. */
const SCRUB_PX = 6;

interface WeightPhaseSummaryProps {
  comparison: PhaseComparison;
  today: DateKey;
  onOpenPhase?: (phaseId: string) => void;
}

/** What the Phase tab says above its chart: which phase, and how it stands. */
export const WeightPhaseSummary = ({
  comparison,
  today,
  onOpenPhase,
}: WeightPhaseSummaryProps) => {
  const units = useUnits();
  const { bodyWeight } = units;
  const { phase, progress, verdict } = comparison;
  const { weight, targetWeight, startWeight, stage } = progress;
  const headline = describeHeadline(phase, progress, today, units);
  const left =
    targetWeight === null || stage === 'closed'
      ? `${bodyWeight.formatDelta(weight - startWeight)} since the start`
      : (phase.direction === 'bulk') === targetWeight > weight
        ? `${bodyWeight.formatAmount(targetWeight - weight)} to target`
        : 'Target reached';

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
            Trend Weight
          </p>
          <p className="text-2xl font-bold text-foreground">
            <RefreshText text={bodyWeight.format(weight, { fixed: 1 })} />
          </p>
          <p className="mt-1 text-[11px] text-muted">{left}</p>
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
 * trend, plan and forecast on one screen, with the trackers' selection card.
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
  const chart = useMemo(
    () =>
      buildPhaseChart(phase, data, progress, today, {
        width,
        height,
        ...PLOT_FRAME,
      }),
    [phase, data, progress, today, width, height]
  );
  const [plan, forecast] = useMemo(
    () => [chart.plan, chart.forecast].map(toPolyline),
    [chart]
  );
  // Curved like the lines of the other tabs. The last weigh-in and "now" can
  // share a day, which a curve cannot pass through twice.
  const trend = useMemo(
    () =>
      buildBezierPaths(
        chart.trend.filter(
          ({ x }, index, points) => points[index + 1]?.x !== x
        ),
        { chartWidth: width, chartHeight: height }
      ).pathData,
    [chart, width, height]
  );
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
  const tone = PHASE_LINE_CLASSES[verdict.tone];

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
  const point = selected
    ? chart.place(
        selected,
        entries.get(selected)?.weight ??
          trendWeightOn(phase, data.weightEntries, selected)
      )
    : null;

  const ticks = Array.from({ length: Y_TICK_COUNT }, (_, index) => {
    const y = (height / (Y_TICK_COUNT - 1)) * index;
    return { y, weight: chart.weightAt(y) };
  });
  const { now, today: todayMark, range } = chart;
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
            <TrackerGuideLine x={point?.x ?? null} height={height} />
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`${phase.name}: trend weight ${bodyWeight.format(progress.weight, { fixed: 1 })}, ${verdict.label}`}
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
              {ticks.map(({ y }, index) => {
                const isBaseline = index === ticks.length - 1;
                return (
                  <line
                    key={y}
                    x1={0}
                    x2={width}
                    y1={y}
                    y2={y}
                    stroke={
                      isBaseline
                        ? 'rgb(var(--foreground) / 0.6)'
                        : 'currentColor'
                    }
                    strokeWidth={isBaseline ? 2 : 1}
                    strokeDasharray={isBaseline ? 'none' : '4 6'}
                    className={
                      isBaseline ? 'opacity-80' : 'text-muted opacity-60'
                    }
                  />
                );
              })}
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
              <polyline
                points={plan}
                fill="none"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="stroke-muted/70"
              />
              {chart.weighIns.map((weighIn) => (
                <circle
                  key={weighIn.date}
                  cx={weighIn.x}
                  cy={weighIn.y}
                  r={2.8}
                  className={`transition-colors duration-300 ${tone.dot}`}
                />
              ))}
            </svg>
            <div className="phase-chart-frame pointer-events-none absolute inset-0 overflow-hidden">
              <svg
                width={width}
                height={height}
                aria-hidden="true"
                className="phase-chart-lines block"
              >
                {chart.forecast.length > 0 && (
                  <polyline
                    points={forecast}
                    fill="none"
                    strokeWidth={2.5}
                    strokeDasharray="6 6"
                    strokeLinecap="round"
                    className={`transition-colors duration-300 ${tone.stroke}`}
                  />
                )}
                {trend && (
                  <path
                    d={trend}
                    fill="none"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={`transition-colors duration-300 ${tone.stroke}`}
                  />
                )}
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
                  fontSize={12}
                  className={`font-semibold ${label.text === 'Plan' ? 'fill-muted' : tone.fill}`}
                >
                  {label.text}
                </text>
              ))}
              {now && (
                <circle
                  cx={now.x}
                  cy={now.y}
                  r={6}
                  strokeWidth={2}
                  className={`stroke-surface transition-colors duration-300 ${tone.fill}`}
                />
              )}
              {point && (
                <circle
                  key={selected}
                  cx={point.x}
                  cy={point.y}
                  r={7}
                  strokeWidth={3}
                  className="tracker-fade-in fill-accent-blue stroke-surface"
                />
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
            {ticks.map(({ y, weight }) => (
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
