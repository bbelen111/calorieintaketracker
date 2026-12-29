import {
  buildDisplayTefContext,
  buildTefContextForMode,
  calculateBMR,
  calculateGoalSeededBreakdown,
  isGoalKey,
  resolveGoalCalorieDelta,
} from './calculations.ts';
import { clampCustomTdeeModifierPercent } from './customTdeeModifier.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
  shiftDateKey,
} from '../data/dateKeys.ts';
import {
  normalizeMacroLocks,
  normalizeMacroRecommendationSplit,
  resolveMacroTargetGrams,
} from './macroRecommendations.ts';
import { resolveStepInputForDate } from './steps.ts';
import { getNutritionTotalsForDate } from '../phases/phases.ts';
import { normalizeHeartRateEntry } from '../measurements/heartRate.ts';
import {
  NUTRIENT_KEYS,
  normalizeNutrientValue,
} from '../../constants/nutrients/nutrients.ts';
import { toDeficitKcal, surplusToDeficit } from './energySign.ts';
import { entriesOf, recordOf } from '../data/typedObject.ts';
import type { MicroValues } from '../../types/food.ts';
import type { HeartRateEntry } from '../../types/measurements.ts';
import type { GoalKey, Phase } from '../../types/phases.ts';
import type {
  DateKey,
  DeficitKcal,
  SurplusKcal,
  Untrusted,
} from '../../types/primitives.ts';
import type {
  CardioTypeCatalog,
  TrainingTypeCatalog,
} from '../../types/sessions.ts';
import type {
  AdaptiveThermogenesisMode,
  DailySnapshot,
  DailySnapshots,
} from '../../types/snapshots.ts';
import type { UserDataInput } from '../../types/userData.ts';
import type { AdaptiveThermogenesisContext } from './adaptiveThermogenesis.ts';
import type {
  CustomTdeeModifierContext,
  NutritionTotalsInput,
  TefContext,
} from './calculations.ts';

type SnapshotInput = Untrusted<DailySnapshot>;

const RECORDED_AT_MODES = new Set<AdaptiveThermogenesisMode>([
  'off',
  'crude',
  'smart',
]);

interface SnapshotGoalTarget {
  target: DeficitKcal;
  /** `nominal`: worked out from the day's goal, not stored on the day. */
  source: 'recorded' | 'nominal';
}

export interface BuildDailySnapshotOptions {
  dateKey: unknown;
  userData: UserDataInput;
  trainingTypes?: TrainingTypeCatalog | null;
  cardioTypes?: CardioTypeCatalog | null;
  bmr?: unknown;
  existingSnapshot?: Partial<DailySnapshot> | null;
  goalKey?: string | null;
  goalDeltaOverride?: SurplusKcal | null;
  todayKey?: string;
  healthSyncConnected?: boolean | null;
}

/** The day's heart-rate entry projected onto flat snapshot fields. */
export const buildSnapshotHeartRateFields = (
  heartRateEntries: HeartRateEntry[] | null | undefined,
  dateKey: string
): Pick<
  DailySnapshot,
  'restingHr' | 'restingHrMethod' | 'avgHr' | 'maxHr' | 'vo2Max'
> => {
  const raw = Array.isArray(heartRateEntries)
    ? heartRateEntries.find((entry) => entry?.date === dateKey)
    : null;
  const entry = raw ? normalizeHeartRateEntry(raw) : null;
  return {
    restingHr: entry?.restingHr ?? null,
    restingHrMethod: entry?.restingHrMethod ?? null,
    avgHr: entry?.avgHr ?? null,
    maxHr: entry?.maxHr ?? null,
    vo2Max: entry?.vo2Max ?? null,
  };
};

const normalizeSelectedGoal = (
  value: unknown,
  fallback: GoalKey = 'maintenance'
): GoalKey => {
  const normalized = String(value ?? '').trim();
  return isGoalKey(normalized) ? normalized : fallback;
};

const isFiniteNumber = (value: unknown): boolean =>
  value !== null &&
  value !== undefined &&
  value !== '' &&
  Number.isFinite(Number(value));

