/**
 * What Calorie Stats shows: every day since the first log, grouped into chart
 * slots (a day or a month), and the averages and breakdowns over any set of
 * days. Averages are over finished days with food; today and days without food
 * never enter them.
 */
import { DEFAULT_ON_TARGET_TOLERANCE_KCAL } from '../../constants/goals/onTarget.ts';
import {
  MEAL_TYPE_ORDER,
  getMealTypeById,
} from '../../constants/meal/mealTypes.ts';
import {
  NUTRIENT_KEYS,
  NUTRIENT_META,
} from '../../constants/nutrients/nutrients.ts';
import { recordOf } from '../data/typedObject.ts';
import { getNutritionTotalsForDate } from '../food/nutritionTotals.ts';
import {
  getDateKeyDayDifference,
  getTodayDateKey,
  getWindowDateKeys,
  isDateKey,
  shiftDateKey,
} from '../data/dateKeys.ts';
import {
  INTAKE_TARGET_STATUS,
  describeIntakeRemaining,
  judgeIntakeAgainstTarget,
  resolveDayCalorieTarget,
} from './dayLedgerPresentation.ts';
import { METRIC_UNITS } from '../units/unitFormatter.ts';
import type { NutrientCoverage } from '../../constants/nutrients/nutrients.ts';
import type { MealType } from '../../constants/meal/mealTypes.ts';
import type {
  FoodEntry,
  MacroKey,
  MacroMap,
  MacroValues,
  NutrientKey,
  NutritionData,
  NutritionValues,
} from '../../types/food.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';
import type { FoodCalendarInput } from './foodCalendar.ts';

/** The metrics a day has a target for. */
export type StatsTargetMetric = keyof MacroValues;
export type StatsMetric = StatsTargetMetric | NutrientKey;

/** Fewer full days than this say nothing about a habit. */
export const MIN_STATS_DAYS = 3;

export const STATS_MACROS: readonly MacroKey[] = ['protein', 'fats', 'carbs'];
const TARGET_METRICS: readonly StatsTargetMetric[] = [
  'calories',
  ...STATS_MACROS,
];

const KCAL_PER_GRAM: MacroMap = { protein: 4, carbs: 4, fats: 9 };

type IntakeRange = NonNullable<
  ReturnType<typeof judgeIntakeAgainstTarget>['range']
>;
type IntakeStatus = ReturnType<typeof judgeIntakeAgainstTarget>['status'];

export interface CalorieStatsInput extends FoodCalendarInput {
  /** Today's macro targets, also used for days saved without their own. */
  liveMacroTargets?: MacroMap | null;
}

export interface StatsDay {
  date: DateKey;
  isToday: boolean;
  isLogged: boolean;
  /** A nutrient is `null` when no food of the day has it. */
  totals: NutritionValues;
  nutrientCoverage: NutrientCoverage;
  /** `null` on a finished day saved without a target. */
  targetCalories: number | null;
  macroTargets: MacroMap | null;
  /** Whether `macroTargets` are the day's own rather than the current ones. */
  hasOwnMacroTargets: boolean;
}

/** One column of the chart: a day, or a month's daily average. */
export interface StatsSlot {
  /** Day key, or `YYYY-MM` for a month. */
  key: string;
  days: StatsDay[];
  /** Before the first log; it only lets the first day scroll into place. */
  isPadding: boolean;
  isToday: boolean;
  /** `null` when nothing (or, for a month, no finished day) was logged. */
  totals: NutritionValues | null;
  targetCalories: number | null;
  range: IntakeRange | null;
  /** `null` also while today is still being eaten. */
  status: IntakeStatus;
  macroTargets: MacroMap | null;
}

