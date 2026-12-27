// Display model for Home's hero readouts: the three configurable tiles on the
// Home card (the top tile beside goal calories and the two tiles underneath).
// One pure function turns a chosen metric + today's inputs into what they draw
// - an icon key, the readout, an optional 0-100 progress outline and an
// accessible label. No React, no store: the components only render it, and
// every number comes from an existing canonical source (nutrition totals, the
// macro engine, the rolling balance calculator and the Daily Ledger summary),
// never a re-implementation.
//
// Each tile reads `shortLabel` / `primary` / `caption` (`Calories` / `447` /
// `of 2,583 kcal`), the same three-line grammar as the Weight tile. `value` and
// `unit` remain available for compact summaries and accessible labels.
//
// Honesty rules shared by every metric:
// - A metric that cannot be computed reads "—" and still opens its screen; it
//   never silently swaps to another metric.
// - A metric with no goal has no progress outline (`progress: null`), which is
//   different from 0 % (a goal exists and nothing is done yet).

import { HERO_ACTION_METRICS } from '../../constants/appearance/heroAction.ts';
import { normalizeOnTargetTolerance } from '../../constants/goals/onTarget.ts';
import { calculateRollingEnergyBalance } from './rollingEnergyBalance.ts';
import {
  buildDayLedgerCardSummary,
  INTAKE_TARGET_STATUS,
  isDayOnTarget,
  judgeIntakeAgainstTarget,
} from './dayLedgerPresentation.ts';
import { createUnitFormatter } from '../units/unitFormatter.ts';
import {
  calculateMacroRecommendations,
  normalizeMacroLocks,
  normalizeMacroRecommendationSplit,
} from './macroRecommendations.ts';
import { getTodayDateKey } from '../data/dateKeys.ts';
import type { HeroMetric } from '../../constants/appearance/heroAction.ts';
import type { UserDataInput } from '../../types/userData.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';
import type { SnapshotsInput } from './dayLedgerPresentation.ts';
import type { DeficitKcal } from '../../types/primitives.ts';

export type HeroActionTone =
  (typeof HERO_ACTION_TONES)[keyof typeof HERO_ACTION_TONES];
type ToneTarget = 'caption' | 'label' | 'warning';
type WarningSeverity = 'warning' | 'critical';
type Energy = UnitFormatter['energy'];
type HeroPhase = { startDate?: string; endDate?: string | null };

/** A latest reading the caller has already formatted. */
export interface HeroReading {
  display?: string | null;
  dateLabel?: string;
  warning?: string | null;
  warningSeverity?: WarningSeverity | null;
}

interface ModelParts {
  metric: HeroMetric;
  iconKey: string;
  label: string;
  shortLabel: string;
  current: string;
  goal?: string | null;
  unit?: string;
  tileUnit?: string;
  tilePrimary?: string;
  tilePrimaryUnit?: string;
  tileCaption?: string | null;
  warning?: string | null;
  warningSeverity?: WarningSeverity | null;
  /** 0-100; `null` when the metric has no goal. */
  progress?: number | null;
  tone?: HeroActionTone;
  toneTarget?: ToneTarget;
  action: string;
  actionKind?: 'navigate' | 'add';
  ariaDetail?: string;
}

interface CalorieModelInput {
  consumed: unknown;
  calorieTarget: unknown;
  energy: Energy;
  tolerance?: number;
}

interface MeasurementModelInput extends Pick<
  ModelParts,
  'metric' | 'iconKey' | 'label' | 'shortLabel' | 'action'
> {
  unit: string;
  tileSuffix: string;
  reading: HeroReading | null | undefined;
}

interface HeroActionInput {
  metric?: string;
  userData?: UserDataInput;
  todayKey?: string;
  calorieTarget?: number | null;
  consumed?: number;
  proteinGrams?: number;
  steps?: number;
  stepGoal?: number | null;
  tdee?: number;
  /** Positive = deficit. */
  goalDailyBalanceTarget?: DeficitKcal;
  activePhase?: HeroPhase | null;
  restingHr?: number | null;
  exerciseBurn?: number;
  weight?: HeroReading | null;
  bodyFat?: HeroReading | null;
}

export type HeroActionModel = ReturnType<typeof makeModel>;
type ModelBase = Omit<ModelParts, 'current'>;

