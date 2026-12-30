import { getDateKeyDayDifference, getTodayDateKey } from '../data/dateKeys.ts';
import {
  calculateWeightTrend,
  sortWeightEntries,
} from '../measurements/weight.ts';
import { resolveGoalCalorieDelta } from './calculations.ts';
import { METRIC_UNITS } from '../units/unitFormatter.ts';
import { hasTrendData } from './goalAlignment.ts';
import { isCheckInReady } from '../phases/phaseCheckIn.ts';
import { buildPhaseProgress } from '../phases/phaseProgress.ts';
import type { MetricTrend, WeightEntry } from '../../types/measurements.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { GoalKey } from '../../types/phases.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { PhaseData, PhaseProgress } from '../phases/phaseProgress.ts';
import type { CalorieTargetOption } from '../../hooks/useCalorieTargetAndBreakdown.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

export type GoalPlanNudgeKind =
  (typeof GOAL_PLAN_NUDGE)[keyof typeof GOAL_PLAN_NUDGE];

interface GoalPlanNudge {
  kind: GoalPlanNudgeKind;
  days?: number;
  weeks?: number;
}

export interface PlanVerdict {
  readonly text: string;
  readonly color: string;
}

type WeightTrend = MetricTrend<WeightEntry>;

interface GoalModelInput {
  selectedGoal: string;
  goalDurationDays?: number;
  sortedEntries: WeightEntry[];
  weightTrend: WeightTrend | null;
  alignment: PlanVerdict | null;
  todayKey: string;
}

interface GoalTileInput {
  selectedGoal: string;
  balanceTarget?: number | null;
  calorieTarget?: Partial<CalorieTargetOption> | null;
  todayCalorieTarget?: number | null;
  todayTdee?: number | null;
  units?: UnitFormatter;
  fallbackDescription?: string;
  subtitleOverride?: string | null;
}

export type GoalPlanGoalModel = ReturnType<typeof buildGoalModel>;
export interface GoalPlanPhaseModel {
  state: 'phase';
  phase: PhasePlan;
  progress: PhaseProgress;
  isCheckInReady: boolean;
  today: DateKey;
}
export type GoalPlanCardModel = GoalPlanGoalModel | GoalPlanPhaseModel;

/**
 * Display model for the Home "Your Goal" card.
 *
 * Without a phase it answers "is my goal working?" (day in goal, weight-trend
 * verdict, a short projection and at most one coach nudge). With one it hands
 * on the phase's own progress, the same the Logbook and the detail screen read.
 *
 * Pure and honest: a value with no real data behind it is `null`, never a
 * zero - callers render nothing for it. The adherence strip is not built here;
 * it comes straight from `buildDayLedgerCardSummary`.
 */

export const GOAL_PLAN_STATE = Object.freeze({
  GOAL: 'goal',
  PHASE: 'phase',
});

export const GOAL_PLAN_NUDGE = Object.freeze({
  STALE_WEIGH_IN: 'staleWeighIn',
  LONG_CUT: 'longCut',
  GAINING_FAST: 'gainingFast',
});

const GOAL_PLAN_NUDGE_KINDS = new Set(Object.values(GOAL_PLAN_NUDGE));

/**
 * The persisted `userData.dismissedGoalNudge` value: one of the goal-state
 * nudge kinds, or `null` when no nudge is dismissed. Unknown/corrupt values
 * load as `null` so a stale or hand-edited profile can never suppress a nudge.
 */
export const normalizeDismissedGoalNudge = (
  value: unknown
): GoalPlanNudgeKind | null =>
  GOAL_PLAN_NUDGE_KINDS.has(value) ? value : null;

/** A weigh-in older than this many days is called out (and blocks the projection). */
export const NUDGE_STALE_WEIGH_IN_DAYS = 7;
/** Cutting at least this long suggests a maintenance week. */
export const NUDGE_LONG_CUT_DAYS = 56;
/** How far ahead the goal projection looks. */
export const PROJECTION_WEEKS = 4;
/** Finished days in the card's adherence strip. */
export const GOAL_PLAN_STRIP_DAYS = 7;
/** A projected change smaller than this (kg) reads as "holding". */
export const PROJECTION_HOLDING_KG = 0.25;
// `getGoalAlignmentText` (utils/visuals/trackerHelpers.tsx) wording for a
// directional goal moving faster than its band. Kept in one place so the
// nudge and the verdict cannot disagree.
export const ALIGNMENT_TEXT_FASTER = 'Faster than goal target';

