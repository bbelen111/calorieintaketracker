import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { RotateCcw, Target, X } from 'lucide-react';
import { goals as baseGoals } from '../../../constants/goals/goals';
import { useMotionMode } from '../../../hooks/useMotionMode';
import type { CSSProperties } from 'react';
import type { MotionProps } from 'framer-motion';
import type { GoalKey } from '../../../types/phases.ts';

/** A goal switch that can still be undone. */
export interface GoalSwitchUndo {
  id: string;
  previousGoal: GoalKey;
  previousGoalChangedAt?: number | null;
  previousDurationDays?: number;
  nextGoal: GoalKey;
}

interface GoalSwitchUndoBannerProps {
  undoState: GoalSwitchUndo | null;
  goals?: typeof baseGoals;
  onUndo: () => void;
  onDismiss?: () => void;
}

interface CountdownState {
  id: string | null;
  remainingMs: number;
  startedAt: number;
}

export const GOAL_SWITCH_UNDO_DURATION_MS = 8000;

const SWIPE_DISMISS_OFFSET_PX = -28;
const SWIPE_DISMISS_VELOCITY = -240;

const GOAL_BADGE_CLASS_BY_BG: Record<string, string> = {
  'bg-accent-purple':
    'bg-accent-purple/15 text-accent-purple ring-1 ring-accent-purple/25',
  'bg-accent-green':
    'bg-accent-green/15 text-accent-green ring-1 ring-accent-green/25',
  'bg-accent-blue':
    'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue/25',
  'bg-accent-yellow':
    'bg-accent-yellow/15 text-accent-yellow ring-1 ring-accent-yellow/25',
  'bg-accent-orange':
    'bg-accent-orange/15 text-accent-orange ring-1 ring-accent-orange/25',
};

/**
 * Floating top-of-screen Undo banner shown right after an independent goal
 * switch, allowing one-tap restoration of both `selectedGoal` and its original
 * `goalChangedAt` (`Day N`) timestamp.
 *
 * Modeled directly on `InAppNotificationBanner` (body portal, swipe-up dismiss,
 * GPU-composited spring motion, and hover/focus/drag-paused `scaleX` progress bar).
 */
