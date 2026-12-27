import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  applySessionTimingEdit,
  getSessionActiveMinutes,
  getSessionActiveSeconds,
  getSessionElapsedSeconds,
  hoursToSeconds,
  resolveSessionTiming,
  upgradeLegacySession,
} from '../../src/utils/sessions/sessionTiming.ts';

const DATE = '2026-04-10';
const START = new Date(2026, 3, 10, 18, 18, 0).getTime();

test('getters reject unusable durations', () => {
  for (const value of ['', null, undefined, -5, 'abc', NaN, 0]) {
    assert.equal(
      getSessionActiveSeconds({ activeDurationSeconds: value }),
      0,
      String(value)
    );
  }
  assert.equal(getSessionActiveMinutes({ activeDurationSeconds: 2712 }), 45.2);
  assert.equal(
    getSessionElapsedSeconds({
      activeDurationSeconds: 1800,
      pausedSeconds: 300,
    }),
    2100
  );
});

test('pauses push the end out without adding active time', () => {
  assert.deepEqual(
    resolveSessionTiming({
      date: DATE,
      startTime: '18:18',
      activeDurationSeconds: 1800,
      pausedSeconds: 300,
    }),
    {
      startTime: '18:18',
      startedAt: START,
      endedAt: START + 2_100_000,
      activeDurationSeconds: 1800,
      pausedSeconds: 300,
      elapsedDurationSeconds: 2100,
    }
  );
});

test('an imported start keeps its seconds until date or time moves', () => {
  const imported = {
    date: DATE,
    startTime: '18:18',
    startedAt: START + 42_000,
    activeDurationSeconds: 1800,
  };
  assert.equal(resolveSessionTiming(imported).startedAt, START + 42_000);
  assert.equal(
    resolveSessionTiming({ ...imported, startTime: '18:19' }).startedAt,
    START + 60_000
  );
  assert.equal(
    resolveSessionTiming({ ...imported, date: '2026-04-09' }).startedAt,
    new Date(2026, 3, 9, 18, 18, 0).getTime()
  );
});

test('the duration picker rounding is undone', () => {
  assert.equal(hoursToSeconds(0.33), 20 * 60);
  assert.equal(hoursToSeconds(1.25), 75 * 60);
});

test('timing edits drop the pause split and the counts of the old window', () => {
  const session = {
    date: DATE,
    startTime: '18:18',
    activeDurationSeconds: 1800,
    pausedSeconds: 300,
    metrics: {
      distanceMeters: 2500,
      recordedSteps: 3420,
      recordedStepsSource: 'watch',
      floorsClimbed: 2,
    },
  };

  const longer = applySessionTimingEdit(session, {
    activeDurationSeconds: 2400,
  });
  assert.equal(longer.pausedSeconds, 0);
  assert.deepEqual(longer.metrics, { distanceMeters: 2500 });

  const moved = applySessionTimingEdit(session, { startTime: '18:30' });
  assert.equal(moved.pausedSeconds, 300);
  assert.deepEqual(moved.metrics, { distanceMeters: 2500 });

  assert.deepEqual(
    applySessionTimingEdit(session, { startTime: '18:18' }),
    session
  );
});

test('legacy sessions of both types convert from minutes', () => {
  assert.deepEqual(upgradeLegacySession({ id: 1, duration: 75 }), {
    id: 1,
    activeDurationSeconds: 4500,
  });
  assert.deepEqual(
    upgradeLegacySession({ activeDurationSeconds: 60, duration: 9 }),
    { activeDurationSeconds: 60 }
  );
});

test('no source file reads a duration off a session directly', () => {
  const offenders: string[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(path);
      } else if (
        /\.[jt]sx?$/.test(entry.name) &&
        !/\.spec\./.test(entry.name)
      ) {
        const source = readFileSync(path, 'utf8');
        if (
          /\b(?:\w*[sS]ession|draft|\w*[fF]avourite|existing|sanitized)\??\.(?:duration|durationHours)\b/.test(
            source
          )
        ) {
          offenders.push(path);
        }
      }
    }
  };
  visit('src');
  assert.deepEqual(offenders, []);
});
