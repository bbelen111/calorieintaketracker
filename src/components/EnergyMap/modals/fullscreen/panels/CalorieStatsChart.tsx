import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useElementSize } from '../../../../../hooks/useElementSize.ts';
import { useSizeGlide } from '../../../../../hooks/useSizeGlide.ts';
import { useUnits } from '../../../../../hooks/useUnits.ts';
import { INTAKE_TARGET_STATUS } from '../../../../../utils/calculations/dayLedgerPresentation.ts';
import {
  formatStatsAmount,
  getStatsAxis,
  isNutrientMetric,
  isSlotOverTarget,
} from '../../../../../utils/calculations/calorieStats.ts';
import { getStatsMetricStyle } from './calorieStatsMetrics.ts';
import type {
  StatsMetric,
  StatsSlot,
} from '../../../../../utils/calculations/calorieStats.ts';
import type { UnitFormatter } from '../../../../../utils/units/unitFormatter.ts';
import type { TimeoutHandle, TrackerViewMode } from '../trackerTypes.ts';

interface CalorieStatsChartProps {
  slots: StatsSlot[];
  viewMode: TrackerViewMode;
  /** How many slots fill the width. */
  windowSize: number;
  /** First slot in view. */
  startIndex: number;
  metric: StatsMetric;
  selectedKey: string | null;
  formatSlotName: (key: string) => string;
  onSelect: (key: string | null) => void;
  onStartIndexChange: (index: number) => void;
}

const PLOT_HEIGHT = 232;
const LABEL_HEIGHT = 28;
const EMPTY_STUB_HEIGHT = 12;
const FALLBACK_WIDTH = 300;
const SCROLL_SETTLE_DELAY_MS = 140;
/** Slots are mounted in steps of a third of a window, so none is a long one. */
const MOUNT_STEPS_PER_WINDOW = 3;
/** Days between labels when 30 of them share the width. */
const DENSE_LABEL_INTERVAL = 6;

const BAR_INSET_CLASSES: Record<TrackerViewMode, string> = {
  '7d': 'inset-x-[10px] rounded-t-[5px]',
  '30d': 'inset-x-[1.5px] rounded-t-[2px]',
  '12m': 'inset-x-[4px] rounded-t-[5px]',
};

const MONTH_LABEL_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  timeZone: 'UTC',
});

const getSlotLabel = (key: string): string => {
  const [year, month, day] = key.split('-').map(Number);
  return day
    ? `${month}/${day}`
    : MONTH_LABEL_FORMATTER.format(new Date(Date.UTC(year, month - 1, 1)));
};

const isSunday = (key: string): boolean =>
  key.length === 10 && new Date(`${key}T00:00:00Z`).getUTCDay() === 0;

const getCalorieFillClass = (slot: StatsSlot): string => {
  if (isSlotOverTarget(slot)) return 'bg-accent-red';
  if (slot.status === null) return 'bg-muted/60';
  return slot.status === INTAKE_TARGET_STATUS.ON_TARGET
    ? 'bg-accent-green'
    : 'bg-accent-blue';
};

const getMacroTarget = (slot: StatsSlot, metric: StatsMetric): number | null =>
  metric === 'calories' || isNutrientMetric(metric)
    ? null
    : (slot.macroTargets?.[metric] ?? null);

interface ChartSlotProps {
  slot: StatsSlot;
  index: number;
  slotWidth: number;
  /** Of the bar, in px. */
  height: number;
  metric: StatsMetric;
  viewMode: TrackerViewMode;
  hasLabel: boolean;
  isLastSlot: boolean;
  isSelected: boolean;
  units: UnitFormatter;
  formatSlotName: (key: string) => string;
  isInView: (index: number) => boolean;
  onToggle: (key: string) => void;
}

