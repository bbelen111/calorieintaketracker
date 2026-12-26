import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import {
  getHeartRateSensorState,
  subscribeHeartRateSensor,
} from '../services/heartRateSensor.ts';
import {
  harvestDeliveredNotifications,
  initializeNotifications,
  reconcileNotifications,
  registerNotificationTapHandler,
  setTodayCalorieTarget,
  syncLiveHeartRateGuard,
  syncRemotePushSubscription,
} from '../services/notifications.ts';
import { isNotificationPlatform } from '../services/notificationBridge.ts';
import type { AppState } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import type { NotificationSettings } from '../types/userData.ts';
import type { NotificationExtra } from '../utils/notifications/notificationPlanner.ts';

const RECONCILE_DEBOUNCE_MS = 600;
const IN_APP_TICK_MS = 60_000;

/**
 * Lifecycle driver for the Notification Subsystem (mounted ONCE in
 * `EnergyMapCalculator`, after store hydration).
 *
 * - Initializes channels, permission state, and tap/push listeners on load.
 * - Reconciles scheduled local notifications on debounced store updates
 *   (meals, weight, steps, phases, workouts, notification preferences) and
 *   on app foreground/background transitions.
 * - Hands the service today's calorie target, which only the UI knows.
 * - Syncs Layer 2 remote push registration whenever the announcements opt-in
 *   or master switch changes.
 * - Watches live BLE HR sensor state to arm/clear the recording guard (#12).
 */
export const useNotifications = ({
  isLoaded,
  onAction,
  todayCalorieTarget,
}: {
  isLoaded: boolean;
  onAction?: (extra: NotificationExtra) => void;
  /** Kcal: today's target as the app shows it. */
  todayCalorieTarget?: number | null;
}) => {
  const onActionRef = useRef(onAction);
  const reconcileTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleReconcileRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);

  // Declared before the effect below, so its first reconcile has the target.
  useEffect(() => {
    setTodayCalorieTarget(todayCalorieTarget);
    scheduleReconcileRef.current?.();
  }, [todayCalorieTarget]);

  useEffect(() => {
    if (!isLoaded) {
      return undefined;
    }

    const unregisterTap = registerNotificationTapHandler((extra) => {
      onActionRef.current?.(extra);
    });

    const scheduleReconcile = () => {
      if (reconcileTimerRef.current) {
        clearTimeout(reconcileTimerRef.current);
      }
      reconcileTimerRef.current = setTimeout(() => {
        reconcileTimerRef.current = null;
        const store = useEnergyMapStore.getState();
        if (!store.isLoaded) {
          return;
        }
        reconcileNotifications({
          userData: store.userData,
          derivedState: store,
        }).catch((error) =>
          console.warn('[Notifications] Reconcile failed:', error)
        );
      }, RECONCILE_DEBOUNCE_MS);
    };
    scheduleReconcileRef.current = scheduleReconcile;

    initializeNotifications()
      .then(() => {
        const store = useEnergyMapStore.getState();
        return Promise.all([
          reconcileNotifications({
            userData: store.userData,
            derivedState: store,
          }),
          syncRemotePushSubscription(store.userData?.notifications),
          syncLiveHeartRateGuard(getHeartRateSensorState().recording),
        ]);
      })
      .catch((error) =>
        console.warn('[Notifications] Startup sync failed:', error)
      );

    // Reconcile when relevant userData changes (debounced so rapid food/macro
    // edits coalesce into one OS scheduling diff).
    let lastRemoteKey = '';
    const getRemoteKey = (
      notifications: NotificationSettings | null | undefined
    ) =>
      `${Boolean(notifications?.enabled)}:${Boolean(
        notifications?.remotePush?.announcementsEnabled
      )}`;
    lastRemoteKey = getRemoteKey(
      useEnergyMapStore.getState().userData?.notifications
    );

    const unsubscribeStore = useEnergyMapStore.subscribe(
      (state) => state.userData,
      (nextUserData) => {
        scheduleReconcile();
        const nextRemoteKey = getRemoteKey(nextUserData?.notifications);
        if (nextRemoteKey !== lastRemoteKey) {
          lastRemoteKey = nextRemoteKey;
          syncRemotePushSubscription(nextUserData?.notifications).catch(
            (error) =>
              console.warn('[Notifications] Remote push sync failed:', error)
          );
        }
        syncLiveHeartRateGuard(getHeartRateSensorState().recording).catch(
          () => {}
        );
      }
    );

    // Live BLE HR recording guard (#12).
    const unsubscribeSensor = subscribeHeartRateSensor(() => {
      syncLiveHeartRateGuard(getHeartRateSensorState().recording).catch(
        (error) =>
          console.warn('[Notifications] Live HR guard sync failed:', error)
      );
    });

    // Reconcile on foreground/background transitions (catches midnight rollover,
    // harvests delivered push/local alerts, and keeps pending notifications
    // fresh before the app sleeps).
    let appStateHandle: PluginListenerHandle | null = null;
    let isCancelled = false;
    if (isNotificationPlatform()) {
      App.addListener(
        'appStateChange',
        ({ isActive }: Partial<AppState> = {}) => {
          const store = useEnergyMapStore.getState();
          if (!store.isLoaded) {
            return;
          }
          const tasks: Promise<unknown>[] = [
            reconcileNotifications({
              userData: store.userData,
              derivedState: store,
            }),
            syncLiveHeartRateGuard(getHeartRateSensorState().recording),
          ];
          if (isActive) {
            tasks.push(harvestDeliveredNotifications());
          }
          Promise.all(tasks).catch((error) =>
            console.warn('[Notifications] App-state reconcile failed:', error)
          );
        }
      )
        .then((handle) => {
          if (isCancelled) {
            handle.remove();
          } else {
            appStateHandle = handle;
          }
        })
        .catch(() => {});
    }

    // Periodic foreground check so time-based in-app reminders and live HR
    // forgot-to-stop alerts surface promptly while the app stays open.
    const tickIntervalId = window.setInterval(() => {
      const store = useEnergyMapStore.getState();
      if (!store.isLoaded) {
        return;
      }
      const notifSettings = store.userData?.notifications;
      if (!notifSettings?.enabled || notifSettings?.inApp?.enabled === false) {
        return;
      }
      reconcileNotifications({
        userData: store.userData,
        derivedState: store,
      }).catch((error) =>
        console.warn('[Notifications] Foreground tick reconcile failed:', error)
      );
      syncLiveHeartRateGuard(getHeartRateSensorState().recording).catch(
        () => {}
      );
    }, IN_APP_TICK_MS);

    const handleVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState !== 'visible'
      ) {
        return;
      }
      const store = useEnergyMapStore.getState();
      if (!store.isLoaded) {
        return;
      }
      reconcileNotifications({
        userData: store.userData,
        derivedState: store,
      }).catch(() => {});
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      isCancelled = true;
      scheduleReconcileRef.current = null;
      window.clearInterval(tickIntervalId);
      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange
        );
      }
      if (reconcileTimerRef.current) {
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = null;
      }
      unregisterTap();
      unsubscribeStore();
      unsubscribeSensor();
      appStateHandle?.remove?.();
    };
  }, [isLoaded]);
};
