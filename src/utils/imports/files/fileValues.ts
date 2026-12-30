/**
 * Reads dates, numbers and durations the way other apps write them (pure;
 * Node-tested in tests/utils/imports/files/fileValues.test.ts). Where a file
 * leaves the meaning open, the functions here say so instead of guessing.
 */
import { formatDateKeyLocal } from '../../data/dateKeys.ts';
import type { DateKey } from '../../../types/primitives.ts';

export type DateOrder = 'dmy' | 'mdy';

export interface Moment {
  date: DateKey;
  /** `null` when the text names only a day. */
  timeMs: number | null;
}

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

const TIME =
  /(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?\s*([ap])?\.?(?:m\.?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i;
const YEAR_FIRST = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/;
const YEAR_LAST = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/;
const COMPACT = /^(\d{4})(\d{2})(\d{2})$/;
const EXCEL_SERIAL = /^\d{5}(?:\.\d+)?$/;
const EPOCH = /^\d{10}(?:\d{3})?$/;
/** Serial 25569 is 1 January 1970. */
const EXCEL_EPOCH_DAYS = 25_569;
const DAY_MS = 86_400_000;

interface DayParts {
  year: number;
  month: number;
  day: number;
}

const splitTime = (
  text: string
): { day: string; time: RegExpExecArray | null } => {
  const time = TIME.exec(text);
  return {
    day: (time ? text.slice(0, time.index) : text).replace(/[T,\s]+$/, ''),
    time,
  };
};

const parseNamedDay = (text: string): DayParts | null => {
  const name = /[a-z]{3,}/gi;
  const month = Array.from(text.matchAll(name), ([word]) =>
    MONTHS.indexOf(word.slice(0, 3).toLowerCase())
  ).find((index) => index >= 0);
  const numbers = text.match(/\d+/g) ?? [];
  const year = numbers.find((number) => number.length === 4);
  const day = numbers.find((number) => number.length <= 2);
  return month === undefined || !year || !day || numbers.length !== 2
    ? null
    : { year: Number(year), month: month + 1, day: Number(day) };
};

const parseDay = (text: string, order: DateOrder | null): DayParts | null => {
  const yearFirst = YEAR_FIRST.exec(text) ?? COMPACT.exec(text);
  if (yearFirst) {
    const [, year, month, day] = yearFirst;
    return { year: Number(year), month: Number(month), day: Number(day) };
  }
  const yearLast = YEAR_LAST.exec(text);
  if (!yearLast) {
    return parseNamedDay(text);
  }
  const [, first, mark, second, yearText = ''] = yearLast;
  const resolved = mark === '.' ? 'dmy' : order;
  // The same day either way, e.g. 04/04/2026.
  if (!resolved && first !== second) {
    return null;
  }
  const year = Number(yearText) + (yearText.length === 2 ? 2000 : 0);
  return resolved === 'mdy'
    ? { year, month: Number(first), day: Number(second) }
    : { year, month: Number(second), day: Number(first) };
};

const parseSeconds = ([
  ,
  hourText,
  minuteText,
  secondText = '0',
  half,
]: RegExpExecArray): number | null => {
  const hour = half
    ? (Number(hourText) % 12) + (half.toLowerCase() === 'p' ? 12 : 0)
    : Number(hourText);
  const minute = Number(minuteText);
  return hour < 24 && minute < 60
    ? hour * 3600 + minute * 60 + Number(secondText)
    : null;
};

const parseOffsetMinutes = (zone: string): number => {
  const match = /([+-])(\d{2}):?(\d{2})/.exec(zone);
  return match
    ? (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]))
    : 0;
};

const fromEpoch = (epochMs: number): Moment | null => {
  const date = formatDateKeyLocal(new Date(epochMs));
  return date ? { date, timeMs: epochMs } : null;
};

/**
 * A day, with its time when the text has one. `time` is a separate time column;
 * `isUtc` is for files whose times are UTC without saying so. `null` when the
 * text is no real date, or its order is unknown.
 */
export const parseMoment = (
  text: string,
  {
    order = null,
    time: timeText = '',
    isUtc = false,
  }: { order?: DateOrder | null; time?: string; isUtc?: boolean } = {}
): Moment | null => {
  const value = text.trim();
  if (EPOCH.test(value)) {
    return fromEpoch(Number(value) * (value.length === 10 ? 1000 : 1));
  }
  if (EXCEL_SERIAL.test(value)) {
    // A spreadsheet stores wall-clock time, so read it as UTC and rebuild it.
    const wall = new Date((Number(value) - EXCEL_EPOCH_DAYS) * DAY_MS);
    return buildMoment(
      {
        year: wall.getUTCFullYear(),
        month: wall.getUTCMonth() + 1,
        day: wall.getUTCDate(),
      },
      value.includes('.')
        ? wall.getUTCHours() * 3600 +
            wall.getUTCMinutes() * 60 +
            wall.getUTCSeconds()
        : null,
      isUtc ? 0 : null
    );
  }
  const { day, time } = splitTime(value);
  const parts = parseDay(day, order);
  if (!parts) {
    return null;
  }
  const clock = time ?? TIME.exec(timeText.trim());
  const zone = clock?.[5];
  return buildMoment(
    parts,
    clock && parseSeconds(clock),
    zone ? parseOffsetMinutes(zone) : isUtc ? 0 : null
  );
};

