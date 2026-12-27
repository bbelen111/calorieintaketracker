import { buildBezierPaths } from '../visuals/bezierPath.ts';
import { getTodayDateKey, getWindowDateKeys } from '../data/dateKeys.ts';
import { getTrendLabelThresholds } from '../../constants/goals/goalDefinitions.ts';
import type {
  MetricTrend,
  MonthGroup,
  WeightEntry,
} from '../../types/measurements.ts';
import type { DateKey, Untrusted } from '../../types/primitives.ts';

/** An entry of any tracked metric, read through the name of its value field. */
export type DatedEntry<Field extends string> = { date: string } & {
  [K in Field]?: unknown;
};

export interface SparklineOptions {
  width?: number;
  height?: number;
  padding?: number;
  limit?: number;
}

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

/** Format an epoch-ms timestamp as a UTC `YYYY-MM-DD` key. */
const formatDateFromMs = (ms: number): string =>
  new Date(ms).toISOString().slice(0, 10);

export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 210;

/**
 * Decimals a stored weight keeps. Two, so a weight entered in pounds reads back
 * as the same pounds; kg displays still show one.
 */
const STORED_WEIGHT_FACTOR = 100;

const roundToPrecision = (value: number, precision: number): number => {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
};

/** Max day span allowed when falling back to the last two entries for trend. */
export const MAX_TREND_FALLBACK_SPAN_DAYS = 14;

export const clampWeight = (value: unknown): number | null => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return null;
  }
  const clamped = Math.min(Math.max(numeric, MIN_WEIGHT_KG), MAX_WEIGHT_KG);
  return Math.round(clamped * STORED_WEIGHT_FACTOR) / STORED_WEIGHT_FACTOR;
};

export const normalizeDateKey = (value: unknown): DateKey | null => {
  if (value == null) {
    return null;
  }

  const stringValue = typeof value === 'string' ? value : String(value);
  const trimmed = stringValue.trim();
  if (!DATE_KEY_REGEX.test(trimmed)) {
    return null;
  }

  return trimmed as DateKey;
};

