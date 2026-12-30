import assert from 'node:assert/strict';
import process from 'node:process';
import test, { afterEach, mock } from 'node:test';

import {
  getDateKeyDayDifference,
  getTodayDateKey,
  shiftDateKey,
} from '../../src/utils/data/dateKeys.ts';
import { buildPhaseDays } from '../../src/utils/phases/phaseProgress.ts';
import { key, makePhase } from '../helpers/phasePlanFixtures.ts';

const originalTimeZone = process.env.TZ;

const useClock = (timeZone: string, now: string) => {
  process.env.TZ = timeZone;
  mock.timers.enable({ apis: ['Date'], now: new Date(now) });
};

afterEach(() => {
  mock.timers.reset();
  if (originalTimeZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTimeZone;
  }
});

// Each clock reads 10 March 2026 locally; the UTC date is 9, 10 or 11 March.
const TENTH_OF_MARCH = [
  ['UTC', '2026-03-10T12:00:00Z'],
  ['America/New_York', '2026-03-10T16:00:00Z'],
  ['America/New_York', '2026-03-11T01:00:00Z'],
  ['America/New_York', '2026-03-10T04:30:00Z'],
  ['Asia/Manila', '2026-03-09T23:00:00Z'],
  ['Asia/Manila', '2026-03-10T15:30:00Z'],
];

TENTH_OF_MARCH.forEach(([timeZone, now]) => {
  test(`a phase counts its days to the local today (${timeZone}, ${now})`, () => {
    useClock(timeZone, now);
    const today = getTodayDateKey();

    assert.equal(today, '2026-03-10');
    assert.equal(getDateKeyDayDifference('2026-03-06', today), 4);
    assert.equal(shiftDateKey(today, -4), '2026-03-06');
  });
});

[
  ['America/New_York', '2026-03-06', '2026-03-10'],
  ['America/New_York', '2026-10-30', '2026-11-03'],
  ['Europe/London', '2026-03-27', '2026-03-31'],
  ['Asia/Manila', '2026-03-27', '2026-03-31'],
].forEach(([timeZone, startDate, endDate]) => {
  test(`a phase names every day once (${timeZone}, ${startDate})`, () => {
    useClock(timeZone, '2026-12-01T12:00:00Z');
    const days = buildPhaseDays(
      makePhase({ startDate: key(startDate) }),
      { weightEntries: [], dailySnapshots: {}, tolerance: 100 },
      key(startDate),
      key(endDate),
      getTodayDateKey()
    );

    assert.equal(days.length, 5);
    assert.equal(new Set(days.map((day) => day.date)).size, 5);
    assert.equal(days.at(-1)!.date, endDate);
  });
});
