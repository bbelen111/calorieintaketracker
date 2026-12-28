import {
  getDailyBalanceKind,
  ESTIMATED_ENERGY_PER_KG,
} from './rollingEnergyBalance.ts';
import { METRIC_UNITS, createUnitFormatter } from '../units/unitFormatter.ts';
import { hasLoggedFood, resolveSnapshotGoalTarget } from './dailySnapshots.ts';
import { DEFAULT_ON_TARGET_TOLERANCE_KCAL } from '../../constants/goals/onTarget.ts';
import {
  clampCustomTdeeModifierPercent,
  formatCustomTdeeModifierPercent,
} from './customTdeeModifier.ts';
import {
  calculateCardioCalories,
  calculateTrainingSessionCalories,
} from './calculations.ts';
import { STEP_SOURCES } from './steps.ts';
import { getPreviousEntryDelta } from '../measurements/weight.ts';
import {
  formatDateKeyUtc,
  getTodayDateKey,
  getWindowDateKeys,
  normalizeDateKey,
  shiftDateKey,
  isDateKey,
} from '../data/dateKeys.ts';
import { MEAL_TYPE_ORDER, MEAL_TYPES } from '../../constants/meal/mealTypes.ts';
import {
  deriveDailyLogStatus,
  LOG_COMPLETION_STATUS,
} from '../data/phaseLogV2.ts';
import {
  getRestingHrMethodFamily,
  getRestingHrSeries,
  sortHeartRateEntries,
} from '../measurements/heartRate.ts';
import {
  getHeartRateZone,
  resolveHeartRateProfile,
  resolveHeartRateZones,
} from './heartRate.ts';
import { getSessionActiveMinutes } from '../sessions/sessionTiming.ts';
import type {
  DayMeals,
  FoodEntry,
  MacroKey,
  MicroValues,
  NutrientKey,
} from '../../types/food.ts';
import type {
  BodyFatEntry,
  HeartRateEntry,
  StepEntry,
  WeightEntry,
} from '../../types/measurements.ts';
import type { PhaseLogV2 } from '../../types/phases.ts';
import type { DateKey, Untrusted } from '../../types/primitives.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../types/sessions.ts';
import type { DailySnapshot } from '../../types/snapshots.ts';
import type { DailyNeatOverride, UserData } from '../../types/userData.ts';
import type { DatedEntry } from '../measurements/weight.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';
import type { HeartRateZone, HeartRateZoneModel } from './heartRate.ts';

type SnapshotInput = Partial<DailySnapshot> | null | undefined;
/** A snapshot that passed `isValidDaySnapshot`. */
type ValidSnapshot = Partial<DailySnapshot> &
  Pick<DailySnapshot, 'date' | 'tdee' | 'intake'>;
export type SnapshotsInput = Record<string, SnapshotInput> | null | undefined;

export type BalanceKind = ReturnType<typeof getDailyBalanceKind>;

export interface LedgerRow {
  key: string;
  label: string;
  value: number;
  colorClass: string;
}

export interface IntakeRange {
  low: number;
  high: number;
}

export type IntakeTargetStatus =
  (typeof INTAKE_TARGET_STATUS)[keyof typeof INTAKE_TARGET_STATUS];

interface MonthSummaryOptions {
  weightEntries?: WeightEntry[];
  bodyFatEntries?: BodyFatEntry[];
  tolerance?: number;
  weightPrecision?: number;
}

export interface MonthSummary {
  year: number;
  month: number;
  daysInMonth: number;
  /** Days of the month that are over; today is still in progress. */
  finishedDays: number;
  daysTracked: number;
  foodLoggedDays: number;
  totalIntake: number;
  totalTdee: number;
  totalBalance: number | null;
  avgIntake: number | null;
  avgTdee: number;
  avgBalance: number | null;
  deficitDays: number;
  surplusDays: number;
  maintenanceDays: number;
  estimatedWeightChangeKg: number;
  totalSteps: number;
  avgSteps: number;
  avgWeightKg: number | null;
  weightSampleCount: number;
  avgBodyFatPercent: number | null;
  bodyFatSampleCount: number;
  /** Last weigh-in minus first; `null` unless they sit near the month's ends. */
  weightChangeKg: number | null;
  bodyFatChangePercent: number | null;
  /** Enough days have food for the balance to predict a weight change. */
  isWeightChangeComparable: boolean;
  onTargetDays: number;
  judgedDays: number;
}

interface DayTargetInput {
  dateKey: string;
  todayKey: string;
  snapshot?: SnapshotInput;
  liveTargetCalories?: number;
}

interface IntakeProgressInput extends DayTargetInput {
  intake: number;
}

interface TargetVerdictInput extends Omit<DayTargetInput, 'todayKey'> {
  todayKey?: string;
  intake?: unknown;
  tolerance?: number;
}

export interface LedgerDay {
  date: DateKey;
  goal: string | null;
  balance: number | null;
  kind: BalanceKind | null;
  target: number | null;
  deviation: number | null;
  onTarget: boolean;
}

/** One recorded day in the Ledger calendar's list. */
export interface LedgerListDay {
  date: DateKey;
  hasLoggedFood: boolean;
  intake: number;
  tdee: number;
  /** Positive = deficit; `null` without food, and for today. */
  balance: number | null;
  kind: BalanceKind | null;
  isOnTarget: boolean;
  /** The month's balance up to this day, see `getMonthBalanceThrough`. */
  monthBalance: number | null;
}

export type DaySnapshotPreview = NonNullable<
  ReturnType<typeof buildDaySnapshotPreview>
>;

export interface DayLedgerCardSummary {
  trackedDays: number;
  firstLoggedDate: DateKey | null;
  windowDays: number;
  days: LedgerDay[];
  loggedDays: number;
  judgedDays: number;
  onTargetDays: number;
  deficitDays: number;
  surplusDays: number;
  maintenanceDays: number;
  avgBalance7: number | null;
  avgBalance14: number | null;
  yesterday: LedgerDay | null;
  yesterdayKey: DateKey | null;
  yesterdayPreview: DaySnapshotPreview | null;
  streak: number;
  streakGoal: string | null;
  balanceStreak: number;
  balanceStreakKind: BalanceKind | null;
  tolerance: number;
}

interface NutritionSums
  extends Record<'calories' | MacroKey, number>, MicroValues {}

type DaySession = CardioSession & TrainingSession;

interface DaySessionRowsInput<Session> {
  sessions: Session[] | null | undefined;
  dateKey: DateKey;
  kind: 'cardio' | 'training';
  types:
    Record<string, { label?: string; ambulatory?: boolean }> | null | undefined;
  typeLabelFallback: string;
  resolveCalories: (session: Session) => number;
  zoneModel?: HeartRateZoneModel | null;
}

interface DaySessionRow {
  heartRateZone: Pick<HeartRateZone, 'key' | 'index'> | null;
  heartRateSource: string | null;
  id: string;
  kind: 'cardio' | 'training';
  typeId: string;
  label: string;
  hasType: boolean;
  durationMin: number;
  effortDisplay: string;
  calories: number;
  startTime: string | null;
  stepOverlapEnabled: boolean | null;
}

export interface DayLedgerDetailInput {
  snapshot?: SnapshotInput;
  dateKey?: string | null;
  nutritionData?: UserData['nutritionData'];
  userData?: Partial<UserData>;
  cardioSessions?: CardioSession[];
  trainingSessions?: TrainingSession[];
  cardioTypes?: CardioTypeCatalog;
  trainingTypes?: TrainingTypeCatalog;
  weightEntries?: WeightEntry[];
  bodyFatEntries?: BodyFatEntry[];
  stepEntries?: StepEntry[];
  neatOverride?: Partial<DailyNeatOverride> | null;
  phaseLogV2?: PhaseLogV2 | null;
  bodyFatTrackingEnabled?: boolean;
  heartRateEntries?: HeartRateEntry[];
}

