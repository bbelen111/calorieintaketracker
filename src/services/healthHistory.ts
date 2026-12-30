/**
 * Reads a stretch of past data from the platform health store for the import
 * hub. It asks only for the kinds the user ticked; refusing one here changes
 * nothing in the step or heart-rate sync.
 */
import { Health } from '@capgo/capacitor-health';
import {
  requestHealthHistory,
  requestHealthReadTypes,
} from './healthBridge.ts';
import { readBodyMetric } from './bodyMetricsHealth.ts';
import { readHeartRateDays, readVo2MaxReadings } from './heartRateHealth.ts';
import { buildSessionIntervalsByDate } from './heartRateSync.ts';
import { readHealthFood } from './nutritionHealth.ts';
import { readStepDays } from './stepHistory.ts';
import { readWorkoutHistory } from './workoutHistory.ts';
import { getHealthSourceName } from '../constants/health/healthSources.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import { buildHistoryWindows } from '../utils/healthConnectWindow.ts';
import type { HealthDataType } from '@capgo/capacitor-health';
import type { HistoryAccess } from './healthBridge.ts';
import type { ImportCandidates } from '../types/imports.ts';
import type { HeartRateEntry } from '../types/measurements.ts';
import type { DateKey, Untrusted } from '../types/primitives.ts';
import type { CardioTypeCatalog } from '../types/sessions.ts';
import type { UserData } from '../types/userData.ts';
import type { ReadWindow } from '../utils/healthConnectWindow.ts';

/** In reading order: the quick ones first. */
export const HEALTH_IMPORT_KINDS = [
  'weight',
  'bodyFat',
  'food',
  'steps',
  'heartRate',
  'workouts',
] as const;
export type HealthImportKind = (typeof HEALTH_IMPORT_KINDS)[number];

/** Days Health Connect shares without the separate past-data permission. */
export const DEFAULT_HISTORY_DAYS = 30;

/** The first type is required; a kind is still read without the others. */
const READ_TYPES: Record<
  HealthImportKind,
  readonly [HealthDataType, ...HealthDataType[]]
> = {
  weight: ['weight'],
  bodyFat: ['bodyFat'],
  // Health Connect has one permission for all nutrition; on iOS the reader asks
  // for the other nutrients itself.
  food: ['dietaryEnergyConsumed'],
  steps: ['steps', 'distance', 'flightsClimbed'],
  heartRate: ['heartRate', 'restingHeartRate', 'vo2Max'],
  workouts: ['workouts', 'heartRate'],
};

/** Where "all" starts looking: before any health store held data. */
const ALL_HISTORY_START_MS = Date.UTC(2000, 0, 1);

export interface HealthImportProgress {
  kind: HealthImportKind;
  /** Of the workouts, days are too quick to count. */
  done?: number;
  total?: number;
}

export interface HealthImportRead {
  candidates: ImportCandidates;
  /** Ticked kinds the user did not allow. */
  refused: HealthImportKind[];
  /** Allowed kinds of which some or all could not be read. */
  failed: HealthImportKind[];
  history: HistoryAccess;
  /** More new workouts exist than one import takes. */
  hasMoreWorkouts: boolean;
}

/** The first of `days` whole local days ending today; `null` is everything. */
const getFirstDay = (days: number | null, now: Date): Date =>
  days == null
    ? new Date(ALL_HISTORY_START_MS)
    : new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));

/**
 * Read windows for a kind that is read in stretches. For "everything" they
 * start at the first record: 25 years of empty windows would use up the quota.
 */
const buildWindows = async (
  dataType: 'steps' | 'heartRate' | 'workouts',
  days: number | null,
  now: Date
): Promise<ReadWindow[]> => {
  const firstDay = getFirstDay(days, now);
  if (days != null) {
    return buildHistoryWindows(firstDay, now);
  }
  const options = {
    startDate: firstDay.toISOString(),
    endDate: now.toISOString(),
    limit: 1,
    ascending: true,
  };
  const first =
    dataType === 'workouts'
      ? (await Health.queryWorkouts(options))?.workouts?.[0]
      : (await Health.readSamples({ ...options, dataType }))?.samples?.[0];
  return first ? buildHistoryWindows(new Date(first.startDate), now) : [];
};

