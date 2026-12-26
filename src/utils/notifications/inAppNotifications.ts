/**
 * Pure in-app notification evaluator and inbox state reducers.
 *
 * Mirrors Energy Map's local notification rules so due reminders, phase
 * milestones, metabolic unlocks, workouts, and remote push announcements all
 * appear inside the in-app Notification Center (and optionally as foreground
 * live banners) — working identically on iOS, Android, and browser dev, even
 * when OS notification permission is denied or device alerts are turned off.
 *
 * Zero Capacitor / DOM dependencies so the entire module is unit-tested in
 * `node --test`.
 */
import {
  DISMISSED_IN_APP_KEY_TTL_DAYS,
  IN_APP_NOTIFICATION_KINDS,
  MAX_DISMISSED_IN_APP_KEYS,
  MAX_IN_APP_NOTIFICATIONS,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_ROUTES,
  normalizeNotificationSettings,
} from '../../constants/notifications/notificationConfig.ts';
import { getAdaptiveThermogenesisSmartModeDataStatus } from '../calculations/adaptiveThermogenesis.ts';
import { normalizeDateKey } from '../measurements/weight.ts';
import { createUnitFormatter } from '../units/unitFormatter.ts';
import { cardioTypes as baseCardioTypes } from '../../constants/cardio/cardioTypes.js';
import {
  applyQuietHours,
  buildEveningLedgerTodayBody,
  buildPhaseMilestonesForPhase,
  buildWeeklyDigestBody,
  combineDateKeyAndTime,
  diffDateKeysInDays,
  formatSignedKcal,
  getTodaySteps,
  hasEntriesOnDate,
  parseLocalDateKey,
  resolvePhasesList,
  resolveSessionEpocForAlert,
  toLocalDateKey,
} from './notificationPlanner.ts';
import type { NotificationChannelId } from '../../constants/notifications/notificationConfig.ts';
import type { DateKey, Untrusted } from '../../types/primitives.ts';
import type { CardioSession, TrainingSession } from '../../types/sessions.ts';
import type { UserDataInput } from '../../types/userData.ts';
import type {
  NotificationDerivedState,
  NotificationExtra,
  SessionKind,
} from './notificationPlanner.ts';

export interface InAppNotification {
  id: string;
  /** Same key = same reminder: it is shown once and stays dismissed. */
  dedupeKey: string;
  /** Usually an `IN_APP_NOTIFICATION_KINDS` value. */
  kind: string;
  title: string;
  body: string;
  channelId: NotificationChannelId;
  createdAt: number;
  read: boolean;
  /** Goes away by itself once its task is done or its day is over. */
  autoResolve: boolean;
  dateKey: DateKey | null;
  extra: NotificationExtra;
  preferBanner: boolean;
}
export type InAppNotificationInput = Untrusted<InAppNotification>;

/** A dismissed `dedupeKey`, remembered so the item does not come back. */
export interface DismissedInAppKey {
  key: string;
  dismissedAt: number;
}

interface InAppInbox {
  items: InAppNotification[];
  dismissedKeys: DismissedInAppKey[];
}
type InboxInput = Partial<InAppInbox> & { nowMs?: number };

const MS_PER_DAY = 86_400_000;

const VALID_CHANNEL_IDS: Set<unknown> = new Set(
  Object.values(NOTIFICATION_CHANNEL_IDS)
);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const normalizeChannelId = (channelId: unknown): NotificationChannelId =>
  VALID_CHANNEL_IDS.has(channelId)
    ? (channelId as NotificationChannelId)
    : NOTIFICATION_CHANNEL_IDS.REMINDERS;

const normalizeExtra = (extra: unknown): NotificationExtra => {
  if (!isPlainObject(extra)) {
    return { route: NOTIFICATION_ROUTES.OPEN_HOME };
  }
  const route =
    typeof extra.route === 'string' && extra.route.trim()
      ? extra.route.trim()
      : NOTIFICATION_ROUTES.OPEN_HOME;
  return { ...extra, route };
};

/**
 * Sanitizes a single persisted or incoming in-app notification record.
 */