export const HERO_ROLLING_WINDOW_DAYS = 7;

export const HERO_ACTION_TONES = Object.freeze({
  DEFAULT: 'default',
  ON_TARGET: 'onTarget',
  OVER: 'over',
});

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DASH = '—';

const toFinite = (value: unknown): number | null => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

const toPositive = (value: unknown): number | null => {
  const numeric = toFinite(value);
  return numeric != null && numeric > 0 ? numeric : null;
};

const formatInt = (value: unknown): string =>
  Math.round(Number(value) || 0).toLocaleString();

// kcal differences are taken between whole numbers (as they always were);
// other energy units convert the exact figure.
const energyAmount = (
  energy: Energy,
  rounded: number,
  exact: number
): number => (energy.isKj ? exact : rounded);

/**
 * Share of `goal` already reached, clamped to 0-100. A missing or non-positive
 * goal (or value) means "no progress", never a division artifact.
 *
 * `tone` and `toneTarget` on the returned model carry on-target and over-target
 * states so the tile components stay presentational.
 */
export const getProgressPercent = (value: unknown, goal: unknown): number => {
  const goalValue = Number(goal);
  const numericValue = Number(value);

  if (!Number.isFinite(goalValue) || goalValue <= 0) {
    return 0;
  }
  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return 0;
  }
  return Math.min(100, (numericValue / goalValue) * 100);
};

const parseDateKeyUtc = (dateKey: unknown): number | null => {
  if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return null;
  }
  const time = Date.parse(`${dateKey}T00:00:00Z`);
  return Number.isFinite(time) ? time : null;
};

const diffDays = (fromKey: unknown, toKey: unknown): number | null => {
  const from = parseDateKeyUtc(fromKey);
  const to = parseDateKeyUtc(toKey);
  if (from == null || to == null) {
    return null;
  }
  return Math.round((to - from) / MS_PER_DAY);
};

/**
 * Shape one metric's model from its parts.
 *
 * `current` is the headline number, `goal` the figure it is measured against
 * (or `null`), `unit` the pill's trailing unit. `tileUnit` overrides the unit in
 * the tile's caption where the pill's would read badly (`days`).
 */
const makeModel = ({
  metric,
  iconKey,
  label,
  shortLabel,
  current,
  goal = null,
  unit = '',
  tileUnit = unit,
  tilePrimary = current,
  tilePrimaryUnit = '',
  tileCaption = null,
  warning = null,
  warningSeverity = null,
  progress = null,
  tone = HERO_ACTION_TONES.DEFAULT,
  toneTarget = 'caption',
  action,
  actionKind = 'navigate',
  ariaDetail,
}: ModelParts) => {
  const value = goal != null ? `${current} / ${goal}` : current;
  const caption =
    tileCaption ??
    (goal != null
      ? `of ${goal}${tileUnit ? ` ${tileUnit}` : ''}`
      : (tileUnit ?? ''));
  return {
    metric,
    iconKey,
    label,
    shortLabel,
    value,
    unit,
    primary: tilePrimary,
    primaryUnit: tilePrimaryUnit,
    caption,
    // A staleness note shown beside the tile's value (Weight / Body Fat only).
    warning,
    warningSeverity,
    progress,
    tone,
    toneTarget,
    actionKind,
    ariaLabel: `${label}, ${ariaDetail ?? [value, unit].filter(Boolean).join(' ')}. ${action}`,
  };
};

