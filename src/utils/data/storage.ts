import { Preferences } from '@capacitor/preferences';
import {
  clampCustomActivityMultiplier,
  DEFAULT_ACTIVITY_MULTIPLIERS,
} from '../../constants/activity/activityPresets.ts';
import {
  DEFAULT_STEP_PACE,
  normalizeCustomStepLengthCm,
  normalizeFlightsClimbed,
  normalizeStepPace,
  normalizeSyncedDistanceMeters,
} from '../../constants/activity/stepBurn.ts';
import { cardioTypes as baseCardioTypes } from '../../constants/cardio/cardioTypes.ts';
import {
  DEFAULT_FONT_SCALE_KEY,
  DEFAULT_UI_DENSITY_KEY,
  normalizeFontScaleKey,
  normalizeUiDensityKey,
} from '../../constants/appearance/uiScale.ts';
import {
  DEFAULT_MOTION_PREFERENCE_KEY,
  normalizeMotionPreferenceKey,
} from '../../constants/appearance/motion.ts';
import {
  DEFAULT_BACKDROP_STYLE_KEY,
  normalizeBackdropStyleKey,
} from '../../constants/appearance/backdrop.ts';
import {
  DEFAULT_HOME_HERO_STYLE_KEY,
  normalizeHomeHeroStyleKey,
} from '../../constants/appearance/homeHeroStyle.ts';
import {
  DEFAULT_HERO_ACTION_METRIC,
  DEFAULT_HERO_TILE_LEFT_METRIC,
  DEFAULT_HERO_TILE_RIGHT_METRIC,
  readHeroSlots,
} from '../../constants/appearance/heroAction.ts';
import { normalizeCardHintsSeen } from '../../constants/onboarding/cardHints.ts';
import {
  DEFAULT_ON_TARGET_TOLERANCE_KCAL,
  normalizeOnTargetTolerance,
} from '../../constants/goals/onTarget.ts';
import { isGoalKey } from '../../constants/goals/goalDefinitions.ts';
import {
  DEFAULT_UNIT_PREFERENCES,
  normalizeUnitPreferences,
} from '../../constants/units/units.ts';
import {
  DEFAULT_SCREEN_ORDER,
  normalizeScreenOrder,
} from '../../constants/navigation/screens.ts';
import {
  DEFAULT_ACTIVITY_HERO_ORDER,
  normalizeActivityHeroOrder,
} from '../../constants/activity/activityHeroes.ts';
import {
  DEFAULT_HOME_SECTION_ORDER,
  normalizeHomeSectionOrder,
} from '../../constants/appearance/homeSections.ts';
import {
  deleteHistoryDocumentsFromDexie,
  loadAllHistoryDocuments,
  saveHistoryToDexie,
  saveHistoryDocumentsToDexie,
} from './historyDatabase.ts';
import { sortWeightEntries } from '../measurements/weight.ts';
import { clampBodyFat, sortBodyFatEntries } from '../measurements/bodyFat.ts';
import {
  normalizeHeartRateEntry,
  sortHeartRateEntries,
} from '../measurements/heartRate.ts';
import {
  isHeartRateTrackingEnabled,
  normalizeMaxHeartRate,
  normalizeVo2Max,
} from '../../constants/health/heartRate.ts';
import {
  DEFAULT_CALENDAR_VIEW_TAB,
  normalizeCalendarViewTab,
} from '../visuals/calendarList.ts';
import { sanitizeAge, sanitizeHeight } from '../measurements/profile.ts';
import {
  DEFAULT_CALORIE_TARGET_SELECTION,
  STEP_SOURCES,
  isStepBasedCardioType,
  normalizeCalorieTargetSelection,
} from '../calculations/steps.ts';
import {
  getTimeOfDayFromEpochMs,
  normalizeTimeOfDay,
} from '../formatting/time.ts';
import {
  createDefaultPhaseLogV2State,
  normalizePhaseLogV2State,
} from './phaseLogV2.ts';
import { normalizePhasePlans } from '../phases/phaseRecords.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import {
  DEFAULT_MACRO_RECOMMENDATION_SPLIT,
  EMPTY_MACRO_LOCKS,
  MACRO_KEYS,
  normalizeMacroLocks,
  normalizeMacroRecommendationSplit,
} from '../calculations/macroRecommendations.ts';
import {
  NUTRIENT_KEYS,
  normalizeNutrientValue,
} from '../../constants/nutrients/nutrients.ts';
import {
  createDefaultNotificationSettings,
  normalizeNotificationSettings,
} from '../../constants/notifications/notificationConfig.ts';
import {
  getSessionActiveSeconds,
  resolveSessionTiming,
  upgradeLegacySession,
} from '../sessions/sessionTiming.ts';
import { normalizeRecipes } from '../food/recipe.ts';
import { repairDayEntryIds } from '../food/entryIds.ts';
import {
  clampCustomTdeeModifierPercent,
  DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
} from '../calculations/customTdeeModifier.ts';
import { normalizeDismissedGoalNudge } from '../calculations/goalPlanCard.ts';
import { normalizeDateKey } from './dateKeys.ts';
import { toDeficitKcal, toSurplusKcal } from '../calculations/energySign.ts';
import { isRecord, keysOf, entriesOf, recordOf } from './typedObject.ts';
import type { DayMeals, FoodItem, NutritionData } from '../../types/food.ts';
import type {
  BodyFatEntry,
  HeartRateEntry,
  StepEntry,
  WeightEntry,
} from '../../types/measurements.ts';
import type {
  GoalKey,
  Phase,
  PhaseLog,
  PhaseLogV2,
} from '../../types/phases.ts';
import type {
  DateKey,
  DayType,
  EntityId,
  Untrusted,
} from '../../types/primitives.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  SessionDraft,
  SessionTiming,
  TrainingSession,
  TrainingType,
  TrainingTypeCatalog,
} from '../../types/sessions.ts';
import type { DailySnapshot, DailySnapshots } from '../../types/snapshots.ts';
import type {
  DailyNeatOverride,
  DayNote,
  HeartRateSensor,
  HistoryData,
  SmoothingMethod,
  UserData,
} from '../../types/userData.ts';
import type { HistoryDocument } from './historyDatabase.ts';

/**
 * A stored or imported profile and history. Typed as the current shape, but
 * any field may be missing, outdated or corrupt until `mergeWithDefaults`.
 */
export type StoredUserData = Partial<UserData> & {
  aiChatRagRolloutOverride?: unknown;
  aiChatRagRolloutPercentage?: unknown;
  aiChatRolloutUserId?: unknown;
};

/** Keeps the list order of records that are stored one per document. */
type Ordered<T> = T & { __order?: number };

/** Per history field: one shard in memory, in its document, and its key. */
interface ShardTypes {
  nutritionData: [DayMeals, DayMeals, string];
  weightEntries: [WeightEntry, WeightEntry, DateKey];
  bodyFatEntries: [BodyFatEntry, BodyFatEntry, DateKey];
  stepEntries: [StepEntry, StepEntry, DateKey];
  cardioSessions: [CardioSession, Ordered<CardioSession>, string];
  trainingSessions: [TrainingSession, Ordered<TrainingSession>, string];
  cachedFoods: [FoodItem, Ordered<{ entry: FoodItem }>, string];
  phaseLogV2: [
    PhaseLogV2 | Phase | PhaseLog,
    Partial<PhaseLogV2> | Phase | PhaseLog,
    string,
  ];
  phasePlans: [PhasePlan, Ordered<PhasePlan>, string];
  dailySnapshots: [DailySnapshot, DailySnapshot, DateKey];
  dailyNeatOverrides: [DailyNeatOverride, DailyNeatOverride, DateKey];
  dayNotes: [DayNote, DayNote, DateKey];
  heartRateEntries: [HeartRateEntry, HeartRateEntry | null, DateKey];
}

interface ShardEntry<Source, Key extends string = string> {
  key: Key;
  source: Source;
  sourceRef: unknown;
  order: number;
}

interface ShardDocument<Payload> {
  key: string;
  payload: Payload;
}

interface ShardConfig<Field, Source, Payload, Key extends string = string> {
  prefix: string;
  needsStructuralCompare?: boolean;
  shardEntries(value: Field | null | undefined): ShardEntry<Source, Key>[];
  toPayload(entry: ShardEntry<Source, Key>): Payload;
  fromDocuments(documents: ShardDocument<Payload>[]): Field;
}
type AnyShardConfig = ShardConfig<unknown, unknown, unknown>;

/** What was last saved for one shard. */
interface ShardIdentity {
  sourceRef: unknown;
  order: number;
  payload: unknown;
}
type ShardIdentityMap = Map<string, ShardIdentity>;

interface ShardDiff {
  documents: HistoryDocument[];
  deletes: string[];
}

// Split keys for performance
const PROFILE_KEY = 'energyMapData_profile'; // Settings, preferences, small lists
const LAST_SELECTED_CARDIO_TYPE_KEY = 'energyMapLastSelectedCardioType';

const MAX_CACHED_FOODS = 500;

const HISTORY_FIELDS: string[] = [
  'weightEntries',
  'bodyFatEntries',
  'stepEntries',
  'nutritionData',
  'phaseLogV2',
  'phasePlans',
  'cardioSessions',
  'trainingSessions',
  'cachedFoods',
  'dailySnapshots',
  'dailyNeatOverrides',
  'dayNotes',
  'heartRateEntries',
];

const buildPhaseLogV2Indexes = (
  phaseLogV2State: Pick<PhaseLogV2, 'phasesById' | 'phaseOrder' | 'logsById'>
): Pick<PhaseLogV2, 'logIdsByPhaseId' | 'logIdByPhaseDate'> => {
  const logIdsByPhaseId: PhaseLogV2['logIdsByPhaseId'] = {};
  const logIdByPhaseDate: PhaseLogV2['logIdByPhaseDate'] = {};

  phaseLogV2State.phaseOrder.forEach((phaseId) => {
    logIdsByPhaseId[phaseId] = [];
    logIdByPhaseDate[phaseId] = {};
  });

  Object.values(phaseLogV2State.logsById ?? {}).forEach((log) => {
    if (!log || typeof log !== 'object') {
      return;
    }

    const phaseId = log.phaseId;
    if (phaseId == null || !phaseLogV2State.phasesById?.[phaseId]) {
      return;
    }

    if (!logIdsByPhaseId[phaseId]) {
      logIdsByPhaseId[phaseId] = [];
    }
    if (!logIdByPhaseDate[phaseId]) {
      logIdByPhaseDate[phaseId] = {};
    }

    logIdsByPhaseId[phaseId].push(log.id);
    if (typeof log.date === 'string' && log.date.trim().length > 0) {
      logIdByPhaseDate[phaseId][log.date] = log.id;
    }
  });

  Object.entries(logIdsByPhaseId).forEach(([, logIds]) => {
    logIds.sort((a, b) => {
      const logA = phaseLogV2State.logsById?.[a];
      const logB = phaseLogV2State.logsById?.[b];
      const dateA = typeof logA?.date === 'string' ? logA.date : '';
      const dateB = typeof logB?.date === 'string' ? logB.date : '';
      return dateA.localeCompare(dateB);
    });
  });

  return {
    logIdsByPhaseId,
    logIdByPhaseDate,
  };
};

