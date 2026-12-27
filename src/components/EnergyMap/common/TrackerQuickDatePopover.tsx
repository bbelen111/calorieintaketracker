import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Calendar,
  CalendarDays,
  ChartColumnBig,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { MEAL_TYPE_ORDER } from '../../../constants/meal/mealTypes.ts';
import { formatDateKeyUtc } from '../../../utils/data/dateKeys.ts';
import { getDayIntakeProgress } from '../../../utils/calculations/dayLedgerPresentation.ts';
import { getNutritionTotalsForDate } from '../../../utils/phases/phases.ts';
import {
  BASE_Z_INDEX,
  modalStackManager,
  queueTask,
} from '../../../utils/visuals/modalStack.ts';
import { HeroProgressOutline } from './HeroProgressOutline.tsx';
import { SmoothHeight } from './SmoothHeight.tsx';
import type {
  MouseEvent,
  PointerEvent,
  RefObject,
  TouchEvent,
  WheelEvent,
} from 'react';
import type { Easing } from 'framer-motion';
import type { NutritionData } from '../../../types/food.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { DailySnapshots } from '../../../types/snapshots.ts';

type SubPicker = 'month' | 'year';

interface CalendarCell {
  dateKey: DateKey;
  day: number;
  isGhost: boolean;
  ghostMonthAbbr: string;
  isFuture: boolean;
}

interface CellMetadata {
  hasEntries: boolean;
  progress: number | null;
}

interface TrackerQuickDatePopoverProps {
  isOpen: boolean;
  onClose?: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  selectedDate?: string | null;
  todayKey: DateKey;
  onSelectDate?: (dateKey: DateKey) => void;
  onOpenCalendar?: () => void;
  onOpenStats?: () => void;
  nutritionData?: NutritionData;
  dailySnapshots?: DailySnapshots;
  liveTargetCalories?: number;
  reducedMotion?: boolean;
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

const SHORT_MONTH_NAMES = MONTH_NAMES.map((name) => name.slice(0, 3));
const WEEKDAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const POPOVER_RIM_STROKE_PX = 2;
const POPOVER_RIM_RADIUS_PX = 5.75; // concentric inside `rounded-lg` (6.75px at 13.5px root) with border-0
const FALLBACK_ANCHOR_BOX = { top: 80, left: 16, width: 320 };
const SWIPE_THRESHOLD_PX = 40;
const DISMISS_SWIPE_PX = 10;
const YEAR_GRID_SIZE = 8;
const MONTH_SLIDE_EASE: Easing = [0.22, 1, 0.36, 1];

const monthGridVariants = {
  enter: (dir: number) => ({
    opacity: 0,
    x: dir ? dir * 24 : 0,
  }),
  center: {
    opacity: 1,
    x: 0,
  },
  exit: (dir: number) => ({
    opacity: 0,
    x: dir ? dir * -24 : 0,
  }),
};

const headerTextVariants = {
  enter: (dir: number) => ({
    opacity: 0,
    y: dir ? dir * 8 : 0,
  }),
  center: {
    opacity: 1,
    y: 0,
  },
  exit: (dir: number) => ({
    opacity: 0,
    y: dir ? dir * -8 : 0,
  }),
};

const modeVariants = {
  enter: (dir: number) => ({
    opacity: 0,
    scale: dir > 0 ? 0.94 : dir < 0 ? 1.03 : 0.97,
  }),
  center: {
    opacity: 1,
    scale: 1,
  },
  exit: (dir: number) => ({
    opacity: 0,
    scale: dir > 0 ? 1.03 : dir < 0 ? 0.94 : 0.97,
  }),
};

const parseYearMonth = (dateKey: string | null | undefined) => {
  const [yearStr, monthStr] = String(dateKey || '').split('-');
  const year = Number(yearStr);
  const month = Number(monthStr) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return { year: 2026, month: 0 };
  }
  return { year, month: Math.max(0, Math.min(11, month)) };
};

const hasEntriesForDate = (
  nutritionData: NutritionData | null | undefined,
  dateKey: DateKey
) => {
  const dayData = nutritionData?.[dateKey];
  if (!dayData || typeof dayData !== 'object') return false;
  return MEAL_TYPE_ORDER.some((mealTypeId) => {
    const entries = dayData[mealTypeId];
    return Array.isArray(entries) && entries.length > 0;
  });
};

