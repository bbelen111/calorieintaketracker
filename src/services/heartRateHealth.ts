/**
 * Heart-rate reads from the platform health store (`@capgo/capacitor-health`):
 * Health Connect on Android, HealthKit on iOS (read-only on both).
 *
 * Read rules (see docs/agents/heart-rate.md):
 * - Daily data is read ONE local day per call (`buildLocalDayReadWindow`), so
 *   a DST day is never split across two buckets.
 * - Daily avg/min/max come from `queryAggregated` (the platform dedupes
 *   sources), never from summing raw samples.
 * - Resting HR prefers the device's own record; when a device writes none, the
 *   day's resting HR is ESTIMATED (lowest hourly average) and tagged so it is
 *   never trended together with measured readings.
 * - Session HR reads raw samples with `limit: 0` (a session window is bounded)
 *   and summarizes ONE source, time-weighted.
 * - Every read degrades to `null` instead of throwing into the UI.
 */
import { Health } from '@capgo/capacitor-health';
import {
  buildLocalDayReadWindow,
  toLocalDateKey,
} from '../utils/healthConnectWindow.ts';
import {
  computeTimeWeightedHeartRate,
  computeWakingHeartRate,
  estimateRestingHrFromHourly,
  selectPrimaryHeartRateSource,
} from '../utils/calculations/heartRate.ts';
import {
  normalizeDailyHeartRate,
  normalizeRestingHeartRate,
  normalizeVo2Max,
} from '../constants/health/heartRate.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import type {
  AggregatedSample,
  AggregationType,
  HealthDataType,
  HealthSample,
  QueryAggregatedOptions,
  QueryOptions,
  WorkoutEvent,
} from '@capgo/capacitor-health';
import type { HeartRateEntry } from '../types/measurements.ts';
import type { DateKey } from '../types/primitives.ts';
import type { TimeWindow } from '../types/sessions.ts';
import type {
  HeartRateSampleSource,
  HeartRateZoneModel,
  SessionHeartRateSummary,
} from '../utils/calculations/heartRate.ts';
import type { HealthWorkout } from '../utils/sessions/workoutImport.ts';

export type DailyHeartRate = Omit<HeartRateEntry, 'vo2Max' | 'updatedAt'>;

export interface SessionHeartRateRead {
  summary: SessionHeartRateSummary;
  samples: HealthSample[];
  source: Omit<HeartRateSampleSource, 'samples'>;
}

/** Health read types the heart-rate features ask for (read-only). */
export const HEART_RATE_READ_TYPES: readonly HealthDataType[] = Object.freeze([
  'heartRate',
  'restingHeartRate',
  'vo2Max',
  'workouts',
]);

const warn = (message: string, error: unknown) =>
  console.warn(
    `[HeartRate] ${message}:`,
    getErrorMessage(error, String(error))
  );

const toSamples = <Sample>(
  result: { samples?: Sample[] } | null | undefined
): Sample[] => (Array.isArray(result?.samples) ? result.samples : []);

const readAggregated = async (
  options: QueryAggregatedOptions
): Promise<AggregatedSample[] | null> => {
  try {
    return toSamples(await Health.queryAggregated(options));
  } catch (error) {
    warn(`Aggregated ${options.dataType} read failed`, error);
    return null;
  }
};

const readSamples = async (
  options: QueryOptions
): Promise<HealthSample[] | null> => {
  try {
    return toSamples(await Health.readSamples(options));
  } catch (error) {
    warn(`${options.dataType} sample read failed`, error);
    return null;
  }
};

const bucketValue = (bucket: AggregatedSample, key: AggregationType): number =>
  Number(bucket?.values?.[key] ?? (key === 'average' ? bucket?.value : NaN));

/**
 * One local day's heart-rate summary, or `null` when the day has not started or
 * every read failed. `sessionIntervals` are the day's logged sessions, left out
 * of the waking HR.
 */