const buildMoment = (
  { year, month, day }: DayParts,
  seconds: number | null,
  offsetMinutes: number | null
): Moment | null => {
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1970 ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  if (seconds !== null && offsetMinutes !== null) {
    return fromEpoch(check.getTime() + seconds * 1000 - offsetMinutes * 60_000);
  }
  const local = new Date(year, month - 1, day, 0, 0, seconds ?? 0);
  const date = formatDateKeyLocal(new Date(year, month - 1, day));
  return date
    ? { date, timeMs: seconds === null ? null : local.getTime() }
    : null;
};

/** Whether any value names a time without saying in which time zone. */
export const hasUnzonedTime = (values: readonly string[]): boolean =>
  values.some((value) => {
    const { day, time } = splitTime(value.trim());
    return day !== '' && time !== null && !time[5];
  });

/**
 * The order of dates like 03/04/2026: what the values prove, `'unclear'` when
 * the user has to say, `null` when no value depends on it.
 */
export const detectDateOrder = (
  values: readonly string[]
): DateOrder | 'unclear' | null => {
  let isDayFirst = false;
  let isMonthFirst = false;
  let isNeeded = false;
  values.forEach((value) => {
    const match = YEAR_LAST.exec(splitTime(value.trim()).day);
    if (!match || match[2] === '.' || match[1] === match[3]) {
      return;
    }
    isNeeded = true;
    isDayFirst ||= Number(match[1]) > 12;
    isMonthFirst ||= Number(match[3]) > 12;
  });
  if (isDayFirst !== isMonthFirst) {
    return isDayFirst ? 'dmy' : 'mdy';
  }
  return isNeeded ? 'unclear' : null;
};

/**
 * Reads one column's numbers. The whole column decides whether a comma is a
 * decimal mark (82,4) or groups thousands (1,240). In a column of whole
 * numbers a point groups too (8.421 steps). `null` for no number.
 */
export const createNumberReader = (
  values: readonly string[],
  { isWhole = false }: { isWhole?: boolean } = {}
): ((text: string) => number | null) => {
  const isDecimalComma = values.some((value) => {
    const [, tail = ''] = /,(\d+)\D*$/.exec(value) ?? [];
    return tail !== '' && tail.length !== 3;
  });
  const isGroupedByPoint =
    isWhole && values.some((value) => /^\d{1,3}(?:\.\d{3})+$/.test(value));
  const [group, decimal] =
    isDecimalComma || isGroupedByPoint ? [/[.\s']/g, ','] : [/[,\s']/g, '.'];
  return (text) => {
    const match = /[-+]?\d[\d.,\s']*/.exec(text);
    if (!match) {
      return null;
    }
    const number = Number(match[0].replace(group, '').replace(decimal, '.'));
    return Number.isFinite(number) ? number : null;
  };
};

export type DurationFormat = 's' | 'min' | 'h' | 'hm' | 'ms' | 'hms';

/** The formats a duration column can be in; one entry means it is certain. */
export const detectDurationFormats = (
  header: string,
  values: readonly string[]
): DurationFormat[] => {
  const clocks = values.filter((value) => value.includes(':'));
  if (clocks.length > 0) {
    return clocks.some((value) => value.split(':').length > 2)
      ? ['hms']
      : ['hm', 'ms'];
  }
  const text = header.toLowerCase();
  if (/\b(?:s|secs?|seconds?)\b/.test(text)) {
    return ['s'];
  }
  if (/\b(?:min|mins|minutes?)\b/.test(text)) {
    return ['min'];
  }
  if (/\b(?:h|hrs?|hours?)\b/.test(text)) {
    return ['h'];
  }
  return ['s', 'min', 'h'];
};

const SECONDS_PER: Record<'s' | 'min' | 'h', number> = {
  s: 1,
  min: 60,
  h: 3600,
};

export const parseDurationSeconds = (
  text: string,
  format: DurationFormat,
  readNumber: (text: string) => number | null
): number | null => {
  if (format === 's' || format === 'min' || format === 'h') {
    const amount = readNumber(text);
    return amount === null ? null : Math.round(amount * SECONDS_PER[format]);
  }
  const parts = text.split(':').map((part) => Number(part.replace(',', '.')));
  if (parts.length < 2 || parts.some((part) => !(part >= 0))) {
    return null;
  }
  // "45:10" in a column with "1:02:03" is minutes and seconds.
  const seconds = parts.reduce((total, part) => total * 60 + part, 0);
  return Math.round(format === 'hm' ? seconds * 60 : seconds);
};