/** Reads window by window; stops at the first failure or when cancelled. */
const readWindows = async <Item>(
  windows: readonly ReadWindow[],
  read: (window: ReadWindow) => Promise<Item[] | null>,
  signal?: AbortSignal
): Promise<{ items: Item[]; isComplete: boolean }> => {
  const items: Item[] = [];
  for (const window of windows) {
    if (signal?.aborted) {
      break;
    }
    const found = await read(window);
    if (!found) {
      return { items, isComplete: false };
    }
    items.push(...found);
  }
  return { items, isComplete: true };
};

/** Throws only when the permission request itself fails. */
export const readHealthHistory = async ({
  kinds,
  days,
  userData,
  cardioTypes,
  now = new Date(),
  signal,
  onProgress,
}: {
  kinds: readonly HealthImportKind[];
  days: number | null;
  userData: UserData;
  cardioTypes: CardioTypeCatalog;
  now?: Date;
  signal?: AbortSignal;
  onProgress?: (progress: HealthImportProgress) => void;
}): Promise<HealthImportRead> => {
  const types = Array.from(new Set(kinds.flatMap((kind) => READ_TYPES[kind])));
  const { authorized, history } =
    days == null || days > DEFAULT_HISTORY_DAYS
      ? await requestHealthHistory(types)
      : {
          authorized: await requestHealthReadTypes(types),
          history: 'full' as const,
        };
  const canRead = (type: HealthDataType) => authorized.includes(type);

  const candidates: ImportCandidates = { sourceLabel: getHealthSourceName() };
  const wholeRange = {
    startMs: getFirstDay(days, now).getTime(),
    endMs: now.getTime(),
  };
  let hasMoreWorkouts = false;

  /** Adds what it finds to `candidates`; returns whether that is all of it. */
  const readKind = async (kind: HealthImportKind): Promise<boolean> => {
    switch (kind) {
      case 'weight':
      case 'bodyFat': {
        const readings = await readBodyMetric(kind, wholeRange);
        candidates[kind] = readings ?? [];
        return readings !== null;
      }
      case 'food': {
        const food = await readHealthFood(wholeRange);
        candidates.food = food ?? [];
        return food !== null;
      }
      case 'steps': {
        const { items, isComplete } = await readWindows(
          await buildWindows('steps', days, now),
          (window) =>
            readStepDays(window, {
              canReadDistance: canRead('distance'),
              canReadFlights: canRead('flightsClimbed'),
            }),
          signal
        );
        candidates.steps = items;
        return isComplete;
      }
      case 'heartRate': {
        const sessionIntervalsByDate = buildSessionIntervalsByDate(userData);
        const { items, isComplete } = await readWindows(
          await buildWindows('heartRate', days, now),
          (window) =>
            readHeartRateDays(window, {
              canReadResting: canRead('restingHeartRate'),
              sessionIntervalsByDate,
            }),
          signal
        );
        const byDate = new Map<DateKey, Untrusted<HeartRateEntry>>(
          items.map((entry) => [entry.date, entry])
        );
        if (canRead('vo2Max')) {
          const readings = await readVo2MaxReadings({
            startDate: getFirstDay(days, now),
            endDate: now,
            limit: 0,
          });
          readings.forEach(({ date, vo2Max }) => {
            byDate.set(date, { ...(byDate.get(date) ?? { date }), vo2Max });
          });
        }
        candidates.heartRate = Array.from(byDate.values());
        return isComplete;
      }
      case 'workouts': {
        const result = await readWorkoutHistory(
          await buildWindows('workouts', days, now),
          {
            userData,
            cardioTypes,
            canReadHeartRate: canRead('heartRate'),
            signal,
            onProgress: (done, total) => onProgress?.({ kind, done, total }),
          }
        );
        candidates.workouts = result.workouts;
        hasMoreWorkouts = result.hasMore;
        return result.isComplete;
      }
    }
  };

  const refused: HealthImportKind[] = [];
  const failed: HealthImportKind[] = [];
  // One kind at a time, which also keeps the number of calls in flight low.
  for (const kind of HEALTH_IMPORT_KINDS) {
    if (signal?.aborted) {
      break;
    }
    if (!kinds.includes(kind)) {
      continue;
    }
    if (!canRead(READ_TYPES[kind][0])) {
      refused.push(kind);
      continue;
    }
    onProgress?.({ kind });
    const isComplete = await readKind(kind).catch((error: unknown) => {
      console.warn(
        `[Import] ${kind} read failed:`,
        getErrorMessage(error, String(error))
      );
      return false;
    });
    if (!isComplete) {
      failed.push(kind);
    }
  }

  return { candidates, refused, failed, history, hasMoreWorkouts };
};
