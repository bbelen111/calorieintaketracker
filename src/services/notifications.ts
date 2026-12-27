/**
 * Unified Notification Subsystem (Layer 1 Local + Layer 2 Remote Push).
 *
 * A module singleton mirroring `services/heartRateSync.ts`, exposed to React
 * via `useNotificationState()` (`useSyncExternalStore`).
 *
 * Responsibilities:
 * - Permission lifecycle for local, exact-alarm (Android), background health
 *   reads, and remote push notifications
 * - Android battery-optimization awareness & one-tap settings shortcut
 * - Android channel registration (`reminders`, `insights`, `workouts`, `announcements`)
 * - Idempotent diff-and-reconcile scheduling of planned local notifications
 * - One-shot immediate alerts (Smart AT unlock, unimported health workouts)
 * - Native background workout sync context (Android WorkManager / iOS HealthKit)
 * - Live BLE heart-rate recording guard (ongoing banner + 2.5h forgot-to-stop)
 * - Remote push token registration & backend sync (`/api/push/register|unregister`)
 * - Tap deep-link routing with cold-start buffering until the UI mounts
 */
import { useSyncExternalStore } from 'react';
import type { PluginListenerHandle } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import {
  IN_APP_NOTIFICATION_KINDS,
  LIVE_HR_FORGOT_HOURS,
  MANAGED_SCHEDULE_ID_MAX,
  MANAGED_SCHEDULE_ID_MIN,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_ID_RANGES,
  NOTIFICATION_ROUTES,
  PUSH_TOPICS,
  normalizeNotificationSettings,
} from '../constants/notifications/notificationConfig.ts';
import { isHeartRateTrackingEnabled } from '../constants/health/heartRate.ts';
import {
  buildLiveHrGuardNotifications,
  buildNotificationPlan,
  findUnimportedHealthWorkouts,
  isWithinQuietHours,
  toLocalDateKey,
} from '../utils/notifications/notificationPlanner.ts';
import {
  appendInAppNotification,
  buildDueInAppNotifications,
  clearAllInAppItems,
  countUnreadInAppNotifications,
  dismissInAppItem,
  markAllInAppItemsRead,
  markInAppItemRead,
  normalizePersistedInAppInbox,
  reconcileInAppInbox,
  removeInAppItemsByKinds,
} from '../utils/notifications/inAppNotifications.ts';
import {
  addLocalNotificationActionListener,
  addLocalNotificationReceivedListener,
  addPushNotificationListeners,
  cancelLocalNotifications,
  checkBatteryOptimizationIgnored,
  checkExactAlarmPermission,
  checkHealthBackgroundPermission,
  checkLocalNotificationPermission,
  checkPushNotificationPermission,
  createNotificationChannels,
  getDeliveredLocalNotifications,
  getDeliveredPushNotifications,
  getPendingLocalNotifications,
  isNotificationPlatform,
  openBatteryOptimizationSettings,
  openExactAlarmSettings,
  registerForRemotePush,
  removeDeliveredLocalNotifications,
  requestHealthBackgroundPermission,
  requestLocalNotificationPermission,
  requestPushNotificationPermission,
  scheduleLocalNotifications,
  syncBackgroundWorkoutContext,
  unregisterFromRemotePush,
} from './notificationBridge.ts';
import {
  loadPushRegistrationCache,
  registerPushDeviceWithServer,
  unregisterPushDeviceWithServer,
} from './pushRegistration.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { getSessionWindow } from '../utils/sessions/sessionTiming.ts';
import type {
  ActionPerformed,
  DeliveredNotificationSchema,
  LocalNotificationSchema,
} from '@capacitor/local-notifications';
import type {
  ActionPerformed as PushActionPerformed,
  PushNotificationSchema,
  RegistrationError,
  Token,
} from '@capacitor/push-notifications';
import type { NotificationChannelId } from '../constants/notifications/notificationConfig.ts';
import type { DateKey, Untrusted } from '../types/primitives.ts';
import type { SessionBase } from '../types/sessions.ts';
import type {
  NotificationSettings,
  UserData,
  UserDataInput,
} from '../types/userData.ts';
import type {
  DismissedInAppKey,
  InAppNotification,
  InAppNotificationInput,
} from '../utils/notifications/inAppNotifications.ts';
import type {
  NotificationDerivedState,
  NotificationExtra,
  NotificationPlan,
} from '../utils/notifications/notificationPlanner.ts';
import type { HealthWorkout } from '../utils/sessions/workoutImport.ts';
import type { HeartRateRecording } from './heartRateSensor.ts';
import type {
  BackgroundHealthPermission,
  BackgroundWorkoutContext,
  BackgroundWorkoutSync,
  PermissionValue,
} from './notificationBridge.ts';

export interface NotificationState {
  platformSupported: boolean;
  permission: PermissionValue | 'unavailable';
  exactAlarmPermission: BackgroundHealthPermission;
  /** Android only. */
  batteryOptimizationIgnored: boolean | null;
  backgroundHealthPermission: BackgroundHealthPermission;
  pushPermission: PermissionValue | 'unavailable';
  pushStatus: 'idle' | 'registering' | 'registered' | 'pending_sync' | 'error';
  pushToken: string | null;
  pushError: string | null;
  pendingCount: number;
  lastReconciledAt: Date | null;
  lastTestSentAt: Date | null;
  /** Web dev only, so test and immediate alerts can be seen. */
  lastBannerPreview: { title: string; body: string; sentAt: number } | null;
  inAppNotifications: InAppNotification[];
  unreadCount: number;
  activeBanner: InAppNotification | null;
  error: string | null;
}

type TapHandler = (extra: NotificationExtra) => void;
type OsNotification = LocalNotificationSchema | DeliveredNotificationSchema;

/** How an OS notification shows up in the in-app inbox. */
interface LocalNotificationMeta {
  skipInApp?: boolean;
  /** The OS copy of a test the app has already shown. */
  isTestEcho?: boolean;
  kind?: string;
  dedupeKey?: string;
  channelId?: NotificationChannelId;
  autoResolve?: boolean;
  dateKey?: DateKey;
}

interface ReconcileInput {
  userData?: UserDataInput;
  derivedState?: NotificationDerivedState;
  now?: Date | number | string;
}

interface BackgroundSyncInput {
  userData?: UserDataInput;
  permission?: NotificationState['permission'];
  notifiedWorkoutIds?: string[];
  nowMs?: number;
}

const NOTIFIED_WORKOUTS_KEY = 'energyMapNotifiedHealthWorkouts';
const IN_APP_INBOX_KEY = 'energyMapInAppNotifications_v1';
const MAX_STORED_WORKOUT_IDS = 80;
const BG_SESSION_LOOKBACK_MS = 72 * 3600_000;
const TEST_EVENT_ECHO_WINDOW_MS = 5000;

