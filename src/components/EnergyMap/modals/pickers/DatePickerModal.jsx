import React, { useState, useMemo, useCallback } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell';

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

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/**
 * Lightweight date picker modal — replaces the broken WebView `<input type="date">` dialog.
 *
 * Props:
 *  - isOpen / isClosing / onClose — standard modal lifecycle
 *  - selectedDate — current value as 'YYYY-MM-DD' (or '' / null)
 *  - onSelect(dateStr) — called with 'YYYY-MM-DD' when a day is tapped
 *  - minDate — optional 'YYYY-MM-DD' lower bound
 *  - maxDate — optional 'YYYY-MM-DD' upper bound
 *  - markedDates — optional Set/Map/Array of 'YYYY-MM-DD' strings (Map values = optional labels)
 *  - markedLegendLabel — optional legend label for marked days (default 'Logged')
 *  - onEditExistingDate — optional (dateStr) => void; when set, tapping a marked date offers "Edit existing" vs "Pick anyway"
 */
export const DatePickerModal = ({
  isOpen,
  isClosing,
  onClose,
  selectedDate,
  onSelect,
  minDate,
  maxDate,
  markedDates = null,
  markedLegendLabel = 'Logged',
  onEditExistingDate = null,
}) => {
  // Determine initial month view from selectedDate or today
  const initialDate = selectedDate
    ? new Date(selectedDate + 'T00:00:00')
    : new Date();

  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [conflictDate, setConflictDate] = useState(null);
  const [wasOpen, setWasOpen] = useState(isOpen);

  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (!isOpen && conflictDate !== null) {
      setConflictDate(null);
    }
  }

  const normalizedMarks = useMemo(() => {
    if (!markedDates) return null;
    if (markedDates instanceof Map) return markedDates;
    if (markedDates instanceof Set) {
      return new Map(Array.from(markedDates, (date) => [date, null]));
    }
    if (Array.isArray(markedDates)) {
      return new Map(markedDates.map((date) => [date, null]));
    }
    return null;
  }, [markedDates]);

  const monthMarkedCount = useMemo(() => {
    if (!normalizedMarks) return 0;
    const ym = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
    let count = 0;
    normalizedMarks.forEach((_, dateKey) => {
      if (typeof dateKey === 'string' && dateKey.startsWith(ym)) {
        count += 1;
      }
    });
    return count;
  }, [normalizedMarks, viewMonth, viewYear]);

  // Build 42-cell calendar grid (6 weeks)
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startDow = firstOfMonth.getDay(); // 0=Sun
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells = [];

    // Previous month ghost days
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();
    for (let i = startDow - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const m = viewMonth === 0 ? 11 : viewMonth - 1;
      const y = viewMonth === 0 ? viewYear - 1 : viewYear;
      cells.push({ day: d, month: m, year: y, ghost: true });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, month: viewMonth, year: viewYear, ghost: false });
    }

    // Next month ghost days (fill to 42)
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      const m = viewMonth === 11 ? 0 : viewMonth + 1;
      const y = viewMonth === 11 ? viewYear + 1 : viewYear;
      cells.push({ day: d, month: m, year: y, ghost: true });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const toDateStr = useCallback(
    (cell) =>
      `${cell.year}-${String(cell.month + 1).padStart(2, '0')}-${String(cell.day).padStart(2, '0')}`,
    []
  );

  const todayStr = useMemo(() => {
    const t = new Date();
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }, []);

  const isDisabled = useCallback(
    (dateStr) => {
      if (minDate && dateStr < minDate) return true;
      if (maxDate && dateStr > maxDate) return true;
      return false;
    },
    [minDate, maxDate]
  );

  const goToPrevMonth = () => {
    setConflictDate(null);
    setViewMonth((m) => {
      if (m === 0) {
        setViewYear((y) => y - 1);
        return 11;
      }
      return m - 1;
    });
  };

  const goToNextMonth = () => {
    setConflictDate(null);
    setViewMonth((m) => {
      if (m === 11) {
        setViewYear((y) => y + 1);
        return 0;
      }
      return m + 1;
    });
  };

  const goToToday = () => {
    const t = new Date();
    setConflictDate(null);
    setViewYear(t.getFullYear());
    setViewMonth(t.getMonth());
  };

  const handleSelect = (cell) => {
    const dateStr = toDateStr(cell);
    if (isDisabled(dateStr)) return;
    if (
      normalizedMarks?.has(dateStr) &&
      typeof onEditExistingDate === 'function'
    ) {
      setConflictDate(dateStr);
      return;
    }
    setConflictDate(null);
    onSelect(dateStr);
  };

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      contentClassName="p-5 w-full max-w-sm"
    >
      {/* Header — Month/Year + nav arrows */}
      <div className="flex items-center justify-between mb-4">
        <button
          type="button"
          onClick={goToPrevMonth}
          className="p-2 rounded-lg md:hover:bg-surface-highlight pressable-inline focus-ring"
          aria-label="Previous month"
        >
          <ChevronLeft size={20} className="text-foreground" />
        </button>

        <button
          type="button"
          onClick={goToToday}
          className="text-center rounded-sm px-2 py-1 md:hover:text-accent-blue transition-colors focus-ring"
          aria-label="Go to today"
        >
          <span className="text-foreground font-bold text-base block leading-tight">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </span>
          {normalizedMarks && (
            <span className="text-muted text-[11px] font-medium block mt-0.5 tabular">
              {monthMarkedCount} logged in {MONTH_NAMES[viewMonth].slice(0, 3)}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={goToNextMonth}
          className="p-2 rounded-lg md:hover:bg-surface-highlight pressable-inline focus-ring"
          aria-label="Next month"
        >
          <ChevronRight size={20} className="text-foreground" />
        </button>
      </div>

      {/* Day-of-week labels */}
      <div className="grid grid-cols-7 gap-1 mb-1">
        {DAY_LABELS.map((label, i) => (
          <div
            key={i}
            className={`text-center text-[11px] font-semibold pb-1 ${
              i === 0 ? 'text-accent-red' : 'text-muted'
            }`}
          >
            {label}
          </div>
        ))}
      </div>

      {/* Day grid */}
      <div className="grid grid-cols-7 gap-1">
        {calendarDays.map((cell, i) => {
          const dateStr = toDateStr(cell);
          const isSelected = dateStr === selectedDate;
          const isToday = dateStr === todayStr;
          const disabled = cell.ghost || isDisabled(dateStr);
          const isMarked = !disabled && Boolean(normalizedMarks?.has(dateStr));

          let cellClass =
            'aspect-square flex flex-col items-center justify-center rounded-lg text-sm font-medium transition-colors';

          if (disabled) {
            cellClass += ' text-muted/30 cursor-default';
          } else if (isSelected) {
            cellClass +=
              ' bg-accent-blue text-primary-foreground font-bold ring-2 ring-accent-blue/50';
          } else if (isToday) {
            cellClass +=
              ' border-2 border-accent-blue text-accent-blue font-bold md:hover:bg-accent-blue/10';
          } else if (isMarked) {
            cellClass +=
              ' bg-accent-blue/10 text-foreground font-semibold md:hover:bg-accent-blue/20';
          } else {
            cellClass +=
              ' text-foreground md:hover:bg-surface-highlight active:bg-surface-highlight';
          }

          return (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => !disabled && handleSelect(cell)}
              className={cellClass}
              aria-label={isMarked ? `${dateStr} (logged)` : dateStr}
              aria-selected={isSelected}
            >
              <span className="leading-none">{cell.day}</span>
              {normalizedMarks && !disabled && (
                <span
                  aria-hidden="true"
                  className={`mt-1 w-1.5 h-1.5 rounded-full ${
                    isMarked
                      ? isSelected
                        ? 'bg-primary-foreground'
                        : 'bg-accent-blue'
                      : 'bg-transparent'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {normalizedMarks && (
        <>
          <div className="flex items-center justify-center gap-3 pt-3 mt-3 border-t border-border text-[11px] text-muted flex-wrap">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-accent-blue" />
              {markedLegendLabel}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-accent-blue ring-1 ring-accent-blue/60" />
              Selected
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-surface-highlight border border-border" />
              Empty
            </span>
          </div>

          {conflictDate && (
            <div className="mt-3 rounded-xl border border-accent-blue/40 bg-surface-highlight/60 p-3 space-y-2">
              <p className="text-xs font-semibold text-foreground">
                {conflictDate} already has an entry
                {normalizedMarks.get(conflictDate)
                  ? ` (${normalizedMarks.get(conflictDate)})`
                  : ''}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = conflictDate;
                    setConflictDate(null);
                    onClose?.();
                    onEditExistingDate?.(target);
                  }}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold press-feedback focus-ring"
                >
                  Edit existing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = conflictDate;
                    setConflictDate(null);
                    onSelect(target);
                  }}
                  className="py-1.5 px-2.5 rounded-lg border border-border bg-surface text-foreground text-xs font-semibold press-feedback focus-ring"
                >
                  Pick anyway
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Footer */}
      <div className="flex gap-3 mt-5">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 bg-surface-highlight text-foreground py-2.5 rounded-lg font-medium md:hover:bg-surface transition-colors focus-ring press-feedback"
        >
          Cancel
        </button>
      </div>
    </ModalShell>
  );
};
