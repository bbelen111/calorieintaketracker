/**
 * Opens a file the user picked and says what it is (pure; Node-tested in
 * tests/utils/imports/files/readImportFile.test.ts).
 */
import { parseFullExportText } from '../../data/fullExport.ts';
import { toFileTable } from './fileTable.ts';
import { ImportFileError } from './importFileError.ts';
import { decodeText, parseCsv } from './parseCsv.ts';
import { isSpreadsheet, readSpreadsheet } from './readSpreadsheet.ts';
import { MAX_UNPACKED_BYTES, isZip, listZipEntries } from './readZip.ts';
import type { FullExportResult } from '../../data/fullExport.ts';
import type { FileTable } from './fileTable.ts';

export type FullExport = Extract<FullExportResult, { ok: true }>;

export type ImportFile =
  | { kind: 'backup'; backup: FullExport }
  | { kind: 'tables'; tables: FileTable[] };

const TABLE_FILE = /\.(?:csv|tsv|txt)$/i;
/** Copies macOS puts into a zip. */
const HIDDEN_FILE = /(?:^|\/)(?:__MACOSX\/|\.)/;
const MAX_TABLES = 50;

const NOT_A_LIST =
  'This file has no list the app can read. Choose a CSV, a spreadsheet (.xlsx) or a zip with one of them.';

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

const readTables = async (file: File): Promise<FileTable[]> => {
  if (!(await isZip(file))) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Text never holds a zero byte, except in UTF-16.
    if (bytes[0] !== 0xff && bytes[0] !== 0xfe && bytes.includes(0)) {
      return [];
    }
    return [readCsvTable(file.name, bytes)].filter(isTable);
  }
  const entries = await listZipEntries(file);
  if (isSpreadsheet(entries)) {
    return (await readSpreadsheet(entries))
      .map(({ name, rows }) => toFileTable(name, rows))
      .filter(isTable);
  }
  const wanted = entries.filter(
    ({ name }) => TABLE_FILE.test(name) && !HIDDEN_FILE.test(name)
  );
  const tables: FileTable[] = [];
  for (const entry of wanted.slice(0, MAX_TABLES)) {
    const table = readCsvTable(getBaseName(entry.name), await entry.read());
    if (table) {
      tables.push(table);
    }
  }
  return tables;
};

/** Throws an `ImportFileError` with a message for the user. */
export const readImportFile = async (file: File): Promise<ImportFile> => {
  const isArchive = await isZip(file);
  if (!isArchive && file.size > MAX_UNPACKED_BYTES) {
    throw new ImportFileError('This file is too large.');
  }
  if (!isArchive && /^\s*\{/.test(await file.slice(0, 64).text())) {
    const backup = parseFullExportText(await file.text());
    if (!backup.ok) {
      throw new ImportFileError(backup.error);
    }
    return { kind: 'backup', backup };
  }
  const tables = await readTables(file);
  if (tables.length === 0) {
    throw new ImportFileError(NOT_A_LIST);
  }
  return { kind: 'tables', tables };
};