const INITIAL_STATE: Readonly<NotificationState> = Object.freeze({
  platformSupported: false,
  permission: 'unavailable', // 'unavailable' | 'prompt' | 'granted' | 'denied'
  exactAlarmPermission: 'unavailable', // 'unavailable' | 'granted' | 'denied'
  batteryOptimizationIgnored: null, // null | boolean (Android only)
  backgroundHealthPermission: 'unavailable', // 'unavailable' | 'granted' | 'denied'
  pushPermission: 'unavailable',
  pushStatus: 'idle', // 'idle' | 'registering' | 'registered' | 'pending_sync' | 'error'
  pushToken: null,
  pushError: null,
  pendingCount: 0,
  lastReconciledAt: null,
  lastTestSentAt: null,
  lastBannerPreview: null, // Used in web dev so test/immediate alerts are visible
  inAppNotifications: [],
  unreadCount: 0,
  activeBanner: null,
  error: null,
});

let state: NotificationState = INITIAL_STATE;
const listeners = new Set<() => void>();

let isInitialized = false;
let localReceivedHandle: PluginListenerHandle | null = null;
let localActionHandle: PluginListenerHandle | null = null;
let pushListenerHandles: { removeAll: () => Promise<void> } | null = null;
let tapHandler: TapHandler | null = null;
let bufferedTapAction: NotificationExtra | null = null;
let lastScheduleSignatureMap = new Map<number, string>();
let activeLiveHrSessionStartedAt: number | null = null;
let unimportedWorkoutSeq = 0;
let dismissedInAppKeys: DismissedInAppKey[] = [];
let hasHydratedInAppInbox = false;
let hasCompletedInitialReconcile = false;
let lastTestInAppAt = 0;
let todayCalorieTarget: number | null = null;

const setState = (patch: Partial<NotificationState>) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};

/**
 * Kcal: the target the app shows for today, for the evening reminder. The app
 * works it out from the picked target and live steps, so the store does not
 * have it. Takes effect at the next reconcile.
 */
export const setTodayCalorieTarget = (
  targetCalories: number | null | undefined
) => {
  todayCalorieTarget = targetCalories ?? null;
};

export const getNotificationState = (): NotificationState => state;

export const subscribeNotificationState = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useNotificationState = () =>
  useSyncExternalStore(
    subscribeNotificationState,
    getNotificationState,
    getNotificationState
  );

const buildSignature = (item: LocalNotificationSchema): string =>
  JSON.stringify({
    title: item.title,
    body: item.body,
    channelId: item.channelId,
    exact: Boolean(item.isExactNotification),
    at: item.schedule?.at instanceof Date ? item.schedule.at.getTime() : null,
    extra: item.extra ?? null,
  });

const dispatchTapAction = (extra: NotificationExtra | null | undefined) => {
  if (!extra || typeof extra !== 'object') {
    return;
  }
  const route = extra.route;
  if (!route) {
    return;
  }
  if (typeof tapHandler === 'function') {
    tapHandler(extra);
  } else {
    bufferedTapAction = extra;
  }
};

/**
 * Registers the UI orchestrator's tap handler and immediately flushes any
 * cold-start notification tap that arrived before hydration completed.
 */
export const registerNotificationTapHandler = (handler: TapHandler | null) => {
  tapHandler = typeof handler === 'function' ? handler : null;
  if (tapHandler && bufferedTapAction) {
    const pending = bufferedTapAction;
    bufferedTapAction = null;
    tapHandler(pending);
  }
  return () => {
    if (tapHandler === handler) {
      tapHandler = null;
    }
  };
};

const handleRemotePushRegistrationToken = async (tokenEvent: Token) => {
  const token = String(tokenEvent?.value ?? '').trim();
  if (!token) {
    return;
  }
  setState({ pushToken: token, pushError: null });

  const settings = normalizeNotificationSettings(
    useEnergyMapStore.getState().userData?.notifications
  );
  if (!settings.enabled || !settings.remotePush.announcementsEnabled) {
    return;
  }

  const result = await registerPushDeviceWithServer({
    token,
    topics: [PUSH_TOPICS.ANNOUNCEMENTS],
  });
  if (result.ok) {
    setState({ pushStatus: 'registered', pushError: null });
  } else {
    setState({
      pushStatus: 'pending_sync',
      pushError: result.error || 'Could not register for remote updates.',
    });
  }
};

const handleRemotePushRegistrationError = (
  errorEvent: RegistrationError & { message?: string }
) => {
  const message =
    String(errorEvent?.error ?? errorEvent?.message ?? '').trim() ||
    'Remote push registration failed on this device.';
  setState({ pushStatus: 'error', pushError: message });
};

const persistInAppInbox = async (
  items: InAppNotification[],
  dismissedKeys: DismissedInAppKey[]
) => {
  try {
    await Preferences.set({
      key: IN_APP_INBOX_KEY,
      value: JSON.stringify({ items, dismissedKeys }),
    });
  } catch (error) {
    console.warn('[Notifications] Could not save in-app inbox:', error);
  }
};

const commitInAppInbox = async ({
  items,
  dismissedKeys = dismissedInAppKeys,
  banner = undefined,
  persist = true,
}: {
  items: InAppNotification[];
  dismissedKeys?: DismissedInAppKey[];
  banner?: InAppNotification | null;
  persist?: boolean;
}) => {
  dismissedInAppKeys = dismissedKeys;
  const unreadCount = countUnreadInAppNotifications(items);
  const patch: Partial<NotificationState> = {
    inAppNotifications: items,
    unreadCount,
  };
  if (banner !== undefined) {
    patch.activeBanner = banner;
  } else if (
    state.activeBanner &&
    !items.some((item) => item.id === state.activeBanner!.id)
  ) {
    patch.activeBanner = null;
  }
  setState(patch);
  if (persist) {
    await persistInAppInbox(items, dismissedKeys);
  }
};

const ensureInAppInboxHydrated = async (nowMs = Date.now()) => {
  if (hasHydratedInAppInbox) {
    return;
  }
  hasHydratedInAppInbox = true;
  try {
    const { value } = await Preferences.get({ key: IN_APP_INBOX_KEY });
    if (!value) {
      return;
    }
    const parsed = JSON.parse(value);
    const { items, dismissedKeys } = normalizePersistedInAppInbox(
      parsed,
      nowMs
    );
    dismissedInAppKeys = dismissedKeys;
    setState({
      inAppNotifications: items,
      unreadCount: countUnreadInAppNotifications(items),
    });
  } catch (error) {
    console.warn('[Notifications] Could not load in-app inbox:', error);
  }
};

const getCurrentNotificationSettings = () =>
  normalizeNotificationSettings(
    useEnergyMapStore.getState().userData?.notifications
  );