export const normalizeInAppNotification = (
  raw: unknown,
  fallbackNowMs = Date.now()
): InAppNotification | null => {
  if (!isPlainObject(raw)) {
    return null;
  }
  const title = String(raw.title ?? '').trim();
  const body = String(raw.body ?? '').trim();
  if (!title && !body) {
    return null;
  }
  const dedupeKey =
    String(raw.dedupeKey ?? raw.id ?? '').trim() ||
    `item:${fallbackNowMs}:${title}`;
  const id = String(raw.id ?? dedupeKey).trim() || dedupeKey;
  const createdAtNum = Number(raw.createdAt);
  const createdAt =
    Number.isFinite(createdAtNum) && createdAtNum > 0
      ? createdAtNum
      : fallbackNowMs;

  return {
    id,
    dedupeKey,
    kind:
      typeof raw.kind === 'string' && raw.kind.trim()
        ? raw.kind.trim()
        : IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
    title: title || 'Energy Map notification',
    body,
    channelId: normalizeChannelId(raw.channelId),
    createdAt,
    read: Boolean(raw.read),
    autoResolve: Boolean(raw.autoResolve),
    dateKey: normalizeDateKey(raw.dateKey) || null,
    extra: normalizeExtra(raw.extra),
    preferBanner: Boolean(raw.preferBanner),
  };
};

/**
 * Sanitizes persisted dismissed dedupe-key tombstones and prunes expired ones.
 */
export const normalizeDismissedInAppKeys = (
  raw: unknown,
  nowMs = Date.now()
): DismissedInAppKey[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  const cutoffMs = nowMs - DISMISSED_IN_APP_KEY_TTL_DAYS * MS_PER_DAY;
  const seen = new Map<string, number>();

  raw.forEach((entry) => {
    if (typeof entry === 'string' && entry.trim()) {
      seen.set(entry.trim(), nowMs);
      return;
    }
    if (!isPlainObject(entry)) {
      return;
    }
    const key = String(entry.key ?? '').trim();
    if (!key) {
      return;
    }
    const dismissedAt = Number(entry.dismissedAt);
    const resolvedAt =
      Number.isFinite(dismissedAt) && dismissedAt > 0 ? dismissedAt : nowMs;
    if (resolvedAt < cutoffMs) {
      return;
    }
    const prev = seen.get(key) ?? 0;
    if (resolvedAt > prev) {
      seen.set(key, resolvedAt);
    }
  });

  return Array.from(seen.entries())
    .map(([key, dismissedAt]) => ({ key, dismissedAt }))
    .sort((a, b) => b.dismissedAt - a.dismissedAt)
    .slice(0, MAX_DISMISSED_IN_APP_KEYS);
};

export const normalizePersistedInAppInbox = (
  raw: unknown,
  nowMs = Date.now()
): InAppInbox => {
  const safeRaw = isPlainObject(raw) ? raw : {};
  const rawItems = Array.isArray(safeRaw.items) ? safeRaw.items : [];
  const deduped = new Map<string, InAppNotification>();

  rawItems.forEach((item) => {
    const normalized = normalizeInAppNotification(item, nowMs);
    if (!normalized) {
      return;
    }
    if (!deduped.has(normalized.dedupeKey)) {
      deduped.set(normalized.dedupeKey, normalized);
    }
  });

  const items = sortInAppNotifications(Array.from(deduped.values())).slice(
    0,
    MAX_IN_APP_NOTIFICATIONS
  );
  const dismissedKeys = normalizeDismissedInAppKeys(
    safeRaw.dismissedKeys,
    nowMs
  );

  return { items, dismissedKeys };
};

export const sortInAppNotifications = (
  items: InAppNotification[] = []
): InAppNotification[] =>
  [...items].sort((a, b) => {
    const diff = (b.createdAt ?? 0) - (a.createdAt ?? 0);
    if (diff !== 0) {
      return diff;
    }
    return String(a.id ?? '').localeCompare(String(b.id ?? ''));
  });

export const countUnreadInAppNotifications = (
  items: InAppNotification[] = []
): number =>
  Array.isArray(items)
    ? items.reduce((count, item) => count + (item && !item.read ? 1 : 0), 0)
    : 0;