/** Keeps the note objects themselves: saving compares references. */
const normalizeDayNotes = (value: unknown): HistoryData['dayNotes'] => {
  const notes: HistoryData['dayNotes'] = {};
  Object.entries(isRecord(value) ? value : {}).forEach(([key, note]) => {
    const date = normalizeDateKey(key);
    if (
      date &&
      isRecord(note) &&
      typeof note.text === 'string' &&
      note.text.trim()
    ) {
      notes[date] = note as unknown as DayNote;
    }
  });
  return notes;
};

const SHARDED_HISTORY_FIELD_CONFIG: {
  [Field in keyof HistoryData]: ShardConfig<
    HistoryData[Field],
    ShardTypes[Field][0],
    ShardTypes[Field][1],
    ShardTypes[Field][2]
  >;
} = {
  nutritionData: {
    prefix: 'nutritionData:',
    shardEntries: (value) => {
      if (!value || typeof value !== 'object') {
        return [];
      }

      return Object.entries(value)
        .filter(([date]) => typeof date === 'string' && date.trim().length > 0)
        .map(([date, meals]) => ({
          key: date,
          source: meals,
          sourceRef: meals,
          order: 0,
        }));
    },
    toPayload: ({ source }) =>
      source && typeof source === 'object' ? source : {},
    fromDocuments: (documents) => {
      const next: NutritionData = {};
      documents.forEach(({ key, payload }) => {
        if (!key) return;
        // Kept as stored: a day under an odd key must not be lost on load.
        next[key as DateKey] =
          payload && typeof payload === 'object' ? payload : {};
      });
      return next;
    },
  },
  weightEntries: {
    prefix: 'weightEntries:',
    shardEntries: (value) => {
      if (!Array.isArray(value)) {
        return [];
      }

      return value
        .map((entry) => {
          const dateKey = normalizeDateKey(entry?.date);
          const weightValue = Number(entry?.weight);
          if (!dateKey || !Number.isFinite(weightValue)) {
            return null;
          }

          return { key: dateKey, source: entry, sourceRef: entry, order: 0 };
        })
        .filter(Boolean);
    },
    toPayload: ({ key, source }) => ({
      date: key,
      weight: Number(source?.weight),
    }),
    fromDocuments: (documents) =>
      documents
        .map(({ payload }) => payload)
        .filter(
          (entry) => normalizeDateKey(entry?.date) && entry?.weight != null
        ),
  },
  bodyFatEntries: {
    prefix: 'bodyFatEntries:',
    shardEntries: (value) => {
      if (!Array.isArray(value)) {
        return [];
      }

      return value
        .map((entry) => {
          const dateKey = normalizeDateKey(entry?.date);
          const bodyFatValue = clampBodyFat(entry?.bodyFat);
          if (!dateKey || bodyFatValue == null) {
            return null;
          }

          return { key: dateKey, source: entry, sourceRef: entry, order: 0 };
        })
        .filter(Boolean);
    },
    toPayload: ({ key, source }) => ({
      date: key,
      bodyFat: clampBodyFat(source.bodyFat) ?? source.bodyFat,
    }),
    fromDocuments: (documents) =>
      documents
        .map(({ payload }) => payload)
        .filter(
          (entry) =>
            normalizeDateKey(entry?.date) &&
            clampBodyFat(entry?.bodyFat) != null
        ),
  },
  stepEntries: {
    prefix: 'stepEntries:',
    shardEntries: (value) => {
      if (!Array.isArray(value)) {
        return [];
      }

      return value
        .map((entry) => {
          const dateKey = normalizeDateKey(entry?.date);
          const numericSteps = Number(entry?.steps);
          if (!dateKey || !Number.isFinite(numericSteps) || numericSteps < 0) {
            return null;
          }

          return { key: dateKey, source: entry, sourceRef: entry, order: 0 };
        })
        .filter(Boolean);
    },
    toPayload: ({ key, source }) => buildStepEntryRecord(key, source),
    fromDocuments: (documents) =>
      documents
        .map(({ payload }) => {
          const dateKey = normalizeDateKey(payload?.date);
          const numericSteps = Number(payload?.steps);
          if (!dateKey || !Number.isFinite(numericSteps) || numericSteps < 0) {
            return null;
          }
          return buildStepEntryRecord(dateKey, payload);
        })
        .filter(Boolean),
  },
  cardioSessions: {
    prefix: 'cardioSessions:',
    shardEntries: (value) => {
      if (!Array.isArray(value)) {
        return [];
      }

      return value
        .map((session, index) => {
          if (!session || typeof session !== 'object') {
            return null;
          }

          const sessionId =
            session.id != null ? String(session.id) : `fallback-${index}`;

          return {
            key: sessionId,
            source: session,
            sourceRef: session,
            order: index,
          };
        })
        .filter(Boolean);
    },
    toPayload: ({ key, source, order }) => ({
      ...source,
      id: key,
      __order: order,
    }),
    fromDocuments: (documents) =>
      documents
        .map(({ payload }) => payload)
        .filter(Boolean)
        .sort((a, b) => (a?.__order ?? 0) - (b?.__order ?? 0))
        .map((payload) => {
          const session = { ...payload };
          delete session.__order;
          return session;
        }),
  },
  trainingSessions: {
    prefix: 'trainingSessions:',
    shardEntries: (value) => {
      if (!Array.isArray(value)) {
        return [];
      }

      return value
        .map((session, index) => {
          if (!session || typeof session !== 'object') {
            return null;
          }

          const sessionId =
            session.id != null ? String(session.id) : `fallback-${index}`;

          return {
            key: sessionId,
            source: session,
            sourceRef: session,
            order: index,
          };
        })
        .filter(Boolean);
    },
    toPayload: ({ key, source, order }) => ({
      ...source,
      id: key,
      __order: order,
    }),
    fromDocuments: (documents) =>
      documents
        .map(({ payload }) => payload)
        .filter(Boolean)
        .sort((a, b) => (a?.__order ?? 0) - (b?.__order ?? 0))
        .map((payload) => {
          const session = { ...payload };
          delete session.__order;
          return session;
        }),
  },
  cachedFoods: {
    prefix: 'cachedFoods:',
    shardEntries: (value) => {
      const normalized = normalizeCachedFoodsForPersistence(value);
      if (!Array.isArray(normalized)) {
        return [];
      }

      return normalized
        .map((entry, index) => ({
          key: getFoodCacheIdentity(entry, index),
          source: entry,
          sourceRef: entry,
          order: index,
        }))
        .filter(
          (entry) => typeof entry.key === 'string' && entry.key.length > 0
        );
    },
    toPayload: ({ source, order }) => ({
      entry: source,
      __order: order,
    }),
    fromDocuments: (documents) =>
      documents
        .map(({ payload }) => payload)
        .filter(Boolean)
        .sort((a, b) => (a?.__order ?? 0) - (b?.__order ?? 0))
        .map((payload) => payload?.entry)
        .filter(Boolean),
  },
  phaseLogV2: {
    prefix: 'phaseLogV2:',
    // `normalizePhaseLogV2State` rebuilds fresh phase/log objects on every call,
    // so a moved reference does not prove the content changed — this is the one
    // field that keeps the previous payload to compare against. Every other field
    // relies on reference equality alone (see buildShardedFieldDiff), which is
    // what keeps the persistence layer from retaining a second copy of history.
    needsStructuralCompare: true,
    shardEntries: (value) => {
      const normalized = normalizePhaseLogV2State(value);
      const entries: ShardEntry<ShardTypes['phaseLogV2'][0]>[] = [
        { key: 'meta', source: normalized, sourceRef: normalized, order: 0 },
      ];

      Object.entries(normalized.phasesById).forEach(([phaseId, phase]) => {
        entries.push({
          key: `phase:${phaseId}`,
          source: phase,
          sourceRef: phase,
          order: 0,
        });
      });

      Object.entries(normalized.logsById).forEach(([logId, log]) => {
        entries.push({
          key: `log:${logId}`,
          source: log,
          sourceRef: log,
          order: 0,
        });
      });

      return entries;
    },
    toPayload: ({ source }) =>
      'phaseOrder' in source
        ? {
            version: source.version,
            phaseOrder: source.phaseOrder,
            activePhaseId: source.activePhaseId,
          }
        : source,
    fromDocuments: (documents) => {
      const phasesById: PhaseLogV2['phasesById'] = {};
      const logsById: PhaseLogV2['logsById'] = {};
      let meta: Partial<PhaseLogV2> | null = null;

      // The key says which record a payload is; `normalizePhaseLogV2State`
      // checks what is in it.
      for (const { key, payload } of documents) {
        if (key === 'meta') {
          meta = payload as Partial<PhaseLogV2>;
          continue;
        }

        if (typeof key !== 'string') {
          continue;
        }

        if (key.startsWith('phase:')) {
          const phaseId = key.slice('phase:'.length);
          if (!phaseId) {
            continue;
          }
          phasesById[phaseId] = payload as Phase;
          continue;
        }

        if (key.startsWith('log:')) {
          const logId = key.slice('log:'.length);
          if (!logId) {
            continue;
          }
          logsById[logId] = payload as PhaseLog;
        }
      }

      const fallbackPhaseOrder = Object.keys(phasesById);
      const phaseOrder = Array.isArray(meta?.phaseOrder)
        ? meta.phaseOrder
        : fallbackPhaseOrder;

      const indexed = buildPhaseLogV2Indexes({
        phasesById,
        phaseOrder,
        logsById,
      });

      return normalizePhaseLogV2State({
        version: Number(meta?.version) || undefined,
        phasesById,
        phaseOrder,
        activePhaseId: meta?.activePhaseId ?? null,
        logsById,
        logIdsByPhaseId: indexed.logIdsByPhaseId,
        logIdByPhaseDate: indexed.logIdByPhaseDate,
      });
    },
  },
  phasePlans: {
    prefix: 'phasePlans:',
    shardEntries: (value) =>
      (Array.isArray(value) ? value : []).map((phase, index) => ({
        key: phase.id,
        source: phase,
        sourceRef: phase,
        order: index,
      })),
    toPayload: ({ source, order }) => ({ ...source, __order: order }),
    fromDocuments: (documents) =>
      normalizePhasePlans(
        documents
          .map(({ payload }) => payload)
          .filter(Boolean)
          .sort((a, b) => (a.__order ?? 0) - (b.__order ?? 0))
      ),
  },
  dailySnapshots: {
    prefix: 'dailySnapshots:',
    shardEntries: (value) => {
      if (!value || typeof value !== 'object') {
        return [];
      }

      return Object.entries(value)
        .map(([dateKey, snapshot]) => {
          const normalizedDateKey = normalizeDateKey(dateKey);
          if (!normalizedDateKey || !snapshot || typeof snapshot !== 'object') {
            return null;
          }

          return {
            key: normalizedDateKey,
            source: snapshot,
            sourceRef: snapshot,
            order: 0,
          };
        })
        .filter(Boolean);
    },
    toPayload: ({ key, source }) => ({ ...source, date: key }),
    fromDocuments: (documents) => {
      const next: DailySnapshots = {};

      documents.forEach(({ key, payload }) => {
        const normalizedDateKey = normalizeDateKey(key);
        if (!normalizedDateKey || !payload || typeof payload !== 'object') {
          return;
        }

        next[normalizedDateKey] = {
          ...payload,
          date: normalizedDateKey,
        };
      });

      return next;
    },
  },
  dailyNeatOverrides: {
    prefix: 'dailyNeatOverrides:',
    shardEntries: (value) => {
      if (!value || typeof value !== 'object') {
        return [];
      }

      return Object.entries(value)
        .map(([dateKey, override]) => {
          const normalizedDateKey = normalizeDateKey(dateKey);
          if (
            !normalizedDateKey ||
            !override ||
            typeof override !== 'object' ||
            !Number.isFinite(Number(override?.multiplier))
          ) {
            return null;
          }

          return {
            key: normalizedDateKey,
            source: override,
            sourceRef: override,
            order: 0,
          };
        })
        .filter(Boolean);
    },
    toPayload: ({ source }) => source,
    fromDocuments: (documents) => {
      const next: HistoryData['dailyNeatOverrides'] = {};

      documents.forEach(({ key, payload }) => {
        const normalizedDateKey = normalizeDateKey(key);
        if (
          !normalizedDateKey ||
          !payload ||
          typeof payload !== 'object' ||
          !Number.isFinite(Number(payload?.multiplier))
        ) {
          return;
        }

        next[normalizedDateKey] = payload;
      });

      return next;
    },
  },
  dayNotes: {
    prefix: 'dayNotes:',
    shardEntries: (value) =>
      entriesOf(normalizeDayNotes(value)).map(([key, note]) => ({
        key,
        source: note,
        sourceRef: note,
        order: 0,
      })),
    toPayload: ({ source }) => source,
    fromDocuments: (documents) =>
      normalizeDayNotes(
        Object.fromEntries(documents.map(({ key, payload }) => [key, payload]))
      ),
  },
  heartRateEntries: {
    prefix: 'heartRateEntries:',
    shardEntries: (value) => {
      if (!Array.isArray(value)) {
        return [];
      }

      return value
        .map((entry) => {
          const dateKey = normalizeDateKey(entry?.date);
          if (!dateKey || !normalizeHeartRateEntry(entry)) {
            return null;
          }

          return { key: dateKey, source: entry, sourceRef: entry, order: 0 };
        })
        .filter(Boolean);
    },
    toPayload: ({ key, source }) =>
      normalizeHeartRateEntry({ ...source, date: key }),
    fromDocuments: (documents) =>
      sortHeartRateEntries(documents.map(({ payload }) => payload)),
  },
};

