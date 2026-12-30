/**
 * Cronometer's own exports (pure; Node-tested in
 * tests/utils/imports/files/cronometer.test.ts): servings.csv, biometrics.csv
 * and exercises.csv. Headers as in the open-source reader `gocronometer`.
 */
import { KG_PER_LB, KJ_PER_KCAL } from '../../units/unitFormatter.ts';
import { toMealType } from './fileFood.ts';
import { createNumberReader, parseMoment } from './fileValues.ts';
import { toFileWorkout } from './fileWorkout.ts';
import type {
  ImportCandidates,
  ImportProblem,
} from '../../../types/imports.ts';
import type { CardioTypeCatalog } from '../../../types/sessions.ts';
import type { FileTable } from './fileTable.ts';

const SOURCE_LABEL = 'Cronometer';

type RowReader = (header: string) => string;

/** Numbers in these files always use a point. */
const readNumber = createNumberReader([]);

const hasHeaders = (table: FileTable, names: readonly string[]): boolean =>
  names.every((name) => table.headers.includes(name));

const KCAL_HEADER = 'Energy (kcal)';
const KJ_HEADER = 'Energy (kJ)';

const isServings = (table: FileTable) =>
  hasHeaders(table, ['Day', 'Group', 'Food Name', 'Amount']) &&
  (hasHeaders(table, [KCAL_HEADER]) || hasHeaders(table, [KJ_HEADER]));
const isBiometrics = (table: FileTable) =>
  hasHeaders(table, ['Day', 'Metric', 'Unit', 'Amount']);
const isExercises = (table: FileTable) =>
  hasHeaders(table, ['Day', 'Exercise', 'Minutes', 'Calories Burned']);

export const isCronometer = (table: FileTable): boolean =>
  isServings(table) || isBiometrics(table) || isExercises(table);

const mapRows = <Item>(
  { headers, rows }: FileTable,
  map: (read: RowReader) => Item[]
): Item[] => {
  const columns = new Map(headers.map((name, index) => [name, index]));
  return rows.flatMap((row) =>
    map((header) => row[columns.get(header) ?? -1] ?? '')
  );
};

const readMoment = (read: RowReader) =>
  parseMoment(read('Day'), { time: read('Time') });

const readServings = (table: FileTable) =>
  mapRows(table, (read) => {
    const grams = /^([\d.,]+)\s*g$/i.exec(read('Amount'));
    const kilojoules = readNumber(read(KJ_HEADER));
    const calories =
      readNumber(read(KCAL_HEADER)) ??
      (kilojoules === null ? null : kilojoules / KJ_PER_KCAL);
    return [
      {
        date: readMoment(read)?.date ?? read('Day'),
        mealType: toMealType(read('Group')),
        name: read('Food Name'),
        grams: grams?.[1] ? readNumber(grams[1]) : null,
        category: read('Category') || null,
        // Missing calories are reported by the plan, not counted as 0.
        calories: calories ?? Number.NaN,
        protein: readNumber(read('Protein (g)')) ?? 0,
        carbs: readNumber(read('Carbs (g)')) ?? 0,
        fats: readNumber(read('Fat (g)')) ?? 0,
        fiber: readNumber(read('Fiber (g)')),
        sugars: readNumber(read('Sugars (g)')),
        saturatedFats: readNumber(read('Saturated (g)')),
        sodium: readNumber(read('Sodium (mg)')),
      },
    ];
  });

const readBiometrics = (table: FileTable) => {
  const readings = mapRows(table, (read) => {
    const moment = readMoment(read);
    return [
      {
        metric: read('Metric').toLowerCase(),
        unit: read('Unit').toLowerCase(),
        amount: readNumber(read('Amount')) ?? Number.NaN,
        date: moment?.date ?? read('Day'),
        timeMs: moment?.timeMs ?? null,
      },
    ];
  });
  const isPounds = (unit: string) => /^(?:lbs?|pounds?)$/.test(unit);
  // Any other unit gives no number, which the plan reports.
  const toKg = (unit: string, amount: number) =>
    unit === 'kg' ? amount : isPounds(unit) ? amount * KG_PER_LB : Number.NaN;
  return {
    weight: readings
      .filter(({ metric }) => metric === 'weight')
      .map(({ unit, amount, date, timeMs }) => ({
        date,
        timeMs,
        value: toKg(unit, amount),
      })),
    bodyFat: readings
      .filter(({ metric }) => metric === 'body fat')
      .map(({ amount, date, timeMs }) => ({ date, timeMs, value: amount })),
  };
};

const readExercises = (
  table: FileTable,
  cardioTypes: CardioTypeCatalog,
  problems: ImportProblem[]
) =>
  mapRows(table, (read) => {
    const moment = readMoment(read);
    if (!moment) {
      problems.push({
        kind: 'workouts',
        label: read('Day') || 'No date',
        reason: "The date couldn't be read",
      });
      return [];
    }
    return [
      toFileWorkout(
        {
          moment,
          name: read('Exercise'),
          // The plan reports a workout without a duration.
          durationSeconds: Math.round((readNumber(read('Minutes')) ?? 0) * 60),
          calories: readNumber(read('Calories Burned')),
        },
        { sourceLabel: SOURCE_LABEL, cardioTypes }
      ),
    ];
  });

/** Everything the app can use from the tables `isCronometer` accepts. */
export const readCronometer = (
  tables: readonly FileTable[],
  cardioTypes: CardioTypeCatalog
): ImportCandidates => {
  const biometrics = tables.filter(isBiometrics).map(readBiometrics);
  const problems: ImportProblem[] = [];
  return {
    sourceLabel: SOURCE_LABEL,
    food: tables.filter(isServings).flatMap(readServings),
    weight: biometrics.flatMap(({ weight }) => weight),
    bodyFat: biometrics.flatMap(({ bodyFat }) => bodyFat),
    workouts: tables
      .filter(isExercises)
      .flatMap((table) => readExercises(table, cardioTypes, problems)),
    problems,
  };
};
