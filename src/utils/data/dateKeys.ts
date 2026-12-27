import type { DateKey } from '../../types/primitives.ts';

const pad2 = (value: number): string => String(value).padStart(2, '0');

const isValidDate = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime());

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** The app's only constructor of date keys, besides reading a stored one. */
const buildDateKey = (year: number, month: number, day: number): DateKey =>
  `${year}-${pad2(month + 1)}-${pad2(day)}` as DateKey;

const toLocalKey = (date: Date): DateKey =>
  buildDateKey(date.getFullYear(), date.getMonth(), date.getDate());

/** For a date known to be valid; otherwise use `formatDateKeyUtc`. */
export const toDateKeyUtc = (date: Date): DateKey =>
  buildDateKey(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());

export const formatDateKeyLocal = (date: unknown): DateKey | null =>
  isValidDate(date) ? toLocalKey(date) : null;

export const formatDateKeyUtc = (date: unknown): DateKey | null =>
  isValidDate(date) ? toDateKeyUtc(date) : null;

export const getTodayDateKey = (): DateKey => toLocalKey(new Date());

/** Whether `value` is written as a date key; it may not be a real day. */
export const isDateKey = (value: unknown): value is DateKey =>
  typeof value === 'string' && DATE_KEY_PATTERN.test(value);

/** A stored or typed date key without its surrounding spaces, or `null`. */
export const normalizeDateKey = (value: unknown): DateKey | null => {
  const trimmed = String(value ?? '').trim();
  return isDateKey(trimmed) ? trimmed : null;
};

/** The day `days` later (earlier when negative), or `null` for a bad key. */
export const shiftDateKey = (value: unknown, days: number): DateKey | null => {
  const date = new Date(`${normalizeDateKey(value)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDateKeyUtc(date);
};

/**
 * Build an inclusive list of exactly `n` consecutive UTC date keys ending at
 * `endDateKey` (i.e. `[E-(n-1), ..., E]`). Uses UTC-midnight arithmetic so
 * results are stable across timezones/DST.
 *
 * @param endDateKey Anchor date key (`YYYY-MM-DD`), window end.
 * @param n Window size in days (must be >= 1).
 * @returns Ordered date keys (oldest first), or [] on invalid input.
 */
export const getWindowDateKeys = (
  endDateKey: unknown,
  n: unknown
): DateKey[] => {
  if (typeof endDateKey !== 'string') {
    return [];
  }

  const trimmedKey = endDateKey.trim();
  if (!DATE_KEY_PATTERN.test(trimmedKey)) {
    return [];
  }

  const count = Math.floor(Number(n));
  if (!Number.isFinite(count) || count < 1) {
    return [];
  }

  const endDate = new Date(`${trimmedKey}T00:00:00Z`);
  if (Number.isNaN(endDate.getTime())) {
    return [];
  }

  // Guard against non-canonical keys (e.g. '2026-02-31') that JS may coerce.
  if (formatDateKeyUtc(endDate) !== trimmedKey) {
    return [];
  }

  const keys: DateKey[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const day = new Date(endDate);
    day.setUTCDate(day.getUTCDate() - offset);
    keys.push(toDateKeyUtc(day));
  }
  return keys;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** UTC-midnight time of a canonical `YYYY-MM-DD` key, or `null`. */
const parseCanonicalDateKeyUtc = (value: unknown): number | null => {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!DATE_KEY_PATTERN.test(trimmed)) {
    return null;
  }
  const date = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || formatDateKeyUtc(date) !== trimmed) {
    return null;
  }
  return date.getTime();
};

/**
 * Whole calendar days from `fromKey` to `toKey` (`toKey - fromKey`; negative
 * when `toKey` is earlier). UTC-midnight arithmetic, so DST never adds or
 * drops a day. Returns `null` when either key is not a canonical date key.
 */
export const getDateKeyDayDifference = (
  fromKey: unknown,
  toKey: unknown
): number | null => {
  const from = parseCanonicalDateKeyUtc(fromKey);
  const to = parseCanonicalDateKeyUtc(toKey);
  if (from === null || to === null) {
    return null;
  }
  return Math.round((to - from) / MS_PER_DAY);
};
