import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, X } from 'lucide-react';
import { IN_APP_BANNER_DURATION_MS } from '../../../constants/notifications/notificationConfig.ts';
import {
  dismissActiveBanner,
  markInAppNotificationRead,
  useNotificationState,
} from '../../../services/notifications.ts';
import { getNotificationPresentation } from '../../../utils/notifications/notificationPresentation.ts';
import { useMotionMode } from '../../../hooks/useMotionMode.ts';
import type { MotionProps } from 'framer-motion';
import type { CSSProperties } from 'react';
import type { NotificationExtra } from '../../../utils/notifications/notificationPlanner.ts';

interface CountdownState {
  bannerId: string | null;
  remainingMs: number;
  startedAt: number;
}

const SWIPE_DISMISS_OFFSET_PX = -28;
const SWIPE_DISMISS_VELOCITY = -240;

/**
 * Floating top-of-screen live in-app notification banner.
 *
 * Subscribes directly to the notification service singleton so live alerts
 * never re-render the orchestrator or carousel screens. Renders in a body
 * portal above modals so test alerts and real-time events remain visible even
 * from Settings or tracker overlays.
 *
 * Motion: GPU-composited spring entrance/exit, native swipe-up dismiss, and a
 * compositor-only `scaleX` countdown bar that stays in lockstep with hover,
 * focus, and drag pause states.
 */
export const InAppNotificationBanner = ({
  onAction,
}: {
  onAction?: (extra: NotificationExtra) => void;
}) => {
  const { activeBanner } = useNotificationState();
  const motionMode = useMotionMode();
  const [pausedBannerId, setPausedBannerId] = useState<string | null>(null);
  const [draggingBannerId, setDraggingBannerId] = useState<string | null>(null);

  const bannerId = activeBanner?.id ?? null;
  const isPaused =
    Boolean(bannerId) &&
    (pausedBannerId === bannerId || draggingBannerId === bannerId);

  // Track exact remaining time across hover/focus/drag pauses so the JS timer
  // stays locked to the CSS `scaleX` progress bar without re-rendering.
  const timerStateRef = useRef<CountdownState>({
    bannerId: null,
    remainingMs: IN_APP_BANNER_DURATION_MS,
    startedAt: 0,
  });

  useEffect(() => {
    if (!bannerId) {
      timerStateRef.current = {
        bannerId: null,
        remainingMs: IN_APP_BANNER_DURATION_MS,
        startedAt: 0,
      };
      return undefined;
    }

    if (timerStateRef.current.bannerId !== bannerId) {
      timerStateRef.current = {
        bannerId,
        remainingMs: IN_APP_BANNER_DURATION_MS,
        startedAt: Date.now(),
      };
    }

    if (isPaused) {
      return undefined;
    }

    const delay = Math.max(50, timerStateRef.current.remainingMs);
    timerStateRef.current.startedAt = Date.now();
    const timer = window.setTimeout(() => {
      dismissActiveBanner();
    }, delay);

    return () => {
      window.clearTimeout(timer);
      if (timerStateRef.current.bannerId === bannerId) {
        const elapsed = Date.now() - timerStateRef.current.startedAt;
        timerStateRef.current.remainingMs = Math.max(
          0,
          timerStateRef.current.remainingMs - elapsed
        );
      }
    };
  }, [bannerId, isPaused]);

  if (typeof document === 'undefined') {
    return null;
  }

  const presentation = activeBanner
    ? getNotificationPresentation(activeBanner)
    : null;
  const Icon = presentation?.icon;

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

  const handleOpen = () => {
    if (!activeBanner) {
      return;
    }
    const targetExtra = activeBanner.extra;
    const targetId = activeBanner.id;
    dismissActiveBanner();
    markInAppNotificationRead(targetId).catch(() => {});
    if (targetExtra) {
      onAction?.(targetExtra);
    }
  };

  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[2000] flex justify-center px-3"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + var(--spacing) * 2)',
      }}
      aria-live="polite"
    >
      <AnimatePresence mode="wait">
        {activeBanner ? (
          <motion.div
            key={activeBanner.id}
            role="region"
            aria-label="Notification alert"
            drag={isFull ? 'y' : false}
            dragConstraints={{ top: -96, bottom: 0 }}
            dragElastic={{ top: 0.25, bottom: 0.05 }}
            dragSnapToOrigin
            onDragStart={() => setDraggingBannerId(bannerId)}
            onDragEnd={(_event, info) => {
              setDraggingBannerId(null);
              if (
                info.offset.y <= SWIPE_DISMISS_OFFSET_PX ||
                info.velocity.y <= SWIPE_DISMISS_VELOCITY
              ) {
                dismissActiveBanner();
              }
            }}
            onMouseEnter={() => setPausedBannerId(bannerId)}
            onMouseLeave={() => setPausedBannerId(null)}
            onFocus={() => setPausedBannerId(bannerId)}
            onBlur={() => setPausedBannerId(null)}
            {...motionProps}
            className="notif-glass-banner backdrop-blur-2xl backdrop-saturate-150 pointer-events-auto relative flex w-full max-w-md items-start gap-2.5 rounded-2xl border p-3.5 touch-pan-x"
          >
            <button
              type="button"
              onClick={handleOpen}
              className="group flex min-w-0 flex-1 items-start gap-3 text-left focus-ring rounded-xl"
            >
              {Icon ? (
                <span
                  className={`notif-banner-icon mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-active:scale-90 md:group-hover:scale-105 ${presentation.badgeClass}`}
                >
                  <Icon size={18} aria-hidden="true" />
                </span>
              ) : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm font-semibold text-foreground leading-snug">
                    {activeBanner.title}
                  </p>
                </div>
                {activeBanner.body ? (
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted leading-snug">
                    {activeBanner.body}
                  </p>
                ) : null}
                {presentation?.actionLabel ? (
                  <span className="mt-1 inline-flex items-center gap-0.5 text-xs font-medium text-accent-blue">
                    <span>{presentation.actionLabel}</span>
                    <ChevronRight
                      size={13}
                      aria-hidden="true"
                      className="transition-transform duration-150 group-active:translate-x-0.5 md:group-hover:translate-x-0.5"
                    />
                  </span>
                ) : null}
              </div>
            </button>
            <button
              type="button"
              onClick={dismissActiveBanner}
              aria-label="Dismiss notification banner"
              className="shrink-0 rounded-full p-1 text-muted transition-colors md:hover:bg-surface-highlight/70 md:hover:text-foreground pressable-inline focus-ring"
            >
              <X size={16} aria-hidden="true" />
            </button>

            {/* Compositor-only auto-dismiss progress bar clipped inside its own rounded layer
                so backdrop-blur-2xl on the banner stays undisturbed in Android WebView. */}
            {!isOff ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl"
              >
                <span
                  data-testid="notification-banner-progress"
                  className="notif-banner-progress pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-primary/70"
                  style={
                    {
                      '--notif-banner-ms': `${IN_APP_BANNER_DURATION_MS}ms`,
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
