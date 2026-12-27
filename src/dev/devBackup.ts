/**
 * One-slot in-memory backup for destructive Developer actions. Lives only for
 * the current app session and never touches `userData` or exports. Survives
 * closing/reopening the Developer settings page (module scope), resets on
 * reload.
 */

import { cloneJson } from '../utils/data/typedObject.ts';
import type { UserData } from '../types/userData.ts';

export interface DevBackup {
  data: UserData;
  label: string;
  timestamp: number;
}

let currentBackup: DevBackup | null = null;
const listeners = new Set<() => void>();

const clone = <T>(value: T): T => {
  if (value === undefined) return undefined as T;
  try {
    if (typeof globalThis.structuredClone === 'function') {
      return globalThis.structuredClone(value);
    }
  } catch {
    // Fall through to JSON clone for unusual values.
  }
  try {
    return cloneJson(value);
  } catch {
    return value;
  }
};

const notify = () => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Listener failures must never break a dev action.
    }
  });
};

export const getDevBackup = () => currentBackup;

export const saveDevBackup = (
  userData: UserData | null | undefined,
  label = 'Dev change'
) => {
  if (!userData || typeof userData !== 'object') return null;
  currentBackup = {
    data: clone(userData),
    label: String(label || 'Dev change'),
    timestamp: Date.now(),
  };
  notify();
  return currentBackup;
};

export const clearDevBackup = () => {
  if (!currentBackup) return;
  currentBackup = null;
  notify();
};

/**
 * Put back a previously captured backup (or clear the slot with `null`).
 * Used when a dev apply fails: the failed attempt must not consume an undo
 * slot that was saved by an earlier, successful operation.
 */
export const restoreDevBackup = (backup: DevBackup | null) => {
  currentBackup =
    backup && typeof backup === 'object' && backup.data ? backup : null;
  notify();
  return currentBackup;
};

export const subscribeDevBackup = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
