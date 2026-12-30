import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addBreak,
  endBreak,
  findPhaseOn,
  normalizePhasePlan,
  normalizePhasePlans,
  readPhaseGoalOn,
} from '../../src/utils/phases/phaseRecords.ts';
import { addDays } from '../../src/utils/phases/phasePlanning.ts';
import { closePhase } from '../../src/utils/phases/phaseReview.ts';
import { makeData, makePhase, START } from '../helpers/phasePlanFixtures.ts';

const day = (days: number) => addDays(START, days);

test('a stored phase reads back unchanged', () => {
  const phase = makePhase({
    breaks: [{ startDate: day(5), endDate: day(8) }],
    checkIns: [{ date: day(14), choice: 'keep' }],
  });
  const closed = closePhase(
    phase,
    makeData({ days: 20, kgPerWeek: -0.6 }),
    day(20),
    2
  );
  for (const record of [phase, closed, makePhase({ startDate: null })]) {
    assert.deepEqual(
      normalizePhasePlan(JSON.parse(JSON.stringify(record))),
      record
    );
  }
});

test('a record that cannot be followed as a plan is dropped', () => {
  const phase = makePhase();
  const [revision] = phase.revisions;
  for (const bad of [
    null,
    'phase',
    { ...phase, id: '' },
    { ...phase, direction: 'recomp' },
    { ...phase, revisions: [] },
    { ...phase, revisions: [{ ...revision, targetWeight: null }] },
    { ...phase, revisions: [{ ...revision, span: 1e9 }] },
    { ...phase, startDate: 'soon' },
  ]) {
    assert.equal(normalizePhasePlan(bad), null);
  }
  assert.deepEqual(normalizePhasePlans([phase, null, phase]), [phase]);
  assert.deepEqual(normalizePhasePlans(undefined), []);
});

test('breaks that touch become one', () => {
  const phase = addBreak(addBreak(makePhase(), day(10), 3, 1), day(13), 2, 1);
  assert.deepEqual(phase.breaks, [{ startDate: day(10), endDate: day(14) }]);
  assert.equal(addBreak(phase, day(20), 0, 1), phase);
});

test('ending a break resumes today', () => {
  const phase = addBreak(makePhase(), day(10), 7, 1);
  assert.deepEqual(endBreak(phase, day(13), 2).breaks, [
    { startDate: day(10), endDate: day(12) },
  ]);
  assert.deepEqual(endBreak(phase, day(10), 2).breaks, []);
  assert.equal(endBreak(phase, day(30), 2), phase);
});

test('a past day keeps the phase and the plan it had', () => {
  const [revision] = makePhase().revisions;
  const phase = {
    ...addBreak(makePhase(), day(10), 3, 1),
    revisions: [
      revision,
      {
        ...revision,
        from: day(20),
        dailyDelta: -400 as typeof revision.dailyDelta,
      },
    ],
  };
  assert.deepEqual(readPhaseGoalOn([phase], day(5)), {
    goalKey: 'aggressive_cut',
    delta: -680,
  });
  assert.deepEqual(readPhaseGoalOn([phase], day(11)), {
    goalKey: 'maintenance',
    delta: 0,
  });
  assert.deepEqual(readPhaseGoalOn([phase], day(20)), {
    goalKey: 'cutting',
    delta: -400,
  });
  assert.equal(readPhaseGoalOn([phase], day(-1)), null);
  const closed = closePhase(
    phase,
    makeData({ days: 25, kgPerWeek: -0.6 }),
    day(25),
    2
  );
  assert.equal(findPhaseOn([closed], day(24)), closed);
  assert.equal(findPhaseOn([closed], day(25)), null);
});