export interface StatsSummary {
  /** Finished days, with or without food. */
  finishedDays: number;
  loggedDays: number;
  /** A nutrient's average is over the days that have it. */
  averages: NutritionValues | null;
  /** Mean target of the same days; `null` for a metric without one. */
  targets: Record<StatsTargetMetric, number | null>;
  /** Mean of eaten minus target, over the days that have a target. */
  deviations: Record<StatsTargetMetric, number | null>;
  /** Logged days with a calorie target, and how many of them were on it. */
  judgedDays: number;
  onTargetDays: number;
  /** Logged days measured against the current macro targets. */
  borrowedMacroDays: number;
}

export interface StatsShareRow {
  key: string;
  label: string;
  count: number;
  /** Per logged day. */
  amount: number;
  percent: number;
}

export interface StatsMealRow extends StatsShareRow {
  icon: MealType['icon'];
}

export interface StatsWeekdays {
  /** Sunday first; `null` for a weekday without a full logged day. */
  averages: (number | null)[];
  peak: { weekday: number; difference: number } | null;
}

const EMPTY_BY_METRIC: Record<StatsTargetMetric, null> = {
  calories: null,
  protein: null,
  carbs: null,
  fats: null,
};

export const isNutrientMetric = (metric: StatsMetric): metric is NutrientKey =>
  NUTRIENT_KEYS.some((key) => key === metric);

const mean = (values: number[]): number | null =>
  values.length > 0
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;

const isFullDay = (day: StatsDay): boolean => day.isLogged && !day.isToday;

const getDayTarget = (
  day: StatsDay,
  metric: StatsTargetMetric
): number | null =>
  metric === 'calories'
    ? day.targetCalories
    : (day.macroTargets?.[metric] ?? null);

/** Every day from the first one with food to today; empty before any log. */
export const buildStatsDays = ({
  liveMacroTargets = null,
  todayKey = getTodayDateKey(),
  ...input
}: CalorieStatsInput): StatsDay[] => {
  const buildDay = (date: DateKey): StatsDay => {
    const {
      microCoverage,
      calories,
      protein,
      carbs,
      fats,
      fiber,
      sodium,
      saturatedFats,
      sugars,
    } = getNutritionTotalsForDate(input.nutritionData, date);
    const snapshot = input.dailySnapshots?.[date];
    const isToday = date === todayKey;
    const { targetCalories, isSaved } = resolveDayCalorieTarget({
      dateKey: date,
      todayKey,
      snapshot,
      liveTargetCalories: input.liveTargetCalories,
    });
    const ownMacroTargets = isToday
      ? liveMacroTargets
      : (snapshot?.macroTargets ?? null);
    return {
      date,
      isToday,
      isLogged: calories > 0,
      totals: {
        calories,
        protein,
        carbs,
        fats,
        fiber,
        sodium,
        saturatedFats,
        sugars,
      },
      nutrientCoverage: microCoverage,
      targetCalories:
        (isToday || isSaved) && targetCalories && targetCalories > 0
          ? targetCalories
          : null,
      macroTargets: ownMacroTargets ?? liveMacroTargets,
      hasOwnMacroTargets: ownMacroTargets !== null,
    };
  };

  const loggedKeys = Object.keys(input.nutritionData ?? {})
    .filter(isDateKey)
    .filter((date) => date <= todayKey)
    .sort();
  const firstLogged = loggedKeys.find((date) => buildDay(date).isLogged);
  const span = getDateKeyDayDifference(firstLogged, todayKey);
  return span === null
    ? []
    : getWindowDateKeys(todayKey, span + 1).map(buildDay);
};

const EMPTY_SLOT = {
  days: [],
  isPadding: true,
  isToday: false,
  totals: null,
  targetCalories: null,
  range: null,
  status: null,
  macroTargets: null,
};

