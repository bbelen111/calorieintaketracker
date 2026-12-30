/**
 * Daily step totals of past days, for the import hub. Steps and distance come
 * from the store's own aggregates, which already leave out overlapping sources;
 * reading the raw records of a year would exhaust Health Connect's read quota.
 */
import { Health } from '@capgo/capacitor-health';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import {
  aggregateQuantityBySourceDetailed,
  toLocalDateKey,
} from '../utils/healthConnectWindow.ts';
import type { HealthSample } from '@capgo/capacitor-health';
import type { StepCandidate } from '../types/imports.ts';
import type { DateKey } from '../types/primitives.ts';
import type { ReadWindow } from '../utils/healthConnectWindow.ts';

/** More climbs than a window holds; `limit: 0` pages 100 at a time. */
const MAX_FLIGHT_SAMPLES = 10_000;

/** Sums by local day: a 25 hour day comes back as two buckets. */
const readDailySums = async (
  dataType: 'steps' | 'distance',
  window: ReadWindow
): Promise<Map<DateKey, number>> => {
  const result = await Health.queryAggregated({
    dataType,
    ...window,
    bucket: 'day',
    aggregation: 'sum',
  });
  const sums = new Map<DateKey, number>();
  (result?.samples ?? []).forEach((bucket) => {
    const dateKey = toLocalDateKey(bucket.startDate);
    const value = Number(bucket.value);
    if (dateKey && value > 0) {
      sums.set(dateKey, (sums.get(dateKey) ?? 0) + value);
    }
  });
  return sums;
};

/** Floors have no aggregate, so the busiest source of each day counts. */
const readDailyFlights = async (
  window: ReadWindow
): Promise<Map<DateKey, number>> => {
  const result = await Health.readSamples({
    dataType: 'flightsClimbed',
    ...window,
    limit: MAX_FLIGHT_SAMPLES,
    ascending: true,
  });
  const byDay = new Map<DateKey, HealthSample[]>();
  (result?.samples ?? []).forEach((sample) => {
    const dateKey = toLocalDateKey(sample.startDate);
    if (dateKey) {
      const samples = byDay.get(dateKey);
      if (samples) {
        samples.push(sample);
      } else {
        byDay.set(dateKey, [sample]);
      }
    }
  });
  return new Map(
    Array.from(byDay, ([dateKey, samples]) => [
      dateKey,
      aggregateQuantityBySourceDetailed({ samples }).total,
    ])
  );
};

/** Distance and floors only add to the steps; without them the day still counts. */
const readOptional = async (
  name: string,
  isAllowed: boolean,
  read: () => Promise<Map<DateKey, number>>
): Promise<Map<DateKey, number>> => {
  if (!isAllowed) {
    return new Map();
  }
  try {
    return await read();
  } catch (error) {
    console.info(
      `[Import] Optional ${name} read skipped:`,
      getErrorMessage(error, String(error))
    );
    return new Map();
  }
};

/** Days with steps in one window of `buildHistoryWindows`; `null` on failure. */
export const readStepDays = async (
  window: ReadWindow,
  {
    canReadDistance,
    canReadFlights,
  }: { canReadDistance: boolean; canReadFlights: boolean }
): Promise<StepCandidate[] | null> => {
  try {
    const steps = await readDailySums('steps', window);
    const [distance, flights] = await Promise.all([
      readOptional('distance', canReadDistance, () =>
        readDailySums('distance', window)
      ),
      readOptional('floors', canReadFlights, () => readDailyFlights(window)),
    ]);
    return Array.from(steps, ([date, count]) => ({
      date,
      steps: Math.round(count),
      distanceMeters: distance.get(date) ?? null,
      flightsClimbed: flights.get(date) ?? null,
    }));
  } catch (error) {
    console.warn(
      '[Import] Step read failed:',
      getErrorMessage(error, String(error))
    );
    return null;
  }
};
