/**
 * Columns of an unknown list matched to what the app stores (pure; Node-tested
 * in tests/utils/imports/files/matchColumns.test.ts). `suggestMatch` fills in
 * what the headers make likely, the user corrects it, and `getMissing` names
 * what is still open. A unit or date order the file leaves unclear stays open.
 */
import {
  KG_PER_LB,
  KJ_PER_KCAL,
  KM_PER_MILE,
} from '../../units/unitFormatter.ts';
import { keysOf } from '../../data/typedObject.ts';
import { toMealType } from './fileFood.ts';
import { getColumn } from './fileTable.ts';
import {
  createNumberReader,
  detectDateOrder,
  detectDurationFormats,
  hasUnzonedTime,
  parseDurationSeconds,
  parseMoment,
} from './fileValues.ts';
import { toFileWorkout } from './fileWorkout.ts';
import type { ImportCandidates, ImportKind } from '../../../types/imports.ts';
import type { CardioTypeCatalog } from '../../../types/sessions.ts';
import type { FileTable } from './fileTable.ts';
import type { DateOrder, DurationFormat } from './fileValues.ts';

export const FILE_KINDS = [
  'weight',
  'bodyFat',
  'food',
  'workouts',
  'steps',
] as const satisfies readonly ImportKind[];
export type FileKind = (typeof FILE_KINDS)[number];

interface FieldInfo {
  label: string;
  /** `null` belongs to every kind. */
  kind: FileKind | null;
  isRequired?: boolean;
  /** Headers that suggest the field, the most telling pattern first. */
  patterns: readonly RegExp[];
  units?: readonly string[];
}

/** In the order the matching screen lists them. */
export const FILE_FIELDS = {
  date: {
    label: 'Date',
    kind: null,
    isRequired: true,
    patterns: [/^date$/, /^day$/, /\bdate\b/, /\btimestamp\b/, /^time$/],
  },
  time: {
    label: 'Time',
    kind: null,
    patterns: [/^time$/, /\b(?:start|logged) time\b/, /\btime of day\b/],
  },
  weight: {
    label: 'Weight',
    kind: 'weight',
    isRequired: true,
    // Not a portion's "Weight (g)".
    patterns: [
      /^(?:body ?)?weight\b(?!.*(?:trend|goal|target|\(g\)))/,
      /\bweight\b(?!.*\(g\))/,
    ],
    units: ['kg', 'lb'],
  },
  bodyFat: {
    label: 'Body fat',
    kind: 'bodyFat',
    isRequired: true,
    patterns: [/\bbody ?fat\b/, /\bfat (?:percent|%)/],
  },
  calories: {
    label: 'Calories',
    kind: 'food',
    isRequired: true,
    patterns: [/^calories\b(?!.*burn)/, /^energy\b/, /\bkcal\b/, /\bkj\b/],
    units: ['kcal', 'kJ'],
  },
  name: {
    label: 'Food name',
    kind: 'food',
    patterns: [/\bfood\b/, /^(?:item|name|description)\b/],
  },
  meal: { label: 'Meal', kind: 'food', patterns: [/\bmeal\b/, /^group$/] },
  protein: { label: 'Protein', kind: 'food', patterns: [/\bprotein\b/] },
  carbs: {
    label: 'Carbs',
    kind: 'food',
    patterns: [/^(?:total )?carb/, /\bcarb/],
  },
  fats: {
    label: 'Fat',
    kind: 'food',
    patterns: [/^(?:total )?fats?\b(?!.*%)/],
  },
  fiber: { label: 'Fiber', kind: 'food', patterns: [/\bfib(?:er|re)\b/] },
  sugars: { label: 'Sugars', kind: 'food', patterns: [/\bsugars?\b/] },
  saturatedFats: {
    label: 'Saturated fat',
    kind: 'food',
    patterns: [/\bsaturated\b/, /\bsat\b/],
  },
  sodium: {
    label: 'Sodium',
    kind: 'food',
    patterns: [/\bsodium\b/],
    units: ['mg', 'g'],
  },
  activity: {
    label: 'Activity',
    kind: 'workouts',
    patterns: [
      /\b(?:activity|workout|exercise|sport) ?type\b/,
      /^(?:activity|exercise|workout|sport|type)$/,
      /\b(?:activity|workout|exercise|sport) ?name\b/,
    ],
  },
  duration: {
    label: 'Duration',
    kind: 'workouts',
    isRequired: true,
    patterns: [
      /\bmoving time\b/,
      /\bduration\b/,
      /\belapsed time\b/,
      /\bminutes\b/,
    ],
    units: ['s', 'min', 'h', 'hm', 'ms', 'hms'],
  },
  distance: {
    label: 'Distance',
    kind: 'workouts',
    patterns: [/\bdistance\b/],
    units: ['km', 'mi', 'm'],
  },
  averageHeartRate: {
    label: 'Average heart rate',
    kind: 'workouts',
    patterns: [/\b(?:average|avg|mean)\b.*\b(?:heart ?rate|hr|pulse)\b/],
  },
  steps: {
    label: 'Steps',
    kind: 'steps',
    isRequired: true,
    patterns: [/^(?:total |daily )?steps\b/, /\bstep count\b/],
  },
} as const satisfies Record<string, FieldInfo>;