export type DayLedgerDetailModel = NonNullable<
  ReturnType<typeof buildDayLedgerDetailModel>
>;

/**
 * Daily Ledger presentation helpers.
 *
 * Pure display-model builders for the read-only daily snapshot frontend.
 * Snapshots are cache, never truth: these helpers only read and never mutate.
 * Canonical data keeps the snapshot `deficit` convention (positive = deficit);
 * display-sign conversion (surplus = +, deficit = -) happens at the render
 * boundary via `formatSignedBalance`.
 */

/** How close to each end of the month its first and last readings must be. */
const MONTH_CHANGE_EDGE_DAYS = 5;
/** Below a week, a change is mostly water. */
const MONTH_CHANGE_MIN_SPAN_DAYS = 7;
/** Share of finished days that need food before a prediction is worth showing. */
const COMPARABLE_LOGGED_SHARE = 0.8;

const toNumber = (value: unknown): number | null => {
  // null/undefined must not coerce to 0 — an absent metric marks the
  // snapshot malformed rather than zero-filled.
  if (value === null || value === undefined) {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

/**
 * Minimal structural validation for a persisted snapshot record.
 * A day is "tracked" only when it resolves to a real date with finite
 * tdee/intake numbers — missing or malformed records are unavailable days,
 * never zeros.
 */
export const isValidDaySnapshot = (
  snapshot: Untrusted<DailySnapshot>
): snapshot is ValidSnapshot => {
  if (!snapshot || typeof snapshot !== 'object') {
    return false;
  }
  if (!normalizeDateKey(snapshot.date)) {
    return false;
  }
  return toNumber(snapshot.tdee) !== null && toNumber(snapshot.intake) !== null;
};

/** Shared colour/label metadata for balance kinds (matches KIND_META tones). */
export const DAY_LEDGER_BALANCE_META = {
  deficit: {
    label: 'Deficit',
    textClass: 'text-accent-red',
    dotClass: 'bg-accent-red',
    cellClass: 'bg-accent-red/10 border-accent-red/40',
  },
  surplus: {
    label: 'Surplus',
    textClass: 'text-accent-green',
    dotClass: 'bg-accent-green',
    cellClass: 'bg-accent-green/10 border-accent-green/40',
  },
  maintenance: {
    label: 'Maintenance',
    textClass: 'text-accent-slate',
    dotClass: 'bg-accent-slate',
    cellClass: 'bg-surface-highlight border-border',
  },
};

/** A day with no food logged has no balance kind and reads as maintenance. */
export const getDayBalanceMeta = (
  kind: keyof typeof DAY_LEDGER_BALANCE_META | null | undefined
) => DAY_LEDGER_BALANCE_META[kind ?? 'maintenance'];

/**
 * Display-sign energy balance (surplus = +, deficit = -, matching
 * `RollingEnergyBalanceModal`). Converts a canonical deficit-positive value
 * (balance, goalTarget, or targetDeviation = deficit - goalTarget) at the
 * render boundary without mutating canonical data.
 */
export const formatSignedBalance = (
  value: unknown,
  units: UnitFormatter = METRIC_UNITS
): string => {
  const numeric = toNumber(value);
  return units.energy.value(numeric === null ? null : -numeric, {
    signed: true,
  });
};

/**
 * Build the ordered energy-composition rows for one day's ledger.
 *
 * NEAT is not persisted explicitly on the snapshot; `baselineTdee` equals
 * BMR + NEAT + steps + training + cardio + TEF, so NEAT is derived and
 * clamped against rounding drift. Conditional rows mirror
 * CalorieBreakdownModal visibility rules (TEF/EPOC/Adaptive Thermogenesis).
 */
export const buildDayLedgerRows = (
  snapshot: Untrusted<DailySnapshot>
): { rows: LedgerRow[]; neatCalories: number } => {
  if (!snapshot || typeof snapshot !== 'object') {
    return { rows: [], neatCalories: 0 };
  }

  const num = (value: unknown): number => toNumber(value) ?? 0;
  const bmr = num(snapshot.bmr);
  const stepCalories = num(snapshot.stepCalories);
  const trainingBurn = num(snapshot.trainingBurn);
  const cardioBurn = num(snapshot.cardioBurn);
  const tef = num(snapshot.tef);
  const epocCalories = num(snapshot.epoc);
  const atCorrection = num(snapshot.adaptiveThermogenesisCorrection);
  const atMode = snapshot.adaptiveThermogenesisMode ?? 'off';
  const tefMode = snapshot.tefMode ?? 'off';
  const customTdeeModifierPercent = clampCustomTdeeModifierPercent(
    snapshot.customTdeeModifierPercent,
    0
  );
  const customTdeeModifierCalories = Math.round(
    toNumber(snapshot.customTdeeModifierCalories) ?? 0
  );

  const baselineTdee = toNumber(snapshot.baselineTdee);
  const unmodifiedBaselineTdee =
    baselineTdee === null ? null : baselineTdee - customTdeeModifierCalories;
  const neatCalories =
    unmodifiedBaselineTdee === null
      ? 0
      : Math.max(
          0,
          Math.round(
            unmodifiedBaselineTdee -
              bmr -
              stepCalories -
              trainingBurn -
              cardioBurn -
              tef
          )
        );

  const rows: LedgerRow[] = [
    { key: 'bmr', label: 'BMR', value: bmr, colorClass: 'bg-accent-slate' },
    {
      key: 'neat',
      label: 'NEAT',
      value: neatCalories,
      colorClass: 'bg-accent-purple',
    },
    {
      key: 'steps',
      label: 'Steps',
      value: stepCalories,
      colorClass: 'bg-accent-green',
    },
    {
      key: 'training',
      label: 'Training',
      value: trainingBurn,
      colorClass: 'bg-accent-blue',
    },
    {
      key: 'cardio',
      label: 'Cardio',
      value: cardioBurn,
      colorClass: 'bg-accent-red',
    },
  ];

  if (epocCalories > 0) {
    rows.push({
      key: 'epoc',
      label: 'EPOC',
      value: epocCalories,
      colorClass: 'bg-accent-teal',
    });
  }
  if (tefMode !== 'off') {
    rows.push({
      key: 'tef',
      label: 'TEF',
      value: tef,
      colorClass: 'bg-accent-pink',
    });
  }
  if (
    customTdeeModifierPercent !== 0 ||
    Math.abs(customTdeeModifierCalories) > 0
  ) {
    rows.push({
      key: 'custom-tdee-modifier',
      label: `Modifier (${formatCustomTdeeModifierPercent(customTdeeModifierPercent)})`,
      value: customTdeeModifierCalories,
      colorClass: 'bg-accent-amber',
    });
  }
  if (atMode !== 'off' || Math.abs(atCorrection) > 0) {
    rows.push({
      key: 'adaptive',
      label: 'Adaptive Thermo',
      value: atCorrection,
      colorClass: 'bg-accent-orange',
    });
  }

  return { rows, neatCalories };
};

/**
 * Summarize one calendar month's snapshots for the ledger list's
 * "month summary" empty-state panel.
 *
 * Missing/malformed days and dates after `asOfDate` are unavailable —
 * never zero-filled. `asOfDate` itself is still in progress: its burn is a
 * whole day's while its intake is not, so it joins no total, average or count
 * until it is over. (A weigh-in is complete once taken, so today's counts.)
 *
 * @param snapshots `userData.dailySnapshots` date-keyed map
 * @param year full year (e.g. 2026)
 * @param month 0-indexed month (0 = January)
 * @param asOfDate the day in progress, `YYYY-MM-DD`;
 *                                    defaults to today
 * @param options optional canonical entry arrays
 * @param options.tolerance on-target band (kcal) for `onTargetDays`
 * @param options.weightPrecision decimals kept on `avgWeightKg`
 */
export const summarizeMonthSnapshots = (
  snapshots: SnapshotsInput,
  year: number,
  month: number,
  asOfDate?: string | null,
  options?: MonthSummaryOptions
): MonthSummary => {
  const resolvedYear = Math.trunc(Number(year));
  const resolvedMonth = Math.trunc(Number(month));
  const hasValidMonth =
    Number.isFinite(resolvedYear) &&
    Number.isFinite(resolvedMonth) &&
    resolvedMonth >= 0 &&
    resolvedMonth <= 11;

  const daysInMonth = hasValidMonth
    ? new Date(Date.UTC(resolvedYear, resolvedMonth + 1, 0)).getUTCDate()
    : 0;

  const summary: MonthSummary = {
    year: hasValidMonth ? resolvedYear : year,
    month: hasValidMonth ? resolvedMonth : month,
    daysInMonth,
    finishedDays: 0,
    daysTracked: 0,
    foodLoggedDays: 0,
    totalIntake: 0,
    totalTdee: 0,
    totalBalance: null,
    avgIntake: null,
    avgTdee: 0,
    avgBalance: null,
    deficitDays: 0,
    surplusDays: 0,
    maintenanceDays: 0,
    estimatedWeightChangeKg: 0,
    totalSteps: 0,
    avgSteps: 0,
    avgWeightKg: null,
    weightSampleCount: 0,
    avgBodyFatPercent: null,
    bodyFatSampleCount: 0,
    weightChangeKg: null,
    bodyFatChangePercent: null,
    isWeightChangeComparable: false,
    onTargetDays: 0,
    judgedDays: 0,
  };

  if (
    !hasValidMonth ||
    !snapshots ||
    typeof snapshots !== 'object' ||
    daysInMonth <= 0
  ) {
    return summary;
  }

  const todayKey = normalizeDateKey(asOfDate) || getTodayDateKey();
  let loggedBalanceSum = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = formatDateKeyUtc(
      new Date(Date.UTC(resolvedYear, resolvedMonth, day))
    );
    if (!dateKey || dateKey >= todayKey) {
      continue;
    }
    summary.finishedDays += 1;
    const snapshot = snapshots[dateKey];
    if (!isValidDaySnapshot(snapshot)) {
      continue;
    }

    const tdee = Number(snapshot.tdee);
    const intake = Number(snapshot.intake);

    summary.daysTracked += 1;
    summary.totalTdee += tdee;
    summary.totalSteps += Math.max(
      0,
      Math.round(toNumber(snapshot.stepCount) ?? 0)
    );

    if (hasLoggedFood(snapshot)) {
      const balance = Math.round(tdee - intake);
      summary.foodLoggedDays += 1;
      summary.totalIntake += intake;
      loggedBalanceSum += balance;

      // On-target days: logged (something eaten) and judged against the target
      // that day was lived under.
      const dayTarget = resolveSnapshotGoalTarget(snapshot);
      if (dayTarget) {
        summary.judgedDays += 1;
        if (
          isDayOnTarget(
            balance - dayTarget.target,
            options?.tolerance ?? DEFAULT_ON_TARGET_TOLERANCE_KCAL
          )
        ) {
          summary.onTargetDays += 1;
        }
      }

      const kind = getDailyBalanceKind(balance);
      if (kind === 'deficit') {
        summary.deficitDays += 1;
      } else if (kind === 'surplus') {
        summary.surplusDays += 1;
      } else {
        summary.maintenanceDays += 1;
      }
    }
  }

  if (summary.daysTracked > 0) {
    summary.avgTdee = Math.round(summary.totalTdee / summary.daysTracked);
    summary.avgSteps = Math.round(summary.totalSteps / summary.daysTracked);
  }
  if (summary.foodLoggedDays > 0) {
    summary.totalBalance = loggedBalanceSum;
    summary.avgIntake = Math.round(
      summary.totalIntake / summary.foodLoggedDays
    );
    summary.avgBalance = Math.round(loggedBalanceSum / summary.foodLoggedDays);
    summary.estimatedWeightChangeKg =
      Math.round((loggedBalanceSum / ESTIMATED_ENERGY_PER_KG) * 100) / 100;
    summary.isWeightChangeComparable =
      summary.foodLoggedDays / summary.finishedDays >= COMPARABLE_LOGGED_SHARE;
  }

  // Measurement averages come from canonical tracker entries dated within
  // this month (≤ today), never from snapshots and never borrowed across
  // months. Absent/garbage input stays null with a zero sample count.
  const summarizeReadings = <Field extends string>(
    entries: DatedEntry<Field>[] | null | undefined,
    field: Field,
    precision = 1
  ) => {
    const startKey = formatDateKeyUtc(
      new Date(Date.UTC(resolvedYear, resolvedMonth, 1))
    );
    const endKey = formatDateKeyUtc(
      new Date(Date.UTC(resolvedYear, resolvedMonth, daysInMonth))
    );
    const none = { avg: null, count: 0, change: null };
    if (!Array.isArray(entries) || !startKey || !endKey) {
      return none;
    }
    const readings: { day: number; value: number }[] = [];
    for (const entry of entries) {
      const entryDate = normalizeDateKey(entry?.date);
      if (
        !entryDate ||
        entryDate < startKey ||
        entryDate > endKey ||
        entryDate > todayKey
      ) {
        continue;
      }
      const value = Number(entry?.[field]);
      if (!Number.isFinite(value) || value <= 0) {
        continue;
      }
      readings.push({ day: Number(entryDate.slice(8)), value });
    }
    if (readings.length === 0) {
      return none;
    }
    readings.sort((a, b) => a.day - b.day);
    const factor = 10 ** precision;
    const round = (value: number) => Math.round(value * factor) / factor;
    const total = readings.reduce((sum, reading) => sum + reading.value, 0);
    const first = readings[0];
    const last = readings[readings.length - 1];
    const latestDay =
      todayKey < endKey ? Number(todayKey.slice(8)) : daysInMonth;
    const coversMonth =
      first.day <= MONTH_CHANGE_EDGE_DAYS &&
      latestDay - last.day < MONTH_CHANGE_EDGE_DAYS &&
      last.day - first.day >= MONTH_CHANGE_MIN_SPAN_DAYS;
    return {
      avg: round(total / readings.length),
      count: readings.length,
      change: coversMonth ? round(last.value - first.value) : null,
    };
  };

  const weightStats = summarizeReadings(
    options?.weightEntries,
    'weight',
    options?.weightPrecision
  );
  summary.avgWeightKg = weightStats.avg;
  summary.weightSampleCount = weightStats.count;
  summary.weightChangeKg = weightStats.change;

  const bodyFatStats = summarizeReadings(options?.bodyFatEntries, 'bodyFat');
  summary.avgBodyFatPercent = bodyFatStats.avg;
  summary.bodyFatSampleCount = bodyFatStats.count;
  summary.bodyFatChangePercent = bodyFatStats.change;

  return summary;
};

/**
 * The month's running balance up to and including `dateKey` (positive =
 * deficit), counted like `summarizeMonthSnapshots`: finished days with food
 * only. `null` while there are none.
 */
export const getMonthBalanceThrough = (
  snapshots: SnapshotsInput,
  dateKey: string,
  todayKey: string = getTodayDateKey()
): number | null => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized || !snapshots || typeof snapshots !== 'object') {
    return null;
  }
  const monthPrefix = normalized.slice(0, 8);
  let total: number | null = null;
  for (let day = 1; day <= Number(normalized.slice(8)); day += 1) {
    const key = `${monthPrefix}${String(day).padStart(2, '0')}`;
    const snapshot = snapshots[key];
    if (
      key < todayKey &&
      isValidDaySnapshot(snapshot) &&
      hasLoggedFood(snapshot)
    ) {
      total =
        (total ?? 0) +
        Math.round(Number(snapshot.tdee) - Number(snapshot.intake));
    }
  }
  return total;
};