const buildCaloriesModel = ({
  consumed,
  calorieTarget,
  energy,
  tolerance = 0,
}: CalorieModelInput) => {
  const exactEaten = Math.max(0, Number(consumed) || 0);
  const eaten = Math.round(exactEaten);
  const target = toPositive(calorieTarget);
  const targetValue = target != null ? Math.round(target) : null;
  const plain = (kcal: number) => energy.value(kcal, { grouping: false });
  const eatenDisplay = energy.value(exactEaten);

  let tileCaption = 'Logged today';
  let tone: HeroActionTone = HERO_ACTION_TONES.DEFAULT;
  if (targetValue != null) {
    const remaining = targetValue - eaten;
    const verdict = judgeIntakeAgainstTarget({
      intake: eaten,
      targetCalories: targetValue,
      tolerance,
    });
    if (verdict.status === INTAKE_TARGET_STATUS.ON_TARGET) {
      tileCaption = 'On target';
      tone = HERO_ACTION_TONES.ON_TARGET;
    } else if (verdict.status === INTAKE_TARGET_STATUS.OVER) {
      const magnitude = energy.value(
        Math.abs(energyAmount(energy, remaining, target! - exactEaten))
      );
      tileCaption = `${magnitude} over target`;
      tone = HERO_ACTION_TONES.OVER;
    } else {
      const magnitude = energy.value(
        Math.abs(energyAmount(energy, remaining, target! - exactEaten))
      );
      tileCaption = `${magnitude} left`;
    }
  }

  return makeModel({
    metric: HERO_ACTION_METRICS.CALORIES,
    iconKey: 'utensils',
    label: `${energy.noun} today`,
    shortLabel: `${energy.noun} logged`,
    current: eatenDisplay,
    goal: target != null ? energy.value(target) : DASH,
    unit: energy.unit,
    tilePrimaryUnit: energy.unit,
    tileCaption,
    progress: targetValue != null ? getProgressPercent(eaten, targetValue) : 0,
    tone,
    action: 'Add meal',
    actionKind: 'add',
    ariaDetail:
      target != null
        ? `${plain(exactEaten)} of ${plain(target)} ${energy.unit}`
        : `${plain(exactEaten)} ${energy.unit}`,
  });
};

const buildCaloriesLeftModel = ({
  consumed,
  calorieTarget,
  energy,
  tolerance = 0,
}: CalorieModelInput) => {
  const exactEaten = Math.max(0, Number(consumed) || 0);
  const eaten = Math.round(exactEaten);
  const target = toPositive(calorieTarget);
  const base: ModelBase = {
    metric: HERO_ACTION_METRICS.CALORIES_LEFT,
    iconKey: 'utensils',
    label: `${energy.noun} left`,
    shortLabel: `${energy.noun} left`,
    action: 'Add meal',
    actionKind: 'add',
  };
  if (target == null) {
    return makeModel({
      ...base,
      current: DASH,
      unit: `${energy.unit} left`,
      tilePrimaryUnit: '',
      tileCaption: 'No target',
      progress: 0,
    });
  }
  const targetValue = Math.round(target);
  const remaining = targetValue - eaten;
  const magnitude = energy.value(
    Math.abs(energyAmount(energy, remaining, target! - exactEaten))
  );
  const verdict = judgeIntakeAgainstTarget({
    intake: eaten,
    targetCalories: targetValue,
    tolerance,
  });

  if (verdict.status === INTAKE_TARGET_STATUS.OVER) {
    return makeModel({
      ...base,
      shortLabel: `${energy.noun} over target`,
      current: magnitude,
      unit: `${energy.unit} over target`,
      tilePrimaryUnit: energy.unit,
      tileCaption: `${energy.value(exactEaten)} logged`,
      progress: getProgressPercent(eaten, targetValue),
      tone: HERO_ACTION_TONES.OVER,
      toneTarget: 'label',
    });
  }

  if (verdict.status === INTAKE_TARGET_STATUS.ON_TARGET) {
    return makeModel({
      ...base,
      shortLabel: `${energy.noun} left`,
      current: remaining >= 0 ? magnitude : energy.value(0),
      unit: `${energy.unit} left`,
      tilePrimaryUnit: energy.unit,
      tileCaption: 'On target',
      progress: getProgressPercent(eaten, targetValue),
      tone: HERO_ACTION_TONES.ON_TARGET,
      toneTarget: 'caption',
    });
  }

  return makeModel({
    ...base,
    shortLabel: `${energy.noun} left`,
    current: magnitude,
    unit: `${energy.unit} left`,
    tilePrimaryUnit: energy.unit,
    tileCaption: `${energy.value(exactEaten)} logged`,
    progress: getProgressPercent(eaten, targetValue),
    tone: HERO_ACTION_TONES.DEFAULT,
    toneTarget: 'caption',
  });
};

