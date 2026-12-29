import { useState } from 'react';
import { Bell, Send } from 'lucide-react';
import { useEnergyMapStore } from '../../store/useEnergyMapStore.ts';
import {
  clearAllInAppNotifications,
  markAllInAppNotificationsRead,
  pushInAppNotification,
  sendTestNotification,
  useNotificationState,
} from '../../services/notifications.ts';
import {
  IN_APP_NOTIFICATION_KINDS,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_ROUTES,
} from '../../constants/notifications/notificationConfig.ts';
import { getTodayDateKey } from '../../utils/data/dateKeys.ts';
import { DevButton, DevCard, DevFeedback, DevStat } from '../ui.tsx';
import { getErrorMessage } from '../../utils/formatting/errorMessage.ts';
import { isRecord } from '../../utils/data/typedObject.ts';
import type { DevFeedbackMessage } from '../ui.tsx';

interface SimulatedNotification {
  showBanner: boolean;
  kind: string;
  title: string;
  body: string;
}

const pushSimulated = async ({
  showBanner,
  kind,
  title,
  body,
}: SimulatedNotification) => {
  const nowMs = Date.now();
  const id = `dev:${kind}:${nowMs}:${Math.random().toString(36).slice(2, 7)}`;
  return pushInAppNotification(
    {
      id,
      dedupeKey: id,
      kind,
      title,
      body,
      channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      createdAt: nowMs,
      autoResolve: false,
      dateKey: getTodayDateKey(),
      extra: { route: NOTIFICATION_ROUTES.OPEN_HOME },
    },
    { showBanner, markRead: false, allowIfDismissed: true, nowMs }
  );
};

export const NotificationsPanel = () => {
  const notifState = useNotificationState();
  const userData = useEnergyMapStore((state) => state.userData);
  const [feedback, setFeedback] = useState<DevFeedbackMessage | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const inAppSettings = userData.notifications?.inApp ?? {};
  const inboxCount = notifState?.inAppNotifications?.length ?? 0;
  const unreadCount = notifState?.unreadCount ?? 0;

  const run = async <Result,>(
    key: string,
    action: () => Promise<Result>,
    successText: string | ((result: Result) => string)
  ) => {
    setBusy(key);
    setFeedback(null);
    try {
      const result = await action();
      // Some actions report `{ ok, error }`, others nothing.
      const report: Record<string, unknown> = isRecord(result) ? result : {};
      setFeedback({
        tone: report.ok === false ? 'error' : 'ok',
        text:
          typeof successText === 'function'
            ? successText(result)
            : getErrorMessage(report.error, successText),
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: getErrorMessage(error, String(error)),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleResetHints = () => {
    try {
      const store = useEnergyMapStore.getState();
      store.handleUserDataChange('hasSeenSwipeHint', false);
      store.handleUserDataChange('hasSeenMacroHint', false);
      store.handleUserDataChange('hasSeenPinHint', false);
      store.handleUserDataChange('hasSeenTypePinHint', false);
      store.handleUserDataChange('hasSeenCalorieMapPinHint', false);
      store.handleUserDataChange('cardHintsSeen', {});
      setFeedback({
        tone: 'ok',
        text: 'Hint flags cleared (swipe, macro, pin, card hints).',
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        text: getErrorMessage(error, String(error)),
      });
    }
  };

  return (
    <div className="space-y-4">
      <DevCard
        title="In-app notification center state"
        description="Live notification service state (inbox and banner)."
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <DevStat label="Inbox items" value={inboxCount} />
          <DevStat label="Unread" value={unreadCount} tone="blue" />
          <DevStat
            label="Active banner"
            value={
              notifState?.activeBanner ? notifState.activeBanner.title : 'none'
            }
          />
          <DevStat
            label="In-app enabled / banners"
            value={`${inAppSettings.enabled !== false} / ${inAppSettings.bannersEnabled !== false}`}
          />
        </div>
        <p className="text-[11px] leading-relaxed text-muted">
          Banners require In-app notifications and Show live banners to be on in
          Notifications settings. Inbox-only pushes always land when in-app
          notifications are enabled.
        </p>
      </DevCard>

      <DevCard
        title="Simulate notifications"
        description="Trigger the existing test/inbox APIs without waiting for a schedule window."
      >
        <div className="flex flex-wrap gap-2">
          <DevButton
            variant="primary"
            busy={busy === 'test'}
            onClick={() =>
              run('test', sendTestNotification, (result) => {
                if (!result?.ok)
                  return result?.error ?? 'Test notification failed.';
                if (result.mode === 'native') {
                  return 'Test notification sent — system tray + in-app inbox.';
                }
                if (result.mode === 'in_app') {
                  return 'Test notification added to in-app inbox.';
                }
                return 'Preview test notification added to in-app inbox.';
              })
            }
          >
            <Send size={14} aria-hidden="true" />
            Send test notification
          </DevButton>
          <DevButton
            variant="secondary"
            busy={busy === 'banner'}
            onClick={() =>
              run(
                'banner',
                () =>
                  pushSimulated({
                    showBanner: true,
                    kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
                    title: 'Developer test banner',
                    body: 'Simulated announcement with a live in-app banner (opens Home on tap).',
                  }),
                (inserted) =>
                  inserted
                    ? `Pushed "${inserted.title}" to inbox; banner shown if in-app banners are enabled.`
                    : 'Notification was deduped or ignored.'
              )
            }
          >
            <Bell size={14} aria-hidden="true" />
            Push live banner
          </DevButton>
          <DevButton
            variant="secondary"
            busy={busy === 'inbox'}
            onClick={() =>
              run(
                'inbox',
                () =>
                  pushSimulated({
                    showBanner: false,
                    kind: IN_APP_NOTIFICATION_KINDS.PHASE_MILESTONE,
                    title: 'Developer inbox item',
                    body: 'Inbox-only simulated milestone notification.',
                  }),
                'Pushed an inbox-only notification.'
              )
            }
          >
            Push inbox only
          </DevButton>
        </div>
        <div className="flex flex-wrap gap-2">
          <DevButton
            variant="secondary"
            busy={busy === 'read'}
            onClick={() =>
              run(
                'read',
                markAllInAppNotificationsRead,
                'Marked all in-app notifications read.'
              )
            }
          >
            Mark all read
          </DevButton>
          <DevButton
            variant="danger"
            busy={busy === 'clear'}
            onClick={() =>
              run(
                'clear',
                clearAllInAppNotifications,
                'Cleared all in-app notifications.'
              )
            }
          >
            Clear inbox
          </DevButton>
        </div>
        <DevFeedback feedback={feedback} />
      </DevCard>

      <DevCard
        title="Hints & onboarding flags"
        description="Re-show one-time hints across the app (persisted profile flags)."
      >
        <DevButton variant="secondary" onClick={handleResetHints}>
          Reset hint flags (swipe, macro, pin)
        </DevButton>
      </DevCard>
    </div>
  );
};
