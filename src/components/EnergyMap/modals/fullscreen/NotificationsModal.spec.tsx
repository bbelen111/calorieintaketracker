import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IN_APP_NOTIFICATION_KINDS,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_ROUTES,
  createDefaultNotificationSettings,
} from '../../../../constants/notifications/notificationConfig';
import { PreferencesMock } from '../../../../tests/mocks/capacitor';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import {
  getNotificationState,
  pushInAppNotification,
  resetNotificationState,
} from '../../../../services/notifications';
import {
  NotificationsModal,
  OVERLAY_PREVIEW_LIMIT,
} from './NotificationsModal';

describe('NotificationsModal (overlay-first with fullscreen expansion)', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T06:00:00'));
    await resetNotificationState();
    await PreferencesMock.clear();
    useEnergyMapStore.setState(useEnergyMapStore.getInitialState());
  });

  afterEach(async () => {
    await resetNotificationState();
    vi.useRealTimers();
  });

  it('opens first as a compact overlay, shows an actionable off state, and enables in-app notifications in one tap', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();
    const onOpenNotificationSettings = vi.fn();

    render(
      <NotificationsModal
        isOpen
        isClosing={false}
        userData={{
          notifications: {
            ...createDefaultNotificationSettings(),
            enabled: false,
          },
        }}
        onClose={vi.fn()}
        onFieldChange={onFieldChange}
        onOpenNotificationSettings={onOpenNotificationSettings}
        onNotificationAction={vi.fn()}
      />
    );

    expect(screen.getByTestId('notifications-overlay')).toBeInTheDocument();
    expect(screen.queryByTestId('notifications-fullscreen')).toBeNull();
    expect(screen.getByText('Notifications are off')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Enable in-app notifications' })
    );

    expect(onFieldChange).toHaveBeenCalledWith(
      'notifications',
      expect.objectContaining({
        enabled: true,
        deviceEnabled: false,
        inApp: expect.objectContaining({ enabled: true }),
      })
    );

    await user.click(
      screen.getByRole('button', { name: 'Open notification settings' })
    );
    expect(onOpenNotificationSettings).toHaveBeenCalledTimes(1);
  });

  it('shows the paused state in the overlay when master is on but in-app inbox is disabled', async () => {
    const user = userEvent.setup();
    const onFieldChange = vi.fn();

    render(
      <NotificationsModal
        isOpen
        isClosing={false}
        userData={{
          notifications: {
            ...createDefaultNotificationSettings(),
            enabled: true,
            inApp: { enabled: false, bannersEnabled: false },
          },
        }}
        onClose={vi.fn()}
        onFieldChange={onFieldChange}
        onOpenNotificationSettings={vi.fn()}
        onNotificationAction={vi.fn()}
      />
    );

    expect(screen.getByTestId('notifications-overlay')).toBeInTheDocument();
    expect(screen.getByText('In-app inbox is paused')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Turn on in-app inbox' })
    );
    expect(onFieldChange).toHaveBeenCalledWith(
      'notifications',
      expect.objectContaining({
        enabled: true,
        inApp: expect.objectContaining({ enabled: true }),
      })
    );
  });

  it('previews the latest notifications in the overlay and expands to fullscreen when there are many notifications', async () => {
    const user = userEvent.setup();
    const enabledNotifications = {
      ...createDefaultNotificationSettings(),
      enabled: true,
    };
    useEnergyMapStore
      .getState()
      .handleUserDataChange('notifications', enabledNotifications);

    const nowMs = Date.now();
    const totalCount = OVERLAY_PREVIEW_LIMIT + 2;

    await act(async () => {
      for (let i = 1; i <= totalCount; i += 1) {
        await pushInAppNotification(
          {
            id: `alert-${i}`,
            dedupeKey: `alert-${i}`,
            kind: IN_APP_NOTIFICATION_KINDS.TEST,
            title: `Alert ${i}`,
            body: `Notification body ${i}`,
            createdAt: nowMs - (totalCount - i) * 60_000,
          },
          { showBanner: false, nowMs }
        );
      }
    });

    render(
      <NotificationsModal
        isOpen
        isClosing={false}
        userData={{ notifications: enabledNotifications }}
        onClose={vi.fn()}
        onFieldChange={vi.fn()}
        onOpenNotificationSettings={vi.fn()}
        onNotificationAction={vi.fn()}
      />
    );

    // Overlay uses the top-right popover animation + Android WebView-safe glass
    // (blur on unclipped `.modal-content`, rounding + clip on inner child) and caps preview at 4.
    const overlay = screen.getByTestId('notifications-overlay');
    expect(overlay).toBeInTheDocument();
    expect(overlay).toHaveClass('overflow-hidden', 'rounded-3xl');
    const modalContent = overlay.closest('.modal-content');
    expect(modalContent).toHaveClass(
      'modal-content-popover',
      'backdrop-blur-2xl',
      'backdrop-saturate-150',
      'overflow-visible'
    );
    expect(modalContent).not.toHaveClass('overflow-hidden', 'overflow-y-auto');
    expect(screen.getByText(`Alert ${totalCount}`)).toBeInTheDocument();
    expect(screen.queryByText('Alert 1')).toBeNull();

    const viewAllButton = screen.getByRole('button', {
      name: `View all ${totalCount} notifications`,
    });
    await user.click(viewAllButton);

    // Expanded into fullscreen Notification Center with expand transition class.
    const fullscreenHeader = screen.getByTestId('notifications-fullscreen');
    expect(fullscreenHeader).toBeInTheDocument();
    expect(fullscreenHeader.closest('.modal-content')).toHaveClass(
      'modal-content-fullscreen'
    );
    expect(fullscreenHeader.parentElement).toHaveClass('notif-expand-enter');
    expect(screen.queryByTestId('notifications-overlay')).toBeNull();
    expect(screen.getByText('Alert 1')).toBeInTheDocument();
    expect(screen.getByText(`Alert ${totalCount}`)).toBeInTheDocument();
  });

  it('groups Today and Earlier notifications in fullscreen, filters unread, routes on tap, dismisses, and clears all', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onNotificationAction = vi.fn();
    const enabledNotifications = {
      ...createDefaultNotificationSettings(),
      enabled: true,
    };
    useEnergyMapStore
      .getState()
      .handleUserDataChange('notifications', enabledNotifications);

    const nowMs = Date.now();
    const yesterdayDate = new Date(nowMs - 86_400_000 * 2);
    const yesterdayKey = `${yesterdayDate.getFullYear()}-${String(
      yesterdayDate.getMonth() + 1
    ).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

    await act(async () => {
      await pushInAppNotification(
        {
          id: 'morning_weigh_in:today',
          dedupeKey: 'morning_weigh_in:today',
          kind: IN_APP_NOTIFICATION_KINDS.MORNING_WEIGH_IN,
          title: 'Morning weigh-in',
          body: 'Log your morning weight.',
          channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
          createdAt: nowMs - 300_000,
          extra: { route: NOTIFICATION_ROUTES.OPEN_WEIGHT_ENTRY },
        },
        { showBanner: false, nowMs }
      );
      await pushInAppNotification(
        {
          id: 'push:release-1',
          dedupeKey: 'push:release-1',
          kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
          title: 'Food catalog updated',
          body: 'Added 500 new foods.',
          channelId: NOTIFICATION_CHANNEL_IDS.ANNOUNCEMENTS,
          createdAt: yesterdayDate.getTime(),
          dateKey: yesterdayKey,
          extra: { route: NOTIFICATION_ROUTES.OPEN_HOME },
        },
        { showBanner: false, markRead: true, nowMs }
      );
    });

    render(
      <NotificationsModal
        isOpen
        isClosing={false}
        userData={{ notifications: enabledNotifications }}
        onClose={onClose}
        onFieldChange={vi.fn()}
        onOpenNotificationSettings={vi.fn()}
        onNotificationAction={onNotificationAction}
      />
    );

    // Starts in overlay; expand to fullscreen to inspect grouped history & filters.
    await user.click(screen.getByRole('button', { name: 'View all' }));
    expect(screen.getByTestId('notifications-fullscreen')).toBeInTheDocument();

    expect(screen.getByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Earlier')).toBeInTheDocument();
    expect(screen.getByText('1 new')).toBeInTheDocument();

    // Filter to Unread -> hides read "Food catalog updated"
    await user.click(screen.getByRole('button', { name: 'Unread (1)' }));
    expect(screen.getByText('Morning weigh-in')).toBeInTheDocument();
    expect(screen.queryByText('Food catalog updated')).toBeNull();

    // Switch back to All
    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Food catalog updated')).toBeInTheDocument();

    // Tapping an unread item marks it read, closes modal, and deep-links
    await user.click(screen.getByRole('button', { name: /^Morning weigh-in/ }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onNotificationAction).toHaveBeenCalledWith({
      route: NOTIFICATION_ROUTES.OPEN_WEIGHT_ENTRY,
    });
    expect(getNotificationState().unreadCount).toBe(0);

    // Dismiss individual item (waits for smooth exit animation)
    await user.click(
      screen.getByRole('button', { name: 'Dismiss Food catalog updated' })
    );
    await waitFor(() =>
      expect(screen.queryByText('Food catalog updated')).toBeNull()
    );

    // Clear all remaining items -> returns to caught-up empty state
    await user.click(
      screen.getByRole('button', { name: 'Clear all notifications' })
    );
    expect(await screen.findByText(/all caught up/i)).toBeInTheDocument();
  });

  it('marks all notifications read directly from the overlay header action', async () => {
    const user = userEvent.setup();
    const enabledNotifications = {
      ...createDefaultNotificationSettings(),
      enabled: true,
    };
    useEnergyMapStore
      .getState()
      .handleUserDataChange('notifications', enabledNotifications);

    await act(async () => {
      await pushInAppNotification(
        {
          id: 'a',
          dedupeKey: 'a',
          kind: IN_APP_NOTIFICATION_KINDS.TEST,
          title: 'Alert A',
          body: 'Body A',
        },
        { showBanner: false }
      );
      await pushInAppNotification(
        {
          id: 'b',
          dedupeKey: 'b',
          kind: IN_APP_NOTIFICATION_KINDS.TEST,
          title: 'Alert B',
          body: 'Body B',
        },
        { showBanner: false }
      );
    });

    render(
      <NotificationsModal
        isOpen
        isClosing={false}
        userData={{ notifications: enabledNotifications }}
        onClose={vi.fn()}
        onFieldChange={vi.fn()}
        onOpenNotificationSettings={vi.fn()}
        onNotificationAction={vi.fn()}
      />
    );

    expect(screen.getByTestId('notifications-overlay')).toBeInTheDocument();
    expect(getNotificationState().unreadCount).toBe(2);
    await user.click(
      screen.getByRole('button', { name: 'Mark all notifications as read' })
    );
    expect(getNotificationState().unreadCount).toBe(0);
  });

  it('smoothly transitions to the caught-up empty state and removes the footer when dismissing the last notification in the overlay', async () => {
    const user = userEvent.setup();
    const enabledNotifications = {
      ...createDefaultNotificationSettings(),
      enabled: true,
    };
    useEnergyMapStore
      .getState()
      .handleUserDataChange('notifications', enabledNotifications);

    await act(async () => {
      await pushInAppNotification(
        {
          id: 'last-one',
          dedupeKey: 'last-one',
          kind: IN_APP_NOTIFICATION_KINDS.TEST,
          title: 'Final alert',
          body: 'Only one item remaining.',
        },
        { showBanner: false }
      );
    });

    render(
      <NotificationsModal
        isOpen
        isClosing={false}
        userData={{ notifications: enabledNotifications }}
        onClose={vi.fn()}
        onFieldChange={vi.fn()}
        onOpenNotificationSettings={vi.fn()}
        onNotificationAction={vi.fn()}
      />
    );

    expect(screen.getByText('Final alert')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Clear all notifications' })
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Dismiss Final alert' })
    );

    expect(await screen.findByText(/all caught up/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Clear all notifications' })
      ).toBeNull()
    );
    expect(screen.queryByRole('button', { name: 'View all' })).toBeNull();
  });
});