// Short forms of the goal and phase verdicts, so one fits beside the pace on a
// phone.
const SHORT_VERDICTS: Readonly<Record<string, string>> = Object.freeze({
  'Slower than goal target': 'Slow pace',
  [ALIGNMENT_TEXT_FASTER]: 'Fast pace',
  'Not losing as expected': 'Off track',
  'Not gaining as expected': 'Off track',
  'Deviating from maintenance': 'Drifting',
  'Too early to judge': 'Too early',
});

/** The card's wording for a verdict ("5 days ahead" is "5d ahead"); unknown
 *  text passes through. */
export const shortenVerdict = (text: string): string =>
  SHORT_VERDICTS[text] ?? text.replace(/^(\d+) days? /, '$1d ');

const CUT_GOALS = new Set<string>([
  'cutting',
  'aggressive_cut',
] satisfies GoalKey[]);
const BULK_GOALS = new Set<string>([
  'bulking',
  'aggressive_bulk',
] satisfies GoalKey[]);

const toFiniteOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const resolveLatestWeighIn = (
  sortedEntries: WeightEntry[],
  todayKey: string
): { latest: WeightEntry | null; ageDays: number | null } => {
  const latest = sortedEntries.at(-1) ?? null;
  if (!latest) {
    return { latest: null, ageDays: null };
  }
  return {
    latest,
    ageDays: getDateKeyDayDifference(latest.date, todayKey),
  };
};

const buildGoalModel = ({
  selectedGoal,
  goalDurationDays,
  sortedEntries,
  weightTrend,
  alignment,
  todayKey,
}: GoalModelInput) => {
  const { latest, ageDays } = resolveLatestWeighIn(sortedEntries, todayKey);
  const isWeighInStale =
    Number.isFinite(ageDays) && ageDays > NUDGE_STALE_WEIGH_IN_DAYS;
  const trend = weightTrend ?? calculateWeightTrend(sortedEntries);
  const hasTrend = hasTrendData(trend);

  const elapsedDays = Math.max(0, Math.floor(Number(goalDurationDays) || 0));

  let projection: {
    weeks: number;
    weightKg: number;
    isHolding: boolean;
  } | null = null;
  if (hasTrend && !trend.isStaleFallback && !isWeighInStale && latest) {
    const deltaKg = trend.weeklyRate * PROJECTION_WEEKS;
    projection = {
      weeks: PROJECTION_WEEKS,
      weightKg: latest.weight + deltaKg,
      isHolding: Math.abs(deltaKg) < PROJECTION_HOLDING_KG,
    };
  }

  let nudge: GoalPlanNudge | null = null;
  if (isWeighInStale) {
    nudge = { kind: GOAL_PLAN_NUDGE.STALE_WEIGH_IN, days: ageDays };
  } else if (
    CUT_GOALS.has(selectedGoal) &&
    elapsedDays >= NUDGE_LONG_CUT_DAYS
  ) {
    nudge = {
      kind: GOAL_PLAN_NUDGE.LONG_CUT,
      weeks: Math.floor(elapsedDays / 7),
    };
  } else if (
    BULK_GOALS.has(selectedGoal) &&
    hasTrend &&
    alignment?.text === ALIGNMENT_TEXT_FASTER
  ) {
    nudge = { kind: GOAL_PLAN_NUDGE.GAINING_FAST };
  }

  return {
    state: GOAL_PLAN_STATE.GOAL,
    dayInGoal: elapsedDays + 1,
    trend: hasTrend
      ? { weeklyRate: trend.weeklyRate, alignment: alignment ?? null }
      : null,
    projection,
    nudge,
  };
};

export const buildGoalPlanPhaseModel = (
  phase: PhasePlan,
  data: PhaseData,
  today: DateKey
): GoalPlanPhaseModel => ({
  state: GOAL_PLAN_STATE.PHASE,
  phase,
  progress: buildPhaseProgress(phase, data, today),
  isCheckInReady: isCheckInReady(phase, data, today),
  today,
});

/**
 * @param params.goalDurationDays store `goalDurationDays` (0 on the first day)
 * @param params.weightTrend precomputed `calculateWeightTrend(weightEntries)`
 * @param params.alignment `getGoalAlignmentText(trend, goal)`
 */
