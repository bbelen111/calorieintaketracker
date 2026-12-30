import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';

import { installWindowStorage } from '../helpers/capacitorShims.ts';
import type { ImportCandidates } from '../../src/types/imports.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type { UserData } from '../../src/types/userData.ts';

// The database adapter looks for `window` when it is first imported.
installWindowStorage();

const { getDatabase } = await import('../../src/utils/data/historyDatabase.ts');
const { loadImportBatches } =
  await import('../../src/utils/data/importBatchesDatabase.ts');
const { loadAllSessionDetails } =
  await import('../../src/utils/data/sessionDetailsDatabase.ts');
const { getDefaultEnergyMapData, resetPersistenceTracking } =
  await import('../../src/utils/data/storage.ts');
const { getTodayDateKey, shiftDateKey } =
  await import('../../src/utils/data/dateKeys.ts');
const { calculateBMR } =
  await import('../../src/utils/calculations/calculations.ts');
const { getDefaultSelection, planImport, resolveImportWrite } =
  await import('../../src/utils/imports/planImport.ts');
const { useEnergyMapStore } =
  await import('../../src/store/useEnergyMapStore.ts');

const get = () => useEnergyMapStore.getState();
const INITIAL = useEnergyMapStore.getInitialState();
const daysAgo = (days: number) => shiftDateKey(getTodayDateKey(), -days)!;

const seed = (overrides: Record<string, unknown> = {}) => {
  const userData = { ...getDefaultEnergyMapData(), ...overrides } as UserData;
  useEnergyMapStore.setState({ ...INITIAL, isLoaded: true, userData }, true);
};

const food = (date: string, name = 'Rice', calories = 2000) => ({
  date,
  mealType: 'lunch',
  name,
  grams: null,
  calories,
  protein: 100,
  carbs: 200,
  fats: 60,
});

const importAll = (
  candidates: Partial<ImportCandidates>,
  { withClashes = false } = {}
) => {
  const plan = planImport(
    { sourceLabel: 'Test', ...candidates },
    get().userData
  );
  const ids = withClashes
    ? new Set(plan.items.map(({ id }) => id))
    : getDefaultSelection(plan);
  return get().applyImportBatch(
    resolveImportWrite(plan, ids, { cardioTypes: get().cardioTypes })
  );
};

const countWrites = async (run: () => Promise<unknown>) => {
  let writes = 0;
  const stop = useEnergyMapStore.subscribe(() => {
    writes += 1;
  });
  await run();
  stop();
  return writes;
};

/** Everything but the bookkeeping today's own snapshot changes. */
const comparable = ({ dailySnapshots, ...rest }: UserData) => {
  const past = { ...dailySnapshots };
  delete past[getTodayDateKey()];
  return JSON.parse(JSON.stringify({ ...rest, past }));
};

test.beforeEach(async () => {
  resetPersistenceTracking();
  await Promise.all(getDatabase()!.tables.map((table) => table.clear()));
  seed();
});

test('a year of data is saved in at most two store writes', async () => {
  const dates = Array.from({ length: 365 }, (_, index) => daysAgo(index + 1));
  const writes = await countWrites(() =>
    importAll({
      food: dates.map((date) => food(date)),
      weight: dates.map((date) => ({ date, value: 80 })),
      steps: dates.map((date) => ({ date, steps: 8000 })),
    })
  );
  assert.ok(writes <= 2, `${writes} writes`);
  assert.equal(get().userData.weightEntries.length, 365);
  assert.equal(get().userData.weight, 80);
  assert.equal(get().userData.dailySnapshots[daysAgo(200)].stepCount, 8000);
});

test('imported days are priced at the weight and goal of their time', async () => {
  seed({
    weight: 70,
    selectedGoal: 'aggressive_cut',
    customTdeeModifierEnabled: true,
    customTdeeModifierPercent: 10,
    weightEntries: [
      { date: daysAgo(100), weight: 90 },
      { date: daysAgo(1), weight: 70 },
    ],
  });
  await importAll({ food: [food(daysAgo(60))] });
  const snapshot = get().userData.dailySnapshots[daysAgo(60)];
  assert.equal(snapshot.bmr, calculateBMR({ ...get().userData, weight: 90 }));
  assert.equal(snapshot.goalAtSnapshot, 'maintenance');
  assert.equal(snapshot.goalTarget, 0);
  assert.equal(snapshot.customTdeeModifierPercent, 0);
  assert.equal(snapshot.macroTargets, null);
  assert.equal(snapshot.intake, 2000);
});

test('steps alone never create a day with zero intake', async () => {
  await importAll({ steps: [{ date: daysAgo(3), steps: 8000 }] });
  assert.equal(get().userData.stepEntries.length, 1);
  assert.equal(get().userData.dailySnapshots[daysAgo(3)], undefined);
});