const SHARDED_HISTORY_FIELDS = keysOf(SHARDED_HISTORY_FIELD_CONFIG);

const getShardConfig = (fieldName: string): AnyShardConfig | null =>
  Object.hasOwn(SHARDED_HISTORY_FIELD_CONFIG, fieldName)
    ? SHARDED_HISTORY_FIELD_CONFIG[fieldName]
    : null;

const ACTIVITY_DAY_TYPES: DayType[] = ['training', 'rest'];
const MIN_EPOC_CARRYOVER_HOURS = 1;
const MAX_EPOC_CARRYOVER_HOURS = 24;
const ADAPTIVE_THERMOGENESIS_SMOOTHING_METHODS = new Set<SmoothingMethod>([
  'ema',
  'sma',
]);
const MIN_ADAPTIVE_SMOOTHING_WINDOW_DAYS = 3;
const MAX_ADAPTIVE_SMOOTHING_WINDOW_DAYS = 14;
const FOOD_SEARCH_DEFAULT_ENTRIES = new Set([
  'search_local',
  'search_online',
  'recents',
  'favourites',
  'chat',
  'manual_entry',
  'barcode',
]);
// Per-field profile identity baseline — the profile-side twin of
// `lastSavedHistoryRefByField`. The debounced save used to
// `JSON.stringify` the whole profile (favourites/pins lists included) on
// EVERY save just to detect changes; with this map an unchanged profile
// short-circuits to O(fields) reference comparisons and the stringify only
// runs when a field's reference actually moved (same immutability contract
// the history diff already relies on). Keys tracked here are exactly the
// non-history top-level fields of `userData`.
let lastSavedProfileFieldRefByField = new Map<string, unknown>();
// Identity-based persistence baselines. History fields are replaced immutably
// by the store, so a field only needs work when its reference moves, and a
// shard only needs re-reading when its own source reference / order moves.
// This replaces whole-field + whole-shard `JSON.stringify` diffing, which was
// O(entire history) on every debounced save (the data-scale lag).
let lastSavedHistoryRefByField = new Map<string, unknown>();
let lastSavedShardIdentityByField = new Map<string, ShardIdentityMap>();

/**
 * Profile-side change detection: returns the set of profile keys whose
 * reference moved since the last successful save (or that were added /
 * removed). Reference-identity only — profile fields are replaced immutably
 * by the store's `updateUserData`, the same contract the history diff and
 * the sharded identity maps depend on.
 */
const collectChangedProfileFields = (
  profileData: Record<string, unknown>
): Record<string, boolean> => {
  const changed: Record<string, boolean> = {};

  Object.keys(profileData).forEach((key) => {
    if (lastSavedProfileFieldRefByField.get(key) !== profileData[key]) {
      changed[key] = true;
    }
  });

  // Removed keys (present in the baseline, absent from the payload) must
  // still count as changes — the old stringify-compare caught them.
  lastSavedProfileFieldRefByField.forEach((ref, key) => {
    if (!(key in profileData)) {
      changed[key] = true;
    }
  });

  return changed;
};

const parseJsonOrEmpty = (
  value: string | null | undefined
): Record<string, unknown> => {
  if (!value) {
    return {};
  }

  try {
    const parsed = JSON.parse(value);
    return isRecord(parsed) ? parsed : {};
  } catch (error) {
    console.warn('Failed to parse stored JSON payload', error);
    return {};
  }
};

const normalizeSelectedGoal = (
  value: unknown,
  fallback: GoalKey = 'maintenance'
): GoalKey => {
  const normalized = String(value ?? '').trim();
  return isGoalKey(normalized) ? normalized : fallback;
};

const normalizeGoalChangedAt = (
  value: unknown,
  fallback = Date.now()
): number => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.round(parsed);
};

const normalizeTrainingTypeKey = (value: unknown): string | null => {
  const normalized = String(value ?? '').trim();
  if (!normalized) {
    return null;
  }

  return normalized;
};

const normalizeFoodSearchDefaultEntry = (
  value: unknown,
  fallback = 'search_local'
): string => {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();

  return FOOD_SEARCH_DEFAULT_ENTRIES.has(normalized) ? normalized : fallback;
};

const normalizeStringArray = (
  value: unknown,
  fallback: string[] = []
): string[] => {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return value
    .map((entry) => String(entry ?? '').trim())
    .filter((entry) => entry.length > 0);
};

const normalizeTrainingTypeCatalog = (
  raw: Record<string, Untrusted<TrainingType>> | null | undefined
): TrainingTypeCatalog => {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};

  return Object.entries(source).reduce<TrainingTypeCatalog>(
    (acc, [typeKey, value]) => {
      if (!value || typeof value !== 'object') {
        return acc;
      }

      const normalizedTypeKey = normalizeTrainingTypeKey(typeKey);
      if (!normalizedTypeKey) {
        return acc;
      }

      const numericCalories = Number(value.caloriesPerHour);
      acc[normalizedTypeKey] = {
        label:
          typeof value.label === 'string' && value.label.trim().length > 0
            ? value.label.trim()
            : normalizedTypeKey,
        caloriesPerHour: Number.isFinite(numericCalories)
          ? Math.max(0, numericCalories)
          : 0,
      };

      return acc;
    },
    {}
  );
};

const resolveSelectedTrainingType = ({
  selectedTrainingType,
  trainingTypeCatalog,
  fallback,
}: {
  selectedTrainingType: unknown;
  trainingTypeCatalog: TrainingTypeCatalog;
  fallback?: string;
}): string => {
  const normalized = normalizeTrainingTypeKey(selectedTrainingType);
  if (normalized && trainingTypeCatalog[normalized]) {
    return normalized;
  }

  if (fallback && trainingTypeCatalog[fallback]) {
    return fallback;
  }

  const firstAvailable = Object.keys(trainingTypeCatalog)[0];
  return firstAvailable || fallback || 'trainingtype_1';
};

const encodeShardKey = (value: unknown): string =>
  encodeURIComponent(String(value ?? '').trim());

const decodeShardKey = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const buildShardedDocumentId = (prefix: string, key: string): string =>
  `${prefix}${encodeShardKey(key)}`;

const parseShardedDocument = (
  id: string
): { fieldName: keyof HistoryData; key: string } | null => {
  for (const fieldName of SHARDED_HISTORY_FIELDS) {
    const { prefix } = SHARDED_HISTORY_FIELD_CONFIG[fieldName];
    if (!String(id).startsWith(prefix)) {
      continue;
    }

    const encodedKey = String(id).slice(prefix.length);
    return {
      fieldName,
      key: decodeShardKey(encodedKey),
    };
  }

  return null;
};

