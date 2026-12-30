import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEV_SCENARIOS,
  buildScenarioData,
  getDevScenario,
} from '../../src/dev/scenarios.ts';

const END = '2026-03-31';
const NOW = Date.UTC(2026, 2, 31, 12, 0, 0);

test('scenario catalog has unique ids and builder is deterministic', () => {
  const ids = DEV_SCENARIOS.map((scenario) => scenario.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(getDevScenario('cut_28')?.id, 'cut_28');
  assert.equal(getDevScenario('nope'), null);

  const first = buildScenarioData({
    scenarioId: 'cut_28',
    endDateKey: END,
    nowMs: NOW,
  });
  const second = buildScenarioData({
    scenarioId: 'cut_28',
    endDateKey: END,
    nowMs: NOW,
  });
  assert.deepEqual(first.data, second.data);
  assert.deepEqual(first.affectedDates, second.affectedDates);
});

test('cut scenario generates 28 days of history and no active phase', () => {
  const built = buildScenarioData({
    scenarioId: 'cut_28',
    endDateKey: END,
    nowMs: NOW,
  });
  const { data } = built;
  assert.equal(data.selectedGoal, 'cutting');
  assert.equal(data.age, 32);
  assert.equal(Object.keys(data.nutritionData!).length, 28);
  assert.equal(data.stepEntries!.length, 28);
  assert.equal(data.cardioSessions!.length, 8);
  assert.equal(data.trainingSessions!.length, 8);
  assert.equal(data.weightEntries!.length, 15);
  assert.equal(data.bodyFatEntries!.length, 8);
  assert.deepEqual(data.dailySnapshots, {});
  assert.equal(built.phaseSpec, null);
  assert.ok(built.stats.totalEntries > 100);
  assert.ok(built.affectedDates.length > 0);
  // Core settings stay canonical defaults unless the scenario overrides them.
  assert.equal(data.smartTefEnabled, false);
  assert.equal(data.selectedGoal, 'cutting');
});

test('bulk phase scenario carries a phase plan relative to endDateKey', () => {
  const built = buildScenarioData({
    scenarioId: 'bulk_phase',
    endDateKey: END,
    nowMs: NOW,
  });
  assert.equal(built.data.selectedGoal, 'bulking');
  assert.equal(Object.keys(built.data.nutritionData!).length, 56);
  const { revisions, ...phase } = built.phaseSpec!;
  assert.deepEqual(phase, {
    name: 'Lean Bulk Phase',
    direction: 'bulk',
    finishBy: 'date',
    startDate: '2026-02-17',
    proteinTarget: null,
  });
  assert.equal(revisions.length, 1);
  assert.equal(revisions[0].dailyDelta, 300);
  // The plan starts at the generated weight of its first day.
  assert.ok(Math.abs(revisions[0].weight - 70.3) < 0.6);
});

test('fresh defaults scenario produces empty default data', () => {
  const built = buildScenarioData({
    scenarioId: 'fresh_defaults',
    endDateKey: END,
    nowMs: NOW,
  });
  assert.equal(built.stats.totalEntries, 0);
  assert.deepEqual(built.data.nutritionData, {});
  assert.equal(built.data.stepEntries!.length, 0);
  assert.equal(built.phaseSpec, null);
  assert.equal(built.data.selectedGoal, 'maintenance');
});