/** One slot per day, with room before the first for a full window. */
export const buildDaySlots = (
  days: StatsDay[],
  windowSize: number,
  tolerance: number = DEFAULT_ON_TARGET_TOLERANCE_KCAL
): StatsSlot[] => {
  if (days.length === 0) {
    return [];
  }
  const padding = getWindowDateKeys(
    shiftDateKey(days[0].date, -1),
    windowSize - 1
  ).map((key) => ({ ...EMPTY_SLOT, key }));
  return [
    ...padding,
    ...days.map((day) => {
      const { status, range } = judgeIntakeAgainstTarget({
        intake: day.totals.calories,
        targetCalories: day.targetCalories,
        tolerance,
      });
      return {
        key: day.date,
        days: [day],
        isPadding: false,
        isToday: day.isToday,
        totals: day.isLogged ? day.totals : null,
        targetCalories: day.targetCalories,
        range,
        status: day.isToday ? null : status,
        macroTargets: day.macroTargets,
      };
    }),
  ];
};

/** Above its range; today too, though it gets no other verdict yet. */
export const isSlotOverTarget = (slot: StatsSlot): boolean =>
  slot.status === INTAKE_TARGET_STATUS.OVER ||
  (slot.isToday &&
    slot.totals !== null &&
    slot.range !== null &&
    Math.round(slot.totals.calories) > slot.range.high);

const shiftMonthKey = (monthKey: string, months: number): string => {
  const [year, month] = monthKey.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
};

/** One slot per month: the daily averages of its full days. */
export const buildMonthSlots = (
  days: StatsDay[],
  windowSize: number,
  tolerance: number = DEFAULT_ON_TARGET_TOLERANCE_KCAL
): StatsSlot[] => {
  const months = new Map<string, StatsDay[]>();
  days.forEach((day) => {
    const key = day.date.slice(0, 7);
    const month = months.get(key);
    if (month) {
      month.push(day);
    } else {
      months.set(key, [day]);
    }
  });
  const [firstKey] = months.keys();
  if (!firstKey) {
    return [];
  }
  const padding = Array.from({ length: windowSize - 1 }, (_, index) => ({
    ...EMPTY_SLOT,
    key: shiftMonthKey(firstKey, index + 1 - windowSize),
  }));
  return [
    ...padding,
    ...[...months].map(([key, monthDays]) => {
      const { averages, targets, deviations } = summarizeStatsDays(
        monthDays,
        tolerance
      );
      // Days without a target count in the average but cannot be judged.
      const { status, range } = judgeIntakeAgainstTarget({
        intake: (targets.calories ?? 0) + (deviations.calories ?? 0),
        targetCalories: targets.calories,
        tolerance,
      });
      const { protein, carbs, fats } = targets;
      return {
        key,
        days: monthDays,
        isPadding: false,
        isToday: false,
        totals: averages,
        targetCalories: targets.calories,
        range,
        status,
        macroTargets:
          protein !== null && carbs !== null && fats !== null
            ? { protein, carbs, fats }
            : null,
      };
    }),
  ];
};

export const summarizeStatsDays = (
  days: StatsDay[],
  tolerance: number = DEFAULT_ON_TARGET_TOLERANCE_KCAL
): StatsSummary => {
  const full = days.filter(isFullDay);
  const averages: NutritionValues = {
    calories: 0,
    protein: 0,
    carbs: 0,
    fats: 0,
    ...recordOf(NUTRIENT_KEYS, (key) =>
      mean(full.flatMap((day) => day.totals[key] ?? []))
    ),
  };
  const targets: StatsSummary['targets'] = { ...EMPTY_BY_METRIC };
  const deviations: StatsSummary['deviations'] = { ...EMPTY_BY_METRIC };
  TARGET_METRICS.forEach((metric) => {
    averages[metric] = mean(full.map((day) => day.totals[metric])) ?? 0;
    const measured = full.flatMap((day) => {
      const target = getDayTarget(day, metric);
      return target === null ? [] : [{ eaten: day.totals[metric], target }];
    });
    targets[metric] = mean(measured.map(({ target }) => target));
    deviations[metric] = mean(
      measured.map(({ eaten, target }) => eaten - target)
    );
  });
  const verdicts = full.flatMap(
    ({ totals, targetCalories }) =>
      judgeIntakeAgainstTarget({
        intake: totals.calories,
        targetCalories,
        tolerance,
      }).status ?? []
  );
  return {
    finishedDays: days.filter((day) => !day.isToday).length,
    loggedDays: full.length,
    averages: full.length > 0 ? averages : null,
    targets,
    deviations,
    judgedDays: verdicts.length,
    onTargetDays: verdicts.filter(
      (status) => status === INTAKE_TARGET_STATUS.ON_TARGET
    ).length,
    borrowedMacroDays: full.filter((day) => !day.hasOwnMacroTargets).length,
  };
};

