import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addDays,
  buildPlan,
  countBreakDays,
  defaultPhaseName,
  deltaForPace,
  paceForDelta,
  plannedEnd,
  plannedKgPerDay,
  plannedWeightOn,
  resolvePhaseGoalKey,
} from '../../src/utils/phases/phasePlanning.ts';
import {
  BMR,
  key,
  makePhase,
  START,
  TDEE,
} from '../helpers/phasePlanFixtures.ts';

const cutPlan = (overrides = {}) =>
  buildPlan({
    direction: 'cut',
    from: START,
    weight: 82,
    pacePercent: 0.75,
    tdee: TDEE,
    bmr: BMR,
    finish: { by: 'weight', targetWeight: 76 },
    ...overrides,
  });

test('a target weight and a pace give the calories and the finish date', () => {
  const plan = cutPlan();
  assert.equal(plan.revision.dailyDelta, -680);
  assert.equal(plan.endDate, '2027-02-02');
  assert.equal(plan.averageTarget, 1930);
  assert.ok(Math.abs(plan.kgPerWeek + 0.618) < 0.001);
  assert.deepEqual(plan.warnings, []);
  assert.equal(plan.problem, null);
});

test('an end date and a pace give the weight to expect', () => {
  const plan = cutPlan({
    finish: { by: 'date', endDate: key('2027-01-07') },
  });
  assert.equal(plan.revision.span, 42);
  assert.equal(plan.revision.targetWeight, 78.29);
  assert.equal(plan.endDate, '2027-01-07');
});

test('a maintain phase eats at TDEE until its end date', () => {
  const plan = cutPlan({
    direction: 'maintain',
    finish: { by: 'date', endDate: addDays(START, 27) },
  });
  assert.equal(Object.is(plan.revision.dailyDelta, 0), true);
  assert.equal(plan.revision.targetWeight, null);
  assert.equal(plan.averageTarget, 2610);
  assert.equal(plan.problem, null);
});

test('warns under BMR and over the fastest preset, not at a preset', () => {
  assert.deepEqual(cutPlan({ pacePercent: 1 }).warnings, ['belowBmr']);
  assert.deepEqual(cutPlan({ pacePercent: 1, tdee: 3200 }).warnings, []);
  assert.deepEqual(cutPlan({ pacePercent: 1.2, tdee: 3200 }).warnings, [
    'aboveFastest',
  ]);
  for (const weight of [48, 63.7, 82, 101.3]) {
    for (const pacePercent of [0.15, 0.25, 0.5]) {
      const plan = cutPlan({
        direction: 'bulk',
        weight,
        pacePercent,
        finish: { by: 'weight', targetWeight: weight + 2 },
      });
      assert.deepEqual(plan.warnings, [], `${weight} kg at ${pacePercent}%`);
    }
  }
});

test('blocks only extremes and impossible plans', () => {
  assert.equal(cutPlan({ pacePercent: 1.5, tdee: 4000 }).problem, null);
  assert.equal(
    cutPlan({ pacePercent: 1.7, tdee: 4000 }).problem,
    'paceBlocked'
  );
  assert.equal(
    cutPlan({ pacePercent: 1.4, tdee: 2400 }).problem,
    'targetBlocked'
  );
  assert.equal(
    cutPlan({ finish: { by: 'weight', targetWeight: 85 } }).problem,
    'wrongDirection'
  );
  assert.equal(
    cutPlan({ finish: { by: 'date', endDate: START } }).problem,
    'noDays'
  );
  assert.equal(
    cutPlan({ finish: { by: 'date', endDate: key('2030-01-01') } }).problem,
    'tooLong'
  );
});

test('pace and daily change convert both ways', () => {
  assert.equal(deltaForPace('cut', 82, 0.75), -680);
  assert.equal(deltaForPace('bulk', 82, 0.25), 230);
  assert.ok(Math.abs(paceForDelta(82, -680) - 0.754) < 0.001);
});

test('a slow bulk is still a bulk for a light person', () => {
  assert.equal(resolvePhaseGoalKey('bulk', 80), 'bulking');
  assert.equal(resolvePhaseGoalKey('cut', -499), 'cutting');
  assert.equal(resolvePhaseGoalKey('cut', -500), 'aggressive_cut');
  assert.equal(resolvePhaseGoalKey('maintain', -120), 'maintenance');
});

test('the plan line runs from the start weight to the target', () => {
  const phase = makePhase();
  assert.equal(plannedWeightOn(phase, START), 82);
  assert.equal(plannedWeightOn(phase, plannedEnd(phase)), 76);
  assert.equal(plannedWeightOn(phase, key('2027-06-01')), 76);
  const [revision] = phase.revisions;
  assert.ok(
    Math.abs(
      plannedWeightOn(phase, addDays(START, 10)) -
        (82 + plannedKgPerDay(revision) * 10)
    ) < 1e-9
  );
});

test('a break moves the end of a weight phase and pauses its line', () => {
  const pause = {
    startDate: key('2026-12-30'),
    endDate: key('2027-01-05'),
  };
  const phase = makePhase({ breaks: [pause] });
  assert.equal(plannedEnd(phase), '2027-02-09');
  assert.equal(
    plannedWeightOn(phase, pause.startDate),
    plannedWeightOn(phase, key('2027-01-06'))
  );
  assert.equal(plannedWeightOn(phase, plannedEnd(phase)), 76);
  assert.equal(countBreakDays([pause], START, key('2027-01-01')), 2);
});

test('a break after the planned end does not move it', () => {
  const phase = makePhase({
    breaks: [{ startDate: key('2027-02-20'), endDate: key('2027-02-25') }],
  });
  assert.equal(plannedEnd(phase), '2027-02-02');
});

test('a break leaves the end of a date phase, with fewer days to cover', () => {
  const endDate = addDays(START, 42);
  const phase = makePhase(
    { breaks: [{ startDate: addDays(START, 7), endDate: addDays(START, 13) }] },
    { finish: { by: 'date', endDate } }
  );
  assert.equal(plannedEnd(phase), endDate);
  assert.equal(
    plannedWeightOn(phase, endDate),
    phase.revisions[0].targetWeight
  );
});

test('an edit keeps the line earlier days were judged by', () => {
  const phase = makePhase();
  const before = plannedWeightOn(phase, addDays(START, 5));
  const edited = {
    ...phase,
    revisions: [
      ...phase.revisions,
      cutPlan({
        from: addDays(START, 20),
        weight: 80.5,
        finish: { by: 'weight', targetWeight: 77 },
      }).revision,
    ],
  };
  assert.equal(plannedWeightOn(edited, addDays(START, 5)), before);
  assert.equal(plannedWeightOn(edited, addDays(START, 20)), 80.5);
  assert.equal(plannedWeightOn(edited, plannedEnd(edited)), 77);
});

test('names a phase after its direction and month', () => {
  assert.equal(defaultPhaseName('cut', START), 'Cut · Nov 2026');
  assert.equal(
    defaultPhaseName('maintain', key('2027-02-11')),
    'Maintain · Feb 2027'
  );
});
