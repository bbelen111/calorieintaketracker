import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar as CalendarIcon, List as ListIcon, Plus } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import { CalendarMonthHeader } from '../../common/CalendarMonthHeader.tsx';
import { CalendarListView } from './CalendarListView.tsx';
import {
  getTodayDateKey,
  toDateKeyUtc,
} from '../../../../utils/data/dateKeys.ts';
import {
  formatDateLabel,
  getPreviousEntryDelta,
  sortWeightEntries,
} from '../../../../utils/measurements/weight.ts';
import { sortBodyFatEntries } from '../../../../utils/measurements/bodyFat.ts';
import {
  getRestingHrSeries,
  sortHeartRateEntries,
} from '../../../../utils/measurements/heartRate.ts';
import {
  countItemsByMonthForYear,
  findNearestPopulatedMonths,
  normalizeCalendarViewTab,
} from '../../../../utils/visuals/calendarList.ts';
import { useContentRefresh } from '../../../../hooks/useContentRefresh.ts';
import { useReducedMotionPreference } from '../../../../hooks/useMotionMode.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { normalizeOnTargetTolerance } from '../../../../constants/goals/onTarget.ts';
import {
  buildCalendarDayTargetVerdict,
  buildDaySnapshotPreview,
  buildLedgerListDays,
  getDayIntakeAgainstTarget,
  getMeasurementForDate,
  getMonthBalanceThrough,
  isValidDaySnapshot,
  summarizeMonthSnapshots,
} from '../../../../utils/calculations/dayLedgerPresentation.ts';
import {
  buildActivityDayDetail,
  buildActivityDayIndex,
  filterActivityDayRecords,
  summarizeActivityMonth,
} from '../../../../utils/calculations/activityCalendar.ts';
import {
  ActivityCalendarCell,
  ActivityCalendarLegend,
  ActivityDayPreviewContent,
  ActivityListRowContent,
  ActivityMonthSummaryContent,
  enrichActivityCalendarCells,
} from './calendarActivityMode.tsx';
import {
  TrackerCalendarCell,
  TrackerCalendarLegend,
  TrackerDayPreviewContent,
  TrackerHeaderActions,
  TrackerMonthSummaryContent,
  computeTrackerMonthInsights,
  enrichTrackerCalendarCells,
  getMacrosForDate,
} from './calendarTrackerMode.tsx';
import {
  LedgerCalendarCell,
  LedgerCalendarLegend,
  LedgerDayPreviewContent,
  LedgerListRowContent,
  LedgerMonthSummaryContent,
  enrichLedgerCalendarCells,
} from './calendarLedgerMode.tsx';
import {
  MeasurementCalendarCell,
  MeasurementCalendarLegend,
  MeasurementDayPreviewContent,
  MeasurementListRowContent,
  MeasurementMonthSummaryContent,
  computeMeasurementMonthStats,
  enrichMeasurementCalendarCells,
  getMeasurementMeta,
} from './calendarMeasurementMode.tsx';
import type { MouseEvent, ReactNode, TouchEvent } from 'react';
import type { Easing, Variants } from 'framer-motion';
import type {
  ActivityDayIndex,
  ActivityDayRecord,
  buildActivityDayIndex as BuildActivityDayIndex,
} from '../../../../utils/calculations/activityCalendar.ts';
import type { LedgerListDay } from '../../../../utils/calculations/dayLedgerPresentation.ts';
import type { DatedItem } from '../../../../utils/visuals/calendarList.ts';
import type { NutritionData } from '../../../../types/food.ts';
import type {
  BodyFatEntry,
  HeartRateEntry,
  WeightEntry,
} from '../../../../types/measurements.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';
import type { DailyNeatOverride } from '../../../../types/userData.ts';
import type { CalendarListScope } from './CalendarListView.tsx';
import type { ActivityCell } from './calendarActivityMode.tsx';
import type { LedgerCell } from './calendarLedgerMode.tsx';
import type { MeasurementCell } from './calendarMeasurementMode.tsx';
import type { TrackerCell } from './calendarTrackerMode.tsx';
import type {
  CalendarBaseCell,
  MeasurementEntry,
  MeasurementMetric,
} from './calendarTypes.ts';

type AnyCalendarCell =
  ActivityCell | LedgerCell | MeasurementCell | TrackerCell;

type ActivityInput = NonNullable<Parameters<typeof BuildActivityDayIndex>[0]>;

/** What the list view shows; each mode reads its own kind of item. */
interface ListDescriptor {
  items: DatedItem[];
  filterSlot: ReactNode;
  renderRow(item: DatedItem): ReactNode;
  onRowClick(item: DatedItem): void;
  getRowAriaLabel(item: DatedItem): string;
  emptyMessage: string;
  /** Without it the header keeps its Today button in the list view. */
  onAddClick?: () => void;
  addAriaLabel?: string;
}

interface CalendarModalProps extends Pick<
  ActivityInput,
  | 'stepEntries'
  | 'liveStepData'
  | 'healthConnectStatus'
  | 'trainingSessions'
  | 'cardioSessions'
  | 'trainingTypes'
  | 'cardioTypes'
  | 'userData'
