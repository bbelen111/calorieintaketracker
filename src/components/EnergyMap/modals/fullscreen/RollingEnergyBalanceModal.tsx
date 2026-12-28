import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Activity,
  BarChart3,
  TrendingDown,
  TrendingUp,
  Minus,
  HelpCircle,
  Info,
  X,
} from 'lucide-react';
import { shallow } from 'zustand/shallow';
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
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  toDateKeyUtc,
  getTodayDateKey,
  normalizeDateKey,
} from '../../../../utils/data/dateKeys.ts';
import {
  calculateRollingEnergyBalance,
  getDailyBalanceKind,
  ROLLING_BALANCE_WINDOWS,
  DEFAULT_ROLLING_BALANCE_WINDOW_DAYS,
  MAINTENANCE_EPSILON,
} from '../../../../utils/calculations/rollingEnergyBalance.ts';
import { hasLoggedFood } from '../../../../utils/calculations/dailySnapshots.ts';
import {
  clampCustomTdeeModifierPercent,
  formatCustomTdeeModifierPercent,
} from '../../../../utils/calculations/customTdeeModifier.ts';
import {
  calculateWeightTrend,
  formatDateLabel,
} from '../../../../utils/measurements/weight.ts';
import { sortBodyFatEntries } from '../../../../utils/measurements/bodyFat.ts';
import { formatWeeklyRate } from '../../../../utils/visuals/trackerHelpers.tsx';
import { useUnits } from '../../../../hooks/useUnits.ts';
import type { MouseEvent, ReactNode } from 'react';
import type { DailySnapshot } from '../../../../types/snapshots.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';
import type { TimeoutHandle } from './trackerTypes.ts';

type EnergyUnits = UnitFormatter['energy'];
type BalanceKind = ReturnType<typeof getDailyBalanceKind>;

interface BalanceDay {
  date: string;
  tdee: number;
  intake: number;
  /** Display sign: intake minus TDEE, so positive = surplus. */
  balance: number;
  customTdeeModifierPercent: number;
}

interface BalanceSlot {
  date: string;
  day: BalanceDay | null;
  isPadding: boolean;
}

interface BalanceBar extends Omit<BalanceDay, 'tdee' | 'intake'> {
  x: number;
  y: number;
  height: number;
  hasData: boolean;
  isPadding: boolean;
  kind: BalanceKind;
  tdee: number | null;
  intake: number | null;
}

interface RollingEnergyBalanceModalProps extends ModalBaseProps {
  onOpenInfo: () => void;
  /** A pinned range, set when arriving from another analysis view. */
  analysisContext?: {
    origin: string;
    rangeStart: string;
    rangeEnd: string;
  } | null;
  onDismissAnalysisContext?: () => void;
  onOpenThermogenesis?: () => void;
  onOpenWeightTracker?: () => void;
}

const WINDOW_LABELS: Record<number, string> = {
  3: '3D',
  7: '7D',
  14: '14D',
  28: '28D',
};

// Fixed bar sizing per window (mirrors StepTracker's per-mode bar dims).
const BAR_WIDTH_BY_WINDOW: Record<number, number> = {
  3: 40,
  7: 24,
  14: 14,
  28: 8,
};
const BAR_RADIUS_BY_WINDOW: Record<number, number> = {
  3: 10,
  7: 6,
  14: 4,
  28: 2,
};

const KIND_META: Record<
  BalanceKind,
  { label: string; textClass: string; fill: string }
> = {
  deficit: {
    label: 'Deficit',
    textClass: 'text-accent-red',
    fill: 'rgb(var(--accent-red))',
  },
  surplus: {
    label: 'Surplus',
    textClass: 'text-accent-green',
    fill: 'rgb(var(--accent-green))',
  },
  maintenance: {
    label: 'Maintenance',
    textClass: 'text-accent-slate',
    fill: 'rgb(var(--accent-slate))',
  },
};

const TIMELINE_TRACK_HEIGHT = 36;
const Y_TICK_COUNT = 5;
const SCROLL_SETTLE_DELAY_MS = 140;
const GRAPH_SWITCH_DURATION_MS = 180;
/**
 * Max span (inclusive calendar days) for a pinned cross-navigation analysis
 * range. The Smart thermogenesis signal is exactly 28 calendar days; ranges
 * outside 1..28 are ignored so the modal falls back to the ordinary ledger.
 */
const SMART_ANALYSIS_MAX_SPAN_DAYS = 28;

// ---------------------------------------------------------------------------
// Formatting + date helpers (tracker-modal conventions)
// ---------------------------------------------------------------------------

/**
 * Display-sign convention for rolling energy balance. The canonical calc in
 * rollingEnergyBalance.ts keeps balance = tdee - intake (positive = deficit) and
 * that is what the unit tests assert; this render layer only is sign-flipped so a
 * deficit reads negative and deficit bars hang downward (surplus positive, up).
 * Negated at getBalanceForSnapshot/avgValue and the header Stats (data.* is the
 * core positive=deficit stream); colour classified via getDailyBalanceKind(-b);
 * bar growth + transformOrigin branches swapped. goalDailyBalanceTarget and the
 * expected/variance comparison keep using positive=deficit internally.
 */
const formatSignedKcal = (value: unknown, energy: EnergyUnits) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '\u2014';
  return energy.format(numeric, { signed: true });
};

const formatKcal = (value: unknown, energy: EnergyUnits) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '\u2014';
  return energy.format(numeric);
};

