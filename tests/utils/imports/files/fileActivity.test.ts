import assert from 'node:assert/strict';
import test from 'node:test';
import { cardioTypes } from '../../../../src/constants/cardio/cardioTypes.ts';
import { ImportFileError } from '../../../../src/utils/imports/files/importFileError.ts';
import { toActivityCandidate } from '../../../../src/utils/imports/files/fileActivity.ts';
import { parseFit } from '../../../../src/utils/imports/files/parseFit.ts';
import {
  parseGpx,
  parseTcx,
} from '../../../../src/utils/imports/files/parseTrack.ts';
import { createFit, toFitTime } from './fitFixture.ts';
import type { FileActivity } from '../../../../src/utils/imports/files/fileActivity.ts';
import type { UserData } from '../../../../src/types/userData.ts';
import type { FitMessage } from './fitFixture.ts';

const START = new Date('2026-06-01T05:00:00Z');
const at = (seconds: number) => START.getTime() + seconds * 1000;
const iso = (seconds: number) => new Date(at(seconds)).toISOString();
const start = toFitTime(START);

/** Ten minutes with a two-minute pause in the middle. */
const fitRun: FitMessage[] = [
  { message: 21, fields: { 253: start, 0: 0, 1: 0 } },
  ...Array.from({ length: 11 }, (_, index): FitMessage => ({
    message: 20,
    fields: {
      253: start + index * 60,
      0: Math.round(((14.5 + index / 1000) * 2 ** 31) / 180),
      1: Math.round((-121 * 2 ** 31) / 180),
      2: (100 + index + 500) * 5,
      3: 140,
      6: 3000,
    },
  })),
  { message: 21, fields: { 253: start + 240, 0: 0, 1: 4 } },
  { message: 21, fields: { 253: start + 360, 0: 0, 1: 0 } },
  {
    message: 18,
    fields: {
      253: start + 600,
      2: start,
      5: 1,
      6: 0,
      7: 600_000,
      8: 480_000,
      9: 150_000,
      11: 120,
    },
  },
];

const only = (activities: FileActivity[]): FileActivity => {
  assert.equal(activities.length, 1);
  return activities[0]!;
};

test('FIT: times, pause, totals and samples, in either byte order', () => {
  [true, false].forEach((isLittle) => {
    const run = only(parseFit(createFit(fitRun, { isLittle })));
    assert.equal(run.workoutType, 'running');
    assert.deepEqual([run.startMs, run.endMs], [at(0), at(600)]);
    assert.equal(run.durationSeconds, 480);
    assert.equal(run.distanceMeters, 1500);
    assert.equal(run.calories, 120);
    // The watch wrote no climb: unknown, not flat.
    assert.equal(run.elevationGainMeters, null);
    assert.deepEqual(run.pauses, [{ startMs: at(240), endMs: at(360) }]);
    assert.deepEqual(run.heartRate[0], [at(0), 140]);
    assert.deepEqual(run.speed[1], [at(60), 3]);
    assert.deepEqual(run.power, []);
    const [point] = run.route;
    assert.ok(Math.abs(point!.lat - 14.5) < 1e-6);
    assert.ok(Math.abs(point!.lng + 121) < 1e-6);
    assert.equal(point!.altitude, 100);
  });
});

test('FIT: sub sport decides, a transition is no workout', () => {
  const session = (sport: number, sub: number): FitMessage => ({
    message: 18,
    fields: { 253: start, 2: start, 5: sport, 6: sub, 7: 60_000 },
  });
  const types = parseFit(
    createFit([session(4, 15), session(3, 0), session(10, 20), session(99, 0)])
  ).map(({ workoutType }) => workoutType);
  assert.deepEqual(types, ['elliptical', 'strengthTraining', 'other']);
});

test('FIT: a cut file counts only when its workout was finished', () => {
  const bytes = createFit(fitRun);
  assert.throws(() => parseFit(bytes.slice(0, 200)), ImportFileError);
  // Strava's app states a few bytes more than it writes.
  assert.equal(parseFit(bytes.slice(0, -2)).length, 1);
  new DataView(bytes.buffer).setUint32(4, bytes.length + 5, true);
  assert.equal(parseFit(bytes).length, 1);
});

test('FIT: several recordings in one file', () => {
  const bytes = createFit(fitRun);
  assert.equal(parseFit(new Uint8Array([...bytes, ...bytes])).length, 2);
});