/** Memoized: a swipe or a tap renders only the slots it changes. */
const ChartSlot = memo(function ChartSlot({
  slot,
  index,
  slotWidth,
  height,
  metric,
  viewMode,
  hasLabel,
  isLastSlot,
  isSelected,
  units,
  formatSlotName,
  isInView,
  onToggle,
}: ChartSlotProps) {
  const { key, isPadding, isToday } = slot;
  const isCalories = metric === 'calories';
  const style = getStatsMetricStyle(metric);
  const amount = slot.totals?.[metric] ?? null;
  const canGlide = useCallback(() => isInView(index), [index, isInView]);
  const barRef = useSizeGlide(height, canGlide);
  const position = {
    left: index * slotWidth,
    width: slotWidth,
    scrollSnapAlign: 'start',
  };
  const labelTone = isPadding
    ? 'text-muted/40'
    : isToday
      ? 'text-accent-blue'
      : viewMode === '7d' && isSunday(key)
        ? 'text-accent-red'
        : 'text-muted';
  const label = hasLabel && (
    <span
      className={`absolute bottom-0 flex items-center whitespace-nowrap font-semibold ${labelTone} ${
        viewMode === '7d' ? 'text-[12px]' : 'text-[11px]'
      } ${
        viewMode === '30d' && isLastSlot
          ? 'right-0'
          : 'left-1/2 -translate-x-1/2'
      }`}
      style={{ height: LABEL_HEIGHT }}
    >
      {getSlotLabel(key)}
    </span>
  );
  if (isPadding) {
    return (
      <div aria-hidden="true" className="absolute inset-y-0" style={position}>
        {label}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onToggle(key)}
      aria-pressed={isSelected}
      aria-label={`${formatSlotName(key)}, ${
        amount === null ? 'no data' : formatStatsAmount(amount, metric, units)
      }`}
      className="absolute inset-y-0 focus-ring"
      style={position}
    >
      <span
        ref={barRef}
        data-testid="stats-bar"
        className={`absolute origin-bottom transition-opacity ${BAR_INSET_CLASSES[viewMode]} ${
          isSelected ? '' : 'group-data-[selecting=true]/chart:opacity-40'
        } ${
          amount === null
            ? 'border border-dashed border-muted/70'
            : isToday
              ? `border-[1.5px] border-dashed ${
                  isCalories && isSlotOverTarget(slot)
                    ? 'bg-accent-red/25 border-accent-red'
                    : style.openFillClass
                }`
              : isCalories
                ? getCalorieFillClass(slot)
                : style.fillClass
        }`}
        style={{ bottom: LABEL_HEIGHT, height }}
      />
      {label}
    </button>
  );
});

/**
 * Swipeable bars over the whole history. The axis is scaled over all of it, so
 * it holds still while swiping; only the slots around the view are mounted.
 */
