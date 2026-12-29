import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell } from 'lucide-react';
import { useNotificationState } from '../../../services/notifications.ts';
import { useMotionMode } from '../../../hooks/useMotionMode.ts';
import type { MotionProps } from 'framer-motion';

interface NotificationBellButtonProps {
  onOpen?: () => void;
  /** Shown instead of the live count. */
  unreadCountOverride?: number;
  /** `'capsule'` drops standalone pill chrome for embedding inside a fused header capsule. */
  variant?: 'circle' | 'capsule';
}

/**
 * Notification bell button rendered in `AppHeader` (standalone soft glass
 * circle, or the left half of the fused header action capsule). Subscribes to
 * the notification service singleton directly so unread count updates re-render
 * this button alone — never the header or the orchestrator.
 *
 * Plays a GPU-only damped bell swing + single-shot halo when unread count
 * increases, and pops/shrinks the badge cleanly across all three motion modes.
 */
export const NotificationBellButton = ({
  onOpen,
  unreadCountOverride,
  variant = 'circle',
}: NotificationBellButtonProps) => {
  const { unreadCount: storeUnreadCount } = useNotificationState();
  const motionMode = useMotionMode();
  const unreadCount =
    typeof unreadCountOverride === 'number'
      ? Math.max(0, Math.round(unreadCountOverride))
      : storeUnreadCount;
  const isCapsule = variant === 'capsule';

  // Track unread increases during render (no effect) so the arrival halo/pop
  // only fire when a new notification arrives, never on initial mount or tap.
  // Tapping the bell increments `ringId` alone so the icon gives tactile chime feedback.
  const [ringTrack, setRingTrack] = useState({
    prevCount: unreadCount,
    ringId: 0,
    arrivalId: 0,
  });
  if (unreadCount !== ringTrack.prevCount) {
    const increased = unreadCount > ringTrack.prevCount;
    setRingTrack({
      prevCount: unreadCount,
      ringId: increased ? ringTrack.ringId + 1 : ringTrack.ringId,
      arrivalId: increased ? ringTrack.arrivalId + 1 : ringTrack.arrivalId,
    });
  }

  const badgeLabel = unreadCount > 99 ? '99+' : String(unreadCount);
  const isFull = motionMode === 'full';
  const isOff = motionMode === 'off';

  const handleClick = () => {
    if (isFull) {
      setRingTrack((prev) => ({ ...prev, ringId: prev.ringId + 1 }));
    }
    onOpen?.();
  };

  const badgeMotion: MotionProps = isOff
    ? {
        initial: { opacity: 1, scale: 1 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, transition: { duration: 0.01 } },
        transition: { duration: 0.01 },
      }
    : isFull
      ? {
          initial: { opacity: 0, scale: 0.5 },
          animate: { opacity: 1, scale: 1 },
          exit: {
            opacity: 0,
            scale: 0.45,
            transition: { duration: 0.14, ease: [0.32, 0, 0.67, 0] },
          },
          transition: { duration: 0.24, ease: [0.34, 1.56, 0.64, 1] },
        }
      : {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          exit: { opacity: 0, transition: { duration: 0.12 } },
          transition: { duration: 0.15, ease: 'easeOut' },
        };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={
        unreadCount > 0
          ? `Open notifications (${unreadCount} unread)`
          : 'Open notifications'
      }
      className={`group relative inline-flex items-center justify-center transition-colors duration-200 md:hover:bg-surface-highlight/60 md:hover:text-foreground pressable-inline focus-ring ${
        isCapsule
          ? 'h-[40px] w-[44px] rounded-l-full'
          : 'rounded-full border border-border/50 bg-surface/60 p-2.5 shadow-sm'
      } ${unreadCount > 0 ? 'text-foreground' : 'text-muted'}`}
    >
      <span
        key={ringTrack.ringId}
        className={`flex items-center justify-center ${ringTrack.ringId > 0 ? 'notif-bell-ring' : ''}`}
      >
        <Bell
          size={isCapsule ? 20 : 22}
          className="shrink-0"
          aria-hidden="true"
        />
      </span>

      <AnimatePresence initial={false}>
        {unreadCount > 0 ? (
          <motion.span
            key="unread-badge"
            aria-hidden="true"
            data-testid="notification-unread-badge"
            {...badgeMotion}
            className={`pointer-events-none absolute -top-1 -right-1 flex items-center justify-center rounded-full bg-accent-red px-1 py-0.5 font-bold leading-none text-white ring-2 ring-background shadow-xs ${
              isCapsule
                ? 'min-w-[18px] min-h-[18px] text-[10px]'
                : 'min-w-5 min-h-5 text-[11px]'
            }`}
          >
            {ringTrack.arrivalId > 0 && isFull ? (
              <span
                key={`halo-${ringTrack.arrivalId}`}
                className="notif-badge-halo pointer-events-none absolute inset-0 rounded-full bg-accent-red"
              />
            ) : null}
            <span
              key={badgeLabel}
              className={`relative z-10 ${ringTrack.arrivalId > 0 ? 'notif-badge-pop' : ''}`}
            >
              {badgeLabel}
            </span>
          </motion.span>
        ) : null}
      </AnimatePresence>
    </button>
  );
};