/**
 * Resolve the nearest tracked dates around `dateKey` for day-to-day
 * navigation inside the detail modal. Gap days are skipped.
 */
export const getAdjacentTrackedDates = (
  snapshots: SnapshotsInput,
  dateKey: unknown
): { prev: DateKey | null; next: DateKey | null } => {
  if (!snapshots || typeof snapshots !== 'object') {
    return { prev: null, next: null };
  }

  const normalized = normalizeDateKey(dateKey);
  if (!normalized) {
    return { prev: null, next: null };
  }

  const trackedKeys = Object.keys(snapshots)
    .filter(isDateKey)
    .filter((key) => isValidDaySnapshot(snapshots[key]))
    .sort();

  const currentIndex = trackedKeys.indexOf(normalized);
  if (currentIndex !== -1) {
    return {
      prev: currentIndex > 0 ? trackedKeys[currentIndex - 1] : null,
      next:
        currentIndex < trackedKeys.length - 1
          ? trackedKeys[currentIndex + 1]
          : null,
    };
  }

  // Selected key is itself untracked (e.g. a gap day): bracket it instead.
  const next = trackedKeys.find((key) => key > normalized) ?? null;
  const prev =
    trackedKeys.filter((key) => key < normalized).slice(-1)[0] ?? null;
  return { prev, next };
};