const formatCellAriaDate = (dateKey: string) =>
  new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

const buildCalendarCells = (year: number, month: number, todayKey: string) => {
  const firstDay = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  const daysInMonth = lastDay.getUTCDate();
  const startingDayOfWeek = firstDay.getUTCDay();
  const cells: CalendarCell[] = [];

  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  const prevMonthDays = new Date(
    Date.UTC(prevYear, prevMonth + 1, 0)
  ).getUTCDate();

  for (let i = startingDayOfWeek - 1; i >= 0; i--) {
    const day = prevMonthDays - i;
    const dateKey = formatDateKeyUtc(
      new Date(Date.UTC(prevYear, prevMonth, day))
    )!;
    cells.push({
      dateKey,
      day,
      isGhost: true,
      ghostMonthAbbr: SHORT_MONTH_NAMES[prevMonth],
      isFuture: dateKey > todayKey,
    });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = formatDateKeyUtc(new Date(Date.UTC(year, month, day)))!;
    cells.push({
      dateKey,
      day,
      isGhost: false,
      ghostMonthAbbr: '',
      isFuture: dateKey > todayKey,
    });
  }

  const remaining = 42 - cells.length;
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;

  for (let day = 1; day <= remaining; day++) {
    const dateKey = formatDateKeyUtc(
      new Date(Date.UTC(nextYear, nextMonth, day))
    )!;
    cells.push({
      dateKey,
      day,
      isGhost: true,
      ghostMonthAbbr: SHORT_MONTH_NAMES[nextMonth],
      isFuture: dateKey > todayKey,
    });
  }

  return cells;
};

const computeYearOptions = (viewYear: number, todayYear: number) => {
  const endYear = Math.min(todayYear, Math.max(viewYear + 2, todayYear));
  const startYear = endYear - (YEAR_GRID_SIZE - 1);
  return Array.from({ length: YEAR_GRID_SIZE }, (_, idx) => startYear + idx);
};

