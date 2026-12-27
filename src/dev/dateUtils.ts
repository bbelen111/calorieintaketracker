import { formatDateKeyUtc } from '../utils/data/dateKeys.ts';

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Shift a canonical `YYYY-MM-DD` key by whole days using UTC arithmetic. */
export const shiftDateKey = (dateKey: unknown, deltaDays: unknown) => {
  const key = String(dateKey ?? '').trim();
  if (!DATE_KEY_PATTERN.test(key)) return null;
  const date = new Date(`${key}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || formatDateKeyUtc(date) !== key) {
    return null;
  }
  date.setUTCDate(date.getUTCDate() + Math.floor(Number(deltaDays) || 0));
  return formatDateKeyUtc(date);
};

/** Local-midnight epoch ms for a canonical `YYYY-MM-DD` key (null if invalid). */
export const dateKeyToLocalEpochMs = (
  dateKey: unknown,
  hours = 0,
  minutes = 0,
  seconds = 0
) => {
  const key = String(dateKey ?? '').trim();
  if (!DATE_KEY_PATTERN.test(key)) return null;
  const [year, month, day] = key.split('-').map(Number);
  const date = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  if (Number.isNaN(date.getTime())) return null;
  return date.getTime();
};
