import { getTodayDateKey } from './data/dateKeys.ts';
import { loadAllSessionDetails } from './data/sessionDetailsDatabase.ts';
import { saveTextFile, saveTextFileToDevice } from '../services/fileShare.ts';
import {
  buildFullExportPayload,
  FULL_EXPORT_FORMAT_VERSION,
} from './data/fullExport.ts';
import type { UserDataInput } from '../types/userData.ts';
import type { FileDelivery } from '../services/fileShare.ts';

// The file format (build + parse) lives in `data/fullExport.ts`; re-exported so
// existing callers keep importing it from here.
export { buildFullExportPayload, FULL_EXPORT_FORMAT_VERSION };

/** `energy-map-export_2026-03-10_1432.json`: the time keeps repeat exports apart. */
const buildFullExportFileName = (now = new Date()) => {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `energy-map-export_${getTodayDateKey()}_${pad(now.getHours())}${pad(now.getMinutes())}.json`;
};

/**
 * Export everything the user has logged as one JSON file (Settings ->
 * Integrations -> Your data).
 *
 * By default the file is SAVED where the platform lets an app do so (a web
 * download; Android's public Documents folder), and only handed to the share
 * sheet where that is the platform's own save route (iOS) or the save was
 * refused. `{ share: true }` always opens the share sheet instead.
 *
 * Returns the delivery result; it never throws.
 * `detailsMissing: true` marks a file written without the workout details
 * because their table could not be read.
 */
export const exportAllDataAsJSON = async (
  userData: UserDataInput,
  { share = false }: { share?: boolean } = {}
): Promise<FileDelivery & { detailsMissing?: boolean }> => {
  const sessionDetails = await loadAllSessionDetails();
  const payload = buildFullExportPayload(
    userData,
    new Date(),
    sessionDetails ?? []
  );
  if (!payload) {
    return { success: false, method: 'none', error: 'No data to export' };
  }

  const deliver = share ? saveTextFile : saveTextFileToDevice;
  const result = await deliver({
    fileName: buildFullExportFileName(),
    // Compact: telemetry would grow several times over with one value a line.
    content: JSON.stringify(payload),
    mimeType: 'application/json',
    title: 'Energy Map data export',
    dialogTitle: 'Export all data',
  });
  return sessionDetails ? result : { ...result, detailsMissing: true };
};