const DAY_LEDGER_CARD_WINDOW_DAYS = 14;
const DAY_LEDGER_CARD_SHORT_AVG_DAYS = 7;

/**
 * Whether a day's balance landed within `tolerance` kcal of its goal target.
 * `deviation` is `deficit - goalTarget` (see `buildDayLedgerCardSummary`); a
 * missing deviation is unknown, never "on target".
 */
export const isDayOnTarget = (
  deviation: number | null | undefined,
  tolerance: number
): boolean => {
  const numeric = Number(deviation);
  const band = Number(tolerance);
  if (deviation === null || deviation === undefined) {
    return false;
  }
  return (
    Number.isFinite(numeric) &&
    Number.isFinite(band) &&
    Math.abs(numeric) <= band
  );
};

export const INTAKE_TARGET_STATUS = Object.freeze({
  UNDER: 'under',
  ON_TARGET: 'onTarget',
  OVER: 'over',
});

/**
 * Where a day's intake sits against its calorie target, using the Daily
 * Ledger's on-target band (`isDayOnTarget`). All values are kcal.
 *
 * `deviation = target - intake` (positive = under the target), the sign of the
 * ledger's `deficit - goalTarget`. Both sides are rounded to whole kcal first,
 * like the ledger's balance, so the verdict matches the numbers on screen.
 * A day with nothing eaten keeps its range but gets no verdict; an unusable
 * target gets neither.
 *
 * @param params.intake kcal eaten
 * @param params.targetCalories the day's calorie target
 * @param params.tolerance on-target band (kcal)
 */
export const judgeIntakeAgainstTarget = ({
  intake,
  targetCalories,
  tolerance = DEFAULT_ON_TARGET_TOLERANCE_KCAL,
}: { intake?: unknown; targetCalories?: unknown; tolerance?: number } = {}): {
  status: IntakeTargetStatus | null;
  deviation: number | null;
  range: IntakeRange | null;
} => {
  const target = Math.round(toNumber(targetCalories) ?? 0);
  if (target <= 0) {
    return { status: null, deviation: null, range: null };
  }
  const range = {
    low: Math.max(0, target - tolerance),
    high: target + tolerance,
  };
  const eaten = toNumber(intake);
  if (eaten === null || eaten <= 0) {
    return { status: null, deviation: null, range };
  }

  const deviation = target - Math.round(eaten);
  let status: IntakeTargetStatus = INTAKE_TARGET_STATUS.ON_TARGET;
  if (!isDayOnTarget(deviation, tolerance)) {
    status =
      deviation > 0 ? INTAKE_TARGET_STATUS.UNDER : INTAKE_TARGET_STATUS.OVER;
  }
  return { status, deviation, range };
};

/** A kcal range in the user's energy unit, each end converted on its own. */
export const formatIntakeRange = (
  range: IntakeRange,
  units: UnitFormatter = METRIC_UNITS
): string =>
  `${units.energy.value(range.low)} – ${units.energy.value(range.high)}`;

/**
 * How much of a target range (from `judgeIntakeAgainstTarget`) is left, worded
 * for the line under the Tracker's bar. Distances are to the range's ends,
 * never to the single target in its middle:
 *  below the range -> "400 – 600" + "remaining"
 *  inside it       -> "up to" + "160" + "remaining" (a bare "0" at the top)
 *  above it        -> "100" + "over target"
 *
 * @returns `null` without a range.
 */
export const describeIntakeRemaining = (
  { intake, range }: { intake: unknown; range: IntakeRange | null },
  units: UnitFormatter = METRIC_UNITS
): { prefix: string | null; amount: string; caption: string } | null => {
  if (!range) {
    return null;
  }
  const eaten = Math.max(0, Math.round(toNumber(intake) ?? 0));
  if (eaten > range.high) {
    return {
      prefix: null,
      amount: units.energy.value(eaten - range.high),
      caption: 'over target',
    };
  }
  if (eaten < range.low) {
    return {
      prefix: null,
      amount: formatIntakeRange(
        { low: range.low - eaten, high: range.high - eaten },
        units
      ),
      caption: 'remaining',
    };
  }
  return {
    prefix: eaten < range.high ? 'up to' : null,
    amount: units.energy.value(range.high - eaten),
    caption: 'remaining',
  };
};

/**
 * The calorie target a date is measured against on the Tracker.
 *
 * A finished day uses the target saved with it: `tdee - goalTarget`, the figure
 * the Daily Ledger judges it by (the goal's nominal delta for a snapshot older
 * than `goalTarget`). Today, a future date and a finished day with no usable
 * snapshot use the live target the user picked.
 */
export const resolveDayCalorieTarget = ({
  dateKey,
  todayKey,
  snapshot,
  liveTargetCalories,
}: DayTargetInput): {
  targetCalories: number | undefined;
  isSaved: boolean;
} => {
  const goal = dateKey < todayKey ? resolveSnapshotGoalTarget(snapshot) : null;
  const tdee = toNumber(snapshot?.tdee);
  const saved =
    goal && tdee !== null && tdee > 0 ? Math.round(tdee - goal.target) : 0;
  return saved > 0
    ? { targetCalories: saved, isSaved: true }
    : { targetCalories: liveTargetCalories, isSaved: false };
};

/**
 * How full the rim around a date in the Tracker's week strip is: intake as a
 * share of that day's target. `null` (no rim) for a future date, a day with
 * nothing eaten, and a finished day with no saved target, since today's live
 * target says nothing about it.
 *
 * @returns 0-100
 */
export const getDayIntakeProgress = ({
  dateKey,
  todayKey,
  intake,
  snapshot,
  liveTargetCalories,
}: IntakeProgressInput): number | null => {
  if (dateKey > todayKey) {
    return null;
  }
  const { targetCalories, isSaved } = resolveDayCalorieTarget({
    dateKey,
    todayKey,
    snapshot,
    liveTargetCalories,
  });
  if (dateKey < todayKey && !isSaved) {
    return null;
  }
  return intake > 0 && targetCalories && targetCalories > 0
    ? Math.min(100, (intake / targetCalories) * 100)
    : null;
};

/**
 * A day's intake against its target range, for the Ledger calendar's bar.
 * `percent` is of the single target, so it passes 100 when over. A day with
 * nothing eaten keeps its range and has no status; `null` when the day has no
 * target of its own.
 */
export const getDayIntakeAgainstTarget = ({
  dateKey,
  todayKey,
  intake,
  snapshot,
  liveTargetCalories,
  tolerance,
}: IntakeProgressInput & { tolerance?: number }): {
  status: IntakeTargetStatus | null;
  range: IntakeRange;
  percent: number;
} | null => {
  const { targetCalories, isSaved } = resolveDayCalorieTarget({
    dateKey,
    todayKey,
    snapshot,
    liveTargetCalories,
  });
  const { status, range } = judgeIntakeAgainstTarget({
    intake,
    targetCalories,
    tolerance,
  });
  if (!range || !targetCalories || (dateKey < todayKey && !isSaved)) {
    return null;
  }
  return {
    status,
    range,
    percent: Math.round((Math.max(0, intake) / targetCalories) * 100),
  };
};

