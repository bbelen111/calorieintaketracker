import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALIGNMENT_TEXT_FASTER,
  buildGoalPlanGoalModel,
  buildGoalTileCalorieSummary,
  GOAL_PLAN_NUDGE,
  GOAL_PLAN_STATE,
  NUDGE_LONG_CUT_DAYS,
  normalizeDismissedGoalNudge,
  PROJECTION_WEEKS,
  shortenVerdict,
} from '../../src/utils/calculations/goalPlanCard.ts';
import { createUnitFormatter } from '../../src/utils/units/unitFormatter.ts';

const TODAY = '2026-11-26';

import type { GoalPlanGoalModel } from '../../src/utils/calculations/goalPlanCard.ts';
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
  const model = buildGoalPlanGoalModel({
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
  const model = buildGoalPlanGoalModel({
    selectedGoal: 'cutting',
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.trend, null);
  assert.equal(model.projection, null);
  assert.equal(model.nudge, null);
});

test('goal state: one weigh-in -> no verdict yet, never a 0 rate', () => {
  const model = buildGoalPlanGoalModel({
    selectedGoal: 'cutting',
    weightEntries: [{ date: TODAY, weight: 80 }] as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.trend, null);
  assert.equal(model.projection, null);
});

test('goal state: a real trend gives a verdict and a projection', () => {
  const alignment = { text: 'On track', color: 'text-accent-green' };
  const model = buildGoalPlanGoalModel({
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
  const model = buildGoalPlanGoalModel({
    selectedGoal: 'maintenance',
    weightEntries: steadyEntries({ rate: 0 }) as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.projection!.isHolding, true);
});

test('goal state: a stale weigh-in hides the projection and nudges first', () => {
  const model = buildGoalPlanGoalModel({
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
  const model = buildGoalPlanGoalModel({
    selectedGoal: 'aggressive_cut',
    goalDurationDays: NUDGE_LONG_CUT_DAYS,
    weightEntries: steadyEntries({}) as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.deepEqual(model.nudge, { kind: GOAL_PLAN_NUDGE.LONG_CUT, weeks: 8 });
});

test('goal state: a long maintenance or bulk is not a long cut', () => {
  const model = buildGoalPlanGoalModel({
    selectedGoal: 'maintenance',
    goalDurationDays: NUDGE_LONG_CUT_DAYS * 2,
    weightEntries: steadyEntries({ rate: 0 }) as WeightEntry[],
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.equal(model.nudge, null);
});

test('goal state: a bulk gaining too fast is nudged', () => {
  const model = buildGoalPlanGoalModel({
    selectedGoal: 'bulking',
    weightEntries: steadyEntries({ rate: 1.2 }) as WeightEntry[],
    alignment: { text: ALIGNMENT_TEXT_FASTER, color: 'text-accent-yellow' },
    todayKey: TODAY,
  }) as GoalPlanGoalModel;
  assert.deepEqual(model.nudge, { kind: GOAL_PLAN_NUDGE.GAINING_FAST });
});

test('verdicts are shortened for the card; other wording passes through', () => {
  assert.equal(shortenVerdict(ALIGNMENT_TEXT_FASTER), 'Fast pace');
  assert.equal(shortenVerdict('Deviating from maintenance'), 'Drifting');
  assert.equal(shortenVerdict('On track'), 'On track');
  assert.equal(shortenVerdict('Too early to judge'), 'Too early');
  assert.equal(shortenVerdict('12 days behind'), '12d behind');
  assert.equal(shortenVerdict('1 day ahead'), '1d ahead');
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
