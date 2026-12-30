import { createWithEqualityFn } from 'zustand/traditional';
import { subscribeWithSelector } from 'zustand/middleware';
import { cardioTypes as baseCardioTypes } from '../constants/cardio/cardioTypes.ts';
import {
  calculateBMR,
  calculateCalorieBreakdown,
  calculateCardioCalories,
  calculateGoalCalories,
  calculateGoalSeededBreakdown,
  calculateTrainingSessionCalories,
  getTotalCardioBurnForDate,
  getTotalTrainingBurnForDate,
  resolveGoalCalorieDelta,
} from '../utils/calculations/calculations.ts';
import { clampCustomTdeeModifierPercent } from '../utils/calculations/customTdeeModifier.ts';
import { normalizeDismissedGoalNudge } from '../utils/calculations/goalPlanCard.ts';
import { deriveTargetCreationModePayload } from '../utils/calculations/phaseTargetPlanning.ts';
import {
  compareStepRanges,
  normalizeCalorieTargetSelection,
  resolveClosestStepRange,
  sortAndDedupeStepRanges,
} from '../utils/calculations/steps.ts';
import { clampCustomActivityMultiplier } from '../constants/activity/activityPresets.ts';
import {
  normalizeCustomStepLengthCm,
  normalizeFlightsClimbed,
  normalizeStepPace,
  normalizeSyncedDistanceMeters,
} from '../constants/activity/stepBurn.ts';
import {
  didHistoryLoad,
  getDefaultEnergyMapData,
  loadEnergyMapData,
  replaceEnergyMapData,
  saveEnergyMapData,
} from '../utils/data/storage.ts';
import {
  applyDeviceBoundFields,
  getSessionIds,
  keepDetailsOfSessions,
} from '../utils/data/fullExport.ts';
import {
  deleteSessionDetails,
  pruneSessionDetails,
  replaceAllSessionDetails,
  saveSessionDetails,
} from '../utils/data/sessionDetailsDatabase.ts';
import {
  clearImportBatches,
  deleteImportBatch,
  loadImportBatch,
  saveImportBatch,
} from '../utils/data/importBatchesDatabase.ts';
import {
  applyImportWrite,
  prepareSessions,
  revertImportBatch,
} from '../utils/imports/applyImport.ts';
import {
  rebuildPastSnapshots,
  restoreSnapshots,
} from '../utils/imports/importSnapshots.ts';
import {
  clampWeight,
  sortWeightEntries,
} from '../utils/measurements/weight.ts';
import {
  clampBodyFat,
  sortBodyFatEntries,
} from '../utils/measurements/bodyFat.ts';
import { sanitizeAge, sanitizeHeight } from '../utils/measurements/profile.ts';
import {
  areDailySnapshotsEquivalent,
  buildDailySnapshot,
  getPreviousDateKey,
} from '../utils/calculations/dailySnapshots.ts';
import {
  PHASE_STATUS,
  deriveDailyLogStatus,
  LOG_COMPLETION_STATUS,
  normalizePhaseLogV2State,
  removePhaseLogV2DailyLog,
  upsertPhaseLogV2DailyLog,
} from '../utils/data/phaseLogV2.ts';
import { hasNutritionEntriesForDate } from '../utils/phases/phases.ts';
import { MAX_NOTES_LENGTH } from '../utils/sessions/sessionFields.ts';
import {
  findPhaseInForce,
  syncPhaseGoal,
} from '../utils/phases/phaseGoalSync.ts';
import { addDays } from '../utils/phases/phasePlanning.ts';
import {
  closePhase,
  nextPhaseStart,
  startQueuedPhase,
} from '../utils/phases/phaseReview.ts';
import { trendWeightOn } from '../utils/phases/phaseTrend.ts';
import type { PhasePlan } from '../types/phasePlan.ts';
import {
  getTodayDateKey,
  normalizeDateKey,
  shiftDateKey,
} from '../utils/data/dateKeys.ts';
import {
  applyManualRestingHeartRate,
  mergeSyncedHeartRateEntry,
  sortHeartRateEntries,
} from '../utils/measurements/heartRate.ts';
import { resolveHeartRateProfile } from '../utils/calculations/heartRate.ts';
import {
  normalizeMaxHeartRate,
  normalizeVo2Max,
} from '../constants/health/heartRate.ts';

import { normalizeOnTargetTolerance } from '../constants/goals/onTarget.ts';
import {
  areUnitPreferencesEqual,
  normalizeUnitPreferences,
} from '../constants/units/units.ts';
import { normalizeRecipe } from '../utils/food/recipe.ts';
import {
  isSameScreenOrder,
  normalizeScreenOrder,
} from '../constants/navigation/screens.ts';
import {
  isSameActivityHeroOrder,
  normalizeActivityHeroOrder,
} from '../constants/activity/activityHeroes.ts';
import {
  isSameHomeSectionOrder,
  normalizeHomeSectionOrder,
} from '../constants/appearance/homeSections.ts';
import { collectDayEntryIds, resolveEntryId } from '../utils/food/entryIds.ts';
import {
  HERO_SLOT_FIELDS,
  assignHeroSlot,
  getHeroAvailability,
  readHeroSlots,
} from '../constants/appearance/heroAction.ts';
import {
  areCardHintsSeenEqual,
  isCardHintKey,
  normalizeCardHintsSeen,
} from '../constants/onboarding/cardHints.ts';
import {
  buildReplacementSession,
  createSessionId,
} from '../utils/sessions/sessionRecord.ts';
import { entriesOf } from '../utils/data/typedObject.ts';
import {
  surplusToDeficit,
  toSurplusKcal,
} from '../utils/calculations/energySign.ts';
import type { StoreApi } from 'zustand';
import type {
  BodyFatEntry,
  HeartRateEntry,
  StepEntry,
  WeightEntry,
} from '../types/measurements.ts';
import type { PhaseLog, PhaseLogV2, PhaseView } from '../types/phases.ts';
import type {
  DateKey,
  EntityId,
  SurplusKcal,
  Untrusted,
} from '../types/primitives.ts';
import type {
  CardioTypeCatalog,
  SessionDetails,
  SessionDraft,
  TrainingType,
  TrainingTypeCatalog,
} from '../types/sessions.ts';
import type { DailySnapshot } from '../types/snapshots.ts';
import type {
  EnergyMapActions,
  SessionActions,
  SessionByName,
} from '../types/store.ts';
import type { UserData } from '../types/userData.ts';
import type { StoredPhaseLogV2 } from '../utils/data/phaseLogV2.ts';
import type { HeroSlot } from '../constants/appearance/heroAction.ts';

/** `userData`, everything `deriveState` works out from it, and the actions. */
export type EnergyMapState = ReturnType<typeof deriveState> &
  EnergyMapActions & {
    userData: UserData;
    isLoaded: boolean;
    healthSyncConnected: boolean | null;
  };
type SetState = StoreApi<EnergyMapState>['setState'];
type GetState = StoreApi<EnergyMapState>['getState'];

interface PhaseViews {
  phases: PhaseView[];
  activePhaseId: EntityId | null;
}

interface CachedBurn {
  key: string;
  typesRef: object;
  value: number;
}

const HERO_SLOT_ENTRIES = entriesOf(HERO_SLOT_FIELDS);

const HERO_FIELD_TO_SLOT = new Map<string, HeroSlot>(
  HERO_SLOT_ENTRIES.map(([slot, field]) => [field, slot])
);

const SAVE_DEBOUNCE_MS = 1000;
// Orphaned detail records are cleared well after launch work has settled.
const DETAILS_PRUNE_DELAY_MS = 10000;
const TODAY_SNAPSHOT_FIELDS = new Set<string>([
  'age',
  'weight',
  'height',
  'gender',
  'bodyFatTrackingEnabled',
  'activityPresets',
  'activityMultipliers',
  'customActivityMultipliers',
  'stepPace',
  'customStepLengthCm',
  'smartTefEnabled',
  'smartTefQuickEstimatesTargetMode',
  'smartTefLiveCardTargetMode',
  'macroRecommendationSplit',
  'macroLocks',
  'adaptiveThermogenesisEnabled',
  'adaptiveThermogenesisSmartMode',
  'adaptiveThermogenesisSmoothingEnabled',
  'adaptiveThermogenesisSmoothingMethod',
  'adaptiveThermogenesisSmoothingWindowDays',
  'epocEnabled',
  'epocCarryoverHours',
  'customTdeeModifierEnabled',
  'customTdeeModifierPercent',
  'maxHeartRateCustom',
  'vo2MaxCustom',
]);

const refreshSessionDateSnapshots = (
  get: GetState,
  ...dates: unknown[]
): void => {
  const uniqueDates = Array.from(
    new Set(dates.map((date) => normalizeSessionDate(date)).filter(Boolean))
  );
  if (uniqueDates.length === 0) {
    return;
  }

  const todayKey = getTodayDateKey();
  const yesterdayKey = getPreviousDateKey(todayKey);
  const refreshed = new Set<DateKey>();

  uniqueDates.forEach((dateKey) => {
    get().upsertDailySnapshot(dateKey);
    refreshed.add(dateKey);
  });

  if (yesterdayKey && refreshed.has(yesterdayKey) && !refreshed.has(todayKey)) {
    get().upsertDailySnapshot(todayKey);
  }
};

const DEFAULT_TRAINING_TYPE_CATALOG: TrainingTypeCatalog =
  getDefaultEnergyMapData().trainingType ?? {};

/**
 * Resolve the active-phase calorie-delta override for a goal, mirroring the
 * rule `deriveState` uses for `goalDailyBalanceTarget`. Shared by
 * `calculateTargetForGoal` and the daily-snapshot builder so a phase's
 * delta seeds the snapshot's target-mode TEF exactly like the live display.
 */
const resolveGoalDeltaOverride = (
  storeState: EnergyMapState,
  goalKey: string | undefined
): SurplusKcal | null => {
  return goalKey === storeState.selectedGoal
    ? (storeState.userData?.phaseGoalCalorieDelta ?? null)
    : null;
};

const trainingTypesCache = new WeakMap<object, TrainingTypeCatalog>();
const cardioTypesCache = new WeakMap<object, CardioTypeCatalog>();
const weightEntriesSortCache = new WeakMap<object, WeightEntry[]>();
const bodyFatEntriesSortCache = new WeakMap<object, BodyFatEntry[]>();
const stepEntriesSortCache = new WeakMap<object, StepEntry[]>();

// Date-scoped session-burn caches for deriveState. `getTotal*BurnForDate`
// full-scans the sessions array and re-prices every matching session, which
// used to run on EVERY updateUserData — including profile-only writes like a
// theme or fontScale toggle that cannot affect burns. Keyed on the sessions
// array reference (replaced immutably by updateUserData — the same contract
// the persistence diff relies on), the resolved types reference, and the
// profile fields the burn formulas actually read (via
// normalizeCalculationProfile).
const EMPTY_SESSIONS: never[] = [];
const trainingBurnCache = new WeakMap<object, CachedBurn>();
const cardioBurnCache = new WeakMap<object, CachedBurn>();

// Burns also read heart-rate data (EPOC intensity via personal zones,
// HR-priced training, the VO2-max Keytel variant), and the cardio/training
// burns read EACH OTHER's sessions (observed max HR). Those are array
// references, so the string cache key carries a stable per-reference token.
const referenceTokens = new WeakMap<object, number>();
let nextReferenceToken = 1;
const EMPTY_REFERENCE = {};
const getReferenceToken = (value: unknown): number => {
  const ref = value && typeof value === 'object' ? value : EMPTY_REFERENCE;
  let token = referenceTokens.get(ref);
  if (!token) {
    token = nextReferenceToken;
    nextReferenceToken += 1;
    referenceTokens.set(ref, token);
  }
  return token;
};
const heartRateEntriesSortCache = new WeakMap<object, HeartRateEntry[]>();
const getCachedSortedHeartRateEntries = (
  entries: HeartRateEntry[] | null | undefined
): HeartRateEntry[] => {
  if (!Array.isArray(entries)) {
    return [];
  }
  const cached = heartRateEntriesSortCache.get(entries);
  if (cached) {
    return cached;
  }
  const sorted = sortHeartRateEntries(entries);
  heartRateEntriesSortCache.set(entries, sorted);
  return sorted;
};