/**
 * Target range and intake verdict for one day in the Tracker Calendar preview.
 *
 * Uses the same saved-target + tolerance contract as TrackerScreen and the
 * Daily Ledger:
 *  - Future dates (`dateKey > todayKey`): `null` (never judged).
 *  - Finished dates (`dateKey < todayKey`): judged only when the snapshot
 *    carries a resolvable saved target (`isSaved === true`).
 *  - Today (`dateKey === todayKey`): judged against `liveTargetCalories`.
 *  - Days with nothing eaten (`intake <= 0`): `null`.
 *
 * `distanceFromRange` measures to the target range's ends (`range.low` /
 * `range.high`), matching `describeIntakeRemaining` on TrackerScreen.
 */
export const buildCalendarDayTargetVerdict = ({
  dateKey,
  todayKey = getTodayDateKey(),
  intake,
  snapshot,
  liveTargetCalories,
  tolerance = DEFAULT_ON_TARGET_TOLERANCE_KCAL,
}: TargetVerdictInput) => {
  const normalizedDate = normalizeDateKey(dateKey);
  const normalizedToday = normalizeDateKey(todayKey);
  if (!normalizedDate || !normalizedToday || normalizedDate > normalizedToday) {
    return null;
  }

  const eaten = toNumber(intake);
  if (eaten === null || eaten <= 0) {
    return null;
  }

  const { targetCalories, isSaved } = resolveDayCalorieTarget({
    dateKey: normalizedDate,
    todayKey: normalizedToday,
    snapshot,
    liveTargetCalories,
  });
  if (normalizedDate < normalizedToday && !isSaved) {
    return null;
  }

  const verdict = judgeIntakeAgainstTarget({
    intake: eaten,
    targetCalories,
    tolerance,
  });
  if (!verdict.status || !verdict.range) {
    return null;
  }

  const roundedIntake = Math.round(eaten);
  const distanceFromRange =
    verdict.status === INTAKE_TARGET_STATUS.OVER
      ? roundedIntake - verdict.range.high
      : verdict.status === INTAKE_TARGET_STATUS.UNDER
        ? verdict.range.low - roundedIntake
        : 0;

  return {
    status: verdict.status,
    deviation: verdict.deviation,
    range: verdict.range,
    distanceFromRange,
    isSaved,
  };
};

const averageBalance = (balances: number[]): number | null =>
  balances.length
    ? Math.round(
        balances.reduce((sum, balance) => sum + balance, 0) / balances.length
      )
    : null;

/**
 * Display model for the Logbook's Daily Ledger entry card.
 *
 * Read-only projection of `dailySnapshots` over the `windowDays` FINISHED days
 * ending yesterday (today is still in progress, so it never feeds a headline
 * number). A day is "logged" only when it has a valid snapshot AND intake above
 * zero: the app seeds yesterday's/today's snapshots on launch, so a bare
 * snapshot only proves the app was opened. Unlogged days are gaps
 * (`kind: null`) - never zero-filled.
 *
 * Each logged day carries its balance (positive = deficit, the snapshot
 * `deficit` convention), the goal target it was lived under
 * (`resolveSnapshotGoalTarget`: recorded, else nominal for legacy snapshots),
 * `deviation = balance - target` and whether that is within `tolerance`.
 *
 * `trackedDays` / `firstLoggedDate` cover ALL history (logged days up to today,
 * and the earliest of them); everything else reads the finished-day window.
 *
 * The streak counts consecutive on-target logged days ending yesterday, all
 * under the CURRENT goal (a goal switch starts a new streak).
 *
 * @param params.snapshots `userData.dailySnapshots`
 * @param params.todayKey `YYYY-MM-DD`, defaults to local today
 * @param params.tolerance on-target band (kcal)
 * @param params.currentGoal the goal a streak must belong to
 */
export const buildDayLedgerCardSummary = ({
  snapshots,
  todayKey = getTodayDateKey(),
  windowDays = DAY_LEDGER_CARD_WINDOW_DAYS,
  tolerance = DEFAULT_ON_TARGET_TOLERANCE_KCAL,
  currentGoal = null,
}: {
  snapshots?: SnapshotsInput | SnapshotInput[];
  todayKey?: string | null;
  windowDays?: number;
  tolerance?: number;
  currentGoal?: string | null;
} = {}): DayLedgerCardSummary => {
  const normalizedToday = normalizeDateKey(todayKey);
  const source = snapshots && typeof snapshots === 'object' ? snapshots : {};

  const snapshotByDate = new Map<DateKey, ValidSnapshot>();
  Object.values(source).forEach((snapshot) => {
    const date = normalizeDateKey(snapshot?.date);
    if (date && isValidDaySnapshot(snapshot) && hasLoggedFood(snapshot)) {
      snapshotByDate.set(date, snapshot);
    }
  });
  const trackedKeys = Array.from(snapshotByDate.keys())
    .filter((key) => !normalizedToday || key <= normalizedToday)
    .sort();
  const trackedDays = trackedKeys.length;
  // The first day anything was logged (the card's "Tracking since" anchor).
  const firstLoggedDate = trackedKeys[0] ?? null;

  const empty: DayLedgerCardSummary = {
    trackedDays,
    firstLoggedDate,
    windowDays,
    days: [],
    loggedDays: 0,
    judgedDays: 0,
    onTargetDays: 0,
    deficitDays: 0,
    surplusDays: 0,
    maintenanceDays: 0,
    avgBalance7: null,
    avgBalance14: null,
    yesterday: null,
    yesterdayKey: null,
    yesterdayPreview: null,
    streak: 0,
    streakGoal: null,
    balanceStreak: 0,
    balanceStreakKind: null,
    tolerance,
  };
  const yesterdayKey = shiftDateKey(normalizedToday, -1);
  if (!yesterdayKey) {
    return empty;
  }

  const days = getWindowDateKeys(yesterdayKey, windowDays).map((date) => {
    const snapshot = snapshotByDate.get(date);
    if (!snapshot) {
      return {
        date,
        goal: null,
        balance: null,
        kind: null,
        target: null,
        deviation: null,
        onTarget: false,
      };
    }
    const balance = Math.round(toNumber(snapshot.deficit) ?? 0);
    const target = resolveSnapshotGoalTarget(snapshot)?.target ?? null;
    const deviation = target === null ? null : balance - target;
    return {
      date,
      goal: snapshot.goalAtSnapshot ?? null,
      balance,
      kind: getDailyBalanceKind(balance),
      target,
      deviation,
      onTarget: isDayOnTarget(deviation, tolerance),
    };
  });

  const balances = days.map((day) => day.balance);
  const logged = days.filter((day) => day.balance !== null);
  const judged = logged.filter((day) => day.deviation !== null);

  let deficitDays = 0;
  let surplusDays = 0;
  let maintenanceDays = 0;
  for (const day of days) {
    if (day.kind === 'deficit') {
      deficitDays += 1;
    } else if (day.kind === 'surplus') {
      surplusDays += 1;
    } else if (day.kind === 'maintenance') {
      maintenanceDays += 1;
    }
  }

  let streak = 0;
  const streakGoal = currentGoal ?? days.at(-1)?.goal ?? null;
  for (let index = days.length - 1; index >= 0; index -= 1) {
    const day = days[index];
    if (!day.onTarget || !streakGoal || day.goal !== streakGoal) {
      break;
    }
    streak += 1;
  }

  let balanceStreak = 0;
  const lastKind = days.at(-1)?.kind ?? null;
  if (lastKind) {
    for (let index = days.length - 1; index >= 0; index -= 1) {
      if (days[index].kind !== lastKind) {
        break;
      }
      balanceStreak += 1;
    }
  }

  const lastDay = days.at(-1);
  return {
    ...empty,
    days,
    loggedDays: logged.length,
    judgedDays: judged.length,
    onTargetDays: judged.filter((day) => day.onTarget).length,
    deficitDays,
    surplusDays,
    maintenanceDays,
    avgBalance7: averageBalance(
      balances
        .slice(-DAY_LEDGER_CARD_SHORT_AVG_DAYS)
        .filter((balance) => balance !== null)
    ),
    avgBalance14: averageBalance(
      balances.filter((balance) => balance !== null)
    ),
    yesterday: lastDay && lastDay.balance !== null ? lastDay : null,
    yesterdayKey,
    yesterdayPreview: buildDaySnapshotPreview(
      Array.isArray(source) ? null : source[yesterdayKey]
    ),
    streak,
    streakGoal: streak > 0 ? streakGoal : null,
    balanceStreak,
    balanceStreakKind: balanceStreak > 0 ? lastKind : null,
  };
};

