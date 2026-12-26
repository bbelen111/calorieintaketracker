import { normalizeDateKey } from './weight.ts';
import { buildBezierPaths } from '../visuals/bezierPath.js';
import {
  calculateTrapezoidalWindowAverage,
  MAX_TREND_FALLBACK_SPAN_DAYS,
} from './weight.ts';
import { getTodayDateKey } from '../data/dateKeys.ts';
import { getTrendLabelThresholds } from '../../constants/goals/goalDefinitions.ts';
import type { SparklineOptions } from './weight.ts';
import type {
  BodyFatEntry,
  MetricTrend,
  MonthGroup,
} from '../../types/measurements.ts';
import type { Untrusted } from '../../types/primitives.ts';

const MS_PER_DAY = 86_400_000;

export const MIN_BODY_FAT_PERCENT = 2;
export const MAX_BODY_FAT_PERCENT = 60;

export const clampBodyFat = (value: unknown): number | null => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  const clamped = Math.min(
    Math.max(numeric, MIN_BODY_FAT_PERCENT),
    MAX_BODY_FAT_PERCENT
  );
  const rounded = Math.round(clamped * 10) / 10;
  return rounded;
};

export const formatBodyFat = (value: unknown): string | null => {
  const numeric = clampBodyFat(value);
  if (numeric == null) {
    return null;
  }
  return Number.isInteger(numeric) ? numeric.toFixed(0) : numeric.toFixed(1);
};

export const sortBodyFatEntries = (entries: unknown): BodyFatEntry[] => {
  if (!Array.isArray(entries)) {
    return [];
  }

  return (entries as Untrusted<BodyFatEntry>[])
    .map((entry) => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }

      const date = normalizeDateKey(entry.date);
      const bodyFat = clampBodyFat(entry.bodyFat);

      if (!date || bodyFat == null) {
        return null;
      }

      return { date, bodyFat };
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
};