export const TrackerQuickDatePopover = ({
  isOpen,
  onClose,
  anchorRef,
  selectedDate,
  todayKey,
  onSelectDate,
  onOpenCalendar,
  onOpenStats,
  nutritionData = {},
  dailySnapshots = {},
  liveTargetCalories = 2500,
  reducedMotion = false,
}: TrackerQuickDatePopoverProps) => {
  const { year: todayYear, month: todayMonth } = useMemo(
    () => parseYearMonth(todayKey),
    [todayKey]
  );

  const initialYM = parseYearMonth(selectedDate || todayKey);
  const [viewYear, setViewYear] = useState(initialYM.year);
  const [viewMonth, setViewMonth] = useState(initialYM.month);
  const [subPicker, setSubPicker] = useState<SubPicker | null>(null); // null | 'month' | 'year'
  const [monthDirection, setMonthDirection] = useState(0);
  const [modeDirection, setModeDirection] = useState(0);
  const [wasOpen, setWasOpen] = useState(false);
  const [anchorBox, setAnchorBox] = useState(FALLBACK_ANCHOR_BOX);
  const [zIndex, setZIndex] = useState(BASE_Z_INDEX + 2);

  const touchStartXRef = useRef<number | null>(null);
  const touchEndXRef = useRef<number | null>(null);
  const backdropGestureRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    dismissed: false,
  });
  const wheelDismissedRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Sync viewed month/year to selectedDate whenever the popover opens (no effect setState).
  if (isOpen && !wasOpen) {
    setWasOpen(true);
    const nextYM = parseYearMonth(selectedDate || todayKey);
    setViewYear(nextYM.year);
    setViewMonth(nextYM.month);
    setSubPicker(null);
    setMonthDirection(0);
    setModeDirection(0);
  } else if (!isOpen && wasOpen) {
    setWasOpen(false);
    setSubPicker(null);
    setMonthDirection(0);
    setModeDirection(0);
  }

  // Anchor positioning relative to the month bar.
  useLayoutEffect(() => {
    if (!isOpen || typeof window === 'undefined') return undefined;

    const updatePosition = () => {
      const rect = anchorRef?.current?.getBoundingClientRect?.();
      if (!rect || rect.width <= 0) {
        setAnchorBox(FALLBACK_ANCHOR_BOX);
        return;
      }
      const width = Math.min(rect.width, Math.max(240, window.innerWidth - 16));
      const left = Math.max(
        8,
        Math.min(rect.left, window.innerWidth - width - 8)
      );
      const top = Math.max(8, rect.bottom + 8);
      setAnchorBox({ top, left, width });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [isOpen, anchorRef]);

  // Register on shared modal stack so Escape and Android hardware back dismiss cleanly.
  useEffect(() => {
    if (!isOpen) return undefined;

    backdropGestureRef.current = {
      active: false,
      startX: 0,
      startY: 0,
      dismissed: false,
    };
    wheelDismissedRef.current = false;

    let active = true;
    const { id, zIndex: assignedZ } = modalStackManager.register(false);
    queueTask(() => {
      if (active) setZIndex(assignedZ);
    });
    modalStackManager.setCloseHandler(id, () => {
      onCloseRef.current?.();
      return true;
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalStackManager.getTopModal().id === id) {
        event.preventDefault();
        onCloseRef.current?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', handleKeyDown);
      modalStackManager.unregister(id);
    };
  }, [isOpen]);

  const canGoNextMonth =
    viewYear < todayYear || (viewYear === todayYear && viewMonth < todayMonth);

  const handlePrevMonth = useCallback(() => {
    setMonthDirection(-1);
    setViewMonth((prevMonth) => {
      if (prevMonth === 0) {
        setViewYear((prevYear) => prevYear - 1);
        return 11;
      }
      return prevMonth - 1;
    });
  }, []);

  const handleNextMonth = useCallback(() => {
    if (!canGoNextMonth) return;
    setMonthDirection(1);
    setViewMonth((prevMonth) => {
      if (prevMonth === 11) {
        setViewYear((prevYear) => prevYear + 1);
        return 0;
      }
      return prevMonth + 1;
    });
  }, [canGoNextMonth]);

  const handleToggleSubPicker = useCallback((target: SubPicker) => {
    setSubPicker((prev) => {
      const next = prev === target ? null : target;
      if (next === null) {
        setModeDirection(-1);
      } else if (prev === null) {
        setModeDirection(1);
      } else {
        setModeDirection(0);
      }
      return next;
    });
  }, []);

  const handleMonthPick = (monthIndex: number) => {
    const isFutureMonth =
      viewYear > todayYear ||
      (viewYear === todayYear && monthIndex > todayMonth);
    if (isFutureMonth) return;
    setMonthDirection(
      monthIndex > viewMonth ? 1 : monthIndex < viewMonth ? -1 : 0
    );
    setModeDirection(-1);
    setViewMonth(monthIndex);
    setSubPicker(null);
  };

  const handleYearPick = (year: number) => {
    if (year > todayYear) return;
    setMonthDirection(year > viewYear ? 1 : year < viewYear ? -1 : 0);
    setModeDirection(-1);
    setViewYear(year);
    if (year === todayYear && viewMonth > todayMonth) {
      setViewMonth(todayMonth);
    }
    setSubPicker(null);
  };

  const handleDaySelect = (dateKey: DateKey) => {
    if (!dateKey || dateKey > todayKey) return;
    onSelectDate?.(dateKey);
    onClose?.();
  };

  const handleJumpToday = () => {
    onSelectDate?.(todayKey);
    onClose?.();
  };

  const handleOpenCalendar = () => {
    onClose?.();
    onOpenCalendar?.();
  };

  const handleOpenStats = () => {
    onClose?.();
    onOpenStats?.();
  };

  const handleTouchStart = (event: TouchEvent) => {
    event.stopPropagation();
    touchEndXRef.current = null;
    touchStartXRef.current = event.targetTouches?.[0]?.clientX ?? null;
  };

  const handleTouchMove = (event: TouchEvent) => {
    event.stopPropagation();
    touchEndXRef.current = event.targetTouches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: TouchEvent) => {
    event.stopPropagation();
    const startX = touchStartXRef.current;
    const endX = touchEndXRef.current;
    touchStartXRef.current = null;
    touchEndXRef.current = null;
    if (startX == null || endX == null) return;
    const distance = startX - endX;
    if (distance > SWIPE_THRESHOLD_PX) {
      handleNextMonth();
    } else if (distance < -SWIPE_THRESHOLD_PX) {
      handlePrevMonth();
    }
  };

  const calendarCells = useMemo(
    () => buildCalendarCells(viewYear, viewMonth, todayKey),
    [viewYear, viewMonth, todayKey]
  );

  const yearOptions = useMemo(
    () => computeYearOptions(viewYear, todayYear),
    [viewYear, todayYear]
  );

  const cellMetadata = useMemo(() => {
    let loggedDaysCount = 0;
    const byDate: Record<string, CellMetadata> = {};

    calendarCells.forEach((cell) => {
      if (cell.isGhost || cell.isFuture) return;
      const hasEntries = hasEntriesForDate(nutritionData, cell.dateKey);
      if (hasEntries) loggedDaysCount += 1;
      const progress = getDayIntakeProgress({
        dateKey: cell.dateKey,
        todayKey,
        intake: getNutritionTotalsForDate(nutritionData, cell.dateKey).calories,
        snapshot: dailySnapshots?.[cell.dateKey],
        liveTargetCalories,
      });
      byDate[cell.dateKey] = { hasEntries, progress };
    });

    return { loggedDaysCount, byDate };
  }, [
    calendarCells,
    nutritionData,
    dailySnapshots,
    liveTargetCalories,
    todayKey,
  ]);

  const handleBackdropTouchStart = (event: TouchEvent) => {
    event.stopPropagation();
    const touch = event.touches?.[0] ?? event.targetTouches?.[0];
    backdropGestureRef.current = {
      active: Boolean(touch),
      startX: touch?.clientX ?? 0,
      startY: touch?.clientY ?? 0,
      dismissed: false,
    };
  };

  const handleBackdropTouchMove = (event: TouchEvent) => {
    event.stopPropagation();
    const state = backdropGestureRef.current;
    if (!state.active || state.dismissed) return;
    const touch = event.touches?.[0] ?? event.targetTouches?.[0];
    if (!touch) return;
    const distance = Math.hypot(
      touch.clientX - state.startX,
      touch.clientY - state.startY
    );
    if (distance >= DISMISS_SWIPE_PX) {
      state.dismissed = true;
      state.active = false;
      onClose?.();
    }
  };

  const handleBackdropTouchEnd = (event: TouchEvent) => {
    event.stopPropagation();
    const state = backdropGestureRef.current;
    if (!state.active || state.dismissed) return;
    state.dismissed = true;
    state.active = false;
    event.preventDefault();
    onClose?.();
  };

  const handleBackdropPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    event.stopPropagation();
    backdropGestureRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      dismissed: false,
    };
  };

  const handleBackdropPointerMove = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const state = backdropGestureRef.current;
    if (!state.active || state.dismissed) return;
    const distance = Math.hypot(
      event.clientX - state.startX,
      event.clientY - state.startY
    );
    if (distance >= DISMISS_SWIPE_PX) {
      state.dismissed = true;
      state.active = false;
      onClose?.();
    }
  };

  const handleBackdropPointerEnd = () => {
    backdropGestureRef.current.active = false;
  };

  const handleBackdropClick = (event: MouseEvent) => {
    event.stopPropagation();
    if (backdropGestureRef.current.dismissed) {
      backdropGestureRef.current.dismissed = false;
      return;
    }
    onClose?.();
  };

  const handleBackdropWheel = (event: WheelEvent) => {
    event.stopPropagation();
    if (wheelDismissedRef.current) return;
    wheelDismissedRef.current = true;
    onClose?.();
  };

  if (typeof document === 'undefined') return null;

  const activeMode = subPicker ?? 'days';
  const isViewingToday =
    selectedDate === todayKey &&
    viewYear === todayYear &&
    viewMonth === todayMonth;
  const headerSlideDir = reducedMotion ? 0 : monthDirection;
  const gridSlideDir = reducedMotion ? 0 : monthDirection;
  const modeAnimDir = reducedMotion ? 0 : modeDirection;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="quick-date-backdrop"
            aria-hidden="true"
            data-testid="quick-date-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: reducedMotion ? 0 : 0.16,
              ease: 'easeOut',
            }}
            onTouchStart={handleBackdropTouchStart}
            onTouchMove={handleBackdropTouchMove}
            onTouchEnd={handleBackdropTouchEnd}
            onTouchCancel={handleBackdropPointerEnd}
            onPointerDown={handleBackdropPointerDown}
            onPointerMove={handleBackdropPointerMove}
            onPointerUp={handleBackdropPointerEnd}
            onPointerCancel={handleBackdropPointerEnd}
            onClick={handleBackdropClick}
            onWheel={handleBackdropWheel}
            className="fixed inset-0 bg-black/50 touch-none"
            style={{ zIndex: zIndex - 1 }}
          />
          <motion.div
            key="quick-date-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Quick date picker"
            initial={
              reducedMotion
                ? { opacity: 1 }
                : { opacity: 0, y: -8, scale: 0.97 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              reducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -6, scale: 0.97 }
            }
            transition={{
              duration: reducedMotion ? 0 : 0.18,
              ease: MONTH_SLIDE_EASE,
            }}
            onTouchStart={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            className="fixed rounded-2xl bg-surface border border-border p-3.5 shadow-2xl select-none"
            style={{
              top: anchorBox.top,
              left: anchorBox.left,
              width: anchorBox.width,
              zIndex,
              transformOrigin: 'top center',
              willChange: 'transform, opacity',
            }}
          >
            {/* Header Row: < Month • Year > */}
            <div className="flex items-center justify-between gap-2 mb-3">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Previous month"
                className="p-2 rounded-xl bg-surface-highlight/75 border border-border/75 text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
              >
                <ChevronLeft size={18} aria-hidden="true" />
              </button>

              <div className="flex-1 min-w-0 grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                <div className="flex justify-end min-w-0">
                  <button
                    type="button"
                    onClick={() => handleToggleSubPicker('month')}
                    aria-label="Select month"
                    aria-expanded={subPicker === 'month'}
                    className={`px-1.5 py-0.5 rounded-lg text-lg font-bold underline underline-offset-4 transition-colors duration-150 focus-ring whitespace-nowrap ${
                      subPicker === 'month'
                        ? 'bg-accent-blue/15 text-accent-blue'
                        : 'text-foreground md:hover:text-accent-blue'
                    }`}
                  >
                    <span className="inline-flex overflow-hidden align-bottom">
                      <AnimatePresence
                        mode="wait"
                        initial={false}
                        custom={headerSlideDir}
                      >
                        <motion.span
                          key={`hdr-m-${viewMonth}`}
                          custom={headerSlideDir}
                          variants={headerTextVariants}
                          initial={reducedMotion ? false : 'enter'}
                          animate="center"
                          exit={reducedMotion ? { opacity: 0 } : 'exit'}
                          transition={{
                            duration: reducedMotion ? 0 : 0.11,
                            ease: MONTH_SLIDE_EASE,
                          }}
                          className="inline-block"
                        >
                          {MONTH_NAMES[viewMonth]}
                        </motion.span>
                      </AnimatePresence>
                    </span>
                  </button>
                </div>
                <span
                  aria-hidden="true"
                  className="text-muted pointer-events-none select-none"
                >
                  •
                </span>
                <div className="flex justify-start min-w-0">
                  <button
                    type="button"
                    onClick={() => handleToggleSubPicker('year')}
                    aria-label="Select year"
                    aria-expanded={subPicker === 'year'}
                    className={`px-1.5 py-0.5 rounded-lg text-lg font-bold underline underline-offset-4 transition-colors duration-150 focus-ring whitespace-nowrap ${
                      subPicker === 'year'
                        ? 'bg-accent-blue/15 text-accent-blue'
                        : 'text-foreground md:hover:text-accent-blue'
                    }`}
                  >
                    <span className="inline-flex overflow-hidden align-bottom">
                      <AnimatePresence
                        mode="wait"
                        initial={false}
                        custom={headerSlideDir}
                      >
                        <motion.span
                          key={`hdr-y-${viewYear}`}
                          custom={headerSlideDir}
                          variants={headerTextVariants}
                          initial={reducedMotion ? false : 'enter'}
                          animate="center"
                          exit={reducedMotion ? { opacity: 0 } : 'exit'}
                          transition={{
                            duration: reducedMotion ? 0 : 0.11,
                            ease: MONTH_SLIDE_EASE,
                          }}
                          className="inline-block"
                        >
                          {viewYear}
                        </motion.span>
                      </AnimatePresence>
                    </span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleNextMonth}
                disabled={!canGoNextMonth}
                aria-disabled={!canGoNextMonth}
                aria-label="Next month"
                className={`p-2 rounded-xl border border-border/75 transition-colors focus-ring ${
                  canGoNextMonth
                    ? 'bg-surface-highlight/75 text-foreground pressable-inline md:hover:bg-surface-highlight'
                    : 'bg-surface-highlight/40 text-muted/60 opacity-40 cursor-default'
                }`}
              >
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </div>

            {/* Body: SmoothHeight glides between Month, Year, and 6-week Day Grid */}
            <SmoothHeight>
              <div className="relative overflow-hidden">
                <AnimatePresence
                  mode="popLayout"
                  initial={false}
                  custom={modeAnimDir}
                >
                  {activeMode === 'month' ? (
                    <motion.div
                      key="mode-month"
                      custom={modeAnimDir}
                      variants={modeVariants}
                      initial={reducedMotion ? false : 'enter'}
                      animate="center"
                      exit={reducedMotion ? { opacity: 0, scale: 1 } : 'exit'}
                      transition={{
                        duration: reducedMotion ? 0 : 0.18,
                        ease: MONTH_SLIDE_EASE,
                      }}
                      style={{ willChange: 'transform, opacity' }}
                      className="grid grid-cols-3 gap-1.5 py-2"
                    >
                      {SHORT_MONTH_NAMES.map((shortMonth, idx) => {
                        const isFutureMonth =
                          viewYear > todayYear ||
                          (viewYear === todayYear && idx > todayMonth);
                        const isCurrent = idx === viewMonth;
                        return (
                          <button
                            key={shortMonth}
                            type="button"
                            disabled={isFutureMonth}
                            aria-disabled={isFutureMonth}
                            onClick={() => handleMonthPick(idx)}
                            className={`py-2.5 rounded-lg text-xs font-semibold border transition-colors focus-ring ${
                              isFutureMonth
                                ? 'bg-surface-highlight/25 border-border/40 text-muted/45 cursor-default'
                                : isCurrent
                                  ? 'bg-primary border-accent-blue text-primary-foreground'
                                  : 'bg-surface-highlight/65 border-border/60 text-foreground pressable-inline md:hover:bg-surface-highlight'
                            }`}
                          >
                            {shortMonth}
                          </button>
                        );
                      })}
                    </motion.div>
                  ) : activeMode === 'year' ? (
                    <motion.div
                      key="mode-year"
                      custom={modeAnimDir}
                      variants={modeVariants}
                      initial={reducedMotion ? false : 'enter'}
                      animate="center"
                      exit={reducedMotion ? { opacity: 0, scale: 1 } : 'exit'}
                      transition={{
                        duration: reducedMotion ? 0 : 0.18,
                        ease: MONTH_SLIDE_EASE,
                      }}
                      style={{ willChange: 'transform, opacity' }}
                      className="grid grid-cols-4 gap-1.5 py-3"
                    >
                      {yearOptions.map((year) => {
                        const isFutureYear = year > todayYear;
                        const isCurrent = year === viewYear;
                        return (
                          <button
                            key={year}
                            type="button"
                            disabled={isFutureYear}
                            aria-disabled={isFutureYear}
                            onClick={() => handleYearPick(year)}
                            className={`py-3 rounded-lg text-xs font-semibold border transition-colors focus-ring ${
                              isFutureYear
                                ? 'bg-surface-highlight/25 border-border/40 text-muted/45 cursor-default'
                                : isCurrent
                                  ? 'bg-primary border-accent-blue text-primary-foreground'
                                  : 'bg-surface-highlight/65 border-border/60 text-foreground pressable-inline md:hover:bg-surface-highlight'
                            }`}
                          >
                            {year}
                          </button>
                        );
                      })}
                    </motion.div>
                  ) : (
                    <motion.div
                      key="mode-days"
                      custom={modeAnimDir}
                      variants={modeVariants}
                      initial={reducedMotion ? false : 'enter'}
                      animate="center"
                      exit={reducedMotion ? { opacity: 0, scale: 1 } : 'exit'}
                      transition={{
                        duration: reducedMotion ? 0 : 0.18,
                        ease: MONTH_SLIDE_EASE,
                      }}
                      style={{ willChange: 'transform, opacity' }}
                      onTouchStart={handleTouchStart}
                      onTouchMove={handleTouchMove}
                      onTouchEnd={handleTouchEnd}
                      className="touch-pan-y"
                    >
                      <div className="grid grid-cols-7 gap-1 mb-1">
                        {WEEKDAY_LABELS.map((label, idx) => (
                          <div
                            key={`${label}-${idx}`}
                            className={`text-xs text-center font-semibold pb-1 ${
                              idx === 0 ? 'text-accent-red' : 'text-muted'
                            }`}
                          >
                            {label}
                          </div>
                        ))}
                      </div>
                      <div className="relative overflow-hidden">
                        <AnimatePresence
                          mode="popLayout"
                          initial={false}
                          custom={gridSlideDir}
                        >
                          <motion.div
                            key={`${viewYear}-${viewMonth}`}
                            custom={gridSlideDir}
                            variants={monthGridVariants}
                            initial={reducedMotion ? false : 'enter'}
                            animate="center"
                            exit={reducedMotion ? { opacity: 0, x: 0 } : 'exit'}
                            transition={{
                              duration: reducedMotion ? 0 : 0.2,
                              ease: MONTH_SLIDE_EASE,
                            }}
                            style={{ willChange: 'transform, opacity' }}
                            className="grid grid-cols-7 gap-1"
                          >
                            {calendarCells.map((cell) => {
                              if (cell.isGhost) {
                                return (
                                  <div
                                    key={cell.dateKey}
                                    aria-hidden="true"
                                    className="relative aspect-square rounded-lg border-2 border-border/25 bg-surface/30 flex flex-col items-center justify-center cursor-default"
                                  >
                                    <span className="text-sm font-bold leading-none text-muted/45">
                                      {cell.day}
                                    </span>
                                    <span className="text-[9px] font-medium leading-none text-muted/45 absolute bottom-0.5">
                                      {cell.ghostMonthAbbr}
                                    </span>
                                  </div>
                                );
                              }

                              const isSelected = cell.dateKey === selectedDate;
                              const isToday = cell.dateKey === todayKey;
                              const meta =
                                cellMetadata.byDate[cell.dateKey] ||
                                ({} as Partial<CellMetadata>);
                              const hasEntries = Boolean(meta.hasEntries);
                              const progress = meta.progress ?? null;
                              const hasProgress =
                                !cell.isFuture && progress != null;

                              let cellClasses = '';
                              let textClasses = 'text-foreground';
                              if (hasProgress) {
                                if (isSelected) {
                                  cellClasses =
                                    'border-0 bg-accent-blue shadow-lg active:scale-95';
                                  textClasses = 'text-primary-foreground';
                                } else {
                                  cellClasses =
                                    'border-0 bg-surface-highlight md:hover:bg-surface active:scale-95';
                                  textClasses = isToday
                                    ? 'text-accent-blue'
                                    : 'text-foreground';
                                }
                              } else if (cell.isFuture) {
                                cellClasses =
                                  'border-2 bg-surface-highlight/30 border-border/55 cursor-default';
                                textClasses = 'text-muted/75';
                              } else if (isSelected) {
                                cellClasses =
                                  'border-2 bg-accent-blue border-accent-blue/70 ring-2 ring-accent-blue/40 shadow-lg active:scale-95';
                                textClasses = 'text-primary-foreground';
                              } else if (hasEntries) {
                                cellClasses = `border-2 bg-surface-highlight ${
                                  isToday
                                    ? 'border-accent-blue'
                                    : 'border-border'
                                } md:hover:bg-surface active:scale-95`;
                                textClasses = isToday
                                  ? 'text-accent-blue'
                                  : 'text-foreground';
                              } else {
                                cellClasses = `border-2 bg-surface-highlight/80 ${
                                  isToday
                                    ? 'border-accent-blue'
                                    : 'border-border'
                                } md:hover:bg-surface-highlight active:scale-95`;
                                textClasses = isToday
                                  ? 'text-accent-blue'
                                  : 'text-foreground';
                              }

                              return (
                                <button
                                  key={cell.dateKey}
                                  type="button"
                                  disabled={cell.isFuture}
                                  aria-disabled={cell.isFuture}
                                  aria-label={`${formatCellAriaDate(cell.dateKey)}${
                                    hasEntries ? ' (has entries)' : ''
                                  }`}
                                  aria-pressed={isSelected}
                                  data-date={cell.dateKey}
                                  onClick={() => handleDaySelect(cell.dateKey)}
                                  className={`relative aspect-square rounded-lg flex flex-col items-center justify-center transition-all focus-ring ${cellClasses}`}
                                >
                                  {hasProgress && (
                                    <HeroProgressOutline
                                      progress={progress}
                                      radius={POPOVER_RIM_RADIUS_PX}
                                      strokeWidth={POPOVER_RIM_STROKE_PX}
                                      colorVar={
                                        isSelected
                                          ? '--accent-blue-light'
                                          : '--accent-blue'
                                      }
                                    />
                                  )}
                                  {!cell.isFuture && hasEntries && (
                                    <span
                                      aria-hidden="true"
                                      data-testid="quick-date-entry-dot"
                                      className={`absolute ${
                                        hasProgress
                                          ? 'top-1.5 right-1.5'
                                          : 'top-1 right-1'
                                      } w-1.5 h-1.5 rounded-full ${
                                        isSelected
                                          ? 'bg-primary-foreground'
                                          : 'bg-accent-blue'
                                      }`}
                                    />
                                  )}
                                  <span
                                    className={`text-sm font-bold leading-none ${textClasses}`}
                                  >
                                    {cell.day}
                                  </span>
                                </button>
                              );
                            })}
                          </motion.div>
                        </AnimatePresence>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </SmoothHeight>

            {/* Footer Utility Bar */}
            <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-border/70">
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={`logged-${viewYear}-${viewMonth}-${cellMetadata.loggedDaysCount}`}
                  initial={reducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.12 }}
                  className="text-xs font-medium text-muted truncate"
                >
                  {cellMetadata.loggedDaysCount}{' '}
                  {cellMetadata.loggedDaysCount === 1 ? 'day' : 'days'} logged
                </motion.span>
              </AnimatePresence>
              <div className="flex items-center gap-1.5 shrink-0">
                {(typeof onOpenStats === 'function' ||
                  typeof onOpenCalendar === 'function') && (
                  <div
                    role="group"
                    aria-label="Quick actions"
                    className="inline-flex items-center rounded-lg bg-surface-highlight/75 border border-border/75 overflow-hidden"
                  >
                    {typeof onOpenStats === 'function' && (
                      <button
                        type="button"
                        onClick={handleOpenStats}
                        aria-label="Open calorie stats"
                        title="Stats"
                        className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight whitespace-nowrap"
                      >
                        <ChartColumnBig
                          size={14}
                          className="text-accent-blue shrink-0"
                          aria-hidden="true"
                        />
                        <span>Stats</span>
                      </button>
                    )}
                    {typeof onOpenStats === 'function' &&
                      typeof onOpenCalendar === 'function' && (
                        <span
                          aria-hidden="true"
                          className="h-3.5 w-px shrink-0 bg-border"
                        />
                      )}
                    {typeof onOpenCalendar === 'function' && (
                      <button
                        type="button"
                        onClick={handleOpenCalendar}
                        aria-label="Open full calendar"
                        title="Full calendar"
                        className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight whitespace-nowrap"
                      >
                        <CalendarDays
                          size={14}
                          className="text-accent-blue shrink-0"
                          aria-hidden="true"
                        />
                        <span>Calendar</span>
                      </button>
                    )}
                  </div>
                )}
                {isViewingToday ? (
                  <span className="inline-flex items-center rounded-lg bg-surface-highlight/60 px-2.5 py-1.5 text-xs font-semibold text-muted whitespace-nowrap">
                    On today
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleJumpToday}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-all press-feedback focus-ring md:hover:brightness-110 whitespace-nowrap"
                  >
                    <Calendar size={14} aria-hidden="true" />
                    Today
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
};