const buildProteinModel = ({
  proteinGrams,
  calorieTarget,
  userData,
}: {
  proteinGrams: unknown;
  calorieTarget: unknown;
  userData: UserDataInput;
}) => {
  const eaten = Math.max(0, Math.round(Number(proteinGrams) || 0));
  const target = toPositive(calorieTarget);
  let targetGrams = null;
  if (target != null) {
    const recommendation = calculateMacroRecommendations({
      targetCalories: target,
      macroSplit: normalizeMacroRecommendationSplit(
        userData?.macroRecommendationSplit
      ),
      userData,
      macroLocks: normalizeMacroLocks(userData?.macroLocks),
    });
    targetGrams = toPositive(recommendation?.grams?.protein);
  }
  const targetValue = targetGrams != null ? Math.round(targetGrams) : null;
  let tileCaption =
    targetValue != null ? `of ${formatInt(targetValue)} g` : 'Logged today';
  let tone: HeroActionTone = HERO_ACTION_TONES.DEFAULT;
  if (targetValue != null && eaten > targetValue * 1.1) {
    tone = HERO_ACTION_TONES.OVER;
    tileCaption = `${formatInt(eaten - targetValue)} g over target`;
  } else if (targetValue != null && eaten >= targetValue * 0.9) {
    tone = HERO_ACTION_TONES.ON_TARGET;
  }
  return makeModel({
    metric: HERO_ACTION_METRICS.PROTEIN,
    iconKey: 'beef',
    label: 'Protein today',
    shortLabel: 'Protein',
    current: formatInt(eaten),
    goal: targetValue != null ? formatInt(targetValue) : DASH,
    unit: 'g',
    tilePrimaryUnit: 'g',
    tileCaption,
    progress: targetValue != null ? getProgressPercent(eaten, targetValue) : 0,
    tone,
    action: 'Add meal',
    actionKind: 'add',
    ariaDetail:
      targetValue != null ? `${eaten} of ${targetValue} g` : `${eaten} g`,
  });
};

const buildStepsModel = ({
  steps,
  stepGoal,
}: {
  steps: unknown;
  stepGoal: unknown;
}) => {
  const count = Math.max(0, Math.round(Number(steps) || 0));
  const goal = toPositive(stepGoal);
  const goalValue = goal != null ? Math.round(goal) : null;
  const tone =
    goalValue != null && count >= goalValue
      ? HERO_ACTION_TONES.ON_TARGET
      : HERO_ACTION_TONES.DEFAULT;
  return makeModel({
    metric: HERO_ACTION_METRICS.STEPS,
    iconKey: 'footprints',
    label: 'Steps today',
    shortLabel: 'Steps',
    current: formatInt(count),
    goal: goalValue != null ? formatInt(goalValue) : DASH,
    unit: 'steps',
    tileCaption:
      goalValue != null ? `of ${formatInt(goalValue)} steps` : 'Today',
    progress: goalValue != null ? getProgressPercent(count, goalValue) : 0,
    tone,
    action: 'Open step tracker',
    ariaDetail:
      goalValue != null ? `${count} of ${goalValue} steps` : `${count} steps`,
  });
};

// Deficit-positive (the app's convention): balance = TDEE - intake.
const describeBalanceKind = (balance: number): string =>
  balance >= 0 ? 'deficit' : 'surplus';
const describeBalanceCaption = (value: number): string =>
  value === 0 ? 'Balanced' : value > 0 ? 'Deficit' : 'Surplus';