const deriveLocalNotificationMeta = (
  notification: OsNotification,
  nowMs = Date.now()
): LocalNotificationMeta => {
  const numericId = Number(notification?.id);
  const extra =
    notification?.extra && typeof notification.extra === 'object'
      ? notification.extra
      : {};
  const dateKey =
    typeof extra.dateKey === 'string' && extra.dateKey
      ? extra.dateKey
      : toLocalDateKey(new Date(nowMs));
  const inRange = (base: number, span = 99) =>
    Number.isInteger(numericId) &&
    numericId >= base &&
    numericId <= base + span;

  if (numericId === NOTIFICATION_ID_RANGES.LIVE_HR_ONGOING) {
    return { skipInApp: true };
  }
  if (numericId === NOTIFICATION_ID_RANGES.TEST_NOTIFICATION) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.TEST,
      dedupeKey: `test:os:${nowMs}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: false,
      isTestEcho: nowMs - lastTestInAppAt < TEST_EVENT_ECHO_WINDOW_MS,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.MORNING_WEIGH_IN)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.BODY_FAT_CHECK_IN)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.BODY_FAT_CHECK_IN,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.BODY_FAT_CHECK_IN}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.MEAL_BREAKFAST)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.MEAL_BREAKFAST,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.MEAL_BREAKFAST}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.MEAL_LUNCH)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.MEAL_LUNCH,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.MEAL_LUNCH}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.MEAL_DINNER)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.MEAL_DINNER,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.MEAL_DINNER}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.EVENING_LEDGER)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: false,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.DAILY_NEAT)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.DAILY_NEAT,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.DAILY_NEAT}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.PHASE_MILESTONES)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE}:os:${extra.phaseId ?? numericId}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
      autoResolve: false,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.WEEKLY_DIGEST)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
      autoResolve: false,
      dateKey,
    };
  }
  if (numericId === NOTIFICATION_ID_RANGES.STALE_WEIGH_IN) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.EPOC_REFUEL)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.EPOC_REFUEL,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.EPOC_REFUEL}:${extra.kind ?? 'workout'}:${extra.sessionId ?? numericId}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.WORKOUTS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.STEP_CHECK_IN)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN}:${dateKey}`,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      autoResolve: true,
      dateKey,
    };
  }
  if (inRange(NOTIFICATION_ID_RANGES.UNIMPORTED_WORKOUT)) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.UNIMPORTED_WORKOUT,
      dedupeKey: `${IN_APP_NOTIFICATION_KINDS.UNIMPORTED_WORKOUT}:os:${numericId}`,
      channelId: NOTIFICATION_CHANNEL_IDS.WORKOUTS,
      autoResolve: false,
      dateKey,
    };
  }
  if (numericId === NOTIFICATION_ID_RANGES.LIVE_HR_FORGOT) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT,
      dedupeKey: IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT,
      channelId: NOTIFICATION_CHANNEL_IDS.WORKOUTS,
      autoResolve: true,
      dateKey,
    };
  }
  if (numericId === NOTIFICATION_ID_RANGES.AT_SMART_UNLOCK) {
    return {
      kind: IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK,
      dedupeKey: IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK,
      channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
      autoResolve: false,
      dateKey,
    };
  }
  return {
    kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
    dedupeKey: `local:${Number.isFinite(numericId) ? numericId : nowMs}:${notification?.title ?? ''}`,
    channelId: ((notification as LocalNotificationSchema)?.channelId ||
      NOTIFICATION_CHANNEL_IDS.REMINDERS) as NotificationChannelId,
    autoResolve: false,
    dateKey,
  };
};

/**
 * Inserts a notification into the in-app inbox and optionally shows a live
 * foreground banner.
 */
export const pushInAppNotification = async (
  notification: InAppNotificationInput,
  {
    showBanner = true,
    markRead = false,
    allowIfDismissed = false,
    nowMs = Date.now(),
  }: {
    showBanner?: boolean;
    markRead?: boolean;
    allowIfDismissed?: boolean;
    nowMs?: number;
  } = {}
): Promise<InAppNotification | null> => {
  await ensureInAppInboxHydrated(nowMs);
  const settings = getCurrentNotificationSettings();
  const { items, dismissedKeys, inserted, changed } = appendInAppNotification({
    items: state.inAppNotifications,
    dismissedKeys: dismissedInAppKeys,
    notification,
    nowMs,
    markRead,
    allowIfDismissed,
  });

  const shouldDisplayBanner = Boolean(
    showBanner &&
    inserted &&
    !markRead &&
    settings.inApp.enabled &&
    settings.inApp.bannersEnabled
  );

  if (changed || shouldDisplayBanner) {
    await commitInAppInbox({
      items,
      dismissedKeys,
      banner: shouldDisplayBanner ? inserted : undefined,
      persist: changed,
    });
  }
  return inserted;
};

const handleLocalNotificationReceived = (
  notification: LocalNotificationSchema
) => {
  if (!notification || typeof notification !== 'object') {
    return;
  }
  const settings = getCurrentNotificationSettings();
  if (!settings.enabled || !settings.inApp.enabled) {
    return;
  }
  const nowMs = Date.now();
  const meta = deriveLocalNotificationMeta(notification, nowMs);
  if (meta.skipInApp || meta.isTestEcho) {
    return;
  }
  pushInAppNotification(
    {
      id: meta.dedupeKey,
      dedupeKey: meta.dedupeKey,
      kind: meta.kind,
      title: notification.title,
      body: notification.body,
      channelId: notification.channelId || meta.channelId,
      createdAt: nowMs,
      autoResolve: meta.autoResolve,
      dateKey: meta.dateKey ?? toLocalDateKey(new Date(nowMs)),
      extra: notification.extra,
    },
    { showBanner: true, markRead: false, nowMs }
  ).catch((error) =>
    console.warn('[Notifications] Could not record local alert in-app:', error)
  );
};

const handleLocalNotificationAction = (event: ActionPerformed) => {
  const notification = event?.notification;
  const extra = notification?.extra;
  if (notification && (notification.title || notification.body)) {
    const nowMs = Date.now();
    const meta = deriveLocalNotificationMeta(notification, nowMs);
    if (!meta.skipInApp) {
      pushInAppNotification(
        {
          id: meta.dedupeKey,
          dedupeKey: meta.dedupeKey,
          kind: meta.kind,
          title: notification.title,
          body: notification.body,
          channelId: notification.channelId || meta.channelId,
          createdAt: nowMs,
          autoResolve: meta.autoResolve,
          dateKey: meta.dateKey ?? toLocalDateKey(new Date(nowMs)),
          extra,
        },
        { showBanner: false, markRead: true, nowMs }
      ).catch(() => {});
    }
  }
  if (extra) {
    dispatchTapAction(extra);
  }
};

const handleRemotePushReceived = (notification: PushNotificationSchema) => {
  if (!notification || typeof notification !== 'object') {
    return;
  }
  const settings = getCurrentNotificationSettings();
  if (!settings.enabled || !settings.inApp.enabled) {
    return;
  }
  const data =
    notification.data && typeof notification.data === 'object'
      ? notification.data
      : {};
  const title = String(notification.title ?? data.title ?? '').trim();
  const body = String(notification.body ?? data.body ?? '').trim();
  if (!title && !body) {
    return;
  }
  const nowMs = Date.now();
  const dedupeKey = `push:${String(notification.id || `${title}:${body}`).trim()}`;
  pushInAppNotification(
    {
      id: dedupeKey,
      dedupeKey,
      kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
      title: title || 'Energy Map update',
      body,
      channelId: NOTIFICATION_CHANNEL_IDS.ANNOUNCEMENTS,
      createdAt: nowMs,
      autoResolve: false,
      dateKey: toLocalDateKey(new Date(nowMs)),
      extra: {
        route: data.route || NOTIFICATION_ROUTES.OPEN_HOME,
        ...data,
      },
    },
    { showBanner: true, markRead: false, nowMs }
  ).catch((error) =>
    console.warn('[Notifications] Could not record push alert in-app:', error)
  );
};

