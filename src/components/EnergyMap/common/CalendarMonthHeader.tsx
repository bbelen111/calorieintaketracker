import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode.ts';
import type { MouseEvent, PointerEvent, TouchEvent, WheelEvent } from 'react';
import type { Easing } from 'framer-motion';

interface CalendarMonthHeaderProps {
  /** 0-11. */
  currentMonth: number;
  currentYear: number;
  yearRange: number[];
  monthNames?: string[];
  monthCounts?: Record<number, number> | null;
  slideDirection?: number;
  canGoNextMonth?: boolean;
  maxYear?: number | null;
  maxMonth?: number | null;
  isModalOpen?: boolean;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onSelectMonth?: (month: number) => void;
  onSelectYear?: (year: number) => void;
  className?: string;
}

const DEFAULT_MONTH_NAMES = [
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

const HEADER_EASE: Easing = [0.22, 1, 0.36, 1];
const DISMISS_SWIPE_PX = 10;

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

export const CalendarMonthHeader = ({
  currentMonth,
  currentYear,
  yearRange,
  monthNames = DEFAULT_MONTH_NAMES,
  monthCounts = null,
  slideDirection = 0,
  canGoNextMonth = true,
  maxYear = null,
  maxMonth = null,
  isModalOpen = true,
  onPrevMonth,
  onNextMonth,
  onSelectMonth,
  onSelectYear,
  className = 'mb-4',
}: CalendarMonthHeaderProps) => {
  const reducedMotion = useReducedMotionPreference();
  const [activePicker, setActivePicker] = useState<'month' | 'year' | null>(
    null
  ); // null | 'month' | 'year'
  const [wasModalOpen, setWasModalOpen] = useState(isModalOpen);

  if (wasModalOpen !== isModalOpen) {
    setWasModalOpen(isModalOpen);
    if (!isModalOpen && activePicker !== null) {
      setActivePicker(null);
    }
  }

  const backdropGestureRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    dismissed: false,
  });
  const wheelDismissedRef = useRef(false);

  useEffect(() => {
    if (!activePicker) return undefined;

    backdropGestureRef.current = {
      active: false,
      startX: 0,
      startY: 0,
      dismissed: false,
    };
    wheelDismissedRef.current = false;

    return undefined;
  }, [activePicker]);

  const closePicker = () => setActivePicker(null);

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
      closePicker();
    }
  };

  const handleBackdropTouchEnd = (event: TouchEvent) => {
    event.stopPropagation();
    const state = backdropGestureRef.current;
    if (!state.active || state.dismissed) return;
    state.dismissed = true;
    state.active = false;
    event.preventDefault();
    closePicker();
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
      closePicker();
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
    closePicker();
  };

  const handleBackdropWheel = (event: WheelEvent) => {
    event.stopPropagation();
    if (wheelDismissedRef.current) return;
    wheelDismissedRef.current = true;
    closePicker();
  };

  const headerSlideDir = reducedMotion ? 0 : slideDirection;

  return (
    <div className="relative">
      <div className={`flex items-center justify-between gap-2 ${className}`}>
        <button
          type="button"
          onClick={onPrevMonth}
          className="p-2 rounded-xl bg-surface-highlight/75 border border-border/75 text-foreground transition-colors pressable-inline focus-ring md:hover:bg-surface-highlight"
          aria-label="Previous month"
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>

        <div className="flex-1 min-w-0 grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
          <div className="flex justify-end min-w-0">
            <button
              type="button"
              onClick={() =>
                setActivePicker((prev) => (prev === 'month' ? null : 'month'))
              }
              aria-expanded={activePicker === 'month'}
              aria-haspopup="true"
              className={`px-1.5 py-0.5 rounded-lg text-lg font-bold underline underline-offset-4 transition-colors duration-150 focus-ring whitespace-nowrap ${
                activePicker === 'month'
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
                    key={`hdr-m-${currentMonth}`}
                    custom={headerSlideDir}
                    variants={headerTextVariants}
                    initial={reducedMotion ? false : 'enter'}
                    animate="center"
                    exit={reducedMotion ? { opacity: 0 } : 'exit'}
                    transition={{
                      duration: reducedMotion ? 0 : 0.11,
                      ease: HEADER_EASE,
                    }}
                    className="inline-block"
                  >
                    {monthNames[currentMonth]}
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
              onClick={() =>
                setActivePicker((prev) => (prev === 'year' ? null : 'year'))
              }
              aria-expanded={activePicker === 'year'}
              aria-haspopup="true"
              className={`px-1.5 py-0.5 rounded-lg text-lg font-bold underline underline-offset-4 transition-colors duration-150 focus-ring whitespace-nowrap ${
                activePicker === 'year'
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
                    key={`hdr-y-${currentYear}`}
                    custom={headerSlideDir}
                    variants={headerTextVariants}
                    initial={reducedMotion ? false : 'enter'}
                    animate="center"
                    exit={reducedMotion ? { opacity: 0 } : 'exit'}
                    transition={{
                      duration: reducedMotion ? 0 : 0.11,
                      ease: HEADER_EASE,
                    }}
                    className="inline-block"
                  >
                    {currentYear}
                  </motion.span>
                </AnimatePresence>
              </span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onNextMonth}
          disabled={!canGoNextMonth}
          aria-disabled={!canGoNextMonth}
          className={`p-2 rounded-xl border border-border/75 transition-colors focus-ring ${
            canGoNextMonth
              ? 'bg-surface-highlight/75 text-foreground pressable-inline md:hover:bg-surface-highlight'
              : 'bg-surface-highlight/40 text-muted/60 opacity-40 cursor-default'
          }`}
          aria-label="Next month"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>

      {/* Month / Year Popup Overlays — anchored beneath the nav row */}
      <AnimatePresence mode="wait">
        {activePicker && (
          <React.Fragment key="subpicker-layer">
            <motion.div
              aria-hidden="true"
              data-testid="calendar-subpicker-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{
                duration: reducedMotion ? 0 : 0.14,
                ease: 'easeOut',
              }}
              className="fixed inset-0 z-40 touch-none"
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
            />
            <div
              className="absolute inset-x-0 top-full mt-2 z-50 flex justify-center pointer-events-none"
              onClick={(event) => event.stopPropagation()}
            >
              {activePicker === 'month' ? (
                <motion.div
                  key="month-popup"
                  initial={
                    reducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: -6, scale: 0.96 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: -4, scale: 0.96 }
                  }
                  transition={{
                    duration: reducedMotion ? 0 : 0.16,
                    ease: HEADER_EASE,
                  }}
                  style={{
                    transformOrigin: 'top center',
                    willChange: 'transform, opacity',
                  }}
                  onTouchStart={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="pointer-events-auto grid grid-cols-3 gap-1.5 p-2.5 bg-surface rounded-2xl border border-border shadow-2xl w-72"
                >
                  {monthNames.map((month, index) => {
                    const isFutureMonth =
                      maxYear != null &&
                      (currentYear > maxYear ||
                        (currentYear === maxYear &&
                          maxMonth != null &&
                          index > maxMonth));
                    const isCurrent = index === currentMonth;
                    const monthCount =
                      monthCounts != null ? (monthCounts[index] ?? 0) : null;
                    return (
                      <button
                        key={month}
                        type="button"
                        disabled={isFutureMonth}
                        aria-disabled={isFutureMonth}
                        onClick={() => {
                          if (isFutureMonth) return;
                          onSelectMonth?.(index);
                          closePicker();
                        }}
                        className={`py-2.5 px-2 rounded-lg text-xs font-semibold border transition-colors focus-ring whitespace-nowrap ${
                          monthCount != null
                            ? 'flex items-center justify-between gap-1.5'
                            : ''
                        } ${
                          isFutureMonth
                            ? 'bg-surface-highlight/25 border-border/40 text-muted/45 cursor-default'
                            : isCurrent
                              ? 'bg-primary border-accent-blue text-primary-foreground'
                              : 'bg-surface-highlight/65 border-border/60 text-foreground pressable-inline md:hover:bg-surface-highlight'
                        }`}
                      >
                        <span>{month.slice(0, 3)}</span>
                        {monthCount != null && !isFutureMonth && (
                          <>
                            {' '}
                            <span
                              className={`tabular text-[11px] ${
                                isCurrent
                                  ? 'text-primary-foreground/90'
                                  : monthCount > 0
                                    ? 'text-accent-blue'
                                    : 'text-muted/65'
                              }`}
                            >
                              {monthCount}
                            </span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </motion.div>
              ) : (
                <motion.div
                  key="year-popup"
                  initial={
                    reducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: -6, scale: 0.96 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={
                    reducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, y: -4, scale: 0.96 }
                  }
                  transition={{
                    duration: reducedMotion ? 0 : 0.16,
                    ease: HEADER_EASE,
                  }}
                  style={{
                    transformOrigin: 'top center',
                    willChange: 'transform, opacity',
                  }}
                  onTouchStart={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  className="pointer-events-auto grid grid-cols-4 gap-1.5 p-2.5 bg-surface rounded-2xl border border-border shadow-2xl w-64"
                >
                  {yearRange.map((year) => {
                    const isFutureYear = maxYear != null && year > maxYear;
                    const isCurrent = year === currentYear;
                    return (
                      <button
                        key={year}
                        type="button"
                        disabled={isFutureYear}
                        aria-disabled={isFutureYear}
                        onClick={() => {
                          if (isFutureYear) return;
                          onSelectYear?.(year);
                          closePicker();
                        }}
                        className={`py-2.5 rounded-lg text-xs font-semibold border transition-colors focus-ring ${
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
              )}
            </div>
          </React.Fragment>
        )}
      </AnimatePresence>
    </div>
  );
};