export const readDailyHeartRate = async (
  dateKey: DateKey,
  options: {
    canReadResting?: boolean;
    now?: Date;
    sessionIntervals?: TimeWindow[];
  } = {}
): Promise<DailyHeartRate | null> => {
  const { canReadResting = true, now = new Date() } = options;
  const window = buildLocalDayReadWindow(dateKey, now);
  if (!window) {
    return null;
  }

  const dayBuckets = await readAggregated({
    dataType: 'heartRate',
    ...window,
    bucket: 'day',
    aggregation: ['average', 'min', 'max'],
  });

  let avgHr = null;
  let minHr = null;
  let maxHr = null;
  if (dayBuckets?.length) {
    // One local-day window normally yields one bucket; if a platform splits
    // it, combine: extremes across buckets, mean of the bucket averages.
    const averages = dayBuckets
      .map((bucket) => bucketValue(bucket, 'average'))
      .filter(Number.isFinite);
    const mins = dayBuckets
      .map((bucket) => bucketValue(bucket, 'min'))
      .filter(Number.isFinite);
    const maxes = dayBuckets
      .map((bucket) => bucketValue(bucket, 'max'))
      .filter(Number.isFinite);
    avgHr = averages.length
      ? normalizeDailyHeartRate(
          averages.reduce((sum, value) => sum + value, 0) / averages.length
        )
      : null;
    minHr = mins.length ? normalizeDailyHeartRate(Math.min(...mins)) : null;
    maxHr = maxes.length ? normalizeDailyHeartRate(Math.max(...maxes)) : null;
  }

  let restingHr = null;
  let restingHrMethod: DailyHeartRate['restingHrMethod'] = null;
  if (canReadResting) {
    const restingSamples = await readSamples({
      dataType: 'restingHeartRate',
      ...window,
      limit: 0,
    });
    const latest = (restingSamples ?? [])
      .filter((sample) => normalizeRestingHeartRate(sample?.value) != null)
      .sort((a, b) =>
        String(a?.endDate ?? a?.startDate).localeCompare(
          String(b?.endDate ?? b?.startDate)
        )
      )
      .pop();
    if (latest) {
      restingHr = normalizeRestingHeartRate(latest.value);
      restingHrMethod = 'device';
    }
  }

  // Hourly averages feed the waking-hours HR (advisory NEAT suggestion) and,
  // when the device wrote no resting record, the estimated resting HR.
  let wakingAvgHr = null;
  if (dayBuckets?.length) {
    const hourly = await readAggregated({
      dataType: 'heartRate',
      ...window,
      bucket: 'hour',
      aggregation: 'average',
    });
    wakingAvgHr = normalizeDailyHeartRate(
      computeWakingHeartRate(hourly ?? [], {
        excludeIntervals: options.sessionIntervals ?? [],
      })
    );
    if (restingHr == null) {
      const estimate = normalizeRestingHeartRate(
        estimateRestingHrFromHourly(hourly ?? [])
      );
      if (estimate != null) {
        restingHr = estimate;
        restingHrMethod = 'estimated';
      }
    }
  }

  if (dayBuckets == null && restingHr == null) {
    return null;
  }

  return {
    date: dateKey,
    avgHr,
    minHr,
    maxHr,
    wakingAvgHr,
    restingHr,
    restingHrMethod,
  };
};

/**
 * VO2 max readings (newest first) between two instants, one per local day.
 */
export const readVo2MaxReadings = async ({
  startDate,
  endDate,
}: Record<'startDate' | 'endDate', Date | string | number>): Promise<
  { date: DateKey; vo2Max: number }[]
> => {
  const samples = await readSamples({
    dataType: 'vo2Max',
    startDate: new Date(startDate).toISOString(),
    endDate: new Date(endDate).toISOString(),
    limit: 60,
    ascending: false,
  });
  const byDate = new Map<DateKey, number>();
  (samples ?? []).forEach((sample) => {
    const date = toLocalDateKey(sample?.startDate ?? sample?.endDate);
    const vo2Max = normalizeVo2Max(sample?.value);
    if (date && vo2Max != null && !byDate.has(date)) {
      byDate.set(date, vo2Max);
    }
  });
  return Array.from(byDate, ([date, vo2Max]) => ({ date, vo2Max }));
};

