import React, { useMemo, useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  ChartColumnBig,
  Flame,
  Beef,
  Cookie,
  Droplet,
  CalendarCheck,
  CalendarX,
  Target,
  Utensils,
} from 'lucide-react';
import { ModalShell } from '../../common/ModalShell';
import {
  formatDateKeyUtc,
  getTodayDateKey,
} from '../../../../utils/data/dateKeys';
import { formatDateLabel } from '../../../../utils/measurements/weight';
import { useContentRefresh } from '../../../../hooks/useContentRefresh';
import { useUnits } from '../../../../hooks/useUnits';
import { normalizeOnTargetTolerance } from '../../../../constants/goals/onTarget';
import {
  INTAKE_TARGET_STATUS,
  buildCalendarDayTargetVerdict,
  formatIntakeRange,
  summarizeMonthSnapshots,
} from '../../../../utils/calculations/dayLedgerPresentation';

const DAY_INTAKE_TONE = {
  [INTAKE_TARGET_STATUS.UNDER]: 'text-accent-emerald',
  [INTAKE_TARGET_STATUS.ON_TARGET]: 'text-accent-green',
  [INTAKE_TARGET_STATUS.OVER]: 'text-accent-red',
};

// Mirrors DayLedgerListModal's SummaryTile grammar (module-local there) so the
// calendar picker's dual panel shares one design language with the ledger.
const SummaryTile = ({ icon: Icon, label, children }) => (
  <div className="bg-surface rounded-lg p-2 border border-border/60 flex flex-col justify-center">
    <p className="flex items-center gap-1 text-[11px] text-muted mb-0.5 truncate">
      <Icon size={12} className="shrink-0" />
      {label}
    </p>
    {children}
  </div>
);

