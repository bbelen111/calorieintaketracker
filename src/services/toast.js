import { useSyncExternalStore } from 'react';
import {
  FOOD_LOG_TOAST_DURATION_MS,
  mergeFoodLogToast,
} from '../utils/food/foodLogToast.js';

let activeToast = null;
let dismissTimer = null;
let toastSequence = 0;
const listeners = new Set();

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

export const dismissToast = () => {
  clearDismissTimer();
  if (activeToast === null) {
    return;
  }
  activeToast = null;
  notifyListeners();
};

const scheduleDismiss = (durationMs) => {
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

export const getToastState = () => activeToast;

export const subscribeToast = (listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getServerSnapshot = () => null;

export const useToastState = () =>
  useSyncExternalStore(subscribeToast, getToastState, getServerSnapshot);

/**
 * Displays a toast directly, replacing any active toast and resetting the
 * auto-dismiss timer.
 */
export const showToast = (
  toast,
  { durationMs = FOOD_LOG_TOAST_DURATION_MS } = {}
) => {
  if (!toast || typeof toast !== 'object') {
    return null;
  }

  const next = {
    id: toast.id ?? nextToastId(),
    tone: toast.tone ?? 'success',
    ...toast,
  };

  activeToast = next;
  scheduleDismiss(durationMs);
  notifyListeners();
  return next;
};

/**
 * Shows or coalesces a food-logging toast and resets its auto-dismiss timer.
 */
export const showFoodLogToast = (event, options = {}) => {
  const now = options.now ?? Date.now();
  const durationMs = options.durationMs ?? FOOD_LOG_TOAST_DURATION_MS;
  const next = mergeFoodLogToast(activeToast, event, {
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
