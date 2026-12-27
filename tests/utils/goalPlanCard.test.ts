import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALIGNMENT_TEXT_FASTER,
  buildGoalPlanCardModel,
  buildGoalTileCalorieSummary,
  GOAL_PLAN_NUDGE,
  GOAL_PLAN_STATE,
  judgePhasePace,
  NUDGE_LONG_CUT_DAYS,
  normalizeDismissedGoalNudge,
  PROJECTION_WEEKS,
  selectPhaseLedgerInput,
  shortenVerdict,
} from '../../src/utils/calculations/goalPlanCard.ts';
import { createUnitFormatter } from '../../src/utils/units/unitFormatter.ts';

const TODAY = '2026-11-26';

import type { Phase } from '../../src/types/phases.ts';
import type {
  GoalPlanGoalModel,
  GoalPlanPhaseModel,
} from '../../src/utils/calculations/goalPlanCard.ts';
import type { WeightEntry } from '../../src/types/measurements.ts';

// A steady weigh-in every other day ending `endKey`, `rate` kg/week.
const steadyEntries = ({
  endKey = TODAY,
  count = 10,
  start = 80,
  rate = -0.5,
}) => {
  const end = new Date(`${endKey}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => {
    const offsetDays = (count - 1 - index) * 2;
    const date = new Date(end);
    date.setUTCDate(date.getUTCDate() - offsetDays);
    return {
      date: date.toISOString().slice(0, 10),
      weight: Math.round((start + (rate / 7) * index * 2) * 100) / 100,
    };
  });
};

test('goal state: day in goal counts the first day as day 1', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    goalDurationDays: 0,
    todayKey: TODAY,
  });
  assert.equal(model.state, GOAL_PLAN_STATE.GOAL);
  assert.equal(model.dayInGoal, 1);
});

test('dismissed nudge normalizer keeps only known goal-state nudge kinds', () => {
  assert.equal(
    normalizeDismissedGoalNudge(GOAL_PLAN_NUDGE.LONG_CUT),
    GOAL_PLAN_NUDGE.LONG_CUT
  );
  assert.equal(
    normalizeDismissedGoalNudge(GOAL_PLAN_NUDGE.STALE_WEIGH_IN),
    GOAL_PLAN_NUDGE.STALE_WEIGH_IN
  );
  assert.equal(
    normalizeDismissedGoalNudge(GOAL_PLAN_NUDGE.GAINING_FAST),
    GOAL_PLAN_NUDGE.GAINING_FAST
  );
  for (const bad of [null, undefined, '', 'bogus', 7, {}]) {
    assert.equal(normalizeDismissedGoalNudge(bad), null);
  }
});

test('goal state: no weigh-ins -> no verdict, no projection', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.trend, null);
  assert.equal(model.projection, null);
  assert.equal(model.nudge, null);
});

test('goal state: one weigh-in -> no verdict yet, never a 0 rate', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    weightEntries: [{ date: TODAY, weight: 80 }] as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.trend, null);
  assert.equal(model.projection, null);
});

test('goal state: a real trend gives a verdict and a projection', () => {
  const alignment = { text: 'On track', color: 'text-accent-green' };
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    weightEntries: steadyEntries({ rate: -0.5 }) as WeightEntry[],
    alignment,
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.ok(model.trend);
  assert.ok(Math.abs(model.trend.weeklyRate + 0.5) < 0.05);
  assert.equal(model.trend.alignment, alignment);
  assert.equal(model.projection!.weeks, PROJECTION_WEEKS);
  assert.equal(model.projection!.isHolding, false);
  assert.ok(model.projection!.weightKg < 80);
});

test('goal state: a flat trend projects as holding', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'maintenance',
    weightEntries: steadyEntries({ rate: 0 }) as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.projection!.isHolding, true);
});

test('goal state: a stale weigh-in hides the projection and nudges first', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    goalDurationDays: NUDGE_LONG_CUT_DAYS + 10,
    weightEntries: steadyEntries({ endKey: '2026-11-16' }) as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.projection, null);
  assert.deepEqual(model.nudge, {
    kind: GOAL_PLAN_NUDGE.STALE_WEIGH_IN,
    days: 10,
  });
});

test('goal state: a long cut suggests a maintenance week', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'aggressive_cut',
    goalDurationDays: NUDGE_LONG_CUT_DAYS,
    weightEntries: steadyEntries({}) as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.deepEqual(model.nudge, { kind: GOAL_PLAN_NUDGE.LONG_CUT, weeks: 8 });
});

test('goal state: a long maintenance or bulk is not a long cut', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'maintenance',
    goalDurationDays: NUDGE_LONG_CUT_DAYS * 2,
    weightEntries: steadyEntries({ rate: 0 }) as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.nudge, null);
});

test('goal state: a bulk gaining too fast is nudged', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'bulking',
    weightEntries: steadyEntries({ rate: 1.2 }) as WeightEntry[],
    alignment: { text: ALIGNMENT_TEXT_FASTER, color: 'text-accent-yellow' },
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.deepEqual(model.nudge, { kind: GOAL_PLAN_NUDGE.GAINING_FAST });
});

const basePhase = {
  name: 'Summer Cut',
  startDate: '2026-11-09',
  endDate: '2027-01-03',
  targetWeight: null,
  startingWeight: 80,
};

test('phase state: day X of Y with time progress', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: basePhase,
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]);
  assert.equal(model.state, GOAL_PLAN_STATE.PHASE);
  assert.equal(model.phaseName, 'Summer Cut');
  assert.equal(model.dayNumber, 18);
  assert.equal(model.totalDays, 56);
  assert.equal(model.progress!.kind, 'time');
  assert.equal(model.progress!.percent, 32);
});

test('phase state: weigh-ins from before the phase do not drive progress', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, targetWeight: 76 },
    // Only weigh-ins before the phase started: falls back to elapsed time.
    weightEntries: steadyEntries({ endKey: '2026-11-01' }),
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel;
  assert.equal(model.progress!.kind, 'time');
});

test('phase state: weight progress toward a target weight', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, targetWeight: 76 },
    weightEntries: [
      { date: '2026-11-10', weight: 80 },
      { date: '2026-11-25', weight: 79 },
    ],
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel;
  assert.equal(model.progress!.kind, 'weight');
  assert.equal(model.progress!.percent, 25);
});

test('phase state: moving away from the target never goes below 0 %', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, targetWeight: 76 },
    weightEntries: [{ date: '2026-11-20', weight: 81 }],
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel;
  assert.equal(model.progress!.percent, 0);
});

test('phase state: open-ended phase has no total and no time bar', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'bulking',
    phase: { ...basePhase, endDate: null },
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]);
  assert.equal(model.state, GOAL_PLAN_STATE.PHASE);
  assert.equal(model.totalDays, null);
  assert.equal(model.progress, null);
  assert.equal(model.dayNumber, 18);
});

test('phase ending: within 3 days of the end date', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, endDate: '2026-11-28' },
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]);
  assert.equal(model.state, GOAL_PLAN_STATE.PHASE_ENDING);
  assert.equal(model.daysLeft, 2);
});

test('phase overdue: still active past its end date', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, endDate: '2026-11-20', targetWeight: 76 },
    weightEntries: [
      { date: '2026-11-15', weight: 79 },
      // After the end date: not part of the phase.
      { date: '2026-11-24', weight: 76 },
    ],
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]);
  assert.equal(model.state, GOAL_PLAN_STATE.PHASE_OVERDUE);
  assert.equal(model.daysLeft, -6);
  assert.equal(model.progress!.percent, 25);
});

test('phase upcoming: a phase that has not started yet', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, startDate: '2026-11-30' },
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]);
  assert.equal(model.state, GOAL_PLAN_STATE.PHASE);
  assert.equal(model.dayNumber, null);
  assert.equal(model.startsInDays, 4);
  assert.equal(model.progress!.percent, 0);
});

test('phase state: start, current, change and targets', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, targetWeight: 76, targetBodyFat: 14.5 },
    weightEntries: [{ date: '2026-11-25', weight: 79 }],
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel;
  assert.deepEqual(model.weight, {
    startKg: 80,
    currentKg: 79,
    changeKg: -1,
    targetKg: 76,
  });
  assert.equal(model.targetBodyFat, 14.5);
});

test('phase state: no weigh-in in the phase -> no current weight or change', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: basePhase,
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel;
  assert.equal(model.weight.currentKg, null);
  assert.equal(model.weight.changeKg, null);
});

test('phase state: a lone weigh-in is never compared with itself', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    phase: { ...basePhase, startingWeight: null },
    weightEntries: [{ date: '2026-11-25', weight: 79 }],
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel;
  assert.equal(model.weight.startKg, 79);
  assert.equal(model.weight.changeKg, null);
});

test('phase adherence input keeps only the days of the phase', () => {
  const snapshots = Object.fromEntries(
    ['2026-11-08', '2026-11-09', '2026-11-20', '2026-11-22'].map((date) => [
      date,
      { date },
    ])
  );
  const running = selectPhaseLedgerInput({
    phase: basePhase,
    snapshots,
    todayKey: TODAY,
  } as Parameters<typeof selectPhaseLedgerInput>[0]);
  assert.deepEqual(
    running.snapshots.map((snapshot) => snapshot.date),
    ['2026-11-09', '2026-11-20', '2026-11-22']
  );
  assert.equal(running.todayKey, TODAY);

  // Overdue: nothing after the end date, and the window ends on it.
  const overdue = selectPhaseLedgerInput({
    phase: { ...basePhase, endDate: '2026-11-20' },
    snapshots,
    todayKey: TODAY,
  } as Parameters<typeof selectPhaseLedgerInput>[0]);
  assert.deepEqual(
    overdue.snapshots.map((snapshot) => snapshot.date),
    ['2026-11-09', '2026-11-20']
  );
  assert.equal(overdue.todayKey, '2026-11-21');
});

test('verdicts are shortened for the card; other wording passes through', () => {
  assert.equal(shortenVerdict(ALIGNMENT_TEXT_FASTER), 'Fast pace');
  assert.equal(shortenVerdict('Deviating from maintenance'), 'Drifting');
  assert.equal(shortenVerdict('On track'), 'On track');
});

test('phase pace: the planned rate runs from start to target weight', () => {
  const model = buildGoalPlanCardModel({
    selectedGoal: 'cutting',
    // 55 days from start to end.
    phase: { ...basePhase, targetWeight: 76 },
    todayKey: TODAY,
  } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel;
  assert.ok(Math.abs(model.pace.plannedWeeklyRateKg! - (-4 / 55) * 7) < 1e-9);
  assert.equal(model.pace.trend, null);
  assert.equal(model.pace.verdict, null);
});

test('phase pace: no target weight or end date -> no planned rate', () => {
  for (const phase of [
    basePhase,
    { ...basePhase, targetWeight: 76, endDate: null },
  ] as Phase[]) {
    const model = buildGoalPlanCardModel({
      selectedGoal: 'cutting',
      phase,
      todayKey: TODAY,
    }) as GoalPlanPhaseModel;
    assert.equal(model.pace.plannedWeeklyRateKg, null);
  }
});

test('phase pace: a rate needs a week of weigh-ins inside the phase', () => {
  const build = (weightEntries: { date: string; weight: number }[]) =>
    (
      buildGoalPlanCardModel({
        selectedGoal: 'cutting',
        phase: { ...basePhase, targetWeight: 76 },
        weightEntries,
        todayKey: TODAY,
      } as Parameters<typeof buildGoalPlanCardModel>[0]) as GoalPlanPhaseModel
    ).pace;

  // Six days apart, and an older weigh-in from before the phase.
  assert.equal(
    build([
      { date: '2026-11-01', weight: 81 },
      { date: '2026-11-19', weight: 80 },
      { date: '2026-11-25', weight: 79.5 },
    ]).trend,
    null
  );

  const pace = build([
    { date: '2026-11-18', weight: 80 },
    { date: '2026-11-25', weight: 79.5 },
  ]);
  assert.ok(Math.abs(pace.trend!.weeklyRate + 0.5) < 1e-9);
  assert.equal(pace.verdict!.text, 'On track');
});

test('phase pace verdicts follow the planned direction and size', () => {
  const text = (current: number, planned: number) =>
    judgePhasePace(current, planned).text;
  assert.equal(text(0.6, 0.63), 'On track');
  assert.equal(text(0.3, 0.63), 'Slower than goal target');
  assert.equal(text(1, 0.63), ALIGNMENT_TEXT_FASTER);
  assert.equal(text(-0.2, 0.63), 'Not gaining as expected');
  assert.equal(text(-0.5, -0.52), 'On track');
  assert.equal(text(0, -0.52), 'Not losing as expected');
  assert.equal(text(0.05, 0), 'On track');
  assert.equal(text(0.4, 0), 'Deviating from maintenance');
});

test('goal tile calorie summary: live steps formats delta and TDEE across goals and phases', () => {
  const cut = buildGoalTileCalorieSummary({
    selectedGoal: 'aggressive_cut',
    calorieTarget: { type: 'live_steps', targetCalories: 2080, tdee: 2580 },
  });
  assert.deepEqual(cut, {
    caloriesValue: '2,080',
    caloriesUnit: 'kcal',
    subtitle: '-500 from 2,580 TDEE',
  });

  const bulk = buildGoalTileCalorieSummary({
    selectedGoal: 'bulking',
    todayCalorieTarget: 2880,
    todayTdee: 2580,
  });
  assert.deepEqual(bulk, {
    caloriesValue: '2,880',
    caloriesUnit: 'kcal',
    subtitle: '+300 from 2,580 TDEE',
  });

  const maint = buildGoalTileCalorieSummary({
    selectedGoal: 'maintenance',
    calorieTarget: { type: 'live_steps', targetCalories: 2580, tdee: 2580 },
  });
  assert.deepEqual(maint, {
    caloriesValue: '2,580',
    caloriesUnit: 'kcal',
    subtitle: "At today's TDEE",
  });

  const phaseSmart = buildGoalTileCalorieSummary({
    selectedGoal: 'cutting',
    balanceTarget: 550,
    calorieTarget: { type: 'live_steps', targetCalories: 2030, tdee: 2580 },
  });
  assert.deepEqual(phaseSmart, {
    caloriesValue: '2,030',
    caloriesUnit: 'kcal',
    subtitle: '-550 from 2,580 TDEE',
  });
});

test('goal tile calorie summary: fixed and projected sources show source label instead of TDEE', () => {
  assert.deepEqual(
    buildGoalTileCalorieSummary({
      selectedGoal: 'aggressive_cut',
      calorieTarget: {
        type: 'step_goal',
        steps: 10000,
        targetCalories: 2230,
        tdee: 2730,
      },
    }),
    {
      caloriesValue: '2,230',
      caloriesUnit: 'kcal',
      subtitle: '-500 · 10,000 step goal',
    }
  );

  assert.deepEqual(
    buildGoalTileCalorieSummary({
      selectedGoal: 'maintenance',
      calorieTarget: {
        type: 'step_goal',
        steps: 10000,
        targetCalories: 2730,
        tdee: 2730,
      },
    }),
    {
      caloriesValue: '2,730',
      caloriesUnit: 'kcal',
      subtitle: 'TDEE at 10,000 step goal',
    }
  );

  assert.deepEqual(
    buildGoalTileCalorieSummary({
      selectedGoal: 'aggressive_cut',
      calorieTarget: {
        type: 'average_steps',
        windowKey: '7d',
        steps: 8500,
        targetCalories: 2150,
      },
    }),
    {
      caloriesValue: '2,150',
      caloriesUnit: 'kcal',
      subtitle: '-500 · 7d avg steps',
    }
  );

  assert.deepEqual(
    buildGoalTileCalorieSummary({
      selectedGoal: 'maintenance',
      calorieTarget: {
        type: 'average_steps',
        windowKey: '7d',
        steps: 8500,
        targetCalories: 2650,
      },
    }),
    {
      caloriesValue: '2,650',
      caloriesUnit: 'kcal',
      subtitle: 'TDEE at 7d avg steps',
    }
  );

  assert.deepEqual(
    buildGoalTileCalorieSummary({
      selectedGoal: 'aggressive_cut',
      calorieTarget: {
        type: 'step_range',
        steps: '10k',
        targetCalories: 2190,
      },
    }),
    {
      caloriesValue: '2,190',
      caloriesUnit: 'kcal',
      subtitle: '-500 · 10k steps (est.)',
    }
  );

  assert.deepEqual(
    buildGoalTileCalorieSummary({
      selectedGoal: 'maintenance',
      calorieTarget: {
        type: 'step_range',
        steps: '12k',
        targetCalories: 2390,
      },
    }),
    {
      caloriesValue: '2,390',
      caloriesUnit: 'kcal',
      subtitle: 'TDEE at 12k steps (est.)',
    }
  );
});

test('goal tile calorie summary: converts energy to kJ and falls back cleanly when target missing', () => {
  const kjUnits = createUnitFormatter({ energy: 'kJ' });
  const kjSummary = buildGoalTileCalorieSummary({
    selectedGoal: 'aggressive_cut',
    calorieTarget: { type: 'live_steps', targetCalories: 2080, tdee: 2580 },
    units: kjUnits,
  });
  assert.deepEqual(kjSummary, {
    caloriesValue: '8,703',
    caloriesUnit: 'kJ',
    subtitle: '-2,092 from 10,795 TDEE',
  });

  const missing = buildGoalTileCalorieSummary({
    selectedGoal: 'cutting',
    fallbackDescription: '-300 kcal deficit',
  });
  assert.deepEqual(missing, {
    caloriesValue: null,
    caloriesUnit: 'kcal',
    subtitle: '-300 kcal deficit',
  });
});
