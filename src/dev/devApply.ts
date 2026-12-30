/**
 * Applies Developer-page data operations through canonical store/storage paths:
 * every replacement goes through `importUserData` (persists first, normalizes,
 * device-bound fields preserved) after an automatic in-memory backup.
 */
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { getDefaultEnergyMapData } from '../utils/data/storage.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { parseFullExportText } from '../utils/data/fullExport.ts';
import {
  clearDevBackup,
  getDevBackup,
  restoreDevBackup,
  saveDevBackup,
} from './devBackup.ts';
import { buildScenarioData, getDevScenario } from './scenarios.ts';
import {
  generateBulkAdditions,
  mergeDevAdditions,
  normalizeBulkOptions,
} from './dataGenerator.ts';
import type { StoredUserData } from '../utils/data/storage.ts';
import type { SessionDetailsRecord } from '../types/sessions.ts';
import type { EntityId } from '../types/primitives.ts';
import type { HistoryData, UserData } from '../types/userData.ts';
import type { BulkOptionsInput, BulkStats } from './dataGenerator.ts';
import type { DevScenario } from './scenarios.ts';

interface DevFailure {
  ok: false;
  error: string;
}

export type DevBulkResult =
  DevFailure | { ok: true; stats: BulkStats; affectedDates: string[] };

export type DevScenarioResult =
  | DevFailure
  | {
      ok: true;
      scenario: DevScenario;
      stats: BulkStats;
      affectedDates: number;
      phaseId: EntityId | null;
    };

interface ReplaceRequest {
  nextData: StoredUserData;
  label: string;
  sessionDetails?: SessionDetailsRecord[] | null;
}

interface BulkAddRequest {
  options?: BulkOptionsInput;
  currentUserData?: UserData;
  endDateKey?: string;
}

const HISTORY_FIELDS: (keyof HistoryData)[] = [
  'weightEntries',
  'bodyFatEntries',
  'stepEntries',
  'nutritionData',
  'phaseLogV2',
  'phasePlans',
  'cardioSessions',
  'trainingSessions',
  'cachedFoods',
  'dailySnapshots',
  'dailyNeatOverrides',
  'dayNotes',
  'heartRateEntries',
];

const PHASE_OWNED_FIELDS: (keyof UserData)[] = [
  'phaseGoalCalorieDelta',
  'phaseGoalCalorieDeltaSourcePhaseId',
  'settingsBeforePhase',
];

const getStore = () => useEnergyMapStore.getState();

const replaceDevData = async ({
  nextData,
  label,
  sessionDetails,
}: ReplaceRequest) => {
  const state = getStore();
  const previousBackup = getDevBackup();
  saveDevBackup(state.userData, label);
  const ok = await state.importUserData(nextData, sessionDetails);
  if (!ok) {
    // The failed attempt changed nothing, so an earlier undo point (if any)
    // is still the meaningful one. Never leave the slot empty on failure.
    restoreDevBackup(previousBackup);
  }
  return ok;
};

export const undoLastDevChange = async () => {
  const backup = getDevBackup();
  if (!backup?.data) {
    return { ok: false, error: 'No dev backup to restore.' };
  }
  const ok = await getStore().importUserData(backup.data);
  if (ok) {
    clearDevBackup();
  }
  return {
    ok,
    label: backup.label,
    error: ok ? null : 'Restore failed — current data left untouched.',
  };
};

export const applyDevBulkAdd = async ({
  options,
  currentUserData,
  endDateKey = getTodayDateKey(),
}: BulkAddRequest = {}): Promise<DevBulkResult> => {
  const state = getStore();
  const baseData = currentUserData ?? state.userData;
  const normalizedOptions = normalizeBulkOptions(options, baseData);
  const { additions, affectedDates, stats } = generateBulkAdditions({
    endDateKey,
    currentUserData: baseData,
    options: normalizedOptions,
  });
  if (stats.totalEntries === 0) {
    return {
      ok: false,
      error: 'Nothing to add — enable a dataset with a count above zero.',
    };
  }
  const nextData = mergeDevAdditions(baseData, additions);
  const ok = await replaceDevData({
    nextData,
    label: `Bulk add · ${stats.totalEntries} entries`,
  });
  if (!ok) {
    return {
      ok: false,
      error: 'Bulk add failed — current data left untouched.',
    };
  }
  if (affectedDates.length > 0) {
    getStore().upsertDailySnapshots(affectedDates);
  }
  return { ok: true, stats, affectedDates };
};