// Count-up number for tile values. Module-scope (not nested inside the modal
// component) so the RAF tween survives parent re-renders and actually plays.
function AnimatedNumber({ value, duration = 500 }) {
  const [displayValue, setDisplayValue] = useState(value);
  const rafRef = useRef();
  const startValueRef = useRef(value);
  const startTimeRef = useRef();

  useEffect(() => {
    if (value === displayValue) return;
    startValueRef.current = displayValue;
    startTimeRef.current = window.performance.now();

    const animate = (now) => {
      const elapsed = now - startTimeRef.current;
      if (elapsed >= duration) {
        setDisplayValue(value);
        return;
      }
      const progress = Math.min(elapsed / duration, 1);
      const newValue = Math.round(
        startValueRef.current + (value - startValueRef.current) * progress
      );
      setDisplayValue(newValue);
      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line
  }, [value]);

  return <span>{displayValue}</span>;
}

const getMacrosForDate = (date, nutritionData) => {
  const dateData = nutritionData[date] || {};
  const allEntries = Object.values(dateData).flat();
  if (allEntries.length === 0) {
    return { calories: 0, protein: 0, carbs: 0, fats: 0 };
  }

  return allEntries.reduce(
    (acc, entry) => ({
      calories: acc.calories + (entry.calories || 0),
      protein: acc.protein + (entry.protein || 0),
      carbs: acc.carbs + (entry.carbs || 0),
      fats: acc.fats + (entry.fats || 0),
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 }
  );
};

const CalendarHeatmap = ({
  calendarData,
  onDateClick,
  selectedDate,
  onKeyboardSelect,
  slideDirection,
  monthNames,
}) => {
  const [focusedDate, setFocusedDate] = useState(
    selectedDate || calendarData[0]?.date || null
  );

  // Group by weeks (now always 6 weeks with 42 cells)
  const weeks = useMemo(() => {
    const weekArray = [];
    for (let i = 0; i < 6; i++) {
      weekArray.push(calendarData.slice(i * 7, (i + 1) * 7));
    }
    return weekArray;
  }, [calendarData]);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!focusedDate) return;

      const currentDate = new Date(focusedDate + 'T00:00:00Z');
      let newDate = new Date(currentDate);

      switch (e.key) {
        case 'ArrowLeft':
          e.preventDefault();
          newDate.setUTCDate(currentDate.getUTCDate() - 1);
          break;
        case 'ArrowRight':
          e.preventDefault();
          newDate.setUTCDate(currentDate.getUTCDate() + 1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          newDate.setUTCDate(currentDate.getUTCDate() - 7);
          break;
        case 'ArrowDown':
          e.preventDefault();
          newDate.setUTCDate(currentDate.getUTCDate() + 7);
          break;
        case 'Enter': {
          e.preventDefault();
          const focusedCell = calendarData.find(
            (day) => day.date === focusedDate
          );
          if (focusedCell && !focusedCell.isGhost && !focusedCell.isFuture) {
            onKeyboardSelect(focusedDate);
          }
          return;
        }
        default:
          return;
      }

      const newDateStr = formatDateKeyUtc(newDate);
      // Check if the new date is in the current view and selectable
      const targetDay = calendarData.find((day) => day.date === newDateStr);
      if (targetDay && !targetDay.isGhost && !targetDay.isFuture) {
        setFocusedDate(newDateStr);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusedDate, calendarData, onKeyboardSelect]);

  const getStatusColor = (date, isGhost, isFuture, hasEntries) => {
    const isSelected = date === selectedDate;
    const isFocused = date === focusedDate;

    if (isGhost) {
      return 'bg-surface/30 border-border/25 cursor-default';
    }
    if (isFuture) {
      return 'bg-surface-highlight/30 border-border/55 cursor-default';
    }
    if (isSelected) {
      return 'bg-accent-blue border-accent-blue/70 ring-2 ring-accent-blue/40 shadow-lg';
    }
    if (isFocused) {
      return 'bg-surface-highlight border-accent-blue ring-2 ring-border md:hover:bg-surface';
    }
    if (hasEntries) {
      return 'bg-surface-highlight border-border md:hover:bg-surface';
    }
    return 'bg-surface-highlight/80 border-border md:hover:bg-surface-highlight';
  };

  const getDayNumber = (date) => {
    return new Date(date + 'T00:00:00Z').getUTCDate();
  };

  const handleDateClick = (date) => {
    setFocusedDate(date);
    onDateClick(date);
  };

  if (weeks.length === 0) {
    return (
      <div className="text-muted text-sm text-center py-4">
        No calendar data available
      </div>
    );
  }

  return (
    <div className="space-y-2 transition-all duration-300 ease-in-out">
      {/* Day labels */}
      <div className="grid grid-cols-7 gap-1 mb-1">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, i) => (
          <div
            key={i}
            className={`text-[10px] text-center font-semibold ${
              i === 0 ? 'text-accent-red' : 'text-muted'
            }`}
          >
            {day}
          </div>
        ))}
      </div>

      {/* Weeks - Auto height based on content density */}
      <div className="relative min-h-[260px]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${calendarData[0]?.date || 'empty'}`}
            initial={{ opacity: 0, x: slideDirection * 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: slideDirection * -20 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
          >
            {weeks.map((week, weekIndex) => (
              <div key={weekIndex} className="grid grid-cols-7 gap-1 mb-1">
                {week.map((day) => {
                  const dayNum = getDayNumber(day.date);

                  // Only show macro insights if there is data for the day
                  const hasData = day.hasEntries;
                  const isGhost = day.isGhost;
                  const isFuture = Boolean(day.isFuture);
                  const isDisabled = isGhost || isFuture;

                  // Get month abbreviation for ghost cells
                  const ghostMonthAbbr = isGhost
                    ? monthNames[
                        new Date(day.date + 'T00:00:00Z').getUTCMonth()
                      ].slice(0, 3)
                    : '';
                  const dateLabel = new Date(
                    day.date + 'T00:00:00Z'
                  ).toLocaleDateString();

                  return (
                    <motion.button
                      key={day.date}
                      type="button"
                      onClick={() => !isDisabled && handleDateClick(day.date)}
                      onMouseEnter={() =>
                        !isDisabled && setFocusedDate(day.date)
                      }
                      whileHover={!isDisabled ? { scale: 1.05 } : {}}
                      whileTap={!isDisabled ? { scale: 0.98 } : {}}
                      transition={{ duration: 0.15 }}
                      disabled={isDisabled}
                      className={`aspect-square rounded-lg border-2 flex flex-col items-center justify-center text-xs font-bold transition-colors relative ${getStatusColor(day.date, isGhost, isFuture, hasData)}`}
                      aria-label={
                        isGhost
                          ? `${dateLabel} (outside current month)`
                          : isFuture
                            ? `${dateLabel} (future date, unavailable)`
                            : `Preview ${dateLabel}${hasData ? ' (has entries)' : ''}`
                      }
                      aria-pressed={day.date === selectedDate}
                      aria-disabled={isDisabled}
                    >
                      {hasData && !isGhost && !isFuture && (
                        <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-accent-blue" />
                      )}
                      <span
                        className={`text-sm font-bold ${
                          isGhost
                            ? 'text-muted/45'
                            : isFuture
                              ? 'text-muted/75'
                              : 'text-foreground'
                        }`}
                      >
                        {dayNum}
                      </span>
                      {isGhost && (
                        <span className="text-muted/45 text-[8px] font-medium absolute bottom-1">
                          {ghostMonthAbbr}
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};

export const CalendarPickerModal = ({
  isOpen,
  isClosing,
  onClose,
  onSelectDate,
  onOpenStats,
  nutritionData = {},
  dailySnapshots = {},
  onTargetTolerance,
  liveTargetCalories,
  selectedDate,
  currentMonth,
  currentYear,
  onMonthChange,
}) => {
  const units = useUnits();
  const resolvedTolerance = normalizeOnTargetTolerance(onTargetTolerance);
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [showYearPicker, setShowYearPicker] = useState(false);
  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);
  const [slideDirection, setSlideDirection] = useState(0); // -1 for left, 1 for right

  // Day preview state for the bottom dual-mode panel (replaces the old
  // floating tooltip). previewDate drives panel visibility; lastPreviewDate
  // keeps the panel mounted (hidden) after deselect so the stacked container
  // height never changes. Render-phase retention mirrors the
  // DayLedgerListModal contract (no refs read during render, no
  // setState-in-effect).
  const [previewDate, setPreviewDate] = useState(null);
  const [lastPreviewDate, setLastPreviewDate] = useState(null);
  const [previewSource, setPreviewSource] = useState(null);
  if (!isOpen) {
    if (previewDate !== null) {
      setPreviewDate(null);
    }
    if (lastPreviewDate !== null) {
      setLastPreviewDate(null);
      setPreviewSource(null);
    }
  } else if (previewDate !== previewSource) {
    setPreviewSource(previewDate);
    if (previewDate) {
      setLastPreviewDate(previewDate);
    }
  }
  const dayPanelDate = previewDate ?? lastPreviewDate;

  const todayStr = getTodayDateKey();
  const [todayYear, todayMonthOneBased] = todayStr.split('-').map(Number);
  const todayMonth = todayMonthOneBased - 1;
  const canGoNextMonth =
    currentYear < todayYear ||
    (currentYear === todayYear && currentMonth < todayMonth);

  // Generate year range dynamically based on selected year (4 years before, current, 3 years after)
  const yearRange = useMemo(() => {
    const years = [];
    for (let i = currentYear - 4; i <= currentYear + 3; i++) {
      years.push(i);
    }
    return years;
  }, [currentYear]);

  // Month names
  const monthNames = useMemo(
    () => [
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
    ],
    []
  );

  // Calculate monthly insights
  const monthlyInsights = useMemo(() => {
    const year = currentYear;
    const month = currentMonth;
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();

    let totalCalories = 0;
    let totalProtein = 0;
    let totalCarbs = 0;
    let totalFats = 0;
    let daysWithData = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(Date.UTC(year, month, day));
      const dateStr = formatDateKeyUtc(date);
      const dateData = nutritionData[dateStr] || {};
      const allEntries = Object.values(dateData).flat();

      if (allEntries.length > 0) {
        daysWithData++;
        const dayMacros = allEntries.reduce(
          (acc, entry) => ({
            calories: acc.calories + (entry.calories || 0),
            protein: acc.protein + (entry.protein || 0),
            carbs: acc.carbs + (entry.carbs || 0),
            fats: acc.fats + (entry.fats || 0),
          }),
          { calories: 0, protein: 0, carbs: 0, fats: 0 }
        );
        totalCalories += dayMacros.calories;
        totalProtein += dayMacros.protein;
        totalCarbs += dayMacros.carbs;
        totalFats += dayMacros.fats;
      }
    }

    if (daysWithData === 0) {
      return {
        avgCalories: 0,
        avgProtein: 0,
        avgCarbs: 0,
        avgFats: 0,
        daysWithData: 0,
        daysInMonth,
      };
    }

    return {
      avgCalories: Math.round(totalCalories / daysWithData),
      avgProtein: Math.round(totalProtein / daysWithData),
      avgCarbs: Math.round(totalCarbs / daysWithData),
      avgFats: Math.round(totalFats / daysWithData),
      daysWithData,
      daysInMonth,
    };
  }, [currentMonth, currentYear, nutritionData]);
  // Generate calendar data for the current month with ghost cells
  const calendarData = useMemo(() => {
    const year = currentYear;
    const month = currentMonth;
    const firstDay = new Date(Date.UTC(year, month, 1));
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const firstDayOfWeek = firstDay.getUTCDay();

    const data = [];

    // Add ghost cells for previous month
    if (firstDayOfWeek > 0) {
      const prevMonth = month === 0 ? 11 : month - 1;
      const prevYear = month === 0 ? year - 1 : year;
      const prevMonthLastDay = new Date(prevYear, prevMonth + 1, 0).getDate();

      for (let i = firstDayOfWeek - 1; i >= 0; i--) {
        const day = prevMonthLastDay - i;
        const date = new Date(Date.UTC(prevYear, prevMonth, day));
        const dateStr = formatDateKeyUtc(date);
        data.push({
          date: dateStr,
          dayOfWeek: date.getUTCDay(),
          hasEntries: false,
          isGhost: true,
          isPrevMonth: true,
          isFuture: dateStr > todayStr,
        });
      }
    }

    // Add current month days
    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(Date.UTC(year, month, day));
      const dateStr = formatDateKeyUtc(date);
      const dateData = nutritionData[dateStr] || {};
      // Check if any meal type has entries
      const hasEntries = Object.values(dateData).some(
        (entries) => Array.isArray(entries) && entries.length > 0
      );

      data.push({
        date: dateStr,
        dayOfWeek: date.getUTCDay(),
        hasEntries,
        isGhost: false,
        isFuture: dateStr > todayStr,
      });
    }

    // Add ghost cells for next month to complete 6 weeks (42 cells)
    const remainingCells = 42 - data.length;
    if (remainingCells > 0) {
      const nextMonth = month === 11 ? 0 : month + 1;
      const nextYear = month === 11 ? year + 1 : year;

      for (let day = 1; day <= remainingCells; day++) {
        const date = new Date(Date.UTC(nextYear, nextMonth, day));
        const dateStr = formatDateKeyUtc(date);
        data.push({
          date: dateStr,
          dayOfWeek: date.getUTCDay(),
          hasEntries: false,
          isGhost: true,
          isNextMonth: true,
          isFuture: dateStr > todayStr,
        });
      }
    }

    return data;
  }, [currentMonth, currentYear, nutritionData, todayStr]);

  // Toggle preview: tapping the previewed day again deselects it and the
  // bottom panel returns to the Monthly Average card.
  const handleDayClick = (date) => {
    if (!date || date > todayStr) return;
    setPreviewDate((prev) => (prev === date ? null : date));
  };

  const handleSelectPreviewedDay = () => {
    if (!dayPanelDate || dayPanelDate > todayStr) return;
    onSelectDate(dayPanelDate);
    onClose();
  };

  const handleKeyboardSelect = (date) => {
    if (!date || date > todayStr) return;
    onSelectDate(date);
    onClose();
  };

  // Changing months always clears any previewed day so the bottom panel
  // predictably falls back to the Monthly Average card.
  const changeMonth = (month, year) => {
    setPreviewDate(null);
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
    changeMonth(month, currentYear);
    setShowMonthPicker(false);
  };

  const handleYearSelect = (year) => {
    if (year > todayYear) return;
    const nextMonth =
      year === todayYear && currentMonth > todayMonth
        ? todayMonth
        : currentMonth;
    changeMonth(nextMonth, year);
    setShowYearPicker(false);
  };

  const handleTodayClick = () => {
    const todayDate = new Date();
    onMonthChange(todayDate.getMonth(), todayDate.getFullYear());
    // Small delay to let calendar render before selecting
    setTimeout(() => {
      onSelectDate(todayStr);
      onClose();
    }, 100);
  };

  const dayMacros = useMemo(() => {
    if (!dayPanelDate) {
      return { calories: 0, protein: 0, carbs: 0, fats: 0 };
    }
    return getMacrosForDate(dayPanelDate, nutritionData);
  }, [dayPanelDate, nutritionData]);

  const hasDayData = useMemo(() => {
    if (!dayPanelDate) return false;
    const dateData = nutritionData[dayPanelDate] || {};
    return Object.values(dateData).some(
      (entries) => Array.isArray(entries) && entries.length > 0
    );
  }, [dayPanelDate, nutritionData]);

  // Total food items logged on the previewed day (drives the entries pill).
  const dayEntryCount = useMemo(() => {
    if (!dayPanelDate) return 0;
    const dateData = nutritionData[dayPanelDate] || {};
    return Object.values(dateData).reduce(
      (sum, entries) => sum + (Array.isArray(entries) ? entries.length : 0),
      0
    );
  }, [dayPanelDate, nutritionData]);

  // Finished-day on-target count for the Monthly Averages header (mirrors
  // DayLedgerListModal's month summary so both calendars always agree).
  const monthTargetSummary = useMemo(
    () =>
      summarizeMonthSnapshots(
        dailySnapshots,
        currentYear,
        currentMonth,
        todayStr,
        { tolerance: resolvedTolerance }
      ),
    [currentMonth, currentYear, dailySnapshots, resolvedTolerance, todayStr]
  );

  // Intake target range & verdict for the previewed day (Tracker wording;
  // past days use their saved snapshot target, today uses the live target,
  // future / unsaved past / unlogged days omit the verdict).
  const dayTargetVerdict = useMemo(() => {
    if (!dayPanelDate || !hasDayData) {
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
    liveTargetCalories,
    resolvedTolerance,
    todayStr,
  ]);

  // Same-state content refresh: previewing another day (panel already visible)
  // or changing month (averages already visible) replays a subtle cue that is
  // deliberately weaker than the panels' state-transition crossfades. See
  // `hooks/useContentRefresh.js` for the when-to-play contract.
  const dayRefreshRef = useContentRefresh(dayPanelDate ?? null, {
    enabled: Boolean(previewDate),
  });
  const monthRefreshRef = useContentRefresh(`${currentYear}-${currentMonth}`, {
    enabled: !previewDate,
  });

  // Swipe handlers for calendar navigation
  const minSwipeDistance = 50;

  const onTouchStart = (e) => {
    setTouchEnd(null);
    setTouchStart(e.targetTouches[0].clientX);
  };

  const onTouchMove = (e) => {
    setTouchEnd(e.targetTouches[0].clientX);
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;

    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (isLeftSwipe && canGoNextMonth) {
      handleNextMonth();
    } else if (isRightSwipe) {
      handlePrevMonth();
    }
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={onClose}
        contentClassName="w-full max-w-lg"
      >
        <div className="p-6 relative transition-all duration-300 ease-in-out">
          <div className="flex flex-wrap items-center justify-between mb-6 gap-2">
            <h3 className="text-foreground font-black text-2xl flex items-center gap-2">
              Tracker Calendar
            </h3>

            <div className="ml-auto flex items-center gap-2 shrink-0">
              <motion.button
                type="button"
                onClick={() => onOpenStats?.()}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="px-3 py-2 bg-surface-highlight md:hover:bg-surface-highlight/80 text-foreground rounded-xl font-semibold transition-colors flex items-center justify-center gap-1.5 text-sm border border-border/60 focus-ring"
              >
                <ChartColumnBig
                  size={16}
                  className="text-accent-blue"
                  aria-hidden="true"
                />
                Stats
              </motion.button>

              <motion.button
                type="button"
                onClick={handleTodayClick}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                aria-label="Select today"
                className="px-3 py-2 bg-primary md:hover:brightness-110 text-primary-foreground rounded-xl font-semibold transition-colors flex items-center justify-center gap-2 text-sm border border-transparent focus-ring"
              >
                <CalendarIcon size={16} />
                Today
              </motion.button>
            </div>
          </div>

          {/* Compact Month/Year Header with Navigation (month/year overlays
              anchor beneath this row via the relative wrapper) */}
          <div className="relative">
            <div className="flex items-center justify-between mb-6 gap-2">
              <motion.button
                type="button"
                onClick={handlePrevMonth}
                whileHover={{ scale: 1.05, x: -2 }}
                whileTap={{ scale: 0.95 }}
                className="p-2 bg-surface-highlight md:hover:bg-surface text-foreground rounded-lg transition-colors"
                aria-label="Previous month"
              >
                <ChevronLeft size={20} />
              </motion.button>

              <div className="flex items-center gap-2 justify-center">
                <button
                  type="button"
                  onClick={() => {
                    setShowMonthPicker(!showMonthPicker);
                    setShowYearPicker(false);
                  }}
                  className="text-foreground font-semibold text-xl md:hover:text-accent-blue transition-colors cursor-pointer underline underline-offset-4 whitespace-nowrap"
                >
                  {monthNames[currentMonth]}
                </button>

                {/* Centered separator dot */}
                <span className="text-muted pointer-events-none select-none">
                  •
                </span>

                <button
                  type="button"
                  onClick={() => {
                    setShowYearPicker(!showYearPicker);
                    setShowMonthPicker(false);
                  }}
                  className="text-foreground font-semibold text-xl md:hover:text-accent-blue transition-colors cursor-pointer underline underline-offset-4 whitespace-nowrap"
                >
                  {currentYear}
                </button>
              </div>

              <motion.button
                type="button"
                onClick={handleNextMonth}
                disabled={!canGoNextMonth}
                aria-disabled={!canGoNextMonth}
                whileHover={canGoNextMonth ? { scale: 1.05, x: 2 } : {}}
                whileTap={canGoNextMonth ? { scale: 0.95 } : {}}
                className={`p-2 rounded-lg transition-colors ${
                  canGoNextMonth
                    ? 'bg-surface-highlight md:hover:bg-surface text-foreground'
                    : 'bg-surface-highlight/45 text-muted/70 cursor-default'
                }`}
                aria-label="Next month"
              >
                <ChevronRight size={20} />
              </motion.button>
            </div>

            {/* Month Picker Overlay */}
            <AnimatePresence>
              {showMonthPicker && (
                <>
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="fixed inset-0 z-40"
                    onClick={() => setShowMonthPicker(false)}
                  />
                  <div className="absolute inset-x-0 top-full mt-2 z-50 flex justify-center pointer-events-none">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -10 }}
                      transition={{ duration: 0.2 }}
                      className="pointer-events-auto grid grid-cols-3 gap-2 p-1 bg-surface rounded-lg border-2 border-border shadow-2xl w-64"
                    >
                      {monthNames.map((month, index) => {
                        const isFutureMonth =
                          currentYear > todayYear ||
                          (currentYear === todayYear && index > todayMonth);
                        return (
                          <motion.button
                            key={month}
                            type="button"
                            disabled={isFutureMonth}
                            aria-disabled={isFutureMonth}
                            onClick={() => handleMonthSelect(index)}
                            whileHover={!isFutureMonth ? { scale: 1.05 } : {}}
                            whileTap={!isFutureMonth ? { scale: 0.95 } : {}}
                            className={`px-3 py-2 rounded font-semibold transition-colors text-sm whitespace-nowrap ${
                              isFutureMonth
                                ? 'text-muted/60 cursor-default'
                                : index === currentMonth
                                  ? 'text-primary-foreground bg-primary'
                                  : 'text-foreground md:hover:bg-surface'
                            }`}
                          >
                            {month.slice(0, 3)}
                          </motion.button>
                        );
                      })}
                    </motion.div>
                  </div>
                </>
              )}
            </AnimatePresence>

            {/* Year Picker Overlay */}
            <AnimatePresence>
              {showYearPicker && (
                <>
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="fixed inset-0 z-40"
                    onClick={() => setShowYearPicker(false)}
                  />
                  <div className="absolute inset-x-0 top-full mt-2 z-50 flex justify-center pointer-events-none">
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: -10 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -10 }}
                      transition={{ duration: 0.2 }}
                      className="pointer-events-auto grid grid-cols-4 gap-1.5 p-1 bg-surface rounded-lg border-2 border-border shadow-2xl w-56"
                    >
                      {yearRange.map((year) => {
                        const isFutureYear = year > todayYear;
                        return (
                          <motion.button
                            key={year}
                            type="button"
                            disabled={isFutureYear}
                            aria-disabled={isFutureYear}
                            onClick={() => handleYearSelect(year)}
                            whileHover={!isFutureYear ? { scale: 1.05 } : {}}
                            whileTap={!isFutureYear ? { scale: 0.95 } : {}}
                            className={`px-2 py-3 rounded font-semibold transition-colors text-sm ${
                              isFutureYear
                                ? 'text-muted/60 cursor-default'
                                : year === currentYear
                                  ? 'bg-primary text-primary-foreground'
                                  : 'text-foreground md:hover:bg-surface'
                            }`}
                          >
                            {year}
                          </motion.button>
                        );
                      })}
                    </motion.div>
                  </div>
                </>
              )}
            </AnimatePresence>
          </div>

          {/* Calendar */}
          <div
            onTouchStart={onTouchStart}
            onTouchMove={onTouchMove}
            onTouchEnd={onTouchEnd}
            className="touch-pan-y select-none"
          >
            <CalendarHeatmap
              calendarData={calendarData}
              onDateClick={handleDayClick}
              onKeyboardSelect={handleKeyboardSelect}
              selectedDate={selectedDate}
              slideDirection={slideDirection}
              monthNames={monthNames}
            />
          </div>

          {/* Calendar-cell legend - DayLedgerListModal's legend grammar
              (swatch + label, shared separator + type scale) adapted to this
              modal's cell states instead of balance kinds: the round blue dot
              mirrors the in-cell marker that flags logged days, plain cells
              are untracked, and the filled blue cell is the current
              selection. Always rendered (static reference, never toggled by
              panel state, so it cannot shift layout). */}
          <div className="flex items-center justify-center gap-3 pt-3 mt-3 border-t border-border text-[10px] text-muted flex-wrap">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-accent-blue" />
              Has entries
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-accent-slate" />
              No entries
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-accent-blue" />
              Selected
            </span>
          </div>

          {/* Dual-mode panel: grid-stacked "auto-fixed" height (same contract
              as DayLedgerListModal). The day-preview card (a whole-card button,
              like DayLedger's "tap to view full ledger" card) and the Monthly
              Averages card are ALWAYS mounted, stacked in the same grid cell
              (row-start-1 col-start-1); opacity decides which is visible, so
              the container height is the natural max across all states -
              zero layout shift, no height animation, no unmount swaps.
              Both surfaces share DayLedgerListModal's design language: /40
              chrome, header row with pill chips, SummaryTile stat grid and
              0.16s opacity+y crossfades (filled/empty branches stacked the
              same way inside each surface). */}
          <div className="grid mt-4">
            <motion.button
              type="button"
              onClick={handleSelectPreviewedDay}
              initial={false}
              animate={{
                opacity: previewDate ? 1 : 0,
                y: previewDate ? 0 : 8,
              }}
              transition={{ duration: 0.16 }}
              aria-label={
                dayPanelDate
                  ? `Select ${formatDateLabel(dayPanelDate)}`
                  : undefined
              }
              aria-hidden={!previewDate}
              tabIndex={previewDate ? 0 : -1}
              className={`row-start-1 col-start-1 overflow-hidden text-left bg-surface-highlight/40 rounded-xl border border-border p-3 pressable-card focus-ring md:hover:border-accent-blue/50 transition-all ${
                previewDate ? '' : 'pointer-events-none'
              }`}
            >
              <div ref={dayRefreshRef} className="h-full flex flex-col">
                {/* Header row: date + pill chips (DayLedger grammar) */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <p className="text-foreground font-bold text-sm min-w-0 truncate">
                    {dayPanelDate
                      ? formatDateLabel(dayPanelDate, {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : '\u00A0'}
                  </p>
                  <div className="flex items-center gap-1.5 flex-nowrap justify-end shrink-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap border ${
                        hasDayData
                          ? 'text-accent-blue border-accent-blue/20 bg-accent-blue/10'
                          : 'text-muted border-border bg-surface'
                      }`}
                    >
                      <Utensils size={11} />
                      {hasDayData
                        ? `${dayEntryCount} ${
                            dayEntryCount === 1 ? 'entry' : 'entries'
                          }`
                        : 'No entries'}
                    </span>
                    {dayPanelDate === todayStr && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap text-accent-green border border-accent-green/20 bg-accent-green/10">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
                        In progress
                      </span>
                    )}
                  </div>
                </div>

                {/* Filled vs empty day branch, stacked like DayLedgerListModal's
                  inner month states so the surface height stays constant */}
                <div className="grid flex-1 mb-2">
                  <motion.div
                    initial={false}
                    animate={{
                      opacity: hasDayData ? 0 : 1,
                      y: hasDayData ? -6 : 0,
                    }}
                    transition={{ duration: 0.16 }}
                    aria-hidden={hasDayData}
                    className={`row-start-1 col-start-1 min-h-[88px] flex flex-col items-center justify-center text-center py-3 ${
                      hasDayData ? 'pointer-events-none' : ''
                    }`}
                  >
                    <Utensils className="text-muted/50" size={28} />
                    <p className="text-muted text-xs mt-2 max-w-[220px]">
                      No food logged for this day yet.
                    </p>
                  </motion.div>

                  <motion.div
                    initial={false}
                    animate={{
                      opacity: hasDayData ? 1 : 0,
                      y: hasDayData ? 0 : 6,
                    }}
                    transition={{ duration: 0.16 }}
                    aria-hidden={!hasDayData}
                    className={`row-start-1 col-start-1 ${
                      hasDayData ? '' : 'pointer-events-none'
                    }`}
                  >
                    {/* Target range + intake verdict (Tracker wording). Always
                      occupies one line so switching between judged and
                      unjudged days never shifts the stacked panel's height. */}
                    <p
                      aria-hidden={!dayTargetVerdict}
                      className={`flex items-center gap-1 text-[11px] mb-2 truncate ${
                        dayTargetVerdict ? '' : 'invisible'
                      }`}
                    >
                      {dayTargetVerdict ? (
                        <>
                          <Target size={12} className="shrink-0 text-muted" />
                          <span className="text-muted truncate">
                            Target{' '}
                            {formatIntakeRange(dayTargetVerdict.range, units)}{' '}
                            {units.energy.unit}
                          </span>
                          <span
                            className={`font-semibold whitespace-nowrap shrink-0 ${
                              DAY_INTAKE_TONE[dayTargetVerdict.status]
                            }`}
                          >
                            {' · '}
                            {dayTargetVerdict.status ===
                            INTAKE_TARGET_STATUS.ON_TARGET
                              ? 'on target'
                              : `${units.energy.value(
                                  dayTargetVerdict.distanceFromRange
                                )} ${
                                  dayTargetVerdict.status ===
                                  INTAKE_TARGET_STATUS.OVER
                                    ? 'over'
                                    : 'under'
                                }`}
                          </span>
                        </>
                      ) : (
                        '\u00A0'
                      )}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <SummaryTile icon={Flame} label={units.energy.noun}>
                        <p
                          className={`${
                            dayTargetVerdict
                              ? DAY_INTAKE_TONE[dayTargetVerdict.status]
                              : 'text-accent-emerald'
                          } font-bold text-sm leading-tight whitespace-nowrap truncate`}
                        >
                          <AnimatedNumber
                            value={Math.round(
                              units.energy.toNumber(dayMacros.calories) ?? 0
                            )}
                          />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            {units.energy.unit}
                          </span>
                        </p>
                      </SummaryTile>
                      <SummaryTile icon={Beef} label="Protein">
                        <p className="text-accent-red font-bold text-sm leading-tight whitespace-nowrap truncate">
                          <AnimatedNumber
                            value={Math.round(dayMacros.protein)}
                          />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            g
                          </span>
                        </p>
                      </SummaryTile>
                      <SummaryTile icon={Cookie} label="Carbs">
                        <p className="text-accent-teal font-bold text-sm leading-tight whitespace-nowrap truncate">
                          <AnimatedNumber value={Math.round(dayMacros.carbs)} />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            g
                          </span>
                        </p>
                      </SummaryTile>
                      <SummaryTile icon={Droplet} label="Fats">
                        <p className="text-accent-yellow font-bold text-sm leading-tight whitespace-nowrap truncate">
                          <AnimatedNumber value={Math.round(dayMacros.fats)} />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            g
                          </span>
                        </p>
                      </SummaryTile>
                    </div>
                  </motion.div>
                </div>

                {/* Whole-card tap-target footer (DayLedger grammar) */}
                <div className="flex items-center justify-end gap-0.5 mt-auto pt-1.5 border-t border-border text-accent-blue">
                  <span className="text-xs font-semibold">
                    Tap to select this day
                  </span>
                  <ChevronRight size={14} />
                </div>
              </div>
            </motion.button>

            {/* Monthly Averages surface (hidden while a day is previewed) */}
            <motion.div
              initial={false}
              animate={{
                opacity: previewDate ? 0 : 1,
                y: previewDate ? -8 : 0,
              }}
              transition={{ duration: 0.16 }}
              aria-hidden={!!previewDate}
              className={`row-start-1 col-start-1 overflow-hidden bg-surface-highlight/40 rounded-xl border border-border p-3 ${
                previewDate ? 'pointer-events-none' : ''
              }`}
            >
              <div ref={monthRefreshRef} className="h-full flex flex-col">
                {/* Header row: title + target & days-tracked pills (DayLedger grammar) */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <p className="text-foreground font-bold text-sm truncate">
                      Monthly Averages
                    </p>
                    <p className="text-muted text-xs mt-0.5 truncate">
                      {monthNames[currentMonth]} {currentYear}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {monthTargetSummary.judgedDays > 0 && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap border ${
                          monthTargetSummary.onTargetDays > 0
                            ? 'text-accent-green border-accent-green/20 bg-accent-green/10'
                            : 'text-muted border-border bg-surface-highlight'
                        }`}
                      >
                        <Target size={11} />
                        {monthTargetSummary.onTargetDays} on target
                      </span>
                    )}
                    <span className="inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap text-accent-blue border border-accent-blue/20 bg-accent-blue/10">
                      <CalendarCheck size={11} />
                      <motion.span
                        key={monthlyInsights.daysWithData}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3 }}
                        className="inline-flex items-center"
                      >
                        {monthlyInsights.daysWithData}/
                        {monthlyInsights.daysInMonth} days
                      </motion.span>
                    </span>
                  </div>
                </div>

                {/* Empty vs filled month branch, stacked like DayLedgerListModal
                  (constant surface height, crossfade only) */}
                <div className="grid flex-1">
                  <motion.div
                    initial={false}
                    animate={{
                      opacity: monthlyInsights.daysWithData === 0 ? 1 : 0,
                      y: monthlyInsights.daysWithData === 0 ? 0 : 6,
                    }}
                    transition={{ duration: 0.16 }}
                    aria-hidden={monthlyInsights.daysWithData !== 0}
                    className={`row-start-1 col-start-1 min-h-[110px] flex flex-col items-center justify-center text-center py-2 ${
                      monthlyInsights.daysWithData === 0
                        ? ''
                        : 'pointer-events-none'
                    }`}
                  >
                    <CalendarX className="text-muted/50" size={36} />
                    <p className="text-muted text-xs mt-2 max-w-[240px]">
                      No logged food this month yet. Tap a highlighted day to
                      preview it.
                    </p>
                  </motion.div>

                  <motion.div
                    initial={false}
                    animate={{
                      opacity: monthlyInsights.daysWithData > 0 ? 1 : 0,
                      y: monthlyInsights.daysWithData > 0 ? 0 : -6,
                    }}
                    transition={{ duration: 0.16 }}
                    aria-hidden={monthlyInsights.daysWithData === 0}
                    className={`row-start-1 col-start-1 flex flex-col h-full ${
                      monthlyInsights.daysWithData > 0
                        ? ''
                        : 'pointer-events-none'
                    }`}
                  >
                    {/* Tracked-days progress bar (DayLedger mini-bar anatomy:
                      solid bg-surface-highlight track on the /40 surface) */}
                    <div className="h-2 w-full rounded-full overflow-hidden bg-surface-highlight">
                      <motion.div
                        className="h-full rounded-full bg-accent-blue"
                        initial={{ width: 0 }}
                        animate={{
                          width: `${
                            (monthlyInsights.daysWithData /
                              monthlyInsights.daysInMonth) *
                            100
                          }%`,
                        }}
                        transition={{ duration: 0.5, ease: 'easeOut' }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 mt-2 flex-1">
                      <SummaryTile icon={Flame} label="Avg Energy">
                        <p className="text-accent-emerald font-bold text-sm leading-tight whitespace-nowrap truncate">
                          <AnimatedNumber
                            value={Math.round(
                              units.energy.toNumber(
                                monthlyInsights.avgCalories
                              ) ?? 0
                            )}
                          />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            {units.energy.unit}
                          </span>
                        </p>
                      </SummaryTile>
                      <SummaryTile icon={Beef} label="Avg Protein">
                        <p className="text-accent-red font-bold text-sm leading-tight whitespace-nowrap truncate">
                          <AnimatedNumber value={monthlyInsights.avgProtein} />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            g
                          </span>
                        </p>
                      </SummaryTile>
                      <SummaryTile icon={Cookie} label="Avg Carbs">
                        <p className="text-accent-teal font-bold text-sm leading-tight whitespace-nowrap truncate">
                          <AnimatedNumber value={monthlyInsights.avgCarbs} />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            g
                          </span>
                        </p>
                      </SummaryTile>
                      <SummaryTile icon={Droplet} label="Avg Fats">
                        <p className="text-accent-yellow font-bold text-sm leading-tight whitespace-nowrap truncate">
                          <AnimatedNumber value={monthlyInsights.avgFats} />
                          <span className="text-muted text-[10px] font-medium">
                            {' '}
                            g
                          </span>
                        </p>
                      </SummaryTile>
                    </div>
                  </motion.div>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Close Button */}
          <motion.button
            onClick={onClose}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            className="w-full mt-6 px-4 py-3 bg-surface-highlight md:hover:bg-surface text-foreground rounded-lg font-semibold transition-colors"
          >
            Close
          </motion.button>
        </div>
      </ModalShell>
    </>
  );
};
