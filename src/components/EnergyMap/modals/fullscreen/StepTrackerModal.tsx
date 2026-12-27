import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Footprints, Info, Target } from 'lucide-react';
import { resolveScrollBehavior } from '../../../../utils/visuals/motionPreference.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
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
import { formatPanelDate } from '../../../../utils/visuals/trackerHelpers.tsx';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { resolveStepDetailsForDay } from '../../../../utils/calculations/steps.ts';
import {
  formatDateKeyUtc,
  getTodayDateKey,
} from '../../../../utils/data/dateKeys.ts';
import type { MouseEvent, ReactNode } from 'react';
import type { StepEntry } from '../../../../types/measurements.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type {
  DaySlot,
  DayTimeline,
  MonthSlot,
  MonthTimeline,
  TimeoutHandle,
  TrackerViewMode,
} from './trackerTypes.ts';

interface StepBar {
  /** Day key, or `YYYY-MM` in the 12-month view. */
  date: string;
  steps: number;
  x: number;
  y: number;
  height: number;
  source?: string;
  hasEntry?: boolean;
  isPadding?: boolean;
  label?: string;
  isEmpty?: boolean;
  entryCount?: number;
}

interface WeekBracketGroup {
  startSlotIndex: number;
  endSlotIndex: number;
  avgSteps: number;
  entryCount: number;
  isCurrentWeek?: boolean;
}

interface StepTrackerModalProps extends ModalBaseProps {
  entries?: StepEntry[];
  todaySteps?: number | null;
  todayDistanceMeters?: number | null;
  todayFlightsClimbed?: number | null;
  stepGoal?: number;
  onSetGoal?: () => void;
  onOpenStepsInfo?: () => void;
}

// ---------------------------------------------------------------------------
// Helper components & functions
// ---------------------------------------------------------------------------

const calculateNDayStepAverage = (sortedEntries: StepEntry[], n: number) => {
  if (!sortedEntries.length) return null;
  const slice = sortedEntries.slice(-n);
  if (!slice.length) return null;
  const sum = slice.reduce((acc, e) => acc + (e.steps || 0), 0);
  return Math.round(sum / slice.length);
};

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

const groupStepEntriesByMonth = (sortedEntries: StepEntry[]) => {
  if (!sortedEntries.length) return [];
  const buckets = new Map<string, MonthSlot<StepEntry>>();
  for (const entry of sortedEntries) {
    const d = new Date(entry.date + 'T00:00:00Z');
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth();
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        label: MONTH_SHORT_FORMATTER.format(d),
        year,
        month,
        entries: [],
        avg: null,
      });
    }
    buckets.get(key)!.entries.push(entry);
  }
  const groups = [...buckets.values()];
  for (const g of groups) {
    const sum = g.entries.reduce((acc, e) => acc + (e.steps || 0), 0);
    g.avg = Math.round(sum / g.entries.length);
  }
  return groups;
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const Y_TICK_COUNT = 7;
const MIN_VISIBLE_STEP_RANGE = 5000;
const MIN_RANGE_PADDING = 500;
const BASELINE_Y_OFFSET = 0;
const BAR_WIDTH = 28;
const BAR_RADIUS = 6;
const BAR_WIDTH_30D = 6;
const BAR_RADIUS_30D = 3;
const BAR_WIDTH_12M = 22;
const BAR_RADIUS_12M = 4;
const WEEK_BRACKET_HEIGHT = 32;
const WEEK_BRACKET_TOP_PADDING = 8;
const SCROLL_SETTLE_DELAY_MS = 140;
const GRAPH_SWITCH_DURATION_MS = 180;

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

// formatPanelDate (the long "Thu, 1 Jan 2026" label) is imported from
// utils/trackerHelpers — the local copy drifted from the canonical helper.

/** Month group → "January 2026" (selection card header in 12m mode). */
const formatMonthLabel = (
  monthGroup: { year: number; month: number } | null
) => {
  if (!monthGroup) return '';
  const date = new Date(Date.UTC(monthGroup.year, monthGroup.month, 1));
  return MONTH_LONG_FORMATTER.format(date);
};

const isSundayUtc = (dateStr: string) =>
  new Date(dateStr + 'T00:00:00Z').getUTCDay() === 0;

const isFirstDayOfYearUtc = (dateStr: string) => dateStr.slice(5) === '01-01';

