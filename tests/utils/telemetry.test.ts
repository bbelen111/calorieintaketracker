import assert from 'node:assert/strict';
import test from 'node:test';

import {
  averageOverActiveTime,
  buildTelemetry,
  getActiveSegments,
} from '../../src/utils/sessions/telemetry.ts';
import type { TelemetrySample, TimeWindow } from '../../src/types/sessions.ts';

const at = (seconds: number) => 1_000_000 + seconds * 1000;
const windowOf = (seconds: number) => ({ startMs: at(0), endMs: at(seconds) });
const everySecond = (
  from: number,
  to: number,
  value: number | ((second: number) => number)
): TelemetrySample[] =>
  Array.from({ length: to - from + 1 }, (_, index) => [
    at(from + index),
    typeof value === 'function' ? value(from + index) : value,
  ]);

test('active segments are the stretches between pauses', () => {
  const pause = (from: number, to: number) => ({
    startMs: at(from),
    endMs: at(to),
  });
  const segments = (pauses: TimeWindow[]) =>
    getActiveSegments(windowOf(100), pauses).map(({ startMs, endMs }) => [
      (startMs - at(0)) / 1000,
      (endMs - at(0)) / 1000,
    ]);
  assert.deepEqual(segments([]), [[0, 100]]);
  assert.deepEqual(segments([pause(20, 30), pause(60, 100)]), [
    [0, 20],
    [30, 60],
  ]);
  assert.deepEqual(segments([pause(0, 100)]), []);
});

test('no bucket crosses a pause, and the pause is an explicit gap', () => {
  const segments = getActiveSegments(windowOf(60), [
    { startMs: at(12), endMs: at(40) },
  ]);
  const telemetry = buildTelemetry(segments, {
    // 100 before the pause, 80 during it, 160 after.
    hr: everySecond(0, 60, (s) => (s <= 12 ? 100 : s < 40 ? 80 : 160)),
    speedMps: [],
  });
  assert.deepEqual(telemetry, {
    sampleIntervalSeconds: 5,
    t: [0, 5, 10, 12, 12, 17, 22, 27],
    hr: [100, 100, 100, null, 160, 160, 160, 160],
  });
});

test('missing samples stay null and long sessions are capped', () => {
  const [segment] = getActiveSegments(windowOf(20), []);
  assert.deepEqual(
    buildTelemetry([segment], {
      hr: [
        [at(1), 100],
        [at(16), 120],
      ],
      altitudeM: [[at(6), null as unknown as number]],
    })!.hr,
    [100, null, null, 120]
  );

  const hours = buildTelemetry(getActiveSegments(windowOf(4 * 3600), []), {
    speedMps: everySecond(0, 4 * 3600, 2.345678),
  });
  assert.equal(hours!.t.length, 720);
  assert.equal(hours!.speedMps![0], 2.35);
  assert.equal(buildTelemetry([segment], { hr: undefined }), null);
});

test('an average needs samples over most of the active time', () => {
  const segments = getActiveSegments(windowOf(600), [
    { startMs: at(300), endMs: at(400) },
  ]);
  // The spike during the pause does not count.
  assert.equal(
    averageOverActiveTime(
      segments,
      everySecond(0, 600, (s) => (s > 300 && s < 400 ? 900 : 200))
    ),
    200
  );
  assert.equal(averageOverActiveTime(segments, everySecond(0, 120, 200)), null);
  assert.equal(averageOverActiveTime(segments, []), null);
});
