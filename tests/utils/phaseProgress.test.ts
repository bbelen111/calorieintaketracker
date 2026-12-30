import assert from 'node:assert/strict';
import test from 'node:test';

import { addDays, plannedEnd } from '../../src/utils/phases/phasePlanning.ts';
import {
  buildPhaseProgress,
  buildPhaseWeeks,
  buildPlannedWeeks,
  findCurrentPhase,
  phaseDeltaToday,
  resolvePhaseStage,
} from '../../src/utils/phases/phaseProgress.ts';
import { paceOn, trendWeightOn } from '../../src/utils/phases/phaseTrend.ts';
import {
  key,
  makeData,
  makeDay,
  makePhase,
  START,
} from '../helpers/phasePlanFixtures.ts';
import type { DailySnapshots } from '../../src/types/snapshots.ts';

const DAY_35 = addDays(START, 34);
const ON_PLAN = -0.618;

test('on plan: on track, with the finish forecast near the planned day', () => {
  const progress = buildPhaseProgress(
    makePhase(),
    makeData({ days: 34, kgPerWeek: ON_PLAN }),
    DAY_35
  );
  assert.equal(progress.stage, 'active');
  assert.equal(progress.verdict, 'onTrack');
  assert.equal(progress.dayNumber, 35);
  assert.equal(progress.totalDays, 69);
  assert.ok(Math.abs(progress.weight - 79) < 0.15);
  assert.ok(Math.abs((progress.kgPerWeek ?? 0) - ON_PLAN) < 0.05);
  assert.equal(progress.days.loggedDays, 34);
  assert.equal(progress.days.onTargetDays, 34);
  assert.equal(progress.days.avgIntake, 1925);
  assert.equal(progress.days.avgTarget, 1925);
  assert.equal(progress.nextCheckIn, '2026-12-31');
});

test('a slower pace is behind, a faster one ahead', () => {
  const read = (kgPerWeek: number) =>
    buildPhaseProgress(makePhase(), makeData({ days: 34, kgPerWeek }), DAY_35);
  const slow = read(-0.45);
  assert.equal(slow.verdict, 'behind');
  assert.ok(slow.forecast.kind === 'finish' && slow.forecast.daysBehind > 10);
  const fast = read(-0.85);
  assert.equal(fast.verdict, 'ahead');
  assert.ok(fast.forecast.kind === 'finish' && fast.forecast.daysBehind < -8);
});

test('weight that does not fall has no finish date', () => {
  const progress = buildPhaseProgress(
    makePhase(),
    makeData({ days: 34, kgPerWeek: 0.1 }),
    DAY_35
  );
  assert.equal(progress.verdict, 'stalled');
  assert.deepEqual(progress.forecast, { kind: 'stalled' });
});

test('no forecast in the first two weeks', () => {
  const read = (days: number) =>
    buildPhaseProgress(
      makePhase(),
      makeData({ days, kgPerWeek: -1.5 }),
      addDays(START, days)
    );
  assert.equal(read(13).verdict, 'early');
  assert.equal(read(8).nextCheckIn, '2026-12-10');
  assert.notEqual(read(14).verdict, 'early');
});

test('one odd weigh-in does not move the verdict', () => {
  const data = makeData({ days: 34, kgPerWeek: ON_PLAN });
  const weightEntries = data.weightEntries.map((entry) =>
    entry.date === DAY_35 ? { ...entry, weight: entry.weight + 1.5 } : entry
  );
  const progress = buildPhaseProgress(
    makePhase(),
    { ...data, weightEntries },
    DAY_35
  );
  assert.ok(progress.weight < 79.7);
  const before = trendWeightOn(makePhase(), data.weightEntries, DAY_35);
  assert.ok(Math.abs(progress.weight - before) < 0.5);
});

