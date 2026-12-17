/**
 * In-app diagnostics ring buffer: runtime errors, console errors, store
 * updates, and developer actions. Session-only, never persisted.
 */

const MAX_EVENTS = 200;

const events = [];
let eventCounter = 0;
let startedAtMs = Date.now();
const counts = {
  errors: 0,
  rejections: 0,
  storeUpdates: 0,
  saveFailures: 0,
};
const listeners = new Set();

const notify = () => {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
};

export const logDevEvent = (kind, message, meta = null) => {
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

export const recordDevError = (kind, message, meta = null) => {
  if (kind === 'rejection') {
    counts.rejections += 1;
  } else {
    counts.errors += 1;
  }
  logDevEvent(kind, message, meta);
};

export const recordDevSaveFailure = (message) => {
  counts.saveFailures += 1;
  logDevEvent('save', message || 'Persistence save failed');
};

export const resetDevDiagnostics = () => {
  events.length = 0;
  eventCounter = 0;
  startedAtMs = Date.now();
  Object.keys(counts).forEach((key) => {
    counts[key] = 0;
  });
  notify();
};

export const getDevDiagnosticsState = () => ({
  startedAtMs,
  counts: { ...counts },
  events: events.slice(0, 100),
});

export const subscribeDevDiagnostics = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
