/**
 * Opens a file the user picked and says what it is (pure; Node-tested in
 * tests/utils/imports/files/readImportFile.test.ts).
 */
import { parseFullExportText } from '../../data/fullExport.ts';
import { getActivityParser } from './activityFiles.ts';
import { toFileTable } from './fileTable.ts';
import { ImportFileError } from './importFileError.ts';
import { decodeText, parseCsv } from './parseCsv.ts';
import { isSpreadsheet, readSpreadsheet } from './readSpreadsheet.ts';
import {
  MAX_UNPACKED_BYTES,
  gunzip,
  isZip,
  listZipEntries,
} from './readZip.ts';
import type { FullExportResult } from '../../data/fullExport.ts';
import type { ActivityFile } from './activityFiles.ts';
import type { FileTable } from './fileTable.ts';

export type FullExport = Extract<FullExportResult, { ok: true }>;

export type ImportFile =
  | { kind: 'backup'; backup: FullExport }
  | { kind: 'tables'; tables: FileTable[] }
  /** `listCount`: lists in the same zip, which are not read. */
  | { kind: 'activities'; files: ActivityFile[]; listCount: number };

const ACTIVITY_FILE = /\.(?:fit|gpx|tcx)(?:\.gz)?$/i;
const TABLE_FILE = /\.(?:csv|tsv|txt)$/i;
/** Copies macOS puts into a zip. */
const HIDDEN_FILE = /(?:^|\/)(?:__MACOSX\/|\.)/;
const MAX_TABLES = 50;

const NOTHING_FOUND =
  'This file has nothing the app can read. Choose a CSV, a spreadsheet (.xlsx), a FIT, GPX or TCX workout, or a zip with them.';

const MAX_LABEL_LENGTH = 40;

/** The file's name as the source of an import: "my-export.csv". */
export const getFileLabel = (name: string): string =>
  name.length > MAX_LABEL_LENGTH
    ? `${name.slice(0, MAX_LABEL_LENGTH - 1)}…`
    : name;

const getBaseName = (path: string): string => path.split('/').at(-1) ?? path;

const readCsvTable = (
  name: string,
  bytes: Uint8Array<ArrayBuffer>
): FileTable | null => toFileTable(name, parseCsv(decodeText(bytes)));

const isTable = (table: FileTable | null): table is FileTable => table !== null;

const readArchive = async (file: File): Promise<ImportFile> => {
  const entries = await listZipEntries(file);
  if (isSpreadsheet(entries)) {
    const sheets = await readSpreadsheet(entries);
    return {
      kind: 'tables',
      tables: sheets
        .map(({ name, rows }) => toFileTable(name, rows))
        .filter(isTable),
    };
  }
  const visible = entries.filter(({ name }) => !HIDDEN_FILE.test(name));
  const lists = visible.filter(({ name }) => TABLE_FILE.test(name));
  const activities = visible.filter(({ name }) => ACTIVITY_FILE.test(name));
  if (activities.length > 0) {
    return {
      kind: 'activities',
      // Apps number or date these files, so the last names are the newest.
      files: activities
        .sort((a, b) => b.name.localeCompare(a.name, 'en', { numeric: true }))
        .map(({ name, read }) => ({
          name: getBaseName(name),
          read: async () => gunzip(await read()),
        })),
      listCount: lists.length,
    };
  }
  const tables: FileTable[] = [];
  for (const entry of lists.slice(0, MAX_TABLES)) {
    const table = readCsvTable(getBaseName(entry.name), await entry.read());
    if (table) {
      tables.push(table);
    }
  }
  return { kind: 'tables', tables };
};

const readSingle = async (file: File): Promise<ImportFile> => {
  if (file.size > MAX_UNPACKED_BYTES) {
    throw new ImportFileError('This file is too large.');
  }
  const bytes = await gunzip(new Uint8Array(await file.arrayBuffer()));
  if (getActivityParser(bytes)) {
    return {
      kind: 'activities',
      files: [{ name: file.name, read: async () => bytes }],
      listCount: 0,
    };
  }
  // Text never holds a zero byte, except in UTF-16.
  if (bytes[0] !== 0xff && bytes[0] !== 0xfe && bytes.includes(0)) {
    return { kind: 'tables', tables: [] };
  }
  const text = decodeText(bytes);
  if (/^\s*\{/.test(text)) {
    const backup = parseFullExportText(text);
    if (!backup.ok) {
      throw new ImportFileError(backup.error);
    }
    return { kind: 'backup', backup };
  }
  return {
    kind: 'tables',
    tables: [toFileTable(file.name, parseCsv(text))].filter(isTable),
  };
};

/** Throws an `ImportFileError` with a message for the user. */
export const readImportFile = async (file: File): Promise<ImportFile> => {
  const opened = (await isZip(file))
    ? await readArchive(file)
    : await readSingle(file);
  if (opened.kind === 'tables' && opened.tables.length === 0) {
    throw new ImportFileError(NOTHING_FOUND);
  }
  return opened;
};