/** The days a breakdown covers; today only when it was picked on its own. */
export const getBreakdownDays = (
  days: StatsDay[],
  { includeToday = false } = {}
): StatsDay[] =>
  days.filter(includeToday ? ({ isLogged }) => isLogged : isFullDay);

/** Percent of the energy each macro supplies. */
export const getMacroSplitPercents = (
  grams: MacroMap | null
): MacroMap | null => {
  if (!grams) {
    return null;
  }
  const energy = (macro: MacroKey) =>
    Math.max(0, grams[macro]) * KCAL_PER_GRAM[macro];
  const total = STATS_MACROS.reduce((sum, macro) => sum + energy(macro), 0);
  if (total <= 0) {
    return null;
  }
  const percent = (macro: MacroKey) => (energy(macro) / total) * 100;
  return {
    protein: percent('protein'),
    carbs: percent('carbs'),
    fats: percent('fats'),
  };
};

const averageMacroTargets = (days: StatsDay[]): MacroMap | null => {
  const targets = days.flatMap((day) => day.macroTargets ?? []);
  return targets.length > 0
    ? {
        protein: mean(targets.map(({ protein }) => protein)) ?? 0,
        carbs: mean(targets.map(({ carbs }) => carbs)) ?? 0,
        fats: mean(targets.map(({ fats }) => fats)) ?? 0,
      }
    : null;
};

const averageTotals = (days: StatsDay[]): MacroMap | null =>
  averageMacroTargets(
    days.map((day) => ({ ...day, macroTargets: day.totals }))
  );

/** Eaten and target macro split over the same days, in percent of energy. */
export const getStatsMacroSplit = (days: StatsDay[]) => ({
  actual: getMacroSplitPercents(averageTotals(days)),
  target: getMacroSplitPercents(averageMacroTargets(days)),
});

const SNACKS_KEY = 'snacks';
const OTHER_KEY = 'other';

/** Meals as listed here: the three snack slots count as one. */
const MEAL_ROWS: Pick<StatsMealRow, 'key' | 'label' | 'icon'>[] = [
  ...['breakfast', 'lunch', 'dinner'].map((id) => {
    const { label, icon } = getMealTypeById(id);
    return { key: id, label, icon };
  }),
  {
    key: SNACKS_KEY,
    label: 'Snacks',
    icon: getMealTypeById('morning_snack').icon,
  },
  {
    key: OTHER_KEY,
    label: getMealTypeById(OTHER_KEY).label,
    icon: getMealTypeById(OTHER_KEY).icon,
  },
];

const getMealRowKey = (mealTypeId: string): string =>
  mealTypeId.endsWith('_snack') ? SNACKS_KEY : mealTypeId;

const getFoodRowKey = ({ name, brand }: FoodEntry): string =>
  `${String(name ?? '')
    .trim()
    .toLowerCase()}|${String(brand ?? '')
    .trim()
    .toLowerCase()}`;

/**
 * How much of a metric each meal and each food supplied, per day. Days without
 * any data on a nutrient are left out, as they are of its average.
 */
