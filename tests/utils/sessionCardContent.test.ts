import assert from 'node:assert/strict';
import test from 'node:test';

import { getRecentSessions } from '../../src/utils/sessions/recentSessions.ts';
import {
  buildCardioContent,
  buildWorkoutContent,
  formatSessionDay,
} from '../../src/utils/sessions/sessionCardContent.ts';
import { createUnitFormatter } from '../../src/utils/units/unitFormatter.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type {
  CardioSession,
  TrainingSession,
} from '../../src/types/sessions.ts';

const key = (text: string) => text as DateKey;
const TODAY = key('2026-12-31');
const units = createUnitFormatter();
const options = {
  typeLabel: 'Bodybuilding',
  dateKey: TODAY,
  todayKey: TODAY,
  othersThatDay: 0,
  showHeartRate: true,
  units,
  calories: 320.4,
};
const base = {
  id: 'a',
  date: TODAY,
  type: 'x',
  activeDurationSeconds: 1860,
  intensity: 'moderate',
  effortType: 'intensity',
} as const;
const training = (extra: Partial<TrainingSession> = {}): TrainingSession => ({
  ...base,
  ...extra,
});
const cardio = (extra: Partial<CardioSession> = {}): CardioSession => ({
  ...base,
  ...extra,
});
const say = (facts: { strong: string; text?: string }[]) =>
  facts.map(({ strong, text }) => (text ? `${strong} ${text}` : strong));

test('days read as people say them', () => {
  assert.equal(formatSessionDay(TODAY, TODAY), 'Today');
  assert.equal(formatSessionDay(key('2026-12-30'), TODAY), 'Yesterday');
  assert.equal(formatSessionDay(key('2026-12-25'), TODAY), 'Friday');
  // A week back would name today's weekday.
  assert.equal(formatSessionDay(key('2026-12-24'), TODAY), 'Dec 24');
});

test('a workout leads with its name, then minutes, region and effort', () => {
  const content = buildWorkoutContent(
    training({ title: 'Push Day', bodyRegion: 'upper', rpe: 8 }),
    options
  );
  assert.equal(content.headline, 'Push Day');
  assert.equal(content.minutes, '31');
  assert.equal(content.subtitle, '≈ 320 kcal · Today');
  assert.deepEqual(say(content.facts), ['Upper body', '8 RPE']);
});

test('a plain workout falls back to its type and intensity', () => {
  const content = buildWorkoutContent(training(), {
    ...options,
    othersThatDay: 1,
  });
  assert.equal(content.headline, 'Bodybuilding');
  assert.deepEqual(say(content.facts), ['Moderate effort', '+1 that day']);
});

test('a run shows time, distance, pace and heart rate', () => {
  const run = cardio({
    metrics: { distanceMeters: 5200 },
    effortType: 'heartRate',
    averageHeartRate: 142,
  });
  const content = buildCardioContent(run, { ...options, gait: 'run' });
  assert.equal(content.minutes, '31');
  assert.deepEqual(say(content.facts), ['5.2 km', '5:58 /km', '142 bpm']);

  const hidden = buildCardioContent(run, {
    ...options,
    gait: 'run',
    showHeartRate: false,
  });
  assert.deepEqual(say(hidden.facts).at(-1), 'Moderate effort');
});

test('a ride shows speed, in the chosen unit', () => {
  const ride = cardio({ metrics: { distanceMeters: 16093.44 } });
  const content = buildCardioContent(ride, {
    ...options,
    units: createUnitFormatter({ distance: 'mi' }),
  });
  assert.deepEqual(say(content.facts).slice(0, 2), ['10.0 mi', '19.4 mph']);
});

test('cardio without a distance has only its effort', () => {
  const content = buildCardioContent(cardio(), options);
  assert.equal(content.minutes, '31');
  assert.deepEqual(say(content.facts), ['Moderate effort']);
});

test('the subtitle has calories in the chosen unit, or only the day', () => {
  const subtitle = (extra: Partial<typeof options>) =>
    buildCardioContent(cardio(), { ...options, ...extra }).subtitle;
  assert.match(
    subtitle({ units: createUnitFormatter({ energy: 'kJ' }) }),
    /^≈ 134\d kJ · Today$/
  );
  assert.equal(subtitle({ calories: 0 }), 'Today');
});

test('pace rounds to whole seconds and never shows :60', () => {
  assert.equal(units.distance.pace(10), '6:00');
  assert.equal(units.distance.pace(3600 / 359.6), '6:00');
  assert.equal(units.distance.pace(0), null);
});

test('recent sessions: newest day, then start time, then last logged', () => {
  const sessions = [
    cardio({ id: 'evening', startedAt: 2000 }),
    cardio({ id: 'morning', startedAt: 1000 }),
    cardio({ id: 'old', date: key('2026-12-01'), startedAt: 9000 }),
    cardio({ id: 'broken', date: 'nope' as DateKey }),
  ];
  const ids = (count: number) =>
    getRecentSessions(sessions, count).map(({ session }) => session.id);
  assert.deepEqual(ids(4), ['evening', 'morning', 'old']);
  assert.deepEqual(ids(1), ['evening']);
  assert.deepEqual(
    getRecentSessions([cardio({ id: 1 }), cardio({ id: 2 })], 1)[0].session.id,
    2
  );
});