/**
 * Whether a daily snapshot actually has food logged (`intake > 0`).
 * Launch-seeded or unlogged-food days retain `intake: 0` alongside their
 * real finalized `tdee`, and must never be counted as a `-tdee` deficit.
 */
export const hasLoggedFood = (snapshot: SnapshotInput): boolean => {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return false;
  }
  return isFiniteNumber(snapshot.intake) && Number(snapshot.intake) > 0;
};

/**
 * The daily balance target a snapshot's day was measured against, in the
 * snapshot's own sign convention (positive = deficit, e.g. +300 for a cut).
 *
 * - `recorded`: the snapshot carries `goalTarget` (stamped at build time from
 *   the goal AND any active phase delta override).
 * - `nominal`: a legacy snapshot without it; falls back to the nominal delta
 *   of its `goalAtSnapshot` (phase overrides are not recoverable from history).
 * - `null`: neither is known, so no judgement can be made about that day.
 */
export const resolveSnapshotGoalTarget = (
  snapshot: SnapshotInput
): SnapshotGoalTarget | null => {
  if (!snapshot || typeof snapshot !== 'object') {
    return null;
  }
  if (isFiniteNumber(snapshot.goalTarget)) {
    return {
      target: toDeficitKcal(Math.round(Number(snapshot.goalTarget))),
      source: 'recorded',
    };
  }
  const goal = String(snapshot.goalAtSnapshot ?? '').trim();
  if (isGoalKey(goal)) {
    return {
      target: surplusToDeficit(resolveGoalCalorieDelta(goal)),
      source: 'nominal',
    };
  }
  return null;
};

/**
 * Repairs history written while a target-mode phase applied its smart delta
 * but `selectedGoal` still held the goal from before the phase, so a bulk day
 * was recorded as "maintenance" with a +692 kcal target (the goal now follows
 * the phase; this fixes the days recorded before it did). A day is relabelled
 * with its phase's goal only on proof: it falls inside the phase's dates, its
 * recorded `goalTarget` is exactly the phase's planned delta, and its recorded
 * goal's own nominal delta does not explain that target. Legacy snapshots
 * without a target, goal-mode phases and coincidental matches keep their
 * record. Only `goalAtSnapshot` changes; the target and every number stay.
 *
 * @param snapshots `dailySnapshots`
 * @param phases normalized phase records
 * @returns the same object when nothing needed repair
 */
export const reconcileSnapshotGoalsWithPhases = (
  snapshots: DailySnapshots,
  phases: readonly Phase[] | null | undefined
): DailySnapshots => {
  if (!snapshots || typeof snapshots !== 'object' || !Array.isArray(phases)) {
    return snapshots;
  }

  const plans = phases
    .map((phase) => {
      const goalType = String(phase?.goalType ?? '').trim();
      const delta = Number(phase?.smartCaloriePlan?.requiredDailyDeltaCalories);
      const startDate = normalizeDateKey(phase?.startDate);
      if (
        phase?.creationMode !== 'target' ||
        !isGoalKey(goalType) ||
        !startDate ||
        !Number.isFinite(delta) ||
        Math.round(delta) === 0
      ) {
        return null;
      }
      return {
        goalType,
        target: 0 - Math.round(delta),
        startDate,
        endDate: normalizeDateKey(phase?.endDate),
      };
    })
    .filter(Boolean);

  if (plans.length === 0) {
    return snapshots;
  }

  let repaired: DailySnapshots | null = null;
  for (const [dateKey, snapshot] of entriesOf(snapshots)) {
    if (!snapshot || !isFiniteNumber(snapshot.goalTarget)) {
      continue;
    }
    const target = Math.round(Number(snapshot.goalTarget));
    const recordedGoal = String(snapshot.goalAtSnapshot ?? '').trim();
    if (
      isGoalKey(recordedGoal) &&
      0 - resolveGoalCalorieDelta(recordedGoal) === target
    ) {
      continue;
    }

    const plan = plans.find(
      (candidate) =>
        candidate.target === target &&
        dateKey >= candidate.startDate &&
        (!candidate.endDate || dateKey <= candidate.endDate)
    );
    if (!plan || plan.goalType === recordedGoal) {
      continue;
    }

    repaired ??= { ...snapshots };
    repaired[dateKey] = {
      ...snapshot,
      goalAtSnapshot: plan.goalType,
    };
  }

  return repaired ?? snapshots;
};

