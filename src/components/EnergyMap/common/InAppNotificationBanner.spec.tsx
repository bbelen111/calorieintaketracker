import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IN_APP_BANNER_DURATION_MS,
  IN_APP_NOTIFICATION_KINDS,
  NOTIFICATION_CHANNEL_IDS,
  NOTIFICATION_ROUTES,
  createDefaultNotificationSettings,
} from '../../../constants/notifications/notificationConfig';
import { PreferencesMock } from '../../../tests/mocks/capacitor';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import {
  getNotificationState,
  pushInAppNotification,
  resetNotificationState,
} from '../../../services/notifications';
import { InAppNotificationBanner } from './InAppNotificationBanner';

describe('InAppNotificationBanner', () => {
  beforeEach(async () => {
    await resetNotificationState();
    await PreferencesMock.clear();
    useEnergyMapStore.setState(useEnergyMapStore.getInitialState());
    useEnergyMapStore.getState().handleUserDataChange('notifications', {
      ...createDefaultNotificationSettings(),
      enabled: true,
    });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await resetNotificationState();
  });

  it('renders a live banner, marks read and navigates on tap', async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();

    render(<InAppNotificationBanner onAction={onAction} />);
    expect(
      screen.queryByRole('region', { name: 'Notification alert' })
    ).toBeNull();

    await act(async () => {
      await pushInAppNotification({
        id: 'at_smart_unlock',
        dedupeKey: 'at_smart_unlock',
        kind: IN_APP_NOTIFICATION_KINDS.AT_SMART_UNLOCK,
        title: 'Smart Adaptive Thermogenesis unlocked',
        body: 'Enough data collected to enable Smart mode.',
        channelId: NOTIFICATION_CHANNEL_IDS.INSIGHTS,
        extra: {
          route: NOTIFICATION_ROUTES.OPEN_SETTINGS_PAGE,
          page: 'adjustments',
        },
      });
    });

    expect(
      screen.getByText('Smart Adaptive Thermogenesis unlocked')
    ).toBeInTheDocument();
    expect(getNotificationState().unreadCount).toBe(1);

    await user.click(
      screen.getByRole('button', {
        name: /Smart Adaptive Thermogenesis unlocked/,
      })
    );

    expect(onAction).toHaveBeenCalledWith({
      route: NOTIFICATION_ROUTES.OPEN_SETTINGS_PAGE,
      page: 'adjustments',
    });
    expect(getNotificationState().activeBanner).toBeNull();
    expect(getNotificationState().unreadCount).toBe(0);
  });

  it('dismisses the banner via close button without marking the inbox item read', async () => {
    const user = userEvent.setup();
    render(<InAppNotificationBanner onAction={vi.fn()} />);

    await act(async () => {
      await pushInAppNotification({
        id: 'push:catalog-1',
        dedupeKey: 'push:catalog-1',
        kind: IN_APP_NOTIFICATION_KINDS.ANNOUNCEMENT,
        title: 'Food catalog updated',
        body: 'New verified foods available.',
        channelId: NOTIFICATION_CHANNEL_IDS.ANNOUNCEMENTS,
      });
    });

    await user.click(
      screen.getByRole('button', { name: 'Dismiss notification banner' })
    );

    expect(getNotificationState().activeBanner).toBeNull();
    // Still unread in the bell inbox
    expect(getNotificationState().unreadCount).toBe(1);
  });

  it('auto-dismisses after the banner duration and pauses while hovered', async () => {
    vi.useFakeTimers();
    render(<InAppNotificationBanner onAction={vi.fn()} />);

    await act(async () => {
      await pushInAppNotification({
        id: 'test:1',
        dedupeKey: 'test:1',
        kind: IN_APP_NOTIFICATION_KINDS.TEST,
        title: 'Test banner',
        body: 'Verifying auto dismiss.',
        channelId: NOTIFICATION_CHANNEL_IDS.REMINDERS,
      });
    });

    const region = screen.getByRole('region', { name: 'Notification alert' });
    expect(region).toHaveClass('backdrop-blur-2xl', 'backdrop-saturate-150');
    expect(region).not.toHaveClass('overflow-hidden');
    const progressBar = screen.getByTestId('notification-banner-progress');
    expect(progressBar).toHaveStyle({ animationPlayState: 'running' });

    fireEvent.mouseEnter(region);
    expect(progressBar).toHaveStyle({ animationPlayState: 'paused' });

    act(() => {
      vi.advanceTimersByTime(IN_APP_BANNER_DURATION_MS + 1000);
    });
    expect(getNotificationState().activeBanner).not.toBeNull();

    fireEvent.mouseLeave(region);
    expect(progressBar).toHaveStyle({ animationPlayState: 'running' });

    act(() => {
      vi.advanceTimersByTime(IN_APP_BANNER_DURATION_MS);
    });
    expect(getNotificationState().activeBanner).toBeNull();
  });
});
