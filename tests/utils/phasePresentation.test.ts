import test from 'node:test';
import assert from 'node:assert/strict';

import {
  describeAssessment,
  describeCardFinish,
  describeCheckIn,
  describeHeadline,
  describeNextCheckIn,
  describePhaseDay,
  describePlanProblem,
  describeVerdict,
  formatDateRange,
  formatPacePercent,
  formatPhaseLength,
} from '../../src/utils/phases/phasePresentation.ts';
import { buildPhaseChart } from '../../src/utils/phases/phaseChart.ts';
import { buildPhaseCheckIn } from '../../src/utils/phases/phaseCheckIn.ts';
import { addDays } from '../../src/utils/phases/phasePlanning.ts';
import {
  averageTdee,
  buildPhaseProgress,
} from '../../src/utils/phases/phaseProgress.ts';
import { startingWeightOn } from '../../src/utils/phases/phaseTrend.ts';
import {
  createUnitFormatter,
  METRIC_UNITS,
} from '../../src/utils/units/unitFormatter.ts';
import {
  BMR,
  key,
  makeData,
  makePhase,
  START,
  TDEE,
} from '../helpers/phasePlanFixtures.ts';
import type { PhasePlan } from '../../src/types/phasePlan.ts';

const TODAY = addDays(START, 34);

const read = (
  options: Partial<Parameters<typeof makeData>[0]> = {},
  phase: PhasePlan = makePhase(),
  units = METRIC_UNITS
) => {
  const days = options.days ?? 34;
  const today = addDays(START, days);
  const data = makeData({ days, kgPerWeek: -0.61, ...options });
  const progress = buildPhaseProgress(phase, data, today);
  return {
    data,
    progress,
    verdict: describeVerdict(phase, progress, today),
    headline: describeHeadline(phase, progress, today, units),
    cardFinish: describeCardFinish(phase, progress, today, units),
    assessment: describeAssessment(phase, data, progress, today, units),
  };
};

const maintain = () =>
  makePhase(
    { name: 'Maintain' },
    {
      direction: 'maintain',
      weight: 82,
      finish: { by: 'date', endDate: addDays(START, 55) },
    }
  );

test('a phase that follows its plan needs no change', () => {
  const { verdict, headline, assessment } = read();
  assert.deepEqual(verdict, { label: 'On track', tone: 'good' });
  assert.equal(headline.label, 'Forecast finish');
  assert.match(headline.detail, /^planned /);
  assert.equal(
    assessment,
    'Intake and weight both match the plan. No change needed.'
  );
});

test("the card's line leaves out what the card already shows", () => {
  assert.match(read().cardFinish, /^Finish \w+ \d+, planned \w+ \d+$/);
  // Too early: the verdict above it says why there is no forecast.
  assert.match(read({ days: 9 }).cardFinish, /^Planned finish \w+ \d+$/);
  const byDate = makePhase(
    {},
    { finish: { by: 'date', endDate: addDays(START, 55) } }
  );
  assert.match(
    read({}, byDate).cardFinish,
    /^Forecast \d+\.\d kg, planned \d+\.\d$/
  );
  const onBreak = makePhase({
    breaks: [{ startDate: TODAY, endDate: addDays(TODAY, 6) }],
  });
  assert.equal(read({}, onBreak).cardFinish, 'Break ends Jan 5');
  assert.match(read({}, maintain()).cardFinish, /^Ends \w+ \d+$/);
});

test('the delay is put down to intake only when intake covers it', () => {
  const eaten = read({ kgPerWeek: -0.45, day: { gap: 160 } });
  assert.match(eaten.verdict.label, /^\d+ days behind$/);
  assert.equal(eaten.verdict.tone, 'warn');
  assert.equal(
    eaten.assessment,
    'Intake averages 160 kcal/day above target. This accounts for the delay.'
  );
  assert.match(
    read({ kgPerWeek: -0.42 }).assessment,
    /^Intake does not explain the delay/
  );
});

test('the first two weeks are not judged', () => {
  const { verdict, headline, assessment, progress } = read({ days: 9 });
  assert.equal(verdict.label, 'Too early to judge');
  assert.equal(headline.label, 'Planned finish');
  assert.equal(headline.detail, 'forecast from day 15');
  assert.match(assessment, /first two weeks/);
  assert.equal(
    describeNextCheckIn(progress, addDays(START, 9)),
    'First check-in: Dec 10'
  );
  assert.equal(
    describeNextCheckIn(progress, addDays(START, 13)),
    'First check-in: tomorrow'
  );
});