export const getStatsSources = (
  nutritionData: NutritionData | null | undefined,
  allDays: StatsDay[],
  metric: StatsMetric
): { meals: StatsMealRow[]; foods: StatsShareRow[] } => {
  const days = allDays.filter((day) => day.totals[metric] !== null);
  type Tally = { label: string; count: number; sum: number };
  const meals = new Map<string, Tally>();
  const foods = new Map<string, Tally>();
  let total = 0;
  const add = (
    map: Map<string, Tally>,
    key: string,
    label: string,
    amount: number
  ) => {
    const row = map.get(key) ?? { label, count: 0, sum: 0 };
    row.count += 1;
    row.sum += amount;
    map.set(key, row);
  };

  days.forEach(({ date }) =>
    MEAL_TYPE_ORDER.forEach((mealTypeId) => {
      const entries = nutritionData?.[date]?.[mealTypeId];
      if (!Array.isArray(entries)) {
        return;
      }
      entries.forEach((entry) => {
        const amount = Number(entry?.[metric]) || 0;
        if (amount <= 0) {
          return;
        }
        total += amount;
        add(meals, getMealRowKey(mealTypeId), '', amount);
        add(
          foods,
          getFoodRowKey(entry),
          String(entry.name ?? '').trim() || 'Unnamed food',
          amount
        );
      });
    })
  );

  const toShare = ({ count, sum }: Pick<Tally, 'count' | 'sum'>) => ({
    count,
    amount: days.length > 0 ? sum / days.length : 0,
    percent: total > 0 ? (sum / total) * 100 : 0,
  });
  return {
    meals: MEAL_ROWS.map((row) => ({
      ...row,
      ...toShare(meals.get(row.key) ?? { count: 0, sum: 0 }),
    })).filter(({ key, count }) => key !== OTHER_KEY || count > 0),
    foods: [...foods]
      .map(([key, tally]) => ({ key, label: tally.label, ...toShare(tally) }))
      .sort((a, b) => b.amount - a.amount),
  };
};

/** Averages per weekday, and how far the highest is above the other days. */
export const getStatsWeekdays = (
  days: StatsDay[],
  metric: StatsMetric
): StatsWeekdays => {
  const full = days.filter(isFullDay).flatMap((day) => {
    const value = day.totals[metric];
    return value === null
      ? []
      : [{ weekday: new Date(`${day.date}T00:00:00Z`).getUTCDay(), value }];
  });
  const averages = Array.from({ length: 7 }, (_, weekday) =>
    mean(
      full.filter((day) => day.weekday === weekday).map(({ value }) => value)
    )
  );
  const highest = Math.max(...averages.map((value) => value ?? 0));
  const weekday = averages.indexOf(highest);
  const others = mean(
    full.filter((day) => day.weekday !== weekday).map(({ value }) => value)
  );
  return {
    averages,
    peak:
      weekday >= 0 && others !== null && full.length >= MIN_STATS_DAYS
        ? { weekday, difference: highest - others }
        : null,
  };
};

const AXIS_STEPS = [
  10, 20, 25, 40, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000,
];
const MAX_AXIS_INTERVALS = 6.6;

/** A round axis from zero that holds `peak`, given in the unit it is shown in. */
export const getStatsAxis = (peak: number): { top: number; step: number } => {
  const padded = Math.max(Number.isFinite(peak) ? peak : 0, 1) * 1.06;
  const step =
    AXIS_STEPS.find((size) => padded / size <= MAX_AXIS_INTERVALS) ??
    AXIS_STEPS[AXIS_STEPS.length - 1];
  return { step, top: Math.ceil(padded / step) * step };
};

// Built once: `toLocaleString()` builds a formatter per call, and every bar's
// label needs one.
const NUMBER_FORMATTERS = [0, 1].map(
  (maximumFractionDigits) =>
    new Intl.NumberFormat(undefined, { maximumFractionDigits })
);

const formatNumber = (value: number, decimals = 0): string =>
  (NUMBER_FORMATTERS[decimals] ?? NUMBER_FORMATTERS[0]).format(value);

const formatGrams = (value: number): string =>
  `${formatNumber(Math.round(value))} g`;

