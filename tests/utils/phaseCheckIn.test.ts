import assert from 'node:assert/strict';
import test from 'node:test';

import {
  answerCheckIn,
  buildPhaseCheckIn,
  lastCheckInDate,
} from '../../src/utils/phases/phaseCheckIn.ts';
import { addDays, plannedEnd } from '../../src/utils/phases/phasePlanning.ts';
import { buildPhaseProgress } from '../../src/utils/phases/phaseProgress.ts';
import {
  buildPhaseReview,
  canDiscard,
  closePhase,
  nextPhaseStart,
  startQueuedPhase,
  suggestPacePercent,
} from '../../src/utils/phases/phaseReview.ts';
import {
  BMR,
  key,
  makeData,
  makePhase,
  START,
  TDEE,
} from '../helpers/phasePlanFixtures.ts';
import type { PhasePlan } from '../../src/types/phasePlan.ts';

const energy = { tdee: TDEE, bmr: BMR };
const DUE = addDays(START, 35);

const checkInFor = (
  data: ReturnType<typeof makeData>,
  phase: PhasePlan = makePhase(),
  today = DUE
) => buildPhaseCheckIn(phase, data, today, energy);

test('falls due every 7 days from day 15', () => {
  assert.equal(lastCheckInDate(makePhase(), addDays(START, 13)), null);
  assert.equal(lastCheckInDate(makePhase(), addDays(START, 14)), '2026-12-10');
  assert.equal(lastCheckInDate(makePhase(), addDays(START, 20)), '2026-12-10');
  assert.equal(lastCheckInDate(makePhase(), DUE), '2026-12-31');
});

test('on plan: nothing to change', () => {
  const checkIn = checkInFor(makeData({ days: 35, kgPerWeek: -0.618 }));
  assert.equal(checkIn?.outcome, 'onTrack');
  assert.equal(checkIn.weekNumber, 5);
  assert.equal(checkIn.weekStart, '2026-12-24');
  assert.equal(checkIn.weekEnd, '2026-12-30');
  assert.deepEqual(checkIn.options, []);
});

test('behind because of intake: the target stays', () => {
  // 200 kcal/day over is about 0.18 kg a week.
  const checkIn = checkInFor(
    makeData({ days: 35, kgPerWeek: -0.436, day: { gap: 200 } })
  );
  assert.equal(checkIn?.outcome, 'intakeOff');
  assert.deepEqual(checkIn.options, []);
  assert.ok(Math.abs(checkIn.tdeeError ?? 99) < 40);
});

test('behind although intake matched: new calories or a later date', () => {
  const phase = makePhase();
  const checkIn = checkInFor(makeData({ days: 35, kgPerWeek: -0.436 }), phase);
  assert.equal(checkIn?.outcome, 'weightOff');
  assert.ok(Math.abs((checkIn.tdeeError ?? 0) + 200) < 40);
  const [calories, date] = checkIn.options;
  assert.equal(calories.choice, 'calories');
  assert.equal(calories.endDate, plannedEnd(phase));
  assert.ok(calories.averageTarget < 1930);
  assert.equal(date.choice, 'date');
  assert.equal(date.averageTarget, 1930);
  assert.ok(date.endDate > plannedEnd(phase));
});

test('a 70 kcal TDEE error and 7 lost days ask for about 120 kcal less', () => {
  // The example in the approved design: 1,930 to 1,810.
  const checkIn = checkInFor(
    makeData({ days: 35, kgPerWeek: -0.5545 }),
    makePhase()
  );
  assert.equal(checkIn?.outcome, 'weightOff');
  const lowered = checkIn.options[0].averageTarget;
  assert.ok(lowered >= 1770 && lowered <= 1850, String(lowered));
});

test('what Smart AT already corrected is not taken off twice', () => {
  const data = makeData({ days: 35, kgPerWeek: -0.436 });
  const last = addDays(START, 34);
  const withSmart = {
    ...data,
    dailySnapshots: {
      ...data.dailySnapshots,
      [last]: {
        ...data.dailySnapshots[last],
        adaptiveThermogenesisCorrection: -200,
      },
    },
  };
  const error = checkInFor(withSmart)?.tdeeError ?? 99;
  assert.ok(Math.abs(error) < 40, String(error));
});