/**
 * Evaluates all currently due in-app notifications for `now` from the user's
 * canonical tracking data and notification rules.
 */
export const buildDueInAppNotifications = ({
  userData = {},
  derivedState = {},
  now = new Date(),
}: {
  userData?: UserDataInput;
  derivedState?: NotificationDerivedState;
  now?: Date | number | string;
} = {}): { dueItems: InAppNotification[]; todayKey: DateKey } => {
  const settings = normalizeNotificationSettings(userData?.notifications);
  if (!settings.enabled || !settings.inApp.enabled) {
    return {
      dueItems: [],
      todayKey: toLocalDateKey(now instanceof Date ? now : new Date(now)),
    };
  }

  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = nowDate.getTime();
  const todayKey = toLocalDateKey(nowDate);
  const todayObj = parseLocalDateKey(todayKey);
  const todayWeekday = todayObj ? todayObj.getDay() : nowDate.getDay();
  const { quietHours, rules, meta } = settings;

  const weightEntries =
    derivedState?.weightEntries ?? userData?.weightEntries ?? [];
  const bodyFatEntries =
    derivedState?.bodyFatEntries ?? userData?.bodyFatEntries ?? [];
  const stepEntries = derivedState?.stepEntries ?? userData?.stepEntries ?? [];
  const nutritionData = userData?.nutritionData ?? {};
  const dailyNeatOverrides = userData?.dailyNeatOverrides ?? {};

  const dueItems: (InAppNotification | null)[] = [];

  const resolveDueAtMs = (
    dateKey: DateKey,
    timeStr: string,
    respectQuietHours = true
  ): number | null => {
    const rawDate = combineDateKeyAndTime(dateKey, timeStr);
    if (!rawDate) {
      return null;
    }
    const resolved = respectQuietHours
      ? applyQuietHours(rawDate, quietHours)
      : rawDate;
    if (!resolved) {
      return null;
    }
    const ms = resolved.getTime();
    return ms <= nowMs ? ms : null;
  };

  // 1. Morning Weigh-in
  if (rules.morningWeighIn.enabled) {
    const loggedWeightToday = hasEntriesOnDate(weightEntries, todayKey);
    const dueAtMs = resolveDueAtMs(todayKey, rules.morningWeighIn.time);
    if (
      dueAtMs != null &&
      !(rules.morningWeighIn.skipIfLogged && loggedWeightToday)
    ) {
      dueItems.push(
        normalizeInAppNotification({
          id: `${IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN}:${todayKey}`,
          dedupeKey: `${IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN}:${todayKey}`,
          kind: IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN,
          title: 'Morning weigh-in',
          body: 'Log your morning weight to keep your TDEE and trend curve accurate.',
          channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
          createdAt: dueAtMs,
          read: false,
          autoResolve: Boolean(rules.morningWeighIn.skipIfLogged),
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_WEIGHT_ENTRY,
            dateKey: todayKey,
          },
        })
      );
    }
  }

  // 1b. Weekly Body Fat Check-in
  if (
    rules.bodyFatCheckIn.enabled &&
    Boolean(userData?.bodyFatTrackingEnabled) &&
    todayWeekday === rules.bodyFatCheckIn.dayOfWeek
  ) {
    const loggedBfToday = hasEntriesOnDate(bodyFatEntries, todayKey);
    const dueAtMs = resolveDueAtMs(todayKey, rules.bodyFatCheckIn.time);
    if (dueAtMs != null && !loggedBfToday) {
      dueItems.push(
        normalizeInAppNotification({
          id: `${IN_APP_NOTIFICATION_KINDS.BODY_FAT_CHECK_IN}:${todayKey}`,
          dedupeKey: `${IN_APP_NOTIFICATION_KINDS.BODY_FAT_CHECK_IN}:${todayKey}`,
          kind: IN_APP_NOTIFICATION_KINDS.BODY_FAT_CHECK_IN,
          title: 'Body fat check-in',
          body: 'Log a body fat reading to keep Katch-McArdle BMR and lean-mass trends current.',
          channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
          createdAt: dueAtMs,
          read: false,
          autoResolve: true,
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_BODY_FAT_ENTRY,
            dateKey: todayKey,
          },
        })
      );
    }
  }

  // 2. Meal Logging Nudges (Breakfast / Lunch / Dinner)
  const mealConfigs: {
    key: 'breakfast' | 'lunch' | 'dinner';
    label: string;
    kind: string;
  }[] = [
    {
      key: 'breakfast',
      label: 'Breakfast',
      kind: IN_APP_NOTIFICATION_KINDS.MEAL_BREAKFAST,
    },
    {
      key: 'lunch',
      label: 'Lunch',
      kind: IN_APP_NOTIFICATION_KINDS.MEAL_LUNCH,
    },
    {
      key: 'dinner',
      label: 'Dinner',
      kind: IN_APP_NOTIFICATION_KINDS.MEAL_DINNER,
    },
  ];

  mealConfigs.forEach(({ key, label, kind }) => {
    const mealRule = rules.meals[key];
    if (!mealRule?.enabled) {
      return;
    }
    const loggedThisMealToday =
      Array.isArray(nutritionData?.[todayKey]?.[key]) &&
      nutritionData[todayKey][key].length > 0;
    const dueAtMs = resolveDueAtMs(todayKey, mealRule.time);
    if (dueAtMs != null && !(mealRule.skipIfLogged && loggedThisMealToday)) {
      dueItems.push(
        normalizeInAppNotification({
          id: `${kind}:${todayKey}`,
          dedupeKey: `${kind}:${todayKey}`,
          kind,
          title: `Log ${label.toLowerCase()}`,
          body: `No ${label.toLowerCase()} entries logged yet. Tap to add your meal.`,
          channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
          createdAt: dueAtMs,
          read: false,
          autoResolve: Boolean(mealRule.skipIfLogged),
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_FOOD_SEARCH,
            mealType: key,
            dateKey: todayKey,
          },
        })
      );
    }
  });

  // 3. Evening Ledger Close-Out
  if (rules.eveningLedger.enabled) {
    const dueAtMs = resolveDueAtMs(todayKey, rules.eveningLedger.time);
    if (dueAtMs != null) {
      dueItems.push(
        normalizeInAppNotification({
          id: `${IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER}:${todayKey}`,
          dedupeKey: `${IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER}:${todayKey}`,
          kind: IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER,
          title: 'Evening ledger close-out',
          body: buildEveningLedgerTodayBody({
            userData,
            derivedState,
            todayKey,
          }),
          channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
          createdAt: dueAtMs,
          read: false,
          autoResolve: false,
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_DAY_LEDGER,
            dateKey: todayKey,
          },
        })
      );
    }
  }

  // 4. Daily NEAT Override Check-in
  if (rules.dailyNeatCheckIn.enabled) {
    const hasTodayOverride = Boolean(dailyNeatOverrides?.[todayKey]);
    const dayMatches =
      rules.dailyNeatCheckIn.daysMode !== 'weekends' ||
      todayWeekday === 0 ||
      todayWeekday === 6;
    const dueAtMs = resolveDueAtMs(todayKey, rules.dailyNeatCheckIn.time);
    if (dueAtMs != null && dayMatches && !hasTodayOverride) {
      dueItems.push(
        normalizeInAppNotification({
          id: `${IN_APP_NOTIFICATION_KINDS.DAILY_NEAT}:${todayKey}`,
          dedupeKey: `${IN_APP_NOTIFICATION_KINDS.DAILY_NEAT}:${todayKey}`,
          kind: IN_APP_NOTIFICATION_KINDS.DAILY_NEAT,
          title: 'Adjust today’s NEAT?',
          body: 'Different non-step routine today? Set a one-day NEAT override so today’s TDEE stays honest.',
          channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
          createdAt: dueAtMs,
          read: false,
          autoResolve: true,
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_DAILY_NEAT,
            dateKey: todayKey,
          },
        })
      );
    }
  }

  // 5. Phase Lifecycle Milestones
  if (rules.phaseMilestones.enabled) {
    const phases = resolvePhasesList(userData, derivedState);
    phases.forEach((phase) => {
      const milestones = buildPhaseMilestonesForPhase(phase);
      milestones.forEach((milestone) => {
        if (milestone.dateKey !== todayKey) {
          return;
        }
        const dueAtMs = resolveDueAtMs(todayKey, milestone.time);
        if (dueAtMs == null) {
          return;
        }
        const key = `${IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE}:${phase.id}:${milestone.type}:${todayKey}`;
        dueItems.push(
          normalizeInAppNotification({
            id: key,
            dedupeKey: key,
            kind: IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE,
            title: milestone.title,
            body: milestone.body,
            channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
            createdAt: dueAtMs,
            read: false,
            autoResolve: false,
            dateKey: todayKey,
            preferBanner: true,
            extra: {
              route: NOTIFICATION_ROUTES.OPEN_PHASE_DETAIL,
              phaseId: phase.id,
            },
          })
        );
      });
    });
  }

  // 6. Smart Adaptive Thermogenesis Unlocked (one-shot)
  if (rules.atUnlockAlert.enabled && !meta.atUnlockNotified) {
    const atStatus = getAdaptiveThermogenesisSmartModeDataStatus({
      dateKey: todayKey,
      dailySnapshots: userData?.dailySnapshots ?? {},
      weightEntries,
    });
    if (atStatus?.isSufficient) {
      dueItems.push(
        normalizeInAppNotification({
          id: IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK,
          dedupeKey: IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK,
          kind: IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK,
          title: 'Smart Adaptive Thermogenesis unlocked',
          body: 'You now have enough daily snapshots and weigh-ins to enable data-driven metabolic adaptation.',
          channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
          createdAt: nowMs,
          read: false,
          autoResolve: false,
          dateKey: todayKey,
          preferBanner: true,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_SETTINGS_PAGE,
            page: 'adjustments',
          },
        })
      );
    }
  }

  // 7. Weekly Rolling Energy Balance Digest
  if (
    rules.weeklyDigest.enabled &&
    todayWeekday === rules.weeklyDigest.dayOfWeek
  ) {
    const dueAtMs = resolveDueAtMs(todayKey, rules.weeklyDigest.time);
    if (dueAtMs != null) {
      dueItems.push(
        normalizeInAppNotification({
          id: `${IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST}:${todayKey}`,
          dedupeKey: `${IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST}:${todayKey}`,
          kind: IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST,
          title: 'Weekly energy balance digest',
          body: buildWeeklyDigestBody({ userData, derivedState, todayKey }),
          channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
          createdAt: dueAtMs,
          read: false,
          autoResolve: false,
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_ROLLING_BALANCE,
            dateKey: todayKey,
          },
        })
      );
    }
  }

  // 8. Stale Weigh-in Warning (active phase OR Smart AT enabled)
  const hasActivePhase = resolvePhasesList(userData, derivedState).some(
    (phase) => phase?.status === 'active'
  );
  const needsFreshWeighIns =
    hasActivePhase || Boolean(userData?.adaptiveThermogenesisSmartMode);

  if (
    rules.staleWeighIn.enabled &&
    needsFreshWeighIns &&
    Array.isArray(weightEntries) &&
    weightEntries.length > 0
  ) {
    const sortedWeights = [...weightEntries]
      .filter((entry) => normalizeDateKey(entry?.date))
      .sort((a, b) =>
        normalizeDateKey(a.date)!.localeCompare(normalizeDateKey(b.date)!)
      );
    const latestWeight = sortedWeights[sortedWeights.length - 1];
    const latestDateKey = normalizeDateKey(latestWeight?.date);
    if (latestDateKey) {
      const daysSinceLast = diffDateKeysInDays(latestDateKey, todayKey);
      const dueAtMs = resolveDueAtMs(todayKey, rules.staleWeighIn.time);
      if (
        dueAtMs != null &&
        daysSinceLast != null &&
        daysSinceLast >= rules.staleWeighIn.thresholdDays
      ) {
        dueItems.push(
          normalizeInAppNotification({
            id: `${IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN}:${todayKey}`,
            dedupeKey: `${IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN}:${todayKey}`,
            kind: IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN,
            title: 'Weigh-in trend is getting stale',
            body: `It’s been ${daysSinceLast} days since your last weigh-in. Log one to keep phase pacing and trend smoothing accurate.`,
            channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
            createdAt: dueAtMs,
            read: false,
            autoResolve: true,
            dateKey: todayKey,
            extra: {
              route: NOTIFICATION_ROUTES.OPEN_WEIGHT_ENTRY,
              dateKey: todayKey,
            },
          })
        );
      }
    }
  }

  // 9. Post-Workout EPOC Refuel Window
  if (rules.epocRefuel.enabled && Boolean(userData?.epocEnabled ?? true)) {
    const resolvedTrainingTypes =
      derivedState?.resolvedTrainingTypes ?? userData?.trainingType ?? {};
    const resolvedCardioTypes = {
      ...baseCardioTypes,
      ...(userData?.customCardioTypes ?? {}),
    };
    const todayCardio = (userData?.cardioSessions ?? []).filter(
      (session) => normalizeDateKey(session?.date) === todayKey
    );
    const todayTraining = (userData?.trainingSessions ?? []).filter(
      (session) => normalizeDateKey(session?.date) === todayKey
    );
    const { energy } = createUnitFormatter(userData?.unitPreferences);

    const inspectSession = (
      session: CardioSession | TrainingSession,
      kind: SessionKind,
      index: number
    ) => {
      const resolved = resolveSessionEpocForAlert({
        session,
        kind,
        userData,
        resolvedTrainingTypes,
        resolvedCardioTypes,
        todayKey,
      });
      if (!resolved) {
        return;
      }
      const { windowEndMs, refuelAtMs, epoc } = resolved;
      const shiftedRefuel = applyQuietHours(new Date(refuelAtMs), quietHours);
      const activeFromMs = shiftedRefuel ? shiftedRefuel.getTime() : refuelAtMs;
      if (nowMs < activeFromMs || nowMs >= windowEndMs) {
        return;
      }
      const sessionKey = String(session?.id ?? index);
      const dedupeKey = `${IN_APP_NOTIFICATION_KINDS.EPOC_REFUEL}:${kind}:${sessionKey}:${todayKey}`;
      dueItems.push(
        normalizeInAppNotification({
          id: dedupeKey,
          dedupeKey,
          kind: IN_APP_NOTIFICATION_KINDS.EPOC_REFUEL,
          title: 'Post-workout EPOC refuel window',
          body: `Your ${kind} session added ${formatSignedKcal(epoc.totalCalories, energy)} EPOC burn. Log your recovery meal while expenditure is elevated.`,
          channelId: NOTIFICATION_CHANNEL_IDS.WORKOUTS,
          createdAt: activeFromMs,
          read: false,
          autoResolve: true,
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_HOME,
            sessionId: session?.id ?? null,
            kind,
          },
        })
      );
    };

    todayTraining.forEach((session, index) =>
      inspectSession(session, 'training', index)
    );
    todayCardio.forEach((session, index) =>
      inspectSession(session, 'cardio', index)
    );
  }

  // 10. Step Goal Close-Out Nudge
  if (rules.stepCheckIn.enabled) {
    const stepGoal = Math.max(0, Math.round(Number(userData?.stepGoal) || 0));
    const todaySteps = getTodaySteps(stepEntries, todayKey);
    const dueAtMs = resolveDueAtMs(todayKey, rules.stepCheckIn.time);
    if (stepGoal > 0 && dueAtMs != null && todaySteps < stepGoal) {
      const remaining = stepGoal - todaySteps;
      const body =
        todaySteps > 0
          ? `${remaining.toLocaleString()} steps left to hit your ${stepGoal.toLocaleString()} goal today.`
          : `Check your step count toward your ${stepGoal.toLocaleString()} daily goal.`;
      dueItems.push(
        normalizeInAppNotification({
          id: `${IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN}:${todayKey}`,
          dedupeKey: `${IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN}:${todayKey}`,
          kind: IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN,
          title: 'Step goal check-in',
          body,
          channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
          createdAt: dueAtMs,
          read: false,
          autoResolve: true,
          dateKey: todayKey,
          extra: {
            route: NOTIFICATION_ROUTES.OPEN_STEP_TRACKER,
            dateKey: todayKey,
          },
        })
      );
    }
  }

  return {
    dueItems: dueItems.filter(Boolean) as InAppNotification[],
    todayKey,
  };
};

