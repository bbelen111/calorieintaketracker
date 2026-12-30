/**
 * CSV text to rows (pure; Node-tested in
 * tests/utils/imports/files/parseCsv.test.ts).
 */
import { ImportFileError } from './importFileError.ts';

/** A few years of single foods; more would freeze the review. */
export const MAX_ROWS = 100_000;

const DELIMITERS = [',', ';', '\t'] as const;

/** UTF-8 unless a mark or an invalid byte says otherwise. */
export const decodeText = (bytes: Uint8Array<ArrayBuffer>): string => {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Older spreadsheet exports, e.g. "Käse" saved by Excel.
    return new TextDecoder('windows-1252').decode(bytes);
  }
};

/** The separator found most often in the first line, outside quotes. */
const findDelimiter = (text: string): string => {
  const counts = new Map<string, number>(DELIMITERS.map((mark) => [mark, 0]));
  let isQuoted = false;
  for (const char of text) {
    if (char === '"') {
      isQuoted = !isQuoted;
    } else if (!isQuoted) {
      if (char === '\n' || char === '\r') {
        break;
      }
      const count = counts.get(char);
      if (count !== undefined) {
        counts.set(char, count + 1);
      }
    }
  }
  return DELIMITERS.reduce<string>(
    (best, mark) =>
      (counts.get(mark) ?? 0) > (counts.get(best) ?? 0) ? mark : best,
    ','
  );
};

/** Rows of trimmed cells; empty lines are left out. */
export const parseCsv = (text: string): string[][] => {
  const source = text.startsWith('\uFEFF') ? text.slice(1) : text;
  const delimiter = findDelimiter(source);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let isQuoted = false;

  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value !== '')) {
      rows.push(row);
      if (rows.length > MAX_ROWS + 1) {
        throw new ImportFileError(
          `This file has more than ${MAX_ROWS.toLocaleString()} lines. Export a shorter period.`
        );
      }
    }
    row = [];
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source.charAt(index);
    if (isQuoted) {
      if (char !== '"') {
        cell += char;
      } else if (source.charAt(index + 1) === '"') {
        cell += '"';
        index += 1;
      } else {
        isQuoted = false;
      }
    } else if (char === '"' && cell.trim() === '') {
      cell = '';
      isQuoted = true;
    } else if (char === delimiter) {
      endCell();
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source.charAt(index + 1) === '\n') {
        index += 1;
      }
      endRow();
    } else {
      cell += char;
    }
  }
  endRow();
  return rows;
};