export type FileField = keyof typeof FILE_FIELDS;

export const FILE_FIELD_ORDER = keysOf(FILE_FIELDS);

const getField = (field: FileField): FieldInfo => FILE_FIELDS[field];

/** What the user sees for each unit. */
export const FILE_UNIT_LABELS: Record<string, string> = {
  hm: 'hours:minutes',
  ms: 'minutes:seconds',
  s: 'seconds',
  min: 'minutes',
  h: 'hours',
};

export interface ColumnMatch {
  kinds: readonly FileKind[];
  columns: Partial<Record<FileField, number>>;
  /** Only the units the user picked; the file's own come from `getUnits`. */
  units: Partial<Record<FileField, string>>;
  dateOrder: DateOrder | null;
  /** Times without a zone are UTC instead of this phone's time. */
  isUtc: boolean;
}

/** "Body_Weight" -> "body weight", "82.4KG" -> "82.4 kg" */
const cleanText = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .trim();

const findColumn = (
  headers: readonly string[],
  field: FileField,
  taken: ReadonlySet<number>
): number | undefined => {
  for (const pattern of getField(field).patterns) {
    const index = headers.findIndex(
      (header, column) => !taken.has(column) && pattern.test(header)
    );
    if (index >= 0) {
      return index;
    }
  }
  return undefined;
};

/** A list with one of these is about food, not about exercise. */
const FOOD_ONLY_FIELDS: readonly FileField[] = [
  'name',
  'meal',
  'protein',
  'carbs',
  'fats',
];

export const suggestMatch = (table: FileTable): ColumnMatch => {
  const headers = table.headers.map(cleanText);
  const columns: Partial<Record<FileField, number>> = {};
  const taken = new Set<number>();
  FILE_FIELD_ORDER.forEach((field) => {
    const column = findColumn(headers, field, taken);
    // An empty column says nothing, whatever its header.
    if (column !== undefined && getColumn(table, column).length > 0) {
      columns[field] = column;
      taken.add(column);
    }
  });
  const kinds = FILE_KINDS.filter((kind) =>
    FILE_FIELD_ORDER.every((field) => {
      const { kind: fieldKind, isRequired } = getField(field);
      return fieldKind !== kind || !isRequired || columns[field] !== undefined;
    })
  );
  const has = (field: FileField) => columns[field] !== undefined;
  const isLiftingLog = headers.some((header) =>
    /\b(?:reps?|sets?)\b/.test(header)
  );
  const isWorkoutList =
    has('duration') && !FOOD_ONLY_FIELDS.some((field) => has(field));
  return {
    kinds: kinds.filter(
      (kind) =>
        // The weight on the bar, not on the scale; calories burned, not eaten.
        !(kind === 'weight' && isLiftingLog) &&
        !(kind === 'food' && isWorkoutList)
    ),
    columns,
    units: {},
    dateOrder: null,
    isUtc: false,
  };
};