export const reconstructHistoryFromDexieDocuments = (
  documents: HistoryDocument[] = []
): {
  historyData: Partial<HistoryData>;
  hasAnyHistory: boolean;
  shardDocIdsByField: Map<string, Set<string>>;
} => {
  const historyData: Partial<Record<string, unknown>> = {};
  const shardedBuckets = new Map<string, ShardDocument<unknown>[]>(
    SHARDED_HISTORY_FIELDS.map((field) => [field, []])
  );
  const shardDocIdsByField = new Map<string, Set<string>>(
    SHARDED_HISTORY_FIELDS.map((field) => [field, new Set()])
  );

  documents.forEach((document) => {
    const documentId = document?.id;
    if (typeof documentId !== 'string') {
      return;
    }

    if (HISTORY_FIELDS.includes(documentId)) {
      historyData[documentId] = document.payload;
      return;
    }

    const parsedShardedDoc = parseShardedDocument(documentId);
    if (!parsedShardedDoc) {
      return;
    }

    const { fieldName, key } = parsedShardedDoc;
    shardedBuckets.get(fieldName)?.push({
      key,
      payload: document.payload,
    });
    shardDocIdsByField.get(fieldName)?.add(documentId);
  });

  SHARDED_HISTORY_FIELDS.forEach((fieldName) => {
    const bucket = shardedBuckets.get(fieldName) ?? [];
    if (bucket.length === 0) {
      return;
    }

    historyData[fieldName] = getShardConfig(fieldName)?.fromDocuments(bucket);
  });

  return {
    historyData,
    hasAnyHistory: Array.isArray(documents) && documents.length > 0,
    shardDocIdsByField,
  };
};

/**
 * Structural fallback for the rare case where a shard's source reference moved
 * but its payload is byte-identical (e.g. `normalizePhaseLogV2State` rebuilds
 * fresh objects on every call). Reference equality is checked first, so this
 * only ever runs for shards whose reference actually changed.
 */
const areShardPayloadsEqual = (
  previousPayload: unknown,
  nextPayload: unknown
): boolean => {
  if (previousPayload === nextPayload) {
    return true;
  }
  if (previousPayload == null || nextPayload == null) {
    return false;
  }
  try {
    return JSON.stringify(previousPayload) === JSON.stringify(nextPayload);
  } catch {
    return false;
  }
};

/**
 * Build the identity record for one shard. Only fields flagged
 * `needsStructuralCompare` retain the payload (for a later structural compare).
 * Everything else keeps just its source reference + order, so the persistence
 * layer never holds a second in-memory copy of the history.
 */
const buildIdentityEntry = (
  config: AnyShardConfig,
  entry: ShardEntry<unknown>
): ShardIdentity => ({
  sourceRef: entry.sourceRef,
  order: entry.order,
  payload: config.needsStructuralCompare ? config.toPayload(entry) : undefined,
});

/**
 * Diff one sharded field against its last-persisted identity map, returning
 * only the documents that must be written or deleted. Unchanged shards are
 * skipped by reference equality (no payload build, no serialization), which is
 * what keeps a save O(changed) instead of O(entire history).
 */
const buildShardedFieldDiff = (
  config: AnyShardConfig,
  previousIdentityMap: ShardIdentityMap,
  fieldValue: unknown
): ShardDiff & { nextIdentityMap: ShardIdentityMap } => {
  const entries = config.shardEntries(fieldValue);
  const nextIdentityMap: ShardIdentityMap = new Map();
  const documents: HistoryDocument[] = [];

  entries.forEach((entry) => {
    const id = buildShardedDocumentId(config.prefix, entry.key);
    const previous = previousIdentityMap.get(id);

    const referenceChanged =
      !previous ||
      previous.sourceRef !== entry.sourceRef ||
      previous.order !== entry.order;

    if (!referenceChanged) {
      // Reuse the previous identity object: no allocation, no payload rebuild.
      nextIdentityMap.set(id, previous);
      return;
    }

    const payload = config.toPayload(entry);

    if (config.needsStructuralCompare) {
      // A structural rebuild can re-create identical content, so keep the
      // payload to compare against next time (bounded: phases + daily logs).
      nextIdentityMap.set(id, {
        sourceRef: entry.sourceRef,
        order: entry.order,
        payload,
      });
      if (!previous || !areShardPayloadsEqual(previous.payload, payload)) {
        documents.push({ id, payload });
      }
      return;
    }

    // Reference/order equality is authoritative for the immutable store fields,
    // so a moved reference IS a content change. Retain only the reference so the
    // identity map stays O(shards) rather than a second copy of the history.
    nextIdentityMap.set(id, {
      sourceRef: entry.sourceRef,
      order: entry.order,
      payload: undefined,
    });
    documents.push({ id, payload });
  });

  const deletes: string[] = [];
  previousIdentityMap.forEach((_identity, id) => {
    if (!nextIdentityMap.has(id)) {
      deletes.push(id);
    }
  });

  return { documents, deletes, nextIdentityMap };
};

const saveHistoryToDexieWithSharding = async (
  changedHistoryData: Record<string, unknown> = {}
): Promise<boolean> => {
  const standardHistoryUpdates: Record<string, unknown> = {};
  const shardedDocsToSave: HistoryDocument[] = [];
  const shardedDocIdsToDelete: string[] = [];
  const nextShardIdentityByField = new Map<string, ShardIdentityMap>();

  Object.entries(changedHistoryData).forEach(([fieldName, fieldValue]) => {
    const config = getShardConfig(fieldName);
    if (!config) {
      standardHistoryUpdates[fieldName] = fieldValue;
      return;
    }

    const previousIdentityMap =
      lastSavedShardIdentityByField.get(fieldName) ?? new Map();
    const { documents, deletes, nextIdentityMap } = buildShardedFieldDiff(
      config,
      previousIdentityMap,
      fieldValue
    );

    documents.forEach((document) => shardedDocsToSave.push(document));
    deletes.forEach((id) => shardedDocIdsToDelete.push(id));
    nextShardIdentityByField.set(fieldName, nextIdentityMap);
  });

  const writeOperations: Promise<boolean>[] = [];
  if (Object.keys(standardHistoryUpdates).length > 0) {
    writeOperations.push(saveHistoryToDexie(standardHistoryUpdates));
  }
  if (shardedDocsToSave.length > 0) {
    writeOperations.push(saveHistoryDocumentsToDexie(shardedDocsToSave));
  }
  if (shardedDocIdsToDelete.length > 0) {
    writeOperations.push(
      deleteHistoryDocumentsFromDexie(shardedDocIdsToDelete)
    );
  }

  if (writeOperations.length === 0) {
    // Field references moved but nothing actually changed on disk (e.g. a
    // structural rebuild produced identical payloads). Advance the baselines so
    // the next save skips them too.
    nextShardIdentityByField.forEach((identityMap, fieldName) => {
      lastSavedShardIdentityByField.set(fieldName, identityMap);
    });
    return true;
  }

  const writeResults = await Promise.all(writeOperations);
  const didSucceed = writeResults.every((result) => result === true);

  if (didSucceed) {
    nextShardIdentityByField.forEach((identityMap, fieldName) => {
      lastSavedShardIdentityByField.set(fieldName, identityMap);
    });
  }

  return didSucceed;
};

const getFoodCacheIdentity = (
  entry: Untrusted<
    FoodItem & Record<'foodId' | 'food_id' | 'barcode' | 'brandName', string>
  >,
  index: number
): string => {
  if (!entry || typeof entry !== 'object') {
    return `index:${index}`;
  }

  const candidateKeys = [entry.id, entry.foodId, entry.food_id, entry.barcode];
  const primary = candidateKeys.find(
    (value): value is string =>
      typeof value === 'string' && value.trim().length > 0
  );

  if (primary) {
    return primary.trim().toLowerCase();
  }

  const name =
    typeof entry.name === 'string' ? entry.name.trim().toLowerCase() : '';
  const brand =
    typeof entry.brandName === 'string'
      ? entry.brandName.trim().toLowerCase()
      : '';

  if (name || brand) {
    return `${name}|${brand}`;
  }

  return `index:${index}`;
};

const normalizeCachedFoodsForPersistence = (
  cachedFoods: FoodItem[] | null | undefined,
  maxItems = MAX_CACHED_FOODS
): FoodItem[] => {
  if (!Array.isArray(cachedFoods) || maxItems <= 0) {
    return [];
  }

  const recentWindow = cachedFoods.slice(-maxItems * 3);
  const dedupedNewestFirstByIdentity = new Map<string, FoodItem>();

  for (let index = recentWindow.length - 1; index >= 0; index -= 1) {
    const entry = recentWindow[index];
    const cacheIdentity = getFoodCacheIdentity(entry, index);

    if (dedupedNewestFirstByIdentity.has(cacheIdentity)) {
      continue;
    }

    dedupedNewestFirstByIdentity.set(cacheIdentity, entry);
  }

  const dedupedChronological = Array.from(
    dedupedNewestFirstByIdentity.values()
  ).reverse();
  return dedupedChronological.slice(-maxItems);
};

const resolveLoadedSessionTiming = (
  session: SessionDraft,
  date: DateKey
): SessionTiming =>
  resolveSessionTiming({
    ...session,
    date,
    startTime: normalizeTimeOfDay(
      session?.startTime,
      getTimeOfDayFromEpochMs(session?.startedAt, '12:00')
    ),
  });

const normalizeCardioSessionForLoad = (
  session: CardioSession | null | undefined,
  resolvedCardioTypes: CardioTypeCatalog
): CardioSession | null => {
  if (!session || typeof session !== 'object') {
    return null;
  }

  const date = normalizeDateKey(session.date);
  if (!date) {
    return null;
  }

  const type =
    typeof session.type === 'string' && session.type.trim().length > 0
      ? session.type
      : null;
  if (!type) {
    return null;
  }

  const upgraded = upgradeLegacySession(session);
  if (getSessionActiveSeconds(upgraded) <= 0) {
    return null;
  }

  return {
    ...upgraded,
    date,
    type,
    ...resolveLoadedSessionTiming(upgraded, date),
    effortType: session?.effortType ?? 'intensity',
    stepOverlapEnabled: isStepBasedCardioType(type, resolvedCardioTypes?.[type])
      ? Boolean(session?.stepOverlapEnabled ?? true)
      : false,
  };
};