export const getPreviousDateKey = (dateKey: unknown): DateKey | null =>
  shiftDateKey(dateKey, -1);

const hasTrainingSessionsForDate = (
  userData: UserDataInput,
  dateKey: string
): boolean => {
  const sessions = Array.isArray(userData?.trainingSessions)
    ? userData.trainingSessions
    : [];

  return sessions.some(
    (session) => normalizeDateKey(session?.date) === dateKey
  );
};

const META_FIELDS = new Set(['createdAt', 'updatedAt']);

const getComparableKeys = (snapshot: object): string[] =>
  Object.keys(snapshot).filter((key) => !META_FIELDS.has(key));

const isPlainObjectValue = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const arePlainObjectsEqual = (
  a: Record<string, unknown>,
  b: Record<string, unknown>
): boolean => {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  return aKeys.every((key) => a[key] === b[key]);
};

export const areDailySnapshotsEquivalent = (
  previousSnapshot: SnapshotInput,
  nextSnapshot: SnapshotInput
): boolean => {
  if (previousSnapshot === nextSnapshot) {
    return true;
  }

  if (!previousSnapshot || !nextSnapshot) {
    return false;
  }

  const previousKeys = getComparableKeys(previousSnapshot);
  const nextKeys = getComparableKeys(nextSnapshot);

  if (previousKeys.length !== nextKeys.length) {
    return false;
  }

  for (let index = 0; index < previousKeys.length; index += 1) {
    const key = previousKeys[index];
    if (!Object.hasOwn(nextSnapshot, key)) {
      return false;
    }

    const previousValue = previousSnapshot[key];
    const nextValue = nextSnapshot[key];

    // Object-valued fields (`micros`, `microsCoverage`) are rebuilt as fresh
    // objects on every snapshot build, so they must be compared structurally.
    // Reference comparison here made every rebuild look "different", which
    // (1) defeated the idempotent-upsert guarantee and (2) drove the midnight
    // day-turnover rollover into an unbounded write/re-fire recursion that
    // froze and crashed the app at 12:00 AM.
    if (isPlainObjectValue(previousValue) && isPlainObjectValue(nextValue)) {
      if (!arePlainObjectsEqual(previousValue, nextValue)) {
        return false;
      }
    } else if (previousValue !== nextValue) {
      return false;
    }
  }

  return true;
};

