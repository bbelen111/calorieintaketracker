import { formatDateKeyLocal, getTodayDateKey } from '../utils/data/dateKeys.ts';
import type { DateKey } from '../types/primitives.ts';

interface ClockState {
  installed: boolean;
  mode: 'offset' | 'frozen';
  offsetMs: number;
  frozenAtMs: number;
}

export interface DevClockState {
  installed: boolean;
  mode: ClockState['mode'] | 'real';
  offsetMs: number;
  frozenAtMs: number;
  nowMs: number;
  realMs: number;
  dateKey: DateKey;
  timeLabel: string;
  isMocked: boolean;
}

type ClockListener = (snapshot: DevClockState) => void;

/**
 * Session-only time machine: replaces global `Date` with a shim that shifts
 * (offset) or pins (frozen) "now". Only `Date.now()` and no-arg `new Date()`
 * are affected; timers keep running on real time. Reloading the page resets
 * everything, by design.
 */

const RealDate = Date;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const state: ClockState = {
  installed: false,
  mode: 'offset', // 'offset' | 'frozen'
  offsetMs: 0,
  frozenAtMs: 0,
};

const listeners = new Set<ClockListener>();

const realNow = () => RealDate.now();

const devNow = () => {
  if (!state.installed) return realNow();
  return state.mode === 'frozen'
    ? state.frozenAtMs
    : realNow() + state.offsetMs;
};

const notify = () => {
  const snapshot = getDevClockState();
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // ignore listener failures
    }
  });
};

function MockDate(...args: unknown[]) {
  if (!new.target) {
    return new RealDate(devNow()).toString();
  }
  if (args.length === 0) {
    return Reflect.construct(RealDate, [devNow()], new.target);
  }
  return Reflect.construct(RealDate, args, new.target);
}
MockDate.prototype = RealDate.prototype;
MockDate.now = () => devNow();
MockDate.parse = RealDate.parse;
MockDate.UTC = RealDate.UTC;

const installShim = () => {
  if (state.installed) return;
  globalThis.Date = MockDate as unknown as DateConstructor;
  state.installed = true;
};

const uninstallShim = () => {
  if (!state.installed) return;
  globalThis.Date = RealDate;
  state.installed = false;
  state.mode = 'offset';
  state.offsetMs = 0;
  state.frozenAtMs = 0;
};

const formatTimeLabel = (epochMs: number) => {
  const date = new RealDate(epochMs);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const getDevClockState = (): DevClockState => {
  const nowMs = devNow();
  return {
    installed: state.installed,
    mode: state.installed ? state.mode : 'real',
    offsetMs: state.installed && state.mode === 'offset' ? state.offsetMs : 0,
    frozenAtMs:
      state.installed && state.mode === 'frozen' ? state.frozenAtMs : 0,
    nowMs,
    realMs: realNow(),
    dateKey: formatDateKeyLocal(new RealDate(nowMs)) ?? getTodayDateKey(),
    timeLabel: formatTimeLabel(nowMs),
    isMocked: state.installed,
  };
};

export const subscribeDevClock = (listener: ClockListener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const shiftDevClockDays = (days: number) => {
  const numeric = Number(days);
  if (!Number.isFinite(numeric) || numeric === 0) return;
  const deltaMs = Math.round(numeric * DAY_MS);
  installShim();
  if (state.mode === 'frozen') {
    state.frozenAtMs += deltaMs;
  } else {
    state.offsetMs += deltaMs;
  }
  notify();
};

export const freezeDevClock = (atMs = devNow()) => {
  const frozen = Number.isFinite(Number(atMs)) ? Number(atMs) : devNow();
  state.mode = 'frozen';
  state.frozenAtMs = frozen;
  if (!state.installed) {
    state.offsetMs = frozen - realNow();
  }
  installShim();
  notify();
};

export const resumeDevClock = () => {
  if (!state.installed) return;
  if (state.mode === 'frozen') {
    state.offsetMs = state.frozenAtMs - realNow();
    state.mode = 'offset';
    notify();
  }
};

export const jumpDevClockToDateKey = (dateKey: unknown) => {
  const key = String(dateKey ?? '').trim();
  if (!DATE_KEY_PATTERN.test(key)) return false;
  const [year, month, day] = key.split('-').map(Number);
  const realDate = new RealDate(realNow());
  const currentDevDate = new RealDate(devNow());
  const target = new RealDate(
    year,
    month - 1,
    day,
    currentDevDate.getHours(),
    currentDevDate.getMinutes(),
    currentDevDate.getSeconds(),
    currentDevDate.getMilliseconds()
  );
  if (
    Number.isNaN(target.getTime()) ||
    target.getFullYear() !== year ||
    target.getMonth() !== month - 1 ||
    target.getDate() !== day
  ) {
    return false;
  }
  state.mode = 'offset';
  state.offsetMs = target.getTime() - realNow();
  state.frozenAtMs = 0;
  installShim();
  // Keep `realDate` referenced for clarity of the wall-clock origin.
  void realDate;
  notify();
  return true;
};

export const resetDevClock = () => {
  uninstallShim();
  notify();
};