const areNotificationContentEqual = (
  a: InAppNotification,
  b: InAppNotification
): boolean =>
  a.title === b.title &&
  a.body === b.body &&
  a.channelId === b.channelId &&
  JSON.stringify(a.extra ?? null) === JSON.stringify(b.extra ?? null);

/**
 * Pure inbox reconciler:
 * - Updates live copy of active due items without resetting `read` status
 * - Auto-resolves completed or expired actionable reminders (`autoResolve: true`)
 * - Appends newly due items that have not been dismissed
 * - Preserves historical milestones, summaries, workouts, and announcements
 */
export const reconcileInAppInbox = ({
  items = [],
  dismissedKeys = [],
  dueItems = [],
  nowMs = Date.now(),
  todayKey = toLocalDateKey(new Date(nowMs)),
}: InboxInput & {
  dueItems?: InAppNotification[];
  todayKey?: DateKey;
} = {}): InAppInbox & { addedItems: InAppNotification[]; changed: boolean } => {
  const cleanDismissed = normalizeDismissedInAppKeys(dismissedKeys, nowMs);
  const dismissedSet = new Set(cleanDismissed.map((entry) => entry.key));
  const dueByKey = new Map<string, InAppNotification>();
  dueItems.forEach((item) => {
    const normalized = normalizeInAppNotification(item, nowMs);
    if (normalized) {
      dueByKey.set(normalized.dedupeKey, normalized);
    }
  });

  const nextByKey = new Map<string, InAppNotification>();
  let changed = cleanDismissed.length !== dismissedKeys.length;

  items.forEach((raw) => {
    const item = normalizeInAppNotification(raw, nowMs);
    if (!item) {
      changed = true;
      return;
    }

    const matchingDue = dueByKey.get(item.dedupeKey);

    if (item.autoResolve) {
      // Remove completed today's nudges or stale prior-day nudges.
      const isExpiredDay = Boolean(item.dateKey && item.dateKey < todayKey);
      const isResolvedToday =
        (!item.dateKey || item.dateKey === todayKey) && !matchingDue;
      if (isExpiredDay || isResolvedToday) {
        changed = true;
        return;
      }
    }

    if (matchingDue) {
      if (!areNotificationContentEqual(item, matchingDue)) {
        changed = true;
        nextByKey.set(item.dedupeKey, {
          ...item,
          title: matchingDue.title,
          body: matchingDue.body,
          channelId: matchingDue.channelId,
          extra: matchingDue.extra,
        });
      } else {
        nextByKey.set(item.dedupeKey, item);
      }
      return;
    }

    nextByKey.set(item.dedupeKey, item);
  });

  const addedItems: InAppNotification[] = [];
  dueByKey.forEach((dueItem, key) => {
    if (nextByKey.has(key) || dismissedSet.has(key)) {
      return;
    }
    nextByKey.set(key, dueItem);
    addedItems.push(dueItem);
    changed = true;
  });

  const nextItems = sortInAppNotifications(
    Array.from(nextByKey.values())
  ).slice(0, MAX_IN_APP_NOTIFICATIONS);

  if (nextItems.length !== items.length) {
    changed = true;
  }

  return {
    items: nextItems,
    dismissedKeys: cleanDismissed,
    addedItems: sortInAppNotifications(addedItems),
    changed,
  };
};