const formatStepCount = (steps: number) => {
  if (steps >= 1000) {
    return `${(steps / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return steps.toLocaleString();
};

/** Produce a YYYY-MM-DD string from a Date in UTC */
const toDateKey = (d: Date) => formatDateKeyUtc(d)!;

const getBarColor = (steps: number, goal: number) => {
  if (steps >= goal) return 'rgb(var(--accent-green) / 1)';
  return 'rgb(var(--accent-blue) / 1)';
};

// ---------------------------------------------------------------------------
// Chart data helpers
// ---------------------------------------------------------------------------

const computeChartData = (values: number[], goalValue = 0) => {
  if (!values.length) return null;
  let maxVal = Math.max(...values, goalValue);
  let range = maxVal;
  const minVal = 0;
  if (range === 0) {
    range = Math.max(MIN_VISIBLE_STEP_RANGE, MIN_RANGE_PADDING * 2);
    maxVal = range;
  } else {
    const padding = Math.max(range * 0.1, MIN_RANGE_PADDING);
    maxVal += padding;
    range = maxVal;
    if (range < MIN_VISIBLE_STEP_RANGE) {
      maxVal = MIN_VISIBLE_STEP_RANGE;
      range = MIN_VISIBLE_STEP_RANGE;
    }
  }
  return { minSteps: minVal, maxSteps: maxVal, range };
};

// ---------------------------------------------------------------------------
// COMPONENT
// ---------------------------------------------------------------------------

export const StepTrackerModal = ({
  isOpen,
  isClosing,
  entries,
  todaySteps,
  todayDistanceMeters = null,
  todayFlightsClimbed = null,
  stepGoal,
  onClose,
  onSetGoal,
  onOpenStepsInfo,
}: StepTrackerModalProps) => {
  // Store fallback
  const store = useEnergyMapStore(
    (state) => ({
      stepEntries: state.stepEntries ?? [],
      stepGoal: state.stepGoal ?? 10000,
      userData: state.userData ?? {},
      cardioTypes: state.cardioTypes ?? {},
    }),
    shallow
  );
  const resolvedEntries = entries ?? store.stepEntries;
  const resolvedStepGoal = stepGoal ?? store.stepGoal;
  const { weight, height } = store.userData;

  // --- State ---
  const [viewMode, setViewMode] = useState<TrackerViewMode>('7d');
  const [settledPageIndex, setSettledPageIndex] = useState(-1);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [graphAnimationPhase, setGraphAnimationPhase] = useState('idle');

  const carouselRef = useRef<HTMLDivElement | null>(null);
  const {
    ref: measureCarouselRef,
    width: graphViewportWidth,
    height: graphViewportHeight,
    mountCount: carouselMountCount,
  } = useElementSize();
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
  const units = useUnits();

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

  // --- Derived data ---
  const sortedEntries = useMemo(
    () =>
      [...(resolvedEntries ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
    [resolvedEntries]
  );

  // Rolling averages
  const avg7 = useMemo(
    () => calculateNDayStepAverage(sortedEntries, 7),
    [sortedEntries]
  );
  const avg14 = useMemo(
    () => calculateNDayStepAverage(sortedEntries, 14),
    [sortedEntries]
  );

  // Monthly groups for 12m mode
  const monthGroups = useMemo(
    () => groupStepEntriesByMonth(sortedEntries),
    [sortedEntries]
  );

  // Fill month groups to always span at least 12 months
  const filledMonthGroups = useMemo(() => {
    if (!monthGroups.length) return [];
    const last = monthGroups[monthGroups.length - 1];
    const monthMap = new Map(monthGroups.map((m) => [m.key, m]));
    const filled: MonthSlot<StepEntry>[] = [];
    const first = monthGroups[0];
    const spanStart = new Date(Date.UTC(last.year, last.month - 11, 1));
    const dataStart = new Date(Date.UTC(first.year, first.month, 1));
    const d = spanStart < dataStart ? spanStart : dataStart;
    const endD = new Date(Date.UTC(last.year, last.month, 1));
    while (d <= endD) {
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      if (monthMap.has(key)) {
        filled.push(monthMap.get(key)!);
      } else {
        filled.push({
          key,
          label: MONTH_SHORT_FORMATTER.format(d),
          year: d.getUTCFullYear(),
          month: d.getUTCMonth(),
          entries: [],
          avg: null,
          isEmpty: true,
        });
      }
      d.setUTCMonth(d.getUTCMonth() + 1);
    }
    return filled;
  }, [monthGroups]);

  // Pages concept removed — all modes now use continuous sliding windows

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

  // --- Snap detection via scroll ---
  // Panning the plot dismisses the card: a swipe means "let me read the plot".
  // Deliberately the first statement — ahead of the geometry guard — so it also
  // holds while the container is still unmeasured, and the functional update
  // keeps it inert (no re-render, no `selectedDate` dependency) while nothing is
  // selected, which is most scroll frames.
  const handleCarouselScroll = useCallback(() => {
    setSelectedDate((current) => (current === null ? current : null));

    if (programmaticScrollRef.current) {
      programmaticScrollRef.current = false;
      return;
    }

    const node = carouselRef.current;
    if (!node || !node.clientWidth) return;
    const windowSize = viewMode === '7d' ? 7 : viewMode === '30d' ? 30 : 12;
    const step = node.clientWidth / windowSize;
    const idx = Math.round(node.scrollLeft / step);
    if (headerSettleTimeoutRef.current) {
      clearTimeout(headerSettleTimeoutRef.current);
    }
    headerSettleTimeoutRef.current = setTimeout(() => {
      setSettledPageIndex((prev) => (prev === idx ? prev : idx));
      headerSettleTimeoutRef.current = null;
    }, SCROLL_SETTLE_DELAY_MS);
  }, [viewMode]);

  // --- Chart-wide computed data ---
  const chartWidth = graphViewportWidth || 300;

  // 7d continuous: calendar-based timeline
  const timeline7d = useMemo((): DayTimeline<StepEntry> => {
    if (viewMode !== '7d' || !sortedEntries.length)
      return { days: [], totalSlots: 0 };
    const firstDate = new Date(sortedEntries[0].date + 'T00:00:00Z');
    const lastDate = new Date(
      sortedEntries[sortedEntries.length - 1].date + 'T00:00:00Z'
    );
    const calendarDays =
      Math.round(
        ((lastDate as unknown as number) - (firstDate as unknown as number)) /
          86400000
      ) + 1;
    const padding = Math.max(6, 7 - calendarDays);
    const totalSlots = calendarDays + padding;
    const entryMap = new Map(sortedEntries.map((e) => [e.date, e]));
    const days = [];
    for (let i = 0; i < padding; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() - (padding - i));
      days.push({ date: toDateKey(d), entry: null, isPadding: true });
    }
    for (let i = 0; i < calendarDays; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() + i);
      const key = toDateKey(d);
      days.push({
        date: key,
        entry: entryMap.get(key) || null,
        isPadding: false,
      });
    }
    return { days, totalSlots };
  }, [viewMode, sortedEntries]);

  // Build continuous timeline for 30d mode
  const timeline30d = useMemo((): DayTimeline<StepEntry> => {
    if (viewMode !== '30d' || !sortedEntries.length)
      return { days: [], totalSlots: 0 };
    const firstDate = new Date(sortedEntries[0].date + 'T00:00:00Z');
    const lastDate = new Date(
      sortedEntries[sortedEntries.length - 1].date + 'T00:00:00Z'
    );
    const calendarDays =
      Math.round(
        ((lastDate as unknown as number) - (firstDate as unknown as number)) /
          86400000
      ) + 1;
    const padding = Math.max(29, 30 - calendarDays);
    const totalSlots = calendarDays + padding;
    const entryMap = new Map(sortedEntries.map((e) => [e.date, e]));
    const days = [];
    for (let i = 0; i < padding; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() - (padding - i));
      days.push({ date: toDateKey(d), entry: null, isPadding: true });
    }
    for (let i = 0; i < calendarDays; i++) {
      const d = new Date(firstDate);
      d.setUTCDate(d.getUTCDate() + i);
      const key = toDateKey(d);
      days.push({
        date: key,
        entry: entryMap.get(key) || null,
        isPadding: false,
      });
    }
    return { days, totalSlots };
  }, [viewMode, sortedEntries]);

  // Build continuous timeline for 12m mode
  const timeline12m = useMemo((): MonthTimeline<StepEntry> => {
    if (viewMode !== '12m' || !filledMonthGroups.length)
      return { months: [], totalSlots: 0 };
    const padding = Math.max(11, 12 - filledMonthGroups.length);
    const totalSlots = filledMonthGroups.length + padding;
    const months: MonthSlot<StepEntry>[] = [];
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

  // Week bracket groups for 7d mode (computed from timeline data, independent of chart sizing)
  const weekBracketGroups = useMemo(() => {
    if (viewMode !== '7d' || !timeline7d.days.length) return [];

    const daysWithEntries = timeline7d.days
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => (slot.entry?.steps || 0) > 0);

    if (!daysWithEntries.length) return [];

    const groups: WeekBracketGroup[] = [];
    let currentGroup: { slot: DaySlot<StepEntry>; index: number }[] = [];

    daysWithEntries.forEach((item, index) => {
      const date = new Date(item.slot.date + 'T00:00:00Z');

      if (!currentGroup.length) {
        currentGroup = [item];
        return;
      }

      const prev = daysWithEntries[index - 1];
      const prevDate = new Date(prev.slot.date + 'T00:00:00Z');
      const daysSince = Math.floor(
        ((date as unknown as number) - (prevDate as unknown as number)) /
          86400000
      );
      const crossedSunday =
        date.getUTCDay() < prevDate.getUTCDay() || daysSince >= 7;

      if (crossedSunday) {
        if (currentGroup.length > 2) {
          groups.push({
            startSlotIndex: currentGroup[0].index,
            endSlotIndex: currentGroup[currentGroup.length - 1].index,
            avgSteps: Math.round(
              currentGroup.reduce(
                (sum, day) => sum + (day.slot.entry?.steps || 0),
                0
              ) / currentGroup.length
            ),
            entryCount: currentGroup.length,
          });
        }
        currentGroup = [item];
      } else {
        currentGroup.push(item);
      }
    });

    if (currentGroup.length > 2) {
      groups.push({
        startSlotIndex: currentGroup[0].index,
        endSlotIndex: currentGroup[currentGroup.length - 1].index,
        avgSteps: Math.round(
          currentGroup.reduce(
            (sum, day) => sum + (day.slot.entry?.steps || 0),
            0
          ) / currentGroup.length
        ),
        entryCount: currentGroup.length,
        isCurrentWeek: true,
      });
    }

    return groups;
  }, [viewMode, timeline7d]);

  const weekBracketAreaHeight =
    viewMode === '7d' && weekBracketGroups.length > 0
      ? WEEK_BRACKET_HEIGHT + WEEK_BRACKET_TOP_PADDING
      : 0;

  /*
    The plot's top edge, in px from the graph container's top. Every layer that
    aligns to the plot uses this one value — the chart, the y-axis column and the
    selection card — so in 7d they all clear the weekly-average bracket band
    together instead of the card sitting on top of the brackets. `weekBracketAreaHeight`
    is already 0 outside 7d, so this collapses to the 8px every other tracker
    modal uses.
  */
  const plotTopPx = weekBracketAreaHeight + 8;

  const chartHeight = useMemo(
    () =>
      graphViewportHeight > 0
        ? Math.max(
            graphViewportHeight -
              TIMELINE_TRACK_HEIGHT -
              24 -
              weekBracketAreaHeight,
            100
          )
        : 200,
    [graphViewportHeight, weekBracketAreaHeight]
  );

  // --- Global chart data (used for Y-axis in all modes) ---
  const globalChartData = useMemo(() => {
    if (viewMode === '12m') {
      const values = filledMonthGroups
        .filter((m) => !m.isEmpty && m.avg != null)
        .map((m) => m.avg!);
      return values.length ? computeChartData(values, resolvedStepGoal) : null;
    }
    if (!sortedEntries.length) return null;
    return computeChartData(
      sortedEntries.map((e) => e.steps || 0),
      resolvedStepGoal
    );
  }, [viewMode, sortedEntries, filledMonthGroups, resolvedStepGoal]);

  // Chart data used for Y-axis display — always global for smooth continuous scrolling
  const effectiveChartData = globalChartData;

  // 7d continuous: all bars
  const allBars7d = useMemo((): StepBar[] => {
    if (viewMode !== '7d' || !sortedEntries.length || !globalChartData)
      return [];
    const { days } = timeline7d;
    const STEP = chartWidth / 7;
    const PAD = STEP / 2;
    return days.map((slot, i) => {
      const x = PAD + i * STEP;
      const steps = slot.entry?.steps || 0;
      const norm =
        globalChartData.range > 0 ? steps / globalChartData.range : 0;
      const bounded = Math.min(Math.max(norm, 0), 1);
      const barHeight = bounded * chartHeight;
      const y = chartHeight - barHeight;
      return {
        date: slot.date,
        steps,
        source: slot.entry?.source,
        x,
        y,
        height: barHeight,
        hasEntry: !!slot.entry,
        isPadding: slot.isPadding,
      };
    });
  }, [
    viewMode,
    sortedEntries,
    globalChartData,
    chartWidth,
    chartHeight,
    timeline7d,
  ]);

  // 30d continuous: all bars in global coordinate space
  const allBars30d = useMemo((): StepBar[] => {
    if (viewMode !== '30d' || !sortedEntries.length || !globalChartData)
      return [];
    const { days } = timeline30d;
    const STEP = chartWidth / 30;
    const PAD = STEP / 2;
    return days
      .map((slot, i) => {
        if (!slot.entry) return null;
        const x = PAD + i * STEP;
        const steps = slot.entry.steps || 0;
        const norm =
          globalChartData.range > 0 ? steps / globalChartData.range : 0;
        const bounded = Math.min(Math.max(norm, 0), 1);
        const barHeight = bounded * chartHeight;
        const y = chartHeight - barHeight;
        return {
          date: slot.date,
          steps,
          source: slot.entry.source,
          x,
          y,
          height: barHeight,
        };
      })
      .filter(Boolean) as StepBar[];
  }, [
    viewMode,
    sortedEntries,
    globalChartData,
    chartWidth,
    chartHeight,
    timeline30d,
  ]);

  // 12m continuous: all bars in global coordinate space
  const allBars12m = useMemo((): StepBar[] => {
    if (viewMode !== '12m' || !filledMonthGroups.length || !globalChartData)
      return [];
    const { months } = timeline12m;
    const STEP = chartWidth / 12;
    const PAD = STEP / 2;
    return months.map((m, i) => {
      const x = PAD + i * STEP;
      if (m.isEmpty || m.avg == null) {
        return {
          date: m.key,
          steps: 0,
          x,
          y: chartHeight,
          height: 0,
          label: m.label,
          isEmpty: true,
        };
      }
      const norm =
        globalChartData.range > 0 ? m.avg / globalChartData.range : 0;
      const bounded = Math.min(Math.max(norm, 0), 1);
      const barHeight = bounded * chartHeight;
      const y = chartHeight - barHeight;
      return {
        date: m.key,
        steps: m.avg,
        x,
        y,
        height: barHeight,
        label: m.label,
        entryCount: m.entries.length,
      };
    });
  }, [
    viewMode,
    filledMonthGroups,
    globalChartData,
    chartWidth,
    chartHeight,
    timeline12m,
  ]);

  // Y ticks
  const yTicks = useMemo(() => {
    if (!effectiveChartData) return [];
    const steps = Math.max(Y_TICK_COUNT - 1, 1);
    return Array.from(
      { length: Y_TICK_COUNT },
      (_, i) =>
        effectiveChartData.maxSteps - (effectiveChartData.range / steps) * i
    );
  }, [effectiveChartData]);

  const yTickPositions = useMemo(() => {
    if (!effectiveChartData || chartHeight <= 0) return [];
    return yTicks.map((val, index) => {
      const norm =
        effectiveChartData.range > 0 ? val / effectiveChartData.range : 0;
      const bounded = Math.min(Math.max(norm, 0), 1);
      const y = (1 - bounded) * chartHeight;
      const isTop = index === 0;
      const isBottom = index === yTicks.length - 1;
      const lineY = isTop ? 0 : isBottom ? chartHeight : y;
      return { value: val, index, lineY };
    });
  }, [effectiveChartData, chartHeight, yTicks]);

  // Goal line position on y-axis
  const goalLineY = useMemo(() => {
    if (!effectiveChartData || !resolvedStepGoal) return null;
    const norm =
      effectiveChartData.range > 0
        ? resolvedStepGoal / effectiveChartData.range
        : 0;
    const bounded = Math.min(Math.max(norm, 0), 1);
    return (1 - bounded) * chartHeight;
  }, [effectiveChartData, chartHeight, resolvedStepGoal]);

  // Current steps tick on y-axis
  const latestSteps = sortedEntries.length
    ? sortedEntries[sortedEntries.length - 1].steps
    : 0;
  const currentStepsValue = todaySteps ?? latestSteps;

  const currentStepsTick = useMemo(() => {
    if (
      !effectiveChartData ||
      !Number.isFinite(currentStepsValue) ||
      currentStepsValue <= 0
    )
      return null;
    const norm =
      effectiveChartData.range > 0
        ? currentStepsValue / effectiveChartData.range
        : 0;
    const bounded = Math.min(Math.max(norm, 0), 1);
    const y = (1 - bounded) * chartHeight;
    return { yPx: y, steps: currentStepsValue };
  }, [effectiveChartData, chartHeight, currentStepsValue]);

  // Week brackets for 7d mode
  const weekBrackets = useMemo(() => {
    if (viewMode !== '7d' || !weekBracketGroups.length) return [];

    const STEP = chartWidth / 7;
    const PAD = STEP / 2;

    return weekBracketGroups.map((group) => ({
      startX: PAD + group.startSlotIndex * STEP,
      endX: PAD + group.endSlotIndex * STEP,
      avgSteps: group.avgSteps,
      entryCount: group.entryCount,
      isCurrentWeek: group.isCurrentWeek,
    }));
  }, [viewMode, weekBracketGroups, chartWidth]);

  // Entries map for the selection card (and tap targets)
  const entriesMap = useMemo(() => {
    const map: Record<string, StepEntry> = {};
    sortedEntries.forEach((entry) => {
      map[entry.date] = entry;
    });
    return map;
  }, [sortedEntries]);

  // Months map for 12m selection
  const monthsMap = useMemo(() => {
    const map: Record<string, MonthSlot<StepEntry>> = {};
    filledMonthGroups.forEach((m) => {
      map[m.key] = m;
    });
    return map;
  }, [filledMonthGroups]);

  // --- Latest data for header ---
  const latestDate = sortedEntries.length
    ? sortedEntries[sortedEntries.length - 1].date
    : null;

  const currentStepsDisplay =
    currentStepsValue > 0 ? currentStepsValue.toLocaleString() : '\u2014';

  const todayStepDetails = useMemo(() => {
    if (!currentStepsValue || !weight || !height) {
      return { distanceKm: 0, calories: 0, floors: 0 };
    }
    const todayKey = getTodayDateKey();
    const todayEntry = entriesMap[todayKey] ?? null;
    const latestEntry = sortedEntries.length
      ? sortedEntries[sortedEntries.length - 1]
      : null;

    if (todaySteps != null) {
      const resolvedFlights =
        todayFlightsClimbed ?? todayEntry?.flightsClimbed ?? null;
      const details = resolveStepDetailsForDay({
        steps: todaySteps,
        stepMetrics: {
          distanceMeters:
            todayDistanceMeters ?? todayEntry?.distanceMeters ?? null,
          flightsClimbed: resolvedFlights,
        },
        dateKey: todayKey,
        userData: store.userData,
        cardioTypes: store.cardioTypes,
      });
      return {
        ...details,
        floors:
          Number(resolvedFlights) > 0 ? Math.round(Number(resolvedFlights)) : 0,
      };
    }

    const details = resolveStepDetailsForDay({
      steps: currentStepsValue,
      stepEntry: latestEntry,
      dateKey: latestEntry?.date ?? todayKey,
      userData: store.userData,
      cardioTypes: store.cardioTypes,
    });
    const latestFlights = Number(latestEntry?.flightsClimbed);
    return {
      ...details,
      floors:
        Number.isFinite(latestFlights) && latestFlights > 0
          ? Math.round(latestFlights)
          : 0,
    };
  }, [
    currentStepsValue,
    weight,
    height,
    entriesMap,
    sortedEntries,
    todaySteps,
    todayDistanceMeters,
    todayFlightsClimbed,
    store.userData,
    store.cardioTypes,
  ]);

  // Per-window dynamic stat for 30d and 12m
  const pageAverage = useMemo(() => {
    if (viewMode === '30d') {
      const { days } = timeline30d;
      if (!days.length) return null;
      const startIdx = Math.max(
        0,
        Math.min(
          settledPageIndex >= 0 ? settledPageIndex : days.length - 30,
          days.length - 30
        )
      );
      const windowDays = days.slice(startIdx, startIdx + 30);
      const vals = windowDays
        .filter((d) => d.entry)
        .map((d) => d.entry!.steps || 0);
      if (!vals.length) return null;
      return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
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
      const vals = windowMonths.filter((m) => m.avg != null).map((m) => m.avg!);
      if (!vals.length) return null;
      return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
    return null;
  }, [viewMode, timeline30d, timeline12m, settledPageIndex]);

  const pageTimeframeRange = useMemo(() => {
    if (viewMode === '30d') {
      const { days } = timeline30d;
      if (!days.length) return '';
      const startIdx = Math.max(
        0,
        Math.min(
          settledPageIndex >= 0 ? settledPageIndex : days.length - 30,
          days.length - 30
        )
      );
      const windowDays = days.slice(startIdx, startIdx + 30);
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
      const firstMonth = windowMonths[0];
      const lastMonth = windowMonths[windowMonths.length - 1];
      if (!firstMonth || !lastMonth) return '';
      return `${formatShortDate(firstMonth.key + '-01')} - ${formatShortDate(lastMonth.key + '-28')}`;
    }
    return '';
  }, [viewMode, timeline30d, timeline12m, settledPageIndex]);

  // Aggregated distance, floors & calories for 30d/12m windows
  const pageStepDetails = useMemo(() => {
    if (!weight || !height)
      return { distanceKm: 0, calories: 0, totalSteps: 0, totalFloors: 0 };
    let allEntries: StepEntry[] = [];
    if (viewMode === '30d') {
      const { days } = timeline30d;
      if (!days.length)
        return { distanceKm: 0, calories: 0, totalSteps: 0, totalFloors: 0 };
      const startIdx = Math.max(
        0,
        Math.min(
          settledPageIndex >= 0 ? settledPageIndex : days.length - 30,
          days.length - 30
        )
      );
      const windowDays = days.slice(startIdx, startIdx + 30);
      allEntries = windowDays.filter((d) => d.entry).map((d) => d.entry!);
    } else if (viewMode === '12m') {
      const { months } = timeline12m;
      if (!months.length)
        return { distanceKm: 0, calories: 0, totalSteps: 0, totalFloors: 0 };
      const startIdx = Math.max(
        0,
        Math.min(
          settledPageIndex >= 0 ? settledPageIndex : months.length - 12,
          months.length - 12
        )
      );
      const windowMonths = months.slice(startIdx, startIdx + 12);
      allEntries = windowMonths.flatMap((m) => m.entries || []);
    }
    let totalSteps = 0;
    let totalDistance = 0;
    let totalCalories = 0;
    let totalFloors = 0;
    for (const e of allEntries) {
      const steps = e.steps || 0;
      totalSteps += steps;
      const entryFloors = Number(e.flightsClimbed);
      if (Number.isFinite(entryFloors) && entryFloors > 0) {
        totalFloors += Math.round(entryFloors);
      }
      const details = resolveStepDetailsForDay({
        stepEntry: e,
        dateKey: e.date,
        userData: store.userData,
        cardioTypes: store.cardioTypes,
      });
      totalDistance += details.distanceKm;
      totalCalories += details.calories;
    }
    return {
      distanceKm: totalDistance,
      calories: totalCalories,
      totalSteps,
      totalFloors,
    };
  }, [
    viewMode,
    timeline30d,
    timeline12m,
    settledPageIndex,
    weight,
    height,
    store.userData,
    store.cardioTypes,
  ]);

  // --- Selected slot (drives the selection card + the chart guide line) ---
  const isMonthSelection = viewMode === '12m';

  const selectedBar = useMemo(() => {
    if (!selectedDate) return null;
    if (viewMode === '7d') {
      return allBars7d.find((b) => b.date === selectedDate) ?? null;
    }
    if (viewMode === '30d') {
      return allBars30d.find((b) => b.date === selectedDate) ?? null;
    }
    if (viewMode === '12m') {
      return allBars12m.find((b) => b.date === selectedDate) ?? null;
    }
    return null;
  }, [selectedDate, viewMode, allBars7d, allBars30d, allBars12m]);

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

  // Empty slots carry no step data, so they are not selectable — and the tap is
  // deliberately NOT stopped, so it bubbles to the graph container's dismiss
  // handler: tapping a gap in the plot closes the card, it never dead-ends.
  const handleDateClick = useCallback(
    (date: string, event?: MouseEvent) => {
      if (!date) return;
      const hasData = isMonthSelection
        ? (monthsMap[date]?.entries?.length ?? 0) > 0
        : Boolean(entriesMap[date]);
      if (!hasData) return;
      event?.stopPropagation();
      setSelectedDate((current) => (current === date ? null : date));
    },
    [isMonthSelection, monthsMap, entriesMap]
  );

  const handleLabelClick = handleDateClick;

  // --- Selection card content (retained date keeps the card from blanking) ---
  const panelEntry =
    !isMonthSelection && panelDate ? (entriesMap[panelDate] ?? null) : null;
  const panelMonth =
    isMonthSelection && panelDate ? (monthsMap[panelDate] ?? null) : null;
  const isCardOpen = Boolean(selectedDate) && Boolean(selectedBar);
  const panelStepsCount = isMonthSelection
    ? (panelMonth?.entries ?? []).reduce((sum, e) => sum + (e.steps || 0), 0)
    : (panelEntry?.steps ?? 0);
  const panelStepDetails = useMemo(() => {
    if (!weight || !height || panelStepsCount <= 0) {
      return null;
    }
    if (isMonthSelection) {
      let totalDistance = 0;
      let totalCalories = 0;
      let totalFloors = 0;
      for (const e of panelMonth?.entries ?? []) {
        const entryFloors = Number(e.flightsClimbed);
        if (Number.isFinite(entryFloors) && entryFloors > 0) {
          totalFloors += Math.round(entryFloors);
        }
        const details = resolveStepDetailsForDay({
          stepEntry: e,
          dateKey: e.date,
          userData: store.userData,
          cardioTypes: store.cardioTypes,
        });
        totalDistance += details.distanceKm;
        totalCalories += details.calories;
      }
      return {
        distanceKm: totalDistance,
        calories: totalCalories,
        floors: totalFloors,
      };
    }
    const details = resolveStepDetailsForDay({
      stepEntry: panelEntry,
      steps: panelStepsCount,
      dateKey: panelEntry?.date ?? panelDate,
      userData: store.userData,
      cardioTypes: store.cardioTypes,
    });
    const entryFloors = Number(panelEntry?.flightsClimbed);
    return {
      ...details,
      floors:
        Number.isFinite(entryFloors) && entryFloors > 0
          ? Math.round(entryFloors)
          : 0,
    };
  }, [
    weight,
    height,
    panelStepsCount,
    isMonthSelection,
    panelMonth,
    panelEntry,
    panelDate,
    store.userData,
    store.cardioTypes,
  ]);

  const graphAnimationClass =
    graphAnimationPhase === 'enter'
      ? 'tracker-graph-enter'
      : graphAnimationPhase === 'switch'
        ? 'tracker-graph-switch'
        : '';

  // --- Render goal line ---
  const renderGoalLine = (width: number, yGoal: number | null) => {
    if (yGoal == null) return null;
    return (
      <g>
        <line
          x1="0"
          y1={yGoal}
          x2={width}
          y2={yGoal}
          stroke="rgb(var(--accent-green) / 0.5)"
          strokeWidth="1.5"
          strokeDasharray="6 4"
        />
      </g>
    );
  };

  // --- Render bar helper ---
  const renderBar = (
    bar: StepBar,
    barW: number,
    barR: number,
    onClickDate: (date: string, event?: MouseEvent) => void,
    isSelected: boolean
  ) => {
    const barColor = getBarColor(bar.steps, resolvedStepGoal);
    return (
      <g
        key={bar.date}
        onClick={(e) => onClickDate(bar.date, e)}
        className="cursor-pointer"
      >
        {/* Selection guide line — ties the tapped bar to the top-centre
            selection card. Drawn in chart coordinates (x = the bar's own x),
            so panning and resizing can never make it drift off its bar. */}
        {isSelected && (
          <line
            x1={bar.x}
            y1={0}
            x2={bar.x}
            y2={chartHeight}
            stroke="rgb(var(--accent-blue) / 0.45)"
            strokeWidth={1.5}
            strokeDasharray="3 4"
            pointerEvents="none"
          />
        )}
        <rect
          x={bar.x - barW}
          y={0}
          width={barW * 2}
          height={chartHeight}
          fill="transparent"
        />
        {bar.steps > 0 && (
          <rect
            x={bar.x - barW / 2}
            y={bar.y}
            width={barW}
            height={Math.max(bar.height, 2)}
            rx={barR}
            ry={barR}
            fill={barColor}
            className={`transition-opacity tracker-bar-animated ${isSelected ? 'opacity-100' : 'md:hover:opacity-90'}`}
          />
        )}
        {isSelected && bar.steps > 0 && (
          <rect
            x={bar.x - barW / 2 - 2}
            y={bar.y - 2}
            width={barW + 4}
            height={Math.max(bar.height, 2) + 4}
            rx={barR + 1}
            ry={barR + 1}
            fill="none"
            stroke="rgb(var(--accent-blue) / 1)"
            strokeWidth="2"
          />
        )}
      </g>
    );
  };

  // --- Render continuous bar chart (shared helper for 30d / 12m) ---
  const renderContinuousBarChart = (
    bars: StepBar[],
    timeline: ReactNode[],
    windowSize: number,
    barW: number,
    barR: number
  ) => {
    const STEP = chartWidth / windowSize;
    const totalSlots = timeline.length;
    const totalWidth = totalSlots * STEP;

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
            {renderGoalLine(totalWidth, goalLineY)}
            {bars.map((bar) =>
              renderBar(
                bar,
                barW,
                barR,
                handleDateClick,
                selectedDate === bar.date
              )
            )}
          </svg>
        </div>

        {/* Per-slot snap targets + timeline labels */}
        <div className="flex h-full">{timeline.map((slot) => slot)}</div>
      </div>
    );
  };

  // Memoized timeline label strips so selection taps or scroll settles never
  // rebuild hundreds of timeline DOM nodes.
  const timelineSlots30d = useMemo(() => {
    if (viewMode !== '30d' || !timeline30d.days.length) return [];
    const STEP = chartWidth / 30;
    const firstRenderedDateByYear = new Map<string, string>();
    timeline30d.days.forEach((slot, index) => {
      if (index % 5 !== 0) return;
      const yearKey = slot.date?.slice?.(0, 4);
      if (yearKey && !firstRenderedDateByYear.has(yearKey)) {
        firstRenderedDateByYear.set(yearKey, slot.date);
      }
    });
    return timeline30d.days.map((s, i) => {
      const showLabel = i % 5 === 0;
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
          style={{ width: `${STEP}px`, scrollSnapAlign: 'start' }}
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
  }, [chartWidth, handleLabelClick, latestDate, timeline30d.days, viewMode]);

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
    return timeline7d.days.map((s) => {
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
  }, [chartWidth, handleLabelClick, latestDate, timeline7d.days, viewMode]);

  // --- Render 30d continuous chart ---
  const render30dContinuous = () => {
    if (!globalChartData || !allBars30d.length) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <Footprints size={48} className="text-muted mx-auto mb-3" />
            <p className="text-muted text-lg">No step data yet</p>
          </div>
        </div>
      );
    }

    return renderContinuousBarChart(
      allBars30d,
      timelineSlots30d,
      30,
      BAR_WIDTH_30D,
      BAR_RADIUS_30D
    );
  };

  // --- Render 12m continuous chart ---
  const render12mContinuous = () => {
    if (!globalChartData || !allBars12m.length) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <Footprints size={48} className="text-muted mx-auto mb-3" />
            <p className="text-muted text-lg">No step data yet</p>
          </div>
        </div>
      );
    }

    return renderContinuousBarChart(
      allBars12m,
      timelineSlots12m,
      12,
      BAR_WIDTH_12M,
      BAR_RADIUS_12M
    );
  };

  // --- Render 7d continuous chart ---
  const render7dContinuous = () => {
    if (!globalChartData || !allBars7d.length) {
      return (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-muted text-lg">No step data yet.</p>
        </div>
      );
    }

    const STEP = chartWidth / 7;
    const totalSlots = timeline7d.totalSlots;
    const totalWidth = totalSlots * STEP;
    return (
      <div
        style={{
          width: `${totalWidth}px`,
          height: '100%',
          position: 'relative',
        }}
      >
        {/* Week Brackets */}
        {weekBrackets.length > 0 && (
          <div
            className="absolute left-0 right-0 pointer-events-none"
            style={{
              height: WEEK_BRACKET_HEIGHT,
              top: WEEK_BRACKET_TOP_PADDING,
              width: `${totalWidth}px`,
            }}
          >
            <svg
              width={totalWidth}
              height={WEEK_BRACKET_HEIGHT}
              viewBox={`0 0 ${totalWidth} ${WEEK_BRACKET_HEIGHT}`}
              preserveAspectRatio="none"
            >
              {weekBrackets.map((bracket, idx) => {
                const bracketWidth = bracket.endX - bracket.startX;
                const midX = bracket.startX + bracketWidth / 2;
                const legHeight = 8;
                const textY = 12;
                const lineY = WEEK_BRACKET_HEIGHT - 6;
                const meetsGoal =
                  resolvedStepGoal > 0 && bracket.avgSteps >= resolvedStepGoal;
                const bracketStroke = meetsGoal
                  ? 'rgb(var(--accent-green) / 1)'
                  : 'rgb(var(--border) / 1)';

                return (
                  <g key={idx}>
                    {/* Left leg */}
                    <line
                      x1={bracket.startX}
                      y1={lineY}
                      x2={bracket.startX}
                      y2={lineY - legHeight}
                      stroke={bracketStroke}
                      strokeWidth="1.5"
                    />
                    {/* Right leg */}
                    <line
                      x1={bracket.endX}
                      y1={lineY}
                      x2={bracket.endX}
                      y2={lineY - legHeight}
                      stroke={bracketStroke}
                      strokeWidth="1.5"
                    />
                    {/* Horizontal line - left half */}
                    <line
                      x1={bracket.startX}
                      y1={lineY - legHeight}
                      x2={midX - 28}
                      y2={lineY - legHeight}
                      stroke={bracketStroke}
                      strokeWidth="1.5"
                    />
                    {/* Horizontal line - right half */}
                    <line
                      x1={midX + 28}
                      y1={lineY - legHeight}
                      x2={bracket.endX}
                      y2={lineY - legHeight}
                      stroke={bracketStroke}
                      strokeWidth="1.5"
                    />
                    {/* Average text */}
                    <text
                      x={midX}
                      y={textY}
                      textAnchor="middle"
                      className={`text-[10px] font-semibold ${
                        meetsGoal
                          ? 'fill-[rgb(var(--accent-green)/1)]'
                          : 'fill-[rgb(var(--muted)/1)]'
                      }`}
                    >
                      {formatStepCount(bracket.avgSteps)}
                    </text>
                    <text
                      x={midX}
                      y={textY + 11}
                      textAnchor="middle"
                      className={`text-[8px] ${
                        meetsGoal
                          ? 'fill-[rgb(var(--accent-green)/0.7)]'
                          : 'fill-[rgb(var(--muted)/0.7)]'
                      }`}
                    >
                      avg
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
        <div
          className="absolute left-0"
          style={{
            top: `${plotTopPx}px`,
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
            {renderGoalLine(totalWidth, goalLineY)}
            {allBars7d.map((bar) =>
              renderBar(
                bar,
                BAR_WIDTH,
                BAR_RADIUS,
                handleDateClick,
                selectedDate === bar.date
              )
            )}
          </svg>
        </div>
        <div className="flex h-full">{timelineSlots7d}</div>
      </div>
    );
  };

  const viewModeIndex = viewMode === '7d' ? 0 : viewMode === '30d' ? 1 : 2;

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        fullHeight
        overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch! z-1000"
        contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] z-1001 modal-content-fullscreen"
      >
        {/* Header bar */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <FullscreenBackButton onClick={() => onClose?.()} />
            <h3 className="text-foreground font-bold text-xl leading-tight truncate">
              Step Tracker
            </h3>
          </div>
          <FullscreenHeaderActionPill isGroup ariaLabel="Step tracker actions">
            <FullscreenHeaderActionButton
              icon={Target}
              label="Set Goal"
              position="first"
              onClick={() => onSetGoal?.()}
              ariaLabel="Set step goal"
              title="Set step goal"
            />
            <FullscreenHeaderActionDivider />
            <FullscreenHeaderActionButton
              icon={Info}
              label="Info"
              position="last"
              onClick={() => onOpenStepsInfo?.()}
              ariaLabel="About step calories"
              title="About step calories"
            />
          </FullscreenHeaderActionPill>
        </div>

        {/* Main content area */}
        <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
          {/* View mode toggle */}
          <div className="px-4 pt-3 pb-1 shrink-0">
            <div className="relative flex items-center gap-2 p-1 bg-surface-highlight rounded-lg">
              <div
                className="absolute inset-y-1 rounded-md shadow-md bg-accent-blue"
                style={{
                  left: 'var(--spacing)',
                  width: 'calc((100% - var(--spacing) * 6) / 3)',
                  transform: `translate3d(calc(${viewModeIndex * 100}% + var(--spacing) * ${viewModeIndex * 2}), 0, 0)`,
                  transition: 'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1)',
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
            className={`px-4 pt-3 pb-3 grid gap-3 shrink-0 ${
              viewMode === '7d' ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-2'
            }`}
          >
            {viewMode === '7d' ? (
              <>
                {/* Today's Steps */}
                <div>
                  <p className="text-muted text-xs uppercase tracking-wide mb-1">
                    {todaySteps != null ? "Today's Steps" : 'Latest'}
                  </p>
                  <p className="text-foreground text-2xl font-bold flex items-baseline flex-wrap gap-x-1.5">
                    <span>{currentStepsDisplay}</span>
                    {todayStepDetails.floors > 0 && (
                      <span className="text-muted text-base font-medium inline-flex items-baseline gap-1.5">
                        <span aria-hidden="true">·</span>
                        <span>
                          {todayStepDetails.floors.toLocaleString()}{' '}
                          {todayStepDetails.floors === 1 ? 'floor' : 'floors'}
                        </span>
                      </span>
                    )}
                  </p>
                  <p className="text-muted text-[11px] mt-1">
                    {todaySteps != null
                      ? formatPanelDate(getTodayDateKey())
                      : latestDate
                        ? formatPanelDate(latestDate)
                        : 'steps'}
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
                        {avg7 != null ? formatStepCount(avg7) : '\u2014'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-muted text-[11px]">14d</span>
                      <span className="text-foreground text-sm font-semibold">
                        {avg14 != null ? formatStepCount(avg14) : '\u2014'}
                      </span>
                    </div>
                  </div>
                </div>
                {/* Goal Progress */}
                <div>
                  <p className="text-muted text-xs uppercase tracking-wide mb-1">
                    Goal Progress
                  </p>
                  <p
                    className={`text-2xl font-bold ${
                      currentStepsValue >= resolvedStepGoal
                        ? 'text-accent-green'
                        : 'text-accent-blue'
                    }`}
                  >
                    {resolvedStepGoal > 0
                      ? `${Math.round((currentStepsValue / resolvedStepGoal) * 100)}%`
                      : '\u2014'}
                  </p>
                  <p
                    className={`text-[11px] mt-1 ${
                      currentStepsValue >= resolvedStepGoal
                        ? 'text-accent-green'
                        : 'text-muted'
                    }`}
                  >
                    {currentStepsValue >= resolvedStepGoal
                      ? `${(currentStepsValue - resolvedStepGoal).toLocaleString()} over`
                      : `${Math.max(0, resolvedStepGoal - currentStepsValue).toLocaleString()} left`}
                  </p>
                </div>
                {/* Distance & Calories */}
                <div>
                  <p className="text-muted text-xs uppercase tracking-wide mb-1">
                    Distance & Calories
                  </p>
                  <p className="text-foreground text-2xl font-bold">
                    {todayStepDetails.distanceKm > 0
                      ? units.distance.format(todayStepDetails.distanceKm)
                      : '\u2014'}
                  </p>
                  <p className="text-muted text-[11px] mt-1">
                    {todayStepDetails.calories > 0
                      ? `${units.energy.value(todayStepDetails.calories, { grouping: false })} ${units.energy.shortUnit} burned`
                      : 'from steps'}
                  </p>
                </div>
              </>
            ) : (
              <>
                {/* Period Average */}
                <div>
                  <p className="text-muted text-xs uppercase tracking-wide mb-1">
                    {viewMode === '30d' ? '30-Day Avg' : '12-Month Avg'}
                  </p>
                  <p
                    className={`text-2xl font-bold ${
                      pageAverage != null && pageAverage >= resolvedStepGoal
                        ? 'text-accent-green'
                        : 'text-foreground'
                    }`}
                  >
                    {pageAverage != null
                      ? formatStepCount(pageAverage)
                      : '\u2014'}
                  </p>
                  <p className="text-muted text-[11px] mt-1">
                    {pageTimeframeRange ||
                      `Goal: ${formatStepCount(resolvedStepGoal)}/day`}
                  </p>
                </div>
                {/* Total Distance & Calories */}
                <div>
                  <p className="text-muted text-xs uppercase tracking-wide mb-1">
                    Total Distance & Calories
                  </p>
                  <p className="text-foreground text-2xl font-bold">
                    {pageStepDetails.distanceKm > 0
                      ? units.distance.format(pageStepDetails.distanceKm)
                      : '\u2014'}
                  </p>
                  <p className="text-muted text-[11px] mt-1">
                    {pageStepDetails.calories > 0
                      ? `${units.energy.value(pageStepDetails.calories, { grouping: false })} ${units.energy.unit}`
                      : 'from steps'}
                    {pageStepDetails.totalFloors > 0 &&
                      ` · ${pageStepDetails.totalFloors.toLocaleString()} ${pageStepDetails.totalFloors === 1 ? 'floor' : 'floors'}`}
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Separator */}
          <div className="border-b border-border shrink-0" />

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
                      <div className="text-center">
                        <Footprints
                          size={48}
                          className="text-muted mx-auto mb-3"
                        />
                        <p className="text-muted text-lg">No step data yet</p>
                        <p className="text-muted text-sm mt-1">
                          Connect Health Connect to start tracking
                        </p>
                      </div>
                    </div>
                  )}
                </div>
                <div className="pointer-events-none absolute right-0 -mr-1 top-0 h-full w-3 bg-linear-to-l from-surface/90 to-transparent" />
              </div>

              {/* Y-axis */}
              <div className="rounded-r-lg w-14 shrink-0 relative">
                <div
                  className="absolute inset-x-0 px-1"
                  style={{
                    top: `${plotTopPx}px`,
                    height: `${chartHeight}px`,
                  }}
                >
                  {effectiveChartData
                    ? yTickPositions.map(({ value, index, lineY }) => (
                        <div
                          key={`tick-${index}`}
                          className="absolute right-2 text-xs font-semibold text-foreground/70 tracking-tight text-right"
                          style={{
                            top: `${lineY}px`,
                            transform: 'translateY(-50%)',
                          }}
                        >
                          {formatStepCount(Math.round(value))}
                        </div>
                      ))
                    : null}
                  {/* Goal Y-axis label */}
                  {goalLineY != null && resolvedStepGoal > 0 && (
                    <div
                      className="absolute right-2 text-[11px] font-bold text-accent-green tracking-tight text-right"
                      style={{
                        top: `${goalLineY}px`,
                        transform: 'translateY(-50%)',
                      }}
                    >
                      {formatStepCount(resolvedStepGoal)}
                    </div>
                  )}
                  {currentStepsTick &&
                    (viewMode === '7d' || viewMode === '30d') && (
                      <div
                        className="absolute right-0.5 px-2.5 py-1 rounded-lg text-[12px] font-bold text-primary-foreground shadow-md flex items-center justify-center leading-none"
                        style={{
                          top: `${currentStepsTick.yPx}px`,
                          transform: 'translateY(-50%)',
                          backgroundColor: getBarColor(
                            currentStepsTick.steps,
                            resolvedStepGoal
                          ).replace('/ 1)', '/ 0.8)'),
                          borderColor: getBarColor(
                            currentStepsTick.steps,
                            resolvedStepGoal
                          ),
                          borderWidth: '1px',
                        }}
                      >
                        {formatStepCount(Math.round(currentStepsTick.steps))}
                      </div>
                    )}
                </div>
              </div>
            </div>

            {/* Selection card — one fixed slot aligned to the plot's top edge
                (`plotTopPx`), so in 7d it sits below the weekly-average bracket
                band instead of covering it, and inset 8px from the screen edges (so
                the strip never touches them) while still covering the y-axis column,
                whose own right gutter is that same 8px. The guide line drawn inside
                the chart is what ties the tapped bar to this card. Read-only: the
                step tracker has no edit/add flow, and dismissal is a tap on the
                graph or a swipe across the plot. */}
            <TrackerSelectionCard
              isOpen={isCardOpen}
              topPx={plotTopPx}
              ariaLabel={
                isMonthSelection ? 'Selected month steps' : 'Selected day steps'
              }
            >
              <p className="text-muted text-[11px] truncate">
                {isMonthSelection
                  ? formatMonthLabel(panelMonth)
                  : panelDate
                    ? formatPanelDate(panelDate)
                    : ''}
              </p>
              <div className="flex items-end justify-between gap-2 flex-wrap mt-0.5">
                <p className="text-foreground text-xl font-bold leading-tight flex items-baseline flex-wrap gap-x-1.5">
                  {isMonthSelection ? (
                    <span>
                      {panelMonth?.avg != null
                        ? `${formatStepCount(panelMonth.avg)} /day`
                        : 'No entries'}
                    </span>
                  ) : panelEntry ? (
                    <>
                      <span>{panelEntry.steps.toLocaleString()} steps</span>
                      {(panelStepDetails?.floors as number) > 0 && (
                        <span className="text-muted text-base font-medium inline-flex items-baseline gap-1.5">
                          <span aria-hidden="true">·</span>
                          <span>
                            {panelStepDetails!.floors.toLocaleString()}{' '}
                            {panelStepDetails!.floors === 1
                              ? 'floor'
                              : 'floors'}
                          </span>
                        </span>
                      )}
                    </>
                  ) : (
                    <span>No entry</span>
                  )}
                </p>
                <span className="flex items-center gap-2 flex-wrap pb-0.5">
                  {isMonthSelection && panelMonth?.avg != null && (
                    <TrackerCardMetric
                      label="Total"
                      value={`${panelStepsCount.toLocaleString()}`}
                    />
                  )}
                  {panelStepDetails && (
                    <>
                      <TrackerCardMetric
                        label="Distance"
                        value={units.distance.format(
                          panelStepDetails.distanceKm,
                          { digits: isMonthSelection ? 1 : 2 }
                        )}
                      />
                      {isMonthSelection && panelStepDetails.floors > 0 && (
                        <TrackerCardMetric
                          label="Floors"
                          value={panelStepDetails.floors.toLocaleString()}
                        />
                      )}
                      <TrackerCardMetric
                        label="Burned"
                        value={`${units.energy.value(panelStepDetails.calories, { grouping: false })} ${units.energy.unit}`}
                      />
                    </>
                  )}
                </span>
              </div>
            </TrackerSelectionCard>
          </div>
        </div>
      </ModalShell>
    </>
  );
};