const GPX = `<?xml version="1.0"?>
<gpx xmlns:gpxtpx="x"><metadata><time>${iso(0)}</time></metadata>
<trk><name>Lunch &amp; hills</name><type>running</type>
<trkseg>
<trkpt lat="14.500" lon="121.0"><ele>10</ele><time>${iso(0)}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>130</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions></trkpt>
<trkpt lat='14.509' lon='121.0'><time>${iso(300)}</time></trkpt>
</trkseg>
<trkseg><trkpt lat="14.509" lon="121.0"><time>${iso(400)}</time></trkpt>
<trkpt lat="14.518" lon="121.0"><time>${iso(700)}</time><extensions><gpxtpx:hr>150</gpxtpx:hr></extensions></trkpt></trkseg>
</trk></gpx>`;

test('GPX: a gap between segments is a pause, distance comes from the points', () => {
  const run = only(parseGpx(GPX));
  assert.equal(run.title, 'Lunch & hills');
  assert.equal(run.workoutType, 'running');
  assert.deepEqual(run.pauses, [{ startMs: at(300), endMs: at(400) }]);
  // 0.018 degrees of latitude.
  assert.ok(Math.abs(run.distanceMeters! - 2001.5) < 1);
  assert.deepEqual(run.heartRate, [
    [at(0), 130],
    [at(700), 150],
  ]);
  assert.equal(run.route[1]?.altitude, null);
});

test('GPX: a planned route is no workout', () => {
  assert.deepEqual(
    parseGpx('<trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk>'),
    []
  );
});

const TCX = `<TrainingCenterDatabase><Activities><Activity Sport="Biking"><Id>${iso(0)}</Id>
<Lap StartTime="${iso(0)}"><TotalTimeSeconds>300.0</TotalTimeSeconds><DistanceMeters>2000</DistanceMeters><Calories>60</Calories><AverageHeartRateBpm><Value>120</Value></AverageHeartRateBpm>
<Track><Trackpoint><Time>${iso(0)}</Time><Position><LatitudeDegrees>14.5</LatitudeDegrees><LongitudeDegrees>121</LongitudeDegrees></Position><DistanceMeters>0</DistanceMeters><HeartRateBpm><Value>118</Value></HeartRateBpm><Extensions><ns3:TPX><ns3:Speed>6.5</ns3:Speed><ns3:Watts>180</ns3:Watts></ns3:TPX></Extensions></Trackpoint>
<Trackpoint><Time>${iso(300)}</Time><DistanceMeters>2000</DistanceMeters></Trackpoint></Track></Lap>
<Lap StartTime="${iso(300)}"><TotalTimeSeconds>200</TotalTimeSeconds><DistanceMeters>1500</DistanceMeters><Calories>40</Calories><Track><Trackpoint><Time>${iso(500)}</Time></Trackpoint></Track></Lap>
<Notes>Windy</Notes></Activity></Activities></TrainingCenterDatabase>`;

test('TCX: totals are the sum of the laps', () => {
  const ride = only(parseTcx(TCX));
  assert.equal(ride.workoutType, 'cycling');
  assert.deepEqual(
    [ride.durationSeconds, ride.distanceMeters, ride.calories, ride.notes],
    [500, 3500, 100, 'Windy']
  );
  assert.equal(ride.laps.length, 2);
  assert.deepEqual(ride.heartRate, [[at(0), 118]]);
  assert.deepEqual(ride.speed, [[at(0), 6.5]]);
  assert.deepEqual(ride.power, [[at(0), 180]]);
});

const toCandidate = (activity: FileActivity, isHeartRateTracked: boolean) =>
  toActivityCandidate(activity, {
    sourceLabel: 'run.fit',
    userData: { age: 30, gender: 'male' } as unknown as UserData,
    cardioTypes,
    isHeartRateTracked,
  });

test('an activity becomes the session a health import would make', () => {
  const run = only(parseFit(createFit(fitRun)));
  const { key, type, draft, details } = toCandidate(run, true);
  assert.equal(key, `file:${at(0)}:running`);
  assert.equal(type, 'road_run');
  assert.equal(draft.heartRateSource, 'file');
  assert.equal(draft.averageHeartRate, 140);
  assert.equal(draft.activeDurationSeconds, 480);
  assert.equal(draft.pausedSeconds, 120);
  assert.equal(draft.importMeta?.sourceLabel, 'run.fit');
  // Split at the pause.
  assert.equal(details?.route?.polylines.length, 2);
});

test('with heart-rate tracking off nothing of it is stored', () => {
  const run = only(parseFit(createFit(fitRun)));
  const { draft, details } = toCandidate(run, false);
  assert.equal(draft.averageHeartRate, undefined);
  assert.equal(details?.telemetry?.hr, undefined);
});
