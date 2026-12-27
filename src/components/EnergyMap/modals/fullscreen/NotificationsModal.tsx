import { forwardRef, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell,
  BellOff,
  CheckCheck,
  ChevronRight,
  Maximize2,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { ModalShell } from '../../common/ModalShell.tsx';
import {
  FullscreenBackButton,
  FullscreenHeaderActionButton,
  FullscreenHeaderActionDivider,
  FullscreenHeaderActionPill,
} from '../../common/FullscreenHeaderButtons.tsx';
import { SegmentedToggle } from '../../common/SegmentedToggle.tsx';
import { SmoothHeight } from '../../common/SmoothHeight.tsx';
import { normalizeNotificationSettings } from '../../../../constants/notifications/notificationConfig.ts';
import {
  clearAllInAppNotifications,
  dismissInAppNotification,
  markAllInAppNotificationsRead,
  markInAppNotificationRead,
  reconcileNotifications,
  useNotificationState,
} from '../../../../services/notifications.ts';
import { getNotificationPresentation } from '../../../../utils/notifications/notificationPresentation.ts';
import { formatRelativeTime } from '../../../../utils/formatting/relativeTime.ts';
import { toLocalDateKey } from '../../../../utils/notifications/notificationPlanner.ts';
import { useMotionMode } from '../../../../hooks/useMotionMode.ts';
import type {
  MotionProps,
  TargetAndTransition,
  Transition,
} from 'framer-motion';
import type { MotionMode } from '../../../../constants/appearance/motion.ts';
import type { UserDataInput } from '../../../../types/userData.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { InAppNotification } from '../../../../utils/notifications/inAppNotifications.ts';
import type { NotificationExtra } from '../../../../utils/notifications/notificationPlanner.ts';
import type { SettingsFieldChange } from './settingsTypes.ts';

type InboxFilter = 'all' | 'unread';
type MotionStates = Pick<
  MotionProps,
  'initial' | 'animate' | 'exit' | 'transition'
>;

interface NotificationItemCardProps {
  item: InAppNotification;
  now: Date;
  compact?: boolean;
  glass?: boolean;
  motionMode?: MotionMode;
  enableLayoutGlide?: boolean;
  onOpenItem: (item: InAppNotification) => void;
  onDismissItem: (id: string) => void;
}

interface EmptyInboxContentProps {
  compact?: boolean;
  glass?: boolean;
  isNotificationsOff: boolean;
  isInAppPaused: boolean;
  onEnableInApp: () => void;
  onOpenNotificationSettings?: () => void;
}

interface NotificationsModalProps extends ModalBaseProps {
  initialView?: 'overlay' | 'fullscreen';
  userData?: UserDataInput;
  onFieldChange?: SettingsFieldChange;
  onOpenNotificationSettings: () => void;
  onNotificationAction?: (extra: NotificationExtra) => void;
}

const MINUTE_MS = 60_000;

/** Max notifications shown in the quick overlay before prompting to expand. */
export const OVERLAY_PREVIEW_LIMIT = 4;

/** Cap FLIP `layout="position"` sibling glides so 50-item clears never hitch. */
const MAX_LAYOUT_GLIDE_ITEMS = 20;

const NotificationItemCard = forwardRef<
  HTMLDivElement,
  NotificationItemCardProps
>(
  (
    {
      item,
      now,
      compact = false,
      glass = false,
      motionMode = 'full',
      enableLayoutGlide = false,
      onOpenItem,
      onDismissItem,
    },
    ref
  ) => {
    const presentation = getNotificationPresentation(item);
    const Icon = presentation.icon;
    const relativeTime = formatRelativeTime(item.createdAt, now);

    const isFull = motionMode === 'full';
    const isOff = motionMode === 'off';

    const exitTransition: TargetAndTransition = isOff
      ? { opacity: 0, transition: { duration: 0.01 } }
      : isFull
        ? {
            opacity: 0,
            x: 24,
            scale: 0.97,
            transition: { duration: 0.16, ease: [0.32, 0, 0.67, 0] },
          }
        : { opacity: 0, transition: { duration: 0.12, ease: 'easeOut' } };

    const layoutTransition: Transition | undefined = enableLayoutGlide
      ? { layout: { duration: 0.22, ease: [0.32, 0.72, 0, 1] } }
      : undefined;

    const surfaceClasses = glass
      ? item.read
        ? 'notif-glass-card rounded-2xl md:hover:border-foreground/18'
        : 'notif-glass-card-unread rounded-2xl md:hover:border-foreground/22'
      : item.read
        ? 'rounded-xl border-border/70 bg-surface-highlight/25'
        : 'rounded-xl border-primary/35 bg-surface-highlight/55 shadow-xs';

    return (
      <motion.div
        ref={ref}
        layout={enableLayoutGlide ? 'position' : false}
        exit={exitTransition}
        transition={layoutTransition}
        className={`group relative flex items-start gap-2 border transition-[background-color,border-color,box-shadow] duration-200 ${
          compact ? 'px-3.5 py-3' : 'px-3.5 py-3.5'
        } ${surfaceClasses}`}
      >
        <button
          type="button"
          onClick={() => onOpenItem(item)}
          className="flex min-w-0 flex-1 items-start gap-3 text-left focus-ring rounded-xl"
        >
          <span
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 group-active:scale-90 md:group-hover:scale-105 ${
              glass ? 'inset-shadow-[0_1px_0_rgb(255_255_255/0.12)]' : ''
            } ${presentation.badgeClass}`}
          >
            <Icon size={18} aria-hidden="true" />
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 pr-6">
              <AnimatePresence initial={false}>
                {!item.read ? (
                  <motion.span
                    key="unread-dot"
                    aria-hidden="true"
                    initial={
                      isOff ? { opacity: 1 } : { opacity: 0, scale: 0.4 }
                    }
                    animate={{ opacity: 1, scale: 1 }}
                    exit={
                      isOff
                        ? { opacity: 0, transition: { duration: 0.01 } }
                        : {
                            opacity: 0,
                            scale: 0,
                            transition: { duration: 0.14 },
                          }
                    }
                    transition={{ duration: 0.18 }}
                    className="h-2 w-2 shrink-0 rounded-full bg-primary"
                  />
                ) : null}
              </AnimatePresence>
              <p
                className={`truncate text-sm leading-snug transition-colors duration-200 ${
                  item.read
                    ? 'font-medium text-foreground/90'
                    : 'font-semibold text-foreground'
                }`}
              >
                {item.title}
                {!item.read ? <span className="sr-only"> (unread)</span> : null}
              </p>
            </div>

            {item.body ? (
              <p
                className={`mt-1 text-xs leading-relaxed text-muted ${
                  compact ? 'line-clamp-3' : ''
                }`}
              >
                {item.body}
              </p>
            ) : null}

            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-accent-blue">
                <span>{presentation.actionLabel}</span>
                <ChevronRight
                  size={14}
                  aria-hidden="true"
                  className="transition-transform duration-150 group-active:translate-x-0.5 md:group-hover:translate-x-0.5"
                />
              </span>
              {relativeTime ? (
                <span className="shrink-0 text-xs text-muted/90">
                  {relativeTime}
                </span>
              ) : null}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onDismissItem(item.id)}
          aria-label={`Dismiss ${item.title}`}
          className="absolute right-2.5 top-2.5 inline-flex items-center justify-center rounded-full p-1 text-muted/80 transition-colors md:hover:bg-foreground/10 md:hover:text-foreground pressable-inline focus-ring"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </motion.div>
    );
  }
);
NotificationItemCard.displayName = 'NotificationItemCard';

const EmptyInboxContent = ({
  compact = false,
  glass = false,
  isNotificationsOff,
  isInAppPaused,
  onEnableInApp,
  onOpenNotificationSettings,
}: EmptyInboxContentProps) => {
  const secondaryBtnClass = glass
    ? 'border border-foreground/12 bg-surface-highlight/50 text-foreground pressable-inline focus-ring md:hover:border-foreground/25 md:hover:bg-surface-highlight/70'
    : 'border border-border bg-surface-highlight text-foreground pressable-inline focus-ring md:hover:border-muted/50';

  return (
    <div
      className={`flex flex-col items-center justify-center text-center ${
        compact ? 'px-5 py-7' : 'flex-1 px-6 py-12'
      }`}
    >
      <div
        className={`notif-empty-icon mb-3 flex items-center justify-center rounded-2xl border ${
          compact ? 'h-11 w-11' : 'h-14 w-14 mb-4'
        } ${
          isNotificationsOff || isInAppPaused
            ? 'border-border bg-surface-highlight/50 text-muted'
            : 'border-accent-blue/25 bg-accent-blue/10 text-accent-blue'
        }`}
      >
        {isNotificationsOff || isInAppPaused ? (
          <BellOff size={compact ? 21 : 26} aria-hidden="true" />
        ) : (
          <Bell size={compact ? 21 : 26} aria-hidden="true" />
        )}
      </div>

      {isNotificationsOff ? (
        <>
          <h4
            className={`font-semibold text-foreground ${
              compact ? 'text-sm' : 'text-base'
            }`}
          >
            Notifications are off
          </h4>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">
            Turn on notifications to see daily check-ins, phase milestones,
            metabolic unlocks, and app updates right here.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onEnableInApp}
              className={`rounded-lg bg-primary font-semibold text-primary-foreground press-feedback focus-ring md:hover:brightness-110 ${
                compact ? 'px-3.5 py-2 text-xs' : 'px-4 py-2.5 text-sm'
              }`}
            >
              Enable in-app notifications
            </button>
            <button
              type="button"
              onClick={onOpenNotificationSettings}
              className={`${glass ? 'rounded-xl' : 'rounded-lg'} font-medium ${secondaryBtnClass} ${
                compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
              }`}
            >
              Notification settings
            </button>
          </div>
        </>
      ) : isInAppPaused ? (
        <>
          <h4
            className={`font-semibold text-foreground ${
              compact ? 'text-sm' : 'text-base'
            }`}
          >
            In-app inbox is paused
          </h4>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">
            Turn on in-app notifications to collect reminders, insights, and
            announcements in your header inbox.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onEnableInApp}
              className={`rounded-lg bg-primary font-semibold text-primary-foreground press-feedback focus-ring md:hover:brightness-110 ${
                compact ? 'px-3.5 py-2 text-xs' : 'px-4 py-2.5 text-sm'
              }`}
            >
              Turn on in-app inbox
            </button>
            <button
              type="button"
              onClick={onOpenNotificationSettings}
              className={`${glass ? 'rounded-xl' : 'rounded-lg'} font-medium ${secondaryBtnClass} ${
                compact ? 'px-3 py-2 text-xs' : 'px-4 py-2.5 text-sm'
              }`}
            >
              Notification settings
            </button>
          </div>
        </>
      ) : (
        <>
          <h4
            className={`font-semibold text-foreground ${
              compact ? 'text-sm' : 'text-base'
            }`}
          >
            You&rsquo;re all caught up
          </h4>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-muted">
            Reminders, phase milestones, metabolic unlocks, and updates will
            appear here as they arrive.
          </p>
          <button
            type="button"
            onClick={onOpenNotificationSettings}
            className={`mt-4 ${glass ? 'rounded-xl' : 'rounded-lg'} px-3.5 py-2 text-xs font-semibold ${secondaryBtnClass}`}
          >
            Manage notification rules
          </button>
        </>
      )}
    </div>
  );
};

/**
 * In-App Notification Center opened from the top header bell icon.
 *
 * Opens first as a compact top-right overlay card anchored beneath the header
 * (previewing up to `OVERLAY_PREVIEW_LIMIT` notifications) and smoothly
 * expands into the full-screen Notification Center whenever the user clicks
 * "View all" or the expand button (ideal when many notifications accumulate).
 */
export const NotificationsModal = ({
  isOpen,
  isClosing = false,
  initialView = 'overlay',
  userData,
  onClose,
  onFieldChange,
  onOpenNotificationSettings,
  onNotificationAction,
}: NotificationsModalProps) => {
  const { inAppNotifications, unreadCount } = useNotificationState();
  const motionMode = useMotionMode();
  const [viewMode, setViewMode] = useState(
    initialView === 'fullscreen' ? 'fullscreen' : 'overlay'
  );
  const [hasExpanded, setHasExpanded] = useState(false);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [now, setNow] = useState(() => new Date());

  const settings = useMemo(
    () => normalizeNotificationSettings(userData?.notifications),
    [userData?.notifications]
  );

  // Re-check due reminders when opened and keep relative timestamps fresh.
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    reconcileNotifications().catch(() => {});
    const intervalId = window.setInterval(() => setNow(new Date()), MINUTE_MS);
    return () => window.clearInterval(intervalId);
  }, [isOpen]);

  const effectiveFilter =
    filter === 'unread' && inAppNotifications.length === 0 ? 'all' : filter;

  // Track filter direction during render (no effect) so All <-> Unread swaps
  // glide directionally without an unmount blink.
  const [filterTrack, setFilterTrack] = useState<{
    lastFilter: InboxFilter;
    direction: 'left' | 'right' | null;
  }>({
    lastFilter: effectiveFilter,
    direction: null,
  });
  if (effectiveFilter !== filterTrack.lastFilter) {
    setFilterTrack({
      lastFilter: effectiveFilter,
      direction: effectiveFilter === 'unread' ? 'right' : 'left',
    });
  }

  const filterOptions = useMemo(
    (): { id: InboxFilter; label: string }[] => [
      { id: 'all', label: 'All' },
      {
        id: 'unread',
        label: unreadCount > 0 ? `Unread (${unreadCount})` : 'Unread',
      },
    ],
    [unreadCount]
  );

  const visibleItems = useMemo(() => {
    if (effectiveFilter === 'unread') {
      return inAppNotifications.filter((item) => !item.read);
    }
    return inAppNotifications;
  }, [effectiveFilter, inAppNotifications]);

  const overlayItems = useMemo(
    () => inAppNotifications.slice(0, OVERLAY_PREVIEW_LIMIT),
    [inAppNotifications]
  );
  const overflowCount = Math.max(
    0,
    inAppNotifications.length - OVERLAY_PREVIEW_LIMIT
  );

  const todayKey = useMemo(() => toLocalDateKey(now), [now]);

  const { todayItems, earlierItems } = useMemo(() => {
    const today: InAppNotification[] = [];
    const earlier: InAppNotification[] = [];
    visibleItems.forEach((item) => {
      const itemDateKey =
        item.dateKey || toLocalDateKey(new Date(item.createdAt));
      if (itemDateKey === todayKey) {
        today.push(item);
      } else {
        earlier.push(item);
      }
    });
    return { todayItems: today, earlierItems: earlier };
  }, [todayKey, visibleItems]);

  const handleOpenItem = useCallback(
    (item: InAppNotification) => {
      markInAppNotificationRead(item.id).catch(() => {});
      onClose?.();
      if (item.extra) {
        onNotificationAction?.(item.extra);
      }
    },
    [onClose, onNotificationAction]
  );

  const handleDismissItem = useCallback((id: string) => {
    dismissInAppNotification(id).catch(() => {});
  }, []);

  const handleMarkAllRead = useCallback(() => {
    markAllInAppNotificationsRead().catch(() => {});
  }, []);

  const handleClearAll = useCallback(() => {
    clearAllInAppNotifications().catch(() => {});
  }, []);

  const handleEnableInApp = useCallback(() => {
    const next = {
      ...settings,
      enabled: true,
      deviceEnabled: settings.enabled ? settings.deviceEnabled : false,
      inApp: {
        ...settings.inApp,
        enabled: true,
      },
    };
    onFieldChange?.('notifications', next);
  }, [onFieldChange, settings]);

  const handleExpandToFullscreen = useCallback(() => {
    setHasExpanded(true);
    setViewMode('fullscreen');
  }, []);

  const isNotificationsOff = !settings.enabled;
  const isInAppPaused = settings.enabled && !settings.inApp.enabled;
  const isFullscreen = viewMode === 'fullscreen';
  const isFullMotion = motionMode === 'full';
  const isOffMotion = motionMode === 'off';

  const pillMotion: MotionStates = isOffMotion
    ? {
        initial: { opacity: 1, scale: 1 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, transition: { duration: 0.01 } },
        transition: { duration: 0.01 },
      }
    : isFullMotion
      ? {
          initial: { opacity: 0, scale: 0.8 },
          animate: { opacity: 1, scale: 1 },
          exit: { opacity: 0, scale: 0.8, transition: { duration: 0.14 } },
          transition: { duration: 0.2, ease: [0.34, 1.56, 0.64, 1] },
        }
      : {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          exit: { opacity: 0, transition: { duration: 0.12 } },
          transition: { duration: 0.14 },
        };

  const hasNotifications = inAppNotifications.length > 0;
  const emptyStateKey = isNotificationsOff
    ? 'off'
    : isInAppPaused
      ? 'paused'
      : 'empty';

  const listSwapMotion: MotionStates = isOffMotion
    ? {
        initial: { opacity: 1 },
        animate: { opacity: 1 },
        exit: { opacity: 0, transition: { duration: 0.01 } },
        transition: { duration: 0.01 },
      }
    : isFullMotion
      ? {
          initial: { opacity: 0, y: 6 },
          animate: { opacity: 1, y: 0 },
          exit: {
            opacity: 0,
            x: 24,
            scale: 0.97,
            transition: { duration: 0.16, ease: [0.32, 0, 0.67, 0] },
          },
          transition: { duration: 0.2, ease: [0.32, 0.72, 0, 1] },
        }
      : {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          exit: { opacity: 0, transition: { duration: 0.1, ease: 'easeOut' } },
          transition: { duration: 0.14, ease: 'easeOut' },
        };

  const emptySwapMotion: MotionStates = isOffMotion
    ? {
        initial: { opacity: 1 },
        animate: { opacity: 1 },
        exit: { opacity: 0, transition: { duration: 0.01 } },
        transition: { duration: 0.01 },
      }
    : isFullMotion
      ? {
          initial: { opacity: 0, y: 6, scale: 0.98 },
          animate: { opacity: 1, y: 0, scale: 1 },
          exit: {
            opacity: 0,
            y: -4,
            transition: { duration: 0.12, ease: 'easeOut' },
          },
          transition: { duration: 0.22, ease: [0.32, 0.72, 0, 1] },
        }
      : {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          exit: { opacity: 0, transition: { duration: 0.1, ease: 'easeOut' } },
          transition: { duration: 0.14, ease: 'easeOut' },
        };

  const footerCollapseMotion: MotionStates = isOffMotion
    ? {
        initial: { opacity: 1 },
        animate: { opacity: 1 },
        exit: { opacity: 0, height: 0, transition: { duration: 0.01 } },
      }
    : isFullMotion
      ? {
          initial: { height: 0, opacity: 0 },
          animate: {
            height: 'auto',
            opacity: 1,
            transition: {
              height: { duration: 0.26, ease: [0.32, 0.72, 0, 1] },
              opacity: { duration: 0.18, delay: 0.06, ease: 'easeOut' },
            },
          },
          exit: {
            height: 0,
            opacity: 0,
            transition: {
              opacity: { duration: 0.13, ease: 'easeOut' },
              height: {
                delay: 0.16,
                duration: 0.26,
                ease: [0.32, 0.72, 0, 1],
              },
            },
          },
        }
      : {
          initial: { opacity: 0 },
          animate: {
            opacity: 1,
            transition: { duration: 0.14, ease: 'easeOut' },
          },
          exit: {
            opacity: 0,
            height: 0,
            transition: {
              opacity: { duration: 0.1, ease: 'easeOut' },
              height: { delay: 0.1, duration: 0.01 },
            },
          },
        };

  const filterSwapClass =
    filterTrack.direction === 'right'
      ? 'notif-filter-right'
      : filterTrack.direction === 'left'
        ? 'notif-filter-left'
        : '';

  const allowFullscreenGlide =
    isFullMotion && visibleItems.length <= MAX_LAYOUT_GLIDE_ITEMS;

  if (!isFullscreen) {
    return (
      <ModalShell
        isOpen={isOpen}
        isClosing={isClosing}
        onClose={onClose}
        fullHeight={false}
        allowBackdropBlur
        overlayClassName="items-start! justify-end! pt-[calc(env(safe-area-inset-top,0px)+var(--spacing)*18)]! pl-4! pr-[max(calc(var(--spacing)*4),calc((100vw-72rem)/2))]! md:pr-[max(calc(var(--spacing)*6),calc((100vw-72rem)/2))]!"
        contentClassName="modal-content-popover notif-glass-popover w-full max-w-sm p-0 flex flex-col rounded-3xl border backdrop-blur-2xl backdrop-saturate-150 max-h-[min(74dvh,540px)]!"
      >
        <div
          data-testid="notifications-overlay"
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-3xl"
        >
          <header className="flex items-center justify-between gap-2 px-4 pt-4 pb-2 shrink-0">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-lg font-bold tracking-tight text-foreground">
                Notifications
              </h3>
              <AnimatePresence initial={false}>
                {unreadCount > 0 ? (
                  <motion.span
                    key="overlay-unread-pill"
                    {...pillMotion}
                    className="inline-flex items-center rounded-full bg-primary/18 px-2 py-0.5 text-xs font-semibold text-primary ring-1 ring-primary/25"
                  >
                    {unreadCount} new
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <AnimatePresence initial={false}>
                {unreadCount > 0 ? (
                  <motion.button
                    key="overlay-mark-all"
                    type="button"
                    onClick={handleMarkAllRead}
                    aria-label="Mark all notifications as read"
                    title="Mark all read"
                    {...pillMotion}
                    className="inline-flex items-center justify-center rounded-full p-1.5 text-muted transition-colors md:hover:bg-foreground/10 md:hover:text-foreground pressable-inline focus-ring"
                  >
                    <CheckCheck size={17} aria-hidden="true" />
                  </motion.button>
                ) : null}
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {inAppNotifications.length > 0 ? (
                  <motion.button
                    key="overlay-expand"
                    type="button"
                    onClick={handleExpandToFullscreen}
                    aria-label="Expand notifications"
                    title="Open full view"
                    {...pillMotion}
                    className="inline-flex items-center justify-center rounded-full p-1.5 text-muted transition-colors md:hover:bg-foreground/10 md:hover:text-foreground pressable-inline focus-ring"
                  >
                    <Maximize2 size={16} aria-hidden="true" />
                  </motion.button>
                ) : null}
              </AnimatePresence>
              <button
                type="button"
                onClick={onOpenNotificationSettings}
                aria-label="Open notification settings"
                title="Notification settings"
                className="inline-flex items-center justify-center rounded-full p-1.5 text-muted transition-colors md:hover:bg-foreground/10 md:hover:text-foreground pressable-inline focus-ring"
              >
                <Settings size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close notifications"
                title="Close"
                className="inline-flex items-center justify-center rounded-full p-1.5 text-muted transition-colors md:hover:bg-foreground/10 md:hover:text-foreground pressable-inline focus-ring"
              >
                <X size={17} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
            <SmoothHeight>
              <AnimatePresence mode="wait" initial={false}>
                {hasNotifications ? (
                  <motion.div key="overlay-list" {...listSwapMotion}>
                    {isNotificationsOff || isInAppPaused ? (
                      <div className="mx-3.5 mt-1.5 flex items-center justify-between gap-2.5 rounded-2xl border border-accent-amber/35 bg-accent-amber/12 px-3.5 py-2">
                        <p className="text-xs text-foreground">
                          {isNotificationsOff
                            ? 'Notifications are off.'
                            : 'In-app inbox is paused.'}
                        </p>
                        <button
                          type="button"
                          onClick={handleEnableInApp}
                          className="shrink-0 rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground pressable-inline focus-ring md:hover:brightness-110"
                        >
                          Turn on
                        </button>
                      </div>
                    ) : null}

                    <div className="notif-list-stagger space-y-2.5 px-3.5 pt-2 pb-3.5">
                      <AnimatePresence initial={false} mode="popLayout">
                        {overlayItems.map((item) => (
                          <NotificationItemCard
                            key={item.id}
                            item={item}
                            now={now}
                            compact
                            glass
                            motionMode={motionMode}
                            enableLayoutGlide={isFullMotion}
                            onOpenItem={handleOpenItem}
                            onDismissItem={handleDismissItem}
                          />
                        ))}
                      </AnimatePresence>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={`overlay-empty-${emptyStateKey}`}
                    {...emptySwapMotion}
                  >
                    <EmptyInboxContent
                      compact
                      glass
                      isNotificationsOff={isNotificationsOff}
                      isInAppPaused={isInAppPaused}
                      onEnableInApp={handleEnableInApp}
                      onOpenNotificationSettings={onOpenNotificationSettings}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </SmoothHeight>
          </div>

          <AnimatePresence initial={false}>
            {hasNotifications ? (
              <motion.div
                key="overlay-footer"
                {...footerCollapseMotion}
                className="shrink-0 overflow-hidden"
              >
                <footer className="flex items-center justify-between gap-2 border-t border-foreground/10 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={handleExpandToFullscreen}
                    className="group inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-sm font-semibold text-accent-blue transition-colors md:hover:bg-accent-blue/10 pressable-inline focus-ring"
                  >
                    <span>
                      {overflowCount > 0
                        ? `View all ${inAppNotifications.length} notifications`
                        : 'View all'}
                    </span>
                    <ChevronRight
                      size={15}
                      aria-hidden="true"
                      className="transition-transform duration-150 group-active:translate-x-0.5 md:group-hover:translate-x-0.5"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={handleClearAll}
                    aria-label="Clear all notifications"
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-foreground/80 transition-colors md:hover:bg-accent-red/12 md:hover:text-accent-red pressable-inline focus-ring"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Clear all</span>
                  </button>
                </footer>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </ModalShell>
    );
  }

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      fullHeight
      overlayClassName="fixed inset-0 bg-surface/70 p-0! flex-none! items-stretch! justify-stretch!"
      contentClassName="modal-content-fullscreen fixed inset-0 w-screen h-screen p-0 bg-background rounded-none border-none max-h-none! flex flex-col pt-[env(safe-area-inset-top)] keyboard-bottom-inset pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <div
        className={`flex min-h-0 flex-1 flex-col ${
          hasExpanded ? 'notif-expand-enter' : ''
        }`}
      >
        <header
          data-testid="notifications-fullscreen"
          className="flex items-center justify-between gap-3 px-4 py-3 fullscreen-header bg-background border-b border-border shrink-0"
        >
          <div className="flex min-w-0 items-center gap-3">
            <FullscreenBackButton onClick={onClose} />
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-foreground font-bold text-xl leading-tight">
                Notifications
              </h3>
              <AnimatePresence initial={false}>
                {unreadCount > 0 ? (
                  <motion.span
                    key="fullscreen-unread-pill"
                    {...pillMotion}
                    className="inline-flex items-center rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary"
                  >
                    {unreadCount} new
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </div>
          </div>

          <FullscreenHeaderActionPill
            isGroup={unreadCount > 0}
            ariaLabel="Notification actions"
          >
            {unreadCount > 0 ? (
              <>
                <FullscreenHeaderActionButton
                  icon={CheckCheck}
                  label="Mark all read"
                  position="first"
                  onClick={handleMarkAllRead}
                  ariaLabel="Mark all notifications as read"
                  title="Mark all read"
                />
                <FullscreenHeaderActionDivider />
              </>
            ) : null}
            <FullscreenHeaderActionButton
              icon={Settings}
              label="Settings"
              position={unreadCount > 0 ? 'last' : 'only'}
              onClick={onOpenNotificationSettings}
              ariaLabel="Open notification settings"
              title="Notification settings"
            />
          </FullscreenHeaderActionPill>
        </header>

        <div className="flex-1 fullscreen-body bg-surface border-t border-border overflow-y-auto overflow-x-hidden flex flex-col">
          <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col p-4 md:p-6">
            <AnimatePresence mode="wait" initial={false}>
              {hasNotifications ? (
                <motion.div
                  key="fullscreen-list"
                  {...listSwapMotion}
                  className="space-y-5"
                >
                  {isNotificationsOff || isInAppPaused ? (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-accent-amber/35 bg-accent-amber/10 px-3.5 py-2.5">
                      <p className="text-xs text-foreground">
                        {isNotificationsOff
                          ? 'Notifications are currently off. Turn them on to receive new in-app alerts.'
                          : 'In-app inbox is paused. Turn it back on to collect new reminders and updates.'}
                      </p>
                      <button
                        type="button"
                        onClick={handleEnableInApp}
                        className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground pressable-inline focus-ring md:hover:brightness-110"
                      >
                        Turn on
                      </button>
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between gap-3">
                    <SegmentedToggle
                      options={filterOptions}
                      value={effectiveFilter}
                      onChange={setFilter}
                      ariaLabel="Filter notifications"
                      className="w-56"
                    />
                    <button
                      type="button"
                      onClick={handleClearAll}
                      aria-label="Clear all notifications"
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted transition-colors md:hover:bg-accent-red/10 md:hover:text-accent-red pressable-inline focus-ring"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Clear all</span>
                    </button>
                  </div>

                  <div key={effectiveFilter} className={filterSwapClass}>
                    <AnimatePresence mode="wait" initial={false}>
                      {visibleItems.length === 0 ? (
                        <motion.div
                          key="fullscreen-unread-empty"
                          {...emptySwapMotion}
                          className="flex flex-col items-center justify-center rounded-2xl border border-border/60 bg-surface-highlight/20 px-6 py-12 text-center"
                        >
                          <div className="notif-empty-icon mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-emerald/15 text-accent-emerald ring-1 ring-accent-emerald/25">
                            <CheckCheck size={22} aria-hidden="true" />
                          </div>
                          <p className="text-base font-semibold text-foreground">
                            No unread notifications
                          </p>
                          <p className="mt-1 max-w-xs text-xs text-muted">
                            You&rsquo;ve read everything in your inbox.
                          </p>
                          <button
                            type="button"
                            onClick={() => setFilter('all')}
                            className="mt-4 rounded-lg border border-border bg-surface-highlight px-3.5 py-2 text-xs font-semibold text-foreground pressable-inline focus-ring md:hover:border-muted/50"
                          >
                            Show all notifications
                          </button>
                        </motion.div>
                      ) : (
                        <motion.div
                          key="fullscreen-visible-list"
                          {...listSwapMotion}
                          className="space-y-5"
                        >
                          {todayItems.length > 0 ? (
                            <section
                              aria-label="Today's notifications"
                              className="space-y-2"
                            >
                              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Today
                              </p>
                              <div className="notif-list-stagger space-y-2">
                                <AnimatePresence
                                  initial={false}
                                  mode="popLayout"
                                >
                                  {todayItems.map((item) => (
                                    <NotificationItemCard
                                      key={item.id}
                                      item={item}
                                      now={now}
                                      motionMode={motionMode}
                                      enableLayoutGlide={allowFullscreenGlide}
                                      onOpenItem={handleOpenItem}
                                      onDismissItem={handleDismissItem}
                                    />
                                  ))}
                                </AnimatePresence>
                              </div>
                            </section>
                          ) : null}

                          {earlierItems.length > 0 ? (
                            <section
                              aria-label="Earlier notifications"
                              className="space-y-2"
                            >
                              <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Earlier
                              </p>
                              <div className="notif-list-stagger space-y-2">
                                <AnimatePresence
                                  initial={false}
                                  mode="popLayout"
                                >
                                  {earlierItems.map((item) => (
                                    <NotificationItemCard
                                      key={item.id}
                                      item={item}
                                      now={now}
                                      motionMode={motionMode}
                                      enableLayoutGlide={allowFullscreenGlide}
                                      onOpenItem={handleOpenItem}
                                      onDismissItem={handleDismissItem}
                                    />
                                  ))}
                                </AnimatePresence>
                              </div>
                            </section>
                          ) : null}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key={`fullscreen-empty-${emptyStateKey}`}
                  {...emptySwapMotion}
                  className="flex flex-1 flex-col"
                >
                  <EmptyInboxContent
                    isNotificationsOff={isNotificationsOff}
                    isInAppPaused={isInAppPaused}
                    onEnableInApp={handleEnableInApp}
                    onOpenNotificationSettings={onOpenNotificationSettings}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