test('undo puts everything back, replaced records included', async () => {
  const day = daysAgo(5);
  seed({
    weight: 75,
    weightEntries: [{ date: day, weight: 75 }],
    nutritionData: {
      [day]: { lunch: [{ ...food(day, 'Mine', 500), id: 7 }] },
    },
  });
  get().upsertDailySnapshot(day);
  const before = comparable(get().userData);

  const result = await importAll(
    {
      weight: [
        { date: day, value: 80 },
        { date: daysAgo(4), value: 81 },
      ],
      bodyFat: [{ date: day, value: 20 }],
      food: [food(day), food(daysAgo(4))],
      steps: [{ date: day, steps: 5000 }],
      heartRate: [{ date: day, avgHr: 70 }],
      workouts: [
        {
          key: 'w1',
          kind: 'cardio',
          date: day,
          startMs: null,
          label: 'Run',
          type: 'road_run',
          draft: { startTime: '08:00', activeDurationSeconds: 1800 },
          details: {
            laps: [{ index: 0, startOffsetSeconds: 0, durationSeconds: 60 }],
          },
        },
      ],
    },
    { withClashes: true }
  );
  assert.equal(result!.canUndo, true);
  assert.deepEqual(result!.batch.counts, {
    weight: 2,
    bodyFat: 1,
    food: 2,
    steps: 1,
    heartRate: 1,
    workouts: 1,
  });
  assert.equal(get().userData.weight, 81);
  assert.equal(get().userData.nutritionData[day].lunch[0].name, 'Rice');
  assert.equal((await loadAllSessionDetails())!.length, 1);

  assert.equal(await get().undoImportBatch(result!.batch.id), true);
  assert.deepEqual(comparable(get().userData), before);
  assert.equal((await loadAllSessionDetails())!.length, 0);
  assert.deepEqual(await loadImportBatches(), []);
  assert.equal(await get().undoImportBatch(result!.batch.id), false);
});

test('undo keeps what the user changed after the import', async () => {
  const day = daysAgo(5);
  const result = await importAll({
    weight: [
      { date: day, value: 80 },
      { date: daysAgo(4), value: 81 },
    ],
    food: [food(day, 'Rice'), food(day, 'Beans')],
  });
  get().saveWeightEntry({ date: day, weight: 79 });
  const [rice] = get().userData.nutritionData[day].lunch;
  get().updateFoodEntry(day, 'lunch', { ...rice, calories: 900 });

  await get().undoImportBatch(result!.batch.id);
  assert.deepEqual(get().userData.weightEntries, [{ date: day, weight: 79 }]);
  assert.deepEqual(
    get().userData.nutritionData[day].lunch.map(({ name }) => name),
    ['Rice']
  );
  assert.equal(get().userData.dailySnapshots[day].intake, 900);
});

test('importing the same data twice adds nothing', async () => {
  const candidates = {
    weight: [{ date: daysAgo(2), value: 80 }],
    food: [food(daysAgo(2))],
    steps: [{ date: daysAgo(2), steps: 8000 }],
  };
  await importAll(candidates);
  const plan = planImport(
    { sourceLabel: 'Test', ...candidates },
    get().userData
  );
  assert.deepEqual(
    plan.items.map(({ status }) => status),
    ['same', 'same', 'same']
  );
});

test('a failed save changes nothing', async () => {
  const table = getDatabase()!.table('historyDocuments').constructor.prototype;
  const { bulkPut } = table;
  const { warn } = console;
  const before = get().userData;
  table.bulkPut = () => Promise.reject(new Error('disk full'));
  console.warn = () => {};
  try {
    assert.equal(
      await importAll({ weight: [{ date: daysAgo(2), value: 80 }] }),
      null
    );
  } finally {
    table.bulkPut = bulkPut;
    console.warn = warn;
  }
  assert.equal(get().userData, before);
  assert.deepEqual(await loadImportBatches(), []);
});

test('a change made while the import is saving is not lost', async () => {
  const pending = importAll({ weight: [{ date: daysAgo(2), value: 80 }] });
  get().saveWeightEntry({ date: daysAgo(1), weight: 79 });
  await pending;
  assert.deepEqual(
    get().userData.weightEntries.map(({ weight }) => weight),
    [80, 79]
  );
});

test('restoring a full backup clears the undo records', async () => {
  await importAll({ weight: [{ date: daysAgo(2) as DateKey, value: 80 }] });
  assert.equal((await loadImportBatches()).length, 1);
  await get().importUserData(getDefaultEnergyMapData(), []);
  assert.deepEqual(await loadImportBatches(), []);
});