export const buildGoalPlanGoalModel = ({
  selectedGoal,
  goalDurationDays = 0,
  weightEntries = [],
  weightTrend = null,
  alignment = null,
  todayKey = getTodayDateKey(),
}: Pick<GoalModelInput, 'selectedGoal' | 'goalDurationDays'> &
  Partial<Pick<GoalModelInput, 'weightTrend' | 'alignment' | 'todayKey'>> & {
    weightEntries?: WeightEntry[];
  }): GoalPlanGoalModel =>
  buildGoalModel({
    selectedGoal,
    goalDurationDays,
    sortedEntries: sortWeightEntries(weightEntries),
    weightTrend,
    alignment,
    todayKey,
  });

/**
 * Formats the daily goal calorie hero readout and source-aware subtitle for the
 * Home "Your Goal" tile. On Live steps, shows the delta relative to today's
 * TDEE (`-500 from 2,580 TDEE` or `At today's TDEE`); on fixed/projected
 * sources (`step_goal`, `average_steps`, `step_range`), ties TDEE directly to
 * the active step basis (`TDEE at 12k steps (est.)`, `-500 · 12k steps (est.)`)
 * so it never appears to contradict Today's Activity Burn or the header TDEE.
 */
export const buildGoalTileCalorieSummary = ({
  selectedGoal,
  balanceTarget = null,
  calorieTarget = null,
  todayCalorieTarget = null,
  todayTdee = null,
  units = METRIC_UNITS,
  fallbackDescription = '',
  subtitleOverride = null,
}: GoalTileInput): {
  caloriesValue: string | null;
  caloriesUnit: string;
  subtitle: string;
} => {
  const energy = units?.energy ?? METRIC_UNITS.energy;
  const rawCalories = toFiniteOrNull(
    calorieTarget?.targetCalories ?? todayCalorieTarget
  );
  const targetCalories =
    rawCalories !== null && rawCalories > 0 ? rawCalories : null;

  if (targetCalories === null) {
    return {
      caloriesValue: null,
      caloriesUnit: energy.unit,
      subtitle: fallbackDescription || '',
    };
  }

  const parsedBalance = toFiniteOrNull(balanceTarget);
  const deltaKcal =
    parsedBalance !== null
      ? -Math.round(parsedBalance)
      : resolveGoalCalorieDelta(selectedGoal);

  const caloriesValue = energy.value(targetCalories);
  const caloriesUnit = energy.unit;
  const signedDelta =
    deltaKcal === 0 ? null : energy.value(deltaKcal, { signed: true });

  const formatSourceSubtitle = (sourceLabel: string): string =>
    signedDelta ? `${signedDelta} · ${sourceLabel}` : `TDEE at ${sourceLabel}`;

  let subtitle = '';
  const targetType = calorieTarget?.type;

  if (subtitleOverride && subtitleOverride.trim().length > 0) {
    subtitle = subtitleOverride.trim();
  } else if (targetType === 'step_goal') {
    const steps = toFiniteOrNull(calorieTarget?.steps);
    const sourceLabel =
      steps !== null && steps > 0
        ? `${Math.round(steps).toLocaleString()} step goal`
        : 'daily step goal';
    subtitle = formatSourceSubtitle(sourceLabel);
  } else if (targetType === 'average_steps') {
    const sourceLabel = calorieTarget?.windowKey
      ? `${calorieTarget.windowKey} avg steps`
      : 'avg steps';
    subtitle = formatSourceSubtitle(sourceLabel);
  } else if (targetType === 'step_range') {
    const rawSteps =
      calorieTarget?.steps != null ? String(calorieTarget.steps).trim() : '';
    subtitle = rawSteps
      ? formatSourceSubtitle(`${rawSteps} steps (est.)`)
      : fallbackDescription || '';
  } else {
    const tdeeNum = toFiniteOrNull(calorieTarget?.tdee ?? todayTdee);
    if (tdeeNum !== null && tdeeNum > 0) {
      subtitle = signedDelta
        ? `${signedDelta} from ${energy.value(tdeeNum)} TDEE`
        : "At today's TDEE";
    } else {
      subtitle = fallbackDescription || '';
    }
  }

  return {
    caloriesValue,
    caloriesUnit,
    subtitle,
  };
};