export const buildDailySnapshot = ({
  dateKey,
  userData,
  trainingTypes,
  cardioTypes,
  bmr,
  existingSnapshot,
  goalKey,
  goalDeltaOverride = null,
  todayKey = getTodayDateKey(),
  healthSyncConnected = null,
}: BuildDailySnapshotOptions): DailySnapshot | null => {
  const normalizedDateKey = normalizeDateKey(dateKey);
  if (!normalizedDateKey) {
    return null;
  }

  // The goal a day was lived under is history: once the day is over, a rebuild
  // (an edited meal, a health backfill) must not restamp it with today's goal
  // and target. Today's snapshot is still in progress, so it follows the live
  // goal (a mid-day switch or a phase change). A legacy past snapshot keeps its
  // goal; its target stays unknown (`null`) and readers fall back to nominal.
  const recordedGoal = String(existingSnapshot?.goalAtSnapshot ?? '').trim();
  const pastSnapshot =
    existingSnapshot && normalizedDateKey < todayKey ? existingSnapshot : null;
  const keepsRecordedGoal = pastSnapshot !== null && isGoalKey(recordedGoal);
  const resolvedGoalKey = goalKey ?? userData?.selectedGoal;
  const goalTarget = keepsRecordedGoal
    ? isFiniteNumber(pastSnapshot.goalTarget)
      ? toDeficitKcal(Math.round(Number(pastSnapshot.goalTarget)))
      : null
    : surplusToDeficit(
        resolveGoalCalorieDelta(resolvedGoalKey, goalDeltaOverride)
      );

  const nutritionTotals = getNutritionTotalsForDate(
    userData?.nutritionData ?? {},
    normalizedDateKey
  );
  const stepInput = resolveStepInputForDate({
    dateKey: normalizedDateKey,
    todayKey,
    userData,
    existingSnapshot,
    healthSyncConnected,
  });
  const stepCount = stepInput.steps;
  const isTrainingDay = hasTrainingSessionsForDate(userData, normalizedDateKey);
  const resolvedBmr = Number.isFinite(Number(bmr))
    ? Math.round(Number(bmr))
    : Math.round(calculateBMR(userData ?? {}));

  // Record the TEF mode the user actually sees (Smart TEF's Target option is
  // what non-logging users run), not a hardcoded dynamic/off choice — the
  // ledger, the breakdown modal it opens and the hero all read this snapshot.
  const tefContext = buildDisplayTefContext(userData, { nutritionTotals });

  // Past days freeze whatever custom TDEE modifier was recorded on their
  // snapshot (or 0% for legacy snapshots) so changing today's modifier never
  // rewrites historical TDEE.
  const recordedModifierPercent = pastSnapshot
    ? clampCustomTdeeModifierPercent(pastSnapshot.customTdeeModifierPercent, 0)
    : null;
  const customTdeeModifierContext = pastSnapshot
    ? {
        enabled: recordedModifierPercent !== 0,
        percent: recordedModifierPercent,
      }
    : undefined;

  const breakdown = calculateGoalSeededBreakdown({
    steps: stepCount,
    stepMetrics: stepInput.stepMetrics,
    isTrainingDay,
    userData,
    bmr: resolvedBmr,
    cardioTypes,
    trainingTypes,
    tefContext,
    adaptiveThermogenesisContext: {
      enabled: Boolean(userData?.adaptiveThermogenesisEnabled),
      mode: userData?.adaptiveThermogenesisEnabled
        ? userData?.adaptiveThermogenesisSmartMode
          ? 'smart'
          : 'crude'
        : 'off',
    },
    customTdeeModifierContext,
    dateKey: normalizedDateKey,
    goalKey: goalKey ?? userData?.selectedGoal,
    goalDeltaOverride,
  });

  const intake = Math.round(Number(nutritionTotals?.calories) || 0);
  const tdee = Math.round(Number(breakdown?.total) || 0);
  const baselineTdee = Math.round(Number(breakdown?.baselineTotal) || tdee);
  const adaptiveThermogenesisCorrection = Math.round(
    Number(breakdown?.adaptiveThermogenesisCorrection) || 0
  );
  const adaptiveThermogenesisMode =
    breakdown?.adaptiveThermogenesisMode ?? 'off';
  const now = Date.now();

  // Macro settings are frozen like the goal: a finished day keeps the split and
  // locks it was eaten under, and a day recorded before they were stays unknown
  // (`null`). The grams follow the day's own calorie target, which can still
  // move after midnight (a late step sync, an edited session).
  const macroSettings = pastSnapshot
    ? pastSnapshot.macroSplit
      ? {
          macroSplit: pastSnapshot.macroSplit,
          macroLocks: normalizeMacroLocks(pastSnapshot.macroLocks),
        }
      : null
    : {
        macroSplit: normalizeMacroRecommendationSplit(
          userData?.macroRecommendationSplit
        ),
        macroLocks: normalizeMacroLocks(userData?.macroLocks),
      };
  const macroTargets =
    macroSettings && goalTarget !== null
      ? resolveMacroTargetGrams({
          targetCalories: tdee - goalTarget,
          userData,
          ...macroSettings,
        })
      : null;

  // Micro totals are persisted for history/analytics (Ledger, Insights).
  // `null` = no logged data that day, number = sum of known values; coverage
  // tracks whether the day's sum is partial (some entries lacked the nutrient).
  const micros: MicroValues = recordOf(NUTRIENT_KEYS, (key) =>
    nutritionTotals[key] != null
      ? normalizeNutrientValue(nutritionTotals[key], key)
      : null
  );
  const microsCoverage = recordOf(NUTRIENT_KEYS, (key) =>
    Boolean(nutritionTotals.microCoverage?.[key]?.hasUntracked)
  );

  return {
    date: normalizedDateKey,
    goalAtSnapshot: keepsRecordedGoal
      ? recordedGoal
      : normalizeSelectedGoal(userData?.selectedGoal),
    // Daily balance target this day is judged against (kcal, positive =
    // deficit, same convention as `deficit`). Includes an active phase's smart
    // delta. The deviation is derived (`deficit - goalTarget`), never stored.
    goalTarget,
    macroSplit: macroSettings?.macroSplit ?? null,
    macroLocks: macroSettings?.macroLocks ?? null,
    macroTargets,
    tdee,
    baselineTdee,
    customTdeeModifierPercent: breakdown?.customTdeeModifierEnabled
      ? clampCustomTdeeModifierPercent(breakdown.customTdeeModifierPercent, 0)
      : 0,
    customTdeeModifierCalories: Math.round(
      Number(breakdown?.customTdeeModifierCalories) || 0
    ),
    adaptiveThermogenesisCorrection,
    adaptiveThermogenesisMode,
    intake,
    deficit: toDeficitKcal(tdee - intake),
    micros,
    microsCoverage,
    stepCount,
    stepSource: stepInput.stepSource,
    stepSourceLabel: stepInput.stepSourceLabel,
    isTrainingDay,
    bmr: resolvedBmr,
    stepCalories: Math.round(Number(breakdown?.stepCalories) || 0),
    trainingBurn: Math.round(Number(breakdown?.trainingBurn) || 0),
    cardioBurn: Math.round(Number(breakdown?.cardioBurn) || 0),
    tef: Math.round(Number(breakdown?.smartTefCalories) || 0),
    tefMode: breakdown?.tefMode ?? 'off',
    epoc: Math.round(Number(breakdown?.epocCalories) || 0),
    epocTraining: Math.round(Number(breakdown?.trainingEpoc) || 0),
    epocCardio: Math.round(Number(breakdown?.cardioEpoc) || 0),
    epocFromTodaySessions: Math.round(
      Number(breakdown?.epocFromTodaySessions) || 0
    ),
    epocCarryInCalories: Math.round(
      Number(breakdown?.epocCarryInCalories) || 0
    ),
    // Heart-rate context for history/analytics. Flat primitives on purpose:
    // areDailySnapshotsEquivalent compares nested objects only one level deep.
    // `null` = no reading that day (never zero-filled).
    ...buildSnapshotHeartRateFields(
      userData?.heartRateEntries,
      normalizedDateKey
    ),
    createdAt: Number(existingSnapshot?.createdAt) || now,
    updatedAt: now,
  };
};

