import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DISMISSED_IN_APP_KEY_TTL_DAYS,
  IN_APP_NOTIFICATION_KINDS,
  MAX_IN_APP_NOTIFICATIONS,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_ROUTES,
  createDefaultNotificationSettings,
  normalizeNotificationSettings,
} from '../../src/constants/notifications/notificationConfig.ts';
import { DEFAULT_UNIT_PREFERENCES } from '../../src/constants/units/units.ts';
import { buildNotificationPlan } from '../../src/utils/notifications/notificationPlanner.ts';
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
} from '../../src/utils/notifications/inAppNotifications.ts';
import type { UserData } from '../../src/types/userData.ts';
import type { StepEntry, WeightEntry } from '../../src/types/measurements.ts';
import type { NutritionData } from '../../src/types/food.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type { InAppNotification } from '../../src/utils/notifications/inAppNotifications.ts';
import type { Phase, PhaseLogV2 } from '../../src/types/phases.ts';
import type { Loose } from '../../src/tests/types.ts';
import type { NotificationSettings } from '../../src/types/userData.ts';

const buildSettings = (overrides: Loose<NotificationSettings> = {}) => {
  const base = createDefaultNotificationSettings();
  return normalizeNotificationSettings({
    ...base,
    enabled: true,
    ...overrides,
    inApp: {
      ...base.inApp,
      ...(overrides.inApp ?? {}),
    },
    quietHours: {
      ...base.quietHours,
      ...(overrides.quietHours ?? {}),
    },
    rules: {
      ...base.rules,
      ...(overrides.rules ?? {}),
      meals: {
        ...base.rules.meals,
        ...(overrides.rules?.meals ?? {}),
      },
    },
    meta: {
      ...base.meta,
      ...(overrides.meta ?? {}),
    },
  });
};

test('normalizeNotificationSettings defaults deviceEnabled and inApp options cleanly', () => {
  const defaults = normalizeNotificationSettings(null);
  assert.equal(defaults.enabled, false);
  assert.equal(defaults.deviceEnabled, true);
  assert.deepEqual(defaults.inApp, { enabled: true, bannersEnabled: true });

  const custom = normalizeNotificationSettings({
    enabled: true,
    deviceEnabled: false,
    inApp: { enabled: true, bannersEnabled: false },
  });
  assert.equal(custom.deviceEnabled, false);
  assert.deepEqual(custom.inApp, { enabled: true, bannersEnabled: false });
});

test('deviceEnabled: false disables OS scheduling while in-app due evaluator still runs', () => {
  const now = new Date(2026, 4, 10, 14, 0, 0, 0); // Sun 14:00
  const userData = {
    stepGoal: 10000,
    notifications: buildSettings({
      deviceEnabled: false,
      inApp: { enabled: true, bannersEnabled: true },
    }),
  };

  const osPlan = buildNotificationPlan({ userData, now });
  assert.deepEqual(osPlan.scheduled, []);
  assert.deepEqual(osPlan.immediateEvents, []);

  const { dueItems } = buildDueInAppNotifications({ userData, now });
  const kinds = dueItems.map((item) => item.kind);
  assert.ok(kinds.includes(IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN));
  assert.ok(kinds.includes(IN_APP_NOTIFICATION_KINDS.MEAL_LUNCH));
  // Dinner is at 19:30, not due yet at 14:00
  assert.ok(!kinds.includes(IN_APP_NOTIFICATION_KINDS.MEAL_DINNER));
});

test('buildDueInAppNotifications returns empty when master or inApp is disabled', () => {
  const now = new Date(2026, 4, 10, 22, 0, 0, 0);
  assert.deepEqual(
    buildDueInAppNotifications({
      userData: { notifications: { enabled: false } } as Partial<UserData>,
      now,
    }).dueItems,
    []
  );
  assert.deepEqual(
    buildDueInAppNotifications({
      userData: {
        notifications: buildSettings({
          inApp: { enabled: false, bannersEnabled: false },
        }),
      },
      now,
    }).dueItems,
    []
  );
});