test('a maintain phase is read by its range and its days left', () => {
  const inside = read({ kgPerWeek: 0.05, day: { delta: 0 } }, maintain());
  assert.equal(inside.verdict.label, 'In range');
  assert.equal(inside.headline.value, '21 days');
  assert.match(inside.assessment, /above the start, inside the 1% range\.$/);

  const outside = read(
    { kgPerWeek: 0.3, day: { delta: 0, gap: 330 } },
    maintain()
  );
  assert.equal(outside.verdict.label, 'Above range');
  assert.match(outside.assessment, /outside the 1% range\. Intake averages/);
});

test('a break is named instead of judged', () => {
  const phase = makePhase({
    breaks: [{ startDate: TODAY, endDate: addDays(TODAY, 6) }],
  });
  const { verdict, headline, assessment } = read({}, phase);
  assert.equal(verdict.label, 'On a break');
  assert.equal(headline.value, 'Jan 5');
  assert.match(assessment, /resumes on Jan 6\.$/);
});

test('days read as a position while running and as a length after', () => {
  assert.equal(describePhaseDay(read().progress), 'Day 35 of 69');
  const done = makePhase(
    {},
    { finish: { by: 'date', endDate: addDays(START, 27) } }
  );
  assert.equal(
    describePhaseDay(read({}, done).progress),
    '28 days, planned 28'
  );
  assert.equal(
    describePhaseDay(read({}, makePhase({ startDate: null })).progress),
    '10 weeks'
  );
});

test('the check-in names the TDEE error behind an unexplained delay', () => {
  const phase = makePhase();
  const today = addDays(START, 35);
  const checkInFor = (kgPerWeek: number, gap: number) => {
    const checkIn = buildPhaseCheckIn(
      phase,
      makeData({ days: 35, kgPerWeek, day: { gap } }),
      today,
      { tdee: TDEE, bmr: BMR }
    );
    assert.ok(checkIn);
    return describeCheckIn(phase, checkIn, METRIC_UNITS);
  };
  const adjust = checkInFor(-0.42, 0);
  assert.equal(adjust.title, 'Plan needs a change');
  assert.match(
    adjust.text,
    /^Intake matched the target, but weight fell more slowly than planned\. Your TDEE is likely about \d+ kcal\/day below the estimate\.$/
  );
  assert.equal(checkInFor(-0.42, 210).title, 'Intake above target');
  assert.equal(checkInFor(-0.62, 0).title, 'On plan');
});

test('energy and weight follow the unit settings', () => {
  const units = createUnitFormatter({ energy: 'kJ', bodyWeight: 'lb' });
  const { assessment } = read(
    { kgPerWeek: -0.45, day: { gap: 160 } },
    makePhase(),
    units
  );
  assert.match(assessment, /kJ\/day above/);
});

test('short labels', () => {
  assert.equal(formatPhaseLength(13), '13 days');
  assert.equal(formatPhaseLength(70), '10 weeks');
  assert.equal(
    formatDateRange(key('2026-12-24'), key('2026-12-30')),
    'Dec 24 – 30'
  );
  assert.equal(
    formatDateRange(key('2026-11-26'), key('2026-12-02')),
    'Nov 26 – Dec 2'
  );
  assert.equal(formatPacePercent('cut', 0.75), 'Standard, 0.75%');
  assert.equal(formatPacePercent('cut', 0.6), '0.6%');
  assert.match(describePlanProblem('wrongDirection', 'bulk'), /above/);
  assert.match(describePlanProblem('paceBlocked', 'cut'), /1\.5%/);
});

test('the chart runs from the start to the later of plan and forecast', () => {
  const phase = makePhase();
  const { data, progress } = read({ kgPerWeek: -0.45 }, phase);
  const frame = { width: 320, height: 150, top: 16, bottom: 17, side: 6 };
  const chart = buildPhaseChart(phase, data, progress, TODAY, frame);
  assert.equal(chart.start.date, START);
  assert.ok(chart.end.date > progress.plannedEnd);
  assert.equal(chart.line[0].x, 6);
  assert.equal(chart.forecast[1].x, 314);
  assert.ok(chart.plan[1].x < 314);
  const points = [...chart.line, ...chart.plan, ...chart.forecast];
  assert.ok(points.every(({ y }) => y >= 16 && y <= 133));
  // Behind plan in a cut: the free corner is up and to the right.
  assert.equal(chart.tag?.anchor, 'start');
  assert.ok((chart.tag?.y ?? 0) < (chart.latest?.y ?? 0));
});