const handleRemotePushAction = (actionEvent: PushActionPerformed) => {
  const notification = actionEvent?.notification;
  const data = notification?.data;
  const title = String(notification?.title ?? data?.title ?? '').trim();
  const body = String(notification?.body ?? data?.body ?? '').trim();
  if (title || body) {
    const nowMs = Date.now();
    const dedupeKey = `push:${String(notification?.id || `${title}:${body}`).trim()}`;
    pushInAppNotification(
      {
        id: dedupeKey,
        dedupeKey,
        kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
        title: title || 'Energy Map update',
        body,
        channelId: NOTIFICATION_CHANNEL_IDS.ANNOUNCEMENTS,
        createdAt: nowMs,
        autoResolve: false,
        dateKey: toLocalDateKey(new Date(nowMs)),
        extra: {
          route: data?.route || NOTIFICATION_ROUTES.OPEN_HOME,
          ...(data && typeof data === 'object' ? data : {}),
        },
      },
      { showBanner: false, markRead: true, nowMs }
    ).catch(() => {});
  }
  if (data && typeof data === 'object') {
    dispatchTapAction({
      route: data.route || NOTIFICATION_ROUTES.OPEN_HOME,
      ...data,
    });
  }
};

/**
 * Pulls any delivered OS local or remote push notifications (such as remote
 * announcements or background-detected workouts delivered while the app was
 * closed) into the in-app inbox without triggering duplicate banners.
 */
export const harvestDeliveredNotifications = async () => {
  if (!isNotificationPlatform()) {
    return 0;
  }
  const settings = getCurrentNotificationSettings();
  if (!settings.enabled || !settings.inApp.enabled) {
    return 0;
  }
  await ensureInAppInboxHydrated();

  let addedCount = 0;
  try {
    const [deliveredLocal, deliveredPush] = await Promise.all([
      getDeliveredLocalNotifications(),
      getDeliveredPushNotifications(),
    ]);
    const nowMs = Date.now();

    for (const item of deliveredLocal) {
      if (!item?.title && !item?.body) continue;
      const meta = deriveLocalNotificationMeta(item, nowMs);
      if (meta.skipInApp || meta.isTestEcho) continue;
      const inserted = await pushInAppNotification(
        {
          id: meta.dedupeKey,
          dedupeKey: meta.dedupeKey,
          kind: meta.kind,
          title: item.title,
          body: item.body,
          channelId:
            (item as LocalNotificationSchema).channelId || meta.channelId,
          createdAt: nowMs,
          autoResolve: meta.autoResolve,
          dateKey: meta.dateKey ?? toLocalDateKey(new Date(nowMs)),
          extra: item.extra,
        },
        { showBanner: false, markRead: false, nowMs }
      );
      if (inserted) addedCount += 1;
    }

    for (const item of deliveredPush) {
      const data = item?.data && typeof item.data === 'object' ? item.data : {};
      const title = String(item?.title ?? data.title ?? '').trim();
      const body = String(item?.body ?? data.body ?? '').trim();
      if (!title && !body) continue;
      const dedupeKey = `push:${String(item?.id || `${title}:${body}`).trim()}`;
      const inserted = await pushInAppNotification(
        {
          id: dedupeKey,
          dedupeKey,
          kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
          title: title || 'Energy Map update',
          body,
          channelId: NOTIFICATION_CHANNEL_IDS.ANNOUNCEMENTS,
          createdAt: nowMs,
          autoResolve: false,
          dateKey: toLocalDateKey(new Date(nowMs)),
          extra: {
            route: data.route || NOTIFICATION_ROUTES.OPEN_HOME,
            ...data,
          },
        },
        { showBanner: false, markRead: false, nowMs }
      );
      if (inserted) addedCount += 1;
    }
  } catch (error) {
    console.warn(
      '[Notifications] Could not harvest delivered notifications:',
      error
    );
  }
  return addedCount;
};

export const markInAppNotificationRead = async (id: string) => {
  await ensureInAppInboxHydrated();
  const { items, changed } = markInAppItemRead(state.inAppNotifications, id);
  const banner =
    state.activeBanner && String(state.activeBanner.id) === String(id)
      ? null
      : undefined;
  if (changed || banner === null) {
    await commitInAppInbox({ items, banner, persist: changed });
  }
};

export const markAllInAppNotificationsRead = async () => {
  await ensureInAppInboxHydrated();
  const { items, changed } = markAllInAppItemsRead(state.inAppNotifications);
  if (changed || state.activeBanner) {
    await commitInAppInbox({ items, banner: null, persist: changed });
  }
};

export const dismissInAppNotification = async (
  id: string,
  nowMs = Date.now()
) => {
  await ensureInAppInboxHydrated(nowMs);
  const { items, dismissedKeys, changed } = dismissInAppItem({
    items: state.inAppNotifications,
    dismissedKeys: dismissedInAppKeys,
    id,
    nowMs,
  });
  const banner =
    state.activeBanner && String(state.activeBanner.id) === String(id)
      ? null
      : undefined;
  if (changed || banner === null) {
    await commitInAppInbox({
      items,
      dismissedKeys,
      banner,
      persist: changed,
    });
  }
};

export const clearAllInAppNotifications = async (nowMs = Date.now()) => {
  await ensureInAppInboxHydrated(nowMs);
  const { items, dismissedKeys, changed } = clearAllInAppItems({
    items: state.inAppNotifications,
    dismissedKeys: dismissedInAppKeys,
    nowMs,
  });
  if (changed || state.activeBanner) {
    await commitInAppInbox({
      items,
      dismissedKeys,
      banner: null,
      persist: changed,
    });
  }
};

export const dismissActiveBanner = () => {
  if (state.activeBanner) {
    setState({ activeBanner: null });
  }
};

export const openInAppNotification = async (item: InAppNotification) => {
  if (!item || typeof item !== 'object') {
    return;
  }
  await markInAppNotificationRead(item.id);
  if (item.extra) {
    dispatchTapAction(item.extra);
  }
};

const loadNotifiedWorkoutIds = async (): Promise<string[]> => {
  try {
    const { value } = await Preferences.get({ key: NOTIFIED_WORKOUTS_KEY });
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? (parsed as string[]) : [];
  } catch {
    return [];
  }
};

