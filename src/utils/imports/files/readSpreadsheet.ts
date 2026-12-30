/**
 * The sheets of an .xlsx file as rows of text (pure; Node-tested in
 * tests/utils/imports/files/readSpreadsheet.test.ts). Dates stay the serial
 * numbers Excel stores; `parseMoment` understands those.
 */
import { MAX_ROWS } from './parseCsv.ts';
import { ImportFileError } from './importFileError.ts';
import type { ZipEntry } from './readZip.ts';

export interface Sheet {
  name: string;
  rows: string[][];
}

/** Days between the 1900 and the 1904 date system of old Mac files. */
const DATE_1904_OFFSET = 1462;
const EXCEL_SERIAL = /^\d{5}(?:\.\d+)?$/;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

const decodeXml = (text: string): string =>
  text.replace(/&(#x?[\da-f]+|\w+);/gi, (match, entity: string) => {
    if (!entity.startsWith('#')) {
      return ENTITIES[entity] ?? match;
    }
    const code = /^#x/i.test(entity)
      ? Number.parseInt(entity.slice(2), 16)
      : Number.parseInt(entity.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });

const getAttribute = (tag: string, name: string): string | null => {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);
  return match?.[1] === undefined ? null : decodeXml(match[1]);
};

/** The text runs of one string; phonetic hints are not part of it. */
const readText = (xml: string): string =>
  Array.from(
    xml
      .replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')
      .matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g),
    ([, text = '']) => decodeXml(text)
  ).join('');

/** "BC12" -> 54 */
const getColumnIndex = (reference: string): number =>
  Array.from(reference.replace(/\d+$/, '')).reduce(
    (index, letter) => index * 26 + (letter.charCodeAt(0) - 64),
    0
  ) - 1;

const readRows = (
  xml: string,
  strings: readonly string[],
  is1904: boolean
): string[][] => {
  const rows: string[][] = [];
  for (const [, rowXml = ''] of xml.matchAll(
    /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g
  )) {
    const row: string[] = [];
    for (const [, attributes = '', body = ''] of rowXml.matchAll(
      /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    )) {
      const reference = getAttribute(attributes, 'r');
      const index = reference ? getColumnIndex(reference) : row.length;
      const type = getAttribute(attributes, 't');
      const raw = decodeXml(/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '');
      let value = raw;
      if (type === 's') {
        value = strings[Number(raw)] ?? '';
      } else if (type === 'inlineStr') {
        value = readText(body);
      } else if (is1904 && !type && EXCEL_SERIAL.test(raw)) {
        value = String(Number(raw) + DATE_1904_OFFSET);
      }
      while (row.length < index) {
        row.push('');
      }
      row[index] = value.trim();
    }
    if (row.some((value) => value !== '')) {
      rows.push(row);
      if (rows.length > MAX_ROWS + 1) {
        throw new ImportFileError(
          `This sheet has more than ${MAX_ROWS.toLocaleString()} rows. Export a shorter period.`
        );
      }
    }
  }
  return rows;
};

const WORKBOOK_PATH = 'xl/workbook.xml';

export const isSpreadsheet = (entries: readonly ZipEntry[]): boolean =>
  entries.some(({ name }) => name === WORKBOOK_PATH);

export const readSpreadsheet = async (
  entries: readonly ZipEntry[]
): Promise<Sheet[]> => {
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const readXml = async (name: string): Promise<string> => {
    const bytes = await byName.get(name)?.read();
    return bytes ? new TextDecoder().decode(bytes) : '';
  };
  const workbook = await readXml(WORKBOOK_PATH);
  const links = await readXml('xl/_rels/workbook.xml.rels');
  const strings = Array.from(
    (await readXml('xl/sharedStrings.xml')).matchAll(
      /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g
    ),
    ([, xml = '']) => readText(xml)
  );
  const is1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(workbook);
  const targets = new Map(
    Array.from(links.matchAll(/<Relationship\b([^>]*)>/g), ([, tag = '']) => [
      getAttribute(tag, 'Id'),
      getAttribute(tag, 'Target') ?? '',
    ])
  );

  const sheets: Sheet[] = [];
  for (const [, tag = ''] of workbook.matchAll(/<sheet\b([^>]*)>/g)) {
    const target = targets.get(getAttribute(tag, 'r:id'));
    if (!target) {
      continue;
    }
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    sheets.push({
      name: getAttribute(tag, 'name') ?? path,
      rows: readRows(await readXml(path), strings, is1904),
    });
  }
  return sheets;
};
