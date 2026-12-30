import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays, plannedEnd } from '../../src/utils/phases/phasePlanning.ts';
import { buildPhaseReminders } from '../../src/utils/phases/phaseReminders.ts';
import { makeData, makePhase, START } from '../helpers/phasePlanFixtures.ts';
import type { PhasePlan } from '../../src/types/phasePlan.ts';
import type { DateKey } from '../../src/types/primitives.ts';
import type { PhaseData } from '../../src/utils/phases/phaseProgress.ts';

const remind = (phase: PhasePlan, data: PhaseData, today: DateKey, days = 7) =>
  buildPhaseReminders([phase], data, today, days).map(({ type, date }) => [
    type,
    date,
  ]);

const day = (offset: number) => addDays(START, offset);

test('a check-in is announced once its week has enough logged', () => {
  const phase = makePhase();
  const due = day(14);
  assert.deepEqual(
    remind(phase, makeData({ days: 9, kgPerWeek: -0.6 }), day(9)),
    []
  );
  assert.deepEqual(
    remind(phase, makeData({ days: 12, kgPerWeek: -0.6 }), day(12)),
    [['checkIn', due]]
  );
  const data = makeData({ days: 14, kgPerWeek: -0.6 });
  assert.deepEqual(remind(phase, data, due, 1), [['checkIn', due]]);
  assert.deepEqual(
    remind(
      makePhase({ checkIns: [{ date: due, choice: 'keep' }] }),
      data,
      due,
      1
    ),
    []
  );
});

test('the last day of a break is announced, not the break itself', () => {
  const phase = makePhase({
    breaks: [{ startDate: day(7), endDate: day(11) }],
  });
  const data = makeData({ days: 8, kgPerWeek: -0.6 });
  assert.deepEqual(remind(phase, data, day(8)), [['breakEnding', day(11)]]);
  assert.deepEqual(remind(phase, data, day(12), 1), []);
});

test('a finished phase is announced the day after its end', () => {
  const byDate = makePhase(
    {},
    { finish: { by: 'date', endDate: day(20) }, from: START }
  );
  assert.deepEqual(
    remind(byDate, makeData({ days: 5, kgPerWeek: 0 }), day(18)),
    [['finished', addDays(plannedEnd(byDate), 1)]]
  );
});

test('queued, future and closed phases stay silent', () => {
  const data = makeData({ days: 14, kgPerWeek: -0.6 });
  assert.deepEqual(remind(makePhase({ startDate: null }), data, day(14)), []);
  assert.deepEqual(
    remind(makePhase({ startDate: day(16) }), data, day(14)),
    []
  );
  assert.deepEqual(
    remind(
      makePhase({
        closing: {
          lastDay: day(13),
          reason: 'endedEarly',
          nextGoal: 'maintenance',
        },
      }),
      data,
      day(14)
    ),
    []
  );
});