test('accepting either option puts the phase back on track', () => {
  const data = makeData({ days: 35, kgPerWeek: -0.436 });
  const phase = makePhase();
  const checkIn = checkInFor(data, phase);
  assert.ok(checkIn);
  for (const choice of ['calories', 'date'] as const) {
    const answered = answerCheckIn(phase, checkIn, choice, 2);
    assert.equal(answered.revisions.length, 2);
    assert.deepEqual(answered.revisions[0], phase.revisions[0]);
    assert.equal(
      buildPhaseProgress(answered, data, DUE).verdict,
      'onTrack',
      choice
    );
    assert.equal(checkInFor(data, answered), null, 'answered');
  }
  const kept = answerCheckIn(phase, checkIn, 'keep', 2);
  assert.deepEqual(kept.revisions, phase.revisions);
  assert.deepEqual(kept.checkIns, [{ date: DUE, choice: 'keep' }]);
});

test('losing faster than planned offers more calories or an earlier date', () => {
  const phase = makePhase();
  const checkIn = checkInFor(makeData({ days: 35, kgPerWeek: -0.85 }), phase);
  assert.equal(checkIn?.outcome, 'weightOff');
  assert.ok(checkIn.options[0].averageTarget > 1930);
  assert.ok(checkIn.options[1].endDate < plannedEnd(phase));
});

test('never offers a target that a new phase could not have', () => {
  const checkIn = buildPhaseCheckIn(
    makePhase(),
    makeData({ days: 63, kgPerWeek: -0.3 }),
    addDays(START, 56),
    energy
  );
  assert.equal(checkIn?.outcome, 'weightOff');
  assert.deepEqual(
    checkIn.options.map(({ choice }) => choice),
    ['date']
  );
});

test('a week with too few logs or weigh-ins has no check-in', () => {
  const data = makeData({ days: 35, kgPerWeek: -0.436 });
  const dailySnapshots = { ...data.dailySnapshots };
  for (const day of [28, 29, 30, 31]) {
    delete dailySnapshots[addDays(START, day)];
  }
  assert.equal(checkInFor({ ...data, dailySnapshots }), null);
  assert.equal(
    checkInFor(makeData({ days: 35, kgPerWeek: -0.436, weighEvery: 4 })),
    null
  );
});

test('a target changed last week is given time before it is judged again', () => {
  const data = makeData({ days: 42, kgPerWeek: -0.436 });
  const phase = makePhase();
  const first = checkInFor(data, phase);
  assert.ok(first);
  const lowered = answerCheckIn(phase, first, 'calories', 2);
  assert.ok(lowered.revisions.length === 2);
  const next = checkInFor(data, lowered, addDays(START, 42));
  assert.ok(next);
  assert.ok(next.outcome === 'settling' || next.outcome === 'onTrack');
  assert.deepEqual(next.options, []);
});

test('a maintain phase drifting on target calories gets a new target', () => {
  const phase = makePhase(
    {},
    {
      direction: 'maintain',
      weight: 76,
      finish: { by: 'date', endDate: addDays(START, 55) },
    }
  );
  const data = makeData({
    days: 21,
    kgPerWeek: 0.4,
    startWeight: 76,
    day: { delta: 0 },
  });
  const checkIn = checkInFor(data, phase, addDays(START, 21));
  assert.equal(checkIn?.progress.verdict, 'aboveRange');
  assert.equal(checkIn.outcome, 'weightOff');
  assert.deepEqual(
    checkIn.options.map(({ choice }) => choice),
    ['calories']
  );
  // Gaining 0.4 kg a week at this intake: TDEE is about 440 lower.
  assert.ok(checkIn.options[0].averageTarget < 2300);
});