/**
 * HR summary for a session window from raw wearable samples (one source,
 * time-weighted; see computeTimeWeightedHeartRate).
 * `excludeIntervals` are pauses to leave out.
 */
export const readSessionHeartRate = async ({
  start,
  end,
  preferredSourceId,
  zoneModel,
  excludeIntervals,
}: {
  start: Date | string | number;
  end: Date | string | number;
  preferredSourceId?: string | null;
  zoneModel?: HeartRateZoneModel | null;
  excludeIntervals?: TimeWindow[] | null;
}): Promise<SessionHeartRateRead | null> => {
  const startDate = new Date(start);
  const endDate = new Date(end);
  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    endDate <= startDate
  ) {
    return null;
  }

  const samples = await readSamples({
    dataType: 'heartRate',
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
    limit: 0,
    ascending: true,
  });
  const primary = selectPrimaryHeartRateSource(
    samples ?? [],
    preferredSourceId
  );
  if (!primary) {
    return null;
  }
  const summary = computeTimeWeightedHeartRate(primary.samples, {
    start: startDate.getTime(),
    end: endDate.getTime(),
    zoneModel,
    excludeIntervals,
  });
  if (!summary) {
    return null;
  }
  return {
    summary,
    samples: primary.samples,
    source: {
      sourceId: primary.sourceId,
      sourceName: primary.sourceName,
      deviceType: primary.deviceType,
    },
  };
};

const toLaps = (
  events: WorkoutEvent[] | undefined
): NonNullable<HealthWorkout['laps']> =>
  (events ?? []).flatMap((event) => {
    if (event?.type !== 'lap' || !((event.durationSeconds ?? 0) > 0)) {
      return [];
    }
    const { date, durationSeconds = 0, distanceMeters } = event;
    const startMs = Date.parse(date);
    return [
      { startMs, endMs: startMs + durationSeconds * 1000, distanceMeters },
    ];
  });

/**
 * Workouts recorded on a local day, oldest first.
 * `durationSeconds` is the platform's own figure (HealthKit leaves pauses out,
 * Health Connect does not). `title`, `isIndoor` and `laps` only come from iOS.
 */
export const readWorkoutsForDate = async (
  dateKey: DateKey,
  now = new Date()
): Promise<HealthWorkout[] | null> => {
  const window = buildLocalDayReadWindow(dateKey, now);
  if (!window) {
    return [];
  }
  try {
    const result = await Health.queryWorkouts({
      ...window,
      limit: 50,
      ascending: true,
    });
    const workouts = Array.isArray(result?.workouts) ? result.workouts : [];
    return workouts
      .map((workout) => {
        const startMs = Date.parse(workout?.startDate);
        const endMs = Date.parse(workout?.endDate);
        if (
          !Number.isFinite(startMs) ||
          !Number.isFinite(endMs) ||
          endMs <= startMs
        ) {
          return null;
        }
        const reportedSeconds = Number(workout?.duration);
        const durationSeconds =
          reportedSeconds > 0 ? reportedSeconds : (endMs - startMs) / 1000;
        const distance = Number(workout?.totalDistance);
        const energy = Number(workout?.totalEnergyBurned);
        return {
          id: String(
            workout?.platformId ??
              `${workout?.sourceId ?? 'workout'}:${startMs}`
          ),
          workoutType: String(workout?.workoutType ?? 'other'),
          startMs,
          endMs,
          durationSeconds,
          durationMinutes: Math.round(durationSeconds / 60),
          distanceMeters: distance > 0 ? distance : null,
          totalEnergyBurned:
            Number.isFinite(energy) && energy > 0 ? Math.round(energy) : null,
          sourceName: workout?.sourceName ?? null,
          sourceId: workout?.sourceId ?? null,
          title: workout?.metadata?.HKWorkoutBrandName ?? null,
          isIndoor: workout?.metadata?.HKIndoorWorkout === '1',
          laps: toLaps(workout?.workoutEvents),
        };
      })
      .filter(Boolean);
  } catch (error) {
    warn('Workout read failed', error);
    return null;
  }
};