/**
 * Dates whose snapshots a heart-rate change can move: a reading on D feeds the
 * as-of-date HR profile of every later day (resting baseline lookback, a VO2
 * max reading stays valid for months), so D .. today. Only EXISTING snapshots
 * are refreshed (see upsertDailySnapshots) — synced history must never seed a
 * day the user did not track — and unchanged rebuilds are skipped, so a
 * routine sync (yesterday + today) touches two days.
 */
const getHeartRateAffectedDateKeys = (
  changedDateKeys: DateKey[]
): DateKey[] => {
  if (!changedDateKeys.length) {
    return [];
  }
  const todayKey = getTodayDateKey();
  const start = [...changedDateKeys].sort()[0];
  if (start > todayKey) {
    return [];
  }
  const keys: DateKey[] = [];
  let key: DateKey | null = start;
  while (key && key <= todayKey) {
    keys.push(key);
    key = shiftDateKey(key, 1);
  }
  return keys;
};

const getCachedDateBurn = ({
  cache,
  sessions,
  cacheKey,
  typesRef,
  compute,
}: {
  cache: WeakMap<object, CachedBurn>;
  sessions: unknown;
  cacheKey: string;
  typesRef: object;
  compute: () => number;
}): number => {
  const sessionsRef = Array.isArray(sessions) ? sessions : EMPTY_SESSIONS;
  const cached = cache.get(sessionsRef);

  if (cached && cached.key === cacheKey && cached.typesRef === typesRef) {
    return cached.value;
  }

  const value = compute();
  cache.set(sessionsRef, { key: cacheKey, typesRef, value });
  return value;
};

const normalizeTrainingTypeCatalog = (
  trainingTypeCatalog: Record<string, Untrusted<TrainingType>>
): TrainingTypeCatalog =>
  Object.entries(trainingTypeCatalog).reduce<TrainingTypeCatalog>(
    (acc, [key, entry]) => {
      const numericCalories = Number(entry?.caloriesPerHour);
      acc[key] = {
        label: typeof entry?.label === 'string' ? entry.label : key,
        caloriesPerHour: Number.isFinite(numericCalories)
          ? Math.max(0, numericCalories)
          : 0,
      };
      return acc;
    },
    {}
  );

const DEFAULT_RESOLVED_TRAINING_TYPES = normalizeTrainingTypeCatalog(
  DEFAULT_TRAINING_TYPE_CATALOG
);

const resolveTrainingTypes = (userData: UserData): TrainingTypeCatalog => {
  const customTrainingTypeCatalog = userData?.trainingType;

  if (
    !customTrainingTypeCatalog ||
    typeof customTrainingTypeCatalog !== 'object'
  ) {
    return DEFAULT_RESOLVED_TRAINING_TYPES;
  }

  const cached = trainingTypesCache.get(customTrainingTypeCatalog);
  if (cached) {
    return cached;
  }

  const trainingTypeCatalog = {
    ...DEFAULT_TRAINING_TYPE_CATALOG,
    ...customTrainingTypeCatalog,
  };

  const resolved = normalizeTrainingTypeCatalog(trainingTypeCatalog);
  trainingTypesCache.set(customTrainingTypeCatalog, resolved);
  return resolved;
};

const resolveCardioTypes = (userData: UserData): CardioTypeCatalog => {
  const customCardioTypes = userData?.customCardioTypes;

  if (!customCardioTypes || typeof customCardioTypes !== 'object') {
    return baseCardioTypes;
  }

  const cached = cardioTypesCache.get(customCardioTypes);
  if (cached) {
    return cached;
  }

  const resolved = {
    ...baseCardioTypes,
    ...customCardioTypes,
  };

  cardioTypesCache.set(customCardioTypes, resolved);
  return resolved;
};

const sortStepEntries = (entries: StepEntry[]): StepEntry[] => {
  if (!Array.isArray(entries)) return [];
  return [...entries].sort((a, b) => a.date.localeCompare(b.date));
};

const getCachedSortedWeightEntries = (
  entries: WeightEntry[] | null | undefined
): WeightEntry[] => {
  if (!Array.isArray(entries)) {
    return [];
  }

  const cached = weightEntriesSortCache.get(entries);
  if (cached) {
    return cached;
  }

  const sorted = sortWeightEntries(entries);
  weightEntriesSortCache.set(entries, sorted);
  return sorted;
};

const getCachedSortedBodyFatEntries = (
  entries: BodyFatEntry[] | null | undefined
): BodyFatEntry[] => {
  if (!Array.isArray(entries)) {
    return [];
  }

  const cached = bodyFatEntriesSortCache.get(entries);
  if (cached) {
    return cached;
  }

  const sorted = sortBodyFatEntries(entries);
  bodyFatEntriesSortCache.set(entries, sorted);
  return sorted;
};

