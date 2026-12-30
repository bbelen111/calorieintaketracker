/**
 * Reads a stretch of past data from the platform health store for the import
 * hub. It asks only for the kinds the user ticked and never touches the step or
 * heart-rate sync, so refusing here changes nothing there.
 */
import {
  requestHealthHistory,
  requestHealthReadTypes,
} from './healthBridge.ts';
import { readBodyMetric } from './bodyMetricsHealth.ts';
import { getHealthSourceName } from '../constants/health/healthSources.ts';
import type { HealthDataType } from '@capgo/capacitor-health';
import type { HistoryAccess } from './healthBridge.ts';
import type { ImportCandidates } from '../types/imports.ts';
import type { TimeWindow } from '../types/sessions.ts';

export const HEALTH_IMPORT_KINDS = ['weight', 'bodyFat'] as const;
export type HealthImportKind = (typeof HEALTH_IMPORT_KINDS)[number];

/** Days Health Connect shares without the separate past-data permission. */
export const DEFAULT_HISTORY_DAYS = 30;

const READ_TYPES: Record<HealthImportKind, HealthDataType> = {
  weight: 'weight',
  bodyFat: 'bodyFat',
};

/** Where "all" starts: before any health store held data. */
const ALL_HISTORY_START_MS = Date.UTC(2000, 0, 1);

export interface HealthImportRead {
  candidates: ImportCandidates;
  /** Ticked kinds the user did not allow. */
  refused: HealthImportKind[];
  /** Allowed kinds that could not be read. */
  failed: HealthImportKind[];
  history: HistoryAccess;
}

/** Whole local days ending now; `null` reads everything there is. */
const buildWindow = (days: number | null, now: Date): TimeWindow => {
  if (days == null) {
    return { startMs: ALL_HISTORY_START_MS, endMs: now.getTime() };
  }
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  return { startMs: start.getTime(), endMs: now.getTime() };
};

/** Throws only when the permission request itself fails. */
export const readHealthHistory = async ({
  kinds,
  days,
  now = new Date(),
}: {
  kinds: readonly HealthImportKind[];
  days: number | null;
  now?: Date;
}): Promise<HealthImportRead> => {
  const types = kinds.map((kind) => READ_TYPES[kind]);
  const { authorized, history } =
    days == null || days > DEFAULT_HISTORY_DAYS
      ? await requestHealthHistory(types)
      : {
          authorized: await requestHealthReadTypes(types),
          history: 'full' as const,
        };
  const allowed = kinds.filter((kind) => authorized.includes(READ_TYPES[kind]));
  const timeWindow = buildWindow(days, now);

  const candidates: ImportCandidates = { sourceLabel: getHealthSourceName() };
  const failed: HealthImportKind[] = [];
  await Promise.all(
    allowed.map(async (kind) => {
      const readings = await readBodyMetric(kind, timeWindow);
      if (readings) {
        candidates[kind] = readings;
      } else {
        failed.push(kind);
      }
    })
  );

  return {
    candidates,
    refused: kinds.filter((kind) => !allowed.includes(kind)),
    failed,
    history,
  };
};
