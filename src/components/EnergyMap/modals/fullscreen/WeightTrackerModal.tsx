import React, {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  HelpCircle,
  History,
  Repeat,
  AlertCircle,
  AlertTriangle,
  Plus,
} from 'lucide-react';
import { WeightIcon } from '../../../../constants/appearance/appIcons.ts';
import { resolveScrollBehavior } from '../../../../utils/visuals/motionPreference.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { roundTo } from '../../../../utils/units/unitFormatter.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { useChartWindow } from '../../../../hooks/useChartWindow.ts';
import { useElementSize } from '../../../../hooks/useElementSize.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  FullscreenBackButton,
  FullscreenHeaderActionButton,
  FullscreenHeaderActionDivider,
  FullscreenHeaderActionPill,
} from '../../common/FullscreenHeaderButtons.tsx';
import {
  TrackerSelectionCard,
  TrackerCardMetric,
} from '../../common/TrackerSelectionCard.tsx';
import {
  calculateWeightTrend,
  sortWeightEntries,
  calculateNDayWeightAverage,
  groupWeightEntriesByMonth,
  getPreviousEntryDelta,
  getWindowAverageDeviation,
} from '../../../../utils/measurements/weight.ts';
import {
  getGoalAlignedStyle,
  hasTrendData,
} from '../../../../utils/calculations/goalAlignment.ts';
import {
  TrendIcon,
  getTrendToneClass,
  getGoalAlignmentText,
  getGoalWeeklyTarget,
  formatWeeklyRate,
  formatPanelDate,
  getOldDataWarning,
  buildTaggedChartSlots,
} from '../../../../utils/visuals/trackerHelpers.tsx';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { WeightTrendInfoModal } from '../info/WeightTrendInfoModal.tsx';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  buildBezierPaths,
  buildGapAwarePathRuns,
} from '../../../../utils/visuals/bezierPath.ts';
import { toDateKeyUtc } from '../../../../utils/data/dateKeys.ts';
import type { MouseEvent, ReactNode } from 'react';
import type { WeightEntry } from '../../../../types/measurements.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type {
  DaySlot,
  DayTimeline,
  MonthSlot,
  MonthTimeline,
  RenderedRun,
  TimeoutHandle,
  TrackerPointBase,
  TrackerViewMode,
} from './trackerTypes.ts';

interface WeightPoint extends TrackerPointBase {
  weight: number;
}

interface WeightTrackerModalProps extends ModalBaseProps {
  entries?: WeightEntry[];
  latestWeight?: number;
  selectedGoal?: string;
  /** Opens the entry form, on the given day when one is passed. */
  onAddEntry?: (prefillDate?: string | null) => void;
  onEditEntry?: (entry: WeightEntry) => void;
  onOpenHistory?: () => void;
  canSwitchToBodyFat?: boolean;
  onSwitchToBodyFat?: () => void;
  fadeIn?: boolean;
  /** Called when the entrance has finished and the tracker covers the screen. */
  onEntered?: () => void;
}

// Local helpers that remain specific to this modal are below.
// Shared helpers (TrendIcon, getTrendToneClass, getGoalAlignmentText,
// getGoalWeeklyTarget, formatWeeklyRate, formatPanelDate,
// getOldDataWarning) are imported from utils/trackerHelpers.

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const Y_TICK_COUNT = 7;
const MIN_VISIBLE_WEIGHT_RANGE = 6;
const MIN_RANGE_PADDING = 0.5;
const BASELINE_Y_OFFSET = 0;
const SCROLL_SETTLE_DELAY_MS = 140;
const GRAPH_SWITCH_DURATION_MS = 180;

// Per-mode point sizing
const MODE_POINT: Record<
  TrackerViewMode,
  { radius: number; hitRadius: number }
> = {
  '7d': { radius: 6, hitRadius: 12 },
  '30d': { radius: 4, hitRadius: 12 },
  '12m': { radius: 6, hitRadius: 12 },
};

// Below this width a day slot is too narrow to tap, so the 30d plot shows
// fewer than 30 days per screen and scrolls instead (wide screens still fit
// all 30). The 30-day stats follow whatever the right edge of the screen is.
const MIN_SLOT_PX_30D = 24;
const getWindowSize30d = (viewportWidth: number) =>
  Math.min(30, Math.max(1, viewportWidth / MIN_SLOT_PX_30D));

// The 30 days ending at the right edge of what is on screen. `leftIndex` is the
// first visible slot (-1 = scrolled to the end).
const getVisible30dWindow = (
  days: DaySlot<WeightEntry>[],
  settledPageIndex: number,
  windowSize30d: number
) => {
  if (!days.length) return [];
  const leftIndex =
    settledPageIndex >= 0 ? settledPageIndex : days.length - windowSize30d;
  const endIndex = Math.min(
    days.length - 1,
    Math.max(0, Math.round(leftIndex + windowSize30d) - 1)
  );
  return days.slice(Math.max(0, endIndex - 29), endIndex + 1);
};

const VIEW_MODES: { key: TrackerViewMode; label: string }[] = [
  { key: '7d', label: '7 Days' },
  { key: '30d', label: '30 Days' },
  { key: '12m', label: '12 Months' },
];

const TIMELINE_TRACK_HEIGHT = 36;

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

const getBaselineY = (defaultY: number) => defaultY - BASELINE_Y_OFFSET;

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

const MONTH_LONG_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const MONTH_SHORT_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  timeZone: 'UTC',
});

const formatTimelineLabel = (dateStr: string | null | undefined) => {
  if (!dateStr || dateStr.length < 10) return '';
  return `${Number(dateStr.slice(5, 7))}/${Number(dateStr.slice(8, 10))}`;
};

const formatShortDate = (dateStr: string | null | undefined) => {
  if (!dateStr) return '';
  const date = new Date(dateStr + 'T00:00:00Z');
  const parts = SHORT_DATE_FORMATTER.format(date);
  return parts.replace(/^[A-Za-z]{3}/, (m) => m.toUpperCase());
};

/** Month group → "January 2026" (selection card header in 12m mode). */
const formatMonthLabel = (
  monthGroup: { year: number; month: number } | null
) => {
  if (!monthGroup) return '';
  const date = new Date(Date.UTC(monthGroup.year, monthGroup.month, 1));
  return MONTH_LONG_FORMATTER.format(date);
};

// formatPanelDate is now imported from utils/trackerHelpers

const isSundayUtc = (dateStr: string) =>
  new Date(dateStr + 'T00:00:00Z').getUTCDay() === 0;

const isFirstDayOfYearUtc = (dateStr: string) => dateStr.slice(5) === '01-01';

const getDaysInMonthUtc = (year: number, monthIndex: number) =>
  new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

const getTrackedDaysCount = (entries: WeightEntry[] = []) => {
  if (!entries.length) return 0;
  return new Set(entries.map((entry) => entry?.date).filter(Boolean)).size;
};

// ---------------------------------------------------------------------------
// Page generation helpers
// ---------------------------------------------------------------------------

/** Chunk an array into groups of `size`. Last chunk may be smaller. */
// ---------------------------------------------------------------------------
// Chart data helpers (per-page)
// ---------------------------------------------------------------------------

const computeChartData = (
  values: number[],
  minRange = MIN_VISIBLE_WEIGHT_RANGE
) => {
  if (!values.length) return null;

  let minVal = Math.min(...values);
  let maxVal = Math.max(...values);
  let range = maxVal - minVal;

  if (range === 0) {
    range = Math.max(minRange, MIN_RANGE_PADDING * 2);
    const half = range / 2;
    minVal -= half;
    maxVal += half;
  } else {
    const padding = Math.max(range * 0.1, MIN_RANGE_PADDING);
    minVal -= padding;
    maxVal += padding;
    range = maxVal - minVal;
    if (range < minRange) {
      const mid = (maxVal + minVal) / 2;
      minVal = mid - minRange / 2;
      maxVal = mid + minRange / 2;
      range = minRange;
    }
  }

  return { minWeight: minVal, maxWeight: maxVal, range };
};

// ---------------------------------------------------------------------------
// COMPONENT
// ---------------------------------------------------------------------------