test('buildDueInAppNotifications covers reminders, milestones, digests, stale weigh-in, steps, and unit formatting', () => {
  // Sunday 2026-05-10 at 21:30 — past morning weigh-in, lunch, dinner,
  // step check-in (19:00), weekly digest (Sun 20:00), evening ledger (21:00),
  // and midpoint check-in (10:00).
  const now = new Date(2026, 4, 10, 21, 30, 0, 0);
  const { dueItems } = buildDueInAppNotifications({
    now,
    todayCalorieTarget: 2200,
    userData: {
      unitPreferences: { ...DEFAULT_UNIT_PREFERENCES, energy: 'kJ' },
      stepGoal: 10000,
      stepEntries: [{ date: '2026-05-10', steps: 6500 }] as StepEntry[],
      weightEntries: [{ date: '2026-05-04', weight: 78 }] as WeightEntry[], // 6 days stale
      bodyFatTrackingEnabled: true,
      nutritionData: {
        '2026-05-10': {
          lunch: [{ id: 'l1', name: 'Salad', calories: 500 }],
        },
      } as NutritionData,
      phaseLogV2: {
        phaseOrder: ['p1'],
        phasesById: {
          p1: {
            id: 'p1',
            name: 'Spring Cut',
            status: 'active',
            startDate: '2026-05-01' as DateKey,
            endDate: '2026-05-19' as DateKey, // 18-day span -> midpoint is 2026-05-10
          } as Phase,
        },
      } as unknown as PhaseLogV2,
      notifications: buildSettings({
        rules: {
          bodyFatCheckIn: { enabled: true, dayOfWeek: 0, time: '08:00' },
          dailyNeatCheckIn: {
            enabled: true,
            time: '18:30',
            daysMode: 'weekends',
          },
          staleWeighIn: { enabled: true, thresholdDays: 4, time: '09:00' },
        },
      }),
    },
  });

  const byKind = new Map(dueItems.map((item) => [item.kind, item]));
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN));
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.BODY_FAT_CHECK_IN));
  // Lunch already logged -> smart-skipped
  assert.ok(!byKind.has(IN_APP_NOTIFICATION_KINDS.MEAL_LUNCH));
  // Dinner not logged -> due
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.MEAL_DINNER));
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.DAILY_NEAT));
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE));
  assert.match(
    byKind.get(IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE)!.title,
    /Midpoint check-in: Spring Cut/
  );
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST));
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN));
  assert.match(
    byKind.get(IN_APP_NOTIFICATION_KINDS.STALE_WEIGH_IN)!.body,
    /6 days/
  );
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN));
  assert.match(
    byKind.get(IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN)!.body,
    /3,500 steps left/
  );
  assert.ok(byKind.has(IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER));
  assert.match(
    byKind.get(IN_APP_NOTIFICATION_KINDS.EVENING_LEDGER)!.body,
    /kJ/
  );
});

test('reconcileInAppInbox auto-resolves completed nudges, updates dynamic text while preserving read state, and honors dismissed tombstones', () => {
  const day1 = new Date(2026, 4, 10, 19, 30, 0, 0);
  const day1Ms = day1.getTime();

  const initialDue = [
    {
      id: 'meal_lunch:2026-05-10',
      dedupeKey: 'meal_lunch:2026-05-10',
      kind: IN_APP_NOTIFICATION_KINDS.MEAL_LUNCH,
      title: 'Log lunch',
      body: 'No lunch entries logged yet.',
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      createdAt: day1Ms - 3600_000,
      autoResolve: true,
      dateKey: '2026-05-10',
      extra: { route: NOTIFICATION_ROUTES.OPEN_FOOD_SEARCH, mealType: 'lunch' },
    },
    {
      id: 'step_check_in:2026-05-10',
      dedupeKey: 'step_check_in:2026-05-10',
      kind: IN_APP_NOTIFICATION_KINDS.STEP_CHECK_IN,
      title: 'Step goal check-in',
      body: '3,000 steps left to hit your 10,000 goal today.',
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      createdAt: day1Ms - 1800_000,
      autoResolve: true,
      dateKey: '2026-05-10',
      extra: { route: NOTIFICATION_ROUTES.OPEN_STEP_TRACKER },
    },
    {
      id: 'weekly_digest:2026-05-10',
      dedupeKey: 'weekly_digest:2026-05-10',
      kind: IN_APP_NOTIFICATION_KINDS.WEEKLY_DIGEST,
      title: 'Weekly energy balance digest',
      body: '7-day avg: 300 kcal/day deficit.',
      channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
      createdAt: day1Ms,
      autoResolve: false,
      dateKey: '2026-05-10',
      extra: { route: NOTIFICATION_ROUTES.OPEN_ROLLING_BALANCE },
    },
  ] as InAppNotification[];

  // First reconcile adds all 3 unread
  const pass1 = reconcileInAppInbox({
    items: [],
    dismissedKeys: [],
    dueItems: initialDue,
    nowMs: day1Ms,
    todayKey: '2026-05-10' as DateKey,
  });
  assert.equal(pass1.items.length, 3);
  assert.equal(pass1.addedItems.length, 3);
  assert.equal(countUnreadInAppNotifications(pass1.items), 3);

  // User reads step check-in and dismisses weekly digest
  const readStep = markInAppItemRead(pass1.items, 'step_check_in:2026-05-10');
  const dismissedDigest = dismissInAppItem({
    items: readStep.items,
    dismissedKeys: pass1.dismissedKeys,
    id: 'weekly_digest:2026-05-10',
    nowMs: day1Ms + 1000,
  });

  // Next reconcile: lunch was logged (no longer due -> auto-resolved!),
  // steps updated (body refreshed, stays read!), digest still due (stays dismissed!)
  const pass2 = reconcileInAppInbox({
    items: dismissedDigest.items,
    dismissedKeys: dismissedDigest.dismissedKeys,
    dueItems: [
      {
        ...initialDue[1],
        body: '1,200 steps left to hit your 10,000 goal today.',
      },
      initialDue[2],
    ] as InAppNotification[],
    nowMs: day1Ms + 60_000,
    todayKey: '2026-05-10' as DateKey,
  });

  assert.equal(pass2.items.length, 1);
  assert.equal(pass2.items[0].id, 'step_check_in:2026-05-10');
  assert.equal(pass2.items[0].read, true);
  assert.match(pass2.items[0].body, /1,200 steps left/);
  assert.equal(pass2.addedItems.length, 0);

  // Next day: prior-day autoResolve item expires cleanly, while non-autoResolve stays
  const withAnnouncement = appendInAppNotification({
    items: pass2.items,
    dismissedKeys: pass2.dismissedKeys,
    notification: {
      id: 'push:update-1',
      dedupeKey: 'push:update-1',
      kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
      title: 'Food catalog updated',
      body: '1,200 new foods added.',
      channelId: NOTIFICATION_CHANNEL_IDS.ANNOUNCEMENTS,
      autoResolve: false,
      dateKey: '2026-05-10',
      extra: { route: NOTIFICATION_ROUTES.OPEN_HOME },
    },
    nowMs: day1Ms + 120_000,
  });

  const day2Ms = new Date(2026, 4, 11, 8, 0, 0, 0).getTime();
  const passDay2 = reconcileInAppInbox({
    items: withAnnouncement.items,
    dismissedKeys: withAnnouncement.dismissedKeys,
    dueItems: [],
    nowMs: day2Ms,
    todayKey: '2026-05-11' as DateKey,
  });

  assert.equal(passDay2.items.length, 1);
  assert.equal(passDay2.items[0].id, 'push:update-1');
});