const buildTodayBalanceModel = ({
  tdee,
  consumed,
  goalDailyBalanceTarget,
  energy,
  tolerance = 0,
}: {
  tdee: unknown;
  consumed: unknown;
  goalDailyBalanceTarget: unknown;
  energy: Energy;
  tolerance?: number;
}) => {
  const intake = Math.max(0, Number(consumed) || 0);
  const dayTdee = toPositive(tdee);
  const base: ModelBase = {
    metric: HERO_ACTION_METRICS.DEFICIT,
    iconKey: 'gauge',
    label: 'Today’s balance',
    shortLabel: 'Today’s balance',
    action: 'Open today’s ledger',
  };

  // Nothing eaten yet means the "balance" is the whole day's TDEE, not a
  // verdict - the ledger shows the same day as unjudged.
  if (dayTdee == null || intake <= 0) {
    return makeModel({
      ...base,
      current: DASH,
      unit: energy.unit,
      tilePrimaryUnit: '',
      tileCaption: 'No intake yet',
      progress: null,
    });
  }

  const balance = Math.round(dayTdee - intake);
  const target = toFinite(goalDailyBalanceTarget);
  const balanceKind = describeBalanceKind(balance);
  const unit = `${energy.unit} ${balanceKind}`;
  const magnitude = energy.value(
    Math.abs(energyAmount(energy, balance, dayTdee - intake))
  );

  let tone: HeroActionTone = HERO_ACTION_TONES.DEFAULT;
  if (target != null) {
    const deviation = balance - target;
    if (isDayOnTarget(deviation, tolerance)) {
      tone = HERO_ACTION_TONES.ON_TARGET;
    } else if (deviation < -tolerance) {
      tone = HERO_ACTION_TONES.OVER;
    }
  }

  if (target == null || target === 0) {
    return makeModel({
      ...base,
      current: magnitude,
      unit,
      tilePrimaryUnit: energy.unit,
      tileCaption: describeBalanceCaption(balance),
      progress: null,
      tone,
    });
  }

  // Progress only counts movement in the goal's own direction: a cut that is
  // currently in surplus is 0 %, not a negative or a full ring.
  const ratio = balance / target;
  const targetMagnitude = energy.value(Math.abs(target));
  return makeModel({
    ...base,
    current: magnitude,
    goal: targetMagnitude,
    unit,
    tilePrimaryUnit: energy.unit,
    tileCaption:
      ratio > 0
        ? `of ${targetMagnitude} ${balanceKind}`
        : describeBalanceCaption(balance),
    progress: ratio > 0 ? Math.min(100, ratio * 100) : 0,
    tone,
  });
};

const buildRollingBalanceModel = ({
  snapshots,
  goalDailyBalanceTarget,
  todayKey,
  energy,
}: {
  snapshots: SnapshotsInput;
  goalDailyBalanceTarget: DeficitKcal;
  todayKey: string;
  energy: Energy;
}) => {
  const base: ModelBase = {
    metric: HERO_ACTION_METRICS.BALANCE_7D,
    iconKey: 'trendingDown',
    label: '7-day balance',
    shortLabel: '7-day balance',
    action: 'Open rolling energy balance',
  };
  const rolling = calculateRollingEnergyBalance({
    snapshots,
    windowDays: HERO_ROLLING_WINDOW_DAYS,
    asOfDate: todayKey,
    goalDailyBalanceTarget,
  });
  const total = toFinite(rolling?.rollingBalance);
  if (!rolling?.hasData || total == null) {
    return makeModel({
      ...base,
      current: DASH,
      unit: energy.unit,
      tilePrimaryUnit: '',
      tileCaption: 'No data yet',
      progress: null,
    });
  }
  const rounded = Math.round(total);
  const magnitude = energy.value(
    Math.abs(energyAmount(energy, rounded, total))
  );
  return makeModel({
    ...base,
    current: magnitude,
    unit:
      rounded === 0
        ? energy.unit
        : `${energy.unit} ${describeBalanceKind(rounded)}`,
    tilePrimaryUnit: energy.unit,
    tileCaption: describeBalanceCaption(rounded),
    progress: null,
  });
};

const buildPhaseModel = ({
  activePhase,
  todayKey,
}: {
  activePhase: HeroPhase | null;
  todayKey: string;
}) => {
  const base: ModelBase = {
    metric: HERO_ACTION_METRICS.PHASE,
    iconKey: 'flag',
    label: 'Phase',
    shortLabel: 'Phase',
    action: 'Open active phase',
    progress: null,
  };
  const noPhase = () =>
    makeModel({
      ...base,
      current: 'No phase',
      unit: '',
    });

  if (!activePhase || !activePhase.startDate) {
    return noPhase();
  }
  const elapsed = diffDays(activePhase.startDate, todayKey);
  if (elapsed == null) {
    return noPhase();
  }
  if (elapsed < 0) {
    return makeModel({
      ...base,
      current: 'Not started',
      unit: '',
    });
  }

  const span = activePhase.endDate
    ? diffDays(activePhase.startDate, activePhase.endDate)
    : null;
  const total = span != null && span >= 0 ? span + 1 : null;
  const day = elapsed + 1;

  if (total == null) {
    return makeModel({
      ...base,
      current: `Day ${formatInt(day)}`,
      unit: '',
      tileUnit: 'No end date',
    });
  }

  const clampedDay = Math.min(day, total);
  return makeModel({
    ...base,
    current: `Day ${formatInt(clampedDay)}`,
    goal: formatInt(total),
    unit: '',
    tileUnit: 'days',
    progress: getProgressPercent(clampedDay, total),
  });
};

