import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Trash2 } from 'lucide-react';
import { useToastState } from '../../../services/toast.ts';
import { useMotionMode } from '../../../hooks/useMotionMode.ts';
import { useKeyboardVisible } from '../../../hooks/useKeyboardVisible.ts';
import { SCREEN_TABS_BOTTOM_CLEARANCE_PX } from './ScreenTabs.tsx';
import type { MotionProps } from 'framer-motion';

const KEYBOARD_BOTTOM_TRANSITION =
  'bottom 0.28s cubic-bezier(0.25, 0.8, 0.25, 1)';

/**
 * Floating bottom-centre pure-info toast host for food logging feedback.
 *
 * Subscribes directly to the toast service singleton so toast updates never
 * re-render the orchestrator or carousel screens. Renders in a body portal
 * above modals, clears the floating bottom tab bar when the keyboard is hidden,
 * and rides above the keyboard when visible.
 */
export const ToastHost = () => {
  const toast = useToastState();
  const motionMode = useMotionMode();
  const { isKeyboardVisible } = useKeyboardVisible();

  if (typeof document === 'undefined') {
    return null;
  }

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
          initial: { opacity: 0, y: 18, scale: 0.96 },
          animate: { opacity: 1, y: 0, scale: 1 },
          exit: {
            opacity: 0,
            y: 14,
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

  const isFoodLogToast = toast != null && 'action' in toast;
  const isRemoved = toast?.tone === 'removed';

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 z-[2001] flex justify-center"
      style={{
        bottom: isKeyboardVisible
          ? 'calc(var(--keyboard-inset, 0px) + var(--spacing) * 3)'
          : `calc(var(--sab, 0px) + ${SCREEN_TABS_BOTTOM_CLEARANCE_PX}px + var(--spacing) * 2)`,
        paddingLeft: 'calc(var(--spacing) * 4 + var(--sal, 0px))',
        paddingRight: 'calc(var(--spacing) * 4 + var(--sar, 0px))',
        transition: isFull ? KEYBOARD_BOTTOM_TRANSITION : undefined,
      }}
    >
      <AnimatePresence mode="wait">
        {toast ? (
          <motion.div
            key={toast.id}
            data-testid={isFoodLogToast ? 'food-log-toast' : 'app-toast'}
            {...motionProps}
            // Keep overflow unclipped on this blurred layer so backdrop-blur-2xl
            // stays intact in Android WebView.
            className="notif-glass-banner backdrop-blur-2xl backdrop-saturate-150 pointer-events-none flex w-fit max-w-[min(22rem,100%)] items-center gap-2.5 rounded-2xl border px-3.5 py-2.5"
          >
            <span
              data-testid={
                isFoodLogToast ? 'food-log-toast-badge' : 'app-toast-badge'
              }
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                isRemoved
                  ? 'bg-surface-highlight/80 text-muted ring-1 ring-border/60'
                  : 'bg-accent-green/15 text-accent-green ring-1 ring-accent-green/25'
              }`}
            >
              {isRemoved ? (
                <Trash2 size={14} aria-hidden="true" />
              ) : (
                <Check size={15} strokeWidth={2.5} aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground leading-snug">
                {toast.title}
              </p>
              {toast.detail ? (
                <p className="mt-0.5 truncate text-xs text-muted leading-snug">
                  {toast.detail}
                </p>
              ) : null}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>,
    document.body
  );
};
