import assert from 'node:assert/strict';
import test from 'node:test';

// Clock changes on 29 March (23 h) and 25 October (25 h) 2026.
process.env.TZ = 'Europe/Berlin';

const { buildHistoryWindows, HISTORY_WINDOW_DAYS } =
  await import('../../src/utils/healthConnectWindow.ts');

const HOUR_MS = 3_600_000;
const spans = (first: Date, now: Date) =>
  buildHistoryWindows(first, now).map(({ startDate, endDate }) => ({
    start: new Date(startDate),
    end: new Date(endDate),
    hours: (Date.parse(endDate) - Date.parse(startDate)) / HOUR_MS,
  }));

test('one short window for today', () => {
  const now = new Date(2026, 5, 30, 15);
  const windows = spans(new Date(2026, 5, 30, 9), now);
  assert.equal(windows.length, 1);
  assert.deepEqual(windows[0]?.start, new Date(2026, 5, 30));
  assert.deepEqual(windows[0]?.end, now);
});

test('no window for a first day in the future, or at the stroke of midnight', () => {
  assert.deepEqual(spans(new Date(2026, 6, 2), new Date(2026, 5, 30, 15)), []);
  assert.deepEqual(spans(new Date(2026, 5, 30), new Date(2026, 5, 30)), []);
});

test('a year is covered without gaps, newest first, in windows of whole days', () => {
  const first = new Date(2025, 11, 1);
  const now = new Date(2026, 11, 1, 10);
  const windows = spans(first, now);
  assert.deepEqual(windows[0]?.end, now);
  assert.deepEqual(windows.at(-1)?.start, first);
  windows.slice(1).forEach((window, index) => {
    assert.deepEqual(window.end, windows[index]?.start);
  });
  assert.ok(
    windows.every(({ hours }) => hours <= HISTORY_WINDOW_DAYS * 24),
    'no window is longer than the limit'
  );
});

test('the 23 and 25 hour days get a window of their own', () => {
  const windows = spans(new Date(2026, 2, 1), new Date(2026, 10, 10, 12));
  const odd = windows.filter(
    ({ hours, end }) => hours % 24 !== 0 && end.getHours() === 0
  );
  assert.deepEqual(
    odd.map(({ start, hours }) => [start.getMonth(), start.getDate(), hours]),
    [
      [9, 25, 25],
      [2, 29, 23],
    ]
  );
});