const buildStreakModel = ({
  snapshots,
  todayKey,
  tolerance,
  selectedGoal,
}: {
  snapshots: SnapshotsInput;
  todayKey: string;
  tolerance: number;
  selectedGoal: string | null;
}) => {
  const summary = buildDayLedgerCardSummary({
    snapshots,
    todayKey,
    tolerance,
    currentGoal: selectedGoal,
  });
  const days = Math.max(0, Math.round(Number(summary?.streak) || 0));
  return makeModel({
    metric: HERO_ACTION_METRICS.STREAK,
    iconKey: 'flame',
    label: 'On-target streak',
    shortLabel: 'Streak',
    current: formatInt(days),
    unit: 'day streak',
    tilePrimaryUnit: days === 1 ? 'day' : 'days',
    tileCaption: 'On target',
    progress: null,
    action: 'Open daily ledger',
    ariaDetail: `${days} ${days === 1 ? 'day' : 'days'}`,
  });
};

const buildRestingHrModel = ({ restingHr }: { restingHr: unknown }) => {
  const bpm = toPositive(restingHr);
  return makeModel({
    metric: HERO_ACTION_METRICS.RESTING_HR,
    iconKey: 'heartPulse',
    label: 'Resting heart rate',
    shortLabel: 'Resting HR',
    current: bpm != null ? formatInt(bpm) : DASH,
    unit: 'bpm',
    tilePrimaryUnit: bpm != null ? 'bpm' : '',
    tileCaption: bpm != null ? 'Baseline' : 'No entries yet',
    progress: null,
    action: 'Open heart rate tracker',
  });
};

const buildBurnModel = ({
  exerciseBurn,
  energy,
}: {
  exerciseBurn: unknown;
  energy: Energy;
}) => {
  const burnDisplay = energy.value(Math.max(0, Number(exerciseBurn) || 0));
  return makeModel({
    metric: HERO_ACTION_METRICS.BURN,
    iconKey: 'zap',
    label: 'Exercise burn',
    shortLabel: 'Exercise burn',
    current: burnDisplay,
    unit: `${energy.unit} burned`,
    tilePrimaryUnit: energy.unit,
    tileCaption: 'Burned today',
    progress: null,
    action: 'Open today’s breakdown',
  });
};

// Weight / Body Fat are readings, not goals: no progress outline. The caller
// formats them (`formatWeight`, `formatPanelDate`, the old-data warning live in
// view helpers) so this module stays free of React/view imports.
const buildMeasurementModel = ({
  metric,
  iconKey,
  label,
  shortLabel,
  unit,
  tileSuffix,
  reading,
  action,
}: MeasurementModelInput) => {
  const display =
    reading?.display != null && reading.display !== '' ? reading.display : null;
  const warning = reading?.warning ?? null;
  const warningSeverity =
    warning != null ? (reading?.warningSeverity ?? 'warning') : null;
  const isCritical = warningSeverity === 'critical';
  return makeModel({
    metric,
    iconKey,
    label,
    shortLabel,
    current: display ?? DASH,
    unit: display != null ? unit : '',
    tilePrimary: display != null ? `${display}${tileSuffix}` : DASH,
    tileCaption: reading?.dateLabel || 'No entries yet',
    warning,
    warningSeverity,
    progress: null,
    tone: isCritical ? HERO_ACTION_TONES.OVER : HERO_ACTION_TONES.DEFAULT,
    toneTarget: isCritical ? 'warning' : 'caption',
    action,
    ariaDetail: display != null ? `${display}${tileSuffix}` : 'no entries yet',
  });
};