/** A nutrient or macro amount without its unit. */
export const formatStatsNumber = (
  value: number,
  metric: Exclude<StatsMetric, 'calories'>
): string =>
  formatNumber(
    value,
    isNutrientMetric(metric) ? NUTRIENT_META[metric].decimals : 0
  );

/** An amount of the metric, as every number on the screen is written. */
export const formatStatsAmount = (
  value: number | null | undefined,
  metric: StatsMetric,
  units: UnitFormatter = METRIC_UNITS
): string => {
  if (value === null || value === undefined) {
    return '—';
  }
  if (isNutrientMetric(metric)) {
    return `${formatStatsNumber(value, metric)} ${NUTRIENT_META[metric].unit}`;
  }
  return metric === 'calories'
    ? units.energy.format(value)
    : formatGrams(value);
};

/** Signed distance from a target: eating above it is positive. */
export const formatStatsDeviation = (
  value: number,
  metric: StatsMetric,
  units: UnitFormatter = METRIC_UNITS
): string => {
  if (metric === 'calories') {
    return units.energy.format(value, { signed: true });
  }
  if (isNutrientMetric(metric)) {
    return `${value > 0 ? '+' : ''}${formatStatsAmount(value, metric)}`;
  }
  const rounded = Math.round(value) || 0;
  return `${rounded > 0 ? '+' : ''}${formatGrams(rounded)}`;
};

/** How much of the food in these days has a value for the nutrient. */
export const describeNutrientCoverage = (
  days: StatsDay[],
  nutrient: NutrientKey
): string => {
  let known = 0;
  let total = 0;
  days.forEach(({ nutrientCoverage }) => {
    const { knownCount, untrackedCount } = nutrientCoverage[nutrient];
    known += knownCount;
    total += knownCount + untrackedCount;
  });
  if (known === 0) {
    return 'No data recorded';
  }
  if (known === total) {
    return 'Recorded for all entries';
  }
  const percent = Math.round((known / total) * 100);
  return `Recorded for ${Math.min(99, Math.max(1, percent))}% of entries`;
};

/** The line above the chart for a picked day or month. */
export const describeStatsSlot = (
  slot: StatsSlot,
  metric: StatsMetric,
  units: UnitFormatter = METRIC_UNITS
): string => {
  const { totals, range, status } = slot;
  if (!totals) {
    return 'No food logged';
  }
  const isMonth = slot.key.length === 7;
  if (isNutrientMetric(metric)) {
    return describeNutrientCoverage(
      getBreakdownDays(slot.days, { includeToday: !isMonth }),
      metric
    );
  }
  const target =
    metric === 'calories'
      ? slot.targetCalories
      : (slot.macroTargets?.[metric] ?? null);
  if (target === null) {
    return 'No target recorded';
  }
  if (slot.isToday) {
    if (metric !== 'calories') {
      const left = Math.round(target - totals[metric]);
      return left >= 0
        ? `${formatGrams(left)} remaining`
        : `${formatGrams(-left)} above target`;
    }
    const remaining = describeIntakeRemaining(
      { intake: totals.calories, range },
      units
    );
    return remaining
      ? `${remaining.prefix ? 'Up to ' : ''}${remaining.amount} ${units.energy.unit} ${remaining.caption === 'remaining' ? 'remaining' : 'above range'}`
      : 'No target recorded';
  }
  if (metric === 'calories' && !isMonth && range) {
    if (status === INTAKE_TARGET_STATUS.ON_TARGET) {
      return 'Within target range';
    }
    const eaten = Math.round(totals.calories);
    return status === INTAKE_TARGET_STATUS.OVER
      ? `${units.energy.format(eaten - range.high)} above range`
      : `${units.energy.format(range.low - eaten)} below range`;
  }
  const difference = isMonth
    ? summarizeStatsDays(slot.days).deviations[metric]
    : totals[metric] - target;
  const deviation = formatStatsDeviation(difference ?? 0, metric, units);
  return isMonth ? `Avg deviation ${deviation}/day` : `Deviation ${deviation}`;
};