/** Fields that count for the ticked kinds. */
export const getActiveFields = ({ kinds }: ColumnMatch): FileField[] =>
  FILE_FIELD_ORDER.filter((field) => {
    const { kind } = getField(field);
    return kind === null || kinds.includes(kind);
  });

export const isRequiredField = (field: FileField): boolean =>
  getField(field).isRequired ?? false;

const UNIT_PATTERNS: Record<string, RegExp> = {
  kg: /\b(?:kgs?|kilograms?)\b/,
  lb: /\b(?:lbs?|pounds?)\b/,
  kcal: /\bk?cal(?:orie)?s?\b/,
  kJ: /\b(?:kj|kilojoules?)\b/,
  mg: /\bmg\b/,
  g: /\bg(?:rams?)?\b/,
  km: /\b(?:km|kilomet(?:er|re)s?)\b/,
  mi: /\bmi(?:les?)?\b/,
  m: /\b(?:m|met(?:er|re)s?)\b/,
};

/**
 * The units a field can be in. One means the header or the values say so; more
 * means the user has to choose. Empty for a field without units.
 */
export const getUnits = (
  table: FileTable,
  { columns }: ColumnMatch,
  field: FileField
): readonly string[] => {
  const column = columns[field];
  const { units } = getField(field);
  if (column === undefined || !units) {
    return [];
  }
  const header = cleanText(table.headers[column] ?? '');
  const values = getColumn(table, column);
  if (field === 'duration') {
    return detectDurationFormats(header, values);
  }
  // "82.4 kg" in the cells is as good as "Weight (kg)".
  const texts = [header, ...values.slice(0, 50).map(cleanText)];
  const named = units.filter((unit) =>
    texts.some((text) => UNIT_PATTERNS[unit]?.test(text))
  );
  return named.length === 1 ? named : units;
};

const getUnit = (
  table: FileTable,
  match: ColumnMatch,
  field: FileField
): string | null => {
  const units = getUnits(table, match, field);
  const picked = match.units[field];
  return units.length === 1
    ? (units[0] ?? null)
    : picked && units.includes(picked)
      ? picked
      : null;
};

/** `'unclear'` when the user has to say whether 03/04 is in March or April. */
export const getDateOrder = (
  table: FileTable,
  { columns }: ColumnMatch
): DateOrder | 'unclear' | null =>
  detectDateOrder(getColumn(table, columns.date));

/** Whether it matters in which time zone the file's times are. */
export const needsTimeZone = (
  table: FileTable,
  { kinds, columns }: ColumnMatch
): boolean =>
  kinds.includes('workouts') &&
  (hasUnzonedTime(getColumn(table, columns.date)) ||
    getColumn(table, columns.time).length > 0);

/** What the user still has to fill in, in the words of the screen. */
export const getMissing = (table: FileTable, match: ColumnMatch): string[] => {
  if (match.kinds.length === 0) {
    return ['what is in the file'];
  }
  const fields = getActiveFields(match);
  return [
    ...fields
      .filter(
        (field) => isRequiredField(field) && match.columns[field] === undefined
      )
      .map((field) => `the ${getField(field).label.toLowerCase()} column`),
    ...(getDateOrder(table, match) === 'unclear' && !match.dateOrder
      ? ['the date order']
      : []),
    ...fields
      .filter(
        (field) =>
          getUnits(table, match, field).length > 1 &&
          !getUnit(table, match, field)
      )
      .map((field) => `the ${getField(field).label.toLowerCase()} unit`),
  ];
};

const TO_KG: Record<string, number> = { kg: 1, lb: KG_PER_LB };
const TO_KCAL: Record<string, number> = { kcal: 1, kJ: 1 / KJ_PER_KCAL };
const TO_MG: Record<string, number> = { mg: 1, g: 1000 };
const TO_METERS: Record<string, number> = {
  m: 1,
  km: 1000,
  mi: KM_PER_MILE * 1000,
};

const FALLBACK_FOOD_NAME = 'Daily total (imported)';