/**
 * @param {object} args
 * @param {string} args.metric one of `HERO_ACTION_METRICS`
 * @param {object} args.userData profile + history (macro split/locks, snapshots, tolerance)
 * @param {string} [args.todayKey] local `YYYY-MM-DD`
 * @param {number|null} args.calorieTarget today's calorie target
 * @param {number} args.consumed calories eaten today
 * @param {number} args.proteinGrams protein eaten today
 * @param {number} args.steps steps today
 * @param {number} args.stepGoal daily step goal
 * @param {number} args.tdee today's goal-seeded TDEE
 * @param {number} args.goalDailyBalanceTarget phase-lock-aware target, positive = deficit
 * @param {object|null} args.activePhase the active phase (`startDate` / `endDate`)
 * @param {number|null} args.restingHr resting HR baseline as of today
 * @param {number} args.exerciseBurn training + cardio kcal today
 * @param {{display: string|null, dateLabel: string, warning: string|null, warningSeverity?: 'warning'|'critical'|null}} [args.weight] latest weigh-in, pre-formatted
 * @param {{display: string|null, dateLabel: string, warning: string|null, warningSeverity?: 'warning'|'critical'|null}} [args.bodyFat] latest body fat reading, pre-formatted
 */
export const buildHeroActionModel = ({
  metric,
  userData,
  todayKey = getTodayDateKey(),
  calorieTarget = null,
  consumed = 0,
  proteinGrams = 0,
  steps = 0,
  stepGoal = null,
  tdee = 0,
  goalDailyBalanceTarget = 0 as DeficitKcal,
  activePhase = null,
  restingHr = null,
  exerciseBurn = 0,
  weight = null,
  bodyFat = null,
}: HeroActionInput = {}): HeroActionModel => {
  const units = createUnitFormatter(userData?.unitPreferences);

  switch (metric) {
    case HERO_ACTION_METRICS.WEIGHT:
      return buildMeasurementModel({
        metric,
        iconKey: 'scale',
        label: 'Weight',
        shortLabel: 'Weight',
        // The caller's reading is the value in this unit ("11 st 10.2" + "lb").
        unit: units.bodyWeight.linearUnit,
        tileSuffix: ` ${units.bodyWeight.linearUnit}`,
        reading: weight,
        action: 'Open weight tracker',
      });
    case HERO_ACTION_METRICS.BODY_FAT:
      return buildMeasurementModel({
        metric,
        iconKey: 'percent',
        label: 'Body fat',
        shortLabel: 'Body Fat %',
        unit: '%',
        tileSuffix: '%',
        reading: bodyFat,
        action: 'Open body fat tracker',
      });
    case HERO_ACTION_METRICS.CALORIES_LEFT:
      return buildCaloriesLeftModel({
        consumed,
        calorieTarget,
        energy: units.energy,
        tolerance: normalizeOnTargetTolerance(userData?.onTargetToleranceKcal),
      });
    case HERO_ACTION_METRICS.PROTEIN:
      return buildProteinModel({ proteinGrams, calorieTarget, userData });
    case HERO_ACTION_METRICS.STEPS:
      return buildStepsModel({ steps, stepGoal });
    case HERO_ACTION_METRICS.DEFICIT:
      return buildTodayBalanceModel({
        tdee,
        consumed,
        goalDailyBalanceTarget,
        energy: units.energy,
        tolerance: normalizeOnTargetTolerance(userData?.onTargetToleranceKcal),
      });
    case HERO_ACTION_METRICS.BALANCE_7D:
      return buildRollingBalanceModel({
        snapshots: userData?.dailySnapshots,
        goalDailyBalanceTarget,
        todayKey,
        energy: units.energy,
      });
    case HERO_ACTION_METRICS.PHASE:
      return buildPhaseModel({ activePhase, todayKey });
    case HERO_ACTION_METRICS.STREAK:
      return buildStreakModel({
        snapshots: userData?.dailySnapshots,
        todayKey,
        tolerance: normalizeOnTargetTolerance(userData?.onTargetToleranceKcal),
        selectedGoal: userData?.selectedGoal ?? null,
      });
    case HERO_ACTION_METRICS.RESTING_HR:
      return buildRestingHrModel({ restingHr });
    case HERO_ACTION_METRICS.BURN:
      return buildBurnModel({ exerciseBurn, energy: units.energy });
    case HERO_ACTION_METRICS.CALORIES:
    default:
      return buildCaloriesModel({
        consumed,
        calorieTarget,
        energy: units.energy,
        tolerance: normalizeOnTargetTolerance(userData?.onTargetToleranceKcal),
      });
  }
};
