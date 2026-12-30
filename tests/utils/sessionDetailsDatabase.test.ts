import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import Dexie from 'dexie';

import { installWindowStorage } from '../helpers/capacitorShims.ts';
import type {
  CardioSession,
  SessionDetailsRecord,
} from '../../src/types/sessions.ts';

/** The answer for a file that reads well. */
type ParsedExport = Extract<
  ReturnType<typeof parseFullExportText>,
  { data: unknown }
>;

// The adapter looks for `window` and `indexedDB` when it is first imported, so
// the app modules load after both exist, over a database left by version 1.
installWindowStorage();

const TODAY = new Date().toLocaleDateString('sv-SE');
const LAPS = {
  laps: [{ index: 0, startOffsetSeconds: 0, durationSeconds: 60 }],
};

const oldDb = new Dexie('energyMapHistory');
oldDb.version(1).stores({ historyDocuments: '&id, updatedAt' });
await oldDb.table('historyDocuments').put({
  id: 'weightEntries:2026-03-01',
  payload: { date: '2026-03-01', weight: 80 },
  updatedAt: 1,
});
oldDb.close();

const { getDatabase, loadAllHistoryDocuments } =
  await import('../../src/utils/data/historyDatabase.ts');
const {
  loadAllSessionDetails,
  loadSessionDetails,
  pruneSessionDetails,
  replaceAllSessionDetails,
  saveSessionDetails,
} = await import('../../src/utils/data/sessionDetailsDatabase.ts');
const { didHistoryLoad, getDefaultEnergyMapData, loadEnergyMapData } =
  await import('../../src/utils/data/storage.ts');
const { buildFullExportPayload, parseFullExportText } =
  await import('../../src/utils/data/fullExport.ts');
const { useEnergyMapStore } =
  await import('../../src/store/useEnergyMapStore.ts');
const get = () => useEnergyMapStore.getState();
const table = () => getDatabase()!.table('sessionDetails');
const storedIds = async () =>
  (await loadAllSessionDetails())!.map(({ id }) => id).sort();

const failTable = async <T>(name: string, run: () => Promise<T>) => {
  const target = getDatabase()!.table(name).constructor.prototype;
  const { toArray } = target;
  const { warn } = console;
  target.toArray = () => Promise.reject(new Error('disk'));
  console.warn = () => {};
  try {
    return await run();
  } finally {
    target.toArray = toArray;
    console.warn = warn;
  }
};

const cardio = (fields: Record<string, unknown> = {}) =>
  ({
    date: TODAY,
    startTime: '08:00',
    type: 'road_run',
    activeDurationSeconds: 1800,
    ...fields,
  }) as CardioSession;

test.beforeEach(() => table().clear());

test('upgrading from version 1 keeps history and adds the table', async () => {
  const { documents } = await loadAllHistoryDocuments();
  assert.deepEqual(
    documents.map(({ id }) => id),
    ['weightEntries:2026-03-01']
  );
  assert.equal(getDatabase()!.verno, 3);
  assert.deepEqual(await loadAllSessionDetails(), []);
});

test('details round trip; a missing or empty record is null', async () => {
  assert.equal(await saveSessionDetails('crd_1', LAPS), true);
  assert.deepEqual((await loadSessionDetails('crd_1'))!.laps, LAPS.laps);
  assert.equal(await loadSessionDetails('nope'), null);
  assert.equal(await saveSessionDetails('crd_2', { laps: [] }), false);
  assert.equal(await loadSessionDetails('crd_2'), null);
});

test('prune removes only old records without a session', async () => {
  await table().bulkPut([
    { id: 'orphan', updatedAt: 1, ...LAPS },
    { id: 'kept', updatedAt: 1, ...LAPS },
    { id: 'draft:x', updatedAt: 1, ...LAPS },
  ]);
  const appStartedAt = Date.now();
  await saveSessionDetails('being-saved', LAPS);
  assert.equal(
    await pruneSessionDetails({ getSessionIds: () => ['kept'], appStartedAt }),
    1
  );
  assert.deepEqual(await storedIds(), ['being-saved', 'draft:x', 'kept']);
});

test('a failed history read is not reported as loaded', async () => {
  await loadEnergyMapData();
  assert.equal(didHistoryLoad(), true);
  await failTable('historyDocuments', loadEnergyMapData);
  assert.equal(didHistoryLoad(), false);
});

test('an unreadable table is told apart from an empty one', async () => {
  assert.equal(await failTable('sessionDetails', loadAllSessionDetails), null);
});

test('the store writes, keeps, drops and deletes details with the session', async () => {
  await get().addCardioSession(cardio(), LAPS);
  const [session] = get().userData.cardioSessions;
  assert.equal(session.hasDetails, true);
  assert.deepEqual(await storedIds(), [session.id]);

  // Without details the write is synchronous.
  get().updateCardioSession(session.id, cardio({ title: 'Easy' }));
  assert.equal(get().userData.cardioSessions[0].title, 'Easy');
  assert.equal(get().userData.cardioSessions[0].hasDetails, true);

  await get().updateCardioSession(
    session.id,
    cardio({ activeDurationSeconds: 2400 }),
    LAPS
  );
  assert.equal(get().userData.cardioSessions[0].hasDetails, true);

  await get().updateCardioSession(session.id, cardio());
  assert.equal('hasDetails' in get().userData.cardioSessions[0], false);
  assert.deepEqual(await storedIds(), []);

  await get().addTrainingSession(
    { date: TODAY, type: 'trainingtype_1', activeDurationSeconds: 60 },
    LAPS
  );
  const [training] = get().userData.trainingSessions;
  assert.deepEqual(await storedIds(), [training.id]);
  get().removeTrainingSession(training.id);
  assert.deepEqual(await storedIds(), []);
});

test('a v2 backup restores its details; a v1 backup clears old ones', async () => {
  const data = {
    ...getDefaultEnergyMapData(),
    cardioSessions: [cardio({ id: 'crd_9', hasDetails: true })],
  };
  await replaceAllSessionDetails([
    { id: 'crd_9', ...LAPS },
    { id: 'deleted-session', ...LAPS },
  ]);
  const file = JSON.stringify(
    buildFullExportPayload(
      data,
      new Date(),
      (await loadAllSessionDetails()) as SessionDetailsRecord[]
    )
  );
  const parsed = parseFullExportText(file) as ParsedExport;
  assert.deepEqual(
    parsed.sessionDetails.map(({ id }) => id),
    ['crd_9']
  );

  await table().clear();
  await saveSessionDetails('pre-restore', LAPS);
  assert.equal(
    await get().importUserData(parsed.data, parsed.sessionDetails),
    true
  );
  assert.deepEqual(await storedIds(), ['crd_9']);
  assert.deepEqual((await loadSessionDetails('crd_9'))!.laps, LAPS.laps);

  const v1 = parseFullExportText(
    JSON.stringify({ app: 'Energy Map', formatVersion: 1, data })
  ) as ParsedExport;
  assert.equal(await get().importUserData(v1.data, v1.sessionDetails), true);
  assert.deepEqual(await storedIds(), []);
  assert.equal(await loadSessionDetails('crd_9'), null);

  // Developer tools replace this device's own data and keep its records.
  await saveSessionDetails('crd_9', LAPS);
  await get().importUserData(data);
  assert.deepEqual(await storedIds(), ['crd_9']);
});