test('the forecast follows a new plan at once, not weeks later', () => {
  const data = makeData({ days: 34, kgPerWeek: -0.45 });
  const phase = makePhase();
  const before = buildPhaseProgress(phase, data, DAY_35).forecast;
  const [revision] = phase.revisions;
  const after = buildPhaseProgress(
    {
      ...phase,
      revisions: [
        revision,
        {
          ...revision,
          from: DAY_35,
          weight: 79.8,
          dailyDelta: (revision.dailyDelta - 150) as typeof revision.dailyDelta,
          span: 34,
        },
      ],
    },
    data,
    DAY_35
  ).forecast;
  assert.ok(before.kind === 'finish' && after.kind === 'finish');
  assert.ok(after.endDate < before.endDate);
});

test('a date phase forecasts the weight on its last day', () => {
  const endDate = addDays(START, 69);
  const progress = buildPhaseProgress(
    makePhase({}, { finish: { by: 'date', endDate } }),
    makeData({ days: 34, kgPerWeek: -0.4 }),
    DAY_35
  );
  assert.ok(progress.forecast.kind === 'finish');
  assert.equal(progress.forecast.endDate, endDate);
  assert.ok(Math.abs(progress.forecast.weight - 78.06) < 0.4);
  assert.equal(progress.verdict, 'behind');
});

test('a maintain phase is judged by its range, not by a pace', () => {
  const phase = makePhase(
    {},
    {
      direction: 'maintain',
      weight: 76,
      finish: { by: 'date', endDate: addDays(START, 27) },
    }
  );
  const read = (kgPerWeek: number) =>
    buildPhaseProgress(
      phase,
      makeData({
        days: 16,
        kgPerWeek,
        startWeight: 76,
        day: { delta: 0 },
      }),
      addDays(START, 16)
    );
  const steady = read(0.05);
  assert.equal(steady.verdict, 'inRange');
  assert.equal(steady.dayNumber, 17);
  assert.equal(steady.totalDays, 28);
  assert.equal(steady.daysLeft, 11);
  assert.equal(read(0.6).verdict, 'aboveRange');
  assert.equal(read(-0.6).verdict, 'belowRange');
});

test('a break pauses the verdict, moves the end and leaves its days out', () => {
  const phase = makePhase({
    breaks: [{ startDate: addDays(START, 20), endDate: addDays(START, 26) }],
  });
  const data = makeData({ days: 34, kgPerWeek: ON_PLAN });
  const during = buildPhaseProgress(phase, data, addDays(START, 22));
  assert.equal(during.stage, 'break');
  assert.equal(during.verdict, 'paused');
  assert.equal(
    phaseDeltaToday(phase, data.weightEntries, addDays(START, 22)),
    0
  );
  const after = buildPhaseProgress(phase, data, DAY_35);
  assert.equal(after.stage, 'active');
  assert.equal(after.days.loggedDays, 27);
  assert.equal(after.plannedEnd, addDays(plannedEnd(makePhase()), 7));
});

test('water weight gained on a break is not read as a change of pace', () => {
  const pause = {
    startDate: addDays(START, 20),
    endDate: addDays(START, 26),
  };
  const phase = makePhase({ breaks: [pause] });
  const weightEntries = Array.from({ length: 31 }, (_, index) => {
    const date = addDays(START, index);
    const inBreak = date >= pause.startDate && date <= pause.endDate;
    const active = index <= 20 ? index : index - 7;
    return { date, weight: 82 - active * 0.088 + (inBreak ? 2 : 0) };
  });
  const pace = paceOn(phase, weightEntries, addDays(START, 30));
  assert.ok(pace !== null && Math.abs(pace + 0.088) < 0.001);
});

test('reaching the target opens the review, then maintenance after 7 days', () => {
  const phase = makePhase({}, { finish: { by: 'weight', targetWeight: 80 } });
  const { weightEntries } = makeData({ days: 60, kgPerWeek: -0.7 });
  const progress = buildPhaseProgress(
    phase,
    { weightEntries, dailySnapshots: {}, tolerance: 100 },
    addDays(START, 25)
  );
  const reached = progress.finishedOn;
  assert.ok(reached && reached > addDays(START, 15));
  assert.equal(progress.stage, 'review');
  assert.equal(progress.verdict, 'finished');
  assert.equal(
    phaseDeltaToday(phase, weightEntries, addDays(reached, 7)),
    phase.revisions[0].dailyDelta
  );
  assert.equal(
    resolvePhaseStage(phase, weightEntries, addDays(reached, 8)),
    'lapsed'
  );
  assert.equal(phaseDeltaToday(phase, weightEntries, addDays(reached, 8)), 0);
});

