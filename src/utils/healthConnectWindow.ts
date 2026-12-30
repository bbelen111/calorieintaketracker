import { formatDateKeyLocal } from './data/dateKeys.ts';
import type { DateKey, Untrusted } from '../types/primitives.ts';

/** ISO timestamps, as the health plugin takes them. */
export interface ReadWindow {
  startDate: string;
  endDate: string;
}

export interface QuantitySample {
  value: number | string;
  count: number | string;
  sourceId: string;
  sourceName: string;
}
export interface QuantitySamples {
  samples?: Untrusted<QuantitySample>[] | null;
}

const MS_PER_MILLISECOND = 1;
const MS_PER_SECOND = 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const getStartOfLocalDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);

export const buildHealthConnectStepReadWindow = (
  referenceDate: Date | string | number = new Date()
): ReadWindow | null => {
  const resolvedReferenceDate =
    referenceDate instanceof Date ? referenceDate : new Date(referenceDate);

  if (Number.isNaN(resolvedReferenceDate.getTime())) {
    return null;
  }

  const startDate = new Date(
    getStartOfLocalDay(resolvedReferenceDate).getTime() + MS_PER_SECOND
  );
  let endDate = new Date(resolvedReferenceDate.getTime());

  if (endDate.getTime() <= startDate.getTime()) {
    endDate = new Date(startDate.getTime() + MS_PER_MILLISECOND);
  }

  return {
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
  };
};

export const buildHealthConnectFallbackReadWindow = (
  referenceDate: Date | string | number = new Date()
): ReadWindow | null => {
  const resolvedReferenceDate =
    referenceDate instanceof Date ? referenceDate : new Date(referenceDate);

  if (Number.isNaN(resolvedReferenceDate.getTime())) {
    return null;
  }

  const endDate = new Date(resolvedReferenceDate.getTime());
  const startDate = new Date(endDate.getTime() - MS_PER_DAY);

  if (endDate.getTime() <= startDate.getTime()) {
    return null;
  }

  return {
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
  };
};

/**
 * `[local 00:00, next local 00:00)` for a `YYYY-MM-DD` day, clipped to `now`
 * for today. Built from the calendar date (not "start + 24 h"), so a DST day
 * is correctly 23 or 25 hours long. Heart-rate reads query ONE local day per
 * call for exactly this reason: a multi-day `bucket: 'day'` aggregate is a
 * fixed 24 h duration on Android and drifts an hour across a DST change.
 *
 * Returns `null` for an invalid key or a day that has not started yet.
 */
export const buildLocalDayReadWindow = (
  dateKey: unknown,
  now: Date | number = new Date()
): ReadWindow | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey ?? '').trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const start = new Date(year, month, day, 0, 0, 0, 0);
  if (
    start.getFullYear() !== year ||
    start.getMonth() !== month ||
    start.getDate() !== day
  ) {
    return null;
  }
  const nextStart = new Date(year, month, day + 1, 0, 0, 0, 0);
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  if (!Number.isFinite(nowMs) || nowMs <= start.getTime()) {
    return null;
  }
  const end = new Date(Math.min(nextStart.getTime(), nowMs));
  return { startDate: start.toISOString(), endDate: end.toISOString() };
};

/** Days one aggregate read of past data covers. */
export const HISTORY_WINDOW_DAYS = 30;

/**
 * Covers the local days from `firstDay` to `now` with read windows, newest
 * first. Past data is aggregated in day buckets, which are a fixed 24 h on
 * Android, so a window never spans a clock change: the 23 or 25 hour day gets a
 * window of its own. (One read per day, as the live sync does, would exhaust
 * Health Connect's read quota within a year of history.)
 */
export const buildHistoryWindows = (
  firstDay: Date | number,
  now: Date | number = new Date()
): ReadWindow[] => {
  const end = new Date(now);
  const first = getStartOfLocalDay(new Date(firstDay));
  const windows: { start: Date; end: Date; days: number; isPlain: boolean }[] =
    [];
  for (
    let day = getStartOfLocalDay(end);
    day >= first;
    day = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1)
  ) {
    const nextDay = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate() + 1
    );
    const isPlain = day.getTimezoneOffset() === nextDay.getTimezoneOffset();
    const current = windows.at(-1);
    if (current?.isPlain && isPlain && current.days < HISTORY_WINDOW_DAYS) {
      current.start = day;
      current.days += 1;
    } else {
      windows.push({
        start: day,
        end: nextDay < end ? nextDay : end,
        days: 1,
        isPlain,
      });
    }
  }
  return windows
    .filter((window) => window.end > window.start)
    .map((window) => ({
      startDate: window.start.toISOString(),
      endDate: window.end.toISOString(),
    }));
};

/** Local `YYYY-MM-DD` of an ISO timestamp / Date / epoch ms (null if invalid). */
export const toLocalDateKey = (
  value: Date | string | number | null | undefined
): DateKey | null => {
  if (value == null) {
    return null;
  }
  return formatDateKeyLocal(value instanceof Date ? value : new Date(value));
};

/**
 * Aggregate Health Connect / HealthKit quantity samples by source, picking the
 * single source with the highest total so overlapping apps (e.g. Samsung Health
 * + Google Fit, or iPhone + Apple Watch) are never double-counted.
 */
export const aggregateQuantityBySourceDetailed = (
  result: QuantitySamples | null | undefined
): {
  total: number;
  sourceKey: string | null;
  bySource: Record<string, number>;
  hasSamples: boolean;
} => {
  if (!result?.samples || !Array.isArray(result.samples)) {
    return { total: 0, sourceKey: null, bySource: {}, hasSamples: false };
  }

  const bySource: Record<string, number> = {};
  let hasSamples = false;

  result.samples.forEach((sample) => {
    const rawValue =
      sample?.value !== undefined && sample?.value !== null
        ? Number(sample.value)
        : Number(sample?.count);
    if (!Number.isFinite(rawValue) || rawValue < 0) {
      return;
    }

    hasSamples = true;
    const sourceKey = String(
      sample?.sourceId || sample?.sourceName || 'unknown'
    );
    bySource[sourceKey] = (bySource[sourceKey] || 0) + rawValue;
  });

  let bestSourceKey: string | null = null;
  let bestTotal = 0;
  Object.entries(bySource).forEach(([sourceKey, total]) => {
    if (bestSourceKey === null || total > bestTotal) {
      bestSourceKey = sourceKey;
      bestTotal = total;
    }
  });

  return {
    total: bestTotal,
    sourceKey: bestSourceKey,
    bySource,
    hasSamples,
  };
};

/**
 * Resolve a quantity total (e.g. distance or flights climbed), preferring the
 * same recording source that won for steps so watch steps are not paired with
 * phone-only distance when watch distance exists. Returns `null` when no
 * samples are present.
 */
export const resolveQuantityForPreferredSource = (
  result: QuantitySamples | null | undefined,
  preferredSourceKey: string | null = null
): number | null => {
  const { total, bySource, hasSamples } =
    aggregateQuantityBySourceDetailed(result);
  if (!hasSamples) {
    return null;
  }

  if (
    preferredSourceKey &&
    Number.isFinite(bySource[preferredSourceKey]) &&
    bySource[preferredSourceKey] > 0
  ) {
    return bySource[preferredSourceKey];
  }

  return total;
};