const normalizeTrainingSessionForLoad = (
  session: TrainingSession | null | undefined
): TrainingSession | null => {
  if (!session || typeof session !== 'object') {
    return null;
  }

  const date = normalizeDateKey(session.date);
  if (!date) {
    return null;
  }

  const type = normalizeTrainingTypeKey(session.type);
  if (!type) {
    return null;
  }

  const upgraded = upgradeLegacySession(session);
  if (getSessionActiveSeconds(upgraded) <= 0) {
    return null;
  }

  return {
    ...upgraded,
    date,
    type,
    ...resolveLoadedSessionTiming(upgraded, date),
    effortType: session?.effortType ?? 'intensity',
    intensity: session?.intensity ?? 'moderate',
  };
};

const sanitizeHistoryForPersistence = (
  historyData: Partial<HistoryData>
): Partial<HistoryData> => ({
  ...historyData,
  cachedFoods: normalizeCachedFoodsForPersistence(historyData.cachedFoods),
});

/**
 * Establish the persistence baselines from an in-memory `userData` object
 * WITHOUT writing anything. Used after a load (or import) so the first save
 * only touches what the user actually changes. The app's normalization is
 * deterministic and re-applied on every load, so a normalization-only
 * difference between the in-memory value and what is recorded on disk is
 * harmless until that field is next edited (then the shard diff writes it).
 */
export const primePersistenceBaseline = (
  userData: UserData | null | undefined
): void => {
  lastSavedProfileFieldRefByField = new Map();
  lastSavedHistoryRefByField = new Map();
  lastSavedShardIdentityByField = new Map();

  // Profile scope: record every non-history top-level field's reference so
  // the first save after launch also writes only what the user changes
  // (previously the profile always wrote once on the first save, because the
  // old stringify-compare had no primed baseline).
  if (userData && typeof userData === 'object') {
    Object.entries(userData).forEach(([key, value]) => {
      if (!HISTORY_FIELDS.includes(key)) {
        lastSavedProfileFieldRefByField.set(key, value);
      }
    });
  }

  entriesOf(SHARDED_HISTORY_FIELD_CONFIG).forEach(
    ([fieldName, config]: [keyof HistoryData, AnyShardConfig]) => {
      const fieldValue = userData?.[fieldName];
      lastSavedHistoryRefByField.set(fieldName, fieldValue);

      const identityMap: ShardIdentityMap = new Map();
      config.shardEntries(fieldValue).forEach((entry) => {
        identityMap.set(
          buildShardedDocumentId(config.prefix, entry.key),
          buildIdentityEntry(config, entry)
        );
      });
      lastSavedShardIdentityByField.set(fieldName, identityMap);
    }
  );
};

/**
 * Pure, side-effect-free shard diff for a single history field. Used by tests
 * to assert the incremental contract (a no-op produces no documents; a
 * single-day edit produces exactly one document) without touching Dexie.
 */
export const diffShardedHistoryField = (
  fieldName: string,
  previousFieldValue: unknown,
  nextFieldValue: unknown
): ShardDiff => {
  const config = getShardConfig(fieldName);
  if (!config) {
    return { documents: [], deletes: [] };
  }

  const previousIdentityMap: ShardIdentityMap = new Map();
  config.shardEntries(previousFieldValue).forEach((entry) => {
    previousIdentityMap.set(
      buildShardedDocumentId(config.prefix, entry.key),
      buildIdentityEntry(config, entry)
    );
  });

  const { documents, deletes } = buildShardedFieldDiff(
    config,
    previousIdentityMap,
    nextFieldValue
  );

  return { documents, deletes };
};

/**
 * Test seam: drop every persistence baseline, so the next save rewrites the
 * full history. An import does not need it: `replaceEnergyMapData` saves the
 * current data first, so the diff against it writes and deletes what changed.
 */
export const resetPersistenceTracking = () => {
  lastSavedProfileFieldRefByField = new Map();
  lastSavedHistoryRefByField = new Map();
  lastSavedShardIdentityByField = new Map();
};

/**
 * Cheap diagnostic describing what the identity-diff layer is currently
 * tracking. Used to verify the incremental save path scales: the tracked shard
 * count should equal the number of real history documents, not the number of
 * entries, and should not grow per save.
 */
export const getPersistenceFootprint = () => {
  const shardsByField: Record<string, number> = {};
  let totalTrackedShards = 0;

  lastSavedShardIdentityByField.forEach((identityMap, fieldName) => {
    shardsByField[fieldName] = identityMap.size;
    totalTrackedShards += identityMap.size;
  });

  return {
    trackedFields: lastSavedHistoryRefByField.size,
    totalTrackedShards,
    shardsByField,
  };
};

/**
 * Identity gate: a history field only needs work when its object reference
 * moved. The store replaces history fields immutably, so an unchanged field
 * can never have a changed payload — letting us skip it entirely (no
 * normalization, no shard build, no serialization). This is what turns a save
 * from O(entire history) into O(changed fields).
 */
const collectChangedHistoryFields = (
  historyData: Record<string, unknown>
): Record<string, unknown> => {
  const changedHistoryData: Record<string, unknown> = {};

  Object.entries(historyData).forEach(([field, value]) => {
    if (lastSavedHistoryRefByField.get(field) !== value) {
      changedHistoryData[field] = value;
    }
  });

  return changedHistoryData;
};

// Whether the last load really read the history table: a read error comes back
// as an empty result, which must never be mistaken for "no sessions".
let historyLoadSucceeded = false;

export const didHistoryLoad = (): boolean => historyLoadSucceeded;

export const loadEnergyMapData = async (): Promise<UserData> => {
  historyLoadSucceeded = false;
  try {
    // 1. Load profile from Capacitor Preferences
    const [profileRes, lastSelectedCardioTypeRes] = await Promise.all([
      Preferences.get({ key: PROFILE_KEY }),
      Preferences.get({ key: LAST_SELECTED_CARDIO_TYPE_KEY }),
    ]);
    const profileData = parseJsonOrEmpty(profileRes.value);
    const lastSelectedCardioType = String(
      lastSelectedCardioTypeRes?.value ?? ''
    ).trim();
    if (lastSelectedCardioType) {
      profileData.lastSelectedCardioType = lastSelectedCardioType;
    }

    // 2. Load history from Dexie (field docs + sharded docs)
    const dexieDocumentsResult = await loadAllHistoryDocuments();
    const wasHistoryRead =
      dexieDocumentsResult.available && !dexieDocumentsResult.failed;
    const dexieResult = reconstructHistoryFromDexieDocuments(
      dexieDocumentsResult.documents
    );
    let historyData = { ...(dexieResult.historyData ?? {}) };

    historyData = sanitizeHistoryForPersistence(historyData);

    if (
      Object.keys(profileData).length === 0 &&
      Object.keys(historyData).length === 0
    ) {
      const defaults = getDefaultEnergyMapData();
      primePersistenceBaseline(defaults);
      historyLoadSucceeded = wasHistoryRead;
      return defaults;
    }

    // 4. Merge everything into in-memory shape
    const merged = mergeWithDefaults({
      ...profileData,
      ...historyData,
    });

    // Record the loaded state as already-persisted so the first save after
    // launch only writes what the user actually changes (see the identity-diff
    // contract on `lastSavedHistoryRefByField`).
    primePersistenceBaseline(merged);
    historyLoadSucceeded = wasHistoryRead;

    return merged;
  } catch (error) {
    console.warn('Failed to load energy map data from storage', error);
    return getDefaultEnergyMapData();
  }
};

export const saveEnergyMapData = async (data: UserData): Promise<boolean> => {
  try {
    const profileData: Record<string, unknown> = {};
    const historyData: Record<string, unknown> = {};

    // Split data into profile (settings) and history (heavy logs)
    Object.entries(data).forEach(([key, value]) => {
      if (HISTORY_FIELDS.includes(key)) {
        historyData[key] = value;
      } else {
        profileData[key] = value;
      }
    });

    // Profile change detection is reference-based (see
    // collectChangedProfileFields): the stringify only happens when a
    // profile field actually moved, instead of serialising the whole
    // profile (favourites/pins included) on every debounced save.
    const changedProfileFields = collectChangedProfileFields(profileData);
    const hasProfileChanges = Object.keys(changedProfileFields).length > 0;
    const changedHistoryData = collectChangedHistoryFields(historyData);
    const hasHistoryChanges = Object.keys(changedHistoryData).length > 0;

    if (!hasProfileChanges && !hasHistoryChanges) {
      return true;
    }

    const primaryResults = await Promise.allSettled([
      hasProfileChanges
        ? Preferences.set({
            key: PROFILE_KEY,
            value: JSON.stringify(profileData),
          })
        : Promise.resolve('skipped-profile-write'),
      hasHistoryChanges
        ? saveHistoryToDexieWithSharding(changedHistoryData)
        : Promise.resolve(true),
    ]);

    const [, dexieResult] = primaryResults;
    const rejected = primaryResults.filter(
      (result) => result.status === 'rejected'
    );

    const dexieSucceeded =
      dexieResult?.status === 'fulfilled' && dexieResult.value === true;
    const hasExplicitFailureValue =
      hasHistoryChanges &&
      dexieResult?.status === 'fulfilled' &&
      dexieResult.value === false;

    const profileWriteSucceeded =
      !hasProfileChanges || primaryResults[0]?.status === 'fulfilled';
    const historyWriteSucceeded = !hasHistoryChanges || dexieSucceeded;

    if (profileWriteSucceeded) {
      if (hasProfileChanges) {
        // Wholesale rebuild (not per-key update) so a REMOVED key leaves the
        // baseline too — otherwise it would be re-detected as a removal on
        // every subsequent save and force a profile write each time.
        const nextProfileRefs = new Map<string, unknown>();
        Object.keys(profileData).forEach((key) => {
          nextProfileRefs.set(key, profileData[key]);
        });
        lastSavedProfileFieldRefByField = nextProfileRefs;
      }
    }
    if (historyWriteSucceeded) {
      Object.keys(changedHistoryData).forEach((field) => {
        lastSavedHistoryRefByField.set(field, historyData[field]);
      });
    }

    const hasPersistenceRisk = rejected.length > 0 || hasExplicitFailureValue;

    if (hasPersistenceRisk) {
      console.warn('One or more storage save operations failed', {
        rejected,
        hasExplicitFailureValue,
      });
    }

    return !hasPersistenceRisk;
  } catch (error) {
    console.warn('Failed to save energy map data to storage', error);
    return false;
  }
};