export const GoalSwitchUndoBanner = ({
  undoState,
  goals,
  onUndo,
  onDismiss,
}: GoalSwitchUndoBannerProps) => {
  const motionMode = useMotionMode();
  const [pausedId, setPausedId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const undoId = undoState?.id ?? null;
  const isPaused =
    Boolean(undoId) && (pausedId === undoId || draggingId === undoId);

  // Track exact remaining time across hover/focus/drag pauses so the JS timer
  // stays locked to the CSS `scaleX` progress bar without re-rendering.
  const timerStateRef = useRef<CountdownState>({
    id: null,
    remainingMs: GOAL_SWITCH_UNDO_DURATION_MS,
    startedAt: 0,
  });

  useEffect(() => {
    if (!undoId) {
      timerStateRef.current = {
        id: null,
        remainingMs: GOAL_SWITCH_UNDO_DURATION_MS,
        startedAt: 0,
      };
      return undefined;
    }

    if (timerStateRef.current.id !== undoId) {
      timerStateRef.current = {
        id: undoId,
        remainingMs: GOAL_SWITCH_UNDO_DURATION_MS,
        startedAt: Date.now(),
      };
    }

    if (isPaused) {
      return undefined;
    }

    const delay = Math.max(50, timerStateRef.current.remainingMs);
    timerStateRef.current.startedAt = Date.now();
    const timer = window.setTimeout(() => {
      onDismissRef.current?.();
    }, delay);

    return () => {
      window.clearTimeout(timer);
      if (timerStateRef.current.id === undoId) {
        const elapsed = Date.now() - timerStateRef.current.startedAt;
        timerStateRef.current.remainingMs = Math.max(
          0,
          timerStateRef.current.remainingMs - elapsed
        );
      }
    };
  }, [undoId, isPaused]);

  if (typeof document === 'undefined') {
    return null;
  }

  const resolvedGoals = goals ?? baseGoals;
  const nextGoalMeta = undoState
    ? (resolvedGoals[undoState.nextGoal] ?? baseGoals[undoState.nextGoal])
    : null;
  const prevGoalMeta = undoState
    ? (resolvedGoals[undoState.previousGoal] ??
      baseGoals[undoState.previousGoal])
    : null;

  const NextIcon = nextGoalMeta?.icon ?? Target;
  const badgeClass =
    GOAL_BADGE_CLASS_BY_BG[nextGoalMeta?.color as string] ??
    'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue/25';
  const progressColorClass = nextGoalMeta?.color ?? 'bg-primary/70';

  const previousDurationDays = Math.max(
    0,
    Math.floor(Number(undoState?.previousDurationDays) || 0)
  );
  const restoreSubtitle = prevGoalMeta
    ? previousDurationDays >= 1
      ? `Undo to restore ${prevGoalMeta.label} · Day ${previousDurationDays + 1}`
      : `Undo to restore ${prevGoalMeta.label}`
    : 'Undo to restore previous goal';

  const isOff = motionMode === 'off';
  const isFull = motionMode === 'full';
  const motionProps: MotionProps = isOff
    ? {
        initial: { opacity: 1, y: 0, scale: 1 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, transition: { duration: 0.01 } },
        transition: { duration: 0.01 },
      }
    : isFull
      ? {
          initial: { opacity: 0, y: -22, scale: 0.96 },
          animate: { opacity: 1, y: 0, scale: 1 },
          exit: {
            opacity: 0,
            y: -18,
            scale: 0.96,
            transition: { duration: 0.16, ease: [0.32, 0, 0.67, 0] },
          },
          transition: {
            type: 'spring',
            stiffness: 440,
            damping: 32,
            mass: 0.85,
          },
        }
      : {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          exit: { opacity: 0, transition: { duration: 0.14 } },
          transition: { duration: 0.18, ease: 'easeOut' },
        };

  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[2001] flex justify-center px-3"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + var(--spacing) * 2)',
      }}
      aria-live="polite"
    >
      <AnimatePresence mode="wait">
        {undoState ? (
          <motion.div
            key={undoState.id}
            role="region"
            aria-label="Goal switch undo"
            drag={isFull ? 'y' : false}
            dragConstraints={{ top: -96, bottom: 0 }}
            dragElastic={{ top: 0.25, bottom: 0.05 }}
            dragSnapToOrigin
            onDragStart={() => setDraggingId(undoId)}
            onDragEnd={(_event, info) => {
              setDraggingId(null);
              if (
                info.offset.y <= SWIPE_DISMISS_OFFSET_PX ||
                info.velocity.y <= SWIPE_DISMISS_VELOCITY
              ) {
                onDismiss?.();
              }
            }}
            onMouseEnter={() => setPausedId(undoId)}
            onMouseLeave={() => setPausedId(null)}
            onFocus={() => setPausedId(undoId)}
            onBlur={() => setPausedId(null)}
            {...motionProps}
            className="notif-glass-banner backdrop-blur-2xl backdrop-saturate-150 pointer-events-auto relative flex w-full max-w-md items-center gap-2.5 rounded-2xl border p-3.5 touch-pan-x"
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badgeClass}`}
            >
              <NextIcon size={18} aria-hidden="true" />
            </span>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground leading-snug">
                Switched to {nextGoalMeta?.label ?? undoState.nextGoal}
              </p>
              <p className="mt-0.5 truncate text-xs text-muted leading-snug">
                {restoreSubtitle}
              </p>
            </div>

            <button
              type="button"
              onClick={onUndo}
              className={`inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shrink-0 focus-ring ${
                isOff
                  ? ''
                  : 'transition-[filter,transform] duration-150 active:scale-95 press-feedback'
              }`}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Undo</span>
            </button>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss goal switch undo"
              className="shrink-0 rounded-full p-1 text-muted transition-colors md:hover:bg-surface-highlight/70 md:hover:text-foreground pressable-inline focus-ring"
            >
              <X size={16} aria-hidden="true" />
            </button>

            {!isOff ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
              >
                <span
                  data-testid="goal-switch-undo-progress"
                  className={`notif-banner-progress pointer-events-none absolute inset-x-0 bottom-0 h-[2px] ${progressColorClass}`}
                  style={
                    {
                      '--notif-banner-ms': `${GOAL_SWITCH_UNDO_DURATION_MS}ms`,
                      animationPlayState: isPaused ? 'paused' : 'running',
                    } as CSSProperties
                  }
                />
              </div>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>,
    document.body
  );
};