const saveNotifiedWorkoutIds = async (ids: string[]) => {
  try {
    const trimmed = ids.slice(-MAX_STORED_WORKOUT_IDS);
    await Preferences.set({
      key: NOTIFIED_WORKOUTS_KEY,
      value: JSON.stringify(trimmed),
    });
  } catch (error) {
    console.warn('[Notifications] Could not save notified workout IDs:', error);
  }
};

const buildBackgroundWorkoutSyncPayload = ({
  userData = {},
  permission = state.permission,
  notifiedWorkoutIds = [],
  nowMs = Date.now(),
}: BackgroundSyncInput & {
  userData?: Partial<UserData>;
} = {}): BackgroundWorkoutContext => {
  const settings = normalizeNotificationSettings(userData.notifications);
  const enabled = Boolean(
    settings.enabled &&
    settings.deviceEnabled &&
    settings.rules.unimportedWorkout.enabled &&
    permission === 'granted' &&
    userData?.heartRateSyncEnabled &&
    isHeartRateTrackingEnabled(userData)
  );

  const allSessions: Untrusted<SessionBase>[] = [
    ...(Array.isArray(userData.cardioSessions) ? userData.cardioSessions : []),
    ...(Array.isArray(userData.trainingSessions)
      ? userData.trainingSessions
      : []),
  ];

  const loggedIdSet = new Set<string>();
  const loggedSessionWindows: BackgroundWorkoutContext['loggedSessionWindows'] =
    [];
  const cutoffMs = nowMs - BG_SESSION_LOOKBACK_MS;

  allSessions.forEach((session) => {
    if (!session || typeof session !== 'object') {
      return;
    }
    const workoutId = String(session.healthWorkoutId ?? '').trim();
    if (workoutId) {
      loggedIdSet.add(workoutId);
    }
    const logged = getSessionWindow(session);
    if (logged && logged.endMs >= cutoffMs) {
      loggedSessionWindows.push(logged);
    }
  });

  return {
    enabled,
    loggedWorkoutIds: Array.from(loggedIdSet).slice(-MAX_STORED_WORKOUT_IDS),
    loggedSessionWindows: loggedSessionWindows.slice(-60),
    notifiedWorkoutIds: Array.isArray(notifiedWorkoutIds)
      ? notifiedWorkoutIds.slice(-MAX_STORED_WORKOUT_IDS)
      : [],
  };
};

const pushBackgroundWorkoutSyncContext = async ({
  userData,
  permission,
  notifiedWorkoutIds,
  nowMs,
}: BackgroundSyncInput = {}): Promise<BackgroundWorkoutSync> => {
  if (!isNotificationPlatform()) {
    return { scheduled: false, backgroundPermission: 'unavailable' };
  }
  const ids = notifiedWorkoutIds ?? (await loadNotifiedWorkoutIds());
  const payload = buildBackgroundWorkoutSyncPayload({
    userData: userData ?? useEnergyMapStore.getState().userData ?? {},
    permission: permission ?? state.permission,
    notifiedWorkoutIds: ids,
    nowMs,
  });
  return syncBackgroundWorkoutContext(payload);
};

/**
 * Initializes notification channels, permission state, exact-alarm & battery
 * reliability status, cached remote push state, and OS tap/push listeners.
 * Safe to call repeatedly.
 */
export const initializeNotifications = async () => {
  await ensureInAppInboxHydrated();

  const supported = isNotificationPlatform();
  if (!supported) {
    setState({
      platformSupported: false,
      permission: 'unavailable',
      exactAlarmPermission: 'unavailable',
      batteryOptimizationIgnored: null,
      backgroundHealthPermission: 'unavailable',
      pushPermission: 'unavailable',
    });
    return false;
  }

  try {
    await createNotificationChannels(NOTIFICATION_CHANNELS);
    const [
      permission,
      exactAlarmPermission,
      batteryOptimizationIgnored,
      backgroundHealthPermission,
      pushPermission,
      cachedPush,
    ] = await Promise.all([
      checkLocalNotificationPermission(),
      checkExactAlarmPermission(),
      checkBatteryOptimizationIgnored(),
      checkHealthBackgroundPermission(),
      checkPushNotificationPermission(),
      loadPushRegistrationCache(),
    ]);

    setState({
      platformSupported: true,
      permission,
      exactAlarmPermission,
      batteryOptimizationIgnored,
      backgroundHealthPermission,
      pushPermission,
      pushToken: cachedPush?.token ?? state.pushToken,
      pushStatus:
        cachedPush?.synced === true
          ? 'registered'
          : cachedPush?.token
            ? 'pending_sync'
            : 'idle',
      error: null,
    });

    if (!isInitialized) {
      localReceivedHandle = await addLocalNotificationReceivedListener(
        handleLocalNotificationReceived
      );
      localActionHandle = await addLocalNotificationActionListener(
        handleLocalNotificationAction
      );

      pushListenerHandles = await addPushNotificationListeners({
        onRegistration: handleRemotePushRegistrationToken,
        onRegistrationError: handleRemotePushRegistrationError,
        onReceived: handleRemotePushReceived,
        onActionPerformed: handleRemotePushAction,
      });
      isInitialized = true;
    }

    await harvestDeliveredNotifications();

    return true;
  } catch (error) {
    console.warn('[Notifications] Initialization failed:', error);
    setState({
      platformSupported: supported,
      error: (error as Error)?.message || 'Could not initialize notifications.',
    });
    return false;
  }
};

/**
 * Requests OS notification permission cleanly in response to user action.
 */
export const requestNotificationPermission = async () => {
  if (!isNotificationPlatform()) {
    setState({ platformSupported: false, permission: 'unavailable' });
    return 'unavailable';
  }
  try {
    await createNotificationChannels(NOTIFICATION_CHANNELS);
    const permission = await requestLocalNotificationPermission();
    setState({ permission, error: null });
    return permission;
  } catch (error) {
    console.warn('[Notifications] Permission request failed:', error);
    setState({ error: 'Could not request notification permission.' });
    return state.permission;
  }
};

/**
 * Opens Android's Alarms & reminders settings so scheduled reminders can use
 * exact alarms (`setExactAndAllowWhileIdle`) instead of deferred inexact alarms.
 * Immediately re-reconciles pending schedules once granted.
 */
export const requestExactAlarmPermission = async () => {
  if (!isNotificationPlatform()) {
    return 'unavailable';
  }
  const exactAlarmPermission = await openExactAlarmSettings();
  setState({ exactAlarmPermission, error: null });
  if (exactAlarmPermission === 'granted') {
    await reconcileNotifications();
  }
  return exactAlarmPermission;
};

/**
 * Opens the app's Android Battery / App Info screen so the user can switch
 * Battery to Unrestricted and prevent OEM Sleeping Apps from holding alarms.
 */
export const openBatterySettings = async () => {
  if (!isNotificationPlatform()) {
    return false;
  }
  const opened = await openBatteryOptimizationSettings();
  const batteryOptimizationIgnored = await checkBatteryOptimizationIgnored();
  setState({ batteryOptimizationIgnored });
  return opened;
};

/**
 * Requests background health-read access (Android Health Connect
 * `READ_HEALTH_DATA_IN_BACKGROUND`; iOS HealthKit uses background delivery
 * automatically once authorized) and updates the native background workout sync.
 */