const getCachedSortedStepEntries = (
  entries: StepEntry[] | null | undefined
): StepEntry[] => {
  if (!Array.isArray(entries)) {
    return [];
  }

  const cached = stepEntriesSortCache.get(entries);
  if (cached) {
    return cached;
  }

  const sorted = sortStepEntries(entries);
  stepEntriesSortCache.set(entries, sorted);
  return sorted;
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

const getGoalDurationDays = (goalChangedAt: unknown): number => {
  const changedAt = Number(goalChangedAt);
  if (!Number.isFinite(changedAt) || changedAt <= 0) {
    return 0;
  }

  const now = Date.now();
  const elapsed = now - changedAt;
  if (!Number.isFinite(elapsed) || elapsed <= 0) {
    return 0;
  }

  return Math.floor(elapsed / MS_PER_DAY);
};

const normalizeSessionDate = (value: unknown): DateKey | null =>
  normalizeDateKey(value);

const phaseLogV2NormalizationCache = new WeakMap<object, PhaseLogV2>();
const phaseViewCache = new WeakMap<object, PhaseViews>();

const getCachedNormalizedPhaseLogV2 = (
  phaseLogV2: StoredPhaseLogV2 | null | undefined
): PhaseLogV2 => {
  if (!phaseLogV2 || typeof phaseLogV2 !== 'object') {
    return normalizePhaseLogV2State(phaseLogV2);
  }

  const cached = phaseLogV2NormalizationCache.get(phaseLogV2);
  if (cached) {
    return cached;
  }

  const normalized = normalizePhaseLogV2State(phaseLogV2);
  phaseLogV2NormalizationCache.set(phaseLogV2, normalized);

  if (normalized && typeof normalized === 'object') {
    phaseLogV2NormalizationCache.set(normalized, normalized);
  }

  return normalized;
};

/**
 * Every write (actions, hydration, import) passes through here, so the goal,
 * the calories and the protein always match the phase that runs today.
 */
const normalizePhaseStateForUserData = (userData: UserData): UserData => {
  const normalizedPhaseLogV2 = getCachedNormalizedPhaseLogV2(
    userData?.phaseLogV2
  );

  const withPhaseLog =
    userData?.phaseLogV2 === normalizedPhaseLogV2
      ? userData
      : { ...userData, phaseLogV2: normalizedPhaseLogV2 };

  return syncPhaseGoal(withPhaseLog, getTodayDateKey(), Date.now());
};

/**
 * After hydration / import: seed yesterday + today when missing, and rebuild
 * today outright when loading moved the goal (today follows the live goal).
 */
const seedSnapshotsAfterLoad = (
  get: GetState,
  { goalChanged }: { goalChanged: boolean }
): void => {
  const todayDateKey = getTodayDateKey();
  const previousDateKey = getPreviousDateKey(todayDateKey);
  if (previousDateKey) {
    get().upsertDailySnapshot(previousDateKey, { onlyIfMissing: true });
  }
  get().upsertDailySnapshot(
    todayDateKey,
    goalChanged || get().healthSyncConnected === false
      ? undefined
      : { onlyIfMissing: true }
  );
};

const buildPhaseViewFromV2 = (phaseLogV2: PhaseLogV2): PhaseViews => {
  const normalized = getCachedNormalizedPhaseLogV2(phaseLogV2);

  const cached = phaseViewCache.get(normalized);
  if (cached) {
    return cached;
  }

  const phases = normalized.phaseOrder
    .map((phaseId): PhaseView | null => {
      const phase = normalized.phasesById?.[phaseId];
      if (!phase) {
        return null;
      }

      const phaseLogIds = normalized.logIdsByPhaseId?.[phaseId] ?? [];
      const dailyLogs: PhaseView['dailyLogs'] = {};

      phaseLogIds.forEach((logId) => {
        const log = normalized.logsById?.[logId];
        if (!log) {
          return;
        }

        const completionStatus = deriveDailyLogStatus(log);
        dailyLogs[log.date] = {
          date: log.date,
          weightRef: log.links?.weightEntryId ?? '',
          bodyFatRef: log.links?.bodyFatEntryId ?? '',
          nutritionRef: log.links?.nutritionDayKey ?? '',
          stepRef: log.links?.stepEntryId ?? '',
          trainingSessionIds: Array.isArray(log.links?.trainingSessionIds)
            ? log.links.trainingSessionIds
            : [],
          notes: log.notes ?? '',
          completed: completionStatus === LOG_COMPLETION_STATUS.COMPLETE,
        };
      });

      return {
        id: phase.id,
        name: phase.name,
        startDate: phase.startDate,
        endDate: phase.endDate,
        goalType: phase.goalType,
        targetWeight: phase.targetWeight,
        targetBodyFat: phase.targetBodyFat,
        startingWeight: phase.startingWeight,
        status: phase.status === PHASE_STATUS.ACTIVE ? 'active' : 'completed',
        color: phase.color,
        dailyLogs,
        metrics: {
          totalDays: 0,
          activeDays: 0,
          avgCalories: 0,
          avgSteps: 0,
          weightChange: 0,
          avgWeeklyRate: 0,
        },
        createdAt: phase.createdAt,
      };
    })
    .filter(Boolean);

  const nextPhaseView = {
    phases,
    activePhaseId: normalized.activePhaseId,
  };

  phaseViewCache.set(normalized, nextPhaseView);
  return nextPhaseView;
};

const mapPhaseLogs = (
  rawPhaseLogV2: StoredPhaseLogV2,
  updater: (log: PhaseLog) => PhaseLog
): PhaseLogV2 => {
  const normalized = normalizePhaseLogV2State(rawPhaseLogV2);
  let hasChanges = false;
  const nextLogsById = { ...normalized.logsById };

  Object.entries(normalized.logsById).forEach(([logId, log]) => {
    const nextLog = updater(log);
    if (nextLog !== log) {
      hasChanges = true;
      nextLogsById[logId] = nextLog;
    }
  });

  if (!hasChanges) {
    return normalized;
  }

  return {
    ...normalized,
    logsById: nextLogsById,
  };
};

const clearWeightRefsForDate = (
  phaseLogV2: PhaseLogV2,
  dateKey: DateKey | null
): PhaseLogV2 => {
  if (!dateKey) {
    return normalizePhaseLogV2State(phaseLogV2);
  }

  return mapPhaseLogs(phaseLogV2, (log) => {
    if (log?.links?.weightEntryId !== dateKey) {
      return log;
    }

    return {
      ...log,
      links: {
        ...log.links,
        weightEntryId: null,
      },
      updatedAt: Date.now(),
    };
  });
};

const clearBodyFatRefsForDate = (
  phaseLogV2: PhaseLogV2,
  dateKey: DateKey | null
): PhaseLogV2 => {
  if (!dateKey) {
    return normalizePhaseLogV2State(phaseLogV2);
  }

  return mapPhaseLogs(phaseLogV2, (log) => {
    if (log?.links?.bodyFatEntryId !== dateKey) {
      return log;
    }

    return {
      ...log,
      links: {
        ...log.links,
        bodyFatEntryId: null,
      },
      updatedAt: Date.now(),
    };
  });
};

const syncNutritionRefsForDate = (
  phaseLogV2: PhaseLogV2,
  dateKey: DateKey,
  hasNutritionForDate: boolean
): PhaseLogV2 => {
  if (!dateKey) {
    return normalizePhaseLogV2State(phaseLogV2);
  }

  const targetRef = hasNutritionForDate ? dateKey : null;

  return mapPhaseLogs(phaseLogV2, (log) => {
    if (log.date !== dateKey) {
      return log;
    }

    if ((log?.links?.nutritionDayKey ?? null) === targetRef) {
      return log;
    }

    return {
      ...log,
      links: {
        ...log.links,
        nutritionDayKey: targetRef,
      },
      updatedAt: Date.now(),
    };
  });
};

const deriveState = (userData: UserData) => {
  const phaseLogV2 = getCachedNormalizedPhaseLogV2(userData?.phaseLogV2);
  const phaseView = buildPhaseViewFromV2(phaseLogV2);
  const activePhase =
    phaseView.activePhaseId != null
      ? (phaseLogV2.phasesById?.[phaseView.activePhaseId] ?? null)
      : null;
  const trainingTypes = resolveTrainingTypes(userData);
  const cardioTypes = resolveCardioTypes(userData);
  const todayDateKey = getTodayDateKey();
  const bmr = calculateBMR(userData);
  // Every input the burn formulas read beyond the sessions array itself:
  // profile scalars, body fat (net burn subtracts BMR; lifting scales with
  // lean mass), the HR settings, and the HR data + the OTHER session
  // array by reference (personal zones / observed max HR).
  const todayBurnProfileKey = `${todayDateKey}|${userData.weight}|${userData.age}|${userData.height}|${userData.gender}|${userData.bodyFatTrackingEnabled}|${userData.maxHeartRateCustom}|${userData.vo2MaxCustom}|${getReferenceToken(userData.bodyFatEntries)}|${getReferenceToken(userData.heartRateEntries)}|${getReferenceToken(userData.cardioSessions)}|${getReferenceToken(userData.trainingSessions)}`;
  const trainingCalories = getCachedDateBurn({
    cache: trainingBurnCache,
    sessions: userData.trainingSessions,
    cacheKey: todayBurnProfileKey,
    typesRef: trainingTypes,
    compute: () =>
      getTotalTrainingBurnForDate(userData, trainingTypes, todayDateKey),
  });
  const totalCardioBurn = getCachedDateBurn({
    cache: cardioBurnCache,
    sessions: userData.cardioSessions,
    cacheKey: todayBurnProfileKey,
    typesRef: cardioTypes,
    compute: () =>
      getTotalCardioBurnForDate(userData, cardioTypes, todayDateKey),
  });
  const weightEntries = getCachedSortedWeightEntries(userData.weightEntries);
  const bodyFatEntries = getCachedSortedBodyFatEntries(userData.bodyFatEntries);
  const stepEntries = getCachedSortedStepEntries(userData.stepEntries);
  const heartRateEntries = getCachedSortedHeartRateEntries(
    userData.heartRateEntries
  );
  const heartRateProfile = resolveHeartRateProfile(userData, todayDateKey);
  const stepGoal = userData.stepGoal ?? 10000;
  const selectedGoal = userData.selectedGoal ?? 'maintenance';
  const goalChangedAt = Number(userData.goalChangedAt) || Date.now();

  // Canonical daily goal balance target (positive = deficit) for analytics like
  // Rolling Energy Balance: the running phase's own change, else the goal's.
  const goalDailyBalanceTarget = surplusToDeficit(
    userData.phaseGoalCalorieDelta ?? resolveGoalCalorieDelta(selectedGoal)
  );

  return {
    trainingTypes,
    cardioTypes,
    bmr,
    trainingCalories,
    totalCardioBurn,
    trainingSessions: userData.trainingSessions ?? [],
    weightEntries,
    bodyFatEntries,
    stepEntries,
    heartRateEntries,
    heartRateProfile,
    stepGoal,
    selectedGoal,
    goalChangedAt,
    goalDailyBalanceTarget,
    goalDurationDays: getGoalDurationDays(goalChangedAt),
    customCardioTypes: userData.customCardioTypes ?? {},
    cardioFavourites: userData.cardioFavourites ?? [],
    trainingFavourites: userData.trainingFavourites ?? [],
    foodFavourites: userData.foodFavourites ?? [],
    recipes: userData.recipes ?? [],
    nutritionData: userData.nutritionData ?? {},
    pinnedFoods: userData.pinnedFoods ?? [],
    pinnedCalorieTargets: userData.pinnedCalorieTargets ?? [],
    pinnedCardioTypes: userData.pinnedCardioTypes ?? [],
    pinnedTrainingTypes: userData.pinnedTrainingTypes ?? [],
    cachedFoods: userData.cachedFoods ?? [],
    dailySnapshots: userData.dailySnapshots ?? {},
    phases: phaseView.phases,
    phaseLogV2,
    activePhaseId: phaseView.activePhaseId,
    activePhase,
    phasePlans: userData.phasePlans ?? [],
    isGoalSetByPhase: userData.phaseGoalCalorieDeltaSourcePhaseId != null,
    theme: userData.theme ?? 'dark',
  };
};

/** The phase-log links of many days at once, after an import or its undo. */
const syncImportedPhaseLinks = (
  userData: UserData,
  {
    foodDates,
    removedWeightDates = new Set(),
    removedBodyFatDates = new Set(),
  }: {
    foodDates: ReadonlySet<DateKey>;
    removedWeightDates?: ReadonlySet<string>;
    removedBodyFatDates?: ReadonlySet<string>;
  }
): UserData => {
  const phaseLogV2 = mapPhaseLogs(userData.phaseLogV2, (log) => {
    const links = { ...log.links };
    if (foodDates.has(log.date)) {
      links.nutritionDayKey = hasNutritionEntriesForDate(
        userData.nutritionData,
        log.date
      )
        ? log.date
        : null;
    }
    if (links.weightEntryId && removedWeightDates.has(links.weightEntryId)) {
      links.weightEntryId = null;
    }
    if (links.bodyFatEntryId && removedBodyFatDates.has(links.bodyFatEntryId)) {
      links.bodyFatEntryId = null;
    }
    const changed = entriesOf(links).some(
      ([key, value]) => (value ?? null) !== (log.links?.[key] ?? null)
    );
    return changed ? { ...log, links, updatedAt: Date.now() } : log;
  });
  return { ...userData, phaseLogV2 };
};

/**
 * Saves the result of `change` first and shows it only once it is stored, so a
 * failed write leaves the app as it was. `change` runs again on whatever the
 * data became meanwhile (a step sync, a logged meal).
 */
const commitWhenSaved = async <Result extends { userData: UserData }>(
  set: SetState,
  get: GetState,
  change: (state: EnergyMapState) => Result
): Promise<Result | null> => {
  const before = get();
  const first = change(before);
  if (!(await saveEnergyMapData(first.userData))) {
    // Part of it may be on disk.
    await saveEnergyMapData(get().userData);
    return null;
  }
  const result = get().userData === before.userData ? first : change(get());
  updateUserData(set, get, result.userData);
  return result;
};

const updateUserData = (
  set: SetState,
  get: GetState,
  updater: UserData | ((prev: UserData) => UserData)
): void => {
  set((state) => {
    const nextUserDataRaw =
      typeof updater === 'function' ? updater(state.userData) : updater;

    if (nextUserDataRaw === state.userData) {
      return state;
    }

    const nextUserData = normalizePhaseStateForUserData(nextUserDataRaw);

    if (nextUserData === state.userData) {
      return state;
    }

    return {
      userData: nextUserData,
      ...deriveState(nextUserData),
    };
  });
};

/** One change to the phases; today's record follows the plan at once. */
const writePhases = (
  set: SetState,
  get: GetState,
  change: (phases: PhasePlan[], today: DateKey) => PhasePlan[]
): void => {
  const today = getTodayDateKey();
  const before = get().userData;
  updateUserData(set, get, (prev) => {
    const phases = prev.phasePlans ?? [];
    const next = change(phases, today);
    return next === phases ? prev : { ...prev, phasePlans: next };
  });
  if (get().userData !== before) {
    get().upsertDailySnapshot(today);
  }
};

/**
 * `add…`, `update…` and `remove…` for one session list.
 *
 * `details` is the optional lazy record (laps, telemetry, route) of an
 * imported workout. It is written before the session that points at it, so a
 * session never claims details that were not saved; an interrupted save leaves
 * an orphan record that `pruneSessionDetails` removes. Without `details` the
 * session is written synchronously.
 *
 * The three casts below are for the compiler alone: it cannot match the pieces
 * of a generic session, or method names built from `name`, to their types.
 * `SessionActions` still checks every caller.
 */
const buildSessionActions = <Name extends keyof SessionByName>(
  set: SetState,
  get: GetState,
  {
    name,
    idPrefix,
    read,
    write,
  }: {
    name: Name;
    idPrefix: string;
    read: (userData: UserData) => SessionByName[Name][] | undefined;
    write: (userData: UserData, sessions: SessionByName[Name][]) => UserData;
  }
): SessionActions<Name> => {
  const findSession = (id: EntityId) =>
    read(get().userData)?.find((session) => session.id === id);
  const writeSessions = (
    change: (sessions: SessionByName[Name][]) => SessionByName[Name][]
  ): void =>
    updateUserData(set, get, (prev) => write(prev, change(read(prev) ?? [])));

  return {
    [`add${name}`]: async (
      session: SessionDraft<SessionByName[Name]>,
      details: SessionDetails | null = null
    ) => {
      const date = normalizeSessionDate(session?.date);
      if (!date) {
        return;
      }

      const id = createSessionId(idPrefix);
      const next = {
        ...session,
        date,
        id,
        createdAt: Date.now(),
      } as unknown as SessionByName[Name];
      delete next.hasDetails;
      if (details && (await saveSessionDetails(id, details))) {
        next.hasDetails = true;
      }
      writeSessions((sessions) => [...sessions, next]);
      refreshSessionDateSnapshots(get, date);
    },

    /** Replaces the whole session (see `buildReplacementSession`). */
    [`update${name}`]: async (
      id: EntityId,
      edited: SessionDraft<SessionByName[Name]>,
      details: SessionDetails | null = null
    ) => {
      const date = normalizeSessionDate(edited?.date);
      if (!findSession(id) || !date) {
        return;
      }

      const hasNewDetails =
        Boolean(details) && (await saveSessionDetails(id, details));
      const previous = findSession(id);
      if (!previous) {
        // Deleted while its details were being written.
        deleteSessionDetails(id);
        return;
      }
      const next = buildReplacementSession(previous, {
        ...edited,
        date,
      } as unknown as SessionByName[Name]);
      if (hasNewDetails) {
        next.hasDetails = true;
      }
      writeSessions((sessions) =>
        sessions.map((session) => (session.id === id ? next : session))
      );
      if (previous.hasDetails && !next.hasDetails) {
        deleteSessionDetails(id);
      }
      refreshSessionDateSnapshots(
        get,
        normalizeSessionDate(previous.date),
        date
      );
    },

    [`remove${name}`]: (id: EntityId) => {
      const previous = findSession(id);
      writeSessions((sessions) =>
        sessions.filter((session) => session.id !== id)
      );
      if (previous?.hasDetails) {
        deleteSessionDetails(id);
      }
      refreshSessionDateSnapshots(get, normalizeSessionDate(previous?.date));
    },
  } as unknown as SessionActions<Name>;
};

const togglePinnedValue = (
  values: string[] | null | undefined,
  nextValue: unknown
): string[] => {
  const normalizedValue = String(nextValue ?? '').trim();
  if (!normalizedValue) {
    return values ?? [];
  }

  const currentValues = Array.isArray(values) ? values : [];
  const isPinned = currentValues.includes(normalizedValue);

  return isPinned
    ? currentValues.filter((value) => value !== normalizedValue)
    : [...currentValues, normalizedValue];
};

export const useEnergyMapStore = createWithEqualityFn<
  EnergyMapState,
  [['zustand/subscribeWithSelector', never]]
>(
  subscribeWithSelector((set, get) => ({
    userData: getDefaultEnergyMapData(),
    isLoaded: false,
    healthSyncConnected: null,
    ...deriveState(getDefaultEnergyMapData()),

    initialize: async () => {
      if (get().isLoaded) {
        return;
      }
      const data = await loadEnergyMapData();
      const nextUserData = normalizePhaseStateForUserData(data);
      set({
        userData: nextUserData,
        ...deriveState(nextUserData),
        isLoaded: true,
      });

      seedSnapshotsAfterLoad(get, {
        goalChanged: nextUserData.selectedGoal !== data?.selectedGoal,
      });
    },

    /**
     * Replaces ALL data with an imported export (`parseFullExportText` has
     * already validated the document). Persists first and swaps memory only on
     * success, so a failed write leaves the app exactly as it was. Device-bound
     * fields (paired sensor, health-sync opt-in) keep this device's values.
     *
     * `sessionDetails` replaces every stored detail record, so an empty list (a
     * version 1 file) clears them. Leave it out only when `importedData` is
     * this device's own data (Developer tools), to keep the records.
     *
     * @returns whether the import was applied.
     */
    importUserData: async (importedData, sessionDetails) => {
      // A pending debounced save belongs to the state being replaced;
      // `replaceEnergyMapData` flushes that state itself before the swap.
      if (saveTimeoutId) {
        clearTimeout(saveTimeoutId);
        saveTimeoutId = null;
      }

      const currentData = get().userData;
      const persisted = await replaceEnergyMapData({
        currentData,
        importedData: applyDeviceBoundFields(importedData, currentData),
      });
      if (!persisted) {
        return false;
      }

      if (sessionDetails) {
        await replaceAllSessionDetails(
          keepDetailsOfSessions(sessionDetails, persisted)
        );
      }
      await clearImportBatches();

      const nextUserData = normalizePhaseStateForUserData(persisted);
      set({ userData: nextUserData, ...deriveState(nextUserData) });

      seedSnapshotsAfterLoad(get, {
        goalChanged: nextUserData.selectedGoal !== persisted?.selectedGoal,
      });
      return true;
    },

    applyImportBatch: async (write) => {
      const now = Date.now();
      const id = createSessionId('imp', now);
      const sessions = prepareSessions(write, now);
      const withDetails = [...sessions.cardio, ...sessions.training].filter(
        ({ details }) => details
      );
      for (const { record, details } of withDetails) {
        if (details && (await saveSessionDetails(record.id, details))) {
          record.hasDetails = true;
        }
      }

      const result = await commitWhenSaved(set, get, (state) => {
        const applied = applyImportWrite(state.userData, write, sessions, {
          id,
          now,
        });
        const linked = syncImportedPhaseLinks(applied.userData, {
          foodDates: new Set(write.food.map(({ date }) => date)),
        });
        const { dailySnapshots, previous } = rebuildPastSnapshots(
          linked,
          applied.days,
          {
            cardioTypes: state.cardioTypes,
            trainingTypes: state.trainingTypes,
            todayKey: getTodayDateKey(),
            now,
          }
        );
        return {
          userData: { ...linked, dailySnapshots },
          batch: { ...applied.batch, previousSnapshots: previous },
        };
      });
      if (!result) {
        withDetails.forEach(({ record }) => deleteSessionDetails(record.id));
        return null;
      }

      get().upsertDailySnapshot(getTodayDateKey());
      return {
        batch: result.batch,
        canUndo: await saveImportBatch(result.batch),
      };
    },

    undoImportBatch: async (batchId) => {
      const batch = await loadImportBatch(batchId);
      if (!batch) {
        return false;
      }
      const result = await commitWhenSaved(set, get, (state) => {
        const reverted = revertImportBatch(state.userData, batch);
        const linked = syncImportedPhaseLinks(reverted.userData, {
          foodDates: new Set(batch.food.map(({ date }) => date)),
          removedWeightDates: reverted.removedWeightDates,
          removedBodyFatDates: reverted.removedBodyFatDates,
        });
        return {
          ...reverted,
          userData: {
            ...linked,
            dailySnapshots: restoreSnapshots(linked, batch, reverted.days, {
              cardioTypes: state.cardioTypes,
              trainingTypes: state.trainingTypes,
              todayKey: getTodayDateKey(),
              now: Date.now(),
            }),
          },
        };
      });
      if (!result) {
        return false;
      }
      result.removedSessionIds.forEach(deleteSessionDetails);
      await deleteImportBatch(batchId);
      get().upsertDailySnapshot(getTodayDateKey());
      return true;
    },

    handleUserDataChange: (field, value) => {
      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        if (field === 'age') {
          return {
            ...prev,
            age: sanitizeAge(value, prev.age),
          };
        }

        if (field === 'height') {
          return {
            ...prev,
            height: sanitizeHeight(value, prev.height),
          };
        }

        // HR settings: out-of-range values clear the override (auto).
        if (field === 'maxHeartRateCustom') {
          const next = normalizeMaxHeartRate(value);
          return next === prev.maxHeartRateCustom
            ? prev
            : { ...prev, maxHeartRateCustom: next };
        }

        if (field === 'vo2MaxCustom') {
          const next = normalizeVo2Max(value);
          return next === prev.vo2MaxCustom
            ? prev
            : { ...prev, vo2MaxCustom: next };
        }

        if (field === 'stepPace') {
          const next = normalizeStepPace(value);
          return next === prev.stepPace ? prev : { ...prev, stepPace: next };
        }

        if (field === 'customStepLengthCm') {
          const next = normalizeCustomStepLengthCm(value);
          return next === prev.customStepLengthCm
            ? prev
            : { ...prev, customStepLengthCm: next };
        }

        // Home hero: the pill and the two tiles never show the same metric.
        // Picking a metric another slot already shows swaps the two; Body Fat
        // and Resting HR are refused while their tracking is off. The slots are
        // settled first so a stale stored pick can't be swapped into place.
        const heroSlot = HERO_FIELD_TO_SLOT.get(field);
        if (heroSlot) {
          const options = getHeroAvailability(prev);
          const current = readHeroSlots(prev, options);
          const next = assignHeroSlot(current, heroSlot, value, options);
          const unchanged = HERO_SLOT_ENTRIES.every(
            ([slot, slotField]) => prev[slotField] === next[slot]
          );
          if (unchanged) {
            return prev;
          }
          const updated = { ...prev };
          HERO_SLOT_ENTRIES.forEach(([slot, slotField]) => {
            updated[slotField] = next[slot];
          });
          return updated;
        }

        if (field === 'onTargetToleranceKcal') {
          const next = normalizeOnTargetTolerance(value);
          return next === prev.onTargetToleranceKcal
            ? prev
            : { ...prev, onTargetToleranceKcal: next };
        }

        if (field === 'cardHintsSeen') {
          const next = normalizeCardHintsSeen(value);
          return areCardHintsSeenEqual(prev.cardHintsSeen, next)
            ? prev
            : { ...prev, cardHintsSeen: next };
        }

        if (field === 'screenOrder') {
          const next = normalizeScreenOrder(value);
          return isSameScreenOrder(next, prev.screenOrder)
            ? prev
            : { ...prev, screenOrder: next };
        }

        if (field === 'activityHeroOrder') {
          const next = normalizeActivityHeroOrder(value);
          return isSameActivityHeroOrder(next, prev.activityHeroOrder)
            ? prev
            : { ...prev, activityHeroOrder: next };
        }

        if (field === 'homeSectionOrder') {
          const next = normalizeHomeSectionOrder(value);
          return isSameHomeSectionOrder(next, prev.homeSectionOrder)
            ? prev
            : { ...prev, homeSectionOrder: next };
        }

        if (field === 'unitPreferences') {
          return areUnitPreferencesEqual(value, prev.unitPreferences)
            ? prev
            : { ...prev, unitPreferences: normalizeUnitPreferences(value) };
        }

        if (field === 'customTdeeModifierEnabled') {
          const next = Boolean(value);
          return next === Boolean(prev.customTdeeModifierEnabled)
            ? prev
            : { ...prev, customTdeeModifierEnabled: next };
        }

        if (field === 'customTdeeModifierPercent') {
          const next = clampCustomTdeeModifierPercent(value);
          return next ===
            clampCustomTdeeModifierPercent(prev.customTdeeModifierPercent)
            ? prev
            : { ...prev, customTdeeModifierPercent: next };
        }

        if (field === 'confirmCalorieTargetSwitch') {
          const next = Boolean(value);
          return next === (prev.confirmCalorieTargetSwitch !== false)
            ? prev
            : { ...prev, confirmCalorieTargetSwitch: next };
        }

        return { ...prev, [field]: value };
      });

      // Keep today's snapshot in sync whenever a profile, activity, TEF, AT,
      // EPOC, HR, step-burn, or custom-TDEE setting changes, without touching
      // past days.
      if (
        get().userData !== previousUserData &&
        (TODAY_SNAPSHOT_FIELDS.has(field) ||
          (field === 'stepGoal' && get().healthSyncConnected === false))
      ) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    setSelectedGoal: (goalKey, changedAt = Date.now()) => {
      const today = getTodayDateKey();
      const inForce = findPhaseInForce(get().userData, today);
      if (inForce) {
        const { id, closing } = inForce.phase;
        // A running phase would set its own goal again on this very write. One
        // that closed today hands the rest of the day over.
        if (closing) {
          get().changePhase(id, (phase, now) => ({
            ...phase,
            closing: {
              ...closing,
              lastDay: addDays(today, -1),
              nextGoal: goalKey,
            },
            updatedAt: now,
          }));
        }
        return;
      }

      updateUserData(set, get, (prev) => {
        if (goalKey === prev.selectedGoal) {
          return prev;
        }

        return {
          ...prev,
          selectedGoal: goalKey,
          goalChangedAt: Number.isFinite(Number(changedAt))
            ? Math.round(Number(changedAt))
            : Date.now(),
          // A new goal is a new nudge context: a dismissed goal-state nudge
          // must not carry over and hide a nudge that applies to the new goal.
          dismissedGoalNudge: null,
        };
      });

      // Keep today's daily snapshot goal metadata in sync on an actual switch:
      // snapshots are the per-day goal history the Crude AT pressure
      // accumulator evaluates, so a same-day toggle must be reflected now
      // rather than waiting for app-resume/day-rollover refinalization.
      if (get().userData.selectedGoal === goalKey) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    setFoodSearchDefaultEntry: (nextEntry) => {
      const normalizedEntry = String(nextEntry ?? '')
        .trim()
        .toLowerCase();

      updateUserData(set, get, (prev) => {
        if (
          !normalizedEntry ||
          prev.foodSearchDefaultEntry === normalizedEntry
        ) {
          return prev;
        }

        return {
          ...prev,
          foodSearchDefaultEntry: normalizedEntry,
        };
      });
    },

    addStepRange: (newStepRange) => {
      const trimmed = String(newStepRange ?? '').trim();
      if (!trimmed) return;
      const previousRanges = get().userData.stepRanges;
      updateUserData(set, get, (prev) => {
        if (prev.stepRanges.includes(trimmed)) {
          return prev;
        }
        const nextRanges = [...prev.stepRanges, trimmed].sort(
          compareStepRanges
        );
        return { ...prev, stepRanges: nextRanges };
      });

      if (
        get().healthSyncConnected === false &&
        get().userData.stepRanges !== previousRanges
      ) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    removeStepRange: (stepRange) => {
      const removedPinId = `step_range:${stepRange}`;
      const previousRanges = get().userData.stepRanges;
      updateUserData(set, get, (prev) => {
        const nextRanges = prev.stepRanges.filter(
          (range) => range !== stepRange
        );
        const currentPins = Array.isArray(prev.pinnedCalorieTargets)
          ? prev.pinnedCalorieTargets
          : [];
        const nextPins = currentPins.filter((id) => id !== removedPinId);
        const currentSelection = normalizeCalorieTargetSelection(
          prev.calorieTargetSelection
        );
        const nextStepRange =
          nextRanges.length > 0 &&
          !nextRanges.includes(currentSelection.stepRange)
            ? resolveClosestStepRange(nextRanges, currentSelection.stepRange)
            : currentSelection.stepRange;
        const nextSelection =
          nextStepRange && nextStepRange !== currentSelection.stepRange
            ? { ...currentSelection, stepRange: nextStepRange }
            : prev.calorieTargetSelection;
        return {
          ...prev,
          stepRanges: nextRanges,
          pinnedCalorieTargets:
            nextPins.length === currentPins.length ? currentPins : nextPins,
          calorieTargetSelection: nextSelection,
        };
      });

      if (
        get().healthSyncConnected === false &&
        get().userData.stepRanges !== previousRanges
      ) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    setStepRanges: (nextRanges) => {
      const normalized = sortAndDedupeStepRanges(nextRanges);
      const previousRanges = get().userData.stepRanges;
      const previousSelection = get().userData.calorieTargetSelection;
      updateUserData(set, get, (prev) => {
        const current = Array.isArray(prev.stepRanges) ? prev.stepRanges : [];
        const allowedRangeSet = new Set(normalized);
        const currentPins = Array.isArray(prev.pinnedCalorieTargets)
          ? prev.pinnedCalorieTargets
          : [];
        const nextPins = currentPins.filter(
          (id) =>
            !String(id).startsWith('step_range:') ||
            allowedRangeSet.has(String(id).slice('step_range:'.length))
        );
        const currentSelection = normalizeCalorieTargetSelection(
          prev.calorieTargetSelection
        );
        const remappedStepRange =
          normalized.length > 0 &&
          !allowedRangeSet.has(currentSelection.stepRange)
            ? resolveClosestStepRange(normalized, currentSelection.stepRange)
            : currentSelection.stepRange;
        const changedStepRange =
          remappedStepRange && remappedStepRange !== currentSelection.stepRange
            ? remappedStepRange
            : null;
        const rangesUnchanged =
          current.length === normalized.length &&
          current.every((range, index) => range === normalized[index]);
        const pinsUnchanged = nextPins.length === currentPins.length;
        if (rangesUnchanged && pinsUnchanged && !changedStepRange) {
          return prev;
        }
        return {
          ...prev,
          stepRanges: normalized,
          pinnedCalorieTargets: pinsUnchanged ? currentPins : nextPins,
          calorieTargetSelection: changedStepRange
            ? { ...currentSelection, stepRange: changedStepRange }
            : prev.calorieTargetSelection,
        };
      });

      if (
        get().healthSyncConnected === false &&
        (get().userData.stepRanges !== previousRanges ||
          get().userData.calorieTargetSelection !== previousSelection)
      ) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    setCalorieTargetSelection: (selection) => {
      const previousSelection = get().userData.calorieTargetSelection;
      updateUserData(set, get, (prev) => {
        const current = normalizeCalorieTargetSelection(
          prev.calorieTargetSelection
        );
        const next = normalizeCalorieTargetSelection(selection, current);
        if (
          current.type === next.type &&
          current.stepRange === next.stepRange &&
          current.averageWindow === next.averageWindow
        ) {
          return prev;
        }
        return {
          ...prev,
          calorieTargetSelection: next,
        };
      });

      if (
        get().healthSyncConnected === false &&
        get().userData.calorieTargetSelection !== previousSelection
      ) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    ...buildSessionActions(set, get, {
      name: 'CardioSession',
      idPrefix: 'crd',
      read: (userData) => userData.cardioSessions,
      write: (userData, cardioSessions) => ({ ...userData, cardioSessions }),
    }),
    ...buildSessionActions(set, get, {
      name: 'TrainingSession',
      idPrefix: 'trn',
      read: (userData) => userData.trainingSessions,
      write: (userData, trainingSessions) => ({
        ...userData,
        trainingSessions,
      }),
    }),

    addCardioFavourite: (session) => {
      updateUserData(set, get, (prev) => ({
        ...prev,
        cardioFavourites: [
          ...(prev.cardioFavourites ?? []),
          {
            ...session,
            id: Date.now(),
          },
        ],
      }));
    },

    addTrainingFavourite: (session) => {
      updateUserData(set, get, (prev) => ({
        ...prev,
        trainingFavourites: [
          ...(prev.trainingFavourites ?? []),
          {
            ...session,
            id: Date.now(),
          },
        ],
      }));
    },

    removeCardioFavourite: (id) => {
      updateUserData(set, get, (prev) => ({
        ...prev,
        cardioFavourites: (prev.cardioFavourites ?? []).filter(
          (session) => session.id !== id
        ),
      }));
    },

    removeTrainingFavourite: (id) => {
      updateUserData(set, get, (prev) => ({
        ...prev,
        trainingFavourites: (prev.trainingFavourites ?? []).filter(
          (session) => session.id !== id
        ),
      }));
    },

    updateTrainingType: (key, { name, calories }) => {
      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        const numericCalories = Number(calories);
        const normalizedCalories = Number.isFinite(numericCalories)
          ? Math.max(0, numericCalories)
          : 0;
        const nextOverrides = {
          ...(prev.trainingType ?? {}),
          [key]: {
            label: name,
            caloriesPerHour: normalizedCalories,
          },
        };

        return {
          ...prev,
          trainingType: nextOverrides,
        };
      });

      if (get().userData !== previousUserData) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    addCustomCardioType: ({ label, met }) => {
      const fallbackLabel = 'Custom Cardio';
      const sanitizedLabel = String(label ?? '').trim() || fallbackLabel;
      const parseMet = (value: unknown, fallback: number): number => {
        const numeric = Number(value);
        if (!Number.isFinite(numeric) || numeric <= 0) {
          return fallback;
        }
        return Math.round(numeric * 10) / 10;
      };
      const nextMet = {
        light: parseMet(met?.light, 3),
        moderate: parseMet(met?.moderate, 5),
        vigorous: parseMet(met?.vigorous, 7),
      };
      const key = `custom_cardio_${Date.now()}_${Math.round(Math.random() * 1000)}`;

      updateUserData(set, get, (prev) => ({
        ...prev,
        customCardioTypes: {
          ...(prev.customCardioTypes ?? {}),
          [key]: {
            label: sanitizedLabel,
            met: nextMet,
          },
        },
      }));

      return key;
    },

    removeCustomCardioType: (key) => {
      if (!key) return;
      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        const nextCustom = { ...(prev.customCardioTypes ?? {}) };
        if (!nextCustom[key]) {
          return prev;
        }
        delete nextCustom[key];

        const fallbackType = 'treadmill_walk';
        const nextSessions = prev.cardioSessions.map((session) =>
          session.type === key ? { ...session, type: fallbackType } : session
        );

        return {
          ...prev,
          customCardioTypes: nextCustom,
          cardioSessions: nextSessions,
        };
      });

      if (get().userData !== previousUserData) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    removeTrainingType: (key) => {
      if (!key) return;
      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        const nextOverrides = { ...(prev.trainingType ?? {}) };
        if (!Object.prototype.hasOwnProperty.call(nextOverrides, key)) {
          return prev;
        }
        delete nextOverrides[key];

        const fallbackType = 'trainingtype_1';
        const nextSessions = (prev.trainingSessions ?? []).map((session) =>
          session.type === key ? { ...session, type: fallbackType } : session
        );

        return {
          ...prev,
          trainingType: nextOverrides,
          trainingSessions: nextSessions,
        };
      });

      if (get().userData !== previousUserData) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    calculateBreakdown: (steps, isTrainingDay, options = {}) => {
      const { userData, bmr, cardioTypes, trainingTypes } = get();
      return calculateCalorieBreakdown({
        steps,
        stepMetrics: options?.stepMetrics,
        isTrainingDay,
        userData,
        bmr,
        cardioTypes,
        trainingTypes,
        tefContext: options?.tefContext,
        adaptiveThermogenesisContext: options?.adaptiveThermogenesisContext,
        customTdeeModifierContext: options?.customTdeeModifierContext,
        dateKey: options?.dateKey,
      });
    },

    calculateTargetForGoal: (steps, isTrainingDay, goalKey, options = {}) => {
      const storeState = get();
      const { userData, bmr, cardioTypes, trainingTypes } = storeState;
      const goalDeltaOverride = resolveGoalDeltaOverride(storeState, goalKey);

      // Shared with the daily-snapshot builder (see calculateGoalSeededBreakdown)
      // so the recorded snapshot TDEE and the live target breakdown cannot drift.
      const breakdown = calculateGoalSeededBreakdown({
        steps,
        stepMetrics: options?.stepMetrics,
        isTrainingDay,
        userData,
        bmr,
        cardioTypes,
        trainingTypes,
        tefContext: options?.tefContext,
        adaptiveThermogenesisContext: options?.adaptiveThermogenesisContext,
        customTdeeModifierContext: options?.customTdeeModifierContext,
        dateKey: options?.dateKey,
        goalKey,
        goalDeltaOverride,
      });

      const targetCalories = calculateGoalCalories(
        breakdown.total,
        goalKey,
        goalDeltaOverride
      );
      return {
        breakdown,
        targetCalories,
        difference: targetCalories - breakdown.total,
      };
    },

    calculateCardioSessionCalories: (session) => {
      const { userData, cardioTypes } = get();
      return calculateCardioCalories(session, userData, cardioTypes);
    },

    calculateTrainingSessionCalories: (session) => {
      const { userData, trainingTypes } = get();
      return calculateTrainingSessionCalories(session, userData, trainingTypes);
    },

    upsertDailySnapshot: (dateKey, options = {}) => {
      const normalizedDate = normalizeDateKey(dateKey);
      if (!normalizedDate) {
        return null;
      }

      const storeState = get();
      const { userData, bmr, cardioTypes, trainingTypes } = storeState;
      const existingSnapshot = userData.dailySnapshots?.[normalizedDate];

      if (options.onlyIfMissing && existingSnapshot) {
        return existingSnapshot;
      }

      const goalKey = userData?.selectedGoal;
      let nextSnapshot = null;
      try {
        nextSnapshot = buildDailySnapshot({
          dateKey: normalizedDate,
          userData,
          bmr,
          cardioTypes,
          trainingTypes,
          existingSnapshot,
          goalKey,
          goalDeltaOverride: resolveGoalDeltaOverride(storeState, goalKey),
          healthSyncConnected: storeState.healthSyncConnected,
        });
      } catch (error) {
        // A snapshot-build failure must never break the store's subscription
        // chain: the debounced save and the day-turnover rollover both run
        // through this action. Surface the error and keep the existing
        // snapshot so the app stays usable.
        console.error('Failed to build daily snapshot', {
          dateKey: normalizedDate,
          error,
        });
      }

      if (!nextSnapshot) {
        return existingSnapshot ?? null;
      }

      if (areDailySnapshotsEquivalent(existingSnapshot, nextSnapshot)) {
        return existingSnapshot ?? nextSnapshot;
      }

      updateUserData(set, get, (prev) => ({
        ...prev,
        dailySnapshots: {
          ...(prev.dailySnapshots ?? {}),
          [normalizedDate]: nextSnapshot,
        },
      }));

      return nextSnapshot;
    },

    saveWeightEntry: ({ date, weight }, originalDate) => {
      const normalizedDate = normalizeDateKey(date);
      const sanitizedWeight = clampWeight(weight);
      const normalizedOriginal = normalizeDateKey(originalDate);

      if (!normalizedDate || sanitizedWeight == null) {
        return;
      }

      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        const existingEntries = Array.isArray(prev.weightEntries)
          ? prev.weightEntries
          : [];

        const filtered = existingEntries.filter((entry) => {
          if (!entry || typeof entry !== 'object') {
            return false;
          }
          const entryDate = normalizeDateKey(entry.date);
          if (!entryDate) {
            return false;
          }
          if (entryDate === normalizedDate) {
            return false;
          }
          if (normalizedOriginal && entryDate === normalizedOriginal) {
            return false;
          }
          return true;
        });

        const nextEntries = sortWeightEntries([
          ...filtered,
          { date: normalizedDate, weight: sanitizedWeight },
        ]);

        const latestWeight = nextEntries.length
          ? nextEntries[nextEntries.length - 1].weight
          : prev.weight;

        return {
          ...prev,
          weight: latestWeight ?? prev.weight,
          weightEntries: nextEntries,
        };
      });

      if (get().userData !== previousUserData) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    deleteWeightEntry: (date) => {
      const normalizedDate = normalizeDateKey(date);
      if (!normalizedDate) {
        return;
      }

      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        const existingEntries = Array.isArray(prev.weightEntries)
          ? prev.weightEntries
          : [];
        const filtered = existingEntries.filter(
          (entry) => normalizeDateKey(entry?.date) !== normalizedDate
        );

        if (filtered.length === existingEntries.length) {
          return prev;
        }

        const nextEntries = sortWeightEntries(filtered);
        if (nextEntries.length === 0) {
          return prev;
        }
        const latestWeight = nextEntries.length
          ? nextEntries[nextEntries.length - 1].weight
          : prev.weight;

        const nextUserData = {
          ...prev,
          weight: nextEntries.length ? latestWeight : prev.weight,
          weightEntries: nextEntries,
          phaseLogV2: clearWeightRefsForDate(prev.phaseLogV2, normalizedDate),
        };
        return nextUserData;
      });

      if (get().userData !== previousUserData) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    saveBodyFatEntry: ({ date, bodyFat }, originalDate) => {
      const normalizedDate = normalizeDateKey(date);
      const sanitizedBodyFat = clampBodyFat(bodyFat);
      const normalizedOriginal = normalizeDateKey(originalDate);

      if (!normalizedDate || sanitizedBodyFat == null) {
        return;
      }

      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        const existingEntries = Array.isArray(prev.bodyFatEntries)
          ? prev.bodyFatEntries
          : [];

        const filtered = existingEntries.filter((entry) => {
          if (!entry || typeof entry !== 'object') {
            return false;
          }
          const entryDate = normalizeDateKey(entry.date);
          if (!entryDate) {
            return false;
          }
          if (entryDate === normalizedDate) {
            return false;
          }
          if (normalizedOriginal && entryDate === normalizedOriginal) {
            return false;
          }
          return true;
        });

        const nextEntries = sortBodyFatEntries([
          ...filtered,
          { date: normalizedDate, bodyFat: sanitizedBodyFat },
        ]);

        return {
          ...prev,
          bodyFatEntries: nextEntries,
        };
      });

      if (get().userData !== previousUserData) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    deleteBodyFatEntry: (date) => {
      const normalizedDate = normalizeDateKey(date);
      if (!normalizedDate) {
        return;
      }

      const previousUserData = get().userData;
      updateUserData(set, get, (prev) => {
        const existingEntries = Array.isArray(prev.bodyFatEntries)
          ? prev.bodyFatEntries
          : [];
        const filtered = existingEntries.filter(
          (entry) => normalizeDateKey(entry?.date) !== normalizedDate
        );

        if (filtered.length === existingEntries.length) {
          return prev;
        }

        const nextEntries = sortBodyFatEntries(filtered);
        if (nextEntries.length === 0) {
          return prev;
        }

        const nextUserData = {
          ...prev,
          bodyFatEntries: nextEntries,
          phaseLogV2: clearBodyFatRefsForDate(prev.phaseLogV2, normalizedDate),
        };
        return nextUserData;
      });

      if (get().userData !== previousUserData) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    saveStepEntry: ({
      date,
      steps,
      source = 'healthConnect',
      distanceMeters,
      flightsClimbed,
    }) => {
      const normalizedDate = normalizeDateKey(date);
      const sanitizedSteps =
        Number.isFinite(steps) && steps >= 0 ? Math.round(steps) : 0;

      if (!normalizedDate) {
        return;
      }

      const sanitizedDistance = normalizeSyncedDistanceMeters(distanceMeters);
      const sanitizedFlights = normalizeFlightsClimbed(flightsClimbed);

      const nextEntry: StepEntry = {
        date: normalizedDate,
        steps: sanitizedSteps,
        source,
      };
      if (sanitizedDistance != null) {
        nextEntry.distanceMeters = sanitizedDistance;
      }
      if (sanitizedFlights != null && sanitizedFlights > 0) {
        nextEntry.flightsClimbed = sanitizedFlights;
      }

      let changed = false;
      updateUserData(set, get, (prev) => {
        const existingEntries = Array.isArray(prev.stepEntries)
          ? prev.stepEntries
          : [];

        const existingForDate = existingEntries.find(
          (entry) => normalizeDateKey(entry?.date) === normalizedDate
        );
        if (
          existingForDate &&
          existingForDate.steps === nextEntry.steps &&
          existingForDate.source === nextEntry.source &&
          (existingForDate.distanceMeters ?? null) ===
            (nextEntry.distanceMeters ?? null) &&
          (existingForDate.flightsClimbed ?? null) ===
            (nextEntry.flightsClimbed ?? null)
        ) {
          return prev;
        }

        changed = true;
        // Remove any existing entry for the same date
        const filtered = existingEntries.filter(
          (entry) => normalizeDateKey(entry?.date) !== normalizedDate
        );

        const nextEntries = sortStepEntries([...filtered, nextEntry]);

        return {
          ...prev,
          stepEntries: nextEntries,
        };
      });

      if (changed) {
        get().upsertDailySnapshot(normalizedDate);
        const todayKey = getTodayDateKey();
        if (
          normalizedDate !== todayKey &&
          get().healthSyncConnected === false
        ) {
          get().upsertDailySnapshot(todayKey);
        }
      }
    },

    setStepGoal: (goal) => {
      const sanitizedGoal =
        Number.isFinite(goal) && goal >= 0 ? Math.round(goal) : 10000;
      const previousGoal = get().userData.stepGoal;

      updateUserData(set, get, (prev) => ({
        ...prev,
        stepGoal: sanitizedGoal,
      }));

      if (
        get().healthSyncConnected === false &&
        get().userData.stepGoal !== previousGoal
      ) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    setHealthSyncConnected: (connected) => {
      const next = typeof connected === 'boolean' ? connected : null;
      if (get().healthSyncConnected === next) {
        return;
      }
      set({ healthSyncConnected: next });
      if (get().isLoaded) {
        get().upsertDailySnapshot(getTodayDateKey());
      }
    },

    markSwipeHintSeen: () => {
      updateUserData(set, get, (prev) => {
        if (prev.hasSeenSwipeHint === true) {
          return prev;
        }
        return { ...prev, hasSeenSwipeHint: true };
      });
    },

    markMacroHintSeen: () => {
      updateUserData(set, get, (prev) => {
        if (prev.hasSeenMacroHint === true) {
          return prev;
        }
        return { ...prev, hasSeenMacroHint: true };
      });
    },

    markPinHintSeen: () => {
      updateUserData(set, get, (prev) => {
        if (prev.hasSeenPinHint === true) {
          return prev;
        }
        return { ...prev, hasSeenPinHint: true };
      });
    },

    markTypePinHintSeen: () => {
      updateUserData(set, get, (prev) => {
        if (prev.hasSeenTypePinHint === true) {
          return prev;
        }
        return { ...prev, hasSeenTypePinHint: true };
      });
    },

    markCalorieMapPinHintSeen: () => {
      updateUserData(set, get, (prev) => {
        if (prev.hasSeenCalorieMapPinHint === true) {
          return prev;
        }
        return { ...prev, hasSeenCalorieMapPinHint: true };
      });
    },

    markCardHintSeen: (hintKey) => {
      if (!isCardHintKey(hintKey)) {
        return;
      }
      updateUserData(set, get, (prev) => {
        const seen = normalizeCardHintsSeen(prev.cardHintsSeen);
        if (seen[hintKey] === true) {
          return prev;
        }
        return {
          ...prev,
          cardHintsSeen: { ...seen, [hintKey]: true },
        };
      });
    },

    dismissGoalNudge: (kind) => {
      const normalized = normalizeDismissedGoalNudge(kind);
      if (!normalized) {
        return;
      }
      updateUserData(set, get, (prev) => {
        if (prev.dismissedGoalNudge === normalized) {
          return prev;
        }
        return { ...prev, dismissedGoalNudge: normalized };
      });
    },

    clearGoalNudgeDismissal: () => {
      updateUserData(set, get, (prev) => {
        if (prev.dismissedGoalNudge == null) {
          return prev;
        }
        return { ...prev, dismissedGoalNudge: null };
      });
    },

    setDayNote: (dateKey, text) => {
      const note = text.trim().slice(0, MAX_NOTES_LENGTH);
      updateUserData(set, get, (prev) => {
        if (note === (prev.dayNotes?.[dateKey]?.text ?? '')) {
          return prev;
        }
        const dayNotes = { ...prev.dayNotes };
        if (note) {
          dayNotes[dateKey] = { text: note, updatedAt: Date.now() };
        } else {
          delete dayNotes[dateKey];
        }
        return { ...prev, dayNotes };
      });
    },

    setDailyNeatOverride: (dateKey, overrideOrNull) => {
      const normalizedDate = normalizeDateKey(dateKey);
      if (!normalizedDate) {
        return;
      }

      updateUserData(set, get, (prev) => {
        const nextOverrides = { ...(prev.dailyNeatOverrides ?? {}) };

        if (overrideOrNull == null) {
          if (!nextOverrides[normalizedDate]) {
            return prev;
          }
          delete nextOverrides[normalizedDate];
        } else {
          const numericMultiplier = Number(overrideOrNull?.multiplier);
          if (!Number.isFinite(numericMultiplier)) {
            return prev;
          }

          const rawPresetKey = String(overrideOrNull?.presetKey ?? '').trim();
          const rawLabel = String(overrideOrNull?.label ?? '').trim();

          nextOverrides[normalizedDate] = {
            multiplier: clampCustomActivityMultiplier(numericMultiplier),
            presetKey: rawPresetKey.length > 0 ? rawPresetKey : null,
            label: rawLabel.length > 0 ? rawLabel : null,
            updatedAt: Date.now(),
          };
        }

        return {
          ...prev,
          dailyNeatOverrides: nextOverrides,
        };
      });

      get().upsertDailySnapshot(normalizedDate);
    },

    /**
     * Rebuilds several snapshots in ONE store write (a 30-90 day health
     * backfill would otherwise cost one set() + deriveState per day).
     * `onlyIfExisting: true` refreshes days that already have a snapshot and
     * never seeds new ones: a seeded day the user did not track would carry
     * intake 0 and poison Rolling Energy Balance / smart AT.
     */
    upsertDailySnapshots: (dateKeys, options = {}) => {
      const storeState = get();
      const { userData, bmr, cardioTypes, trainingTypes } = storeState;
      const goalKey = userData?.selectedGoal;
      const goalDeltaOverride = resolveGoalDeltaOverride(storeState, goalKey);
      const updates: Record<DateKey, DailySnapshot> = {};

      Array.from(new Set(Array.isArray(dateKeys) ? dateKeys : []))
        .map((dateKey) => normalizeDateKey(dateKey))
        .filter(Boolean)
        .forEach((normalizedDate) => {
          const existingSnapshot = userData.dailySnapshots?.[normalizedDate];
          if (options.onlyIfExisting && !existingSnapshot) {
            return;
          }
          let nextSnapshot = null;
          try {
            nextSnapshot = buildDailySnapshot({
              dateKey: normalizedDate,
              userData,
              bmr,
              cardioTypes,
              trainingTypes,
              existingSnapshot,
              goalKey,
              goalDeltaOverride,
              healthSyncConnected: storeState.healthSyncConnected,
            });
          } catch (error) {
            console.error('Failed to build daily snapshot', {
              dateKey: normalizedDate,
              error,
            });
          }
          if (
            nextSnapshot &&
            !areDailySnapshotsEquivalent(existingSnapshot, nextSnapshot)
          ) {
            updates[normalizedDate] = nextSnapshot;
          }
        });

      if (!Object.keys(updates).length) {
        return;
      }

      updateUserData(set, get, (prev) => ({
        ...prev,
        dailySnapshots: { ...(prev.dailySnapshots ?? {}), ...updates },
      }));
    },

    /**
     * Merges synced daily heart-rate readings (field-level; a manual resting
     * HR is never overwritten) and refreshes the existing snapshots they can
     * move. Returns the dates whose entries changed.
     */
    saveHeartRateEntries: (incomingEntries) => {
      if (!Array.isArray(incomingEntries) || !incomingEntries.length) {
        return [];
      }

      const changedDates: DateKey[] = [];
      updateUserData(set, get, (prev) => {
        const byDate = new Map(
          (Array.isArray(prev.heartRateEntries)
            ? prev.heartRateEntries
            : []
          ).flatMap((entry): [DateKey, HeartRateEntry][] => {
            const date = normalizeDateKey(entry?.date);
            return date ? [[date, entry]] : [];
          })
        );
        const now = Date.now();
        incomingEntries.forEach((incoming) => {
          const date = normalizeDateKey(incoming?.date);
          if (!date) {
            return;
          }
          const existing = byDate.get(date) ?? null;
          const merged = mergeSyncedHeartRateEntry(
            existing,
            { ...incoming, date },
            now
          );
          if (merged && merged !== existing) {
            byDate.set(date, merged);
            changedDates.push(date);
          }
        });

        if (!changedDates.length) {
          return prev;
        }
        return {
          ...prev,
          heartRateEntries: sortHeartRateEntries(Array.from(byDate.values())),
        };
      });

      if (changedDates.length) {
        get().upsertDailySnapshots(getHeartRateAffectedDateKeys(changedDates), {
          onlyIfExisting: true,
        });
      }
      return changedDates;
    },

    /** Sets (bpm) or clears (null) the manual morning resting HR for a date. */
    setManualRestingHeartRate: (dateKey, bpmOrNull) => {
      const normalizedDate = normalizeDateKey(dateKey);
      if (!normalizedDate) {
        return;
      }

      let changed = false;
      updateUserData(set, get, (prev) => {
        const entries = Array.isArray(prev.heartRateEntries)
          ? prev.heartRateEntries
          : [];
        const existing =
          entries.find(
            (entry) => normalizeDateKey(entry?.date) === normalizedDate
          ) ?? null;
        const next = applyManualRestingHeartRate(
          existing,
          normalizedDate,
          bpmOrNull
        );
        if (next === existing) {
          return prev;
        }
        changed = true;
        const others = entries.filter(
          (entry) => normalizeDateKey(entry?.date) !== normalizedDate
        );
        return {
          ...prev,
          heartRateEntries: sortHeartRateEntries(
            next ? [...others, next] : others
          ),
        };
      });

      if (!changed) {
        return;
      }
      get().upsertDailySnapshots(
        getHeartRateAffectedDateKeys([normalizedDate]),
        { onlyIfExisting: true }
      );
      if (normalizedDate === getTodayDateKey()) {
        get().upsertDailySnapshot(normalizedDate);
      }
    },

    startPhase: (draft) => {
      const id = `phase-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = Date.now();
      writePhases(set, get, (phases) => {
        // One phase at a time: the next one waits for this one's review.
        const waits = phases.some(
          ({ closing, startDate }) => closing === null && startDate !== null
        );
        return [
          ...phases,
          {
            ...draft,
            id,
            startDate: waits ? null : draft.startDate,
            breaks: [],
            checkIns: [],
            closing: null,
            createdAt: now,
            updatedAt: now,
          },
        ];
      });
      return id;
    },

    changePhase: (phaseId, change) => {
      writePhases(set, get, (phases) => {
        const next = phases.map((phase) =>
          phase.id === phaseId ? change(phase, Date.now()) : phase
        );
        return next.some((phase, index) => phase !== phases[index])
          ? next
          : phases;
      });
    },

    endPhase: (phaseId, { nextGoal, startNext = false } = {}) => {
      const now = Date.now();
      const { onTargetToleranceKcal } = get().userData;
      writePhases(set, get, (phases, today) => {
        const { weightEntries, dailySnapshots } = get();
        const phase = phases.find(({ id }) => id === phaseId);
        if (!phase || phase.closing || phase.startDate === null) {
          return phases;
        }
        const closed = closePhase(
          phase,
          { weightEntries, dailySnapshots, tolerance: onTargetToleranceKcal },
          today,
          now,
          nextGoal
        );
        const waiting = startNext
          ? phases.find(
              (entry) => entry.startDate === null && entry.closing === null
            )
          : undefined;
        const weight = trendWeightOn(phase, weightEntries, today);
        return phases.map((entry) => {
          if (entry === phase) {
            return closed;
          }
          return entry === waiting
            ? startQueuedPhase(
                entry,
                nextPhaseStart(closed, today),
                weight,
                now
              )
            : entry;
        });
      });
    },

    removePhase: (phaseId) => {
      writePhases(set, get, (phases) => {
        const next = phases.filter(({ id }) => id !== phaseId);
        return next.length === phases.length ? phases : next;
      });
    },

    createPhase: (phaseData) => {
      const { weightEntries, bodyFatEntries, userData } = get();
      const latestEntry = weightEntries.length
        ? weightEntries[weightEntries.length - 1]
        : null;
      const startingWeight = latestEntry?.weight ?? userData.weight;
      const latestBodyFatEntry = bodyFatEntries.length
        ? bodyFatEntries[bodyFatEntries.length - 1]
        : null;
      const startingBodyFat = Number(latestBodyFatEntry?.bodyFat);
      const creationMode =
        phaseData?.creationMode === 'target' ? 'target' : 'goal';
      // An empty target arrives as null, and `Number(null)` is 0.
      const targetWeight =
        Number(phaseData?.targetWeight) > 0
          ? Number(phaseData.targetWeight)
          : null;
      const targetBodyFat =
        Number(phaseData?.targetBodyFat) > 0
          ? Number(phaseData.targetBodyFat)
          : null;
      const targetPayload =
        creationMode === 'target'
          ? deriveTargetCreationModePayload({
              startDate: phaseData?.startDate,
              endDate: phaseData?.endDate,
              startWeightKg: startingWeight,
              targetWeightKg: targetWeight,
              startBodyFatPercent: Number.isFinite(startingBodyFat)
                ? startingBodyFat
                : null,
              targetBodyFatPercent: targetBodyFat,
            })
          : null;

      if (creationMode === 'target' && !targetPayload) {
        return null;
      }

      const targetMetric =
        targetPayload?.targetMetric ??
        (targetWeight != null && targetBodyFat != null
          ? 'weight_and_body_fat'
          : targetWeight != null
            ? 'weight'
            : targetBodyFat != null
              ? 'bodyFat'
              : null);

      const newPhase = {
        id: Date.now(),
        name: phaseData.name || 'New Phase',
        startDate: phaseData.startDate,
        endDate: phaseData.endDate || null,
        // A target phase's goal is the goal of the delta stored below
        // (`resolveGoalForDailyDelta`; phase normalization re-derives it from
        // the plan too), so the goal it selects (see
        // `syncSelectedGoalToActivePhase`) can never contradict that delta.
        goalType:
          (creationMode === 'target'
            ? targetPayload?.recommendedGoalType
            : null) ||
          phaseData.goalType ||
          'maintenance',
        creationMode,
        targetMetric,
        targetDateRequired: creationMode === 'target',
        targetAggressivenessBand:
          targetPayload?.smartCaloriePlan?.aggressivenessBand ?? null,
        targetWeight,
        targetBodyFat,
        smartCaloriePlan: targetPayload?.smartCaloriePlan ?? null,
        startingWeight,
        status: PHASE_STATUS.ACTIVE,
        color: phaseData.color || 'bg-accent-blue',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      updateUserData(set, get, (prev) => {
        const phaseLogV2 = normalizePhaseLogV2State(prev.phaseLogV2);
        const nextPhaseGoalDelta = Number(
          targetPayload?.smartCaloriePlan?.requiredDailyDeltaCalories
        );
        const shouldSetPhaseGoalDelta =
          creationMode === 'target' && Number.isFinite(nextPhaseGoalDelta);

        return {
          ...prev,
          phaseGoalCalorieDelta: shouldSetPhaseGoalDelta
            ? toSurplusKcal(Math.round(nextPhaseGoalDelta))
            : null,
          phaseGoalCalorieDeltaSourcePhaseId: shouldSetPhaseGoalDelta
            ? newPhase.id
            : null,
          phaseLogV2: normalizePhaseLogV2State({
            ...phaseLogV2,
            phasesById: {
              ...phaseLogV2.phasesById,
              [newPhase.id]: newPhase,
            },
            phaseOrder: [...phaseLogV2.phaseOrder, newPhase.id],
            logIdsByPhaseId: {
              ...phaseLogV2.logIdsByPhaseId,
              [newPhase.id]: [],
            },
            logIdByPhaseDate: {
              ...phaseLogV2.logIdByPhaseDate,
              [newPhase.id]: {},
            },
            activePhaseId: newPhase.id,
          }),
        };
      });

      // A phase starting/ending/changing moves the goal lock and its smart
      // delta, i.e. today's `goalTarget`; keep today's snapshot in step (the
      // same refresh `setSelectedGoal` does). Past days keep their record.
      get().upsertDailySnapshot(getTodayDateKey());

      return newPhase.id;
    },

    updatePhase: (phaseId, updates) => {
      if (phaseId == null) {
        return;
      }

      updateUserData(set, get, (prev) => {
        const phaseLogV2 = normalizePhaseLogV2State(prev.phaseLogV2);
        const existingPhase = phaseLogV2.phasesById[phaseId];
        if (!existingPhase) {
          return prev;
        }

        const requestedStatus =
          updates?.status === 'active'
            ? PHASE_STATUS.ACTIVE
            : updates?.status === 'completed'
              ? PHASE_STATUS.COMPLETED
              : existingPhase.status;

        const nextActivePhaseId =
          requestedStatus === PHASE_STATUS.ACTIVE
            ? phaseId
            : phaseLogV2.activePhaseId === phaseId
              ? null
              : phaseLogV2.activePhaseId;

        return {
          ...prev,
          phaseLogV2: normalizePhaseLogV2State({
            ...phaseLogV2,
            phasesById: {
              ...phaseLogV2.phasesById,
              [phaseId]: {
                ...existingPhase,
                ...updates,
                status: requestedStatus,
                updatedAt: Date.now(),
              },
            },
            activePhaseId: nextActivePhaseId,
          }),
        };
      });

      // A phase starting/ending/changing moves the goal lock and its smart
      // delta, i.e. today's `goalTarget`; keep today's snapshot in step (the
      // same refresh `setSelectedGoal` does). Past days keep their record.
      get().upsertDailySnapshot(getTodayDateKey());
    },

    deletePhase: (phaseId) => {
      if (phaseId == null) {
        return;
      }

      updateUserData(set, get, (prev) => {
        const phaseLogV2 = normalizePhaseLogV2State(prev.phaseLogV2);
        if (!phaseLogV2.phasesById[phaseId]) {
          return prev;
        }

        const nextPhasesById = { ...phaseLogV2.phasesById };
        const nextLogsById = { ...phaseLogV2.logsById };
        const nextLogIdsByPhaseId = { ...phaseLogV2.logIdsByPhaseId };
        const nextLogIdByPhaseDate = { ...phaseLogV2.logIdByPhaseDate };

        (nextLogIdsByPhaseId[phaseId] ?? []).forEach((logId) => {
          delete nextLogsById[logId];
        });

        delete nextPhasesById[phaseId];
        delete nextLogIdsByPhaseId[phaseId];
        delete nextLogIdByPhaseDate[phaseId];

        return {
          ...prev,
          phaseLogV2: normalizePhaseLogV2State({
            ...phaseLogV2,
            phasesById: nextPhasesById,
            phaseOrder: phaseLogV2.phaseOrder.filter((id) => id !== phaseId),
            logsById: nextLogsById,
            logIdsByPhaseId: nextLogIdsByPhaseId,
            logIdByPhaseDate: nextLogIdByPhaseDate,
            activePhaseId:
              phaseLogV2.activePhaseId === phaseId
                ? null
                : phaseLogV2.activePhaseId,
          }),
        };
      });

      // A phase starting/ending/changing moves the goal lock and its smart
      // delta, i.e. today's `goalTarget`; keep today's snapshot in step (the
      // same refresh `setSelectedGoal` does). Past days keep their record.
      get().upsertDailySnapshot(getTodayDateKey());
    },

    archivePhase: (phaseId) => {
      get().updatePhase(phaseId, { status: 'completed' });
    },

    setActivePhase: (phaseId) => {
      updateUserData(set, get, (prev) => {
        const phaseLogV2 = normalizePhaseLogV2State(prev.phaseLogV2);

        if (phaseId == null) {
          const nextPhasesById = Object.fromEntries(
            Object.entries(phaseLogV2.phasesById).map(([id, phase]) => [
              id,
              phase.status === PHASE_STATUS.ACTIVE
                ? {
                    ...phase,
                    status: PHASE_STATUS.COMPLETED,
                    endDate: phase.endDate || getTodayDateKey(),
                    updatedAt: Date.now(),
                  }
                : phase,
            ])
          );

          return {
            ...prev,
            phaseLogV2: normalizePhaseLogV2State({
              ...phaseLogV2,
              phasesById: nextPhasesById,
              activePhaseId: null,
            }),
          };
        }

        if (!phaseLogV2.phasesById[phaseId]) {
          return prev;
        }

        return {
          ...prev,
          phaseLogV2: normalizePhaseLogV2State({
            ...phaseLogV2,
            activePhaseId: phaseId,
          }),
        };
      });

      // A phase starting/ending/changing moves the goal lock and its smart
      // delta, i.e. today's `goalTarget`; keep today's snapshot in step (the
      // same refresh `setSelectedGoal` does). Past days keep their record.
      get().upsertDailySnapshot(getTodayDateKey());
    },

    addDailyLog: (phaseId, date, logData) => {
      if (!phaseId || !date) {
        return;
      }

      updateUserData(set, get, (prev) => {
        return {
          ...prev,
          phaseLogV2: upsertPhaseLogV2DailyLog(
            prev.phaseLogV2,
            phaseId,
            date,
            logData
          ),
        };
      });
    },

    updateDailyLog: (phaseId, date, updates) => {
      if (!phaseId || !date) {
        return;
      }

      updateUserData(set, get, (prev) => {
        return {
          ...prev,
          phaseLogV2: upsertPhaseLogV2DailyLog(
            prev.phaseLogV2,
            phaseId,
            date,
            updates
          ),
        };
      });
    },

    deleteDailyLog: (phaseId, date) => {
      if (!phaseId || !date) {
        return;
      }

      updateUserData(set, get, (prev) => {
        return {
          ...prev,
          phaseLogV2: removePhaseLogV2DailyLog(prev.phaseLogV2, phaseId, date),
        };
      });
    },

    addFoodEntry: (date, mealType, entry) => {
      if (!date || !mealType || !entry) {
        return;
      }

      updateUserData(set, get, (prev) => {
        const dateData = prev.nutritionData[date] || {};
        const mealEntries = Array.isArray(dateData[mealType])
          ? dateData[mealType]
          : [];

        // Logging surfaces number entries from counters that restart on every
        // mount, so uniqueness within the day is settled here.
        const entryId = resolveEntryId(entry.id, collectDayEntryIds(dateData));
        const nextEntry =
          entryId === entry.id ? entry : { ...entry, id: entryId };

        const nextNutritionData = {
          ...prev.nutritionData,
          [date]: {
            ...dateData,
            [mealType]: [...mealEntries, nextEntry],
          },
        };

        return {
          ...prev,
          nutritionData: nextNutritionData,
          phaseLogV2: syncNutritionRefsForDate(prev.phaseLogV2, date, true),
        };
      });

      const normalizedDate = normalizeDateKey(date);
      if (normalizedDate) {
        get().upsertDailySnapshot(normalizedDate);
      }
    },

    updateFoodEntry: (date, mealType, updatedEntry) => {
      if (!date || !mealType || !updatedEntry) {
        return;
      }

      updateUserData(set, get, (prev) => {
        const dateData = prev.nutritionData[date] || {};
        const mealEntries = Array.isArray(dateData[mealType])
          ? dateData[mealType]
          : [];

        const nextNutritionData = {
          ...prev.nutritionData,
          [date]: {
            ...dateData,
            [mealType]: mealEntries.map((entry) =>
              entry.id === updatedEntry.id ? updatedEntry : entry
            ),
          },
        };

        return {
          ...prev,
          nutritionData: nextNutritionData,
          phaseLogV2: syncNutritionRefsForDate(prev.phaseLogV2, date, true),
        };
      });

      const normalizedDate = normalizeDateKey(date);
      if (normalizedDate) {
        get().upsertDailySnapshot(normalizedDate);
      }
    },

    deleteFoodEntry: (date, mealType, entryId) => {
      if (!date || !mealType || entryId == null) {
        return;
      }

      updateUserData(set, get, (prev) => {
        const dateData = prev.nutritionData[date] || {};
        const mealEntries = Array.isArray(dateData[mealType])
          ? dateData[mealType]
          : [];

        const nextNutritionData = {
          ...prev.nutritionData,
          [date]: {
            ...dateData,
            [mealType]: mealEntries.filter((entry) => entry.id !== entryId),
          },
        };

        const hasNutritionForDate = hasNutritionEntriesForDate(
          nextNutritionData,
          date
        );

        return {
          ...prev,
          nutritionData: nextNutritionData,
          phaseLogV2: syncNutritionRefsForDate(
            prev.phaseLogV2,
            date,
            hasNutritionForDate
          ),
        };
      });

      const normalizedDate = normalizeDateKey(date);
      if (normalizedDate) {
        get().upsertDailySnapshot(normalizedDate);
      }
    },

    deleteMeal: (date, mealType) => {
      if (!date || !mealType) {
        return;
      }

      updateUserData(set, get, (prev) => {
        const dateData = prev.nutritionData[date] || {};
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { [mealType]: _, ...remainingMeals } = dateData;

        const nextNutritionData = {
          ...prev.nutritionData,
          [date]: remainingMeals,
        };

        const hasNutritionForDate = hasNutritionEntriesForDate(
          nextNutritionData,
          date
        );

        return {
          ...prev,
          nutritionData: nextNutritionData,
          phaseLogV2: syncNutritionRefsForDate(
            prev.phaseLogV2,
            date,
            hasNutritionForDate
          ),
        };
      });

      const normalizedDate = normalizeDateKey(date);
      if (normalizedDate) {
        get().upsertDailySnapshot(normalizedDate);
      }
    },

    togglePinnedFood: (foodId) => {
      if (!foodId) return;

      updateUserData(set, get, (prev) => {
        return {
          ...prev,
          pinnedFoods: togglePinnedValue(prev.pinnedFoods, foodId),
        };
      });
    },

    togglePinnedCalorieTarget: (targetId) => {
      if (!targetId) return;

      updateUserData(set, get, (prev) => ({
        ...prev,
        pinnedCalorieTargets: togglePinnedValue(
          prev.pinnedCalorieTargets,
          targetId
        ),
      }));
    },

    togglePinnedCardioType: (typeKey) => {
      if (!typeKey) return;

      updateUserData(set, get, (prev) => ({
        ...prev,
        pinnedCardioTypes: togglePinnedValue(prev.pinnedCardioTypes, typeKey),
      }));
    },

    togglePinnedTrainingType: (typeKey) => {
      if (!typeKey) return;

      updateUserData(set, get, (prev) => ({
        ...prev,
        pinnedTrainingTypes: togglePinnedValue(
          prev.pinnedTrainingTypes,
          typeKey
        ),
      }));
    },

    addFoodFavourite: (foodFavourite) => {
      if (!foodFavourite) return;

      updateUserData(set, get, (prev) => ({
        ...prev,
        foodFavourites: [
          ...(prev.foodFavourites ?? []),
          {
            ...foodFavourite,
            id: Date.now(),
          },
        ],
      }));
    },

    removeFoodFavourite: (id) => {
      if (id == null) return;

      updateUserData(set, get, (prev) => ({
        ...prev,
        foodFavourites: (prev.foodFavourites ?? []).filter(
          (fav) => fav.id !== id
        ),
      }));
    },

    updateFoodFavourite: (id, updates) => {
      if (id == null) return;

      updateUserData(set, get, (prev) => ({
        ...prev,
        foodFavourites: (prev.foodFavourites ?? []).map((fav) =>
          fav.id === id ? { ...fav, ...updates, id: fav.id } : fav
        ),
      }));
    },

    // Recipes: user-built foods (ingredients + yield). Per-100g values and the
    // "1 serving" portion are derived (`buildRecipeFood`), so only the recipe
    // itself is stored. Logged entries are denormalised snapshots, so editing
    // or deleting a recipe never rewrites history. All three return whether
    // the change was applied.
    addRecipe: (recipe) => {
      const normalized = normalizeRecipe(recipe);
      if (!normalized) return false;

      const now = Date.now();
      updateUserData(set, get, (prev) => ({
        ...prev,
        recipes: [
          ...(prev.recipes ?? []).filter((item) => item.id !== normalized.id),
          {
            ...normalized,
            createdAt: normalized.createdAt ?? now,
            updatedAt: now,
          },
        ],
      }));
      return true;
    },

    updateRecipe: (id, updates) => {
      if (!id || !updates || typeof updates !== 'object') return false;

      const existing = (get().userData.recipes ?? []).find(
        (item) => item.id === id
      );
      if (!existing) return false;

      // Re-normalise the merged recipe so an edit can never store an invalid
      // one; the id and creation time are not editable.
      const next = normalizeRecipe({
        ...existing,
        ...updates,
        id,
        createdAt: existing.createdAt,
        updatedAt: Date.now(),
      });
      if (!next) return false;

      updateUserData(set, get, (prev) => ({
        ...prev,
        recipes: (prev.recipes ?? []).map((item) =>
          item.id === id ? next : item
        ),
      }));
      return true;
    },

    removeRecipe: (id) => {
      if (!id) return false;
      if (!(get().userData.recipes ?? []).some((item) => item.id === id)) {
        return false;
      }

      updateUserData(set, get, (prev) => ({
        ...prev,
        recipes: (prev.recipes ?? []).filter((item) => item.id !== id),
      }));
      return true;
    },

    updateCachedFoods: (newCachedFoods) => {
      updateUserData(set, get, (prev) => ({
        ...prev,
        cachedFoods: newCachedFoods,
      }));
    },
  }))
);

/**
 * Midnight day-turnover snapshot maintenance: rebuilds (finalizes) the
 * previous day's snapshot — required so EPOC carryover and other
 * cross-midnight effects are reflected — and seeds the current day when
 * missing. Hardened with try/catch so a build failure can never break the
 * store subscription/save chain, and safe to call repeatedly (idempotent via
 * the snapshot equivalence check).
 */
export const runDayTurnoverSnapshots = (
  previousDateKey: string | null,
  todayDateKey: string
): void => {
  const storeState = useEnergyMapStore.getState();
  if (!storeState.isLoaded) {
    return;
  }

  try {
    if (previousDateKey) {
      storeState.upsertDailySnapshot(previousDateKey);
    }
    // The new day may start, pause or end a phase; seed it under that goal.
    updateUserData(
      useEnergyMapStore.setState,
      useEnergyMapStore.getState,
      (prev) => syncPhaseGoal(prev, getTodayDateKey(), Date.now())
    );
    storeState.upsertDailySnapshot(todayDateKey, { onlyIfMissing: true });
  } catch (error) {
    console.error('Failed day-turnover snapshot update', error);
  }
};

/**
 * Native app-resume catch-up: finalizes the last observed day (which may now
 * be yesterday after a midnight turnover while the app was backgrounded) and
 * seeds today. Marks the observed day as current so the debounced-save
 * subscriber does not repeat the same rollover.
 */
export const runResumeDayTurnoverCatchUp = (): boolean => {
  const storeState = useEnergyMapStore.getState();
  if (!storeState.isLoaded) {
    return false;
  }

  const todayDateKey = getTodayDateKey();
  const previousDateKey =
    lastObservedDateKey && lastObservedDateKey !== todayDateKey
      ? lastObservedDateKey
      : getPreviousDateKey(todayDateKey);

  runDayTurnoverSnapshots(previousDateKey, todayDateKey);
  lastObservedDateKey = todayDateKey;
  return true;
};

let hasSetup = false;
let saveTimeoutId: ReturnType<typeof setTimeout> | null = null;
let lastObservedDateKey: DateKey = getTodayDateKey();

export const setupEnergyMapStore = (): void => {
  if (hasSetup) {
    return;
  }

  hasSetup = true;
  lastObservedDateKey = getTodayDateKey();

  const appStartedAt = Date.now();
  useEnergyMapStore
    .getState()
    .initialize()
    .then(() => {
      if (didHistoryLoad()) {
        setTimeout(() => {
          pruneSessionDetails({
            getSessionIds: () =>
              getSessionIds(useEnergyMapStore.getState().userData),
            appStartedAt,
          });
        }, DETAILS_PRUNE_DELAY_MS);
      }
    });

  useEnergyMapStore.subscribe(
    (state) => state.userData,
    (userData) => {
      const storeState = useEnergyMapStore.getState();
      if (!storeState.isLoaded) {
        return;
      }

      const todayDateKey = getTodayDateKey();
      if (todayDateKey !== lastObservedDateKey) {
        const previousDateKey = lastObservedDateKey;
        // Mark before deferring: the deferred upserts below synchronously
        // re-fire this subscriber, so the marker must already be current or
        // the rollover would re-enter on every nested invocation.
        lastObservedDateKey = todayDateKey;
        // Defer out of the subscriber: upsertDailySnapshot performs
        // synchronous nested state updates, which must never run while
        // zustand is notifying listeners (re-entrant set inside a listener
        // wedged the UI at the midnight turnover).
        setTimeout(() => {
          runDayTurnoverSnapshots(previousDateKey, todayDateKey);
        }, 0);
      }

      if (saveTimeoutId) {
        clearTimeout(saveTimeoutId);
      }

      saveTimeoutId = setTimeout(async () => {
        try {
          await saveEnergyMapData(userData);
        } catch (error) {
          console.error('Failed deferred energy map save', error);
        }
      }, SAVE_DEBOUNCE_MS);
    }
  );
};
