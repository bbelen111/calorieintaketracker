import assert from 'node:assert/strict';
import process from 'node:process';
import test, { afterEach, mock } from 'node:test';

import {
  calculatePhaseMetrics,
  getPhaseCalendarData,
  getPhaseDayNumber,
} from '../../src/utils/phases/phases.ts';
import type { PhaseView } from '../../src/types/phases.ts';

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

const phaseFrom = (startDate: string, endDate: string | null = null) =>
  ({
    startDate,
    endDate,
    dailyLogs: {},
  }) as PhaseView;

const calendarKeys = (phase: PhaseView) =>
  getPhaseCalendarData(phase).map((day) => day.date);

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
  test(`an open-ended phase runs to the local today (${timeZone}, ${now})`, () => {
    useClock(timeZone, now);
    const phase = phaseFrom('2026-03-06');

    assert.deepEqual(calendarKeys(phase), [
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
    assert.equal(calculatePhaseMetrics(phase).totalDays, 5);
    assert.equal(getPhaseDayNumber('2026-03-06'), 5);
    assert.equal(getPhaseDayNumber('2026-03-10'), 1);
  });
});

[
  ['America/New_York', '2026-03-06', '2026-03-10'],
  ['America/New_York', '2026-10-30', '2026-11-03'],
  ['Europe/London', '2026-03-27', '2026-03-31'],
  ['Asia/Manila', '2026-03-27', '2026-03-31'],
].forEach(([timeZone, startDate, endDate]) => {
  test(`the phase calendar names every day once (${timeZone}, ${startDate})`, () => {
    useClock(timeZone, '2026-12-01T12:00:00Z');
    const phase = phaseFrom(startDate, endDate);
    const days = getPhaseCalendarData(phase);

    assert.equal(days.length, 5);
    assert.equal(new Set(days.map((day) => day.date)).size, 5);
    assert.equal(days.at(-1)!.date, endDate);
    days.forEach((day) => {
      assert.equal(day.dayOfMonth, Number(day.date.slice(8)), day.date);
      assert.equal(
        day.dayOfWeek,
        new Date(`${day.date}T00:00:00Z`).getUTCDay(),
        day.date
      );
    });
    assert.equal(calculatePhaseMetrics(phase).totalDays, 5);
  });
});

test('a phase that has not started yet is on day 1', () => {
  useClock('UTC', '2026-03-10T12:00:00Z');
  assert.equal(getPhaseDayNumber('2026-03-12'), 1);
  assert.equal(getPhaseDayNumber(''), 1);
});
