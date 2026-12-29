/**
 * Shared visual presentation metadata for in-app notifications (icon, accent
 * token classes, category label, and action hint). Consumed by both
 * `NotificationsModal` and `InAppNotificationBanner` so the two surfaces never
 * drift apart.
 */
import { Bell, BookOpen, Megaphone } from 'lucide-react';
import {
  BodyFatIcon,
  BurnIcon,
  CaloriesIcon,
  HeartRateIcon,
  InsightsIcon,
  NeatIcon,
  PhaseIcon,
  StepsIcon,
  TrainingIcon,
  WeightIcon,
} from '../../constants/appearance/appIcons.ts';
import {
  IN_APP_NOTIFICATION_KINDS,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_ROUTES,
} from '../../constants/notifications/notificationConfig.ts';
import type { LucideIcon } from 'lucide-react';

export interface NotificationPresentation {
  icon: LucideIcon;
  badgeClass: string;
  categoryLabel: string;
  actionLabel: string;
}

/** The fields of a stored notification that decide how it looks. */
interface PresentedNotification {
  kind?: string | null;
  channelId?: string | null;
  extra?: { route?: string | null } | null;
}

const KIND_PRESENTATION: Record<string, NotificationPresentation> = {
  [IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN]: {
    icon: WeightIcon,
    badgeClass: 'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue/25',
    categoryLabel: 'Reminder',
    actionLabel: 'Log weight',
  },
  [IN_APP_NOTIFICATION_KINDS.BODY_FAT_CHECK_IN]: {
    icon: BodyFatIcon,
    badgeClass:
      'bg-accent-indigo/15 text-accent-indigo ring-1 ring-accent-indigo/25',
    categoryLabel: 'Reminder',
    actionLabel: 'Log body fat',
  },
  [IN_APP_NOTIFICATION_KINDS.MEAL_BREAKFAST]: {
    icon: CaloriesIcon,
    badgeClass:
      'bg-accent-amber/15 text-accent-amber ring-1 ring-accent-amber/25',
    categoryLabel: 'Meal',
    actionLabel: 'Log breakfast',
  },
  [IN_APP_NOTIFICATION_KINDS.MEAL_LUNCH]: {
    icon: CaloriesIcon,
    badgeClass:
      'bg-accent-amber/15 text-accent-amber ring-1 ring-accent-amber/25',
    categoryLabel: 'Meal',
    actionLabel: 'Log lunch',
  },
  [IN_APP_NOTIFICATION_KINDS.MEAL_DINNER]: {
    icon: CaloriesIcon,
    badgeClass:
      'bg-accent-amber/15 text-accent-amber ring-1 ring-accent-amber/25',
    categoryLabel: 'Meal',
    actionLabel: 'Log dinner',
  },
  [IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER]: {
    icon: BookOpen,
    badgeClass: 'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue/25',
    categoryLabel: 'Daily balance',
    actionLabel: 'View day summary',
  },
  [IN_APP_NOTIFICATION_KINDS.DAILY_NEAT]: {
    icon: NeatIcon,
    badgeClass: 'bg-accent-teal/15 text-accent-teal ring-1 ring-accent-teal/25',
    categoryLabel: 'Activity',
    actionLabel: 'Adjust NEAT',
  },
  [IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE]: {
    icon: PhaseIcon,
    badgeClass:
      'bg-accent-purple/15 text-accent-purple ring-1 ring-accent-purple/25',
    categoryLabel: 'Phase milestone',
    actionLabel: 'Open phase',
  },
  [IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK]: {
    icon: InsightsIcon,
    badgeClass:
      'bg-accent-coral/15 text-accent-coral ring-1 ring-accent-coral/25',
    categoryLabel: 'Metabolic insight',
    actionLabel: 'Open adjustments',
  },
  [IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST]: {
    icon: InsightsIcon,
    badgeClass:
      'bg-accent-emerald/15 text-accent-emerald ring-1 ring-accent-emerald/25',
    categoryLabel: 'Weekly digest',
    actionLabel: 'View trends',
  },
  [IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN]: {
    icon: WeightIcon,
    badgeClass:
      'bg-accent-orange/15 text-accent-orange ring-1 ring-accent-orange/25',
    categoryLabel: 'Trend alert',
    actionLabel: 'Log weight',
  },
  [IN_APP_NOTIFICATION_KINDS.EPOC_REFUEL]: {
    icon: BurnIcon,
    badgeClass: 'bg-accent-teal/15 text-accent-teal ring-1 ring-accent-teal/25',
    categoryLabel: 'Post-workout',
    actionLabel: 'View expenditure',
  },
  [IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN]: {
    icon: StepsIcon,
    badgeClass:
      'bg-accent-green/15 text-accent-green ring-1 ring-accent-green/25',
    categoryLabel: 'Steps',
    actionLabel: 'Open steps',
  },
  [IN_APP_NOTIFICATION_KINDS.UNIMPORTED_WORKOUT]: {
    icon: TrainingIcon,
    badgeClass: 'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue/25',
    categoryLabel: 'Health sync',
    actionLabel: 'Import workout',
  },
  [IN_APP_NOTIFICATION_KINDS.LIVE_HR_ONGOING]: {
    icon: HeartRateIcon,
    badgeClass: 'bg-accent-red/15 text-accent-red ring-1 ring-accent-red/25',
    categoryLabel: 'Heart rate',
    actionLabel: 'Open live session',
  },
  [IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT]: {
    icon: HeartRateIcon,
    badgeClass: 'bg-accent-red/15 text-accent-red ring-1 ring-accent-red/25',
    categoryLabel: 'Heart rate',
    actionLabel: 'Open live session',
  },
  [IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT]: {
    icon: Megaphone,
    badgeClass:
      'bg-accent-emerald/15 text-accent-emerald ring-1 ring-accent-emerald/25',
    categoryLabel: 'Announcement',
    actionLabel: 'Open update',
  },
  [IN_APP_NOTIFICATION_KINDS.TEST]: {
    icon: Bell,
    badgeClass: 'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue/25',
    categoryLabel: 'Test alert',
    actionLabel: 'Open home',
  },
};