test('inbox reducers handle markAllRead, clearAll tombstones, TTL pruning, removal by kind, and item cap', () => {
  const nowMs = Date.now();
  let items: InAppNotification[] = [];
  for (let i = 0; i < MAX_IN_APP_NOTIFICATIONS + 10; i += 1) {
    const res = appendInAppNotification({
      items,
      dismissedKeys: [],
      notification: {
        id: `item-${i}`,
        dedupeKey: `item-${i}`,
        kind:
          i === 0
            ? IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT
            : IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
        title: `Title ${i}`,
        body: `Body ${i}`,
        createdAt: nowMs + i * 1000,
      },
      nowMs: nowMs + i * 1000,
    });
    items = res.items;
  }

  assert.equal(items.length, MAX_IN_APP_NOTIFICATIONS);
  assert.equal(countUnreadInAppNotifications(items), MAX_IN_APP_NOTIFICATIONS);

  const allRead = markAllInAppItemsRead(items);
  assert.equal(allRead.changed, true);
  assert.equal(countUnreadInAppNotifications(allRead.items), 0);

  const cleared = clearAllInAppItems({
    items: allRead.items,
    dismissedKeys: [
      {
        key: 'ancient-key',
        dismissedAt: nowMs - (DISMISSED_IN_APP_KEY_TTL_DAYS + 2) * 86_400_000,
      },
    ],
    nowMs,
  });
  assert.equal(cleared.items.length, 0);
  assert.ok(!cleared.dismissedKeys.some((k) => k.key === 'ancient-key'));
  assert.ok(cleared.dismissedKeys.length > 0);

  const normalized = normalizePersistedInAppInbox(
    {
      items: [
        {
          id: 'a',
          dedupeKey: 'a',
          title: 'Hello',
          body: 'World',
          kind: IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT,
        },
        { id: 'bad', title: '', body: '' },
      ],
      dismissedKeys: cleared.dismissedKeys,
    },
    nowMs
  );
  assert.equal(normalized.items.length, 1);

  const removed = removeInAppItemsByKinds(normalized.items, [
    IN_APP_NOTIFICATION_KINDS.LIVE_HR_FORGOT,
  ]);
  assert.equal(removed.items.length, 0);
  assert.equal(removed.changed, true);
});