const getDateFromKey = (dateKey: unknown): Date | null => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized) {
    return null;
  }

  const date = new Date(`${normalized}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
};

// Label edges are sized from the goal table's body-fat bands (Lean Bulk is
// 0.08-0.15 %/wk), not the weight numbers this used to reuse.
const TREND_LABEL_THRESHOLDS = getTrendLabelThresholds('bodyFat');

const resolveTrendLabel = (weeklyRate: number): string => {
  const { stable, gradual, moderate, aggressive } = TREND_LABEL_THRESHOLDS;
  const absRate = Math.abs(weeklyRate);

  if (absRate < stable) {
    return 'Stable';
  }

  if (weeklyRate < 0) {
    if (weeklyRate <= -aggressive) return 'Severe body fat loss';
    if (weeklyRate <= -moderate) return 'Aggressive body fat loss';
    if (weeklyRate <= -gradual) return 'Moderate body fat loss';
    return 'Gradual body fat loss';
  }

  if (weeklyRate >= aggressive) return 'Severe body fat gain';
  if (weeklyRate >= moderate) return 'Aggressive body fat gain';
  if (weeklyRate >= gradual) return 'Moderate body fat gain';
  return 'Gradual body fat gain';
};

export const calculateBodyFatTrend = (
  entries: unknown,
  windowDays = 30
): MetricTrend<BodyFatEntry> => {
  const sorted = sortBodyFatEntries(entries);
  if (sorted.length < 2) {
    return {
      label: sorted.length ? 'Need more data' : 'No data yet',
      delta: 0,
      weeklyRate: 0,
      direction: 'flat',
      sampleRange: sorted,
      isStaleFallback: false,
    };
  }

  const latest = sorted[sorted.length - 1];
  const latestDate = getDateFromKey(latest.date);
  if (!latestDate) {
    return {
      label: 'No data yet',
      delta: 0,
      weeklyRate: 0,
      direction: 'flat',
      sampleRange: sorted.slice(-2),
      isStaleFallback: false,
    };
  }

  const windowStartTime = latestDate.getTime() - windowDays * MS_PER_DAY;
  const windowEntries = sorted.filter((entry) => {
    const date = getDateFromKey(entry.date);
    if (!date) {
      return false;
    }
    return date.getTime() >= windowStartTime;
  });

  // Fallback to the last two entries only when they are close enough in time
  // to describe a meaningful recent trend; otherwise the data is stale.
  let sample: BodyFatEntry[] | null =
    windowEntries.length >= 2 ? windowEntries : null;
  let staleFallback = false;
  if (!sample) {
    const fallbackSample = sorted.slice(-2);
    const fallbackFirst = getDateFromKey(fallbackSample[0].date);
    const fallbackLast = getDateFromKey(fallbackSample[1].date);
    const fallbackSpanDays =
      fallbackFirst && fallbackLast
        ? Math.round(
            (fallbackLast.getTime() - fallbackFirst.getTime()) / MS_PER_DAY
          )
        : null;
    if (
      Number.isFinite(fallbackSpanDays) &&
      fallbackSpanDays <= MAX_TREND_FALLBACK_SPAN_DAYS
    ) {
      sample = fallbackSample;
    } else {
      staleFallback = true;
    }
  }

  if (staleFallback) {
    return {
      label: 'Need more data',
      delta: 0,
      weeklyRate: 0,
      direction: 'flat',
      sampleRange: sorted,
      isStaleFallback: true,
    };
  }

  const first = sample![0];
  const firstDate = getDateFromKey(first.date);
  const final = sample![sample!.length - 1];
  const finalDate = getDateFromKey(final.date);

  if (!firstDate || !finalDate) {
    return {
      label: 'No data yet',
      delta: 0,
      weeklyRate: 0,
      direction: 'flat',
      sampleRange: sample!,
      isStaleFallback: false,
    };
  }

  const dayCount = Math.max(
    Math.round((finalDate.getTime() - firstDate.getTime()) / MS_PER_DAY),
    1
  );
  const delta = final.bodyFat - first.bodyFat;
  const weeklyRate = (delta / dayCount) * 7;
  const direction = delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down';
  const label = resolveTrendLabel(weeklyRate);

  return {
    label,
    delta,
    weeklyRate,
    direction,
    sampleRange: sample!,
    isStaleFallback: false,
  };
};

export const createBodyFatSparklinePoints = (
  entries: unknown,
  { width = 100, height = 32, padding = 4, limit = 8 }: SparklineOptions = {}
) => {
  const sorted = sortBodyFatEntries(entries);
  const recent = sorted.slice(-limit);
  if (!recent.length) {
    return {
      points: '',
      areaPath: '',
      min: null,
      max: null,
      range: 0,
      values: [],
    };
  }

  const values = recent.map((entry) => entry.bodyFat);
  const min = Math.min(...values);
  const max = Math.max(...values);
  let range = max - min;

  const minVisibleRange = 2;
  let effectiveMin = min;
  let effectiveMax = max;

  if (range < minVisibleRange) {
    const midpoint = (min + max) / 2;
    effectiveMin = midpoint - minVisibleRange / 2;
    effectiveMax = midpoint + minVisibleRange / 2;
    range = minVisibleRange;
  }

  const usableWidth = Math.max(width - padding * 2, 1);
  const usableHeight = Math.max(height - padding * 2, 1);
  const step = recent.length === 1 ? 0 : usableWidth / (recent.length - 1);
  const baselineY = height - padding;

  const coordinates = recent.map((entry, index) => {
    const x = padding + step * index;
    const normalized = (entry.bodyFat - effectiveMin) / range;
    const y = padding + (1 - normalized) * usableHeight;
    return { x, y, bodyFat: entry.bodyFat };
  });

  // Build smooth bezier paths for the sparkline
  const { pathData, areaData } = buildBezierPaths(coordinates, {
    chartWidth: width,
    chartHeight: baselineY,
  });

  return {
    pathData,
    areaPath: areaData,
    min,
    max,
    range: max - min,
    effectiveMin,
    effectiveMax,
    coordinates,
    values: recent,
  };
};

/**
 * Calculate the average body fat over the last N calendar days, anchored to
 * today (or an explicit `endDateKey`). Uses a trapezoidal (time-weighted)
 * integral across the exact N-day window: values are linearly interpolated
 * between measurements and held flat at the window edges.
 * @param {Array} entries - Body fat entries (sorted internally)
 * @param {number} n - Number of calendar days in the window
 * @param {string|null} [endDateKey=null] - Optional `YYYY-MM-DD` window end; defaults to today
 * @returns {number|null} Trapezoidal window average, or null when the window holds no data
 */
export const calculateNDayBodyFatAverage = (
  entries: unknown,
  n: number,
  endDateKey: string | null = null
): number | null => {
  const sorted = sortBodyFatEntries(entries);
  if (!sorted.length) return null;

  const anchorKey = normalizeDateKey(endDateKey) ?? getTodayDateKey();
  return calculateTrapezoidalWindowAverage(sorted, n, anchorKey, 'bodyFat');
};

/**
 * Group body fat entries by calendar month and compute monthly averages.
 * @param {Array} entries - Sorted body fat entries
 * @returns {Array<{ key: string, label: string, year: number, month: number, avg: number, entries: Array }>}
 */
export const groupBodyFatEntriesByMonth = (
  entries: unknown
): MonthGroup<BodyFatEntry>[] => {
  const sorted = sortBodyFatEntries(entries);
  if (!sorted.length) return [];

  const monthMap: Map<string, MonthGroup<BodyFatEntry>> = new Map();

  sorted.forEach((entry) => {
    const key = entry.date.slice(0, 7); // 'YYYY-MM'
    if (!monthMap.has(key)) {
      const d = new Date(`${entry.date}T00:00:00Z`);
      monthMap.set(key, {
        key,
        label: d.toLocaleDateString('en-US', {
          month: 'short',
          timeZone: 'UTC',
        }),
        year: d.getUTCFullYear(),
        month: d.getUTCMonth(),
        entries: [],
        avg: 0,
      });
    }
    monthMap.get(key)!.entries.push(entry);
  });

  const groups = Array.from(monthMap.values());
  groups.forEach((g) => {
    const sum = g.entries.reduce((acc, e) => acc + e.bodyFat, 0);
    g.avg = Math.round((sum / g.entries.length) * 10) / 10;
  });

  return groups;
};