test('no check-in on a break or once the phase has finished', () => {
  const data = makeData({ days: 35, kgPerWeek: -0.618 });
  assert.equal(
    checkInFor(data, makePhase({ breaks: [{ startDate: DUE, endDate: DUE }] })),
    null
  );
  assert.equal(
    checkInFor(
      data,
      makePhase({}, { finish: { by: 'weight', targetWeight: 80 } })
    ),
    null
  );
});

test('the review compares the first plan with what happened', () => {
  const data = {
    ...makeData({ days: 80, kgPerWeek: -0.55, day: { gap: 60 } }),
    bodyFatEntries: [
      { date: key('2026-11-20'), bodyFat: 19 },
      { date: key('2027-02-05'), bodyFat: 14.2 },
    ],
  };
  const today = addDays(START, 78);
  const review = buildPhaseReview(makePhase(), data, today);
  assert.ok(review);
  assert.equal(review.plannedChange, -6);
  assert.ok(Math.abs(review.change + 6) < 0.15);
  assert.equal(review.plannedDays, 69);
  assert.ok(review.lengthDays >= 75 && review.lengthDays <= 79);
  assert.equal(review.daysLate, review.lengthDays - review.plannedDays);
  assert.ok(Math.abs((review.pacePercent ?? 0) - 0.67) < 0.02);
  assert.equal(review.runsUntil, addDays(review.lastDay, 7));
  assert.deepEqual(review.bodyFat, { start: 19, end: 14.2 });
  assert.equal(review.days.avgTarget, 1925);
  assert.equal(review.days.avgIntake, 1985);
});

test('a closed phase teaches the next one its real pace', () => {
  const data = makeData({ days: 80, kgPerWeek: -0.55 });
  const today = addDays(START, 78);
  const closed = closePhase(makePhase(), data, today, 2);
  assert.equal(closed.closing?.reason, 'finished');
  const pace = suggestPacePercent([closed], 'cut', data, today);
  assert.ok(pace !== null && Math.abs(pace - 0.67) < 0.02);
  assert.equal(suggestPacePercent([closed], 'bulk', data, today), null);
});

test('closing never gives one day to two phases', () => {
  const data = makeData({ days: 34, kgPerWeek: -0.618 });
  const today = addDays(START, 34);
  const early = closePhase(makePhase(), data, today, 2);
  assert.deepEqual(early.closing, {
    lastDay: addDays(today, -1),
    reason: 'endedEarly',
    nextGoal: 'maintenance',
  });
  assert.equal(nextPhaseStart(early, today), today);

  const target = makePhase({}, { finish: { by: 'weight', targetWeight: 80 } });
  const long = makeData({ days: 60, kgPerWeek: -0.7 });
  const { finishedOn } = buildPhaseProgress(target, long, addDays(START, 40));
  assert.ok(finishedOn);
  const onTheDay = closePhase(target, long, finishedOn, 2);
  assert.equal(onTheDay.closing?.lastDay, finishedOn);
  assert.equal(nextPhaseStart(onTheDay, finishedOn), addDays(finishedOn, 1));
});

test('under a week in, a phase can be discarded', () => {
  assert.equal(canDiscard(makePhase(), addDays(START, 6)), true);
  assert.equal(canDiscard(makePhase(), addDays(START, 7)), false);
  assert.equal(canDiscard(makePhase({ startDate: null }), START), true);
});

test('a queued phase is planned again from the weight it starts at', () => {
  const start = key('2027-02-11');
  const queued = makePhase({ startDate: null });
  const byWeight = startQueuedPhase(queued, start, 80, 2);
  assert.equal(byWeight.startDate, start);
  assert.equal(byWeight.revisions[0].weight, 80);
  assert.equal(byWeight.revisions[0].targetWeight, 76);
  assert.equal(byWeight.revisions[0].span, 46);

  const byDate = startQueuedPhase(
    makePhase(
      { startDate: null },
      { finish: { by: 'date', endDate: addDays(START, 42) } }
    ),
    start,
    80,
    2
  );
  assert.equal(byDate.revisions[0].span, 42);
  assert.equal(byDate.revisions[0].targetWeight, 76.29);
});
