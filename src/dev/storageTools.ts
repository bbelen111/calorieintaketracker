/**
 * Developer-page storage inspection / flush / wipe helpers. Read-only helpers
 * tolerate missing browser/plugin capabilities; destructive actions are
 * explicit and only called from the Developer settings page.
 */
import { Preferences } from '@capacitor/preferences';
import {
  useEnergyMapStore,
  withLiveCardHints,
} from '../store/useEnergyMapStore.ts';
import {
  getPersistenceFootprint,
  saveEnergyMapData,
} from '../utils/data/storage.ts';
import {
  deleteHistoryDatabase,
  loadAllHistoryDocuments,
} from '../utils/data/historyDatabase.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';

interface StoredItem {
  sizeBytes: number;
}

export interface DevStorageInfo {
  dexie: {
    available: boolean;
    documentCount: number;
    totalBytes: number;
    documents: (StoredItem & { id: string; updatedAt: number | null })[];
  };
  preferences: {
    keys: string[];
    totalBytes: number;
    entries: (StoredItem & { key: string })[];
  };
  /** Bytes of the in-memory `userData`. */
  footprint: number | null;
  persistence?: ReturnType<typeof getPersistenceFootprint> | null;
  error: string | null;
}

const estimateJsonBytes = (value: unknown) => {
  try {
    const text = JSON.stringify(value ?? null);
    return text == null ? 0 : new Blob([text]).size;
  } catch {
    return 0;
  }
};

const formatBytes = (bytes: unknown) => {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
};

export { formatBytes };

export const inspectDevStorage = async () => {
  const result: DevStorageInfo = {
    dexie: { available: false, documentCount: 0, totalBytes: 0, documents: [] },
    preferences: { keys: [], totalBytes: 0, entries: [] },
    footprint: null,
    error: null,
  };

  try {
    const loaded = await loadAllHistoryDocuments();
    const documents = (loaded.documents ?? []).map((doc) => ({
      id: String(doc.id),
      updatedAt: doc.updatedAt ?? null,
      sizeBytes: estimateJsonBytes(doc.payload),
    }));
    documents.sort(
      (left, right) =>
        right.sizeBytes - left.sizeBytes || left.id.localeCompare(right.id)
    );
    result.dexie = {
      available: Boolean(loaded.available),
      documentCount: documents.length,
      totalBytes: documents.reduce((sum, doc) => sum + doc.sizeBytes, 0),
      documents,
    };
  } catch (error) {
    result.error = getErrorMessage(error, String(error));
  }

  try {
    const listed = await Preferences.keys();
    const keys = Array.isArray(listed?.keys) ? listed.keys : [];
    const entries = await Promise.all(
      keys.map(async (key) => {
        try {
          const { value } = await Preferences.get({ key });
          return { key, sizeBytes: estimateJsonBytes(value), preview: value };
        } catch {
          return { key, sizeBytes: 0, preview: null };
        }
      })
    );
    entries.sort(
      (left, right) =>
        right.sizeBytes - left.sizeBytes || left.key.localeCompare(right.key)
    );
    result.preferences = {
      keys,
      totalBytes: entries.reduce((sum, entry) => sum + entry.sizeBytes, 0),
      entries: entries.map(({ key, sizeBytes }) => ({ key, sizeBytes })),
    };
  } catch {
    // Standalone / unavailable plugin — leave empty.
  }

  const state = useEnergyMapStore.getState();
  if (state.userData) {
    result.footprint = estimateJsonBytes(state.userData);
  }
  try {
    result.persistence = getPersistenceFootprint();
  } catch {
    result.persistence = null;
  }

  return result;
};

export const forceDevSave = async () => {
  const state = useEnergyMapStore.getState();
  const started =
    typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now();
  let ok = false;
  let error: string | null = null;
  try {
    ok = await saveEnergyMapData(withLiveCardHints(state));
  } catch (caught) {
    error = getErrorMessage(caught, String(caught));
  }
  const ended =
    typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now();
  return {
    ok,
    durationMs: Math.max(0, Math.round((ended - started) * 100) / 100),
    error:
      error ?? (ok ? null : 'Save returned false (persistence unavailable).'),
  };
};

export const wipeAllDevStorage = async () => {
  const removedKeys: string[] = [];
  try {
    const listed = await Preferences.keys();
    const keys = Array.isArray(listed?.keys) ? listed.keys : [];
    await Promise.all(
      keys.map(async (key) => {
        await Preferences.remove({ key });
        removedKeys.push(key);
      })
    );
  } catch {
    try {
      await Preferences.clear();
    } catch {
      // ignore
    }
  }

  let deletedHistory = false;
  try {
    deletedHistory = await deleteHistoryDatabase();
  } catch {
    // IndexedDB unavailable (e.g. test/jsdom) — nothing to delete.
  }

  return { removedKeys, deletedHistory, reload: true };
};

export const reloadDevApp = () => {
  try {
    if (typeof window !== 'undefined' && window.location?.reload) {
      window.location.reload();
    }
  } catch {
    // jsdom does not implement navigation.
  }
};
