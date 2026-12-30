import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { cardioTypes } from '../../../../src/constants/cardio/cardioTypes.ts';
import {
  MAX_FILE_WORKOUTS,
  readActivityFiles,
} from '../../../../src/utils/imports/files/activityFiles.ts';
import { readImportFile } from '../../../../src/utils/imports/files/readImportFile.ts';
import { createFit, toFitTime } from './fitFixture.ts';
import { createZip } from './zipFixture.ts';
import type { UserData } from '../../../../src/types/userData.ts';

const FIRST = Date.UTC(2026, 5, 1, 6);
const DAY_MS = 86_400_000;

const ride = (day: number) => {
  const start = toFitTime(new Date(FIRST + day * DAY_MS));
  return createFit([
    { message: 18, fields: { 253: start, 2: start, 5: 2, 7: 1_800_000 } },
  ]);
};
const gpx = (day: number) => {
  const iso = (ms: number) => new Date(FIRST + day * DAY_MS + ms).toISOString();
  return `<gpx><trk><trkseg><trkpt lat="1" lon="2"><time>${iso(0)}</time></trkpt><trkpt lat="1.01" lon="2"><time>${iso(600_000)}</time></trkpt></trkseg></trk></gpx>`;
};

const open = async (name: string, content: BlobPart) => {
  const file = await readImportFile(new File([content], name));
  assert.equal(file.kind, 'activities');
  return file as Extract<typeof file, { kind: 'activities' }>;
};

const read = (
  files: Parameters<typeof readActivityFiles>[0],
  options: Partial<Parameters<typeof readActivityFiles>[1]> = {}
) =>
  readActivityFiles(files, {
    sourceLabel: 'export.zip',
    userData: {} as UserData,
    cardioTypes,
    isHeartRateTracked: true,
    ...options,
  });

test('a single workout is recognised by its content, packed or not', async () => {
  for (const [name, content] of [
    ['ride.fit', ride(0)],
    ['document', ride(0)],
    ['ride.fit.gz', new Uint8Array(gzipSync(ride(0)))],
  ] as const) {
    const { files } = await open(name, content);
    const { workouts, problems } = await read(files);
    assert.equal(workouts[0]?.type, 'bike_outdoor', name);
    assert.deepEqual(problems, []);
  }
});

test('a zip is read newest first; a file without a workout is named', async () => {
  const { files, listCount } = await open(
    'export.zip',
    createZip({
      'activities.csv': 'Activity ID,Activity Type\n9,Run\n',
      'activities/9.gpx': gpx(1),
      'activities/10.gpx': gpx(2),
      'routes/plan.gpx': '<gpx><rte/></gpx>',
    })
  );
  assert.equal(listCount, 1);
  const { workouts, problems, hasMore } = await read(files);
  assert.deepEqual(
    workouts.map(({ date }) => date),
    ['2026-06-03', '2026-06-02']
  );
  assert.deepEqual(problems, [
    {
      kind: 'workouts',
      label: 'plan.gpx',
      reason: 'It holds no recorded workout',
    },
  ]);
  assert.equal(hasMore, false);
});

test('one damaged file does not stop the others', async () => {
  const { workouts, problems } = await read([
    { name: 'bad.fit', read: async () => ride(0).slice(0, 40) },
    { name: 'good.fit', read: async () => ride(1) },
  ]);
  assert.equal(workouts.length, 1);
  assert.match(problems[0]?.reason ?? '', /damaged/);
});

test('stops at the limit, not counting what is in the app already', async () => {
  const files = Array.from({ length: MAX_FILE_WORKOUTS + 2 }, (_, day) => ({
    name: `${day}.fit`,
    read: async () => ride(-day),
  }));
  const all = await read(files);
  assert.equal(all.workouts.length, MAX_FILE_WORKOUTS);
  assert.equal(all.hasMore, true);

  const cardioSessions = all.workouts.map(({ key }) => ({
    healthWorkoutId: key,
  }));
  const rest = await read(files, {
    userData: { cardioSessions } as unknown as UserData,
  });
  assert.equal(rest.workouts.length, MAX_FILE_WORKOUTS + 2);
  assert.equal(rest.hasMore, false);
});

test('cancelling ends the read', async () => {
  const controller = new AbortController();
  const { workouts } = await read(
    [0, 1, 2].map((day) => ({
      name: `${day}.fit`,
      read: async () => ride(day),
    })),
    {
      signal: controller.signal,
      onProgress: (done) => done === 1 && controller.abort(),
    }
  );
  assert.equal(workouts.length, 2);
});