const ROUTE_ACTION_FALLBACK: Record<string, string> = {
  [NOTIFICATION_ROUTES.OPEN_WEIGHT_ENTRY]: 'Log weight',
  [NOTIFICATION_ROUTES.OPEN_BODY_FAT_ENTRY]: 'Log body fat',
  [NOTIFICATION_ROUTES.OPEN_FOOD_SEARCH]: 'Log meal',
  [NOTIFICATION_ROUTES.OPEN_DAY_LEDGER]: 'Review ledger',
  [NOTIFICATION_ROUTES.OPEN_DAILY_NEAT]: 'Adjust NEAT',
  [NOTIFICATION_ROUTES.OPEN_PHASE_DETAIL]: 'Open phase',
  [NOTIFICATION_ROUTES.OPEN_ROLLING_BALANCE]: 'View trends',
  [NOTIFICATION_ROUTES.OPEN_STEP_TRACKER]: 'Open steps',
  [NOTIFICATION_ROUTES.OPEN_LIVE_HR]: 'Open live session',
  [NOTIFICATION_ROUTES.OPEN_CARDIO_IMPORT]: 'Import workout',
  [NOTIFICATION_ROUTES.OPEN_SETTINGS_PAGE]: 'Open settings',
  [NOTIFICATION_ROUTES.OPEN_HOME]: 'Open home',
};

const CHANNEL_FALLBACK: Record<
  string,
  Omit<NotificationPresentation, 'actionLabel'>
> = {
  [NOTIFICATION_CHANNEL_IDS.REMINDERS]: {
    icon: Bell,
    badgeClass: 'bg-accent-blue/15 text-accent-blue ring-1 ring-accent-blue/25',
    categoryLabel: 'Reminder',
  },
  [NOTIFICATION_CHANNEL_IDS.INSIGHTS]: {
    icon: InsightsIcon,
    badgeClass:
      'bg-accent-purple/15 text-accent-purple ring-1 ring-accent-purple/25',
    categoryLabel: 'Insight',
  },
  [NOTIFICATION_CHANNEL_IDS.WORKOUTS]: {
    icon: TrainingIcon,
    badgeClass: 'bg-accent-teal/15 text-accent-teal ring-1 ring-accent-teal/25',
    categoryLabel: 'Workout',
  },
  [NOTIFICATION_CHANNEL_IDS.ANNOUNCEMENTS]: {
    icon: Megaphone,
    badgeClass:
      'bg-accent-emerald/15 text-accent-emerald ring-1 ring-accent-emerald/25',
    categoryLabel: 'Announcement',
  },
};

export const getNotificationPresentation = (
  item: PresentedNotification | null | undefined
): NotificationPresentation => {
  const byKind = item?.kind ? KIND_PRESENTATION[item.kind] : null;
  if (byKind) {
    return byKind;
  }
  const byChannel =
    CHANNEL_FALLBACK[item?.channelId ?? ''] ??
    CHANNEL_FALLBACK[NOTIFICATION_CHANNEL_IDS.REMINDERS];
  const route = item?.extra?.route;
  return {
    ...byChannel,
    actionLabel: ROUTE_ACTION_FALLBACK[String(route ?? '')] ?? 'Open',
  };
};