export const sortWeightEntries = (entries: unknown): WeightEntry[] => {
  if (!Array.isArray(entries)) {
    return [];
  }

  return (entries as Untrusted<WeightEntry>[])
    .map((entry) => {
      if (!entry || typeof entry !== 'object') {
        return null;
      }

      const date = normalizeDateKey(entry.date);
      const weight = clampWeight(entry.weight);

      if (!date || weight == null) {
        return null;
      }

      return { date, weight };
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
};

const getDateFromKey = (dateKey: unknown): Date | null => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized) {
    return null;
  }

  // Always parse as UTC midnight to avoid DST/timezone issues
  const date = new Date(`${normalized}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
};

export const formatWeight = (value: unknown): string | null => {
  const numeric = clampWeight(value);
  if (numeric == null) {
    return null;
  }
  const shown = roundToPrecision(numeric, 1);
  return Number.isInteger(shown) ? shown.toFixed(0) : shown.toFixed(1);
};

export const formatDateLabel = (
  dateKey: unknown,
  options?: Intl.DateTimeFormatOptions
): string => {
  const date = getDateFromKey(dateKey);
  if (!date) {
    return '';
  }

  const formatter = new Intl.DateTimeFormat(undefined, {
    timeZone: 'UTC',
    ...(options ?? {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
  });

  return formatter.format(date);
};

// Label edges come from the goal table (`getTrendLabelThresholds`).
const TREND_LABEL_THRESHOLDS = getTrendLabelThresholds('weight');

const resolveTrendLabel = (weeklyRate: number): string => {
  const { stable, gradual, moderate, aggressive } = TREND_LABEL_THRESHOLDS;
  const absRate = Math.abs(weeklyRate);

  if (absRate < stable) {
    return 'Stable';
  }

  if (weeklyRate < 0) {
    if (weeklyRate <= -aggressive) return 'Severe weight loss';
    if (weeklyRate <= -moderate) return 'Aggressive weight loss';
    if (weeklyRate <= -gradual) return 'Moderate weight loss';
    return 'Gradual weight loss';
  }

  if (weeklyRate >= aggressive) return 'Severe weight gain';
  if (weeklyRate >= moderate) return 'Aggressive weight gain';
  if (weeklyRate >= gradual) return 'Moderate weight gain';
  return 'Gradual weight gain';
};

export const calculateWeightTrend = (
  entries: unknown,
  windowDays = 30
): MetricTrend<WeightEntry> => {
  const sorted = sortWeightEntries(entries);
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
  let sample: WeightEntry[] | null =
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
    };
  }

  const dayCount = Math.max(
    Math.round((finalDate.getTime() - firstDate.getTime()) / MS_PER_DAY),
    1
  );
  const delta = final.weight - first.weight;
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

export const createSparklinePoints = (
  entries: unknown,
  { width = 100, height = 32, padding = 4, limit = 8 }: SparklineOptions = {}
) => {
  const sorted = sortWeightEntries(entries);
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

  const weights = recent.map((entry) => entry.weight);
  const min = Math.min(...weights);
  const max = Math.max(...weights);
  let range = max - min;

  // For stable weight (small or zero range), create a visible range
  // This ensures the graph is still drawn with some visual variation
  const minVisibleRange = 2; // kg - minimum range to show on the graph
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

  // Calculate baseline Y position (bottom of the chart)
  const baselineY = height - padding;

  const coordinates = recent.map((entry, index) => {
    const x = padding + step * index;
    const normalized = (entry.weight - effectiveMin) / range;
    const y = padding + (1 - normalized) * usableHeight;
    return { x, y, weight: entry.weight };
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

export const getTotalWeightChange = (entries: unknown): number => {
  const sorted = sortWeightEntries(entries);
  if (sorted.length < 2) {
    return 0;
  }
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  return last.weight - first.weight;
};

// ---------------------------------------------------------------------------
// Entry deltas (tracker selection-card detail)
// ---------------------------------------------------------------------------

/**
 * Previous tracked sample relative to `dateKey`, for the tracker selection
 * cards' "vs prev" delta. Generic over `valueField` (the same convention
 * `calculateTrapezoidalWindowAverage` uses) so weight and body fat share one
 * implementation instead of drifting apart.
 *
 * Returns `null` whenever an honest comparison is impossible: no earlier
 * sample, `dateKey` absent from the list, or a non-finite value on either side.
 *
 * @param {Array<{ date: string }>} sortedEntries - Entries sorted ascending by date key
 * @param {string} dateKey - `YYYY-MM-DD` of the selected sample
 * @param {string} valueField - Numeric field to compare ('weight' | 'bodyFat')
 * @param {number} [precision=1] - Decimals kept on the delta
 * @returns {{ currentValue: number, previousValue: number, previousDate: string, delta: number, spanDays: number }|null}
 */
export const getPreviousEntryDelta = <Field extends string>(
  sortedEntries: readonly DatedEntry<Field>[] | null | undefined,
  dateKey: unknown,
  valueField: Field,
  precision = 1
) => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized || !Array.isArray(sortedEntries)) {
    return null;
  }

  const index = sortedEntries.findIndex((entry) => entry?.date === normalized);
  if (index <= 0) {
    return null;
  }

  const current = sortedEntries[index];
  const previous = sortedEntries[index - 1];
  const currentValue = Number(current?.[valueField]);
  const previousValue = Number(previous?.[valueField]);
  if (!Number.isFinite(currentValue) || !Number.isFinite(previousValue)) {
    return null;
  }

  const currentTime = new Date(`${normalized}T00:00:00Z`).getTime();
  const previousTime = new Date(`${previous.date}T00:00:00Z`).getTime();
  const spanDays = Math.round((currentTime - previousTime) / MS_PER_DAY);

  return {
    currentValue,
    previousValue,
    previousDate: previous.date,
    delta: roundToPrecision(currentValue - previousValue, precision),
    spanDays,
  };
};

/**
 * How far one reading sits from its own n-day trend: the sample at `dateKey`
 * minus the trapezoidal n-day average ending on that same day. Answers "is this
 * reading high or low for me right now?" without extrapolating a rate out of a
 * single day's noise.
 *
 * Returns `null` when the window holds fewer than two distinct samples: with a
 * single sample the flat-hold makes the average identical to the value, so the
 * deviation would be a vacuous `0.0`.
 *
 * @param {Array<{ date: string }>} sortedEntries - Entries sorted ascending by date key
 * @param {string} dateKey - `YYYY-MM-DD` sample to compare (window end)
 * @param {number} n - Window size in days
 * @param {string} valueField - Numeric field ('weight' | 'bodyFat')
 * @param {number} [precision=1] - Decimals kept on the average and deviation
 * @returns {number|null} Signed deviation in the field's unit, or null
 */
export const getWindowAverageDeviation = <Field extends string>(
  sortedEntries: readonly DatedEntry<Field>[] | null | undefined,
  dateKey: unknown,
  n: number,
  valueField: Field,
  precision = 1
): number | null => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized || !Array.isArray(sortedEntries)) {
    return null;
  }

  const entry = sortedEntries.find((item) => item?.date === normalized);
  const value = Number(entry?.[valueField]);
  if (!Number.isFinite(value)) {
    return null;
  }

  const windowKeys = getWindowDateKeys(normalized, n);
  if (!windowKeys.length) {
    return null;
  }

  const windowStart = windowKeys[0];
  const distinctSamples = new Set(
    sortedEntries
      .filter(
        (item) =>
          item?.date >= windowStart &&
          item.date <= normalized &&
          Number.isFinite(Number(item[valueField]))
      )
      .map((item) => item.date)
  );
  if (distinctSamples.size < 2) {
    return null;
  }

  const average = calculateTrapezoidalWindowAverage(
    sortedEntries,
    n,
    normalized,
    valueField,
    precision
  );
  if (average == null) {
    return null;
  }

  return roundToPrecision(value - average, precision);
};

/**
 * Format a signed change for the tracker cards, e.g. `+0.4 kg`, `-0.4%`,
 * `0.0 kg`. Same sign language as `formatWeeklyRate`, always one decimal so a
 * row of delta chips aligns. Returns `''` for non-finite input so callers can
 * render nothing rather than a fake zero.
 *
 * @param {number} value - Signed delta
 * @param {string} [unit=''] - Unit label, appended after `separator`
 * @param {string} [separator=' '] - Separator before the unit ('' for `%`)
 */
export const formatSignedDelta = (
  value: unknown,
  unit = '',
  separator = ' '
): string => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return '';
  }

  const sign = numeric > 0 ? '+' : numeric < 0 ? '-' : '';
  const magnitude = Math.abs(numeric).toFixed(1);
  return `${sign}${magnitude}${unit ? `${separator}${unit}` : ''}`;
};

/**
 * Calculate the average weight over the last N calendar days, anchored to
 * today (or an explicit `endDateKey`). Uses a trapezoidal (time-weighted)
 * integral across the exact N-day window: values are linearly interpolated
 * between weigh-ins and held flat at the window edges.
 * @param {Array} entries - Weight entries (sorted internally)
 * @param {number} n - Number of calendar days in the window
 * @param {string|null} [endDateKey=null] - Optional `YYYY-MM-DD` window end; defaults to today
 * @param {number} [precision=1] - Decimals kept on the average
 * @returns {number|null} Trapezoidal window average, or null when the window holds no data
 */
export const calculateNDayWeightAverage = (
  entries: unknown,
  n: number,
  endDateKey: string | null = null,
  precision = 1
): number | null => {
  const sorted = sortWeightEntries(entries);
  if (!sorted.length) return null;

  const anchorKey = normalizeDateKey(endDateKey) ?? getTodayDateKey();
  return calculateTrapezoidalWindowAverage(
    sorted,
    n,
    anchorKey,
    'weight',
    precision
  );
};

/**
 * Trapezoidal time-weighted average of `{date, [valueField]}` samples across
 * an exact n-day UTC window ending at `anchorKey`. Returns null when no
 * sample falls inside the window.
 * @param {Array<{ date: string }>} sortedEntries - Entries sorted ascending by date key
 * @param {number} n - Window size in days
 * @param {string} anchorKey - `YYYY-MM-DD` window end
 * @param {string} valueField - Numeric field to average ('weight' | 'bodyFat')
 * @param {number} [precision=1] - Decimals kept on the average
 * @returns {number|null}
 */
export const calculateTrapezoidalWindowAverage = <Field extends string>(
  sortedEntries: readonly DatedEntry<Field>[],
  n: number,
  anchorKey: string,
  valueField: Field,
  precision = 1
): number | null => {
  const windowKeys = getWindowDateKeys(anchorKey, n);
  if (!windowKeys.length) return null;

  const windowStart = windowKeys[0];
  const windowEnd = windowKeys[windowKeys.length - 1];
  const windowEntries = sortedEntries.filter(
    (entry) =>
      entry.date >= windowStart &&
      entry.date <= windowEnd &&
      Number.isFinite(Number(entry[valueField]))
  );
  if (!windowEntries.length) return null;

  // Sample polyline across the full window; hold edge values flat so the
  // integral always spans exactly n days when any data exists. The right
  // boundary is the midnight AFTER windowEnd so n inclusive day keys map to
  // exactly n integrated days.
  const windowEndTime = new Date(`${windowEnd}T00:00:00Z`).getTime();
  const windowEndExclusive = formatDateFromMs(windowEndTime + MS_PER_DAY);
  const points: { date: string; value: number }[] = [
    { date: windowStart, value: Number(windowEntries[0][valueField]) },
  ];
  for (const entry of windowEntries) {
    if (entry.date > points[points.length - 1].date) {
      points.push({ date: entry.date, value: Number(entry[valueField]) });
    }
  }
  if (windowEndExclusive > points[points.length - 1].date) {
    points.push({
      date: windowEndExclusive,
      value: Number(windowEntries[windowEntries.length - 1][valueField]),
    });
  }

  let integral = 0;
  for (let i = 1; i < points.length; i += 1) {
    const spanDays =
      (new Date(`${points[i].date}T00:00:00Z`).getTime() -
        new Date(`${points[i - 1].date}T00:00:00Z`).getTime()) /
      MS_PER_DAY;
    integral += ((points[i - 1].value + points[i].value) / 2) * spanDays;
  }

  return roundToPrecision(integral / windowKeys.length, precision);
};

/**
 * Group weight entries by calendar month and compute monthly averages.
 * @param {Array} entries - Sorted weight entries
 * @returns {Array<{ key: string, label: string, year: number, month: number, avg: number, entries: Array }>}
 */
export const groupWeightEntriesByMonth = (
  entries: unknown,
  precision = 1
): MonthGroup<WeightEntry>[] => {
  const sorted = sortWeightEntries(entries);
  if (!sorted.length) return [];

  const monthMap: Map<string, MonthGroup<WeightEntry>> = new Map();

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
    const sum = g.entries.reduce((acc, e) => acc + e.weight, 0);
    g.avg = roundToPrecision(sum / g.entries.length, precision);
  });

  return groups;
};