/** Deficit-positive to the surplus-positive sign shown; `null` stays unknown. */
const negate = (value: number | null) => (value === null ? null : -value);

const formatAverage = (
  value: number | null | undefined,
  energy: EnergyUnits
) => {
  if (value == null || !Number.isFinite(Number(value))) return '\u2014';
  const numeric = energy.toNumber(value) ?? value;
  const sign = numeric > 0 ? '+' : '';
  return `${sign}${numeric.toFixed(1)} ${energy.unit}/day`;
};

const formatEstimateWeight = (
  kg: number | null | undefined,
  bodyWeight: UnitFormatter['bodyWeight']
) => {
  if (kg == null || !Number.isFinite(Number(kg))) return '\u2014';
  const numeric = Number(kg);
  const sign = numeric > 0 ? '+' : numeric < 0 ? '-' : '+';
  return `${sign}${bodyWeight.formatAmount(numeric, { digits: 2 })}`;
};

const formatEstimatePercent = (value: number | null | undefined) => {
  if (value == null || !Number.isFinite(Number(value))) return '\u2014';
  const numeric = Number(value);
  const sign = numeric > 0 ? '+' : numeric < 0 ? '-' : '+';
  return `${sign}${Math.abs(numeric).toFixed(1)}%`;
};

// Compact signed value for axis labels (units implied by the modal context).
const formatAxisKcal = (value: unknown, energy: EnergyUnits) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '\u2014';
  return energy.value(numeric, { signed: true });
};

const RANGE_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const formatTimelineLabel = (dateStr: string | null | undefined) => {
  if (!dateStr || dateStr.length < 10) return '';
  return `${Number(dateStr.slice(5, 7))}/${Number(dateStr.slice(8, 10))}`;
};

