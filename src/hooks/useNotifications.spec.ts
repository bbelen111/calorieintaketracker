import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CapacitorMock, PreferencesMock } from '../tests/mocks/capacitor.ts';
import { createDefaultNotificationSettings } from '../constants/notifications/notificationConfig.ts';
import {
  getNotificationState,
  resetNotificationState,
} from '../services/notifications.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { useNotifications } from './useNotifications.ts';
import type { NutritionData } from '../types/food.ts';

const INITIAL_STATE = useEnergyMapStore.getState();

describe('useNotifications', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 4, 10, 21, 30));
    CapacitorMock.isNativePlatform.mockReturnValue(false);
    await PreferencesMock.clear();
    await resetNotificationState();
    useEnergyMapStore.setState({
      ...INITIAL_STATE,
      isLoaded: true,
      userData: {
        ...INITIAL_STATE.userData,
        notifications: {
          ...createDefaultNotificationSettings(),
          enabled: true,
        },
        nutritionData: {
          '2026-05-10': { lunch: [{ id: 'l1', name: 'Salad', calories: 500 }] },
        } as NutritionData,
      },
    });
  });

  afterEach(async () => {
    await resetNotificationState();
    useEnergyMapStore.setState(INITIAL_STATE);
    vi.useRealTimers();
  });

  it("keeps the evening reminder on today's target, also when only the target changes", async () => {
    const eveningBody = () =>
      getNotificationState().inAppNotifications.find(
        (item) => item.kind === 'evening_ledger'
      )?.body;

    // Live steps move the target without touching the store.
    const { rerender, unmount } = renderHook(useNotifications, {
      initialProps: { isLoaded: true, todayCalorieTarget: 2000 },
    });
    await waitFor(() =>
      expect(eveningBody()).toContain('1,500 kcal remaining vs target')
    );

    rerender({ isLoaded: true, todayCalorieTarget: 2200 });
    await waitFor(
      () => expect(eveningBody()).toContain('1,700 kcal remaining vs target'),
      { timeout: 3000 }
    );
    unmount();
  });
});
