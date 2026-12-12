import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar as CalendarIcon } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell';
import { CalendarMonthHeader } from '../../common/CalendarMonthHeader';
import {
  formatDateKeyUtc,
  getTodayDateKey,
} from '../../../../utils/data/dateKeys';
import { formatDateLabel } from '../../../../utils/measurements/weight';
import { useContentRefresh } from '../../../../hooks/useContentRefresh';
import { useUnits } from '../../../../hooks/useUnits';
import { normalizeOnTargetTolerance } from '../../../../constants/goals/onTarget';
import {
  buildCalendarDayTargetVerdict,
  buildDaySnapshotPreview,
  getMeasurementForDate,
  isValidDaySnapshot,
  summarizeMonthSnapshots,
} from '../../../../utils/calculations/dayLedgerPresentation';
import {
  TrackerCalendarCell,
  TrackerCalendarLegend,
  TrackerDayPreviewContent,
  TrackerHeaderActions,
  TrackerMonthSummaryContent,
  computeTrackerMonthInsights,
  enrichTrackerCalendarCells,
  getMacrosForDate,
} from './calendarTrackerMode';
import {
  LedgerCalendarCell,
  LedgerCalendarLegend,
  LedgerDayPreviewContent,
  LedgerMonthSummaryContent,
  enrichLedgerCalendarCells,
} from './calendarLedgerMode';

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
}) => {
  const isLedger = mode === 'ledger';
  const units = useUnits();
  const resolvedTolerance = normalizeOnTargetTolerance(onTargetTolerance);

  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const [slideDirection, setSlideDirection] = useState(0);
  const todayTimeoutRef = useRef(null);

  // Tracker-only local preview state; retained across deselects via
  // render-phase state sync so the stacked dual-panel keeps constant height.
  const [previewDate, setPreviewDate] = useState(null);
  const [lastPreviewDate, setLastPreviewDate] = useState(null);
  const [previewSource, setPreviewSource] = useState(null);
  const [lastMode, setLastMode] = useState(mode);

  const activePreviewDate = isLedger
    ? selectedDate && isValidDaySnapshot(dailySnapshots[selectedDate])
      ? selectedDate
      : null
    : previewDate;

  if (!isOpen || lastMode !== mode) {
    if (lastMode !== mode) {
      setLastMode(mode);
    }
    if (previewDate !== null) {
      setPreviewDate(null);
    }
    if (lastPreviewDate !== null) {
      setLastPreviewDate(null);
      setPreviewSource(null);
    }
  } else if (activePreviewDate !== previewSource) {
    setPreviewSource(activePreviewDate);
    if (activePreviewDate) {
      setLastPreviewDate(activePreviewDate);
    }
  }

  const dayPanelDate = activePreviewDate ?? lastPreviewDate;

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
    const years = [];
    for (let i = currentYear - 4; i <= currentYear + 3; i += 1) {
      years.push(i);
    }
    return years;
  }, [currentYear]);

  // Fixed 42-cell grid (leading/trailing ghost cells included), enriched per mode.
  const baseCells = useMemo(() => {
    const data = [];
    const startOffset = new Date(
      Date.UTC(currentYear, currentMonth, 1)
    ).getUTCDay();
    for (let i = 0; i < DAYS_IN_GRID; i += 1) {
      const date = new Date(
        Date.UTC(currentYear, currentMonth, 1 - startOffset + i)
      );
      const dateStr = formatDateKeyUtc(date);
      data.push({
        date: dateStr,
        dayNum: date.getUTCDate(),
        isGhost: date.getUTCMonth() !== currentMonth,
        isFuture: dateStr > todayStr,
      });
    }
    return data;
  }, [currentMonth, currentYear, todayStr]);

  const calendarCells = useMemo(
    () =>
      isLedger
        ? enrichLedgerCalendarCells(baseCells, { dailySnapshots })
        : enrichTrackerCalendarCells(baseCells, {
            nutritionData,
            dailySnapshots,
            liveTargetCalories,
            todayStr,
          }),
    [
      baseCells,
      dailySnapshots,
      isLedger,
      liveTargetCalories,
      nutritionData,
      todayStr,
    ]
  );

  const weeks = useMemo(() => {
    const weekArray = [];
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
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (!focusedDate) return;

      const currentDate = new Date(`${focusedDate}T00:00:00Z`);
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

      const nextDateStr = formatDateKeyUtc(nextDate);
      const targetDay = calendarCells.find((day) => day.date === nextDateStr);
      if (targetDay && !targetDay.isGhost && !targetDay.isFuture) {
        setFocusedDate(nextDateStr);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    calendarCells,
    focusedDate,
    isLedger,
    isOpen,
    onClose,
    onOpenDayDetail,
    onSelectDate,
    onSelectDay,
    selectedDate,
  ]);

  // --- Shared & Mode-derived Month/Day Data ---
  const showBodyFat = bodyFatTrackingEnabled !== false;

  const trackerMonthlyInsights = useMemo(
    () =>
      isLedger
        ? null
        : computeTrackerMonthInsights(currentYear, currentMonth, nutritionData),
    [currentMonth, currentYear, isLedger, nutritionData]
  );

  const monthTargetSummary = useMemo(
    () =>
      summarizeMonthSnapshots(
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
      isLedger,
      resolvedTolerance,
      todayStr,
      units.bodyWeight.mathPrecision,
      weightEntries,
    ]
  );

  // Tracker day-panel derived values
  const dayMacros = useMemo(() => {
    if (isLedger || !dayPanelDate) {
      return { calories: 0, protein: 0, carbs: 0, fats: 0 };
    }
    return getMacrosForDate(dayPanelDate, nutritionData);
  }, [dayPanelDate, isLedger, nutritionData]);

  const hasDayData = useMemo(() => {
    if (isLedger || !dayPanelDate) return false;
    const dateData = nutritionData[dayPanelDate] || {};
    return Object.values(dateData).some(
      (entries) => Array.isArray(entries) && entries.length > 0
    );
  }, [dayPanelDate, isLedger, nutritionData]);

  const dayEntryCount = useMemo(() => {
    if (isLedger || !dayPanelDate) return 0;
    const dateData = nutritionData[dayPanelDate] || {};
    return Object.values(dateData).reduce(
      (sum, entries) => sum + (Array.isArray(entries) ? entries.length : 0),
      0
    );
  }, [dayPanelDate, isLedger, nutritionData]);

  const dayTargetVerdict = useMemo(() => {
    if (isLedger || !dayPanelDate || !hasDayData) {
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

  const pickedSessionBurn = ledgerDayPreview
    ? Math.round(ledgerDayPreview.cardioBurn + ledgerDayPreview.trainingBurn)
    : 0;

  // Same-state content refresh cues
  const dayRefreshRef = useContentRefresh(dayPanelDate ?? null, {
    enabled: Boolean(activePreviewDate),
  });
  const monthRefreshRef = useContentRefresh(`${currentYear}-${currentMonth}`, {
    enabled: !activePreviewDate,
  });

  // --- Shared Month Navigation & Clamp ---
  const changeMonth = (month, year) => {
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

  const handleMonthSelect = (month) => {
    if (
      currentYear > todayYear ||
      (currentYear === todayYear && month > todayMonth)
    ) {
      return;
    }
    setSlideDirection(month > currentMonth ? 1 : month < currentMonth ? -1 : 0);
    changeMonth(month, currentYear);
  };

  const handleYearSelect = (year) => {
    if (year > todayYear) return;
    const nextMonth =
      year === todayYear && currentMonth > todayMonth
        ? todayMonth
        : currentMonth;
    setSlideDirection(year > currentYear ? 1 : year < currentYear ? -1 : 0);
    changeMonth(nextMonth, year);
  };

  const handleTodayClick = () => {
    if (isLedger) {
      setSlideDirection(
        todayYear > currentYear ||
          (todayYear === currentYear && todayMonth > currentMonth)
          ? 1
          : -1
      );
      onMonthChange(todayMonth, todayYear);
      onSelectDay?.(
        isValidDaySnapshot(dailySnapshots[todayStr]) ? todayStr : null
      );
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
  const handleCellClick = (dateStr) => {
    if (!dateStr || dateStr > todayStr) return;
    setFocusedDate(dateStr);
    if (isLedger) {
      onSelectDay?.(selectedDate === dateStr ? null : dateStr);
    } else {
      setPreviewDate((prev) => (prev === dateStr ? null : dateStr));
    }
  };

  const handleDayPanelClick = () => {
    if (!dayPanelDate || dayPanelDate > todayStr) return;
    if (isLedger) {
      onOpenDayDetail?.(dayPanelDate);
    } else {
      onSelectDate?.(dayPanelDate);
      onClose();
    }
  };

  // --- Shared Touch Swipe ---
  const onTouchStart = (event) => {
    setTouchEnd(null);
    setTouchStart(event.targetTouches[0].clientX);
  };

  const onTouchMove = (event) => {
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
      ? `Open full ledger for ${ledgerDayPreview.date}`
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
      <div className="p-5 relative overflow-y-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between mb-4 gap-2">
          <h3 className="text-foreground font-black text-2xl flex items-center gap-2">
            {isLedger ? 'Daily Ledger' : 'Tracker Calendar'}
          </h3>

          <div className="ml-auto flex items-center gap-2 shrink-0">
            {!isLedger && <TrackerHeaderActions onOpenStats={onOpenStats} />}

            <motion.button
              type="button"
              onClick={handleTodayClick}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              aria-label={isLedger ? 'Jump to current month' : 'Select today'}
              className="px-3 py-2 bg-primary md:hover:brightness-110 text-primary-foreground rounded-xl font-semibold transition-colors flex items-center justify-center gap-2 text-sm border border-transparent press-feedback focus-ring"
            >
              <CalendarIcon size={16} />
              Today
            </motion.button>
          </div>
        </div>

        {/* Month/Year navigation */}
        <CalendarMonthHeader
          currentMonth={currentMonth}
          currentYear={currentYear}
          yearRange={yearRange}
          monthNames={MONTH_NAMES}
          slideDirection={slideDirection}
          canGoNextMonth={canGoNextMonth}
          maxYear={todayYear}
          maxMonth={todayMonth}
          isModalOpen={isOpen}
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
          <div className="relative min-h-[260px]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${currentYear}-${currentMonth}`}
                initial={{ opacity: 0, x: slideDirection * 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: slideDirection * -20 }}
                transition={{ duration: 0.2, ease: 'easeInOut' }}
              >
                {weeks.map((week, weekIndex) => (
                  <div key={weekIndex} className="grid grid-cols-7 gap-1 mb-1">
                    {week.map((day) =>
                      isLedger ? (
                        <LedgerCalendarCell
                          key={day.date}
                          day={day}
                          monthNames={MONTH_NAMES}
                          dailySnapshots={dailySnapshots}
                          isSelected={
                            day.hasSnapshot && day.date === selectedDate
                          }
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
          {isLedger ? <LedgerCalendarLegend /> : <TrackerCalendarLegend />}
        </div>

        {/* Dual-mode panel: stacked constant-height crossfade */}
        <div className="grid mt-4">
          <motion.button
            type="button"
            onClick={handleDayPanelClick}
            initial={false}
            animate={{
              opacity: activePreviewDate ? 1 : 0,
              y: activePreviewDate ? 0 : 8,
            }}
            transition={{ duration: 0.16 }}
            aria-label={dayPreviewAriaLabel}
            aria-hidden={!activePreviewDate}
            tabIndex={activePreviewDate ? 0 : -1}
            className={`row-start-1 col-start-1 overflow-hidden text-left bg-surface-highlight/40 rounded-xl border border-border p-3 pressable-card focus-ring md:hover:border-accent-blue/50 transition-all ${
              activePreviewDate ? '' : 'pointer-events-none'
            }`}
          >
            <div ref={dayRefreshRef} className="h-full flex flex-col">
              {isLedger ? (
                <LedgerDayPreviewContent
                  dayPanelPreview={ledgerDayPreview}
                  todayStr={todayStr}
                  showBodyFat={showBodyFat}
                  pickedSessionBurn={pickedSessionBurn}
                  previewMeasurements={previewMeasurements}
                  onTargetTolerance={onTargetTolerance}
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
              y: activePreviewDate ? -8 : 0,
            }}
            transition={{ duration: 0.16 }}
            aria-hidden={Boolean(activePreviewDate)}
            className={`row-start-1 col-start-1 overflow-hidden bg-surface-highlight/40 rounded-xl border border-border p-3 ${
              activePreviewDate ? 'pointer-events-none' : ''
            }`}
          >
            <div ref={monthRefreshRef} className="h-full flex flex-col">
              {isLedger ? (
                <LedgerMonthSummaryContent
                  monthNames={MONTH_NAMES}
                  currentMonth={currentMonth}
                  currentYear={currentYear}
                  monthSummary={monthTargetSummary}
                  showBodyFat={showBodyFat}
                  units={units}
                />
              ) : (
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

        {/* Close Button */}
        <motion.button
          type="button"
          onClick={onClose}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          className="w-full mt-5 px-4 py-3 bg-surface-highlight md:hover:bg-surface text-foreground rounded-lg font-semibold transition-colors focus-ring"
        >
          Close
        </motion.button>
      </div>
    </ModalShell>
  );
};
