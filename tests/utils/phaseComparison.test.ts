import assert from 'node:assert/strict';
import test from 'node:test';

import { normalizeBodyTrendDays } from '../../src/constants/goals/bodyTrend.ts';
import { createSparklinePoints } from '../../src/utils/measurements/weight.ts';
import {
  buildPhaseComparison,
  comparedWeightOn,
} from '../../src/utils/phases/phaseComparison.ts';
import { addDays } from '../../src/utils/phases/phasePlanning.ts';
import { makeData, makePhase, START } from '../helpers/phasePlanFixtures.ts';

const DAY_35 = addDays(START, 34);
const DATA = makeData({ days: 34, kgPerWeek: -0.618 });

test('the plan has a weight on its own days and none outside them', () => {
  const comparison = buildPhaseComparison(makePhase(), DATA, DAY_35);
  assert.equal(comparedWeightOn(comparison, addDays(START, -1)), null);
  assert.equal(comparedWeightOn(comparison, START), 82);
  const { plannedEnd } = comparison.progress;
  assert.equal(comparedWeightOn(comparison, plannedEnd), 76);
  assert.equal(comparedWeightOn(comparison, addDays(plannedEnd, 1)), null);
  assert.ok(comparison.plannedKgPerWeek < -0.6);
});

test('a closed phase has no plan after its last day', () => {
  const lastDay = addDays(START, 20);
  const comparison = buildPhaseComparison(
    makePhase({
      closing: { lastDay, reason: 'endedEarly', nextGoal: 'maintenance' },
    }),
    DATA,
    DAY_35
  );
  assert.notEqual(comparedWeightOn(comparison, lastDay), null);
  assert.equal(comparedWeightOn(comparison, addDays(lastDay, 1)), null);
});

test('on a break the plan holds weight and stays level', () => {
  const from = addDays(START, 30);
  const phase = makePhase({
    breaks: [{ startDate: from, endDate: addDays(from, 9) }],
  });
  const comparison = buildPhaseComparison(phase, DATA, DAY_35);
  assert.equal(comparison.plannedKgPerWeek, 0);
  assert.equal(comparison.verdict.label, 'On a break');
  assert.equal(
    comparedWeightOn(comparison, addDays(from, 1)),
    comparedWeightOn(comparison, addDays(from, 6))
  );
});

test('a distant plan stretches the sparkline only a little', () => {
  const entries = [
    { date: '2026-12-01', weight: 80 },
    { date: '2026-12-02', weight: 80.4 },
  ];
  const near = createSparklinePoints(entries, { guide: () => 79 });
  assert.equal(near.min, 79);
  assert.equal(near.guidePoints.length, 2);
  const far = createSparklinePoints(entries, { guide: () => 70 });
  assert.equal(far.min, 78.5);
  assert.deepEqual(createSparklinePoints(entries).guidePoints, []);
});

test('the trend period is 7 or 14 days', () => {
  assert.equal(normalizeBodyTrendDays('14'), 14);
  assert.equal(normalizeBodyTrendDays(30), 7);
  assert.equal(normalizeBodyTrendDays(undefined), 7);
});
