/**
 * The "Export all data" file format and its reader (Settings -> Integrations ->
 * Your data). Build and parse live together so the two halves of the round trip
 * cannot drift: a document is
 * `{ app, formatVersion, exportedAt, data, sessionDetails }` where `data` is
 * the user's merged profile + history (`userData`) and `sessionDetails` holds
 * the lazy detail records (since version 2).
 *
 * Pure so both test tiers can load it.
 */

import type { EntityId } from '../../types/primitives.ts';
import type { SessionDetailsRecord } from '../../types/sessions.ts';
import type { UserDataInput } from '../../types/userData.ts';

/** An export file as read from disk: nothing in `data` is validated. */
export interface FullExportDocument {
  exportedAt?: unknown;
  data?: Record<string, unknown>;
}

export interface FullExportSummary {
  exportedAt: string | null;
  weighIns: number;
  loggedDays: number;
  workouts: number;
}

export type FullExportResult =
  | {
      ok: true;
      data: Record<string, unknown>;
      sessionDetails: SessionDetailsRecord[];
      summary: FullExportSummary;
    }
  | { ok: false; error: string };

export const FULL_EXPORT_APP_NAME = 'Energy Map';
export const FULL_EXPORT_FORMAT_VERSION = 2;

/**
 * Fields left out of a full export: `cachedFoods` is a re-downloadable lookup
 * cache (up to 500 catalog rows), not something the user logged.
 */
const FULL_EXPORT_EXCLUDED_FIELDS = ['cachedFoods'];

/**
 * Fields that describe THIS device rather than the person (a paired Bluetooth
 * sensor, whether health sync is switched on and permitted here). An import
 * keeps the device's own values instead of the file's.
 */
export const DEVICE_BOUND_FIELDS = ['heartRateSensor', 'heartRateSyncEnabled'];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const getSessionIds = (userData: UserDataInput): string[] =>
  [
    ...(userData?.cardioSessions ?? []),
    ...(userData?.trainingSessions ?? []),
  ].map((session) => String((session as { id?: EntityId } | null)?.id));

/** The detail records that belong to a session in `userData`. */
export const keepDetailsOfSessions = (
  sessionDetails: SessionDetailsRecord[],
  userData: UserDataInput
): SessionDetailsRecord[] => {
  const sessionIds = new Set(getSessionIds(userData));
  return sessionDetails.filter((record) => sessionIds.has(record?.id));
};

/**
 * Builds the full-export document. Detail records of deleted sessions are left
 * out.
 *
 * @returns {object | null} `null` when there is nothing to export.
 */
export const buildFullExportPayload = (
  userData: UserDataInput,
  now = new Date(),
  sessionDetails: SessionDetailsRecord[] = []
) => {
  if (!isPlainObject(userData)) {
    return null;
  }

  const data: Record<string, unknown> = { ...userData };
  FULL_EXPORT_EXCLUDED_FIELDS.forEach((field) => {
    delete data[field];
  });

  return {
    app: FULL_EXPORT_APP_NAME,
    formatVersion: FULL_EXPORT_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    data,
    sessionDetails: keepDetailsOfSessions(sessionDetails, userData),
  };
};

const countArray = (value: unknown) =>
  Array.isArray(value) ? value.length : 0;

const countKeys = (value: unknown) =>
  isPlainObject(value) ? Object.keys(value).length : 0;

/** Headline numbers shown in the import confirmation. */
export const summarizeFullExport = (
  document: FullExportDocument | null | undefined
): FullExportSummary => {
  const data = document?.data ?? {};
  const exportedAtMs = Date.parse(document?.exportedAt as string);

  return {
    exportedAt: Number.isFinite(exportedAtMs)
      ? new Date(exportedAtMs).toISOString()
      : null,
    weighIns: countArray(data.weightEntries),
    loggedDays: countKeys(data.nutritionData),
    workouts:
      countArray(data.cardioSessions) + countArray(data.trainingSessions),
  };
};

const pluralize = (count: number, singular: string, plural = `${singular}s`) =>
  `${count} ${count === 1 ? singular : plural}`;

/** `120 days of food, 45 weigh-ins and 30 workouts, exported 2026-03-10`. */
export const describeFullExportSummary = (
  summary: Partial<FullExportSummary> | null | undefined
): string => {
  const parts = [
    `${pluralize(summary?.loggedDays ?? 0, 'day')} of food`,
    pluralize(summary?.weighIns ?? 0, 'weigh-in'),
    pluralize(summary?.workouts ?? 0, 'workout'),
  ];
  const list = `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const exportedOn = summary?.exportedAt?.slice(0, 10);
  return exportedOn ? `${list}, exported ${exportedOn}` : list;
};

const failure = (error: string): FullExportResult => ({ ok: false, error });

/**
 * Reads and validates an export file's text. Never throws.
 *
 * `sessionDetails` is empty for a version 1 file, which predates them.
 *
 * @returns {{ ok: true, data: object, sessionDetails: object[], summary: object } | { ok: false, error: string }}
 */
export const parseFullExportText = (text: string): FullExportResult => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return failure("This file isn't valid JSON.");
  }

  if (!isPlainObject(parsed) || parsed.app !== FULL_EXPORT_APP_NAME) {
    return failure("This isn't an Energy Map export file.");
  }

  const version = Number(parsed.formatVersion);
  if (!Number.isInteger(version) || version < 1) {
    return failure("This export's format isn't recognised.");
  }
  if (version > FULL_EXPORT_FORMAT_VERSION) {
    return failure(
      'This export was made by a newer version of Energy Map. Update the app and try again.'
    );
  }

  if (!isPlainObject(parsed.data) || Object.keys(parsed.data).length === 0) {
    return failure('This export has no data in it.');
  }

  return {
    ok: true,
    data: parsed.data,
    sessionDetails: Array.isArray(parsed.sessionDetails)
      ? (parsed.sessionDetails as SessionDetailsRecord[])
      : [],
    summary: summarizeFullExport(parsed),
  };
};

/**
 * The data an import writes: the file's contents with this device's own
 * device-bound fields laid over them.
 */
export const applyDeviceBoundFields = <Data extends object>(
  importedData: Data,
  currentData: object | null | undefined
): Data => {
  const next = { ...importedData } as Record<string, unknown>;
  DEVICE_BOUND_FIELDS.forEach((field) => {
    if (currentData && field in currentData) {
      next[field] = (currentData as Record<string, unknown>)[field];
    } else {
      delete next[field];
    }
  });
  return next as Data;
};