/**
 * Human wording for a daily balance target (positive = deficit):
 * "300 kcal deficit" / "300 kcal surplus" / "at TDEE".
 */
export const describeGoalTarget = (
  target: number | null | undefined,
  units: UnitFormatter = METRIC_UNITS
): string => {
  const rounded = Math.round(Number(target) || 0);
  if (rounded === 0) {
    return 'at TDEE';
  }
  return `${units.energy.format(Math.abs(Number(target)))} ${
    rounded > 0 ? 'deficit' : 'surplus'
  }`;
};

/**
 * The goal-target view of one day: the target it was lived under and how far
 * the day's balance landed from it (`deficit - goalTarget`; positive = more
 * deficit-ward than planned). Both `null` when the target is unknown.
 */
const buildSnapshotTargetFields = (
  snapshot: ValidSnapshot,
  deficit: number
) => {
  const resolved = resolveSnapshotGoalTarget(snapshot);
  // A day with nothing eaten has a target but no verdict: its "balance" is
  // just the whole TDEE, and judging it against the goal would be nonsense.
  const isLogged = hasLoggedFood(snapshot);
  return {
    goalTarget: resolved?.target ?? null,
    targetDeviation: resolved && isLogged ? deficit - resolved.target : null,
  };
};

/**
 * Compact display model for the list modal's tappable day-preview panel.
 * Returns null for unavailable/malformed snapshots. `rawRows` carries the
 * full composition rows so the detail modal renders identical numbers.
 */
export const buildDaySnapshotPreview = (snapshot: SnapshotInput) => {
  const date = normalizeDateKey(snapshot?.date);
  if (!date || !isValidDaySnapshot(snapshot)) {
    return null;
  }

  const foodLogged = hasLoggedFood(snapshot);
  const rawDeficit = Math.round(toNumber(snapshot.deficit) ?? 0);
  const deficit = foodLogged ? rawDeficit : null;
  const balanceKind = foodLogged ? getDailyBalanceKind(rawDeficit) : null;
  const { rows } = buildDayLedgerRows(snapshot);

  return {
    date,
    hasLoggedFood: foodLogged,
    goalAtSnapshot: snapshot.goalAtSnapshot ?? null,
    ...buildSnapshotTargetFields(snapshot, rawDeficit),
    isTrainingDay: Boolean(snapshot.isTrainingDay),
    tdee: Math.round(Number(snapshot.tdee)),
    intake: Math.round(Number(snapshot.intake)),
    deficit,
    balanceKind,
    stepCount: Math.max(0, Math.round(toNumber(snapshot.stepCount) ?? 0)),
    stepSource:
      snapshot.stepSource === STEP_SOURCES.CALORIE_TARGET
        ? STEP_SOURCES.CALORIE_TARGET
        : STEP_SOURCES.TRACKED,
    stepSourceLabel:
      snapshot.stepSource === STEP_SOURCES.CALORIE_TARGET &&
      typeof snapshot.stepSourceLabel === 'string' &&
      snapshot.stepSourceLabel.trim()
        ? snapshot.stepSourceLabel.trim()
        : null,
    cardioBurn: Math.max(0, Math.round(toNumber(snapshot.cardioBurn) ?? 0)),
    trainingBurn: Math.max(0, Math.round(toNumber(snapshot.trainingBurn) ?? 0)),
    epocCarryInCalories: Math.max(
      0,
      Math.round(toNumber(snapshot.epocCarryInCalories) ?? 0)
    ),
    tefMode: snapshot.tefMode ?? 'off',
    adaptiveThermogenesisMode: snapshot.adaptiveThermogenesisMode ?? 'off',
    customTdeeModifierPercent: clampCustomTdeeModifierPercent(
      snapshot.customTdeeModifierPercent,
      0
    ),
    customTdeeModifierCalories: Math.round(
      toNumber(snapshot.customTdeeModifierCalories) ?? 0
    ),
    // Stacked bars can only render positive contributions; a negative
    // Adaptive Thermogenesis correction stays visible in the row list.
    barSegments: rows.filter((row) => row.value > 0),
    rawRows: rows,
  };
};

/**
 * Every recorded day up to today for the Ledger calendar's list, newest first.
 * The running month balance is carried from day to day, so the whole history
 * takes one pass; it counts days as `getMonthBalanceThrough` does.
 */
export const buildLedgerListDays = (
  snapshots: SnapshotsInput,
  {
    todayKey = getTodayDateKey(),
    tolerance = DEFAULT_ON_TARGET_TOLERANCE_KCAL,
  }: { todayKey?: string; tolerance?: number } = {}
): LedgerListDay[] => {
  if (!snapshots || typeof snapshots !== 'object') {
    return [];
  }
  const days: LedgerListDay[] = [];
  let month = '';
  let monthBalance: number | null = null;
  for (const key of Object.keys(snapshots).filter(isDateKey).sort()) {
    const day =
      key <= todayKey ? buildDaySnapshotPreview(snapshots[key]) : null;
    if (!day) {
      continue;
    }
    if (key.slice(0, 7) !== month) {
      month = key.slice(0, 7);
      monthBalance = null;
    }
    const isJudged = key < todayKey && day.hasLoggedFood;
    if (isJudged) {
      monthBalance =
        (monthBalance ?? 0) +
        Math.round(
          Number(snapshots[key]?.tdee) - Number(snapshots[key]?.intake)
        );
    }
    days.push({
      date: key,
      hasLoggedFood: day.hasLoggedFood,
      intake: day.intake,
      tdee: day.tdee,
      balance: isJudged ? day.deficit : null,
      kind: isJudged ? day.balanceKind : null,
      isOnTarget: isJudged && isDayOnTarget(day.targetDeviation, tolerance),
      monthBalance,
    });
  }
  return days.reverse();
};

/**
 * Look up a tracker measurement recorded on an exact date from canonical
 * entry arrays (`weightEntries` / `bodyFatEntries`). Missing entries,
 * non-array input, and zero/negative/garbage values are unavailable —
 * never borrowed from neighbouring days and never zero-filled.
 *
 * @param dateKey `YYYY-MM-DD`
 * @param field numeric property to read
 */
export const getMeasurementForDate = <Field extends string>(
  entries: DatedEntry<Field>[] | null | undefined,
  dateKey: unknown,
  field: Field
): number | null => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized || !Array.isArray(entries) || typeof field !== 'string') {
    return null;
  }
  const entry = entries.find(
    (item) => normalizeDateKey(item?.date) === normalized
  );
  const value = Number(entry?.[field]);
  return Number.isFinite(value) && value > 0 ? value : null;
};

const MICRO_KEYS: NutrientKey[] = [
  'fiber',
  'sodium',
  'saturatedFats',
  'sugars',
];

const num0 = (value: unknown): number =>
  Math.max(0, Math.round(toNumber(value) ?? 0));

