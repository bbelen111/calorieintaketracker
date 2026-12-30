import assert from 'node:assert/strict';
import test from 'node:test';

process.env.TZ = 'Asia/Manila';

const {
  createNumberReader,
  detectDateOrder,
  detectDurationFormats,
  hasUnzonedTime,
  parseDurationSeconds,
  parseMoment,
} = await import('../../../../src/utils/imports/files/fileValues.ts');

const at = (...parts: [number, number, number, number, number]) =>
  new Date(...parts).getTime();

test('dates in the ways other apps write them', () => {
  const dates: [string, string | undefined][] = [
    ['2026-06-01', '2026-06-01'],
    ['2026/6/1', '2026-06-01'],
    ['20260601', '2026-06-01'],
    ['01.06.2026', '2026-06-01'],
    ['Jun 1, 2026', '2026-06-01'],
    ['1 June 2026', '2026-06-01'],
    ['46174', '2026-06-01'],
    ['2026-02-30', undefined],
    ['yesterday', undefined],
    ['', undefined],
  ];
  dates.forEach(([text, date]) =>
    assert.equal(parseMoment(text)?.date, date, text)
  );
});

test('an unclear order is never guessed', () => {
  assert.equal(parseMoment('03/04/2026'), null);
  assert.equal(parseMoment('03/04/2026', { order: 'dmy' })?.date, '2026-04-03');
  assert.equal(parseMoment('03/04/26', { order: 'mdy' })?.date, '2026-03-04');
  assert.equal(parseMoment('04/04/2026')?.date, '2026-04-04');

  assert.equal(detectDateOrder(['03/04/2026', '04/05/2026']), 'unclear');
  assert.equal(detectDateOrder(['03/04/2026', '25/04/2026']), 'dmy');
  assert.equal(detectDateOrder(['03/04/2026 07:10', '3/25/2026 07:10']), 'mdy');
  assert.equal(detectDateOrder(['13/04/2026', '3/25/2026']), 'unclear');
  assert.equal(detectDateOrder(['2026-04-03', '03.04.2026']), null);
});

test('times, half days and time zones', () => {
  const evening = at(2026, 5, 1, 19, 5);
  assert.deepEqual(parseMoment('2026-06-01 19:05'), {
    date: '2026-06-01',
    timeMs: evening,
  });
  assert.equal(parseMoment('Jun 1, 2026, 7:05:00 PM')?.timeMs, evening);
  assert.equal(parseMoment('2026-06-01', { time: '7:05 pm' })?.timeMs, evening);
  assert.equal(parseMoment('2026-06-01T19:05:00.000+08:00')?.timeMs, evening);
  assert.equal(
    parseMoment('2026-06-01 12:05 AM')?.timeMs,
    at(2026, 5, 1, 0, 5)
  );
  assert.equal(parseMoment('2026-06-01')?.timeMs, null);
  // 23:30 UTC is already the next morning in Manila.
  const next = { date: '2026-06-02', timeMs: at(2026, 5, 2, 7, 30) };
  assert.deepEqual(parseMoment('2026-06-01T23:30:00Z'), next);
  assert.deepEqual(parseMoment('2026-06-01 23:30', { isUtc: true }), next);
  assert.deepEqual(parseMoment(String(next.timeMs / 1000)), next);
  // A day without a time stays that day, whatever the zone.
  assert.equal(parseMoment('2026-06-01', { isUtc: true })?.date, '2026-06-01');
  assert.equal(parseMoment('46174.5')?.timeMs, at(2026, 5, 1, 12, 0));

  assert.equal(hasUnzonedTime(['2026-06-01 07:00']), true);
  assert.equal(hasUnzonedTime(['2026-06-01', '2026-06-01T07:00:00Z']), false);
});

test('the column decides what a comma means', () => {
  const comma = createNumberReader(['82,4', '1.082,35']);
  assert.deepEqual([comma('82,4'), comma('1.082,35')], [82.4, 1082.35]);
  const point = createNumberReader(['1,240', '980.5']);
  assert.deepEqual([point('1,240 kcal'), point('980.5')], [1240, 980.5]);
  const steps = createNumberReader(['8.421', '940'], { isWhole: true });
  assert.deepEqual([steps('8.421'), steps('940')], [8421, 940]);
  assert.deepEqual([point('--'), point(''), point('-120')], [null, null, -120]);
});

test('durations: the header or a clock decides, otherwise it is asked', () => {
  assert.deepEqual(detectDurationFormats('Elapsed Time', ['2400']), [
    's',
    'min',
    'h',
  ]);
  assert.deepEqual(detectDurationFormats('Minutes', ['40']), ['min']);
  assert.deepEqual(detectDurationFormats('Time', ['45:10', '1:02:03']), [
    'hms',
  ]);
  assert.deepEqual(detectDurationFormats('Time', ['0:45']), ['hm', 'ms']);

  const read = createNumberReader([]);
  assert.equal(parseDurationSeconds('40', 'min', read), 2400);
  assert.equal(parseDurationSeconds('1:02:03', 'hms', read), 3723);
  assert.equal(parseDurationSeconds('45:10', 'hms', read), 2710);
  assert.equal(parseDurationSeconds('0:45', 'hm', read), 2700);
  assert.equal(parseDurationSeconds('0:45', 'ms', read), 45);
  assert.equal(parseDurationSeconds('n/a', 'ms', read), null);
});