// Compact range label for the pinned Smart-signal chip ("Jul 26 – Aug 22").
const formatRangeLabel = (startKey: string, endKey: string) => {
  const start = new Date(`${startKey}T00:00:00Z`);
  const end = new Date(`${endKey}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return '';
  }
  const startLabel = RANGE_DATE_FORMATTER.format(start);
  const endLabel = RANGE_DATE_FORMATTER.format(end);
  return startLabel === endLabel ? startLabel : `${startLabel} – ${endLabel}`;
};

const isFirstDayOfYear = (dateStr: string) => dateStr.slice(5) === '01-01';

const addDays = (dateStr: string, delta: number) => {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return toDateKeyUtc(d);
};

const getBalanceForSnapshot = (snap: DailySnapshot) => {
  const tdee = Number(snap?.tdee);
  const intake = Number(snap?.intake);
  if (!Number.isFinite(tdee) || !hasLoggedFood(snap)) return null;
  return {
    tdee,
    intake,
    balance: intake - tdee,
    customTdeeModifierPercent: clampCustomTdeeModifierPercent(
      snap?.customTdeeModifierPercent,
      0
    ),
  };
};

// Build a continuous calendar timeline over all tracked days ending at today.
// Missing / padding slots appear as empty bars, mirroring WeightTracker.
const buildCalendarTimeline = (
  dayMap: Map<string, BalanceDay>,
  todayKey: string,
  windowDays: number
) => {
  const keys = [...dayMap.keys()].sort();
  if (!keys.length) return [];
  const firstDateKey = keys[0];
  const firstDate = new Date(firstDateKey + 'T00:00:00Z');
  const lastDate = new Date(todayKey + 'T00:00:00Z');
  if (lastDate < firstDate) return [];
  const calendarDays =
    Math.round((lastDate.getTime() - firstDate.getTime()) / 86400000) + 1;
  const padding = Math.max(windowDays - calendarDays, 0);
  const slots: BalanceSlot[] = [];
  for (let i = padding; i > 0; i--) {
    slots.push({
      date: addDays(firstDateKey, -i),
      day: null,
      isPadding: true,
    });
  }
  for (let i = 0; i < calendarDays; i++) {
    const date = addDays(firstDateKey, i);
    slots.push({ date, day: dayMap.get(date) ?? null, isPadding: false });
  }
  return slots;
};
// ---------------------------------------------------------------------------
// Small UI blocks
// ---------------------------------------------------------------------------

const EmptyState = () => (
  <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
    <BarChart3 size={28} className="text-muted mb-2" />
    <p className="text-foreground font-semibold text-sm">No tracked days yet</p>
    <p className="text-muted text-xs mt-1 leading-snug max-w-xs text-center">
      Log calories through the Tracker to start building up a rolling energy
      balance. Days with no log aren&apos;t counted as zero-intake days.
    </p>
  </div>
);

const Legend = () => (
  <div className="flex items-center justify-center gap-4 py-1 shrink-0">
    <span className="flex items-center gap-1 text-[11px] text-accent-red">
      <TrendingDown size={12} /> Deficit
    </span>
    <span className="flex items-center gap-1 text-[11px] text-accent-green">
      <TrendingUp size={12} /> Surplus
    </span>
    <span className="flex items-center gap-1 text-[11px] text-accent-slate">
      <Minus size={12} /> Near zero
    </span>
  </div>
);

const Stat = ({
  label,
  children,
  caption,
}: {
  label: string;
  children: ReactNode;
  caption?: ReactNode;
}) => (
  <div>
    <p className="text-muted text-xs uppercase tracking-wide mb-1">{label}</p>
    {children}
    {caption && <p className="text-muted text-[11px] mt-1">{caption}</p>}
  </div>
);

export const RollingEnergyBalanceModal = ({
  isOpen,
  isClosing,
  onClose,
  onOpenInfo,
  // Pinned cross-navigation context ({ origin, rangeStart, rangeEnd }) from the
  // Adaptive Thermogenesis modal. Transient and orchestrator-owned; purely a
  // viewing lens — it never changes how balances are computed.
  analysisContext,
  onDismissAnalysisContext,
  onOpenThermogenesis,
  onOpenWeightTracker,
}: RollingEnergyBalanceModalProps) => {
  const [windowDays, setWindowDays] = useState(
    DEFAULT_ROLLING_BALANCE_WINDOW_DAYS
  );

  const units = useUnits();
  const store = useEnergyMapStore(
    (state) => ({
      dailySnapshots: state.userData?.dailySnapshots,
      weightEntries: state.weightEntries ?? [],
      goalDailyBalanceTarget: state.goalDailyBalanceTarget,
      userData: state.userData ?? {},
      bodyFatEntries: state.userData?.bodyFatEntries ?? [],
    }),
    shallow
  );

  // --- Selection + carousel state ---
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [lastSelectedDate, setLastSelectedDate] = useState<string | null>(null);
  const [selectionSource, setSelectionSource] = useState<string | null>(null);
  const [settledPageIndex, setSettledPageIndex] = useState(-1);
  const [graphAnimationPhase, setGraphAnimationPhase] = useState('idle');
  const [prevSnapshots, setPrevSnapshots] = useState(store.dailySnapshots);
  const [prevTarget, setPrevTarget] = useState(store.goalDailyBalanceTarget);
  const [prevAnalysisContext, setPrevAnalysisContext] =
    useState(analysisContext);

  // Render-phase retention (same contract as CalendarModal): the retained date
  // keeps the selection card's content after a deselect so the card cannot
  // after a deselect so the card cannot blank mid-fade, and no ref is read
  // during render and no state is set from an effect.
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
  if (
    prevSnapshots !== store.dailySnapshots ||
    prevTarget !== store.goalDailyBalanceTarget ||
    prevAnalysisContext !== analysisContext
  ) {
    setPrevSnapshots(store.dailySnapshots);
    setPrevTarget(store.goalDailyBalanceTarget);
    setPrevAnalysisContext(analysisContext);
    if (settledPageIndex !== -1) setSettledPageIndex(-1);
  }
  const panelDate = selectedDate ?? lastSelectedDate;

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

  // --- Derived data ---
  const dayMap = useMemo(() => {
    const map = new Map<string, BalanceDay>();
    const snapshots = store.dailySnapshots ?? {};
    Object.entries(snapshots).forEach(([date, snap]) => {
      const parsed = getBalanceForSnapshot(snap);
      if (parsed) map.set(date, { date, ...parsed });
    });
    return map;
  }, [store.dailySnapshots]);

  const todayKey = getTodayDateKey();

  const timelineSlots = useMemo(
    () => buildCalendarTimeline(dayMap, todayKey, windowDays),
    [dayMap, todayKey, windowDays]
  );

  // Default window data (latest = as of today). Re-anchored while scrolling.
  const latestWindowData = useMemo(
    () =>
      calculateRollingEnergyBalance({
        snapshots: store.dailySnapshots,
        windowDays,
        asOfDate: todayKey,
        goalDailyBalanceTarget: store.goalDailyBalanceTarget,
      }),
    [store.dailySnapshots, windowDays, todayKey, store.goalDailyBalanceTarget]
  );

  // --- Pinned Smart-signal view (cross-navigation from Adaptive Thermogenesis) ---
  // When the orchestrator supplies an adaptive-thermogenesis context, this
  // modal views the Smart signal's exact calendar source range instead of the
  // latest-N-valid-days ledger window. The calculation itself stays canonical
  // (same calculateRollingEnergyBalance, bounded by startDate + asOfDate).
  const analysisRange = useMemo(() => {
    if (analysisContext?.origin !== 'adaptive-thermogenesis') return null;
    const start = normalizeDateKey(analysisContext?.rangeStart);
    const end = normalizeDateKey(analysisContext?.rangeEnd);
    if (!start || !end || start > end) return null;
    const spanDays =
      Math.round(
        (new Date(`${end}T00:00:00Z`).getTime() -
          new Date(`${start}T00:00:00Z`).getTime()) /
          86400000
      ) + 1;
    if (spanDays < 1 || spanDays > SMART_ANALYSIS_MAX_SPAN_DAYS) return null;
    return { start, end, spanDays };
  }, [analysisContext]);
  const analysisActive = Boolean(analysisRange);

  const analysisWindowData = useMemo(() => {
    if (!analysisRange) return null;
    return calculateRollingEnergyBalance({
      snapshots: store.dailySnapshots,
      windowDays: SMART_ANALYSIS_MAX_SPAN_DAYS,
      startDate: analysisRange.start,
      asOfDate: analysisRange.end,
      goalDailyBalanceTarget: store.goalDailyBalanceTarget,
    });
  }, [analysisRange, store.dailySnapshots, store.goalDailyBalanceTarget]);

  // Carousel slot index of the range's final day (scroll anchor).
  const analysisEndSlotIndex = useMemo(() => {
    if (!analysisRange) return -1;
    let index = -1;
    timelineSlots.forEach((slot, i) => {
      if (slot.date === analysisRange.end) index = i;
    });
    return index;
  }, [analysisRange, timelineSlots]);

  // Re-anchor header stats to the settled carousel page without an extra
  // effect-driven state commit.
  const settledWindowData = useMemo(() => {
    if (settledPageIndex < 0 || timelineSlots.length === 0) return null;
    const endIndex = Math.min(
      settledPageIndex + windowDays - 1,
      timelineSlots.length - 1
    );
    const asOfDate = timelineSlots[endIndex]?.date;
    if (!asOfDate) return null;
    return calculateRollingEnergyBalance({
      snapshots: store.dailySnapshots,
      windowDays,
      asOfDate,
      goalDailyBalanceTarget: store.goalDailyBalanceTarget,
    });
  }, [
    settledPageIndex,
    windowDays,
    timelineSlots,
    store.dailySnapshots,
    store.goalDailyBalanceTarget,
  ]);

  // Header stats reflect the pinned Smart range while active, otherwise the
  // currently settled carousel page (if scrolled).
  const data =
    analysisActive && analysisWindowData
      ? analysisWindowData
      : (settledWindowData ?? latestWindowData);

  const weightTrend = useMemo(
    () => calculateWeightTrend(store.weightEntries ?? [], 7),
    [store.weightEntries]
  );

  // Estimated body-fat change derived from the rolling weight change, using a
  // directional fat-mass fraction: deficits lose ~77% fat, surpluses gain ~50% fat.
  // Body-fat percent change is relative to the current bodyweight (kg).
  const estimatedBodyFatChangePercent = useMemo(() => {
    const weightChangeKg = -Number(data.estimatedWeightChangeKg);
    if (!Number.isFinite(weightChangeKg)) return null;
    const weight = Number(store.userData?.weight);
    if (!Number.isFinite(weight) || weight <= 0) return null;
    if (!store.userData?.bodyFatTrackingEnabled) return null;
    const sorted = sortBodyFatEntries(store.bodyFatEntries);
    const latest = sorted[sorted.length - 1];
    if (!latest?.bodyFat) return null;
    const fatRatio = weightChangeKg < 0 ? 0.77 : 0.5;
    const fatMassChangeKg = weightChangeKg * fatRatio;
    return (fatMassChangeKg / weight) * 100;
  }, [data.estimatedWeightChangeKg, store.userData, store.bodyFatEntries]);

  const balanceTone =
    data.hasData && data.rollingBalance !== 0
      ? getDailyBalanceKind(data.rollingBalance) === 'deficit'
        ? 'text-accent-red'
        : 'text-accent-green'
      : 'text-muted';

  const hasWeightTrend =
    Number.isFinite(Number(weightTrend?.weeklyRate)) &&
    weightTrend?.weeklyRate !== 0;

  // Scroll synchronously before first paint on open, mount, window mode change,
  // viewport measurement, or pinned Smart-range change.
  useLayoutEffect(() => {
    if (!isOpen || carouselMountCount === 0) return undefined;
    const node = carouselRef.current;
    if (!node) return undefined;
    const step = node.clientWidth / windowDays;
    const targetLeft = Math.max(
      0,
      analysisEndSlotIndex >= 0
        ? (analysisEndSlotIndex + 1) * step - node.clientWidth
        : node.scrollWidth - node.clientWidth
    );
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
  }, [
    isOpen,
    carouselMountCount,
    analysisEndSlotIndex,
    windowDays,
    graphViewportWidth,
  ]);

  // --- Chart geometry ---
  const chartWidth = graphViewportWidth || 300;
  const chartHeight = useMemo(
    () =>
      graphViewportHeight > 0
        ? Math.max(graphViewportHeight - TIMELINE_TRACK_HEIGHT - 24, 100)
        : 200,
    [graphViewportHeight]
  );

  const totalSlots = timelineSlots.length;
  const STEP = chartWidth / windowDays;
  const PAD = STEP / 2;
  const totalWidth = totalSlots * STEP;

  // Highlight band behind the bars for the pinned Smart-analysis range.
  const analysisBand = useMemo(() => {
    if (!analysisRange) return null;
    let startIdx = -1;
    let endIdx = -1;
    timelineSlots.forEach((slot, index) => {
      if (slot.date < analysisRange.start || slot.date > analysisRange.end) {
        return;
      }
      if (startIdx === -1) startIdx = index;
      endIdx = index;
    });
    if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) return null;
    return {
      x1: Math.max(0, PAD + startIdx * STEP - STEP / 2),
      x2: Math.min(totalWidth, PAD + endIdx * STEP + STEP / 2),
    };
  }, [analysisRange, timelineSlots, PAD, STEP, totalWidth]);

  // Global y-scale across the whole visible timeline (stable while scrolling).
  const maxAbs = useMemo(() => {
    let max = 1;
    dayMap.forEach((d) => {
      const v = Math.abs(d.balance);
      if (v > max) max = v;
    });
    return max;
  }, [dayMap]);

  const midlineY = chartHeight / 2;
  const halfExtent = chartHeight * 0.44;

  // Y ticks (signed) + positions, like the tracker modals.
  const yTicks = useMemo(() => {
    const steps = Math.max(Y_TICK_COUNT - 1, 1);
    return Array.from(
      { length: Y_TICK_COUNT },
      (_, i) => maxAbs - (2 * maxAbs * i) / steps
    );
  }, [maxAbs]);

  const yTickPositions = useMemo(() => {
    if (chartHeight <= 0) return [];
    return yTicks.map((value, index) => {
      const y = (1 - (value + maxAbs) / (2 * maxAbs)) * chartHeight;
      return { value, index, y, isBaseline: Math.abs(value) < 1 };
    });
  }, [yTicks, chartHeight, maxAbs]);

  // Average-of-visible-window pill on the Y axis (replaces the avg line).
  const avgValue = -Number(data.averageDailyBalance);
  const showAvgPill =
    Number.isFinite(avgValue) && Math.abs(avgValue) > MAINTENANCE_EPSILON;
  const avgY = showAvgPill
    ? Math.min(
        chartHeight,
        Math.max(0, (1 - (avgValue + maxAbs) / (2 * maxAbs)) * chartHeight)
      )
    : null;

  // Bars (StepTracker-style rendering).
  const bars = useMemo((): BalanceBar[] => {
    return timelineSlots.map((slot, index) => {
      const x = PAD + index * STEP;
      if (!slot.day) {
        return {
          date: slot.date,
          x,
          y: midlineY,
          height: 0,
          hasData: false,
          isPadding: slot.isPadding,
          kind: 'maintenance',
          balance: 0,
          tdee: null,
          intake: null,
          customTdeeModifierPercent: 0,
        };
      }
      const kind = getDailyBalanceKind(-slot.day.balance);
      const rawH = (Math.abs(slot.day.balance) / maxAbs) * halfExtent;
      const barH = Math.max(rawH, 2);
      const y = slot.day.balance >= 0 ? midlineY - barH : midlineY;
      return {
        date: slot.date,
        x,
        y,
        height: barH,
        hasData: true,
        isPadding: slot.isPadding,
        kind,
        balance: slot.day.balance,
        tdee: slot.day.tdee,
        intake: slot.day.intake,
        customTdeeModifierPercent: slot.day.customTdeeModifierPercent ?? 0,
      };
    });
  }, [timelineSlots, PAD, STEP, maxAbs, halfExtent, midlineY]);

  // --- Selection (drives the selection card + the chart guide line) ---
  const dismissSelection = useCallback(() => {
    setSelectedDate(null);
  }, []);

  // Empty days are not selectable — and the tap is deliberately NOT stopped, so
  // it bubbles to the graph container's dismiss handler: tapping a gap in the
  // plot closes the card, it never dead-ends.
  const handleDateClick = useCallback(
    (date: string, event?: MouseEvent) => {
      if (!date) return;
      const bar = bars.find((b) => b.date === date);
      if (!bar?.hasData) return;
      event?.stopPropagation();
      setSelectedDate((current) => (current === date ? null : date));
    },
    [bars]
  );

  const handleLabelClick = handleDateClick;

  // --- Snap detection (auto-lock), mirrors WeightTrackerModal ---
  const handleCarouselScroll = useCallback(() => {
    if (programmaticScrollRef.current) {
      programmaticScrollRef.current = false;
      return;
    }
    const node = carouselRef.current;
    if (!node || !node.clientWidth) return;
    const stepPx = node.clientWidth / windowDays;
    const idx = Math.round(node.scrollLeft / stepPx);
    if (headerSettleTimeoutRef.current) {
      clearTimeout(headerSettleTimeoutRef.current);
    }
    headerSettleTimeoutRef.current = setTimeout(() => {
      setSettledPageIndex((prev) => (prev === idx ? prev : idx));
      headerSettleTimeoutRef.current = null;
    }, SCROLL_SETTLE_DELAY_MS);
  }, [windowDays]);

  useEffect(() => {
    if (!isOpen) {
      clearGraphAnimationTimeout();
    }
  }, [clearGraphAnimationTimeout, isOpen]);

  useEffect(
    () => () => {
      clearGraphAnimationTimeout();
      if (headerSettleTimeoutRef.current) {
        clearTimeout(headerSettleTimeoutRef.current);
      }
    },
    [clearGraphAnimationTimeout]
  );

  const handleWindowChange = useCallback(
    (next: number) => {
      // While the pinned Smart-range view is active, any window-pill tap first
      // exits back to the ordinary ledger window.
      if (analysisActive) {
        onDismissAnalysisContext?.();
        dismissSelection();
        triggerGraphAnimation('switch');
        if (next !== windowDays) {
          setWindowDays(next);
          setSettledPageIndex(-1);
        }
        return;
      }
      if (next === windowDays) return;
      dismissSelection();
      setWindowDays(next);
      setSettledPageIndex(-1);
      triggerGraphAnimation('switch');
    },
    [
      windowDays,
      dismissSelection,
      triggerGraphAnimation,
      analysisActive,
      onDismissAnalysisContext,
    ]
  );

  // Exiting the pinned Smart-range view re-anchors the carousel to the latest
  // ledger page. Covers same-window-pill dismissal, where no other scroll
  // effect re-runs because windowDays did not change. Deferred to the next
  // frame, matching the modal's other scroll effects.
  const wasAnalysisActiveRef = useRef(false);
  useEffect(() => {
    const wasActive = wasAnalysisActiveRef.current;
    wasAnalysisActiveRef.current = analysisActive;
    if (!wasActive || analysisActive || !isOpen) {
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      setSettledPageIndex(-1);
      const node = carouselRef.current;
      if (node) {
        programmaticScrollRef.current = true;
        node.scrollLeft = Math.max(0, node.scrollWidth - node.clientWidth);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [analysisActive, isOpen]);

  const graphAnimationClass =
    graphAnimationPhase === 'enter'
      ? 'tracker-graph-enter'
      : graphAnimationPhase === 'switch'
        ? 'tracker-graph-switch'
        : '';

  // --- Selected day for the selection card ---
  const selectedBar = selectedDate
    ? (bars.find((b) => b.date === selectedDate) ?? null)
    : null;
  const selectedKind = selectedBar ? selectedBar.kind : 'maintenance';

  // Retained day keeps the card's content stable while it fades out.
  const panelBar = panelDate
    ? (bars.find((b) => b.date === panelDate) ?? null)
    : null;
  const panelKind = panelBar ? panelBar.kind : selectedKind;
  const isCardOpen = Boolean(selectedBar?.hasData);

  // --- Render a single bar (StepTracker-style) ---
  const renderBar = (bar: BalanceBar) => {
    const isSelected = bar.date === selectedDate;
    const inAnalysisRange =
      !analysisRange ||
      (bar.date >= analysisRange.start && bar.date <= analysisRange.end);
    const barW = BAR_WIDTH_BY_WINDOW[windowDays] ?? 24;
    const barR = BAR_RADIUS_BY_WINDOW[windowDays] ?? 6;
    const barColor = KIND_META[bar.kind].fill;
    return (
      <g
        key={bar.date}
        onClick={(e) => handleDateClick(bar.date, e)}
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
        {bar.hasData && (
          <rect
            x={bar.x - barW / 2}
            y={bar.y}
            width={barW}
            height={Math.max(bar.height, 2)}
            rx={barR}
            ry={barR}
            fill={barColor}
            className={`transition-opacity tracker-bar-animated ${
              isSelected
                ? 'opacity-100'
                : inAnalysisRange
                  ? 'md:hover:opacity-90'
                  : 'opacity-25'
            }`}
          />
        )}
        {isSelected && bar.hasData && (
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

  // Adaptive x-axis label density per window, memoized so bar taps never
  // rebuild the timeline DOM strip.
  const timelineTrack = useMemo(() => {
    const labelStep = windowDays > 21 ? 4 : windowDays > 10 ? 2 : 1;
    const firstRenderedDateByYear = new Map<string, string>();
    timelineSlots.forEach((slot, index) => {
      if (index % labelStep !== 0) return;
      const yearKey = slot.date.slice(0, 4);
      if (yearKey && !firstRenderedDateByYear.has(yearKey)) {
        firstRenderedDateByYear.set(yearKey, slot.date);
      }
    });

    return timelineSlots.map((slot, index) => {
      const showLabel = index % labelStep === 0 || slot.date === todayKey;
      const yearKey = slot.date.slice(0, 4);
      const showYear =
        showLabel &&
        (isFirstDayOfYear(slot.date) ||
          firstRenderedDateByYear.get(yearKey) === slot.date);
      const hasData = !!slot.day;
      const isEmpty = !hasData;
      return (
        <div
          key={slot.date}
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
                  onClick={(e) => handleLabelClick(slot.date, e)}
                >
                  <div className="flex flex-col items-center leading-none">
                    <span
                      className={`text-[11px] font-semibold whitespace-nowrap ${
                        isEmpty
                          ? 'text-muted/30'
                          : slot.date === todayKey
                            ? 'text-accent-blue'
                            : 'text-muted'
                      }`}
                    >
                      {formatTimelineLabel(slot.date)}
                    </span>
                    {showYear && (
                      <span
                        className={`mt-0.5 text-[9px] font-medium ${
                          isEmpty ? 'text-muted/30' : 'text-muted/70'
                        }`}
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
  }, [STEP, handleLabelClick, timelineSlots, todayKey, windowDays]);

  const hasAnyData = dayMap.size > 0;
  const windowIndex = Math.max(0, ROLLING_BALANCE_WINDOWS.indexOf(windowDays));

  const hasThermogenesisAction = typeof onOpenThermogenesis === 'function';

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={onClose}
        fullHeight
        overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch! z-1000"
        contentClassName="fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] z-1001 modal-content-fullscreen"
      >
        {/* Header bar */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <FullscreenBackButton onClick={() => onClose?.()} />
            <h3 className="text-foreground font-bold text-xl leading-tight truncate">
              Rolling Energy Balance
            </h3>
          </div>
          <FullscreenHeaderActionPill
            isGroup={hasThermogenesisAction}
            ariaLabel="Rolling Energy Balance actions"
          >
            {hasThermogenesisAction && (
              <>
                <FullscreenHeaderActionButton
                  icon={Activity}
                  label="AT"
                  showLabelOnMobile
                  position="first"
                  onClick={onOpenThermogenesis}
                  ariaLabel="View in Adaptive Thermogenesis"
                  title="View in Adaptive Thermogenesis"
                />
                <FullscreenHeaderActionDivider />
              </>
            )}
            <FullscreenHeaderActionButton
              icon={HelpCircle}
              label="Info"
              position={hasThermogenesisAction ? 'last' : 'only'}
              onClick={onOpenInfo}
              ariaLabel="Rolling Energy Balance info"
              title="Rolling Energy Balance info"
            />
          </FullscreenHeaderActionPill>
        </div>

        {/* Main content area */}
        <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto flex flex-col">
          {/* Window selector */}
          <div className="px-4 pt-3 pb-2 shrink-0">
            <div className="relative flex items-center gap-1 p-1 bg-surface-highlight rounded-lg">
              <div
                className="absolute inset-y-1 rounded-md shadow-md bg-accent-blue"
                style={{
                  left: 'var(--spacing)',
                  width: `calc((100% - var(--spacing) * 5) / ${ROLLING_BALANCE_WINDOWS.length})`,
                  transform: `translate3d(calc(${windowIndex * 100}% + var(--spacing) * ${windowIndex}), 0, 0)`,
                  transition:
                    'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.2s ease-out',
                  opacity: analysisActive ? 0 : 1,
                }}
              />
              {ROLLING_BALANCE_WINDOWS.map((window) => (
                <button
                  key={window}
                  type="button"
                  onClick={() => handleWindowChange(window)}
                  className={`relative z-10 flex-1 flex items-center justify-center px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                    window === windowDays && !analysisActive
                      ? 'text-primary-foreground'
                      : 'text-muted md:hover:text-foreground'
                  }`}
                >
                  {WINDOW_LABELS[window] ?? `${window}D`}
                </button>
              ))}
            </div>
            {analysisActive && analysisRange ? (
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs text-muted min-w-0">
                  <span className="font-semibold text-accent-purple">
                    Smart signal
                  </span>
                  {` · ${formatRangeLabel(analysisRange.start, analysisRange.end)}`}
                  <span className="text-muted/70">
                    {` · ${data.trackedDays} of ${analysisRange.spanDays} days tracked`}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => handleWindowChange(windowDays)}
                  aria-label="Exit Smart signal view"
                  title="Back to daily balance"
                  className="shrink-0 rounded-lg p-1.5 text-accent-purple md:hover:bg-surface-highlight/50 pressable-inline focus-ring"
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <p className="text-xs text-muted mt-2">
                {`${windowDays}-day balance`}
                <span className="text-muted/70">
                  {` · ${data.trackedDays} of ${data.windowDays} days tracked`}
                </span>
              </p>
            )}
          </div>

          {!hasAnyData ? (
            <EmptyState />
          ) : (
            <>
              {/* Stat grid (4 blocks, 2x2) */}
              <div className="px-4 pt-1 pb-3 grid grid-cols-2 gap-3 shrink-0">
                <Stat label="Total Balance">
                  <p className={`text-3xl font-bold ${balanceTone}`}>
                    {formatSignedKcal(-data.rollingBalance, units.energy)}
                  </p>
                  <p className="text-muted text-[11px] mt-1">
                    Avg{' '}
                    <span className="text-foreground font-semibold">
                      {formatAverage(
                        negate(data.averageDailyBalance),
                        units.energy
                      )}
                    </span>
                  </p>
                </Stat>
                <Stat label="Estimated Change">
                  <p className="text-foreground text-3xl font-bold">
                    {formatEstimateWeight(
                      negate(data.estimatedWeightChangeKg),
                      units.bodyWeight
                    )}
                  </p>
                  <p className="text-foreground text-[11px] mt-1">
                    {estimatedBodyFatChangePercent == null
                      ? '\u2014'
                      : `${formatEstimatePercent(
                          estimatedBodyFatChangePercent
                        )} body fat`}
                  </p>
                </Stat>
                <Stat label="Expected">
                  <p className="text-foreground text-lg font-semibold">
                    {data.expectedBalance != null
                      ? formatSignedKcal(-data.expectedBalance, units.energy)
                      : '\u2014'}
                  </p>
                  <p className="text-muted text-[11px] mt-1">
                    {data.balanceVariance != null
                      ? `Variance: ${formatSignedKcal(-data.balanceVariance, units.energy)}`
                      : 'no goal target set'}
                  </p>
                </Stat>
                <div
                  role="button"
                  tabIndex={0}
                  aria-label="View weight tracker trend details"
                  onClick={onOpenWeightTracker}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onOpenWeightTracker?.();
                    }
                  }}
                  className="group cursor-pointer rounded-lg focus-ring pressable-card md:hover:bg-surface-highlight/40"
                >
                  <p className="text-muted text-xs uppercase tracking-wide mb-1 flex items-center gap-1 md:group-hover:text-foreground transition-colors">
                    Observed Trend
                    <Info
                      size={14}
                      className="opacity-60 md:group-hover:opacity-100 transition-opacity"
                    />
                  </p>
                  <p className="text-foreground text-lg font-semibold">
                    {hasWeightTrend
                      ? formatWeeklyRate(
                          weightTrend.weeklyRate,
                          'weight',
                          units
                        )
                      : 'Insufficient data'}
                  </p>
                  <p className="text-muted text-[11px] mt-1">comparison only</p>
                </div>
              </div>

              {/* Separator */}
              <div className="border-b border-border shrink-0" />

              {/* Legend */}
              <Legend />

              {/* Graph carousel + Y-axis */}
              <div
                className="relative flex-1 flex flex-col min-h-0 pb-2"
                onClick={dismissSelection}
              >
                <div className="flex-1 pr-2 pb-1 overflow-hidden flex">
                  {/* Carousel */}
                  <div className="relative flex-1 overflow-hidden">
                    <div
                      ref={setCarouselRef}
                      className={`overflow-x-auto overflow-y-hidden h-full flex ${graphAnimationClass}`}
                      style={{
                        scrollSnapType: 'x proximity',
                        WebkitOverflowScrolling: 'touch',
                      }}
                      onScroll={handleCarouselScroll}
                    >
                      <div
                        style={{
                          width: `${totalWidth}px`,
                          height: '100%',
                          position: 'relative',
                          flexShrink: 0,
                        }}
                      >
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
                            {/* Grid lines */}
                            {yTickPositions.map(
                              ({ index: gi, y, isBaseline }) => (
                                <line
                                  key={`grid-${gi}`}
                                  x1={0}
                                  y1={y}
                                  x2={totalWidth}
                                  y2={y}
                                  stroke={
                                    isBaseline
                                      ? 'rgb(var(--foreground) / 0.6)'
                                      : 'currentColor'
                                  }
                                  strokeWidth={isBaseline ? 2 : 1}
                                  strokeDasharray={isBaseline ? 'none' : '4 6'}
                                  className={
                                    isBaseline
                                      ? 'opacity-80'
                                      : 'text-muted opacity-60'
                                  }
                                />
                              )
                            )}
                            {/* Average daily-balance reference line (dashed,
                                spans the plot). Kept under the bars. */}
                            {showAvgPill && avgY != null && (
                              <line
                                x1={0}
                                y1={avgY}
                                x2={totalWidth}
                                y2={avgY}
                                stroke="rgb(var(--accent-blue))"
                                strokeWidth={1.5}
                                strokeDasharray="6 4"
                                opacity={0.85}
                              />
                            )}
                            {/* Pinned Smart-analysis range band (behind bars) */}
                            {analysisBand && (
                              <g pointerEvents="none">
                                <rect
                                  x={analysisBand.x1}
                                  y={0}
                                  width={Math.max(
                                    analysisBand.x2 - analysisBand.x1,
                                    0
                                  )}
                                  height={chartHeight}
                                  fill="rgb(var(--accent-purple) / 0.08)"
                                />
                                <line
                                  x1={analysisBand.x1}
                                  x2={analysisBand.x1}
                                  y1={0}
                                  y2={chartHeight}
                                  stroke="rgb(var(--accent-purple) / 0.5)"
                                  strokeWidth={1}
                                  strokeDasharray="4 4"
                                />
                                <line
                                  x1={analysisBand.x2}
                                  x2={analysisBand.x2}
                                  y1={0}
                                  y2={chartHeight}
                                  stroke="rgb(var(--accent-purple) / 0.5)"
                                  strokeWidth={1}
                                  strokeDasharray="4 4"
                                />
                              </g>
                            )}
                            {bars.map((bar) => renderBar(bar))}
                          </svg>
                        </div>
                        <div className="flex h-full">{timelineTrack}</div>
                      </div>
                    </div>
                    <div className="pointer-events-none absolute right-0 -mr-1 top-0 h-full w-3 bg-linear-to-l from-surface/90 to-transparent" />
                  </div>

                  {/* Y-axis (right column) */}
                  <div className="rounded-r-lg w-14 shrink-0 relative">
                    <div
                      className="absolute inset-x-0 px-1"
                      style={{ top: '8px', height: `${chartHeight}px` }}
                    >
                      {yTickPositions.map(({ value, index, y }) => (
                        <div
                          key={`tick-${index}`}
                          className="absolute right-2 text-xs font-semibold text-foreground/70 tracking-tight text-right"
                          style={{
                            top: `${y}px`,
                            transform: 'translateY(-50%)',
                          }}
                        >
                          {formatAxisKcal(value, units.energy)}
                        </div>
                      ))}
                      {showAvgPill && avgY != null && (
                        <div
                          className="absolute right-0.5 px-2 py-0.5 rounded-lg text-[11px] font-bold text-primary-foreground shadow-md flex items-center justify-center leading-none"
                          style={{
                            top: `${avgY}px`,
                            transform: 'translateY(-50%)',
                            backgroundColor: 'rgb(var(--accent-blue))',
                          }}
                        >
                          {`avg ${formatAxisKcal(avgValue, units.energy)}`}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Selection card — one fixed slot inset 8px from the screen edges
                    (so the strip never touches them) while still covering the y-axis
                    column, whose own right gutter is that same 8px — matching the
                    other tracker surfaces. The guide line drawn inside the chart is
                    what ties the tapped bar to this card. Read-only analytics, so a
                    tap on the plot (not a swipe) is what dismisses it. */}
                <TrackerSelectionCard
                  isOpen={isCardOpen}
                  ariaLabel="Selected day energy balance"
                >
                  <p className="text-muted text-[11px] truncate">
                    {panelBar ? formatDateLabel(panelBar.date) : ''}
                  </p>
                  <div className="flex items-end justify-between gap-2 flex-wrap mt-0.5">
                    <p
                      className={`text-xl font-bold leading-tight ${
                        KIND_META[panelKind].textClass
                      }`}
                    >
                      {panelBar
                        ? formatSignedKcal(panelBar.balance, units.energy)
                        : ''}
                    </p>
                    <span className="flex items-center gap-2 flex-wrap pb-0.5">
                      <TrackerCardMetric
                        label={
                          panelBar?.customTdeeModifierPercent
                            ? `TDEE (${formatCustomTdeeModifierPercent(panelBar.customTdeeModifierPercent)})`
                            : 'TDEE'
                        }
                        value={
                          panelBar
                            ? formatKcal(panelBar.tdee, units.energy)
                            : ''
                        }
                      />
                      <TrackerCardMetric
                        label="Intake"
                        value={
                          panelBar
                            ? formatKcal(panelBar.intake, units.energy)
                            : ''
                        }
                      />
                    </span>
                  </div>
                </TrackerSelectionCard>
              </div>
            </>
          )}
        </div>
      </ModalShell>
    </>
  );
};