test('the line runs through the weigh-ins, breaks included', () => {
  const pause = {
    startDate: addDays(START, 20),
    endDate: addDays(START, 24),
  };
  const phase = makePhase({ breaks: [pause] });
  const today = addDays(START, 34);
  const data = makeData({ days: 34, kgPerWeek: -0.61 });
  // Ten days without a weigh-in.
  data.weightEntries = data.weightEntries.filter(
    ({ date }) => date < addDays(START, 5) || date > addDays(START, 14)
  );
  const progress = buildPhaseProgress(phase, data, today);
  const chart = buildPhaseChart(phase, data, progress, today, {
    width: 320,
    height: 176,
    top: 30,
    bottom: 17,
    side: 6,
  });
  const last = data.weightEntries[data.weightEntries.length - 1];
  assert.equal(chart.latest?.weight, last.weight);
  assert.equal(chart.weighIns.length, data.weightEntries.length);
  assert.ok(chart.weighIns.some(({ date }) => date === pause.startDate));
  const bridged = chart.line.filter(({ isInterpolated }) => isInterpolated);
  assert.equal(bridged.filter(({ gapLength }) => gapLength === 10).length, 10);
  assert.equal(
    chart.line.length - bridged.length,
    chart.weighIns.length + (chart.weighIns[0].date === START ? 0 : 1)
  );
});

test('a weight that barely moves stays a flat line', () => {
  const { data, progress } = read({ kgPerWeek: 0 }, maintain());
  const chart = buildPhaseChart(maintain(), data, progress, TODAY, {
    width: 320,
    height: 120,
    top: 10,
    bottom: 10,
    side: 6,
  });
  const ys = chart.line.map(({ y }) => y);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 50);
});

test('line names sit off their lines, on opposite sides', () => {
  const frame = { width: 330, height: 400, top: 34, bottom: 26, side: 12 };
  const { data, progress } = read({ kgPerWeek: -0.45 }, makePhase());
  const chart = buildPhaseChart(makePhase(), data, progress, TODAY, frame);
  const [plan, forecast] = chart.labels;
  // Behind in a cut: the plan falls below the forecast.
  assert.deepEqual([plan.text, plan.anchor], ['Plan', 'end']);
  assert.deepEqual([forecast.text, forecast.anchor], ['Forecast', 'start']);
  assert.ok(plan.x < forecast.x);
});

test('a height of the chart reads back as the weight drawn there', () => {
  const frame = { width: 330, height: 400, top: 34, bottom: 26, side: 12 };
  const { data, progress } = read({ kgPerWeek: -0.45 }, makePhase());
  const chart = buildPhaseChart(makePhase(), data, progress, TODAY, frame);
  const { x, y } = chart.place(START, 80);
  assert.equal(x, 12);
  assert.ok(Math.abs(chart.weightAt(y) - 80) < 0.02);
});

test('the chart of a phase to come has a plan and nothing else', () => {
  const phase = makePhase({ startDate: null });
  const { data, progress } = read({}, phase);
  const chart = buildPhaseChart(phase, data, progress, TODAY, {
    width: 320,
    height: 90,
    top: 14,
    bottom: 17,
    side: 6,
  });
  assert.equal(chart.latest, null);
  assert.deepEqual(chart.line, []);
  assert.equal(chart.today, null);
  assert.deepEqual(chart.weighIns, []);
  assert.deepEqual(chart.forecast, []);
  assert.equal(chart.plan.length, 2);
});

test('a plan starts from recent weigh-ins and recorded TDEE', () => {
  const entries = [
    { date: key('2026-12-01'), weight: 84 },
    { date: key('2026-12-20'), weight: 81 },
    { date: key('2026-12-22'), weight: 80 },
  ];
  assert.equal(startingWeightOn(entries, key('2026-12-23'), 70), 80.5);
  assert.equal(startingWeightOn(entries, key('2026-12-12'), 70), 81);
  assert.equal(startingWeightOn(entries, key('2026-10-01'), 70), 70);
  assert.equal(averageTdee({}, TODAY), null);
  assert.equal(
    averageTdee(makeData({ days: 34, kgPerWeek: 0 }).dailySnapshots, TODAY),
    TDEE
  );
});