/**
 * Rebuild the TEF / Adaptive-Thermogenesis contexts a recorded snapshot was
 * built with, so a historical breakdown recomputes with the *recorded* modes
 * rather than today's settings. Both resolvers fall back to current
 * `userData` flags, so the off cases are pinned with `enabled: false`.
 *
 * @param snapshot a `dailySnapshots[dateKey]` record
 */
export const resolveSnapshotBreakdownContexts = (
  snapshot: SnapshotInput,
  options: { nutritionTotals?: NutritionTotalsInput | null } = {}
): {
  tefContext: TefContext;
  adaptiveThermogenesisContext: AdaptiveThermogenesisContext;
  customTdeeModifierContext: CustomTdeeModifierContext;
} => {
  const tefContext = buildTefContextForMode(
    snapshot?.tefMode ?? 'off',
    options
  );
  const recordedAtMode = snapshot?.adaptiveThermogenesisMode;
  const atMode = RECORDED_AT_MODES.has(recordedAtMode) ? recordedAtMode : 'off';
  const adaptiveThermogenesisContext: AdaptiveThermogenesisContext =
    atMode === 'off' ? { mode: 'off', enabled: false } : { mode: atMode };
  const modifierPercent = clampCustomTdeeModifierPercent(
    snapshot?.customTdeeModifierPercent,
    0
  );
  const customTdeeModifierContext =
    modifierPercent !== 0
      ? { enabled: true, percent: modifierPercent }
      : { enabled: false, percent: 0 };

  return {
    tefContext,
    adaptiveThermogenesisContext,
    customTdeeModifierContext,
  };
};
