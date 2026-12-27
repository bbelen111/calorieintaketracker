import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeSessionDetails } from '../../src/utils/sessions/sessionDetails.ts';

test('keeps usable parts and drops the rest', () => {
  assert.deepEqual(
    normalizeSessionDetails({
      pauseIntervals: [
        { pausedAt: 1000, resumedAt: 2000 },
        { pausedAt: 3000, resumedAt: 3000 },
      ],
      laps: [
        { startOffsetSeconds: 0, durationSeconds: 0 },
        {
          startOffsetSeconds: 0,
          durationSeconds: 610,
          distanceMeters: 1000,
          avgPowerWatts: null,
          madeUp: 1,
        },
      ],
      telemetry: {
        sampleIntervalSeconds: 5,
        t: [0, 5, 10],
        hr: [120, null, 130],
        speedMps: [1, 2],
        powerW: [null, null, null],
      },
      route: { polylines: ['abc'], bounds: { minLat: 1 } },
      madeUp: true,
    } as Parameters<typeof normalizeSessionDetails>[0]),
    {
      pauseIntervals: [{ pausedAt: 1000, resumedAt: 2000 }],
      laps: [
        {
          index: 0,
          startOffsetSeconds: 0,
          durationSeconds: 610,
          distanceMeters: 1000,
        },
      ],
      telemetry: {
        t: [0, 5, 10],
        sampleIntervalSeconds: 5,
        hr: [120, null, 130],
      },
    }
  );
});

test('nothing worth storing is null, never a throw', () => {
  [
    null,
    undefined,
    'x',
    {},
    { laps: 'x', pauseIntervals: [null], telemetry: { t: 5 }, route: 3 },
    { telemetry: { t: [0, 1], hr: [null, null] } },
  ].forEach((details) =>
    assert.equal(
      normalizeSessionDetails(
        details! as Parameters<typeof normalizeSessionDetails>[0]
      ),
      null
    )
  );
});