/** Aggregate one day's entries; null-scalar semantics for the four micros. */
const sumNutritionEntries = (entries: FoodEntry[] | null | undefined) => {
  const totals: NutritionSums = {
    calories: 0,
    protein: 0,
    carbs: 0,
    fats: 0,
    fiber: null,
    sodium: null,
    saturatedFats: null,
    sugars: null,
  };
  const coverage: Record<NutrientKey, boolean> = {
    fiber: false,
    sodium: false,
    saturatedFats: false,
    sugars: false,
  };
  (Array.isArray(entries) ? entries : []).forEach((entry) => {
    const calories = Number(entry?.calories);
    if (Number.isFinite(calories)) {
      totals.calories += calories;
    }
    (['protein', 'carbs', 'fats'] as const).forEach((macro) => {
      const macroValue = Number(entry?.[macro]);
      if (Number.isFinite(macroValue)) {
        totals[macro] += macroValue;
      }
    });
    MICRO_KEYS.forEach((micro) => {
      if (entry?.[micro] == null) {
        coverage[micro] = true;
        return;
      }
      const microValue = Number(entry[micro]);
      if (Number.isFinite(microValue)) {
        totals[micro] = (totals[micro] ?? 0) + microValue;
      }
    });
  });
  return { totals, coverage };
};

/** Sort canonical entry arrays ascending by normalized date key. */
const sortEntriesByDate = <Entry extends { date: string }>(
  entries: Entry[] | null | undefined
) =>
  (Array.isArray(entries) ? entries : [])
    .map((entry) => ({ ...entry, date: normalizeDateKey(entry?.date) }))
    .filter((entry) => entry.date !== null)
    .sort((a, b) => a.date.localeCompare(b.date));

/**
 * Measurement pair for one exact date: the value plus its honest "vs prev"
 * delta object (carries `spanDays` so the UI can label irregular sampling).
 * Both nullable — never zero-filled.
 */
const buildMeasurementWithDelta = <Field extends string>(
  entries: DatedEntry<Field>[] | null | undefined,
  dateKey: DateKey,
  valueField: Field,
  precision = 1
) => {
  const value = getMeasurementForDate(entries, dateKey, valueField);
  if (value == null) {
    return { value: null, delta: null };
  }
  return {
    value,
    delta: getPreviousEntryDelta(
      sortEntriesByDate(entries),
      dateKey,
      valueField,
      precision
    ),
  };
};

/**
 * The day's resting HR + an uncoloured `vs prev` delta, compared only within
 * the day's own method family (measured vs estimated never mix). The series
 * is pre-filtered to entries that carry a resting value so a day holding only
 * daily aggregates cannot break the previous-entry comparison.
 */
const buildRestingHrMeasurement = (
  heartRateEntries: HeartRateEntry[] | null | undefined,
  dateKey: DateKey
) => {
  const entries = sortHeartRateEntries(heartRateEntries);
  const entry = entries.find((item) => item.date === dateKey);
  if (!entry || entry.restingHr == null) {
    return { value: null, delta: null, method: null };
  }
  const family = getRestingHrMethodFamily(entry.restingHrMethod);
  const series = getRestingHrSeries(entries, {
    family,
  });
  return {
    value: entry.restingHr,
    delta: getPreviousEntryDelta(series, dateKey, 'restingHr'),
    method: entry.restingHrMethod,
  };
};

/** Normalized NEAT override for the chip row (null → no override that day). */
const buildNeatOverrideDisplay = (
  override: Partial<DailyNeatOverride> | null | undefined
) => {
  if (!override || typeof override !== 'object') {
    return null;
  }
  const multiplier = Number(override.multiplier);
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    return null;
  }
  return {
    multiplier: Math.round(multiplier * 100) / 100,
    presetKey:
      typeof override.presetKey === 'string' ? override.presetKey : null,
    label:
      typeof override.label === 'string' && override.label.trim() !== ''
        ? override.label
        : null,
  };
};

/** Session provenance: only the two canonical step-entry sources surface. */
const resolveStepProvenance = (
  stepEntries: StepEntry[] | null | undefined,
  dateKey: DateKey
) => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized || !Array.isArray(stepEntries)) {
    return null;
  }
  const entry = stepEntries.find(
    (item) => normalizeDateKey(item?.date) === normalized
  );
  if (!entry) {
    return null;
  }
  const source =
    entry.source === 'healthConnect' || entry.source === 'manual'
      ? entry.source
      : null;
  return { source, steps: Math.max(0, Math.round(Number(entry?.steps) || 0)) };
};

/** "Moderate" / "Light" / "132 bpm" — mirrors HomeScreen's row copy. */
const buildSessionEffortDisplay = (session: Partial<DaySession>) => {
  const effortType = session?.effortType ?? 'intensity';
  if (effortType === 'heartRate') {
    const heartRate = Number(session?.averageHeartRate);
    // Same guard as HomeScreen's rows: a stored 0 / '' is "N/A", not "0 bpm"
    // (Number('') === 0 is finite, so a finite check alone printed "0 bpm").
    return Number.isFinite(heartRate) && heartRate > 0
      ? `${Math.round(heartRate)} bpm`
      : 'N/A bpm';
  }
  const intensity = String(session?.intensity ?? 'moderate');
  return intensity.charAt(0).toUpperCase() + intensity.slice(1);
};

const sortSessionRows = (rows: (DaySessionRow | null)[]): DaySessionRow[] =>
  rows.filter(Boolean).sort((a, b) => {
    if (a.startTime && b.startTime) {
      return String(a.startTime).localeCompare(String(b.startTime));
    }
    return a.startTime ? -1 : b.startTime ? 1 : 0;
  });

/**
 * Read-only session rows for one tracked day. Calories resolve through the
 * same canonical formulas the HomeScreen rows and the breakdown use, so the
 * ledger can never disagree with the numbers computed elsewhere.
 */
const buildDaySessionRows = <Session extends CardioSession | TrainingSession>({
  sessions,
  dateKey,
  kind,
  types,
  typeLabelFallback,
  resolveCalories,
  zoneModel = null,
}: DaySessionRowsInput<Session>) =>
  sortSessionRows(
    (Array.isArray(sessions) ? sessions : []).map((session) => {
      if (normalizeDateKey(session?.date) !== dateKey) {
        return null;
      }
      const typeId = session?.type;
      const isHeartRate = (session?.effortType ?? 'intensity') === 'heartRate';
      const zone = isHeartRate
        ? getHeartRateZone(session?.averageHeartRate, zoneModel)
        : null;
      return {
        heartRateZone: zone ? { key: zone.key, index: zone.index } : null,
        heartRateSource: isHeartRate
          ? (session?.heartRateSource ?? null)
          : null,
        id: String(session?.id ?? `${typeId}:${session?.startTime ?? ''}`),
        kind,
        typeId,
        label: types?.[typeId]?.label ?? typeLabelFallback,
        hasType: Boolean(types?.[typeId]),
        durationMin: Math.round(getSessionActiveMinutes(session)),
        effortDisplay: buildSessionEffortDisplay(session),
        calories: Math.max(0, Math.round(resolveCalories(session))),
        startTime:
          typeof session?.startTime === 'string' ? session.startTime : null,
        // Cardio only: step-overlap affects how that day's steps are counted.
        stepOverlapEnabled:
          kind === 'cardio'
            ? Boolean(types?.[typeId]?.ambulatory) &&
              'stepOverlapEnabled' in session &&
              Boolean(session.stepOverlapEnabled)
            : null,
      };
    })
  );

/**
 * Phase-membership context for one date (read-only). Scans the normalized
 * v2 logs for the day's log record; missing phases degrade to `null`.
 */