export const requestBackgroundWorkoutPermission = async () => {
  if (!isNotificationPlatform()) {
    return 'unavailable';
  }
  const backgroundHealthPermission = await requestHealthBackgroundPermission();
  setState({ backgroundHealthPermission, error: null });
  await pushBackgroundWorkoutSyncContext();
  return backgroundHealthPermission;
};

/**
 * Coordinates Layer 2 remote push opt-in/out with OS registration + backend.
 */
export const syncRemotePushSubscription = async (
  notificationsSettings: NotificationSettings | null | undefined
) => {
  const settings = normalizeNotificationSettings(notificationsSettings);
  const wantsRemote =
    settings.enabled && settings.remotePush.announcementsEnabled;

  if (!isNotificationPlatform()) {
    setState({
      pushStatus: wantsRemote ? 'pending_sync' : 'idle',
      pushError: null,
    });
    return false;
  }

  if (!wantsRemote) {
    if (
      state.pushStatus === 'registered' ||
      state.pushStatus === 'pending_sync' ||
      state.pushToken
    ) {
      await unregisterPushDeviceWithServer();
      try {
        await unregisterFromRemotePush();
      } catch {
        // Best-effort OS unregistration.
      }
    }
    setState({ pushStatus: 'idle', pushError: null });
    return true;
  }

  try {
    setState({ pushStatus: 'registering', pushError: null });
    let pushPermission = await checkPushNotificationPermission();
    if (pushPermission !== 'granted') {
      pushPermission = await requestPushNotificationPermission();
    }
    setState({ pushPermission });

    if (pushPermission !== 'granted') {
      setState({
        pushStatus: 'error',
        pushError: 'Push notification permission was denied.',
      });
      return false;
    }

    await registerForRemotePush();

    if (state.pushToken) {
      const result = await registerPushDeviceWithServer({
        token: state.pushToken,
        topics: [PUSH_TOPICS.ANNOUNCEMENTS],
      });
      if (result.ok) {
        setState({ pushStatus: 'registered', pushError: null });
        return true;
      }
      setState({
        pushStatus: 'pending_sync',
        pushError: result.error || 'Could not register for remote updates.',
      });
      return false;
    }

    return true;
  } catch (error) {
    console.warn('[Notifications] Remote push sync failed:', error);
    setState({
      pushStatus: 'error',
      pushError:
        (error as Error)?.message || 'Remote push registration failed.',
    });
    return false;
  }
};

const markAtUnlockNotifiedInStore = () => {
  const store = useEnergyMapStore.getState();
  const current = normalizeNotificationSettings(store.userData?.notifications);
  if (current.meta.atUnlockNotified) {
    return;
  }
  store.handleUserDataChange('notifications', {
    ...current,
    meta: {
      ...current.meta,
      atUnlockNotified: true,
    },
  });
};

/**
 * Reconciles the OS local notification queue against the pure planner output.
 * Cancels only stale/changed IDs and schedules only new/changed IDs.
 * Upgrades scheduled items to exact alarms whenever OS exact-alarm permission
 * is granted, and keeps native background workout sync context fresh.
 */
export const reconcileNotifications = async ({
  userData,
  derivedState,
  now = new Date(),
}: ReconcileInput = {}): Promise<NotificationPlan> => {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();
  await ensureInAppInboxHydrated(nowMs);

  const storeState = useEnergyMapStore.getState();
  const resolvedUserData = userData ?? storeState.userData ?? {};
  const resolvedDerived = derivedState ?? storeState;
  const settings = normalizeNotificationSettings(
    resolvedUserData.notifications
  );

  // Build OS plan before any one-shot meta flags are flipped so both OS and
  // in-app channels observe the same state in this reconcile cycle.
  const plan = buildNotificationPlan({
    userData: resolvedUserData,
    derivedState: resolvedDerived,
    todayCalorieTarget,
    now: nowDate,
  });

  // Reconcile the in-app notification inbox (runs on native AND web dev, even
  // if OS permission is denied or device alerts are disabled).
  let atUnlockHandledInApp = false;
  if (settings.enabled && settings.inApp.enabled) {
    const { dueItems, todayKey } = buildDueInAppNotifications({
      userData: resolvedUserData,
      derivedState: resolvedDerived,
      todayCalorieTarget,
      now: nowDate,
    });
    atUnlockHandledInApp = dueItems.some(
      (item) => item.kind === IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK
    );
    const { items, dismissedKeys, addedItems, changed } = reconcileInAppInbox({
      items: state.inAppNotifications,
      dismissedKeys: dismissedInAppKeys,
      dueItems,
      nowMs,
      todayKey,
    });
    const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
    const quietNow = isWithinQuietHours(nowMinutes, settings.quietHours);
    let nextBanner: InAppNotification | undefined;
    if (settings.inApp.bannersEnabled && addedItems.length > 0 && !quietNow) {
      const preferred = addedItems.find((item) => item.preferBanner);
      if (preferred) {
        nextBanner = preferred;
      } else if (hasCompletedInitialReconcile) {
        nextBanner = addedItems[0];
      }
    }
    if (changed || nextBanner) {
      await commitInAppInbox({
        items,
        dismissedKeys,
        banner: nextBanner,
        persist: changed,
      });
    }
  } else if (state.activeBanner) {
    setState({ activeBanner: null });
  }
  hasCompletedInitialReconcile = true;

  if (!isNotificationPlatform()) {
    if (atUnlockHandledInApp) {
      markAtUnlockNotifiedInStore();
    }
    setState({
      pendingCount: plan.scheduled.length,
      lastReconciledAt: new Date(nowMs),
    });
    return plan;
  }

  const [
    permission,
    exactAlarmPermission,
    batteryOptimizationIgnored,
    backgroundHealthPermission,
  ] = await Promise.all([
    checkLocalNotificationPermission(),
    checkExactAlarmPermission(),
    checkBatteryOptimizationIgnored(),
    checkHealthBackgroundPermission(),
  ]);

  setState({
    permission,
    exactAlarmPermission,
    batteryOptimizationIgnored,
    backgroundHealthPermission,
  });

  await pushBackgroundWorkoutSyncContext({
    userData: resolvedUserData,
    permission,
    nowMs,
  });

  if (
    !settings.enabled ||
    !settings.deviceEnabled ||
    permission !== 'granted'
  ) {
    const pending = await getPendingLocalNotifications();
    const managedIds = pending
      .map((item) => Number(item?.id))
      .filter(
        (id) =>
          Number.isInteger(id) &&
          id >= MANAGED_SCHEDULE_ID_MIN &&
          id <= MANAGED_SCHEDULE_ID_MAX
      );
    if (managedIds.length > 0) {
      await cancelLocalNotifications(managedIds);
    }
    lastScheduleSignatureMap = new Map();
    if (atUnlockHandledInApp) {
      markAtUnlockNotifiedInStore();
    }
    setState({
      pendingCount: 0,
      lastReconciledAt: new Date(nowMs),
    });
    return { scheduled: [], immediateEvents: [] };
  }

  const useExactAlarms = exactAlarmPermission === 'granted';
  const resolvedScheduled = plan.scheduled.map((item) => ({
    ...item,
    isExactNotification: useExactAlarms,
  }));

  const pending = await getPendingLocalNotifications();
  const pendingManagedIds = new Set(
    pending
      .map((item) => Number(item?.id))
      .filter(
        (id) =>
          Number.isInteger(id) &&
          id >= MANAGED_SCHEDULE_ID_MIN &&
          id <= MANAGED_SCHEDULE_ID_MAX
      )
  );

  const nextSignatureMap = new Map<number, string>();
  const toSchedule: LocalNotificationSchema[] = [];
  const toCancel: number[] = [];

  resolvedScheduled.forEach((item) => {
    const signature = buildSignature(item);
    nextSignatureMap.set(item.id, signature);
    const alreadyPending = pendingManagedIds.has(item.id);
    const prevSignature = lastScheduleSignatureMap.get(item.id);
    if (!alreadyPending || prevSignature !== signature) {
      if (alreadyPending) {
        toCancel.push(item.id);
      }
      toSchedule.push(item);
    }
  });

  pendingManagedIds.forEach((id) => {
    if (!nextSignatureMap.has(id)) {
      toCancel.push(id);
    }
  });

  if (toCancel.length > 0) {
    await cancelLocalNotifications(toCancel);
  }
  if (toSchedule.length > 0) {
    await scheduleLocalNotifications(toSchedule);
  }

  // Fire any one-shot immediate events (e.g. Smart AT unlock).
  // Omit `schedule` so Android posts via NotificationManager.notify() right
  // away rather than waiting on an inexact AlarmManager batch window.
  let atUnlockFiredOs = false;
  if (plan.immediateEvents.length > 0) {
    const immediatePayloads = plan.immediateEvents.map((event) => ({
      id: event.id,
      title: event.title,
      body: event.body,
      channelId: event.channelId,
      foreground: true,
      isExactNotification: false,
      extra: event.extra,
    }));
    await scheduleLocalNotifications(immediatePayloads);
    atUnlockFiredOs = plan.immediateEvents.some(
      (event) => event.key === 'at_smart_unlock'
    );
  }

  if (atUnlockFiredOs || atUnlockHandledInApp) {
    markAtUnlockNotifiedInStore();
  }

  lastScheduleSignatureMap = nextSignatureMap;
  setState({
    pendingCount: resolvedScheduled.length,
    lastReconciledAt: new Date(nowMs),
    error: null,
  });
  return {
    scheduled: resolvedScheduled,
    immediateEvents: plan.immediateEvents,
  };
};