test('a date phase finishes the day after its last day', () => {
  const endDate = addDays(START, 27);
  const phase = makePhase({}, { finish: { by: 'date', endDate } });
  assert.equal(resolvePhaseStage(phase, [], endDate), 'active');
  assert.equal(resolvePhaseStage(phase, [], addDays(endDate, 1)), 'review');
  assert.equal(resolvePhaseStage(phase, [], addDays(endDate, 7)), 'review');
  assert.equal(resolvePhaseStage(phase, [], addDays(endDate, 8)), 'lapsed');
});

test('a phase still to come sets no calories and is not the current one', () => {
  const scheduled = makePhase({ id: 'later', startDate: key('2027-01-04') });
  const queued = makePhase({ id: 'queued', startDate: null });
  assert.equal(phaseDeltaToday(scheduled, [], DAY_35), null);
  assert.equal(phaseDeltaToday(queued, [], DAY_35), null);
  const running = makePhase();
  assert.equal(findCurrentPhase([queued, scheduled, running], DAY_35), running);
  assert.equal(findCurrentPhase([queued, scheduled], DAY_35), null);
});

test('weeks count from the start date and mark every day', () => {
  const data = makeData({ days: 34, kgPerWeek: ON_PLAN });
  const over = addDays(START, 29);
  const missing = addDays(START, 30);
  const dailySnapshots: DailySnapshots = {
    ...data.dailySnapshots,
    [over]: makeDay(over, { gap: 300 }),
  };
  delete dailySnapshots[missing];
  const weeks = buildPhaseWeeks(
    makePhase(),
    { ...data, dailySnapshots },
    DAY_35
  );
  assert.equal(weeks.length, 5);
  const last = weeks[4];
  assert.equal(last.isCurrent, true);
  assert.equal(last.startDate, '2026-12-24');
  assert.deepEqual(
    last.days.map(({ status }) => status),
    ['on', 'over', 'unlogged', 'on', 'on', 'on', 'today']
  );
  assert.equal(last.totals.loggedDays, 5);
  assert.equal(last.totals.onTargetDays, 4);
  assert.ok(Math.abs(last.plannedChange - ON_PLAN) < 0.02);
  const total = weeks.reduce((sum, week) => sum + (week.weightChange ?? 0), 0);
  const { weight } = buildPhaseProgress(makePhase(), data, DAY_35);
  assert.ok(Math.abs(total - (weight - 82)) < 1e-9);
});

test('the weeks to come follow the plan to its last day', () => {
  const weeks = buildPlannedWeeks(makePhase(), 6);
  assert.deepEqual(
    weeks.map(({ number }) => number),
    [6, 7, 8, 9, 10]
  );
  assert.equal(weeks[0].startDate, addDays(START, 35));
  assert.equal(weeks[0].endDate, addDays(START, 41));
  assert.ok(Math.abs(weeks[0].plannedChange - ON_PLAN) < 0.02);
  // Day 69 is the last, so week 10 is shorter and ends at the target.
  assert.equal(weeks[4].endDate, addDays(START, 68));
  assert.equal(weeks[4].weight, 76);
  assert.deepEqual(buildPlannedWeeks(makePhase(), 11), []);
});

test('no data at all still reads', () => {
  const empty = { weightEntries: [], dailySnapshots: {}, tolerance: 100 };
  const progress = buildPhaseProgress(makePhase(), empty, DAY_35);
  assert.equal(progress.weight, 82);
  assert.equal(progress.verdict, 'early');
  assert.equal(progress.days.avgIntake, null);
  assert.equal(
    buildPhaseWeeks(makePhase(), empty, DAY_35)[2].weightChange,
    null
  );
});