const buildPhaseContext = (
  phaseLogV2: PhaseLogV2 | null | undefined,
  dateKey: DateKey
) => {
  if (!phaseLogV2 || typeof phaseLogV2 !== 'object') {
    return null;
  }
  const logsById =
    phaseLogV2.logsById && typeof phaseLogV2.logsById === 'object'
      ? phaseLogV2.logsById
      : {};
  const log = Object.values(logsById).find((entry) => entry?.date === dateKey);
  if (!log) {
    return null;
  }
  const phase = phaseLogV2.phasesById?.[log?.phaseId];
  if (!phase) {
    return null;
  }
  const status = deriveDailyLogStatus(log);
  return {
    id: phase.id,
    name: phase?.name ?? 'Phase',
    goalType: phase?.goalType ?? null,
    status,
    complete: status === LOG_COMPLETION_STATUS.COMPLETE,
    partial: status === LOG_COMPLETION_STATUS.PARTIAL,
    empty: status === LOG_COMPLETION_STATUS.EMPTY,
    notes: typeof log?.notes === 'string' ? log.notes.trim() : '',
  };
};

/**
 * Full read-only display model for the DayLedger detail modal.
 *
 * Consumes canonical datasets only (snapshot cache + nutrition + sessions +
 * trackers + phase log v2). Never mutates anything; missing days and
 * malformed records degrade to `null` / dash, never zeros.
 *
 * @param params.snapshot `dailySnapshots[dateKey]` record
 * @param params.dateKey `YYYY-MM-DD` the modal is presenting
 * @param params.userData profile for session kcal formulas
 * @param params.cardioTypes resolved cardio metadata
 * @param params.trainingTypes resolved training metadata
 * @param params.neatOverride that date's `dailyNeatOverrides` record
 * @returns Display model, or `null` when the snapshot is
 *   missing/malformed or `dateKey` disagrees with the recorded date
 */
export const buildDayLedgerDetailModel = (
  params: DayLedgerDetailInput | null | undefined
) => {
  const {
    snapshot,
    dateKey,
    nutritionData = {},
    userData = {},
    cardioSessions = [],
    trainingSessions = [],
    cardioTypes = {},
    trainingTypes = {},
    weightEntries = [],
    bodyFatEntries = [],
    stepEntries = [],
    neatOverride = null,
    phaseLogV2 = null,
    bodyFatTrackingEnabled = true,
    heartRateEntries = [],
  } = params ?? {};

  const preview = buildDaySnapshotPreview(snapshot);
  if (!snapshot || !preview) {
    return null;
  }
  const dayDate = preview.date;

  // The recorded date is canonical; a stale selection cannot re-target it.
  if (normalizeDateKey(dateKey) && normalizeDateKey(dateKey) !== dayDate) {
    return null;
  }

  const epoc = {
    total: num0(snapshot.epoc),
    training: num0(snapshot.epocTraining),
    cardio: num0(snapshot.epocCardio),
    fromToday: num0(snapshot.epocFromTodaySessions),
    carryIn: num0(snapshot.epocCarryInCalories),
  };

  // --- Sessions (read-only rows; canonical kcal formulas) ---
  // Pricing reads the HR profile as of the day (zones, VO2 max, observed max),
  // so it gets the same history arrays the breakdown sees.
  const pricingUserData = {
    ...userData,
    heartRateEntries,
    cardioSessions,
    trainingSessions,
  };
  const zoneModel = resolveHeartRateZones(
    resolveHeartRateProfile(pricingUserData, dayDate)
  );
  const sessions = [
    ...buildDaySessionRows({
      sessions: cardioSessions,
      dateKey: dayDate,
      kind: 'cardio',
      types: cardioTypes,
      typeLabelFallback: 'Unknown cardio type',
      resolveCalories: (session) =>
        calculateCardioCalories(session, pricingUserData, cardioTypes),
      zoneModel,
    }),
    ...buildDaySessionRows({
      sessions: trainingSessions,
      dateKey: dayDate,
      kind: 'training',
      types: trainingTypes,
      typeLabelFallback: 'Unknown training type',
      resolveCalories: (session) =>
        calculateTrainingSessionCalories(
          session,
          pricingUserData,
          trainingTypes
        ),
      zoneModel,
    }),
  ];
  const sessionsTotal = sessions.reduce((sum, row) => sum + row.calories, 0);
  // --- Nutrition (canonical `nutritionData`, per-meal ledger) ---
  const dayNutrition: DayMeals =
    nutritionData && typeof nutritionData === 'object'
      ? (nutritionData[dayDate] ?? {})
      : {};
  const mealRows = MEAL_TYPE_ORDER.filter((key) => {
    const entries = dayNutrition?.[key];
    return Array.isArray(entries) && entries.length > 0;
  }).map((key) => {
    const entries = dayNutrition[key];
    const { totals } = sumNutritionEntries(entries);
    return {
      key,
      label: MEAL_TYPES[key]?.label ?? key,
      icon: MEAL_TYPES[key]?.icon ?? null,
      calories: Math.round(totals.calories),
      protein: Math.round(totals.protein),
      carbs: Math.round(totals.carbs),
      fats: Math.round(totals.fats),
      entryCount: entries.length,
      foods: entries
        .map((entry) => ({
          name: String(entry?.name ?? ''),
          grams: Number.isFinite(Number(entry?.grams))
            ? Math.round(Number(entry.grams))
            : null,
          calories: Number.isFinite(Number(entry?.calories))
            ? Math.round(Number(entry.calories))
            : null,
        }))
        .filter((food) => food.name !== ''),
    };
  });
  const dayTotals = sumNutritionEntries(
    MEAL_TYPE_ORDER.flatMap((key) =>
      Array.isArray(dayNutrition?.[key]) ? dayNutrition[key] : []
    )
  );
  const nutrition = {
    hasEntries: mealRows.length > 0,
    totals: {
      calories: Math.round(dayTotals.totals.calories),
      protein: Math.round(dayTotals.totals.protein),
      carbs: Math.round(dayTotals.totals.carbs),
      fats: Math.round(dayTotals.totals.fats),
    },
    micros: {
      fiber:
        dayTotals.totals.fiber != null
          ? Math.round(dayTotals.totals.fiber)
          : null,
      sodium:
        dayTotals.totals.sodium != null
          ? Math.round(dayTotals.totals.sodium)
          : null,
      saturatedFats:
        dayTotals.totals.saturatedFats != null
          ? Math.round(dayTotals.totals.saturatedFats)
          : null,
      sugars:
        dayTotals.totals.sugars != null
          ? Math.round(dayTotals.totals.sugars)
          : null,
    },
    microCoverage: Object.fromEntries(
      MICRO_KEYS.map((key) => [key, Boolean(dayTotals.coverage[key])])
    ),
    meals: mealRows,
  };

  const dayShape = {
    tefMode: preview.tefMode,
    atMode: preview.adaptiveThermogenesisMode,
    // Signed: a negative (cut-side) correction must not be clamped away.
    atCorrection: Math.round(
      toNumber(snapshot.adaptiveThermogenesisCorrection) ?? 0
    ),
    customTdeeModifierPercent: preview.customTdeeModifierPercent,
    customTdeeModifierCalories: preview.customTdeeModifierCalories,
  };
  return {
    date: dayDate,
    preview,
    bmr: num0(snapshot.bmr),
    baselineTdee: toNumber(snapshot.baselineTdee),
    tef: num0(snapshot.tef),
    epoc,
    sessions,
    sessionsTotal,
    nutrition,
    measurements: {
      weight: buildMeasurementWithDelta(
        weightEntries,
        dayDate,
        'weight',
        createUnitFormatter(userData?.unitPreferences).bodyWeight.mathPrecision
      ),
      bodyFat:
        bodyFatTrackingEnabled === false
          ? { value: null, delta: null }
          : buildMeasurementWithDelta(bodyFatEntries, dayDate, 'bodyFat'),
      restingHr: buildRestingHrMeasurement(heartRateEntries, dayDate),
    },
    stepProvenance: resolveStepProvenance(stepEntries, dayDate),
    neatOverride: buildNeatOverrideDisplay(neatOverride),
    phaseContext: buildPhaseContext(phaseLogV2, dayDate),
    dayShape,
  };
};