/**
 * Replace everything on disk with an imported dataset (Settings -> Integrations
 * -> Import). Returns the merged, normalised data that is now persisted, or
 * `null` when it could not be written (the caller then leaves memory as it was).
 *
 * It rides the existing identity-diff machinery rather than clearing the store:
 *  1. the CURRENT state is flushed first, so the baselines describe exactly what
 *     is on disk (a debounced save may still be pending);
 *  2. the imported data is then saved as an ordinary change - every shard the
 *     import lacks is a tracked-but-absent shard, so it is deleted, and nothing
 *     is ever cleared before the new data is safely written.
 */
export const replaceEnergyMapData = async ({
  currentData,
  importedData,
}: {
  currentData?: UserData | null;
  importedData: StoredUserData | null | undefined;
}): Promise<UserData | null> => {
  try {
    const merged = mergeWithDefaults(importedData);

    if (currentData && !(await saveEnergyMapData(currentData))) {
      return null;
    }
    if (!(await saveEnergyMapData(merged))) {
      return null;
    }

    return merged;
  } catch (error) {
    console.warn('Failed to replace energy map data', error);
    return null;
  }
};

export const saveLastSelectedCardioType = async (
  typeKey: unknown
): Promise<void> => {
  const normalizedTypeKey = String(typeKey ?? '').trim();
  if (!normalizedTypeKey) {
    return;
  }

  try {
    await Preferences.set({
      key: LAST_SELECTED_CARDIO_TYPE_KEY,
      value: normalizedTypeKey,
    });
  } catch (error) {
    console.warn('Failed to save last selected cardio type', error);
  }
};

export const getDefaultEnergyMapData = (): UserData => ({
  age: 21,
  weight: 74,
  height: 168,
  weightEntries: [],
  bodyFatEntries: [],
  stepEntries: [], // { date: 'YYYY-MM-DD', steps: number, source: 'manual' | 'healthConnect', distanceMeters?, flightsClimbed? }
  stepGoal: 10000, // Daily step goal
  stepPace: DEFAULT_STEP_PACE, // 'casual' | 'normal' | 'brisk' (net walking burn & auto step length)
  customStepLengthCm: null, // cm (40-120) or null = auto from height/gender/pace
  bodyFatTrackingEnabled: true,
  gender: 'male',
  theme: 'auto', // 'auto' | 'dark' | 'light' | 'amoled_dark' | 'forest' | 'dawn' | 'dusk' | 'midnight'
  backdropStyle: DEFAULT_BACKDROP_STYLE_KEY, // 'spotlight' | 'gradient' | 'plain' (screen backdrop)
  homeHeroStyle: DEFAULT_HOME_HERO_STYLE_KEY, // 'dissolve' | 'arch' | 'wash' (Home card cap style)
  fontScale: DEFAULT_FONT_SCALE_KEY, // 'small' | 'default' | 'large' | 'xlarge' (text only)
  uiDensity: DEFAULT_UI_DENSITY_KEY, // 'compact' | 'default' | 'comfortable' (spacing/size unit)
  onTargetToleranceKcal: DEFAULT_ON_TARGET_TOLERANCE_KCAL, // 50 | 100 | 150 | 250: Daily Ledger "on target" band
  unitPreferences: { ...DEFAULT_UNIT_PREFERENCES }, // Display / input units only; data stays metric
  motionPreference: DEFAULT_MOTION_PREFERENCE_KEY, // 'system' | 'full' | 'reduced' | 'off' (animations)
  heroActionMetric: DEFAULT_HERO_ACTION_METRIC, // Home hero pill readout (a HERO_ACTION_METRICS key)
  heroTileLeftMetric: DEFAULT_HERO_TILE_LEFT_METRIC, // Home left tile (Weight by default)
  heroTileRightMetric: DEFAULT_HERO_TILE_RIGHT_METRIC, // Home right tile (Body Fat by default; steps in for it while tracking is off)
  screenOrder: [...DEFAULT_SCREEN_ORDER], // Main screens, in tab-bar order
  activityHeroOrder: [...DEFAULT_ACTIVITY_HERO_ORDER], // Activity screen hero card order
  homeSectionOrder: [...DEFAULT_HOME_SECTION_ORDER], // Home screen lower card order
  screenLoopEnabled: true, // Swiping past the first / last screen wraps around
  homePhasePromptEnabled: true, // "Start a phase" footer on the Home goal card
  confirmCalorieTargetSwitch: true, // Confirm dialog before switching target in Calorie Map
  dismissedGoalNudge: null, // hidden goal-state nudge kind ('staleWeighIn' | 'longCut' | 'gainingFast')
  selectedGoal: 'maintenance',
  goalChangedAt: Date.now(),
  hasSeenSwipeHint: false,
  hasSeenMacroHint: false,
  hasSeenPinHint: false,
  hasSeenTypePinHint: false,
  hasSeenCalorieMapPinHint: false,
  // Per-card one-time footer hints (key -> true once the card has been opened).
  cardHintsSeen: {},
  calendarViewTab: DEFAULT_CALENDAR_VIEW_TAB,
  phaseGoalCalorieDelta: null,
  phaseGoalCalorieDeltaSourcePhaseId: null,
  settingsBeforePhase: null,
  smartTefEnabled: false,
  smartTefFoodTefBurnEnabled: true,
  smartTefQuickEstimatesTargetMode: true,
  smartTefLiveCardTargetMode: false,
  foodSearchDefaultEntry: 'search_local',
  macroRecommendationSplit: {
    ...DEFAULT_MACRO_RECOMMENDATION_SPLIT,
  },
  macroLocks: {
    ...EMPTY_MACRO_LOCKS,
  },
  adaptiveThermogenesisEnabled: false,
  adaptiveThermogenesisSmartMode: false,
  adaptiveThermogenesisSmoothingEnabled: false,
  adaptiveThermogenesisSmoothingMethod: 'ema',
  adaptiveThermogenesisSmoothingWindowDays: 7,
  epocEnabled: true,
  epocCarryoverHours: 6,
  customTdeeModifierEnabled: false,
  customTdeeModifierPercent: DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT,
  selectedTrainingType: 'trainingtype_1',
  trainingDuration: 2,
  stepRanges: ['<10k', '10k', '12k', '14k', '16k', '18k', '20k', '>20k'],
  calorieTargetSelection: { ...DEFAULT_CALORIE_TARGET_SELECTION },
  cardioSessions: [],
  trainingSessions: [],
  lastSelectedCardioType: 'treadmill_walk',
  cardioFavourites: [],
  trainingFavourites: [],
  foodFavourites: [],
  // User-built foods assembled from existing foods (profile scope, like
  // favourites). Stores only ingredients + yield; per-100g values and the
  // "1 serving" portion are derived by `buildRecipeFood`, never persisted.
  recipes: [],
  customCardioTypes: {},
  nutritionData: {},
  pinnedFoods: [],
  pinnedCalorieTargets: [],
  pinnedCardioTypes: [],
  pinnedTrainingTypes: [],
  cachedFoods: [], // Foods fetched from the online catalog (food cloud, OpenFoodFacts barcode, etc.)
  dailySnapshots: {}, // { 'YYYY-MM-DD': { date, tdee, intake, deficit, stepCount, ... } }
  dayNotes: {},
  dailyNeatOverrides: {}, // { 'YYYY-MM-DD': { multiplier, presetKey, label, updatedAt } }
  // [{ date, restingHr, restingHrMethod: 'device'|'manual'|'estimated'|null, avgHr, minHr, maxHr, vo2Max, updatedAt }]
  heartRateEntries: [],
  heartRateTrackingEnabled: true, // Master switch: false hides every HR surface and pauses watch sync (data kept)
  maxHeartRateCustom: null, // bpm (120-230) or null = auto (Tanaka / observed)
  vo2MaxCustom: null, // mL/kg/min (15-90) or null = auto (watch reading)
  heartRateSyncEnabled: false, // read HR / resting HR / VO2 max / workouts from Health
  heartRateSensor: null, // { deviceId, name } of the paired BLE heart-rate sensor
  notifications: createDefaultNotificationSettings(),
  // nutritionData structure: { 'YYYY-MM-DD': { mealType: [{ id, name, calories, protein, carbs, fats, timestamp }] } }
  trainingType: {
    trainingtype_1: {
      label: 'Bodybuilding',
      caloriesPerHour: 220,
    },
    trainingtype_2: {
      label: 'Powerlifting',
      caloriesPerHour: 180,
    },
    trainingtype_3: {
      label: 'Strongman',
      caloriesPerHour: 280,
    },
    trainingtype_4: {
      label: 'CrossFit',
      caloriesPerHour: 300,
    },
    trainingtype_5: {
      label: 'Calisthenics',
      caloriesPerHour: 240,
    },
    trainingtype_6: {
      label: 'My Training',
      caloriesPerHour: 220,
    },
  },
  activityPresets: {
    training: 'default',
    rest: 'default',
  },
  activityMultipliers: {
    ...DEFAULT_ACTIVITY_MULTIPLIERS,
  },
  customActivityMultipliers: {
    ...DEFAULT_ACTIVITY_MULTIPLIERS,
  },
  phaseLogV2: createDefaultPhaseLogV2State(),
  phasePlans: [],
});