> {
  mode?: 'tracker' | 'ledger' | 'measurement' | 'activity';
  isOpen: boolean;
  isClosing: boolean;
  onClose: () => void;
  /** 0-based. */
  currentMonth: number;
  currentYear: number;
  onMonthChange: (month: number, year: number) => void;
  dailySnapshots?: DailySnapshots;
  onTargetTolerance?: number;
  selectedDate?: DateKey | null;
  activeViewTab?: string;
  onViewTabChange?: (tab: string) => void;
  onSelectDate?: (date: DateKey) => void;
  onOpenStats?: () => void;
  nutritionData?: NutritionData;
  liveTargetCalories?: number;
  weightEntries?: WeightEntry[];
  bodyFatEntries?: BodyFatEntry[];
  bodyFatTrackingEnabled?: boolean;
  onSelectDay?: (date: DateKey | null) => void;
  onOpenDayDetail?: (date: DateKey) => void;
  onOpenRollingBalance?: () => void;
  measurementMetric?: MeasurementMetric;
  measurementEntries?: WeightEntry[] | BodyFatEntry[] | HeartRateEntry[];
  /** Heart rate passes the reading's date, the others the entry. */
  onEditMeasurement?: (entryOrDate: MeasurementEntry | string) => void;
  onAddMeasurement?: (date: string) => void;
  stepGoal?: number;
  dailyNeatOverrides?: Record<string, DailyNeatOverride> | null;
  onOpenActivityDay?: (date: string) => void;
  onOpenStepTracker?: () => void;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAYS_IN_GRID = 42; // Always 6 weeks
const MIN_SWIPE_DISTANCE = 50;
const VIEW_TRANSITION_EASE: Easing = [0.22, 1, 0.36, 1];
const SLIDING_PILL_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

/** Which way the month grid slides, passed to the variants as `custom`. */
interface MonthSlide {
  dir: number;
  reduced: boolean;
}

const MONTH_GRID_VARIANTS: Variants = {
  enter: ({ dir, reduced }: MonthSlide) => ({
    opacity: 0,
    x: reduced ? 0 : dir * 24,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: ({ dir, reduced }: MonthSlide) => ({
    opacity: 0,
    x: reduced ? 0 : dir * -24,
    pointerEvents: 'none',
  }),
};

export const CalendarModal = ({
  mode = 'tracker',
  isOpen,
  isClosing,
  onClose,
  currentMonth,
  currentYear,
  onMonthChange,
  dailySnapshots = {},
  onTargetTolerance,
  selectedDate = null,
  // Shared dual-view (Cal | List) opt-in props
  activeViewTab,
  onViewTabChange,
  // Tracker-mode props
  onSelectDate,
  onOpenStats,
  nutritionData = {},
  liveTargetCalories,
  // Ledger-mode props
  weightEntries = [],
  bodyFatEntries = [],
  bodyFatTrackingEnabled,
  onSelectDay,
  onOpenDayDetail,
  onOpenRollingBalance,
  // Measurement-mode props
  measurementMetric = 'weight',
  measurementEntries = [],
  onEditMeasurement,
  onAddMeasurement,
  // Activity-mode props
  stepEntries = [],
  stepGoal = 10000,
  liveStepData = null,
  healthConnectStatus = null,
  trainingSessions = [],
  cardioSessions = [],
  trainingTypes = {},
  cardioTypes = {},
  userData = {},
  dailyNeatOverrides = {},
  onOpenActivityDay,
  onOpenStepTracker,
}: CalendarModalProps) => {
  const isLedger = mode === 'ledger';
  const isMeasurement = mode === 'measurement';
  const isActivity = mode === 'activity';
  const units = useUnits();
  const reducedMotion = useReducedMotionPreference();
  const resolvedTolerance = normalizeOnTargetTolerance(onTargetTolerance);

  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const [slideDirection, setSlideDirection] = useState(0);
  const todayTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const calendarPaneRef = useRef<HTMLDivElement>(null);

  const [internalViewTab, setInternalViewTab] = useState('calendar');
  const [listScope, setListScope] = useState<CalendarListScope>('all'); // 'all' | 'month'
  const [hrListFilter, setHrListFilter] = useState('all'); // 'all' | 'manual'

  // Tracker / Measurement / Activity local preview state; retained across deselects via
  // render-phase state sync so the stacked dual-panel keeps constant height.
  const [previewDate, setPreviewDate] = useState<DateKey | null>(null);
  const [lastPreviewDate, setLastPreviewDate] = useState<DateKey | null>(null);
  const [previewSource, setPreviewSource] = useState<DateKey | null>(null);
  const [lastMode, setLastMode] = useState(mode);
  const [lastMetric, setLastMetric] = useState(measurementMetric);

  // The list and the detail modal can select a day of another month; the grid
  // then keeps its own month's panel instead of that day's.
  const isSelectedDateShown = selectedDate?.startsWith(
    `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-`
  );
  const activePreviewDate = isLedger
    ? selectedDate &&
      isSelectedDateShown &&
      isValidDaySnapshot(dailySnapshots[selectedDate])
      ? selectedDate
      : null
    : previewDate;

  if (!isOpen || lastMode !== mode || lastMetric !== measurementMetric) {
    if (lastMode !== mode) {
      setLastMode(mode);
    }
    if (lastMetric !== measurementMetric) {
      setLastMetric(measurementMetric);
    }
    if (previewDate !== null) {
      setPreviewDate(null);
    }
    if (lastPreviewDate !== null) {
      setLastPreviewDate(null);
      setPreviewSource(null);
    }
    if (listScope !== 'all') {
      setListScope('all');
    }
    if (hrListFilter !== 'all') {
      setHrListFilter('all');
    }
  } else if (activePreviewDate !== previewSource) {
    setPreviewSource(activePreviewDate);
    if (activePreviewDate) {
      setLastPreviewDate(activePreviewDate);
    }
  }

  const dayPanelDate = activePreviewDate ?? lastPreviewDate;
  const measurementMeta = getMeasurementMeta(measurementMetric);

  const resolvedViewTab = normalizeCalendarViewTab(
    activeViewTab !== undefined ? activeViewTab : internalViewTab
  );

  const hasListView = isLedger || isMeasurement || isActivity;
  const showListView = hasListView && resolvedViewTab === 'list';

  const handleViewTabChange = useCallback(
    (nextTab: string) => {
      const normalized = normalizeCalendarViewTab(nextTab);
      if (activeViewTab === undefined) {
        setInternalViewTab(normalized);
      }
      onViewTabChange?.(normalized);
    },
    [activeViewTab, onViewTabChange]
  );

  useEffect(
    () => () => {
      if (todayTimeoutRef.current !== null) {
        clearTimeout(todayTimeoutRef.current);
      }
    },
    []
  );

  // Computed live (not memoized with []) so fake timers and midnight rollovers stay accurate.
  const todayStr = getTodayDateKey();
  const [todayYear, todayMonthOneBased] = todayStr.split('-').map(Number);
  const todayMonth = todayMonthOneBased - 1;
  const canGoNextMonth =
    currentYear < todayYear ||
    (currentYear === todayYear && currentMonth < todayMonth);

  const yearRange = useMemo(() => {
    const years: number[] = [];
    for (let i = currentYear - 4; i <= currentYear + 3; i += 1) {
      years.push(i);
    }
    return years;
  }, [currentYear]);

  // Fixed 42-cell grid (leading/trailing ghost cells included), enriched per mode.
  const baseCells = useMemo(() => {
    const data: CalendarBaseCell[] = [];
    const startOffset = new Date(
      Date.UTC(currentYear, currentMonth, 1)
    ).getUTCDay();
    for (let i = 0; i < DAYS_IN_GRID; i += 1) {
      const date = new Date(
        Date.UTC(currentYear, currentMonth, 1 - startOffset + i)
      );
      const dateStr = toDateKeyUtc(date);
      data.push({
        date: dateStr,
        dayNum: date.getUTCDate(),
        isGhost: date.getUTCMonth() !== currentMonth,
        isFuture: dateStr > todayStr,
      });
    }
    return data;
  }, [currentMonth, currentYear, todayStr]);

  const sortedMeasurementEntries = useMemo((): MeasurementEntry[] => {
    if (!isMeasurement) return [];
    if (measurementMetric === 'bodyFat') {
      return sortBodyFatEntries(measurementEntries);
    }
    if (measurementMetric === 'heartRate') {
      return sortHeartRateEntries(measurementEntries);
    }
    return sortWeightEntries(measurementEntries);
  }, [isMeasurement, measurementEntries, measurementMetric]);

  const measurementEntryMap = useMemo(() => {
    const map = new Map<string, MeasurementEntry>();
    if (!isMeasurement) return map;
    sortedMeasurementEntries.forEach((entry) => {
      if (entry?.date) {
        map.set(entry.date, entry);
      }
    });
    return map;
  }, [isMeasurement, sortedMeasurementEntries]);

  const measurementHrSeries = useMemo(
    () =>
      isMeasurement && measurementMetric === 'heartRate'
        ? getRestingHrSeries(sortHeartRateEntries(measurementEntries))
        : [],
    [isMeasurement, measurementEntries, measurementMetric]
  );

  const activityDayIndex = useMemo(
    (): ActivityDayIndex =>
      isActivity
        ? buildActivityDayIndex({
            stepEntries,
            trainingSessions,
            cardioSessions,
            trainingTypes,
            cardioTypes,
            userData,
            liveStepData,
            healthConnectStatus,
            stepGoal,
            todayDateKey: todayStr,
          })
        : new Map(),
    [
      cardioSessions,
      cardioTypes,
      healthConnectStatus,
      isActivity,
      liveStepData,
      stepEntries,
      stepGoal,
      todayStr,
      trainingSessions,
      trainingTypes,
      userData,
    ]
  );

  const calendarCells = useMemo((): AnyCalendarCell[] => {
    if (isLedger) {
      return enrichLedgerCalendarCells(baseCells, {
        dailySnapshots,
        todayStr,
        onTargetTolerance: resolvedTolerance,
      });
    }
    if (isMeasurement) {
      return enrichMeasurementCalendarCells(baseCells, {
        metric: measurementMetric,
        entryMap: measurementEntryMap,
      });
    }
    if (isActivity) {
      return enrichActivityCalendarCells(baseCells, {
        dayIndex: activityDayIndex,
      });
    }
    return enrichTrackerCalendarCells(baseCells, {
      nutritionData,
      dailySnapshots,
      liveTargetCalories,
      todayStr,
    });
  }, [
    activityDayIndex,
    baseCells,
    dailySnapshots,
    isActivity,
    isLedger,
    isMeasurement,
    liveTargetCalories,
    measurementEntryMap,
    measurementMetric,
    nutritionData,
    resolvedTolerance,
    todayStr,
  ]);

  const weeks = useMemo(() => {
    const weekArray: AnyCalendarCell[][] = [];
    for (let i = 0; i < 6; i += 1) {
      weekArray.push(calendarCells.slice(i * 7, i * 7 + 7));
    }
    return weekArray;
  }, [calendarCells]);

  // Keyboard focus state across the 42-cell grid
  const [focusedDate, setFocusedDate] = useState(
    selectedDate || calendarCells[0]?.date || null
  );

  useEffect(() => {
    // The list's rows are buttons of their own; the hidden grid must not act.
    if (!isOpen || showListView) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      // Unselecting clears the focus ring; arrows go on from the last day.
      const startDate = focusedDate ?? dayPanelDate;
      if (!startDate) return;
      // A day sheet stacked on top keeps its own keys.
      const dialog =
        event.target instanceof Element &&
        event.target.closest('[role="dialog"]');
      if (dialog && !dialog.contains(calendarPaneRef.current)) return;

      const currentDate = new Date(`${startDate}T00:00:00Z`);
      const nextDate = new Date(currentDate);

      switch (event.key) {
        case 'ArrowLeft':
          event.preventDefault();
          nextDate.setUTCDate(currentDate.getUTCDate() - 1);
          break;
        case 'ArrowRight':
          event.preventDefault();
          nextDate.setUTCDate(currentDate.getUTCDate() + 1);
          break;
        case 'ArrowUp':
          event.preventDefault();
          nextDate.setUTCDate(currentDate.getUTCDate() - 7);
          break;
        case 'ArrowDown':
          event.preventDefault();
          nextDate.setUTCDate(currentDate.getUTCDate() + 7);
          break;
        case 'Enter': {
          if (!focusedDate) return;
          const focusedCell = calendarCells.find(
            (day) => day.date === focusedDate
          );
          if (focusedCell?.isSelectable) {
            event.preventDefault();
            if (isLedger) {
              if (selectedDate === focusedDate) {
                onOpenDayDetail?.(focusedDate);
              } else {
                onSelectDay?.(focusedDate);
              }
            } else if (isMeasurement) {
              if (previewDate === focusedDate) {
                const entry = measurementEntryMap.get(focusedDate) ?? null;
                if (entry) {
                  if (measurementMetric === 'heartRate') {
                    if (entry.restingHrMethod === 'manual') {
                      onEditMeasurement?.(entry.date);
                    } else {
                      onAddMeasurement?.(entry.date);
                    }
                  } else {
                    onEditMeasurement?.(entry);
                  }
                } else {
                  onAddMeasurement?.(focusedDate);
                }
              } else {
                setPreviewDate(focusedDate);
              }
            } else if (isActivity) {
              if (previewDate === focusedDate) {
                onOpenActivityDay?.(focusedDate);
              } else {
                setPreviewDate(focusedDate);
              }
            } else {
              onSelectDate?.(focusedDate);
              onClose();
            }
          }
          return;
        }
        default:
          return;
      }

      const nextDateStr = toDateKeyUtc(nextDate);
      const targetDay = calendarCells.find((day) => day.date === nextDateStr);
      if (targetDay && !targetDay.isGhost && !targetDay.isFuture) {
        setFocusedDate(nextDateStr);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    calendarCells,
    dayPanelDate,
    focusedDate,
    isActivity,
    isLedger,
    isMeasurement,
    isOpen,
    measurementEntryMap,
    measurementMetric,
    onAddMeasurement,
    onClose,
    onEditMeasurement,
    onOpenActivityDay,
    onOpenDayDetail,
    onSelectDate,
    onSelectDay,
    previewDate,
    selectedDate,
    showListView,
  ]);

  // --- Shared & Mode-derived Month/Day Data ---
  const showBodyFat = bodyFatTrackingEnabled !== false;

  const trackerMonthlyInsights = useMemo(
    () =>
      isLedger || isMeasurement || isActivity
        ? null
        : computeTrackerMonthInsights(
            currentYear,
            currentMonth,
            nutritionData,
            todayStr
          ),
    [
      currentMonth,
      currentYear,
      isActivity,
      isLedger,
      isMeasurement,
      nutritionData,
      todayStr,
    ]
  );

  const monthTargetSummary = useMemo(
    () =>
      isMeasurement || isActivity
        ? null
        : summarizeMonthSnapshots(
            dailySnapshots,
            currentYear,
            currentMonth,
            isLedger ? null : todayStr,
            isLedger
              ? {
                  weightEntries,
                  bodyFatEntries,
                  tolerance: resolvedTolerance,
                  weightPrecision: units.bodyWeight.mathPrecision,
                }
              : { tolerance: resolvedTolerance }
          ),
    [
      bodyFatEntries,
      currentMonth,
      currentYear,
      dailySnapshots,
      isActivity,
      isLedger,
      isMeasurement,
      resolvedTolerance,
      todayStr,
      units.bodyWeight.mathPrecision,
      weightEntries,
    ]
  );

  const activityMonthSummary = useMemo(
    () =>
      isActivity
        ? summarizeActivityMonth({
            dayIndex: activityDayIndex,
            year: currentYear,
            month: currentMonth,
            todayDateKey: todayStr,
            stepGoal,
          })
        : null,
    [
      activityDayIndex,
      currentMonth,
      currentYear,
      isActivity,
      stepGoal,
      todayStr,
    ]
  );

  const activityDayDetail = useMemo(() => {
    if (!isActivity || !dayPanelDate) {
      return null;
    }
    return (
      activityDayIndex.get(dayPanelDate) ??
      buildActivityDayDetail(dayPanelDate, {
        stepEntries,
        trainingSessions,
        cardioSessions,
        trainingTypes,
        cardioTypes,
        userData,
        liveStepData,
        healthConnectStatus,
        stepGoal,
        todayDateKey: todayStr,
      })
    );
  }, [
    activityDayIndex,
    cardioSessions,
    cardioTypes,
    dayPanelDate,
    healthConnectStatus,
    isActivity,
    liveStepData,
    stepEntries,
    stepGoal,
    todayStr,
    trainingSessions,
    trainingTypes,
    userData,
  ]);

  const measurementMonthStats = useMemo(
    () =>
      isMeasurement
        ? computeMeasurementMonthStats(sortedMeasurementEntries, {
            metric: measurementMetric,
            year: currentYear,
            month: currentMonth,
            todayStr,
          })
        : null,
    [
      currentMonth,
      currentYear,
      isMeasurement,
      measurementMetric,
      sortedMeasurementEntries,
      todayStr,
    ]
  );

  const activityListItems = useMemo(
    () =>
      isActivity
        ? filterActivityDayRecords(activityDayIndex, {
            todayDateKey: todayStr,
          })
        : [],
    [activityDayIndex, isActivity, todayStr]
  );

  const ledgerListDays = useMemo(
    () =>
      isLedger
        ? buildLedgerListDays(dailySnapshots, {
            todayKey: todayStr,
            tolerance: resolvedTolerance,
          })
        : [],
    [dailySnapshots, isLedger, resolvedTolerance, todayStr]
  );

  const recordedItems: DatedItem[] = isLedger
    ? ledgerListDays
    : isActivity
      ? activityListItems
      : sortedMeasurementEntries;

  const monthCounts = useMemo(
    () =>
      hasListView ? countItemsByMonthForYear(recordedItems, currentYear) : null,
    [currentYear, hasListView, recordedItems]
  );

  const nearestMonths = useMemo(
    () => findNearestPopulatedMonths(recordedItems, currentYear, currentMonth),
    [currentMonth, currentYear, recordedItems]
  );

  const measurementDayEntry =
    isMeasurement && dayPanelDate
      ? (measurementEntryMap.get(dayPanelDate) ?? null)
      : null;

  const getDeltaForMeasurement = useCallback(
    (dateKey: string) => {
      if (!isMeasurement || !dateKey) return null;
      if (measurementMetric === 'weight') {
        return getPreviousEntryDelta(
          sortedMeasurementEntries,
          dateKey,
          'weight',
          units.bodyWeight.mathPrecision
        );
      }
      if (measurementMetric === 'bodyFat') {
        return getPreviousEntryDelta(
          sortedMeasurementEntries,
          dateKey,
          'bodyFat',
          1
        );
      }
      return getPreviousEntryDelta(measurementHrSeries, dateKey, 'restingHr');
    },
    [
      isMeasurement,
      measurementHrSeries,
      measurementMetric,
      sortedMeasurementEntries,
      units.bodyWeight.mathPrecision,
    ]
  );

  const measurementDayDelta = useMemo(
    () => (dayPanelDate ? getDeltaForMeasurement(dayPanelDate) : null),
    [dayPanelDate, getDeltaForMeasurement]
  );

  const openMeasurementForEntry = useCallback(
    (entry: MeasurementEntry) => {
      if (!entry) return;
      if (measurementMetric === 'heartRate') {
        if (entry.restingHrMethod === 'manual') {
          onEditMeasurement?.(entry.date);
        } else {
          onAddMeasurement?.(entry.date);
        }
        return;
      }
      onEditMeasurement?.(entry);
    },
    [measurementMetric, onAddMeasurement, onEditMeasurement]
  );

  const listDescriptor = useMemo((): ListDescriptor | null => {
    if (isLedger) {
      return {
        items: ledgerListDays,
        filterSlot: null,
        renderRow: (day: LedgerListDay) => (
          <LedgerListRowContent day={day} units={units} todayStr={todayStr} />
        ),
        onRowClick: (day: LedgerListDay) => onOpenDayDetail?.(day.date),
        getRowAriaLabel: (day) => `Day summary for ${day.date}`,
        emptyMessage: 'No days recorded yet.',
      };
    }

    if (isActivity) {
      return {
        items: activityListItems,
        filterSlot: null,
        renderRow: (record: ActivityDayRecord) => (
          <ActivityListRowContent
            record={record}
            units={units}
            todayStr={todayStr}
          />
        ),
        onRowClick: (record) => onOpenActivityDay?.(record.date),
        getRowAriaLabel: (record) => `Activity on ${record.date}`,
        emptyMessage: 'No activity logged yet.',
        onAddClick: () => onOpenActivityDay?.(todayStr),
        addAriaLabel: 'Log activity for today',
      };
    }

    if (!isMeasurement) return null;

    const filteredItems =
      measurementMetric === 'heartRate' && hrListFilter === 'manual'
        ? sortedMeasurementEntries.filter(
            (entry) => entry.restingHrMethod === 'manual'
          )
        : sortedMeasurementEntries;

    const filterSlot =
      measurementMetric === 'heartRate' ? (
        <div
          role="group"
          aria-label="Heart rate source filter"
          className="relative grid grid-cols-2 rounded-xl p-0.5 bg-surface-highlight border border-border"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 rounded-lg bg-primary shadow-sm"
            style={{
              width: 'calc(50% - var(--spacing) * 0.5)',
              transform: `translate3d(${hrListFilter === 'manual' ? '100%' : '0%'}, 0, 0)`,
              transition: reducedMotion
                ? 'none'
                : `transform 200ms ${SLIDING_PILL_EASE}`,
            }}
          />
          <button
            type="button"
            onClick={() => setHrListFilter('all')}
            aria-pressed={hrListFilter === 'all'}
            className={`relative z-10 px-3 py-1.5 rounded-lg text-sm font-semibold text-center whitespace-nowrap transition-colors focus-ring ${
              hrListFilter === 'all'
                ? 'text-primary-foreground'
                : 'text-muted md:hover:text-foreground'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setHrListFilter('manual')}
            aria-pressed={hrListFilter === 'manual'}
            className={`relative z-10 px-3 py-1.5 rounded-lg text-sm font-semibold text-center whitespace-nowrap transition-colors focus-ring ${
              hrListFilter === 'manual'
                ? 'text-primary-foreground'
                : 'text-muted md:hover:text-foreground'
            }`}
          >
            Manual
          </button>
        </div>
      ) : null;

    return {
      items: filteredItems,
      filterSlot,
      renderRow: (entry: MeasurementEntry) => (
        <MeasurementListRowContent
          metric={measurementMetric}
          entry={entry}
          previousDelta={getDeltaForMeasurement(entry.date)}
          units={units}
        />
      ),
      onRowClick: openMeasurementForEntry,
      getRowAriaLabel: (entry) =>
        `${measurementMeta.singular} on ${entry.date}`,
      emptyMessage: measurementMeta.emptyListMessage,
      addAriaLabel: `Add ${measurementMeta.singular}`,
      onAddClick: () => onAddMeasurement?.(todayStr),
    };
  }, [
    activityListItems,
    getDeltaForMeasurement,
    hrListFilter,
    isActivity,
    isLedger,
    isMeasurement,
    ledgerListDays,
    measurementMeta.emptyListMessage,
    measurementMeta.singular,
    measurementMetric,
    onAddMeasurement,
    onOpenActivityDay,
    onOpenDayDetail,
    openMeasurementForEntry,
    sortedMeasurementEntries,
    todayStr,
    reducedMotion,
    units,
  ]);

  const onAddClick = listDescriptor?.onAddClick;
  const isTodayHidden = showListView && Boolean(onAddClick);

  useEffect(() => {
    if (calendarPaneRef.current) {
      calendarPaneRef.current.inert = showListView;
    }
  }, [showListView]);

  // Tracker day-panel derived values
  const dayMacros = useMemo(() => {
    if (isLedger || isMeasurement || !dayPanelDate) {
      return { calories: 0, protein: 0, carbs: 0, fats: 0 };
    }
    return getMacrosForDate(dayPanelDate, nutritionData);
  }, [dayPanelDate, isLedger, isMeasurement, nutritionData]);

  const hasDayData = useMemo(() => {
    if (isLedger || isMeasurement || !dayPanelDate) return false;
    const dateData = nutritionData[dayPanelDate] || {};
    return Object.values(dateData).some(
      (entries) => Array.isArray(entries) && entries.length > 0
    );
  }, [dayPanelDate, isLedger, isMeasurement, nutritionData]);

  const dayEntryCount = useMemo(() => {
    if (isLedger || isMeasurement || !dayPanelDate) return 0;
    const dateData = nutritionData[dayPanelDate] || {};
    return Object.values(dateData).reduce(
      (sum, entries) => sum + (Array.isArray(entries) ? entries.length : 0),
      0
    );
  }, [dayPanelDate, isLedger, isMeasurement, nutritionData]);

  const dayTargetVerdict = useMemo(() => {
    if (isLedger || isMeasurement || !dayPanelDate || !hasDayData) {
      return null;
    }
    return buildCalendarDayTargetVerdict({
      dateKey: dayPanelDate,
      todayKey: todayStr,
      intake: dayMacros.calories,
      snapshot: dailySnapshots[dayPanelDate],
      liveTargetCalories,
      tolerance: resolvedTolerance,
    });
  }, [
    dailySnapshots,
    dayMacros.calories,
    dayPanelDate,
    hasDayData,
    isLedger,
    isMeasurement,
    liveTargetCalories,
    resolvedTolerance,
    todayStr,
  ]);

  // Ledger day-panel derived values
  const ledgerDayPreview = useMemo(
    () =>
      isLedger && dayPanelDate
        ? buildDaySnapshotPreview(dailySnapshots[dayPanelDate])
        : null,
    [dailySnapshots, dayPanelDate, isLedger]
  );

  const previewMeasurements = useMemo(
    () =>
      isLedger && ledgerDayPreview
        ? {
            weight: getMeasurementForDate(
              weightEntries,
              ledgerDayPreview.date,
              'weight'
            ),
            bodyFat: getMeasurementForDate(
              bodyFatEntries,
              ledgerDayPreview.date,
              'bodyFat'
            ),
          }
        : { weight: null, bodyFat: null },
    [bodyFatEntries, isLedger, ledgerDayPreview, weightEntries]
  );

  const ledgerIntakeTarget = useMemo(
    () =>
      ledgerDayPreview
        ? getDayIntakeAgainstTarget({
            dateKey: ledgerDayPreview.date,
            todayKey: todayStr,
            intake: ledgerDayPreview.intake,
            snapshot: dailySnapshots[ledgerDayPreview.date],
            liveTargetCalories,
            tolerance: resolvedTolerance,
          })
        : null,
    [
      dailySnapshots,
      ledgerDayPreview,
      liveTargetCalories,
      resolvedTolerance,
      todayStr,
    ]
  );

  const ledgerMonthBalance = useMemo(
    () =>
      ledgerDayPreview
        ? getMonthBalanceThrough(
            dailySnapshots,
            ledgerDayPreview.date,
            todayStr
          )
        : null,
    [dailySnapshots, ledgerDayPreview, todayStr]
  );

  // Same-state content refresh cues
  const dayRefreshRef = useContentRefresh(dayPanelDate ?? null, {
    enabled: Boolean(activePreviewDate),
  });
  const monthRefreshRef = useContentRefresh(`${currentYear}-${currentMonth}`, {
    enabled: !activePreviewDate,
  });

  // --- Shared Month Navigation & Clamp ---
  const changeMonth = (month: number, year: number) => {
    if (isLedger) {
      onSelectDay?.(null);
    } else {
      setPreviewDate(null);
    }
    onMonthChange(month, year);
  };

  const handlePrevMonth = () => {
    setSlideDirection(-1);
    if (currentMonth === 0) {
      changeMonth(11, currentYear - 1);
    } else {
      changeMonth(currentMonth - 1, currentYear);
    }
  };

  const handleNextMonth = () => {
    if (!canGoNextMonth) return;
    setSlideDirection(1);
    if (currentMonth === 11) {
      changeMonth(0, currentYear + 1);
    } else {
      changeMonth(currentMonth + 1, currentYear);
    }
  };

  const handleMonthSelect = (month: number) => {
    if (
      currentYear > todayYear ||
      (currentYear === todayYear && month > todayMonth)
    ) {
      return;
    }
    setSlideDirection(month > currentMonth ? 1 : month < currentMonth ? -1 : 0);
    changeMonth(month, currentYear);
  };

  const handleYearSelect = (year: number) => {
    if (year > todayYear) return;
    const nextMonth =
      year === todayYear && currentMonth > todayMonth
        ? todayMonth
        : currentMonth;
    setSlideDirection(year > currentYear ? 1 : year < currentYear ? -1 : 0);
    changeMonth(nextMonth, year);
  };

  const handleTodayClick = () => {
    if (isLedger || isMeasurement || isActivity) {
      setSlideDirection(
        todayYear > currentYear ||
          (todayYear === currentYear && todayMonth > currentMonth)
          ? 1
          : -1
      );
      onMonthChange(todayMonth, todayYear);
      if (showListView) {
        handleViewTabChange('calendar');
      }
      if (isLedger) {
        onSelectDay?.(
          isValidDaySnapshot(dailySnapshots[todayStr]) ? todayStr : null
        );
      } else if (isActivity) {
        setPreviewDate(todayStr);
      } else {
        setPreviewDate(null);
      }
      return;
    }

    onMonthChange(todayMonth, todayYear);
    if (todayTimeoutRef.current !== null) {
      clearTimeout(todayTimeoutRef.current);
    }
    todayTimeoutRef.current = setTimeout(() => {
      todayTimeoutRef.current = null;
      onSelectDate?.(todayStr);
      onClose();
    }, 100);
  };

  // --- Cell & Dual-Panel Interactions ---
  const handleCellClick = (dateStr: DateKey) => {
    if (!dateStr || dateStr > todayStr) return;
    setFocusedDate(dateStr);
    if (isLedger) {
      onSelectDay?.(selectedDate === dateStr ? null : dateStr);
    } else {
      setPreviewDate((prev) => (prev === dateStr ? null : dateStr));
    }
  };

  /**
   * A tap that hits no control or day panel puts the month panel back. Disabled
   * buttons (greyed-out days) let the tap through, or they would swallow it.
   */
  const handleBackgroundClick = (event: MouseEvent) => {
    if (showListView || !activePreviewDate) return;
    if (
      event.target instanceof Element &&
      event.target.closest('button, [data-part="calendar-panel"]')
    ) {
      return;
    }
    setFocusedDate(null);
    if (isLedger) {
      onSelectDay?.(null);
    } else {
      setPreviewDate(null);
    }
  };

  const handleDayPanelClick = () => {
    if (!dayPanelDate || dayPanelDate > todayStr) return;
    if (isLedger) {
      onOpenDayDetail?.(dayPanelDate);
    } else if (isActivity) {
      onOpenActivityDay?.(dayPanelDate);
    } else if (isMeasurement) {
      const entry = measurementEntryMap.get(dayPanelDate) ?? null;
      if (entry) {
        openMeasurementForEntry(entry);
      } else {
        onAddMeasurement?.(dayPanelDate);
      }
    } else {
      onSelectDate?.(dayPanelDate);
      onClose();
    }
  };

  const handleOpenMonthListFromSummary = useCallback(() => {
    setListScope('month');
    handleViewTabChange('list');
  }, [handleViewTabChange]);

  const handleJumpToMonth = (month: number, year: number) => {
    setSlideDirection(
      year > currentYear || (year === currentYear && month > currentMonth)
        ? 1
        : -1
    );
    changeMonth(month, year);
  };

  // --- Shared Touch Swipe ---
  const onTouchStart = (event: TouchEvent) => {
    setTouchEnd(null);
    setTouchStart(event.targetTouches[0].clientX);
  };

  const onTouchMove = (event: TouchEvent) => {
    setTouchEnd(event.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (touchStart === null || touchEnd === null) return;
    const distance = touchStart - touchEnd;
    if (distance > MIN_SWIPE_DISTANCE && canGoNextMonth) {
      handleNextMonth();
    } else if (distance < -MIN_SWIPE_DISTANCE) {
      handlePrevMonth();
    }
  };

  const dayPreviewAriaLabel = isLedger
    ? ledgerDayPreview
      ? `Open day summary for ${ledgerDayPreview.date}`
      : undefined
    : isActivity
      ? dayPanelDate
        ? `Manage activity for ${formatDateLabel(dayPanelDate)}`
        : undefined
      : isMeasurement
        ? dayPanelDate
          ? measurementDayEntry
            ? `Edit ${measurementMeta.singular} for ${formatDateLabel(dayPanelDate)}`
            : `Log ${measurementMeta.singular} for ${formatDateLabel(dayPanelDate)}`
          : undefined
        : dayPanelDate
          ? `Select ${formatDateLabel(dayPanelDate)}`
          : undefined;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      contentClassName="w-full max-w-lg"
    >
      <div
        className="p-5 relative overflow-y-auto [&_button:disabled]:pointer-events-none"
        onClick={handleBackgroundClick}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between mb-4 gap-2">
          <h3 className="text-foreground font-black text-2xl flex items-center gap-2">
            {isLedger
              ? 'Daily Balance'
              : isActivity
                ? 'Activity'
                : isMeasurement
                  ? measurementMeta.title
                  : 'Calorie Tracker'}
          </h3>

          <div className="ml-auto flex items-center gap-2 shrink-0">
            {mode === 'tracker' && (
              <TrackerHeaderActions onOpenStats={onOpenStats} />
            )}

            {hasListView && (
              <div
                role="group"
                aria-label="History view mode"
                className="relative grid grid-cols-2 h-10 rounded-xl bg-surface-highlight ring-1 ring-inset ring-border overflow-hidden"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-1/2 rounded-xl bg-primary shadow-sm"
                  style={{
                    transform: `translate3d(${resolvedViewTab === 'list' ? '100%' : '0%'}, 0, 0)`,
                    transition: reducedMotion
                      ? 'none'
                      : `transform 200ms ${SLIDING_PILL_EASE}`,
                  }}
                />
                <button
                  type="button"
                  onClick={() => handleViewTabChange('calendar')}
                  aria-label="Calendar view"
                  aria-pressed={resolvedViewTab === 'calendar'}
                  className={`relative z-10 h-full px-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors focus-ring ${
                    resolvedViewTab === 'calendar'
                      ? 'text-primary-foreground'
                      : 'text-muted md:hover:text-foreground'
                  }`}
                >
                  <CalendarIcon size={16} aria-hidden="true" />
                  <span>Cal</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleViewTabChange('list')}
                  aria-label="List view"
                  aria-pressed={resolvedViewTab === 'list'}
                  className={`relative z-10 h-full px-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors focus-ring ${
                    resolvedViewTab === 'list'
                      ? 'text-primary-foreground'
                      : 'text-muted md:hover:text-foreground'
                  }`}
                >
                  <ListIcon size={16} aria-hidden="true" />
                  <span>List</span>
                </button>
              </div>
            )}

            {hasListView ? (
              <div className="grid">
                {onAddClick && (
                  <motion.button
                    type="button"
                    onClick={() => onAddClick()}
                    initial={false}
                    animate={{
                      opacity: showListView ? 1 : 0,
                      scale: showListView || reducedMotion ? 1 : 0.94,
                    }}
                    transition={{
                      duration: reducedMotion ? 0 : 0.16,
                      ease: VIEW_TRANSITION_EASE,
                    }}
                    whileHover={reducedMotion ? undefined : { scale: 1.02 }}
                    whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                    aria-label={listDescriptor?.addAriaLabel ?? 'Add entry'}
                    aria-hidden={!showListView}
                    tabIndex={showListView ? 0 : -1}
                    className={`row-start-1 col-start-1 h-10 px-3 bg-primary md:hover:brightness-110 text-primary-foreground rounded-xl font-semibold transition-colors flex items-center justify-center gap-1.5 text-sm border border-transparent press-feedback focus-ring ${
                      showListView ? '' : 'pointer-events-none'
                    }`}
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add
                  </motion.button>
                )}
                <motion.button
                  type="button"
                  onClick={handleTodayClick}
                  initial={false}
                  animate={{
                    opacity: isTodayHidden ? 0 : 1,
                    scale: !isTodayHidden || reducedMotion ? 1 : 0.94,
                  }}
                  transition={{
                    duration: reducedMotion ? 0 : 0.16,
                    ease: VIEW_TRANSITION_EASE,
                  }}
                  whileHover={reducedMotion ? undefined : { scale: 1.02 }}
                  whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                  aria-label={
                    isLedger || isMeasurement || isActivity
                      ? 'Jump to current month'
                      : 'Select today'
                  }
                  aria-hidden={isTodayHidden}
                  tabIndex={isTodayHidden ? -1 : 0}
                  className={`row-start-1 col-start-1 h-10 px-3 bg-primary md:hover:brightness-110 text-primary-foreground rounded-xl font-semibold transition-colors flex items-center justify-center gap-2 text-sm border border-transparent press-feedback focus-ring ${
                    isTodayHidden ? 'pointer-events-none' : ''
                  }`}
                >
                  <CalendarIcon size={16} />
                  Today
                </motion.button>
              </div>
            ) : (
              <motion.button
                type="button"
                onClick={handleTodayClick}
                whileHover={reducedMotion ? undefined : { scale: 1.02 }}
                whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                aria-label={
                  isLedger || isMeasurement || isActivity
                    ? 'Jump to current month'
                    : 'Select today'
                }
                className="h-10 px-3 bg-primary md:hover:brightness-110 text-primary-foreground rounded-xl font-semibold transition-colors flex items-center justify-center gap-2 text-sm border border-transparent press-feedback focus-ring"
              >
                <CalendarIcon size={16} />
                Today
              </motion.button>
            )}
          </div>
        </div>

        <div className="relative overflow-hidden">
          <motion.div
            ref={calendarPaneRef}
            initial={false}
            animate={{
              opacity: showListView ? 0 : 1,
              x: reducedMotion ? 0 : showListView ? -14 : 0,
            }}
            transition={{
              duration: reducedMotion ? 0 : 0.2,
              ease: VIEW_TRANSITION_EASE,
            }}
            aria-hidden={showListView}
            className={showListView ? 'pointer-events-none select-none' : ''}
          >
            {/* Month/Year navigation */}
            <CalendarMonthHeader
              currentMonth={currentMonth}
              currentYear={currentYear}
              yearRange={yearRange}
              monthNames={MONTH_NAMES}
              monthCounts={monthCounts}
              slideDirection={slideDirection}
              canGoNextMonth={canGoNextMonth}
              maxYear={todayYear}
              maxMonth={todayMonth}
              isModalOpen={isOpen && !showListView}
              onPrevMonth={handlePrevMonth}
              onNextMonth={handleNextMonth}
              onSelectMonth={handleMonthSelect}
              onSelectYear={handleYearSelect}
              className="mb-4"
            />

            {/* Day labels */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {WEEKDAY_LABELS.map((label, index) => (
                <div
                  key={`${label}-${index}`}
                  className={`text-[10px] text-center font-semibold ${
                    index === 0 ? 'text-accent-red' : 'text-muted'
                  }`}
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Calendar grid (swipeable between months) */}
            <div
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
              className="touch-pan-y select-none"
            >
              <div className="grid overflow-hidden">
                <AnimatePresence
                  initial={false}
                  custom={{ dir: slideDirection, reduced: reducedMotion }}
                >
                  <motion.div
                    key={`${currentYear}-${currentMonth}`}
                    custom={{ dir: slideDirection, reduced: reducedMotion }}
                    variants={MONTH_GRID_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{
                      duration: reducedMotion ? 0 : 0.18,
                      ease: VIEW_TRANSITION_EASE,
                    }}
                    className="row-start-1 col-start-1"
                  >
                    {weeks.map((week, weekIndex) => (
                      <div
                        key={weekIndex}
                        className="grid grid-cols-7 gap-1 mb-1"
                      >
                        {week.map((day) =>
                          day.kind === 'ledger' ? (
                            <LedgerCalendarCell
                              key={day.date}
                              day={day}
                              monthNames={MONTH_NAMES}
                              todayStr={todayStr}
                              isSelected={
                                day.isSelectable && day.date === selectedDate
                              }
                              isFocused={day.date === focusedDate}
                              onSelectCell={handleCellClick}
                              onFocusCell={setFocusedDate}
                            />
                          ) : day.kind === 'activity' ? (
                            <ActivityCalendarCell
                              key={day.date}
                              day={day}
                              monthNames={MONTH_NAMES}
                              todayStr={todayStr}
                              isSelected={day.date === previewDate}
                              isFocused={day.date === focusedDate}
                              onSelectCell={handleCellClick}
                              onFocusCell={setFocusedDate}
                            />
                          ) : day.kind === 'measurement' ? (
                            <MeasurementCalendarCell
                              key={day.date}
                              day={day}
                              monthNames={MONTH_NAMES}
                              todayStr={todayStr}
                              isSelected={day.date === previewDate}
                              isFocused={day.date === focusedDate}
                              onSelectCell={handleCellClick}
                              onFocusCell={setFocusedDate}
                            />
                          ) : (
                            <TrackerCalendarCell
                              key={day.date}
                              day={day}
                              monthNames={MONTH_NAMES}
                              todayStr={todayStr}
                              isSelected={day.date === selectedDate}
                              isFocused={day.date === focusedDate}
                              onSelectCell={handleCellClick}
                              onFocusCell={setFocusedDate}
                            />
                          )
                        )}
                      </div>
                    ))}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>

            {/* Legend strip */}
            <div className="flex items-center justify-center gap-3 pt-3 mt-3 border-t border-border text-[10px] text-muted flex-wrap">
              {isLedger ? (
                <LedgerCalendarLegend />
              ) : isActivity ? (
                <ActivityCalendarLegend />
              ) : isMeasurement ? (
                <MeasurementCalendarLegend metric={measurementMetric} />
              ) : (
                <TrackerCalendarLegend />
              )}
            </div>

            {/* Dual-mode panel: stacked constant-height crossfade */}
            <div
              data-part="calendar-panel"
              className={`grid mt-4 ${isMeasurement ? 'h-[104px]' : ''}`}
            >
              <motion.button
                type="button"
                onClick={handleDayPanelClick}
                initial={false}
                animate={{
                  opacity: activePreviewDate ? 1 : 0,
                  y: reducedMotion ? 0 : activePreviewDate ? 0 : 8,
                }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                aria-label={dayPreviewAriaLabel}
                aria-hidden={!activePreviewDate}
                tabIndex={activePreviewDate && !showListView ? 0 : -1}
                className={`row-start-1 col-start-1 overflow-hidden text-left bg-surface-highlight/40 rounded-xl border border-border ${
                  isMeasurement ? 'p-2.5' : 'p-3'
                } pressable-card focus-ring md:hover:border-accent-blue/50 transition-all ${
                  activePreviewDate ? '' : 'pointer-events-none'
                }`}
              >
                <div ref={dayRefreshRef} className="h-full flex flex-col">
                  {isLedger ? (
                    <LedgerDayPreviewContent
                      dayPanelPreview={ledgerDayPreview}
                      todayStr={todayStr}
                      intakeTarget={ledgerIntakeTarget}
                      monthBalance={ledgerMonthBalance}
                      showBodyFat={showBodyFat}
                      previewMeasurements={previewMeasurements}
                      onTargetTolerance={resolvedTolerance}
                      units={units}
                    />
                  ) : isActivity ? (
                    <ActivityDayPreviewContent
                      dayDetail={activityDayDetail}
                      todayStr={todayStr}
                      neatOverride={
                        dayPanelDate
                          ? (dailyNeatOverrides?.[dayPanelDate] ?? null)
                          : null
                      }
                      units={units}
                    />
                  ) : isMeasurement ? (
                    <MeasurementDayPreviewContent
                      metric={measurementMetric}
                      dateKey={dayPanelDate}
                      entry={measurementDayEntry}
                      previousDelta={measurementDayDelta}
                      units={units}
                    />
                  ) : (
                    <TrackerDayPreviewContent
                      dayPanelDate={dayPanelDate}
                      todayStr={todayStr}
                      hasDayData={hasDayData}
                      dayEntryCount={dayEntryCount}
                      dayMacros={dayMacros}
                      dayTargetVerdict={dayTargetVerdict}
                      units={units}
                    />
                  )}
                </div>
              </motion.button>

              {/* Month summary surface (hidden while a day is previewed) */}
              <motion.div
                initial={false}
                animate={{
                  opacity: activePreviewDate ? 0 : 1,
                  y: reducedMotion ? 0 : activePreviewDate ? -8 : 0,
                }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}
                aria-hidden={Boolean(activePreviewDate)}
                className={`row-start-1 col-start-1 overflow-hidden bg-surface-highlight/40 rounded-xl border border-border ${
                  isMeasurement ? 'p-2.5' : 'p-3'
                } ${activePreviewDate ? 'pointer-events-none' : ''}`}
              >
                <div ref={monthRefreshRef} className="h-full flex flex-col">
                  {isLedger && monthTargetSummary && (
                    <LedgerMonthSummaryContent
                      monthNames={MONTH_NAMES}
                      monthSummary={monthTargetSummary}
                      listedDays={monthCounts?.[currentMonth] ?? 0}
                      nearestMonths={nearestMonths}
                      showBodyFat={showBodyFat}
                      isCovered={Boolean(activePreviewDate)}
                      onJumpToMonth={handleJumpToMonth}
                      onOpenMonthList={handleOpenMonthListFromSummary}
                      onOpenRollingBalance={onOpenRollingBalance}
                      units={units}
                    />
                  )}
                  {activityMonthSummary && (
                    <ActivityMonthSummaryContent
                      monthNames={MONTH_NAMES}
                      monthSummary={activityMonthSummary}
                      stepGoal={stepGoal}
                      isCovered={Boolean(activePreviewDate)}
                      onOpenStepTracker={onOpenStepTracker}
                      nearestMonths={nearestMonths}
                      units={units}
                      onJumpToMonth={handleJumpToMonth}
                      onOpenMonthList={handleOpenMonthListFromSummary}
                    />
                  )}
                  {measurementMonthStats && (
                    <MeasurementMonthSummaryContent
                      metric={measurementMetric}
                      monthNames={MONTH_NAMES}
                      currentMonth={currentMonth}
                      currentYear={currentYear}
                      monthStats={measurementMonthStats}
                      nearestMonths={nearestMonths}
                      units={units}
                      onJumpToMonth={handleJumpToMonth}
                      onOpenMonthList={handleOpenMonthListFromSummary}
                    />
                  )}
                  {monthTargetSummary && trackerMonthlyInsights && (
                    <TrackerMonthSummaryContent
                      monthNames={MONTH_NAMES}
                      currentMonth={currentMonth}
                      currentYear={currentYear}
                      monthTargetSummary={monthTargetSummary}
                      monthlyInsights={trackerMonthlyInsights}
                      units={units}
                    />
                  )}
                </div>
              </motion.div>
            </div>
          </motion.div>

          <AnimatePresence initial={false}>
            {showListView && listDescriptor && (
              <motion.div
                key="calendar-list-pane"
                initial={{ opacity: 0, x: reducedMotion ? 0 : 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: reducedMotion ? 0 : 14 }}
                transition={{
                  duration: reducedMotion ? 0 : 0.2,
                  ease: VIEW_TRANSITION_EASE,
                }}
                className="absolute inset-0 flex flex-col"
              >
                <CalendarListView
                  items={listDescriptor.items}
                  currentYear={currentYear}
                  currentMonth={currentMonth}
                  monthNames={MONTH_NAMES}
                  scope={listScope}
                  onScopeChange={setListScope}
                  filterSlot={listDescriptor.filterSlot}
                  renderRow={listDescriptor.renderRow}
                  onRowClick={listDescriptor.onRowClick}
                  getRowAriaLabel={listDescriptor.getRowAriaLabel}
                  emptyMessage={listDescriptor.emptyMessage}
                  heightClassName="h-full"
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Close Button */}
        <motion.button
          type="button"
          onClick={onClose}
          whileHover={reducedMotion ? undefined : { scale: 1.02 }}
          whileTap={reducedMotion ? undefined : { scale: 0.98 }}
          className="w-full mt-5 px-4 py-3 bg-surface-highlight md:hover:bg-surface text-foreground rounded-lg font-semibold transition-colors focus-ring"
        >
          Close
        </motion.button>
      </div>
    </ModalShell>
  );
};