// `memo`: the pickers open on top of this chart, and must not redraw it.
export const WeightTrackerModal = memo(function WeightTrackerModal({
  isOpen,
  isClosing,
  entries,
  latestWeight,
  selectedGoal = 'maintenance',
  onClose,
  onAddEntry,
  onEditEntry,
  onOpenHistory,
  canSwitchToBodyFat = false,
  onSwitchToBodyFat,
  fadeIn = false,
  onEntered,
}: WeightTrackerModalProps) {
  // Store fallback
  const store = useEnergyMapStore(
    (state) => ({
      weightEntries: state.weightEntries ?? [],
      latestWeight: state.userData.weight,
    }),
    shallow
  );
  const resolvedEntries = entries ?? store.weightEntries;
  const resolvedLatestWeight = latestWeight ?? store.latestWeight;
  const units = useUnits();
  const { bodyWeight } = units;
  const precision = bodyWeight.mathPrecision;

  // --- State ---
  const [viewMode, setViewMode] = useState<TrackerViewMode>('7d'); // '7d' | '30d' | '12m'
  const [settledPageIndex, setSettledPageIndex] = useState(-1);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [graphAnimationPhase, setGraphAnimationPhase] = useState('idle');

  const carouselRef = useRef<HTMLDivElement | null>(null);
  const {
    ref: measureCarouselRef,
    width: graphViewportWidth,
    height: graphViewportHeight,
    mountCount: carouselMountCount,
  } = useElementSize('weight-tracker');
  const setCarouselRef = useCallback(
    (node: HTMLDivElement | null) => {
      carouselRef.current = node;
      measureCarouselRef(node);
    },
    [measureCarouselRef]
  );
  const headerSettleTimeoutRef = useRef<TimeoutHandle | null>(null);
  const graphAnimationTimeoutRef = useRef<TimeoutHandle | null>(null);
  const programmaticScrollRef = useRef(false);
  const prevEntriesLengthRef = useRef(resolvedEntries?.length ?? 0);

  // --- Selection retention ---
  // Render-phase retention (same contract as CalendarModal): `lastSelectedDate`
  // keeps the selection card's content after a deselect so the card cannot
  // after a deselect so the card cannot blank mid-fade, and no ref is read
  // during render and no state is set from an effect.
  const [lastSelectedDate, setLastSelectedDate] = useState<string | null>(null);
  const [selectionSource, setSelectionSource] = useState<string | null>(null);
  if (!isOpen) {
    if (selectedDate !== null) setSelectedDate(null);
    if (lastSelectedDate !== null) {
      setLastSelectedDate(null);
      setSelectionSource(null);
    }
    if (graphAnimationPhase !== 'idle') setGraphAnimationPhase('idle');
    if (settledPageIndex !== -1) setSettledPageIndex(-1);
  } else if (selectedDate !== selectionSource) {
    setSelectionSource(selectedDate);
    if (selectedDate) setLastSelectedDate(selectedDate);
  }
  const panelDate = selectedDate ?? lastSelectedDate;

  const prefersReducedMotion = useReducedMotionPreference();

  const clearGraphAnimationTimeout = useCallback(() => {
    if (graphAnimationTimeoutRef.current) {
      clearTimeout(graphAnimationTimeoutRef.current);
      graphAnimationTimeoutRef.current = null;
    }
  }, []);

  const triggerGraphAnimation = useCallback(
    (phase: string) => {
      if (prefersReducedMotion) {
        setGraphAnimationPhase('idle');
        return;
      }

      clearGraphAnimationTimeout();
      setGraphAnimationPhase(phase);

      graphAnimationTimeoutRef.current = setTimeout(() => {
        setGraphAnimationPhase('idle');
        graphAnimationTimeoutRef.current = null;
      }, GRAPH_SWITCH_DURATION_MS);
    },
    [clearGraphAnimationTimeout, prefersReducedMotion]
  );

  // Trend info modal
  const {
    isOpen: isTrendInfoOpen,
    isClosing: isTrendInfoClosing,
    open: openTrendInfo,
    requestClose: closeTrendInfo,
  } = useAnimatedModal();

  // --- Derived data ---
  const sortedEntries = useMemo(
    () => sortWeightEntries(resolvedEntries ?? []),
    [resolvedEntries]
  );
  const hasEntries = sortedEntries.length > 0;

  const trend = useMemo(
    () => calculateWeightTrend(sortedEntries),
    [sortedEntries]
  );
  const trend7d = useMemo(
    () => calculateWeightTrend(sortedEntries, 7),
    [sortedEntries]
  );
  const trendVisual30d = useMemo(
    () => getGoalAlignedStyle(trend, selectedGoal, 'weight'),
    [trend, selectedGoal]
  );
  const trendVisual7d = useMemo(
    () => getGoalAlignedStyle(trend7d, selectedGoal, 'weight'),
    [trend7d, selectedGoal]
  );
  const trendVisual = viewMode === '7d' ? trendVisual7d : trendVisual30d;
  const goalAlignment = useMemo(
    () => getGoalAlignmentText(trend, selectedGoal, 'weight'),
    [trend, selectedGoal]
  );
  const goalAlignment7d = useMemo(
    () => getGoalAlignmentText(trend7d, selectedGoal, 'weight'),
    [trend7d, selectedGoal]
  );

  // Rolling averages (global, not per-page)
  const avg7 = useMemo(
    () => calculateNDayWeightAverage(sortedEntries, 7, null, precision),
    [sortedEntries, precision]
  );
  const avg14 = useMemo(
    () => calculateNDayWeightAverage(sortedEntries, 14, null, precision),
    [sortedEntries, precision]
  );

  // Monthly groups for 12m mode
  const monthGroups = useMemo(
    () => groupWeightEntriesByMonth(sortedEntries, precision),
    [sortedEntries, precision]
  );

  // Fill month groups to always span at least 12 months ending at the latest data month
  const filledMonthGroups = useMemo(() => {
    if (!monthGroups.length) return [];
    const last = monthGroups[monthGroups.length - 1];
    const monthMap = new Map(monthGroups.map((m) => [m.key, m]));
    const filled: MonthSlot<WeightEntry>[] = [];
    // Start 11 months before the last data month (or at the first data month, whichever is earlier)
    const first = monthGroups[0];
    const spanStart = new Date(Date.UTC(last.year, last.month - 11, 1));
    const dataStart = new Date(Date.UTC(first.year, first.month, 1));
    const d = spanStart < dataStart ? spanStart : dataStart;
    const endD = new Date(Date.UTC(last.year, last.month, 1));
    while (d <= endD) {
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      filled.push(
        monthMap.get(key) ?? {
          key,
          label: MONTH_SHORT_FORMATTER.format(d),
          year: d.getUTCFullYear(),
          month: d.getUTCMonth(),
          entries: [],
          avg: null,
          isEmpty: true,
        }
      );
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
    return filled;
  }, [monthGroups]);

  // Pages concept removed — all modes now use continuous sliding windows

  const chartHeight = useMemo(
    () =>
      graphViewportHeight > 0
        ? Math.max(graphViewportHeight - TIMELINE_TRACK_HEIGHT - 24, 100)
        : 200,
    [graphViewportHeight]
  );

  // --- Scroll to latest data on open, mount, mode switch, or viewport measure ---
  // Runs synchronously in layout effect before first paint so the user never
  // sees the chart flash at the oldest date or trigger duplicate open scrolls.
  useIsomorphicLayoutEffect(() => {
    if (!isOpen || carouselMountCount === 0) return undefined;
    setSettledPageIndex((prev) => (prev === -1 ? prev : -1));
    const node = carouselRef.current;
    if (!node) return undefined;
    const targetLeft = Math.max(0, node.scrollWidth - node.clientWidth);
    if (Math.abs(node.scrollLeft - targetLeft) < 1) {
      return undefined;
    }
    programmaticScrollRef.current = true;
    node.scrollLeft = targetLeft;
    const frame = requestAnimationFrame(() => {
      programmaticScrollRef.current = false;
    });
    return () => {
      cancelAnimationFrame(frame);
      programmaticScrollRef.current = false;
    };
  }, [isOpen, carouselMountCount, viewMode, graphViewportWidth]);

  // Scroll to last page when new entry is added
  useEffect(() => {
    const currentLen = resolvedEntries?.length ?? 0;
    const prevLen = prevEntriesLengthRef.current;
    prevEntriesLengthRef.current = currentLen;
    if (isOpen && currentLen > prevLen && prevLen > 0) {
      setSettledPageIndex(-1);
      const timeout = setTimeout(() => {
        const node = carouselRef.current;
        if (node) {
          node.scrollTo({
            left: node.scrollWidth - node.clientWidth,
            behavior: resolveScrollBehavior('smooth'),
          });
        }
      }, 100);
      return () => clearTimeout(timeout);
    }
    return undefined;
  }, [isOpen, resolvedEntries?.length]);

  const windowSize30d = getWindowSize30d(graphViewportWidth || 300);

  // Build calendar-based timeline for 7d: includes all days from first to last entry
  const timeline7d = useMemo((): DayTimeline<WeightEntry> => {
    if (viewMode !== '7d' || !sortedEntries.length)
      return { days: [], totalSlots: 0 };
    const firstDate = new Date(sortedEntries[0].date + 'T00:00:00Z');
    const lastDate7d = new Date(
      sortedEntries[sortedEntries.length - 1].date + 'T00:00:00Z'
    );
    const calendarDays =
      Math.round((lastDate7d.getTime() - firstDate.getTime()) / 86400000) + 1;
    const padding = Math.max(6, 7 - calendarDays);
    const totalSlots = calendarDays + padding;
    const entryMap = new Map(sortedEntries.map((e) => [e.date, e]));
    const days = [];
    for (let i = 0; i < padding; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() - (padding - i));
      days.push({ date: toDateKeyUtc(d), entry: null, isPadding: true });
    }
    for (let i = 0; i < calendarDays; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() + i);
      const key = toDateKeyUtc(d);
      days.push({
        date: key,
        entry: entryMap.get(key) || null,
        isPadding: false,
      });
    }
    return { days, totalSlots };
  }, [viewMode, sortedEntries]);

  // Build continuous timeline for 30d mode
  const timeline30d = useMemo((): DayTimeline<WeightEntry> => {
    if (viewMode !== '30d' || !sortedEntries.length)
      return { days: [], totalSlots: 0 };
    const firstDate = new Date(sortedEntries[0].date + 'T00:00:00Z');
    const lastDate = new Date(
      sortedEntries[sortedEntries.length - 1].date + 'T00:00:00Z'
    );
    const calendarDays =
      Math.round((lastDate.getTime() - firstDate.getTime()) / 86400000) + 1;
    const padding = Math.max(29, 30 - calendarDays);
    const totalSlots = calendarDays + padding;
    const entryMap = new Map(sortedEntries.map((e) => [e.date, e]));
    const days = [];
    for (let i = 0; i < padding; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() - (padding - i));
      days.push({ date: toDateKeyUtc(d), entry: null, isPadding: true });
    }
    for (let i = 0; i < calendarDays; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() + i);
      const key = toDateKeyUtc(d);
      days.push({
        date: key,
        entry: entryMap.get(key) || null,
        isPadding: false,
      });
    }
    return { days, totalSlots };
  }, [viewMode, sortedEntries]);

  // Build continuous timeline for 12m mode
  const timeline12m = useMemo((): MonthTimeline<WeightEntry> => {
    if (viewMode !== '12m' || !filledMonthGroups.length)
      return { months: [], totalSlots: 0 };
    const padding = Math.max(11, 12 - filledMonthGroups.length);
    const totalSlots = filledMonthGroups.length + padding;
    const months: MonthSlot<WeightEntry>[] = [];
    const firstGroup = filledMonthGroups[0];
    for (let i = padding; i > 0; i--) {
      const d = new Date(Date.UTC(firstGroup.year, firstGroup.month - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      months.push({
        key,
        label: MONTH_SHORT_FORMATTER.format(d),
        year: d.getUTCFullYear(),
        month: d.getUTCMonth(),
        entries: [],
        avg: null,
        isEmpty: true,
      });
    }
    filledMonthGroups.forEach((m) => {
      months.push(m);
    });
    return { months, totalSlots };
  }, [viewMode, filledMonthGroups]);

  // Only the slots near the viewport are rendered in full.
  const { chartWindow, syncToScroll } = useChartWindow({
    slotCount:
      viewMode === '7d'
        ? timeline7d.totalSlots
        : viewMode === '30d'
          ? timeline30d.totalSlots
          : timeline12m.totalSlots,
    windowSize: viewMode === '7d' ? 7 : viewMode === '30d' ? windowSize30d : 12,
    resetKey: `${isOpen}-${viewMode}`,
  });

  // --- Snap detection via scroll ---
  // Panning the plot dismisses the card: a swipe means "let me read the plot".
  // Deliberately the first statement — ahead of the geometry guard — so it also
  // holds while the container is still unmeasured, and the functional update
  // keeps it inert (no re-render, no `selectedDate` dependency) while nothing is
  // selected, which is most scroll frames. Dismissing on `pointerdown` instead
  // would fire on plain taps and kill the "tap the same day again to edit"
  // gesture.
  const handleCarouselScroll = useCallback(() => {
    setSelectedDate((current) => (current === null ? current : null));
    syncToScroll(carouselRef.current);

    if (programmaticScrollRef.current) {
      programmaticScrollRef.current = false;
      return;
    }

    const node = carouselRef.current;
    if (!node || !node.clientWidth) return;
    const windowSize =
      viewMode === '7d' ? 7 : viewMode === '30d' ? windowSize30d : 12;
    const step = node.clientWidth / windowSize;
    const idx = Math.round(node.scrollLeft / step);
    if (headerSettleTimeoutRef.current) {
      clearTimeout(headerSettleTimeoutRef.current);
    }
    headerSettleTimeoutRef.current = setTimeout(() => {
      setSettledPageIndex((prev) => (prev === idx ? prev : idx));
      headerSettleTimeoutRef.current = null;
    }, SCROLL_SETTLE_DELAY_MS);
  }, [syncToScroll, viewMode, windowSize30d]);

  // --- Global chart data (used for Y-axis in all modes) ---
  const globalChartData = useMemo(() => {
    if (viewMode === '12m') {
      const values = filledMonthGroups.flatMap((m) =>
        m.isEmpty || m.avg == null ? [] : [m.avg]
      );
      return values.length ? computeChartData(values) : null;
    }
    if (!sortedEntries.length) return null;
    return computeChartData(sortedEntries.map((e) => e.weight));
  }, [viewMode, sortedEntries, filledMonthGroups]);

  // Chart data used for Y-axis display — always global for smooth continuous scrolling
  const effectiveChartData = globalChartData;

  // Chart width = viewport width (one page fills the viewport)
  const chartWidth = graphViewportWidth || 300;

  const allPoints7d = useMemo((): WeightPoint[] => {
    if (viewMode !== '7d' || !sortedEntries.length || !globalChartData)
      return [];
    return buildTaggedChartSlots({
      days: timeline7d.days,
      getValue: (entry) => entry.weight,
      minValue: globalChartData.minWeight,
      range: globalChartData.range,
      chartWidth,
      windowSize: 7,
      chartHeight,
    })
      .map((slot) => (slot ? { ...slot, weight: slot.value } : null))
      .filter(Boolean);
  }, [
    viewMode,
    sortedEntries,
    globalChartData,
    chartWidth,
    chartHeight,
    timeline7d,
  ]);

  // 30d continuous: all points in global coordinate space
  const allPoints30d = useMemo((): WeightPoint[] => {
    if (viewMode !== '30d' || !sortedEntries.length || !globalChartData)
      return [];
    return buildTaggedChartSlots({
      days: timeline30d.days,
      getValue: (entry) => entry.weight,
      minValue: globalChartData.minWeight,
      range: globalChartData.range,
      chartWidth,
      windowSize: windowSize30d,
      chartHeight,
    })
      .map((slot) => (slot ? { ...slot, weight: slot.value } : null))
      .filter(Boolean);
  }, [
    viewMode,
    sortedEntries,
    globalChartData,
    chartWidth,
    chartHeight,
    timeline30d,
    windowSize30d,
  ]);

  // 12m continuous: all points in global coordinate space
  const allPoints12m = useMemo((): WeightPoint[] => {
    if (viewMode !== '12m' || !filledMonthGroups.length || !globalChartData)
      return [];
    const { months } = timeline12m;
    const STEP = chartWidth / 12;
    const PAD = STEP / 2;
    return months
      .map((m, i) => {
        if (m.isEmpty || m.avg == null) return null;
        const x = PAD + i * STEP;
        const norm =
          (m.avg - globalChartData.minWeight) / globalChartData.range;
        const bounded = Math.min(Math.max(norm, 0), 1);
        const y = (1 - bounded) * chartHeight;
        return { date: m.key, weight: m.avg, x, y, label: m.label };
      })
      .filter(Boolean);
  }, [
    viewMode,
    filledMonthGroups,
    globalChartData,
    chartWidth,
    chartHeight,
    timeline12m,
  ]);

  // Gap-aware run geometry per chart, memoized. `buildGapAwarePathRuns` +
  // `buildBezierPaths` used to run inside the chart render helper on EVERY
  // render (each selection tap or store write while the modal is open rebuilt
  // every path string); the geometry only depends on the point set and the
  // chart box, so it is computed once per input change here. First/last-run
  // edge extension is resolved against the FULL runs array inside the
  // builder (empty runs are skipped only afterward), matching the render
  // helper's original semantics.
  const buildChartRunsGeometry = useCallback(
    (points: WeightPoint[], timelineLength: number, windowSize: number) => {
      const STEP = chartWidth / windowSize;
      const totalWidth = timelineLength * STEP;

      // Preserve interpolation tags so gaps tier into solid/dashed/broken runs.
      const pts = points.map((p) => ({
        x: p.x,
        y: p.y,
        isInterpolated: Boolean(p.isInterpolated),
        gapLength: p.gapLength,
      }));
      const runs = buildGapAwarePathRuns(pts);

      const renderedRuns: RenderedRun[] = [];
      runs.forEach((run, runIndex) => {
        if (!run.points.length) return;
        const isFirstRun = runIndex === 0;
        const isLastRun = runIndex === runs.length - 1;
        const extendToEdges =
          isFirstRun && isLastRun
            ? true
            : isFirstRun
              ? 'left'
              : isLastRun
                ? 'right'
                : false;
        const { pathData: runPath, areaData: runArea } = buildBezierPaths(
          run.points,
          {
            chartWidth: totalWidth,
            chartHeight,
            extendToEdges,
            singlePointStretch:
              run.points.length === 1 && isFirstRun && isLastRun,
          }
        );
        renderedRuns.push({
          points: run.points,
          dashArray: run.dashArray,
          runPath,
          runArea,
        });
      });

      return { STEP, totalWidth, renderedRuns };
    },
    [chartHeight, chartWidth]
  );

  const chartRunsGeometry7d = useMemo(
    () => buildChartRunsGeometry(allPoints7d, timeline7d.days.length, 7),
    [allPoints7d, buildChartRunsGeometry, timeline7d]
  );
  const chartRunsGeometry30d = useMemo(
    () =>
      buildChartRunsGeometry(
        allPoints30d,
        timeline30d.days.length,
        windowSize30d
      ),
    [allPoints30d, buildChartRunsGeometry, timeline30d, windowSize30d]
  );
  const chartRunsGeometry12m = useMemo(
    () => buildChartRunsGeometry(allPoints12m, timeline12m.months.length, 12),
    [allPoints12m, buildChartRunsGeometry, timeline12m]
  );

  // Y ticks (use effectiveChartData — global for all modes)
  const yTicks = useMemo(() => {
    if (!effectiveChartData) return [];
    const steps = Math.max(Y_TICK_COUNT - 1, 1);
    return Array.from(
      { length: Y_TICK_COUNT },
      (_, i) =>
        effectiveChartData.maxWeight - (effectiveChartData.range / steps) * i
    );
  }, [effectiveChartData]);

  const yTickPositions = useMemo(() => {
    if (!effectiveChartData || chartHeight <= 0) return [];
    return yTicks.map((weight, index) => {
      const norm =
        (weight - effectiveChartData.minWeight) / effectiveChartData.range;
      const bounded = Math.min(Math.max(norm, 0), 1);
      const y = (1 - bounded) * chartHeight;
      const isTop = index === 0;
      const isBottom = index === yTicks.length - 1;
      const lineY = isTop ? 0 : isBottom ? chartHeight : y;
      return { weight, index, lineY };
    });
  }, [effectiveChartData, chartHeight, yTicks]);

  // Current weight tick on y-axis
  const latestWeight_ = sortedEntries.length
    ? sortedEntries[sortedEntries.length - 1].weight
    : resolvedLatestWeight;

  const currentWeightTick = useMemo(() => {
    if (!effectiveChartData || !Number.isFinite(latestWeight_)) return null;
    const norm =
      (latestWeight_ - effectiveChartData.minWeight) / effectiveChartData.range;
    const bounded = Math.min(Math.max(norm, 0), 1);
    const y = (1 - bounded) * chartHeight;
    return { yPx: y, weight: latestWeight_ };
  }, [effectiveChartData, chartHeight, latestWeight_]);

  // Entries map for the selection card (and tap targets)
  const entriesMap = useMemo(() => {
    const map: Record<string, WeightEntry> = {};
    sortedEntries.forEach((entry) => {
      map[entry.date] = entry;
    });
    return map;
  }, [sortedEntries]);

  // Months map for 12m selection
  const monthsMap = useMemo(() => {
    const map: Record<string, MonthSlot<WeightEntry>> = {};
    filledMonthGroups.forEach((m) => {
      map[m.key] = m;
    });
    return map;
  }, [filledMonthGroups]);

  // --- Latest / oldest data for header ---
  const latestDate = sortedEntries.length
    ? sortedEntries[sortedEntries.length - 1].date
    : null;
  const oldDataWarning = useMemo(
    () => getOldDataWarning(latestDate),
    [latestDate]
  );

  const currentWeightDisplay = bodyWeight.format(latestWeight_);

  const weeklyRate7dDisplay = hasTrendData(trend7d)
    ? formatWeeklyRate(trend7d.weeklyRate, 'weight', units)
    : '—';

  const weeklyRateDisplay = hasTrendData(trend)
    ? formatWeeklyRate(trend.weeklyRate, 'weight', units)
    : '—';

  // Per-page dynamic stat for 30d and 12m
  const pageAverage = useMemo(() => {
    if (viewMode === '30d') {
      const { days } = timeline30d;
      if (!days.length) return null;
      const windowDays = getVisible30dWindow(
        days,
        settledPageIndex,
        windowSize30d
      );
      const vals = windowDays.flatMap((d) => d.entry?.weight ?? []);
      if (!vals.length) return null;
      return roundTo(vals.reduce((a, b) => a + b, 0) / vals.length, precision);
    }
    if (viewMode === '12m') {
      const { months } = timeline12m;
      if (!months.length) return null;
      const startIdx = Math.max(
        0,
        Math.min(
          settledPageIndex >= 0 ? settledPageIndex : months.length - 12,
          months.length - 12
        )
      );
      const windowMonths = months.slice(startIdx, startIdx + 12);
      const vals = windowMonths.flatMap((m) => m.avg ?? []);
      if (!vals.length) return null;
      return roundTo(vals.reduce((a, b) => a + b, 0) / vals.length, precision);
    }
    return null;
  }, [
    viewMode,
    timeline30d,
    timeline12m,
    settledPageIndex,
    windowSize30d,
    precision,
  ]);

  const visibleWindowTrackedDays = useMemo(() => {
    if (viewMode !== '12m') return 0;
    const { months } = timeline12m;
    if (!months.length) return 0;
    const startIdx = Math.max(
      0,
      Math.min(
        settledPageIndex >= 0 ? settledPageIndex : months.length - 12,
        months.length - 12
      )
    );
    const windowMonths = months.slice(startIdx, startIdx + 12);
    return windowMonths.reduce(
      (sum, m) => sum + getTrackedDaysCount(m.entries),
      0
    );
  }, [viewMode, timeline12m, settledPageIndex]);

  const pageTimeframeRange = useMemo(() => {
    if (viewMode === '30d') {
      const { days } = timeline30d;
      if (!days.length) return '';
      const windowDays = getVisible30dWindow(
        days,
        settledPageIndex,
        windowSize30d
      );
      return `${formatShortDate(windowDays[0]?.date)} - ${formatShortDate(windowDays[windowDays.length - 1]?.date)}`;
    }
    if (viewMode === '12m') {
      const { months } = timeline12m;
      if (!months.length) return '';
      const startIdx = Math.max(
        0,
        Math.min(
          settledPageIndex >= 0 ? settledPageIndex : months.length - 12,
          months.length - 12
        )
      );
      const windowMonths = months.slice(startIdx, startIdx + 12);
      return `${formatShortDate(windowMonths[0]?.key + '-01')} - ${formatShortDate(windowMonths[windowMonths.length - 1]?.key + '-28')}`;
    }
    return '';
  }, [viewMode, timeline30d, timeline12m, settledPageIndex, windowSize30d]);

  // --- Selected slot (drives the selection card + the chart guide line) ---
  const selectedSlot = useMemo(() => {
    if (!selectedDate) return null;
    if (viewMode === '7d') {
      const real = allPoints7d.find(
        (p) => p.date === selectedDate && !p.isInterpolated
      );
      if (real) return real;
      const slotIdx = timeline7d.days.findIndex((d) => d.date === selectedDate);
      if (slotIdx >= 0) {
        const STEP = chartWidth / 7;
        const PAD = STEP / 2;
        return {
          date: selectedDate,
          weight: null,
          x: PAD + slotIdx * STEP,
          y: chartHeight,
          isGhost: true,
        };
      }
      return null;
    }
    if (viewMode === '30d') {
      const real = allPoints30d.find(
        (p) => p.date === selectedDate && !p.isInterpolated
      );
      if (real) return real;
      const slotIdx = timeline30d.days.findIndex(
        (d) => d.date === selectedDate
      );
      if (slotIdx >= 0) {
        const STEP = chartWidth / windowSize30d;
        const PAD = STEP / 2;
        return {
          date: selectedDate,
          weight: null,
          x: PAD + slotIdx * STEP,
          y: chartHeight,
          isGhost: true,
        };
      }
      return null;
    }
    if (viewMode === '12m') {
      return allPoints12m.find((p) => p.date === selectedDate) ?? null;
    }
    return null;
  }, [
    selectedDate,
    viewMode,
    allPoints7d,
    allPoints30d,
    allPoints12m,
    timeline7d,
    timeline30d,
    chartWidth,
    chartHeight,
    windowSize30d,
  ]);

  const dismissSelection = useCallback(() => {
    setSelectedDate(null);
  }, []);

  const handleViewModeChange = useCallback(
    (nextMode: TrackerViewMode) => {
      if (nextMode === viewMode) {
        return;
      }

      dismissSelection();
      setSettledPageIndex(-1);
      setViewMode(nextMode);
      triggerGraphAnimation('switch');
    },
    [dismissSelection, triggerGraphAnimation, viewMode]
  );

  useEffect(
    () => () => {
      clearGraphAnimationTimeout();
    },
    [clearGraphAnimationTimeout]
  );

  useEffect(() => {
    if (!isOpen) {
      clearGraphAnimationTimeout();
    }
  }, [clearGraphAnimationTimeout, isOpen]);

  useEffect(
    () => () => {
      if (headerSettleTimeoutRef.current) {
        clearTimeout(headerSettleTimeoutRef.current);
      }
    },
    []
  );

  const handleSelectedSlotTap = useCallback(
    (date: string) => {
      // Months are read-only, so re-tapping toggles the selection off. Days
      // keep the long-standing "tap the same day again to edit/add" gesture;
      // the selection card is the second, discoverable route to it.
      if (viewMode === '12m') {
        setSelectedDate(null);
        return;
      }
      const entry = entriesMap[date];
      if (entry) {
        onEditEntry?.(entry);
      } else {
        onAddEntry?.(date);
      }
    },
    [viewMode, entriesMap, onEditEntry, onAddEntry]
  );

  const handleDateClick = useCallback(
    (date: string, event?: MouseEvent) => {
      if (!date) return;
      event?.stopPropagation();
      if (selectedDate === date) {
        handleSelectedSlotTap(date);
        return;
      }
      setSelectedDate(date);
    },
    [selectedDate, handleSelectedSlotTap]
  );

  // Axis labels are a bigger touch target than the points in 7d/30d: tapping
  // one selects its day, tapping it again deselects. Labels never commit an
  // edit — that stays on the point and the card.
  const handleLabelClick = useCallback((date: string, event?: MouseEvent) => {
    if (!date) return;
    event?.stopPropagation();
    setSelectedDate((current) => (current === date ? null : date));
  }, []);

  // The card body is the discoverable edit/add route and commits the same
  // action as re-tapping the slot, then dismisses.
  const handleCardAction = useCallback(() => {
    if (!selectedDate) return;
    handleSelectedSlotTap(selectedDate);
    setSelectedDate(null);
  }, [selectedDate, handleSelectedSlotTap]);

  // --- Selection card content (retained date keeps the card from blanking) ---
  const isMonthSelection = viewMode === '12m';
  const panelEntry = panelDate ? (entriesMap[panelDate] ?? null) : null;
  const panelMonth =
    isMonthSelection && panelDate ? (monthsMap[panelDate] ?? null) : null;
  const isCardOpen =
    selectedDate !== null &&
    (isMonthSelection
      ? Boolean(monthsMap[selectedDate])
      : Boolean(selectedSlot));
  const cardActionLabel = isMonthSelection
    ? null
    : panelEntry
      ? 'Tap to edit entry'
      : 'Tap to add entry';
  const cardAriaLabel = isMonthSelection
    ? 'Selected month summary'
    : panelEntry
      ? 'Edit weight entry'
      : 'Add weight entry';

  // --- Card deltas -------------------------------------------------------
  // The change since the previous weigh-in (with the span, since weigh-ins are
  // not daily) and how far this reading sits from its own 7-day trend. Both are
  // derived from the RETAINED `panelEntry` / `panelMonth`, not `selectedDate`,
  // so the chips fade out with the card instead of blanking mid-fade — and both
  // are `null` when there is no honest comparison, so nothing is zero-filled.
  // Memoised because these modals re-render on every scroll frame (the header
  // settle index) and each helper walks the entry list.
  const { previousEntryDelta, trendDeviation } = useMemo(() => {
    if (isMonthSelection || !panelEntry) {
      return { previousEntryDelta: null, trendDeviation: null };
    }
    return {
      previousEntryDelta: getPreviousEntryDelta(
        sortedEntries,
        panelEntry.date,
        'weight',
        precision
      ),
      trendDeviation: getWindowAverageDeviation(
        sortedEntries,
        panelEntry.date,
        7,
        'weight',
        precision
      ),
    };
  }, [isMonthSelection, panelEntry, sortedEntries, precision]);

  const previousMonthGroup = useMemo(() => {
    if (!isMonthSelection || !panelMonth) return null;
    const index = filledMonthGroups.findIndex((m) => m.key === panelMonth.key);
    for (let i = index - 1; i >= 0; i -= 1) {
      if (filledMonthGroups[i]?.avg != null) return filledMonthGroups[i];
    }
    return null;
  }, [isMonthSelection, panelMonth, filledMonthGroups]);

  const monthOverMonthDelta =
    previousMonthGroup?.avg != null && panelMonth?.avg != null
      ? roundTo(panelMonth.avg - previousMonthGroup.avg, precision)
      : null;

  // --- Mode-specific point sizing ---
  const pointRadius = MODE_POINT[viewMode]?.radius ?? 6;
  const pointHitRadius = MODE_POINT[viewMode]?.hitRadius ?? 12;
  // x of the selected slot in chart coordinates (real points and empty slots
  // both resolve), used for the guide line that ties the plot to the card.
  const selectedGuideX = selectedSlot ? selectedSlot.x : null;
  const graphAnimationClass =
    graphAnimationPhase === 'enter'
      ? 'tracker-graph-enter'
      : graphAnimationPhase === 'switch'
        ? 'tracker-graph-switch'
        : '';

  // --- Render continuous chart (shared helper) ---
  // `runsGeometry` comes precomputed from the memoized builders above
  // (chartRunsGeometry7d/30d/12m) — path runs and bezier strings are no
  // longer rebuilt on every render of this modal.
  const renderContinuousChart = (
    points: WeightPoint[],
    timeline: ReactNode[],
    windowSize: number,
    gradIdSuffix: string,
    strokeW = '3',
    runsGeometry: ReturnType<typeof buildChartRunsGeometry>
  ) => {
    const { STEP, totalWidth, renderedRuns } = runsGeometry;

    const gradId = `areaGradient-w-${gradIdSuffix}`;

    return (
      <div
        style={{
          width: `${totalWidth}px`,
          height: '100%',
          position: 'relative',
        }}
      >
        {/* SVG chart layer */}
        <div
          className="absolute left-0"
          style={{
            top: '8px',
            width: `${totalWidth}px`,
            height: `${chartHeight}px`,
          }}
        >
          <svg
            width={totalWidth}
            height={chartHeight}
            viewBox={`0 0 ${totalWidth} ${chartHeight}`}
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient
                id={gradId}
                gradientUnits="userSpaceOnUse"
                x1="0"
                x2="0"
                y1="0"
                y2={chartHeight}
              >
                <stop
                  offset="0%"
                  stopColor={trendVisual.color}
                  stopOpacity={trendVisual.topOpacity}
                />
                <stop
                  offset="100%"
                  stopColor={trendVisual.color}
                  stopOpacity={trendVisual.bottomOpacity}
                />
              </linearGradient>
            </defs>

            {/* Grid lines spanning full width */}
            {yTickPositions.map(({ index: gi, lineY }) => {
              const isBaseline = gi === yTickPositions.length - 1;
              const yVal = isBaseline ? getBaselineY(lineY) : lineY;
              return (
                <line
                  key={`grid-${gi}`}
                  x1={0}
                  y1={yVal}
                  x2={totalWidth}
                  y2={yVal}
                  stroke={
                    isBaseline ? 'rgb(var(--foreground) / 0.6)' : 'currentColor'
                  }
                  strokeWidth={isBaseline ? 2 : 1}
                  strokeDasharray={isBaseline ? 'none' : '4 6'}
                  className={
                    isBaseline ? 'opacity-80' : 'text-muted opacity-60'
                  }
                />
              );
            })}

            {/* Selection guide line — the visible tie between the tapped slot
                and the top-centre selection card. Drawn in chart coordinates
                (x = the slot's own x), so panning and resizing can never make
                it drift off its point. */}
            {selectedGuideX != null && (
              <line
                x1={selectedGuideX}
                y1={0}
                x2={selectedGuideX}
                y2={chartHeight}
                stroke="rgb(var(--accent-blue) / 0.45)"
                strokeWidth={1.5}
                strokeDasharray="3 4"
                pointerEvents="none"
              />
            )}

            {/* Area fill + line, drawn per gap-aware run (precomputed geometry) */}
            {renderedRuns.map((run, runIndex) => {
              return (
                <React.Fragment key={`run-${runIndex}`}>
                  {run.runArea && (
                    <path
                      d={run.runArea}
                      fill={`url(#${gradId})`}
                      className="tracker-graph-fill"
                    />
                  )}

                  {/* Line (dashed when bridging a medium gap) */}
                  {run.runPath && (
                    <path
                      d={run.runPath}
                      fill="none"
                      stroke={trendVisual.color}
                      strokeWidth={strokeW}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={run.dashArray ?? 'none'}
                      className="tracker-graph-path"
                    />
                  )}
                </React.Fragment>
              );
            })}

            {/* Points — real entries only; interpolated bridge slots get no dot.
                Only near the viewport (see `useChartWindow`). */}
            {points
              .filter(
                (p) =>
                  !p.isInterpolated &&
                  p.x >= chartWindow.first * STEP &&
                  p.x < chartWindow.last * STEP
              )
              .map((p) => {
                const isSelected = p.date === selectedDate;
                return (
                  <g
                    key={p.date}
                    onClick={(e) => handleDateClick(p.date, e)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={pointHitRadius}
                      fill="transparent"
                    />
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isSelected ? pointRadius + 2 : pointRadius}
                      fill={
                        isSelected
                          ? 'rgb(var(--accent-blue))'
                          : 'rgb(var(--surface))'
                      }
                      stroke={
                        isSelected ? 'rgb(var(--surface))' : trendVisual.color
                      }
                      strokeWidth={isSelected ? 3 : 2}
                      className="tracker-graph-point"
                    />
                  </g>
                );
              })}
          </svg>
        </div>

        {/* Per-slot snap targets + timeline labels */}
        <div className="flex h-full">{timeline.map((slot) => slot)}</div>
      </div>
    );
  };

  // Memoized timeline label strips so selection taps or scroll settles never
  // rebuild hundreds of timeline DOM nodes.
  const timelineSlots7d = useMemo(() => {
    if (viewMode !== '7d' || !timeline7d.days.length) return [];
    const STEP = chartWidth / 7;
    const firstRenderedDateByYear = new Map<string, string>();
    timeline7d.days.forEach((slot) => {
      const yearKey = slot.date?.slice?.(0, 4);
      if (yearKey && !firstRenderedDateByYear.has(yearKey)) {
        firstRenderedDateByYear.set(yearKey, slot.date);
      }
    });
    const slotStyle = { width: `${STEP}px`, scrollSnapAlign: 'start' };
    return timeline7d.days.map((s, i) => {
      if (i < chartWindow.first || i >= chartWindow.last) {
        return <div key={s.date} className="shrink-0" style={slotStyle} />;
      }
      const hasEntry = !!s.entry;
      const isEmpty = !hasEntry;
      const sunday = isSundayUtc(s.date);
      const yearKey = s.date.slice(0, 4);
      const showYear =
        isFirstDayOfYearUtc(s.date) ||
        firstRenderedDateByYear.get(yearKey) === s.date;
      return (
        <div
          key={s.date}
          className="shrink-0 flex flex-col justify-end"
          style={slotStyle}
        >
          <div className="pb-2">
            <div
              className="relative"
              style={{ height: `${TIMELINE_TRACK_HEIGHT}px` }}
            >
              <div
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 cursor-pointer"
                style={{ left: `${STEP / 2}px` }}
                onClick={(e) => handleLabelClick(s.date, e)}
              >
                <div className="flex flex-col items-center leading-none">
                  <span
                    className={`text-[13px] font-semibold ${
                      isEmpty
                        ? sunday
                          ? 'text-accent-red/40'
                          : 'text-muted/30'
                        : s.date === latestDate
                          ? 'text-accent-blue'
                          : sunday
                            ? 'text-accent-red'
                            : 'text-muted'
                    }`}
                  >
                    {formatTimelineLabel(s.date)}
                  </span>
                  {showYear && (
                    <span
                      className={`mt-0.5 text-[9px] font-medium ${isEmpty ? 'text-muted/30' : 'text-muted/70'}`}
                    >
                      {yearKey}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    });
  }, [
    chartWidth,
    chartWindow,
    handleLabelClick,
    latestDate,
    timeline7d.days,
    viewMode,
  ]);

  const timelineSlots30d = useMemo(() => {
    if (viewMode !== '30d' || !timeline30d.days.length) return [];
    const STEP = chartWidth / windowSize30d;
    const firstRenderedDateByYear = new Map<string, string>();
    timeline30d.days.forEach((slot, index) => {
      if (index % 2 !== 0) return;
      const yearKey = slot.date?.slice?.(0, 4);
      if (yearKey && !firstRenderedDateByYear.has(yearKey)) {
        firstRenderedDateByYear.set(yearKey, slot.date);
      }
    });
    const slotStyle = { width: `${STEP}px`, scrollSnapAlign: 'start' };
    return timeline30d.days.map((s, i) => {
      if (i < chartWindow.first || i >= chartWindow.last) {
        return <div key={s.date} className="shrink-0" style={slotStyle} />;
      }
      const showLabel = i % 2 === 0;
      const hasEntry = !!s.entry;
      const yearKey = s.date.slice(0, 4);
      const showYear =
        showLabel &&
        (isFirstDayOfYearUtc(s.date) ||
          firstRenderedDateByYear.get(yearKey) === s.date);
      return (
        <div
          key={s.date}
          className="shrink-0 flex flex-col justify-end"
          style={slotStyle}
        >
          <div className="pb-2">
            <div
              className="relative"
              style={{ height: `${TIMELINE_TRACK_HEIGHT}px` }}
            >
              {showLabel && (
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 cursor-pointer"
                  style={{ left: `${STEP / 2}px` }}
                  onClick={(e) => handleLabelClick(s.date, e)}
                >
                  <div className="flex flex-col items-center leading-none">
                    <span
                      className={`text-[11px] font-semibold whitespace-nowrap ${
                        !hasEntry
                          ? 'text-muted/30'
                          : s.date === latestDate
                            ? 'text-accent-blue'
                            : 'text-muted'
                      }`}
                    >
                      {formatTimelineLabel(s.date)}
                    </span>
                    {showYear && (
                      <span
                        className={`mt-0.5 text-[9px] font-medium ${!hasEntry ? 'text-muted/30' : 'text-muted/70'}`}
                      >
                        {yearKey}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    });
  }, [
    chartWidth,
    chartWindow,
    handleLabelClick,
    latestDate,
    timeline30d.days,
    viewMode,
    windowSize30d,
  ]);

  const timelineSlots12m = useMemo(() => {
    if (viewMode !== '12m' || !timeline12m.months.length) return [];
    const STEP = chartWidth / 12;
    return timeline12m.months.map((m) => (
      <div
        key={m.key}
        className="shrink-0 flex flex-col justify-end"
        style={{ width: `${STEP}px`, scrollSnapAlign: 'start' }}
      >
        <div className="pb-2">
          <div
            className="relative"
            style={{ height: `${TIMELINE_TRACK_HEIGHT}px` }}
          >
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 cursor-pointer"
              style={{ left: `${STEP / 2}px` }}
              onClick={(e) => handleLabelClick(m.key, e)}
            >
              <div className="flex flex-col items-center leading-none">
                <span
                  className={`text-[11px] font-semibold whitespace-nowrap ${
                    m.isEmpty ? 'text-muted/30' : 'text-muted'
                  }`}
                >
                  {m.label}
                </span>
                {m.month === 0 && (
                  <span
                    className={`mt-0.5 text-[9px] font-medium ${m.isEmpty ? 'text-muted/30' : 'text-muted/70'}`}
                  >
                    {m.year}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    ));
  }, [chartWidth, handleLabelClick, timeline12m.months, viewMode]);

  // --- Render 7d continuous chart ---
  const render7dContinuous = () => {
    if (!globalChartData || !allPoints7d.length) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-muted text-lg">No weight data yet.</p>
        </div>
      );
    }

    return renderContinuousChart(
      allPoints7d,
      timelineSlots7d,
      7,
      '7d-cont',
      '3',
      chartRunsGeometry7d
    );
  };

  // --- Render 30d continuous chart ---
  const render30dContinuous = () => {
    if (!globalChartData || !allPoints30d.length) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-muted text-lg">No weight data yet.</p>
        </div>
      );
    }

    return renderContinuousChart(
      allPoints30d,
      timelineSlots30d,
      windowSize30d,
      '30d-cont',
      '2',
      chartRunsGeometry30d
    );
  };

  // --- Render 12m continuous chart ---
  const render12mContinuous = () => {
    if (!globalChartData || !allPoints12m.length) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-muted text-lg">No weight data yet.</p>
        </div>
      );
    }

    return renderContinuousChart(
      allPoints12m,
      timelineSlots12m,
      12,
      '12m-cont',
      '3',
      chartRunsGeometry12m
    );
  };

  const viewModeIndex = viewMode === '7d' ? 0 : viewMode === '30d' ? 1 : 2;

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={onClose}
        onEntered={onEntered}
        fullHeight
        overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch! z-1000"
        contentClassName={`fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] z-1001 ${
          fadeIn ? 'modal-content-fade' : 'modal-content-fullscreen'
        }`}
      >
        {/* Header bar */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <FullscreenBackButton onClick={() => onClose?.()} />
            <h3 className="text-foreground font-bold text-xl leading-tight truncate">
              Weight Tracker
            </h3>
          </div>
          <FullscreenHeaderActionPill
            isGroup={canSwitchToBodyFat}
            ariaLabel="Weight tracker actions"
          >
            {canSwitchToBodyFat && (
              <>
                <FullscreenHeaderActionButton
                  icon={Repeat}
                  label="Body Fat"
                  showLabelOnMobile
                  position="first"
                  onClick={() => onSwitchToBodyFat?.()}
                  ariaLabel="Switch to body fat tracker"
                  title="Switch to body fat tracker"
                />
                <FullscreenHeaderActionDivider />
              </>
            )}
            <FullscreenHeaderActionButton
              icon={HelpCircle}
              label="Info"
              position={canSwitchToBodyFat ? 'last' : 'only'}
              onClick={openTrendInfo}
              ariaLabel="Weight trend info"
              title="Weight trend info"
            />
          </FullscreenHeaderActionPill>
        </div>

        {/* Main content area */}
        <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
          {!hasEntries ? (
            <div className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-highlight border border-border/60 shadow-sm">
                <WeightIcon size={30} className="text-accent-blue" />
              </div>
              <h4 className="mt-5 text-xl font-bold text-foreground">
                No weigh-ins yet
              </h4>
              <p className="mt-2 max-w-xs text-sm text-muted">
                Log your weight to see your 7-day trend, averages and how
                you&apos;re tracking against your goal.
              </p>
              <button
                type="button"
                onClick={() => onAddEntry?.()}
                className="mt-6 inline-flex items-center gap-2 rounded-xl bg-accent-blue px-5 py-3 text-sm font-semibold text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110"
              >
                <Plus size={18} />
                Log your first weigh-in
              </button>
              <p className="mt-3 text-xs text-muted">
                You can pick a past date from the entry screen.
              </p>
            </div>
          ) : (
            <>
              {/* View mode toggle */}
              <div className="px-4 pt-3 pb-1 shrink-0 bg-surface">
                <div className="relative flex items-center gap-2 p-1 bg-surface-highlight rounded-lg">
                  {/* Sliding pill */}
                  <div
                    className="absolute inset-y-1 rounded-md shadow-md bg-accent-blue"
                    style={{
                      left: 'var(--spacing)',
                      width: 'calc((100% - var(--spacing) * 6) / 3)',
                      transform: `translate3d(calc(${viewModeIndex * 100}% + var(--spacing) * ${viewModeIndex * 2}), 0, 0)`,
                      transition:
                        'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1)',
                    }}
                  />
                  {VIEW_MODES.map((mode) => (
                    <button
                      key={mode.key}
                      type="button"
                      onClick={() => handleViewModeChange(mode.key)}
                      className={`relative z-10 flex-1 flex items-center justify-center px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                        viewMode === mode.key
                          ? 'text-primary-foreground'
                          : 'text-muted md:hover:text-foreground'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Dynamic stat cards */}
              <div
                className={`px-4 pt-3 pb-3 grid gap-3 shrink-0 bg-surface ${
                  viewMode === '12m'
                    ? 'grid-cols-2'
                    : 'grid-cols-2 md:grid-cols-4'
                }`}
              >
                {viewMode === '7d' ? (
                  <>
                    {/* Current Weight */}
                    <div>
                      <p className="text-muted text-xs uppercase tracking-wide mb-1">
                        Current Weight
                      </p>
                      <p className="text-foreground text-2xl font-bold">
                        {currentWeightDisplay}
                      </p>
                      <p className="text-muted text-[11px] mt-1">
                        {latestDate ? (
                          <span className="inline-flex items-center gap-2">
                            <span>{formatPanelDate(latestDate)}</span>
                            {oldDataWarning && (
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  oldDataWarning.severity === 'critical'
                                    ? 'text-accent-red font-medium'
                                    : 'text-accent-yellow'
                                }`}
                              >
                                {oldDataWarning.severity === 'critical' ? (
                                  <AlertTriangle
                                    size={10}
                                    aria-hidden="true"
                                    className="shrink-0"
                                  />
                                ) : (
                                  <AlertCircle
                                    size={10}
                                    aria-hidden="true"
                                    className="shrink-0"
                                  />
                                )}
                                {oldDataWarning.text}
                              </span>
                            )}
                          </span>
                        ) : (
                          ''
                        )}
                      </p>
                    </div>
                    {/* 7-Day / 14-Day Averages */}
                    <div>
                      <p className="text-muted text-xs uppercase tracking-wide mb-1">
                        Averages
                      </p>
                      <div className="space-y-1">
                        <div className="flex items-baseline gap-2">
                          <span className="text-muted text-[11px]">7d</span>
                          <span className="text-foreground text-lg font-semibold">
                            {avg7 != null ? bodyWeight.format(avg7) : '—'}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2">
                          <span className="text-muted text-[11px]">14d</span>
                          <span className="text-foreground text-sm font-semibold">
                            {avg14 != null ? bodyWeight.format(avg14) : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                    {/* 7-Day Trend */}
                    <div>
                      <p className="text-muted text-xs uppercase tracking-wide mb-1">
                        7-Day Trend
                      </p>
                      <p
                        className={`${getTrendToneClass(trend7d, selectedGoal, 'weight')} font-semibold text-lg flex items-center gap-2`}
                      >
                        <TrendIcon direction={trend7d.direction} />
                        {trend7d.label}
                      </p>
                      {goalAlignment7d && (
                        <p
                          className={`${goalAlignment7d.color} text-xs mt-1 font-medium`}
                        >
                          {goalAlignment7d.text}
                        </p>
                      )}
                    </div>
                    {/* 7-Day Rate */}
                    <div>
                      <p className="text-muted text-xs uppercase tracking-wide mb-1">
                        7-Day Rate
                      </p>
                      <p className="text-foreground text-lg font-semibold">
                        {weeklyRate7dDisplay}
                      </p>
                      <p className="text-muted text-xs mt-1">
                        Goal:{' '}
                        {getGoalWeeklyTarget(selectedGoal, 'weight', units)}
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    {viewMode === '30d' ? (
                      <>
                        {/* Current Weight */}
                        <div>
                          <p className="text-muted text-xs uppercase tracking-wide mb-1">
                            Current Weight
                          </p>
                          <p className="text-foreground text-2xl font-bold">
                            {currentWeightDisplay}
                          </p>
                          <p className="text-muted text-[11px] mt-1">
                            {latestDate ? (
                              <span className="inline-flex items-center gap-2">
                                <span>{formatPanelDate(latestDate)}</span>
                                {oldDataWarning && (
                                  <span
                                    className={`inline-flex items-center gap-1 ${
                                      oldDataWarning.severity === 'critical'
                                        ? 'text-accent-red font-medium'
                                        : 'text-accent-yellow'
                                    }`}
                                  >
                                    {oldDataWarning.severity === 'critical' ? (
                                      <AlertTriangle
                                        size={10}
                                        aria-hidden="true"
                                        className="shrink-0"
                                      />
                                    ) : (
                                      <AlertCircle
                                        size={10}
                                        aria-hidden="true"
                                        className="shrink-0"
                                      />
                                    )}
                                    {oldDataWarning.text}
                                  </span>
                                )}
                              </span>
                            ) : (
                              ''
                            )}
                          </p>
                        </div>
                        {/* 30 Day Avg */}
                        <div>
                          <p className="text-muted text-xs uppercase tracking-wide mb-1">
                            30-Day Avg
                          </p>
                          <p className="text-foreground text-2xl font-bold">
                            {pageAverage != null
                              ? bodyWeight.format(pageAverage)
                              : '—'}
                          </p>
                          <p className="text-muted text-[11px] mt-1">
                            {pageTimeframeRange}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        {/* 12 Month Avg */}
                        <div>
                          <p className="text-muted text-xs uppercase tracking-wide mb-1">
                            12-Month Avg
                          </p>
                          <p className="text-foreground text-2xl font-bold">
                            {pageAverage != null
                              ? bodyWeight.format(pageAverage)
                              : '—'}
                          </p>
                          <p className="text-muted text-[11px] mt-1">
                            Current: {currentWeightDisplay}
                          </p>
                        </div>
                        {/* Timeframe */}
                        <div>
                          <p className="text-muted text-xs uppercase tracking-wide mb-1">
                            Timeframe
                          </p>
                          <p className="text-foreground text-sm font-semibold">
                            {pageTimeframeRange}
                          </p>
                          <p className="text-muted text-[11px] mt-1">
                            {`${visibleWindowTrackedDays} days tracked`}
                          </p>
                        </div>
                      </>
                    )}
                    {viewMode === '30d' && (
                      <>
                        {/* 30-Day Trend */}
                        <div>
                          <p className="text-muted text-xs uppercase tracking-wide mb-1">
                            30-Day Trend
                          </p>
                          <p
                            className={`${getTrendToneClass(trend, selectedGoal, 'weight')} font-semibold text-lg flex items-center gap-2`}
                          >
                            <TrendIcon direction={trend.direction} />
                            {trend.label}
                          </p>
                          {goalAlignment && (
                            <p
                              className={`${goalAlignment.color} text-xs mt-1 font-medium`}
                            >
                              {goalAlignment.text}
                            </p>
                          )}
                        </div>
                        {/* 30-Day Rate */}
                        <div>
                          <p className="text-muted text-xs uppercase tracking-wide mb-1">
                            30-Day Rate
                          </p>
                          <p className="text-foreground text-lg font-semibold">
                            {weeklyRateDisplay}
                          </p>
                          <p className="text-muted text-xs mt-1">
                            Goal:{' '}
                            {getGoalWeeklyTarget(selectedGoal, 'weight', units)}
                          </p>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>

              {/* Add Entry + History action bar */}
              {viewMode !== '12m' || typeof onOpenHistory === 'function' ? (
                <div className="sticky top-0 z-10 px-4 py-2 bg-surface border-b border-border shrink-0 flex items-center gap-2 flex-wrap">
                  {viewMode !== '12m' && (
                    <button
                      type="button"
                      onClick={() => onAddEntry?.()}
                      className="px-4 py-1.5 md:px-4 md:py-2.5 rounded-xl border-2 bg-accent-blue border-accent-blue/70 text-primary-foreground transition-all font-semibold text-sm md:hover:brightness-110 press-feedback focus-ring flex justify-center items-center"
                    >
                      <Plus size={16} className="mr-1" />
                      Add Entry
                    </button>
                  )}
                  {typeof onOpenHistory === 'function' && (
                    <button
                      type="button"
                      onClick={() => onOpenHistory?.()}
                      aria-label={`History (${sortedEntries.length})`}
                      className="px-3.5 py-1.5 md:px-4 md:py-2.5 rounded-xl border border-border bg-surface-highlight text-foreground transition-all font-semibold text-sm md:hover:border-accent-blue/60 press-feedback focus-ring inline-flex justify-center items-center gap-1.5"
                    >
                      <History size={16} aria-hidden="true" />
                      <span>History</span>
                      <span className="text-muted text-xs tabular-nums">
                        ({sortedEntries.length})
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="border-b border-border shrink-0" />
              )}

              {/* Graph carousel + Y-axis */}
              <div
                className="relative flex-1 flex flex-col min-h-0"
                onClick={dismissSelection}
              >
                <div className="flex-1 pr-2 pb-1 overflow-hidden flex">
                  {/* Carousel */}
                  <div className="relative rounded-l-lg flex-1 overflow-hidden">
                    <div
                      ref={setCarouselRef}
                      className={`overflow-x-auto overflow-y-hidden h-full flex ${graphAnimationClass}`}
                      style={{
                        scrollSnapType: 'x proximity',
                        WebkitOverflowScrolling: 'touch',
                      }}
                      onScroll={handleCarouselScroll}
                    >
                      {viewMode === '7d' ? (
                        render7dContinuous()
                      ) : viewMode === '30d' ? (
                        render30dContinuous()
                      ) : viewMode === '12m' ? (
                        render12mContinuous()
                      ) : (
                        <div className="flex-1 flex items-center justify-center">
                          <p className="text-muted text-lg">
                            No weight data yet.
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="pointer-events-none absolute right-0 -mr-1 top-0 h-full w-3 bg-linear-to-l from-surface/90 to-transparent" />
                  </div>

                  {/* Y-axis — uses effective chart data with smooth transitions */}
                  <div
                    className={`rounded-r-lg shrink-0 relative ${
                      bodyWeight.isStone ? 'w-18' : 'w-16'
                    }`}
                  >
                    <div
                      className="absolute inset-x-0 px-1"
                      style={{ top: '8px', height: `${chartHeight}px` }}
                    >
                      {effectiveChartData
                        ? yTickPositions.map(({ weight, index, lineY }) => (
                            <div
                              key={`tick-${index}`}
                              className={`absolute font-semibold text-foreground/70 tracking-tight text-right ${
                                bodyWeight.isStone
                                  ? 'right-1 text-[11px] whitespace-nowrap'
                                  : 'right-2 text-sm'
                              }`}
                              style={{
                                top: `${lineY}px`,
                                transform: 'translateY(-50%)',
                              }}
                            >
                              {bodyWeight.formatTick(weight)}
                            </div>
                          ))
                        : null}
                      {currentWeightTick &&
                        (viewMode === '7d' || viewMode === '30d') && (
                          <div
                            className={`absolute right-0.5 py-1 rounded-lg font-bold text-primary-foreground shadow-md flex items-center justify-center leading-none whitespace-nowrap ${
                              bodyWeight.isStone
                                ? 'px-1.5 text-[11px]'
                                : 'px-2 text-[12px]'
                            }`}
                            style={{
                              top: `${currentWeightTick.yPx}px`,
                              transform: 'translateY(-50%)',
                              backgroundColor: trendVisual.color,
                              borderColor: trendVisual.color,
                              borderWidth: '1px',
                            }}
                          >
                            <span>
                              {bodyWeight.formatTick(currentWeightTick.weight)}
                              <span
                                className={`font-semibold opacity-90 ${
                                  bodyWeight.isStone
                                    ? 'text-[9px]'
                                    : 'text-[10px]'
                                }`}
                              >
                                {' '}
                                {bodyWeight.linearUnit}
                              </span>
                            </span>
                          </div>
                        )}
                    </div>
                  </div>
                </div>

                {/* Selection card — one fixed slot inset 8px from the screen edges (so
                the strip never touches them) while still covering the y-axis column,
                whose own right gutter is that same 8px. The guide line drawn inside
                the chart is what ties the tapped slot to this card, and panning the
                plot dismisses it. */}
                <TrackerSelectionCard
                  isOpen={isCardOpen}
                  actionLabel={cardActionLabel}
                  onAction={isMonthSelection ? undefined : handleCardAction}
                  ariaLabel={cardAriaLabel}
                >
                  <p className="text-muted text-[11px] truncate">
                    {isMonthSelection
                      ? formatMonthLabel(panelMonth)
                      : panelDate
                        ? formatPanelDate(panelDate)
                        : ''}
                  </p>
                  <div className="flex items-end justify-between gap-2 flex-wrap mt-0.5">
                    <p className="text-foreground text-xl font-bold leading-tight">
                      {isMonthSelection
                        ? panelMonth?.avg != null
                          ? bodyWeight.format(panelMonth.avg)
                          : 'No entries'
                        : panelEntry
                          ? bodyWeight.format(panelEntry.weight)
                          : 'No entry'}
                    </p>
                    <span className="flex items-center gap-2 flex-wrap pb-0.5">
                      {monthOverMonthDelta != null && (
                        <TrackerCardMetric
                          label="vs prev month"
                          value={bodyWeight.formatDelta(monthOverMonthDelta)}
                        />
                      )}
                      {previousEntryDelta && (
                        <TrackerCardMetric
                          label={
                            previousEntryDelta.spanDays > 1
                              ? `vs prev (${previousEntryDelta.spanDays}d)`
                              : 'vs prev'
                          }
                          value={bodyWeight.formatDelta(
                            previousEntryDelta.delta
                          )}
                        />
                      )}
                      {trendDeviation != null && (
                        <TrackerCardMetric
                          label="vs 7d avg"
                          value={bodyWeight.formatDelta(trendDeviation)}
                        />
                      )}
                      {isMonthSelection && panelMonth?.avg != null && (
                        <TrackerCardMetric
                          label="Tracked"
                          value={`${getTrackedDaysCount(panelMonth.entries)}/${getDaysInMonthUtc(
                            panelMonth.year,
                            panelMonth.month
                          )} d`}
                        />
                      )}
                    </span>
                  </div>
                </TrackerSelectionCard>
              </div>
            </>
          )}
        </div>
      </ModalShell>

      {/* Weight Trend Info Modal */}
      <WeightTrendInfoModal
        isOpen={isTrendInfoOpen}
        isClosing={isTrendInfoClosing}
        trend={viewMode === '7d' ? trend7d : trend}
        selectedGoal={selectedGoal}
        onClose={closeTrendInfo}
      />
    </>
  );
});