function mergeWithDefaults(data: StoredUserData | null | undefined): UserData {
  const defaults = getDefaultEnergyMapData();
  const normalizedInput: StoredUserData = { ...(data ?? {}) };
  delete normalizedInput.aiChatRagRolloutOverride;
  delete normalizedInput.aiChatRagRolloutPercentage;
  delete normalizedInput.aiChatRolloutUserId;
  const rawSelectedTrainingType = normalizedInput.selectedTrainingType;
  const rawTrainingTypeCatalog =
    normalizedInput.trainingType &&
    typeof normalizedInput.trainingType === 'object' &&
    !Array.isArray(normalizedInput.trainingType)
      ? normalizedInput.trainingType
      : null;

  const normalizedPhaseLogV2 = normalizePhaseLogV2State(
    normalizedInput.phaseLogV2 ?? defaults.phaseLogV2
  );

  const activityPresets = {
    ...defaults.activityPresets,
    ...(normalizedInput.activityPresets ?? {}),
  };
  const activityMultipliers = {
    ...defaults.activityMultipliers,
    ...(normalizedInput.activityMultipliers ?? {}),
  };
  const customActivityMultipliers = {
    ...defaults.customActivityMultipliers,
    ...(normalizedInput.customActivityMultipliers ?? {}),
  };
  const resolvedCardioTypes: CardioTypeCatalog = {
    ...baseCardioTypes,
    ...(normalizedInput.customCardioTypes ?? {}),
  };

  ACTIVITY_DAY_TYPES.forEach((dayType) => {
    const fallbackCustom = Number.isFinite(customActivityMultipliers[dayType])
      ? customActivityMultipliers[dayType]
      : Number.isFinite(activityMultipliers[dayType])
        ? activityMultipliers[dayType]
        : defaults.customActivityMultipliers[dayType];

    customActivityMultipliers[dayType] =
      clampCustomActivityMultiplier(fallbackCustom);

    if (activityPresets[dayType] === 'custom') {
      activityMultipliers[dayType] = customActivityMultipliers[dayType];
    }
  });

  const normalizeNutritionData = (
    raw: NutritionData | null | undefined
  ): NutritionData => {
    if (!raw || typeof raw !== 'object') return defaults.nutritionData;

    const normalized: NutritionData = {};

    for (const [date, meals] of entriesOf(raw)) {
      if (!meals || typeof meals !== 'object') {
        normalized[date] = {};
        continue;
      }

      const day: DayMeals = {};
      for (const [mealType, entries] of Object.entries(meals)) {
        day[mealType] = Array.isArray(entries)
          ? entries
              .filter((entry) => isRecord(entry))
              // Ensure a grams key exists so consumers can rely on the shape.
              .map((entry) =>
                entry.grams === undefined ? { ...entry, grams: null } : entry
              )
          : [];
      }

      // Older builds could log several entries under one id.
      normalized[date] = repairDayEntryIds(day);
    }

    return normalized;
  };

  const normalizeDailySnapshots = (
    raw: DailySnapshots | null | undefined
  ): DailySnapshots => {
    if (!raw || typeof raw !== 'object') {
      return defaults.dailySnapshots;
    }

    return Object.entries(raw).reduce<DailySnapshots>(
      (acc, [dateKey, snapshot]) => {
        const normalizedDateKey = normalizeDateKey(dateKey);
        if (!normalizedDateKey || !snapshot || typeof snapshot !== 'object') {
          return acc;
        }

        // Legacy snapshots predate the micro-nutrient fields; default them so
        // consumers can always read `micros` / `microsCoverage` directly.
        const micros = recordOf(NUTRIENT_KEYS, (key) => {
          const value: unknown = snapshot.micros?.[key];
          return value == null || value === ''
            ? null
            : normalizeNutrientValue(value, key);
        });
        const microsCoverage = recordOf(NUTRIENT_KEYS, (key) =>
          Boolean(snapshot.microsCoverage?.[key])
        );

        // `goalTarget` (kcal, positive = deficit) is a finite number or null;
        // legacy snapshots predate it and read as null (readers then fall back
        // to the nominal delta of their goal).
        const rawGoalTarget: unknown = snapshot.goalTarget;
        const goalTarget =
          rawGoalTarget !== null &&
          rawGoalTarget !== undefined &&
          rawGoalTarget !== '' &&
          Number.isFinite(Number(rawGoalTarget))
            ? toDeficitKcal(Math.round(Number(rawGoalTarget)))
            : null;

        // Macro settings are all or nothing: without a recorded split the day's
        // macro targets are unknown (legacy days), never today's defaults.
        const macroSplit = snapshot.macroSplit
          ? normalizeMacroRecommendationSplit(snapshot.macroSplit)
          : null;
        const macroLocks = macroSplit
          ? normalizeMacroLocks(snapshot.macroLocks)
          : null;
        const rawMacroTargets = macroSplit ? snapshot.macroTargets : null;
        const macroTargets =
          rawMacroTargets &&
          MACRO_KEYS.every((key) => Number(rawMacroTargets[key]) >= 0)
            ? recordOf(MACRO_KEYS, (key) => Number(rawMacroTargets[key]))
            : null;

        const stepSource =
          snapshot.stepSource === STEP_SOURCES.CALORIE_TARGET
            ? STEP_SOURCES.CALORIE_TARGET
            : STEP_SOURCES.TRACKED;
        const rawStepSourceLabel =
          typeof snapshot.stepSourceLabel === 'string'
            ? snapshot.stepSourceLabel.trim()
            : '';
        const stepSourceLabel =
          stepSource === STEP_SOURCES.CALORIE_TARGET && rawStepSourceLabel
            ? rawStepSourceLabel
            : null;

        const customTdeeModifierPercent = clampCustomTdeeModifierPercent(
          snapshot.customTdeeModifierPercent,
          0
        );
        const rawCustomTdeeModifierCalories: unknown =
          snapshot.customTdeeModifierCalories;
        const customTdeeModifierCalories =
          rawCustomTdeeModifierCalories !== null &&
          rawCustomTdeeModifierCalories !== undefined &&
          rawCustomTdeeModifierCalories !== '' &&
          Number.isFinite(Number(rawCustomTdeeModifierCalories))
            ? Math.round(Number(rawCustomTdeeModifierCalories))
            : 0;

        acc[normalizedDateKey] = {
          ...snapshot,
          date: normalizedDateKey,
          goalTarget,
          macroSplit,
          macroLocks,
          macroTargets,
          stepSource,
          stepSourceLabel,
          customTdeeModifierPercent,
          customTdeeModifierCalories,
          micros,
          microsCoverage,
        };
        return acc;
      },
      {}
    );
  };

  const normalizeDailyNeatOverrides = (
    raw: UserData['dailyNeatOverrides'] | null | undefined
  ): UserData['dailyNeatOverrides'] => {
    if (!raw || typeof raw !== 'object') {
      return {};
    }

    return Object.entries(raw).reduce<UserData['dailyNeatOverrides']>(
      (acc, [dateKey, override]) => {
        const normalizedDateKey = normalizeDateKey(dateKey);
        if (
          !normalizedDateKey ||
          !override ||
          typeof override !== 'object' ||
          !Number.isFinite(Number(override?.multiplier))
        ) {
          return acc;
        }

        const rawPresetKey = String(override?.presetKey ?? '').trim();
        const rawLabel = String(override?.label ?? '').trim();

        acc[normalizedDateKey] = {
          multiplier: clampCustomActivityMultiplier(
            Number(override.multiplier)
          ),
          presetKey: rawPresetKey.length > 0 ? rawPresetKey : null,
          label: rawLabel.length > 0 ? rawLabel : null,
          updatedAt: Number.isFinite(Number(override?.updatedAt))
            ? Math.round(Number(override.updatedAt))
            : undefined,
        };
        return acc;
      },
      {}
    );
  };

  const mergedTrainingTypeCatalog = {
    ...normalizeTrainingTypeCatalog(defaults.trainingType),
    ...normalizeTrainingTypeCatalog(rawTrainingTypeCatalog),
  };

  const selectedTrainingType = resolveSelectedTrainingType({
    selectedTrainingType: rawSelectedTrainingType,
    trainingTypeCatalog: mergedTrainingTypeCatalog,
    fallback: defaults.selectedTrainingType,
  });

  const { injectCalorieTargetStepsToTdee: _legacyInjectSteps, ...restInput } =
    normalizedInput as typeof normalizedInput & {
      injectCalorieTargetStepsToTdee?: unknown;
    };
  void _legacyInjectSteps;

  return {
    ...defaults,
    ...restInput,
    age: sanitizeAge(normalizedInput.age, defaults.age),
    height: sanitizeHeight(normalizedInput.height, defaults.height),
    // Unknown/corrupt display-scale keys fall back to the default rather than
    // reaching the CSS variables.
    fontScale: normalizeFontScaleKey(normalizedInput.fontScale),
    uiDensity: normalizeUiDensityKey(normalizedInput.uiDensity),
    backdropStyle: normalizeBackdropStyleKey(normalizedInput.backdropStyle),
    homeHeroStyle: normalizeHomeHeroStyleKey(normalizedInput.homeHeroStyle),
    onTargetToleranceKcal: normalizeOnTargetTolerance(
      normalizedInput.onTargetToleranceKcal
    ),
    motionPreference: normalizeMotionPreferenceKey(
      normalizedInput.motionPreference
    ),
    unitPreferences: normalizeUnitPreferences(normalizedInput.unitPreferences),
    screenOrder: normalizeScreenOrder(normalizedInput.screenOrder),
    activityHeroOrder: normalizeActivityHeroOrder(
      normalizedInput.activityHeroOrder
    ),
    homeSectionOrder: normalizeHomeSectionOrder(
      normalizedInput.homeSectionOrder
    ),
    screenLoopEnabled: normalizedInput.screenLoopEnabled !== false,
    homePhasePromptEnabled: normalizedInput.homePhasePromptEnabled !== false,
    confirmCalorieTargetSwitch:
      normalizedInput.confirmCalorieTargetSwitch !== false,
    dismissedGoalNudge: normalizeDismissedGoalNudge(
      normalizedInput.dismissedGoalNudge
    ),
    cardHintsSeen: normalizeCardHintsSeen(normalizedInput.cardHintsSeen),
    // The three Home slots are settled together so a corrupt or hand-edited
    // profile can never load with one metric in two slots. Body Fat is NOT
    // dropped here (tracking may be switched back on); Home steps it aside at
    // render time instead.
    ...(() => {
      const slots = readHeroSlots(normalizedInput);
      return {
        heroActionMetric: slots.pill,
        heroTileLeftMetric: slots.left,
        heroTileRightMetric: slots.right,
      };
    })(),
    selectedGoal: normalizeSelectedGoal(
      normalizedInput.selectedGoal,
      defaults.selectedGoal
    ),
    goalChangedAt: normalizeGoalChangedAt(
      normalizedInput.goalChangedAt,
      defaults.goalChangedAt
    ),
    phaseGoalCalorieDelta: Number.isFinite(
      Number(normalizedInput.phaseGoalCalorieDelta)
    )
      ? toSurplusKcal(Math.round(Number(normalizedInput.phaseGoalCalorieDelta)))
      : null,
    phaseGoalCalorieDeltaSourcePhaseId: ((): EntityId | null => {
      const rawValue = normalizedInput.phaseGoalCalorieDeltaSourcePhaseId;
      if (rawValue == null) {
        return null;
      }

      const numericValue = Number(rawValue);
      if (Number.isFinite(numericValue)) {
        return Math.round(numericValue);
      }

      const normalized = String(rawValue).trim();
      return normalized.length > 0 ? normalized : null;
    })(),
    settingsBeforePhase: normalizedInput.settingsBeforePhase
      ? {
          goal: normalizeSelectedGoal(
            normalizedInput.settingsBeforePhase.goal,
            'maintenance'
          ),
          macroLocks: normalizeMacroLocks(
            normalizedInput.settingsBeforePhase.macroLocks
          ),
        }
      : null,
    nutritionData: normalizeNutritionData(
      normalizedInput.nutritionData ?? defaults.nutritionData
    ),
    selectedTrainingType,
    trainingType: mergedTrainingTypeCatalog,
    activityPresets,
    activityMultipliers,
    customActivityMultipliers,
    customCardioTypes: {
      ...defaults.customCardioTypes,
      ...(normalizedInput.customCardioTypes ?? {}),
    },
    stepRanges: Array.isArray(normalizedInput.stepRanges)
      ? normalizedInput.stepRanges
      : defaults.stepRanges,
    lastSelectedCardioType:
      typeof normalizedInput.lastSelectedCardioType === 'string' &&
      normalizedInput.lastSelectedCardioType.trim().length > 0
        ? normalizedInput.lastSelectedCardioType.trim()
        : defaults.lastSelectedCardioType,
    cardioSessions: Array.isArray(normalizedInput.cardioSessions)
      ? normalizedInput.cardioSessions
          .map((session) =>
            normalizeCardioSessionForLoad(session, resolvedCardioTypes)
          )
          .filter(Boolean)
      : defaults.cardioSessions,
    trainingSessions: Array.isArray(normalizedInput.trainingSessions)
      ? normalizedInput.trainingSessions
          .map((session) => normalizeTrainingSessionForLoad(session))
          .filter(Boolean)
      : defaults.trainingSessions,
    cardioFavourites: Array.isArray(normalizedInput.cardioFavourites)
      ? normalizedInput.cardioFavourites.map((session) => ({
          ...upgradeLegacySession(session),
          effortType: session?.effortType ?? 'intensity',
          stepOverlapEnabled: isStepBasedCardioType(
            session?.type,
            resolvedCardioTypes?.[session?.type ?? '']
          )
            ? Boolean(session?.stepOverlapEnabled ?? true)
            : false,
        }))
      : defaults.cardioFavourites,
    trainingFavourites: Array.isArray(normalizedInput.trainingFavourites)
      ? normalizedInput.trainingFavourites.map(upgradeLegacySession)
      : defaults.trainingFavourites,
    weightEntries: sortWeightEntries(
      normalizedInput.weightEntries ?? defaults.weightEntries
    ),
    bodyFatEntries: sortBodyFatEntries(
      normalizedInput.bodyFatEntries ?? defaults.bodyFatEntries
    ),
    stepEntries: Array.isArray(normalizedInput.stepEntries)
      ? normalizedInput.stepEntries
          .map((entry) => {
            const dateKey = normalizeDateKey(entry?.date);
            const numericSteps = Number(entry?.steps);
            if (
              !dateKey ||
              !Number.isFinite(numericSteps) ||
              numericSteps < 0
            ) {
              return null;
            }
            return buildStepEntryRecord(dateKey, entry);
          })
          .filter(Boolean)
          .sort((a, b) => a.date.localeCompare(b.date))
      : defaults.stepEntries,
    stepPace: normalizeStepPace(normalizedInput.stepPace),
    customStepLengthCm: normalizeCustomStepLengthCm(
      normalizedInput.customStepLengthCm
    ),
    bodyFatTrackingEnabled:
      normalizedInput.bodyFatTrackingEnabled ?? defaults.bodyFatTrackingEnabled,
    smartTefEnabled:
      normalizedInput.smartTefEnabled ?? defaults.smartTefEnabled,
    smartTefFoodTefBurnEnabled:
      normalizedInput.smartTefFoodTefBurnEnabled ??
      defaults.smartTefFoodTefBurnEnabled,
    smartTefQuickEstimatesTargetMode:
      normalizedInput.smartTefQuickEstimatesTargetMode ??
      defaults.smartTefQuickEstimatesTargetMode,
    smartTefLiveCardTargetMode:
      normalizedInput.smartTefLiveCardTargetMode ??
      defaults.smartTefLiveCardTargetMode,
    foodSearchDefaultEntry: normalizeFoodSearchDefaultEntry(
      normalizedInput.foodSearchDefaultEntry,
      defaults.foodSearchDefaultEntry
    ),
    macroRecommendationSplit: normalizeMacroRecommendationSplit(
      normalizedInput.macroRecommendationSplit ??
        defaults.macroRecommendationSplit
    ),
    macroLocks: normalizeMacroLocks(
      normalizedInput.macroLocks ?? defaults.macroLocks
    ),
    calendarViewTab: normalizeCalendarViewTab(normalizedInput.calendarViewTab),
    adaptiveThermogenesisEnabled:
      normalizedInput.adaptiveThermogenesisEnabled ??
      defaults.adaptiveThermogenesisEnabled,
    adaptiveThermogenesisSmartMode:
      normalizedInput.adaptiveThermogenesisSmartMode ??
      defaults.adaptiveThermogenesisSmartMode,
    adaptiveThermogenesisSmoothingEnabled:
      normalizedInput.adaptiveThermogenesisSmoothingEnabled ??
      defaults.adaptiveThermogenesisSmoothingEnabled,
    adaptiveThermogenesisSmoothingMethod: ((): SmoothingMethod => {
      const normalized = String(
        normalizedInput.adaptiveThermogenesisSmoothingMethod ??
          defaults.adaptiveThermogenesisSmoothingMethod
      )
        .trim()
        .toLowerCase();

      return ADAPTIVE_THERMOGENESIS_SMOOTHING_METHODS.has(normalized)
        ? normalized
        : defaults.adaptiveThermogenesisSmoothingMethod;
    })(),
    adaptiveThermogenesisSmoothingWindowDays: (() => {
      const parsed = Number(
        normalizedInput.adaptiveThermogenesisSmoothingWindowDays
      );
      if (!Number.isFinite(parsed)) {
        return defaults.adaptiveThermogenesisSmoothingWindowDays;
      }

      return Math.min(
        Math.max(Math.round(parsed), MIN_ADAPTIVE_SMOOTHING_WINDOW_DAYS),
        MAX_ADAPTIVE_SMOOTHING_WINDOW_DAYS
      );
    })(),
    epocEnabled: normalizedInput.epocEnabled ?? defaults.epocEnabled,
    epocCarryoverHours: (() => {
      const parsed = Number(normalizedInput.epocCarryoverHours);
      if (!Number.isFinite(parsed)) {
        return defaults.epocCarryoverHours;
      }
      return Math.min(
        Math.max(Math.round(parsed), MIN_EPOC_CARRYOVER_HOURS),
        MAX_EPOC_CARRYOVER_HOURS
      );
    })(),
    customTdeeModifierEnabled: Boolean(
      normalizedInput.customTdeeModifierEnabled ??
      defaults.customTdeeModifierEnabled
    ),
    customTdeeModifierPercent: clampCustomTdeeModifierPercent(
      normalizedInput.customTdeeModifierPercent,
      defaults.customTdeeModifierPercent
    ),
    phaseLogV2: normalizedPhaseLogV2,
    phasePlans: normalizePhasePlans(normalizedInput.phasePlans),
    pinnedFoods: normalizeStringArray(
      normalizedInput.pinnedFoods,
      defaults.pinnedFoods
    ),
    pinnedCalorieTargets: normalizeStringArray(
      normalizedInput.pinnedCalorieTargets,
      defaults.pinnedCalorieTargets
    ),
    calorieTargetSelection: normalizeCalorieTargetSelection(
      normalizedInput.calorieTargetSelection,
      defaults.calorieTargetSelection
    ),
    pinnedCardioTypes: normalizeStringArray(
      normalizedInput.pinnedCardioTypes,
      defaults.pinnedCardioTypes
    ),
    foodFavourites: Array.isArray(normalizedInput.foodFavourites)
      ? normalizedInput.foodFavourites
      : defaults.foodFavourites,
    recipes: normalizeRecipes(normalizedInput.recipes),
    cachedFoods: Array.isArray(normalizedInput.cachedFoods)
      ? normalizeCachedFoodsForPersistence(normalizedInput.cachedFoods)
      : defaults.cachedFoods,
    dailySnapshots: normalizeDailySnapshots(
      normalizedInput.dailySnapshots ?? defaults.dailySnapshots
    ),
    dayNotes: normalizeDayNotes(normalizedInput.dayNotes),
    dailyNeatOverrides: normalizeDailyNeatOverrides(
      normalizedInput.dailyNeatOverrides ?? defaults.dailyNeatOverrides
    ),
    heartRateEntries: sortHeartRateEntries(
      normalizedInput.heartRateEntries ?? defaults.heartRateEntries
    ),
    heartRateTrackingEnabled: isHeartRateTrackingEnabled(normalizedInput),
    maxHeartRateCustom: normalizeMaxHeartRate(
      normalizedInput.maxHeartRateCustom
    ),
    vo2MaxCustom: normalizeVo2Max(normalizedInput.vo2MaxCustom),
    heartRateSyncEnabled: Boolean(
      normalizedInput.heartRateSyncEnabled ?? defaults.heartRateSyncEnabled
    ),
    heartRateSensor: normalizeHeartRateSensor(normalizedInput.heartRateSensor),
    notifications: normalizeNotificationSettings(normalizedInput.notifications),
  };
}

function buildStepEntryRecord(
  dateKey: DateKey,
  source: Untrusted<StepEntry>
): StepEntry {
  const entry: StepEntry = {
    date: dateKey,
    steps: Math.round(Number(source?.steps)),
    source: typeof source?.source === 'string' ? source.source : 'manual',
  };
  const distanceMeters = normalizeSyncedDistanceMeters(source?.distanceMeters);
  if (distanceMeters != null) {
    entry.distanceMeters = distanceMeters;
  }
  const flightsClimbed = normalizeFlightsClimbed(source?.flightsClimbed);
  if (flightsClimbed != null && flightsClimbed > 0) {
    entry.flightsClimbed = flightsClimbed;
  }
  return entry;
}

function normalizeHeartRateSensor(
  value: Untrusted<HeartRateSensor>
): HeartRateSensor | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const deviceId =
    typeof value.deviceId === 'string' ? value.deviceId.trim() : '';
  if (!deviceId) {
    return null;
  }
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  return { deviceId, name: name || 'Heart rate sensor' };
}