/**
 * Pure helper to append an event-driven notification (unimported workout,
 * remote push announcement, foreground local alert, live HR guard, test alert).
 */
export const appendInAppNotification = ({
  items = [],
  dismissedKeys = [],
  notification,
  nowMs = Date.now(),
  markRead = false,
  allowIfDismissed = false,
}: InboxInput & {
  notification?: InAppNotificationInput;
  markRead?: boolean;
  allowIfDismissed?: boolean;
} = {}): InAppInbox & {
  inserted: InAppNotification | null;
  changed: boolean;
} => {
  const cleanDismissed = normalizeDismissedInAppKeys(dismissedKeys, nowMs);
  const normalized = normalizeInAppNotification(
    { ...notification, read: markRead ? true : Boolean(notification?.read) },
    nowMs
  );
  if (!normalized) {
    return {
      items,
      dismissedKeys: cleanDismissed,
      inserted: null,
      changed: false,
    };
  }

  const dismissedSet = new Set(cleanDismissed.map((entry) => entry.key));
  if (!allowIfDismissed && dismissedSet.has(normalized.dedupeKey)) {
    return {
      items,
      dismissedKeys: cleanDismissed,
      inserted: null,
      changed: false,
    };
  }

  const existingIndex = items.findIndex(
    (item) => item?.dedupeKey === normalized.dedupeKey
  );

  if (existingIndex >= 0) {
    const existing = items[existingIndex];
    const nextRead = markRead ? true : existing.read;
    const same =
      nextRead === existing.read &&
      areNotificationContentEqual(existing, normalized);
    if (same) {
      return {
        items,
        dismissedKeys: cleanDismissed,
        inserted: null,
        changed: false,
      };
    }
    const updated = {
      ...existing,
      title: normalized.title,
      body: normalized.body,
      channelId: normalized.channelId,
      extra: normalized.extra,
      read: nextRead,
    };
    const nextItems = [...items];
    nextItems[existingIndex] = updated;
    return {
      items: sortInAppNotifications(nextItems).slice(
        0,
        MAX_IN_APP_NOTIFICATIONS
      ),
      dismissedKeys: cleanDismissed,
      inserted: null,
      changed: true,
    };
  }

  const nextItems = sortInAppNotifications([normalized, ...items]).slice(
    0,
    MAX_IN_APP_NOTIFICATIONS
  );

  return {
    items: nextItems,
    dismissedKeys: cleanDismissed,
    inserted: normalized,
    changed: true,
  };
};