/**
 * Fires a quick test notification so the user can verify both in-app and OS
 * banners/sounds.
 */
export const sendTestNotification = async (): Promise<{
  ok: boolean;
  mode?: 'preview' | 'in_app' | 'native';
  error?: string;
}> => {
  const now = new Date();
  const nowMs = now.getTime();
  const settings = getCurrentNotificationSettings();

  const pushInAppTest = async (body: string) => {
    if (!settings.inApp.enabled && isNotificationPlatform()) {
      return;
    }
    lastTestInAppAt = nowMs;
    const id = `${IN_APP_NOTIFICATION_KINDS.TEST}:${nowMs}`;
    await pushInAppNotification(
      {
        id,
        dedupeKey: id,
        kind: IN_APP_NOTIFICATION_KINDS.TEST,
        title: 'Energy Map test notification',
        body,
        channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
        createdAt: nowMs,
        autoResolve: false,
        dateKey: toLocalDateKey(now),
        extra: {
          route: NOTIFICATION_ROUTES.OPEN_HOME,
        },
      },
      {
        showBanner: settings.inApp.bannersEnabled || !isNotificationPlatform(),
        markRead: false,
        allowIfDismissed: true,
        nowMs,
      }
    );
  };

  if (!isNotificationPlatform()) {
    const body =
      'Notifications are active. On iOS and Android this arrives in your system tray and in-app inbox.';
    await pushInAppTest(body);
    setState({
      lastTestSentAt: now,
      lastBannerPreview: {
        title: 'Energy Map test notification',
        body,
        sentAt: nowMs,
      },
    });
    return { ok: true, mode: 'preview' };
  }

  if (!settings.deviceEnabled) {
    if (settings.inApp.enabled) {
      await pushInAppTest(
        'In-app notifications are active and ready in your header inbox.'
      );
      setState({ lastTestSentAt: now, error: null });
      return { ok: true, mode: 'in_app' };
    }
    return {
      ok: false,
      error: 'Enable in-app notifications or device alerts to send a test.',
    };
  }

  let permission = await checkLocalNotificationPermission();
  if (permission !== 'granted') {
    permission = await requestLocalNotificationPermission();
    setState({ permission });
  }
  if (permission !== 'granted') {
    if (settings.inApp.enabled) {
      await pushInAppTest(
        'In-app notifications are active. Allow OS notifications in system settings for lock-screen alerts.'
      );
      setState({ lastTestSentAt: now, error: null });
      return { ok: true, mode: 'in_app' };
    }
    return {
      ok: false,
      error: 'Allow notifications in system settings to run a test.',
    };
  }

  try {
    await createNotificationChannels(NOTIFICATION_CHANNELS);
    const body =
      'Notifications are configured and ready for your daily ledger.';
    if (settings.inApp.enabled) {
      await pushInAppTest(body);
    }
    // Omit `schedule` + set `foreground: true` so Android delivers immediately
    // via NotificationManager.notify() instead of deferring through an inexact
    // AlarmManager batch window (which can delay delivery by minutes on One UI).
    await scheduleLocalNotifications([
      {
        id: NOTIFICATION_ID_RANGES.TEST_NOTIFICATION,
        title: 'Energy Map test notification',
        body,
        channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
        foreground: true,
        isExactNotification: false,
        extra: {
          route: NOTIFICATION_ROUTES.OPEN_HOME,
        },
      },
    ]);

    setState({ lastTestSentAt: now, error: null });
    return { ok: true, mode: 'native' };
  } catch (error) {
    console.warn('[Notifications] Test notification failed:', error);
    const message =
      (error as Error)?.message || 'Could not deliver the test notification.';
    setState({ error: message });
    return { ok: false, error: message };
  }
};

// ---------------------------------------------------------------------------
// #11: Unimported Health Workouts Alert
// ---------------------------------------------------------------------------

/**
 * Inspects newly synced health workouts and fires local + in-app alerts for
 * any unimported workout not previously notified.
 */
