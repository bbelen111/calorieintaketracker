import { useSyncExternalStore } from 'react';
import {
  FOOD_LOG_TOAST_DURATION_MS,
  mergeFoodLogToast,
} from '../utils/food/foodLogToast.ts';
import type { FoodLogEvent, FoodLogToast } from '../utils/food/foodLogToast.ts';
import type { UnitFormatter } from '../utils/units/unitFormatter.ts';

interface ShowFoodLogToastOptions {
  now?: number;
  durationMs?: number;
  todayKey?: string;
  units?: UnitFormatter;
}

export interface InfoToast {
  id: string;
  tone: 'success';
  title: string;
  detail?: string;
  updatedAt: number;
}

export type AppToast = FoodLogToast | InfoToast;

let activeToast: AppToast | null = null;
let dismissTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
let toastSequence = 0;
const listeners: Set<() => void> = new Set();

const notifyListeners = () => {
  listeners.forEach((listener) => listener());
};

const nextToastId = () => {
  toastSequence += 1;
  return `toast-${toastSequence}`;
};

const clearDismissTimer = () => {
  if (dismissTimer != null) {
    globalThis.clearTimeout(dismissTimer);
    dismissTimer = null;
  }
};

const scheduleDismiss = (durationMs: number) => {
  clearDismissTimer();
  if (!(durationMs > 0)) {
    return;
  }
  dismissTimer = globalThis.setTimeout(() => {
    dismissTimer = null;
    if (activeToast !== null) {
      activeToast = null;
      notifyListeners();
    }
  }, durationMs);
};

export const getToastState = (): AppToast | null => activeToast;

export const subscribeToast = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getServerSnapshot = () => null;

export const useToastState = () =>
  useSyncExternalStore(subscribeToast, getToastState, getServerSnapshot);

/**
 * Shows a pure-info confirmation toast (e.g. target change) and resets the
 * auto-dismiss timer, replacing any currently visible toast.
 */
export const showToast = (
  toast: { title: string; detail?: string; tone?: 'success' },
  options: Pick<ShowFoodLogToastOptions, 'now' | 'durationMs'> = {}
): InfoToast => {
  const now = options.now ?? Date.now();
  const durationMs = options.durationMs ?? FOOD_LOG_TOAST_DURATION_MS;
  const next: InfoToast = {
    id: nextToastId(),
    tone: toast.tone ?? 'success',
    title: toast.title,
    detail: toast.detail,
    updatedAt: now,
  };

  activeToast = next;
  scheduleDismiss(durationMs);
  notifyListeners();
  return next;
};

/**
 * Shows or coalesces a food-logging toast and resets its auto-dismiss timer.
 */
export const showFoodLogToast = (
  event: FoodLogEvent | null | undefined,
  options: ShowFoodLogToastOptions = {}
): FoodLogToast => {
  const now = options.now ?? Date.now();
  const durationMs = options.durationMs ?? FOOD_LOG_TOAST_DURATION_MS;
  const previousFoodToast =
    activeToast && 'action' in activeToast ? activeToast : null;
  const next = mergeFoodLogToast(previousFoodToast, event, {
    ...options,
    now,
    durationMs,
    nextId: nextToastId(),
  });

  activeToast = next;
  scheduleDismiss(durationMs);
  notifyListeners();
  return next;
};

/**
 * Clears active toast state and timers (used between tests).
 */
export const resetToastState = () => {
  clearDismissTimer();
  toastSequence = 0;
  if (activeToast !== null) {
    activeToast = null;
    notifyListeners();
  }
};