/** Reads the whole list. Lines without a value for a kind are left out. */
export const readMatchedTable = (
  table: FileTable,
  match: ColumnMatch,
  {
    sourceLabel,
    cardioTypes,
    isHeartRateTracked,
  }: {
    sourceLabel: string;
    cardioTypes: CardioTypeCatalog;
    isHeartRateTracked: boolean;
  }
): ImportCandidates => {
  const { kinds, columns, isUtc } = match;
  const active = new Set(getActiveFields(match));
  const order = getDateOrder(table, match);
  const momentOptions = {
    order: order === 'unclear' ? match.dateOrder : order,
    isUtc: isUtc && needsTimeZone(table, match),
  };
  const candidates: ImportCandidates = { sourceLabel };
  const numberReaders = new Map(
    FILE_FIELD_ORDER.map((field) => [
      field,
      createNumberReader(getColumn(table, columns[field]), {
        isWhole: field === 'steps',
      }),
    ])
  );
  const factorOf = (field: FileField, factors: Record<string, number>) =>
    factors[getUnit(table, match, field) ?? ''] ?? Number.NaN;
  const kgFactor = factorOf('weight', TO_KG);
  const kcalFactor = factorOf('calories', TO_KCAL);
  const sodiumFactor = factorOf('sodium', TO_MG);
  const meterFactor = factorOf('distance', TO_METERS);
  const durationFormat = getUnit(
    table,
    match,
    'duration'
  ) as DurationFormat | null;

  table.rows.forEach((row) => {
    const text = (field: FileField): string =>
      active.has(field) ? (row[columns[field] ?? -1] ?? '') : '';
    const number = (field: FileField): number | null =>
      numberReaders.get(field)?.(text(field)) ?? null;
    const scaled = (field: FileField, factor: number): number | null => {
      const value = number(field);
      return value === null ? null : value * factor;
    };

    const moment = parseMoment(text('date'), {
      ...momentOptions,
      time: text('time'),
    });
    // The plan lists a date it cannot read, under the text of the file.
    const date = moment?.date ?? text('date');
    const timeMs = moment?.timeMs ?? null;

    if (text('weight')) {
      const value = scaled('weight', kgFactor) ?? Number.NaN;
      (candidates.weight ??= []).push({ date, timeMs, value });
    }
    if (text('bodyFat')) {
      const value = number('bodyFat') ?? Number.NaN;
      (candidates.bodyFat ??= []).push({ date, timeMs, value });
    }
    if (text('steps')) {
      const steps = number('steps') ?? Number.NaN;
      (candidates.steps ??= []).push({ date, steps });
    }
    if (kinds.includes('food') && text('calories')) {
      const meal = text('meal');
      (candidates.food ??= []).push({
        date,
        mealType: toMealType(meal),
        name:
          text('name') || (meal ? `${meal} (imported)` : FALLBACK_FOOD_NAME),
        grams: null,
        calories: scaled('calories', kcalFactor) ?? Number.NaN,
        protein: number('protein') ?? 0,
        carbs: number('carbs') ?? 0,
        fats: number('fats') ?? 0,
        fiber: number('fiber'),
        sugars: number('sugars'),
        saturatedFats: number('saturatedFats'),
        sodium: scaled('sodium', sodiumFactor),
      });
    }
    if (text('duration') && durationFormat) {
      if (!moment) {
        (candidates.problems ??= []).push({
          kind: 'workouts',
          label: date || 'No date',
          reason: "The date couldn't be read",
        });
        return;
      }
      const readNumber = numberReaders.get('duration') ?? (() => null);
      (candidates.workouts ??= []).push(
        toFileWorkout(
          {
            moment,
            name: text('activity'),
            durationSeconds:
              parseDurationSeconds(
                text('duration'),
                durationFormat,
                readNumber
              ) ?? 0,
            distanceMeters: scaled('distance', meterFactor),
            averageHeartRate: isHeartRateTracked
              ? number('averageHeartRate')
              : null,
          },
          { sourceLabel, cardioTypes }
        )
      );
    }
  });
  return candidates;
};

/** A cell of the column, so the user can tell columns apart. */
export const getSample = (table: FileTable, column: number): string =>
  getColumn(table, column)[0] ?? '';