export const CalorieStatsChart = memo(function CalorieStatsChart({
  slots,
  viewMode,
  windowSize,
  startIndex,
  metric,
  selectedKey,
  formatSlotName,
  onSelect,
  onStartIndexChange,
}: CalorieStatsChartProps) {
  const units = useUnits();
  const isCalories = metric === 'calories';
  const style = getStatsMetricStyle(metric);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const settleTimeoutRef = useRef<TimeoutHandle | null>(null);
  const mountStep = Math.ceil(windowSize / MOUNT_STEPS_PER_WINDOW);
  // Where the view is during a swipe, in mount steps; `null` once it settles.
  const [swipeStep, setSwipeStep] = useState<number | null>(null);
  const {
    ref: measureRef,
    width,
    mountCount,
  } = useElementSize('calorie-stats-chart');
  const setScrollerRef = useCallback(
    (node: HTMLDivElement | null) => {
      scrollerRef.current = node;
      measureRef(node);
    },
    [measureRef]
  );
  const slotWidth = (width || FALLBACK_WIDTH) / windowSize;

  const isInPlace = useCallback(
    (node: HTMLDivElement) =>
      Math.abs(node.scrollLeft - startIndex * slotWidth) <= slotWidth / 2 + 1,
    [slotWidth, startIndex]
  );

  // Before paint, so the oldest days never flash. A settled swipe is already
  // in place and is not moved again; one under way sets the index itself.
  useLayoutEffect(() => {
    const node = scrollerRef.current;
    if (!node || width === 0 || settleTimeoutRef.current) return;
    if (!isInPlace(node)) {
      node.scrollLeft = startIndex * slotWidth;
    }
  }, [isInPlace, mountCount, slotWidth, slots.length, startIndex, width]);

  const viewStartRef = useRef(startIndex);
  useLayoutEffect(() => {
    viewStartRef.current = startIndex;
  }, [startIndex]);
  const isInView = useCallback(
    (index: number) =>
      index >= viewStartRef.current &&
      index < viewStartRef.current + windowSize,
    [windowSize]
  );

  const selectedKeyRef = useRef(selectedKey);
  useLayoutEffect(() => {
    selectedKeyRef.current = selectedKey;
  }, [selectedKey]);
  const toggle = useCallback(
    (key: string) => onSelect(key === selectedKeyRef.current ? null : key),
    [onSelect]
  );

  useEffect(
    () => () => {
      if (settleTimeoutRef.current) clearTimeout(settleTimeoutRef.current);
    },
    []
  );

  const handleScroll = () => {
    const node = scrollerRef.current;
    // A new width (a rotation, or a scrollbar that comes or goes) moves the
    // scroll position too, before the slots are laid out again.
    if (!node?.clientWidth || node.clientWidth !== width) return;
    // Moved into place by the effect above, or not yet by half a slot.
    if (!settleTimeoutRef.current && isInPlace(node)) return;
    // A swipe means "show me these days", so it ends a selection.
    if (selectedKey !== null) onSelect(null);
    const index = Math.round(node.scrollLeft / (node.clientWidth / windowSize));
    setSwipeStep(Math.floor(index / mountStep));
    if (settleTimeoutRef.current) clearTimeout(settleTimeoutRef.current);
    settleTimeoutRef.current = setTimeout(() => {
      settleTimeoutRef.current = null;
      setSwipeStep(null);
      onStartIndexChange(index);
    }, SCROLL_SETTLE_DELAY_MS);
  };

  const { toNumber } = units.energy;
  const toAxis = useCallback(
    (value: number) => (isCalories ? (toNumber(value) ?? 0) : value),
    [isCalories, toNumber]
  );
  const axis = useMemo(
    () =>
      getStatsAxis(
        slots.reduce(
          (peak, slot) =>
            Math.max(
              peak,
              toAxis(slot.totals?.[metric] ?? 0),
              toAxis(
                metric === 'calories'
                  ? (slot.range?.high ?? 0)
                  : (getMacroTarget(slot, metric) ?? 0)
              )
            ),
          0
        )
      ),
    [metric, slots, toAxis]
  );
  const toHeight = (value: number) => (toAxis(value) / axis.top) * PLOT_HEIGHT;
  const ticks = Array.from(
    { length: Math.round(axis.top / axis.step) + 1 },
    (_, index) => index * axis.step
  );

  // One window before the view and one after it.
  const firstInView =
    (swipeStep ?? Math.floor(startIndex / mountStep)) * mountStep;
  const firstMounted = Math.max(0, firstInView - windowSize);
  const mountedSlots = slots.slice(
    firstMounted,
    firstInView + mountStep + 2 * windowSize
  );
  const axisKey = `${axis.top}/${axis.step}`;
  // In a layer of their own, which fades in as one when the metric changes.
  const targets = (
    <div
      key={`targets-${metric}`}
      aria-hidden="true"
      className="tracker-fade-in pointer-events-none absolute inset-0"
    >
      {mountedSlots.map((slot, offset) => {
        const { range } = slot;
        const macroTarget = getMacroTarget(slot, metric);
        const position = {
          left: (firstMounted + offset) * slotWidth,
          width: slotWidth,
        };
        if (isCalories && range) {
          return (
            <span
              key={slot.key}
              data-testid="target-range"
              className="absolute bg-accent-green/25"
              style={{
                ...position,
                bottom: toHeight(range.low) + LABEL_HEIGHT,
                height: toHeight(range.high - range.low),
              }}
            />
          );
        }
        return (
          macroTarget !== null && (
            <span
              key={slot.key}
              data-testid="macro-target"
              className="absolute border-t-2 border-dashed border-accent-green"
              style={{
                ...position,
                bottom: toHeight(macroTarget) + LABEL_HEIGHT,
              }}
            />
          )
        );
      })}
    </div>
  );

  return (
    <div className="flex pl-2 pt-1.5" data-testid="calorie-stats-chart">
      <div className="relative min-w-0 flex-1">
        <div
          key={axisKey}
          aria-hidden="true"
          className="tracker-fade-in absolute inset-x-0 top-0"
        >
          {ticks.map((tick) => (
            <span
              key={tick}
              className={`absolute inset-x-0 border-t ${
                tick === 0 ? 'border-muted/70' : 'border-dashed border-muted/30'
              }`}
              style={{ top: PLOT_HEIGHT * (1 - tick / axis.top) }}
            />
          ))}
        </div>
        <div
          ref={setScrollerRef}
          role="group"
          aria-label={`${style.label} chart`}
          className="tracker-graph-switch relative overflow-x-auto overflow-y-hidden"
          style={{
            scrollSnapType: 'x proximity',
            WebkitOverflowScrolling: 'touch',
          }}
          onScroll={handleScroll}
        >
          <div
            className="group/chart relative"
            data-selecting={selectedKey !== null}
            style={{
              width: slots.length * slotWidth,
              height: PLOT_HEIGHT + LABEL_HEIGHT,
            }}
          >
            {isCalories && targets}
            {mountedSlots.map((slot, offset) => {
              const index = firstMounted + offset;
              const amount = slot.totals?.[metric] ?? null;
              return (
                <ChartSlot
                  key={slot.key}
                  slot={slot}
                  index={index}
                  slotWidth={slotWidth}
                  height={
                    amount === null ? EMPTY_STUB_HEIGHT : toHeight(amount)
                  }
                  metric={metric}
                  viewMode={viewMode}
                  hasLabel={
                    viewMode !== '30d' ||
                    (slots.length - 1 - index) % DENSE_LABEL_INTERVAL === 0
                  }
                  isLastSlot={index === slots.length - 1}
                  isSelected={slot.key === selectedKey}
                  units={units}
                  formatSlotName={formatSlotName}
                  isInView={isInView}
                  onToggle={toggle}
                />
              );
            })}
            {!isCalories && targets}
          </div>
        </div>
      </div>
      <div
        key={axisKey}
        aria-hidden="true"
        className="tracker-fade-in relative w-14 shrink-0"
      >
        {ticks.map((tick) => (
          <span
            key={tick}
            className="absolute right-2 -translate-y-1/2 text-[11px] font-semibold text-foreground/70"
            style={{ top: PLOT_HEIGHT * (1 - tick / axis.top) }}
          >
            {tick.toLocaleString()}
          </span>
        ))}
      </div>
    </div>
  );
});