export const markInAppItemRead = (
  items: InAppNotification[] = [],
  id: unknown
) => {
  const targetId = String(id ?? '');
  let changed = false;
  const nextItems = items.map((item) => {
    if (item && String(item.id) === targetId && !item.read) {
      changed = true;
      return { ...item, read: true };
    }
    return item;
  });
  return { items: changed ? nextItems : items, changed };
};

export const markAllInAppItemsRead = (items: InAppNotification[] = []) => {
  let changed = false;
  const nextItems = items.map((item) => {
    if (item && !item.read) {
      changed = true;
      return { ...item, read: true };
    }
    return item;
  });
  return { items: changed ? nextItems : items, changed };
};

export const dismissInAppItem = ({
  items = [],
  dismissedKeys = [],
  id,
  nowMs = Date.now(),
}: InboxInput & { id?: unknown } = {}): InAppInbox & { changed: boolean } => {
  const targetId = String(id ?? '');
  const target = items.find((item) => item && String(item.id) === targetId);
  if (!target) {
    return { items, dismissedKeys, changed: false };
  }
  const nextItems = items.filter(
    (item) => item && String(item.id) !== targetId
  );
  const nextDismissed = normalizeDismissedInAppKeys(
    [...dismissedKeys, { key: target.dedupeKey, dismissedAt: nowMs }],
    nowMs
  );
  return { items: nextItems, dismissedKeys: nextDismissed, changed: true };
};

export const clearAllInAppItems = ({
  items = [],
  dismissedKeys = [],
  nowMs = Date.now(),
}: InboxInput = {}): InAppInbox & { changed: boolean } => {
  if (!Array.isArray(items) || items.length === 0) {
    return { items: [], dismissedKeys, changed: false };
  }
  const tombstones = items
    .map((item) => item?.dedupeKey)
    .filter(Boolean)
    .map((key) => ({ key, dismissedAt: nowMs }));
  const nextDismissed = normalizeDismissedInAppKeys(
    [...dismissedKeys, ...tombstones],
    nowMs
  );
  return { items: [], dismissedKeys: nextDismissed, changed: true };
};

export const removeInAppItemsByKinds = (
  items: InAppNotification[] = [],
  kinds: string[] = []
) => {
  const kindSet = new Set(kinds);
  const nextItems = items.filter((item) => !kindSet.has(item?.kind));
  return {
    items: nextItems,
    changed: nextItems.length !== items.length,
  };
};