export const applyDevScenario = async (
  scenarioId: string
): Promise<DevScenarioResult> => {
  const scenario = getDevScenario(scenarioId);
  if (!scenario) {
    return { ok: false, error: 'Unknown scenario.' };
  }
  const endDateKey = getTodayDateKey();
  const built = buildScenarioData({ scenarioId, endDateKey });
  const ok = await replaceDevData({
    nextData: built.data,
    label: `Scenario · ${scenario.name}`,
  });
  if (!ok) {
    return {
      ok: false,
      error: 'Scenario apply failed — current data left untouched.',
    };
  }
  if (built.affectedDates.length > 0) {
    getStore().upsertDailySnapshots(built.affectedDates);
  }
  let phaseId: EntityId | null = null;
  if (built.phaseSpec) {
    phaseId = getStore().createPhase(built.phaseSpec);
  }
  return {
    ok: true,
    scenario,
    stats: built.stats,
    affectedDates: built.affectedDates.length,
    phaseId,
  };
};

export const rebuildDevSnapshots = () => {
  const state = getStore();
  const dates = Object.keys(state.userData.dailySnapshots ?? {});
  if (dates.length === 0) {
    return { ok: false, count: 0, error: 'No snapshots to rebuild yet.' };
  }
  // Snapshot rebuilds are close to non-destructive; don't let them evict an
  // existing, more meaningful undo point.
  if (!getDevBackup()) {
    saveDevBackup(state.userData, 'Rebuild snapshots');
  }
  state.upsertDailySnapshots(dates);
  return { ok: true, count: dates.length };
};

export const rebuildSnapshotsForTrackedDates = () => {
  const state = getStore();
  const { userData } = state;
  const dateSet = new Set<string>();
  Object.keys(userData.nutritionData ?? {}).forEach((date) =>
    dateSet.add(date)
  );
  (userData.stepEntries ?? []).forEach((entry) => {
    if (entry?.date) dateSet.add(entry.date);
  });
  (userData.cardioSessions ?? []).forEach((session) => {
    if (session?.date) dateSet.add(session.date);
  });
  (userData.trainingSessions ?? []).forEach((session) => {
    if (session?.date) dateSet.add(session.date);
  });
  const dates = Array.from(dateSet).sort();
  if (dates.length === 0) {
    return {
      ok: false,
      count: 0,
      error: 'No tracked dates with food, steps or sessions.',
    };
  }
  if (!getDevBackup()) {
    saveDevBackup(userData, `Rebuild ${dates.length} snapshots`);
  }
  state.upsertDailySnapshots(dates);
  return { ok: true, count: dates.length };
};

export const seedSnapshotsForToday = () => {
  const state = getStore();
  const today = getTodayDateKey();
  state.upsertDailySnapshot(today);
  return { ok: true, dateKey: today };
};

export const resetDevHistoryOnly = async () => {
  const state = getStore();
  const defaults = getDefaultEnergyMapData();
  const next: Record<string, unknown> = { ...state.userData };
  HISTORY_FIELDS.forEach((field) => {
    next[field] = defaults[field];
  });
  PHASE_OWNED_FIELDS.forEach((field) => {
    next[field] = defaults[field];
  });
  const ok = await replaceDevData({
    nextData: next as StoredUserData,
    label: 'Reset history & phases',
  });
  return ok
    ? { ok: true }
    : { ok: false, error: 'Reset failed — current data left untouched.' };
};

export const resetDevProfileOnly = async () => {
  const state = getStore();
  const defaults = getDefaultEnergyMapData();
  const next: Record<string, unknown> = { ...defaults };
  HISTORY_FIELDS.forEach((field) => {
    next[field] = state.userData[field];
  });
  PHASE_OWNED_FIELDS.forEach((field) => {
    next[field] = state.userData[field];
  });
  const ok = await replaceDevData({
    nextData: next as StoredUserData,
    label: 'Reset profile & settings',
  });
  return ok
    ? { ok: true }
    : { ok: false, error: 'Reset failed — current data left untouched.' };
};

export const resetDevAllData = async () => {
  const ok = await replaceDevData({
    nextData: getDefaultEnergyMapData(),
    label: 'Reset all data',
  });
  return ok
    ? { ok: true }
    : { ok: false, error: 'Reset failed — current data left untouched.' };
};

export const clearDevCachedFoods = async () => {
  const state = getStore();
  const ok = await replaceDevData({
    nextData: { ...state.userData, cachedFoods: [] },
    label: 'Clear cached foods',
  });
  return ok
    ? { ok: true }
    : { ok: false, error: 'Clear failed — current data left untouched.' };
};

export const applyDevImportedData = async (
  importedData: StoredUserData | null | undefined,
  label = 'Import fixture',
  sessionDetails: SessionDetailsRecord[] | null | undefined = undefined
) => {
  if (!importedData || typeof importedData !== 'object') {
    return { ok: false, error: 'No valid data to import.' };
  }
  const ok = await replaceDevData({
    nextData: importedData,
    label,
    sessionDetails,
  });
  return ok
    ? { ok: true }
    : { ok: false, error: 'Import failed — current data left untouched.' };
};

export const applyDevPastedFixture = async (text: string) => {
  const parsed = parseFullExportText(text);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error ?? 'Invalid export JSON.' };
  }
  const result = await applyDevImportedData(
    parsed.data,
    'Import pasted fixture',
    parsed.sessionDetails
  );
  return { ...result, summary: parsed.summary };
};
