import { keysOf } from '../utils/data/typedObject.ts';

/**
 * In-app diagnostics ring buffer: runtime errors, console errors, store
 * updates, and developer actions. Session-only, never persisted.
 */

export interface DevEvent {
  id: number;
  at: number;
  kind: string;
  message: string;
  meta: unknown;
}

const MAX_EVENTS = 200;

const events: DevEvent[] = [];
let eventCounter = 0;
let startedAtMs = Date.now();
const counts = {
  errors: 0,
  rejections: 0,
  storeUpdates: 0,
  saveFailures: 0,
};
const listeners = new Set<() => void>();

const notify = () => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
};

export const logDevEvent = (
  kind: string,
  message: unknown,
  meta: unknown = null
) => {
  eventCounter += 1;
  const entry = {
    id: eventCounter,
    at: Date.now(),
    kind: String(kind || 'event'),
    message: String(message ?? '').slice(0, 1000),
    meta,
  };
  events.unshift(entry);
  if (events.length > MAX_EVENTS) {
    events.length = MAX_EVENTS;
  }
  notify();
  return entry;
};

export const recordDevStoreUpdate = () => {
  counts.storeUpdates += 1;
};

export const recordDevError = (
  kind: string,
  message: unknown,
  meta: unknown = null
) => {
  if (kind === 'rejection') {
    counts.rejections += 1;
  } else {
    counts.errors += 1;
  }
  logDevEvent(kind, message, meta);
};

export const recordDevSaveFailure = (message: string) => {
  counts.saveFailures += 1;
  logDevEvent('save', message || 'Persistence save failed');
};

export const resetDevDiagnostics = () => {
  events.length = 0;
  eventCounter = 0;
  startedAtMs = Date.now();
  keysOf(counts).forEach((key) => {
    counts[key] = 0;
  });
  notify();
};

export const getDevDiagnosticsState = () => ({
  startedAtMs,
  counts: { ...counts },
  events: events.slice(0, 100),
});

export const subscribeDevDiagnostics = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