export const notifyUnimportedHealthWorkouts = async (
  workouts: HealthWorkout[] = []
): Promise<number> => {
  const storeState = useEnergyMapStore.getState();
  const userData = storeState.userData ?? {};
  const settings = normalizeNotificationSettings(userData.notifications);
  if (!settings.enabled || !settings.rules.unimportedWorkout.enabled) {
    return 0;
  }

  const notifiedIds = await loadNotifiedWorkoutIds();
  const unimported = findUnimportedHealthWorkouts({
    workouts,
    cardioSessions: userData.cardioSessions ?? [],
    trainingSessions: userData.trainingSessions ?? [],
    notifiedIds,
  });

  if (unimported.length === 0) {
    return 0;
  }

  const nextIds = [...notifiedIds, ...unimported.map((w) => String(w.id))];
  await saveNotifiedWorkoutIds(nextIds);
  await pushBackgroundWorkoutSyncContext({
    userData,
    notifiedWorkoutIds: nextIds,
  });

  const first = unimported[0];
  const count = unimported.length;
  const title =
    count === 1
      ? 'Unimported workout detected'
      : `${count} unimported workouts detected`;
  const body =
    count === 1
      ? `${first.durationMinutes} min ${first.workoutType} from ${first.sourceName || 'Health'}. Tap to import so today’s TDEE includes it.`
      : `Tap to import ${count} synced workouts from Health into your activity log.`;

  if (settings.inApp.enabled) {
    const nowMs = Date.now();
    const dedupeKey = `${IN_APP_NOTIFICATION_KINDS.UNIMPORTED_WORKOUT}:${unimported
      .map((w) => String(w.id))
      .sort()
      .join(',')}`;
    await pushInAppNotification(
      {
        id: dedupeKey,
        dedupeKey,
        kind: IN_APP_NOTIFICATION_KINDS.UNIMPORTED_WORKOUT,
        title,
        body,
        channelId: NOTIFICATION_CHANNEL_IDS.WORKOUTS,
        createdAt: nowMs,
        autoResolve: false,
        dateKey: toLocalDateKey(new Date(nowMs)),
        extra: {
          route: NOTIFICATION_ROUTES.OPEN_CARDIO_IMPORT,
        },
      },
      { showBanner: true, markRead: false, nowMs }
    );
  }

  if (
    !settings.deviceEnabled ||
    !isNotificationPlatform() ||
    state.permission !== 'granted'
  ) {
    return unimported.length;
  }

  const id =
    NOTIFICATION_ID_RANGES.UNIMPORTED_WORKOUT + (unimportedWorkoutSeq % 50);
  unimportedWorkoutSeq += 1;

  await scheduleLocalNotifications([
    {
      id,
      title,
      body,
      channelId: NOTIFICATION_CHANNEL_IDS.WORKOUTS,
      foreground: true,
      isExactNotification: false,
      extra: {
        route: NOTIFICATION_ROUTES.OPEN_CARDIO_IMPORT,
      },
    },
  ]);

  return unimported.length;
};

// ---------------------------------------------------------------------------
// #12: Live BLE Heart-Rate Recording Guard
// ---------------------------------------------------------------------------

/**
 * Synchronizes the live BLE HR recording ongoing status notification and
 * 2.5-hour forgot-to-stop alert whenever recording state changes.
 */
export const syncLiveHeartRateGuard = async (
  recording: HeartRateRecording | null | undefined
) => {
  const storeState = useEnergyMapStore.getState();
  const settings = normalizeNotificationSettings(
    storeState.userData?.notifications
  );
  const guardEnabled = settings.enabled && settings.rules.liveHrGuard.enabled;

  if (!recording || !guardEnabled) {
    if (activeLiveHrSessionStartedAt !== null) {
      activeLiveHrSessionStartedAt = null;
      if (isNotificationPlatform()) {
        const ids = [
          NOTIFICATION_ID_RANGES.LIVE_HR_ONGOING,
          NOTIFICATION_ID_RANGES.LIVE_HR_FORGOT,
        ];
        await cancelLocalNotifications(ids);
        await removeDeliveredLocalNotifications(ids);
      }
    }
    const { items, changed } = removeInAppItemsByKinds(
      state.inAppNotifications,
      [
        IN_APP_NOTIFICATION_KINDS.LIVE_HR_ONGOING,
        IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT,
      ]
    );
    if (changed) {
      await commitInAppInbox({ items, persist: true });
    }
    return;
  }

  // If recording has already passed the 2.5h mark while in-app is enabled,
  // surface a live in-app forgot-to-stop alert.
  const nowMs = Date.now();
  const elapsedHours = (nowMs - Number(recording.startedAt || 0)) / 3_600_000;
  if (
    settings.inApp.enabled &&
    Number.isFinite(elapsedHours) &&
    elapsedHours >= LIVE_HR_FORGOT_HOURS
  ) {
    const label = recording.kind === 'training' ? 'training' : 'cardio';
    await pushInAppNotification(
      {
        id: IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT,
        dedupeKey: `${IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT}:${recording.startedAt}`,
        kind: IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT,
        title: 'Still recording heart rate?',
        body: `Your live ${label} recording has been running for over 2.5 hours. Tap to stop and save.`,
        channelId: NOTIFICATION_CHANNEL_IDS.WORKOUTS,
        createdAt: nowMs,
        autoResolve: true,
        dateKey: toLocalDateKey(new Date(nowMs)),
        extra: {
          route: NOTIFICATION_ROUTES.OPEN_LIVE_HR,
          kind: label,
        },
      },
      { showBanner: true, markRead: false, nowMs }
    );
  }

  if (activeLiveHrSessionStartedAt === recording.startedAt) {
    return;
  }
  activeLiveHrSessionStartedAt = recording.startedAt;

  if (
    !settings.deviceEnabled ||
    !isNotificationPlatform() ||
    state.permission !== 'granted'
  ) {
    return;
  }

  const { ongoing, forgotAlert } = buildLiveHrGuardNotifications({
    startedAtMs: recording.startedAt,
    kind: recording.kind,
  });

  const batch: LocalNotificationSchema[] = [];
  if (ongoing) {
    batch.push(ongoing);
  }
  if (forgotAlert) {
    batch.push({
      ...forgotAlert,
      isExactNotification: state.exactAlarmPermission === 'granted',
    });
  }
  if (batch.length > 0) {
    await scheduleLocalNotifications(batch);
  }
};

/** Test seam: restores pristine module state. */
export const resetNotificationState = async () => {
  try {
    await localReceivedHandle?.remove?.();
  } catch {
    // ignore
  }
  try {
    await localActionHandle?.remove?.();
  } catch {
    // ignore
  }
  try {
    await pushListenerHandles?.removeAll?.();
  } catch {
    // ignore
  }
  isInitialized = false;
  localReceivedHandle = null;
  localActionHandle = null;
  pushListenerHandles = null;
  tapHandler = null;
  bufferedTapAction = null;
  lastScheduleSignatureMap = new Map();
  activeLiveHrSessionStartedAt = null;
  unimportedWorkoutSeq = 0;
  dismissedInAppKeys = [];
  hasHydratedInAppInbox = false;
  hasCompletedInitialReconcile = false;
  lastTestInAppAt = 0;
  todayCalorieTarget = null;
  state = INITIAL_STATE;
  listeners.forEach((listener) => listener());
};
