import { getTodayDateKey } from './dateKeys.ts';
import { resolveGoalForDailyDelta } from '../../constants/goals/goalDefinitions.ts';
import type {
  AggressivenessBand,
  Phase,
  PhaseCreationMode,
  PhaseLog,
  PhaseLogInput,
  PhaseLogLinks,
  PhaseLogV2,
  PhaseStatus,
  PhaseTargetMetric,
  SmartCaloriePlan,
} from '../../types/phases.ts';
import type {
  DateKey,
  EntityId,
  SurplusKcal,
  Untrusted,
} from '../../types/primitives.ts';

/** A phase as an older version, an import or a form may have written it. */
type StoredPhase = Omit<Untrusted<Phase> & object, 'smartCaloriePlan'> & {
  smartCaloriePlan?: StoredCaloriePlan | null;
};
type StoredCaloriePlan = Omit<
  Untrusted<SmartCaloriePlan> & object,
  'components'
> & {
  components?: Untrusted<SmartCaloriePlan['components']>;
};
type StoredPhaseLog = Omit<Untrusted<PhaseLog> & object, 'links'> & {
  links?: Untrusted<PhaseLogLinks> & object;
};

/** Phase state before `normalizePhaseLogV2State` has settled it. */
export interface StoredPhaseLogV2 {
  version?: unknown;
  phasesById?: Record<EntityId, StoredPhase>;
  phaseOrder?: EntityId[];
  activePhaseId?: EntityId | null;
  logsById?: Record<string, StoredPhaseLog>;
  logIdsByPhaseId?: Record<EntityId, unknown>;
  logIdByPhaseDate?: unknown;
}

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const normalizeDateKey = (value: unknown): DateKey | null => {
  if (value == null) {
    return null;
  }

  const stringValue = typeof value === 'string' ? value : String(value);
  const trimmed = stringValue.trim();
  if (!DATE_KEY_REGEX.test(trimmed)) {
    return null;
  }

  return trimmed as DateKey;
};

export const PHASE_V2_VERSION = 2;

export const PHASE_STATUS: {
  DRAFT: 'draft';
  ACTIVE: 'active';
  COMPLETED: 'completed';
  ARCHIVED: 'archived';
} = {
  DRAFT: 'draft',
  ACTIVE: 'active',
  COMPLETED: 'completed',
  ARCHIVED: 'archived',
};

export const LOG_COMPLETION_STATUS: {
  EMPTY: 'empty';
  PARTIAL: 'partial';
  COMPLETE: 'complete';
} = {
  EMPTY: 'empty',
  PARTIAL: 'partial',
  COMPLETE: 'complete',
};

const getTodayDateString = () => getTodayDateKey();

const toGoalFamily = (goalType: unknown): Phase['goalFamily'] => {
  const key = String(goalType ?? '').toLowerCase();
  if (key.includes('bulk')) return 'bulk';
  if (key.includes('cut')) return 'cut';
  if (key === 'maintenance') return 'maintenance';
  return 'other';
};

const isActiveStatus = (status: PhaseStatus | undefined): boolean =>
  status === PHASE_STATUS.ACTIVE;

const normalizeTrainingSessionIds = (ids: unknown): EntityId[] =>
  Array.isArray(ids)
    ? (ids as EntityId[]).filter((id) => id != null && String(id).trim() !== '')
    : [];

const PHASE_CREATION_MODES = new Set(['goal', 'target']);
const CANONICAL_WEIGHT_AND_BODY_FAT_METRIC = 'weight_and_body_fat';
const LEGACY_WEIGHT_AND_BODY_FAT_METRIC = 'weight_and_bodyFat';
const PHASE_TARGET_METRICS = new Set([
  'weight',
  'bodyFat',
  CANONICAL_WEIGHT_AND_BODY_FAT_METRIC,
  LEGACY_WEIGHT_AND_BODY_FAT_METRIC,
]);
const PHASE_TARGET_BANDS = new Set(['strict', 'lenient', 'blocked']);

const normalizeCreationMode = (value: unknown): PhaseCreationMode => {
  const normalized = String(value ?? '').trim();
  return PHASE_CREATION_MODES.has(normalized)
    ? (normalized as PhaseCreationMode)
    : 'goal';
};

const normalizeTargetMetric = (
  value: unknown,
  creationMode: PhaseCreationMode
): PhaseTargetMetric | null => {
  if (creationMode !== 'target') {
    return null;
  }

  const normalized = String(value ?? '').trim();
  if (!PHASE_TARGET_METRICS.has(normalized)) {
    return null;
  }

  return normalized === LEGACY_WEIGHT_AND_BODY_FAT_METRIC
    ? CANONICAL_WEIGHT_AND_BODY_FAT_METRIC
    : (normalized as PhaseTargetMetric);
};

const normalizeTargetBand = (
  value: unknown,
  creationMode: PhaseCreationMode
): AggressivenessBand | null => {
  if (creationMode !== 'target') {
    return null;
  }

  const normalized = String(value ?? '').trim();
  return PHASE_TARGET_BANDS.has(normalized)
    ? (normalized as AggressivenessBand)
    : null;
};

const normalizeTargetBodyFat = (value: unknown): number | null => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric >= 100) {
    return null;
  }
  return Math.round(numeric * 10) / 10;
};

// "No target" is null. `Number(null)` is 0, so zero is rejected too, which also
// repairs phases already saved with a target weight of 0.
const normalizeTargetWeight = (value: unknown): number | null => {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
};

const normalizeSmartCaloriePlan = (
  value: StoredCaloriePlan | null | undefined,
  creationMode: PhaseCreationMode
): SmartCaloriePlan | null => {
  if (creationMode !== 'target' || !value || typeof value !== 'object') {
    return null;
  }

  const requiredDailyDeltaCalories = Number(value.requiredDailyDeltaCalories);
  const totalDeltaCalories = Number(value.totalDeltaCalories);
  const daySpan = Number(value.daySpan);

  return {
    requiredDailyDeltaCalories: (Number.isFinite(requiredDailyDeltaCalories)
      ? Math.round(requiredDailyDeltaCalories)
      : 0) as SurplusKcal,
    totalDeltaCalories: Number.isFinite(totalDeltaCalories)
      ? Math.round(totalDeltaCalories)
      : 0,
    daySpan: Number.isFinite(daySpan) && daySpan > 0 ? Math.round(daySpan) : 0,
    aggressivenessBand: normalizeTargetBand(value.aggressivenessBand, 'target'),
    startDate: normalizeDateKey(value.startDate),
    endDate: normalizeDateKey(value.endDate),
    components:
      value.components && typeof value.components === 'object'
        ? {
            weightDeltaKcal: Number.isFinite(
              Number(value.components.weightDeltaKcal)
            )
              ? Math.round(Number(value.components.weightDeltaKcal))
              : null,
            bodyFatDeltaKcal: Number.isFinite(
              Number(value.components.bodyFatDeltaKcal)
            )
              ? Math.round(Number(value.components.bodyFatDeltaKcal))
              : null,
          }
        : {
            weightDeltaKcal: null,
            bodyFatDeltaKcal: null,
          },
  };
};

export const createDefaultPhaseLogV2State = (): PhaseLogV2 => ({
  version: PHASE_V2_VERSION,
  phasesById: {},
  phaseOrder: [],
  activePhaseId: null,
  logsById: {},
  logIdsByPhaseId: {},
  logIdByPhaseDate: {},
});

const normalizeLinks = (
  rawLinks: NonNullable<Untrusted<PhaseLogLinks>> = {}
): PhaseLogLinks => ({
  weightEntryId:
    rawLinks.weightEntryId == null ||
    String(rawLinks.weightEntryId).trim() === ''
      ? null
      : String(rawLinks.weightEntryId),
  bodyFatEntryId:
    rawLinks.bodyFatEntryId == null ||
    String(rawLinks.bodyFatEntryId).trim() === ''
      ? null
      : String(rawLinks.bodyFatEntryId),
  nutritionDayKey:
    rawLinks.nutritionDayKey == null ||
    String(rawLinks.nutritionDayKey).trim() === ''
      ? null
      : String(rawLinks.nutritionDayKey),
  stepEntryId:
    rawLinks.stepEntryId == null || String(rawLinks.stepEntryId).trim() === ''
      ? null
      : String(rawLinks.stepEntryId),
  trainingSessionIds: normalizeTrainingSessionIds(rawLinks.trainingSessionIds),
});

const normalizeLogRecord = (
  log: StoredPhaseLog | null | undefined
): PhaseLog | null => {
  const normalizedDate = normalizeDateKey(log?.date);
  if (!normalizedDate) {
    return null;
  }

  const links = normalizeLinks(log?.links ?? {});
  const normalized: PhaseLog = {
    id: String(log?.id ?? ''),
    phaseId: log?.phaseId as EntityId,
    date: normalizedDate,
    links,
    notes: typeof log?.notes === 'string' ? log.notes : '',
    metadata:
      log?.metadata && typeof log.metadata === 'object'
        ? (log.metadata as PhaseLog['metadata'])
        : {},
    createdAt: Number.isFinite(log?.createdAt) ? log.createdAt : Date.now(),
    updatedAt: Number.isFinite(log?.updatedAt) ? log.updatedAt : Date.now(),
  };

  if (!normalized.id) {
    normalized.id = buildDailyLogId(normalized.phaseId, normalizedDate);
  }

  return normalized;
};

const normalizePhaseRecord = (phase: StoredPhase | null | undefined): Phase => {
  const creationMode = normalizeCreationMode(phase?.creationMode);
  const normalizedTargetWeight = normalizeTargetWeight(phase?.targetWeight);
  const normalizedTargetBodyFat = normalizeTargetBodyFat(phase?.targetBodyFat);
  const inferredTargetMetric =
    normalizedTargetWeight != null && normalizedTargetBodyFat != null
      ? CANONICAL_WEIGHT_AND_BODY_FAT_METRIC
      : normalizedTargetWeight != null
        ? 'weight'
        : normalizedTargetBodyFat != null
          ? 'bodyFat'
          : null;

  // A target phase's goal is whatever its planned daily change is, never a
  // stored label: older builds only knew Lean Bulk / Moderate Cut, so a
  // +692 kcal/day plan was saved as `bulking`. Read from the normalized plan
  // so normalizing twice gives the same goal.
  const smartCaloriePlan = normalizeSmartCaloriePlan(
    phase?.smartCaloriePlan,
    creationMode
  );
  const goalType = smartCaloriePlan
    ? resolveGoalForDailyDelta(smartCaloriePlan.requiredDailyDeltaCalories)
    : ((phase?.goalType || 'maintenance') as string);

  return {
    id: phase?.id as EntityId,
    name: (phase?.name || 'New Phase') as string,
    startDate: normalizeDateKey(phase?.startDate) || getTodayDateString(),
    endDate: normalizeDateKey(phase?.endDate) || null,
    goalType,
    goalFamily: toGoalFamily(goalType),
    creationMode,
    targetMetric:
      normalizeTargetMetric(phase?.targetMetric, creationMode) ??
      (creationMode === 'target' ? inferredTargetMetric : null),
    targetDateRequired:
      creationMode === 'target'
        ? Boolean(phase?.targetDateRequired ?? true)
        : false,
    targetAggressivenessBand:
      normalizeTargetBand(phase?.targetAggressivenessBand, creationMode) ??
      normalizeTargetBand(
        phase?.smartCaloriePlan?.aggressivenessBand,
        creationMode
      ),
    targetWeight: normalizedTargetWeight,
    targetBodyFat: normalizedTargetBodyFat,
    smartCaloriePlan,
    startingWeight: Number.isFinite(phase?.startingWeight)
      ? phase.startingWeight
      : null,
    status: Object.values(PHASE_STATUS).includes(phase?.status as PhaseStatus)
      ? (phase!.status as PhaseStatus)
      : PHASE_STATUS.DRAFT,
    color: (phase?.color || 'bg-accent-blue') as string,
    createdAt: Number.isFinite(phase?.createdAt) ? phase.createdAt : Date.now(),
    updatedAt: Number.isFinite(phase?.updatedAt) ? phase.updatedAt : Date.now(),
  };
};

const normalizeActivePhase = (
  state: PhaseLogV2,
  preferredActivePhaseId: EntityId | null = null
): PhaseLogV2 => {
  const next = {
    ...state,
    phasesById: { ...state.phasesById },
  };

  const availableIds = next.phaseOrder.filter((id) => next.phasesById[id]);
  const candidateActiveId =
    preferredActivePhaseId != null && next.phasesById[preferredActivePhaseId]
      ? preferredActivePhaseId
      : (availableIds.find((id) =>
          isActiveStatus(next.phasesById[id]?.status)
        ) ?? null);

  next.activePhaseId = candidateActiveId;

  availableIds.forEach((id) => {
    const current = next.phasesById[id];
    if (!current) return;

    if (candidateActiveId != null && id === candidateActiveId) {
      next.phasesById[id] = {
        ...current,
        status: PHASE_STATUS.ACTIVE,
      };
      return;
    }

    if (current.status === PHASE_STATUS.ACTIVE) {
      next.phasesById[id] = {
        ...current,
        status: PHASE_STATUS.COMPLETED,
        endDate: current.endDate || getTodayDateString(),
      };
    }
  });

  return next;
};

export const normalizePhaseLogV2State = (
  rawState: StoredPhaseLogV2 | null | undefined
): PhaseLogV2 => {
  if (!rawState || typeof rawState !== 'object') {
    return createDefaultPhaseLogV2State();
  }

  const base = createDefaultPhaseLogV2State();
  const phasesById: PhaseLogV2['phasesById'] = {};
  const phaseOrder = Array.isArray(rawState.phaseOrder)
    ? rawState.phaseOrder
    : [];

  phaseOrder.forEach((phaseId) => {
    const rawPhase = rawState.phasesById?.[phaseId];
    if (!rawPhase) return;
    phasesById[phaseId] = normalizePhaseRecord(rawPhase);
  });

  const logsById: PhaseLogV2['logsById'] = {};
  const logIdsByPhaseId: PhaseLogV2['logIdsByPhaseId'] = {};
  const logIdByPhaseDate: PhaseLogV2['logIdByPhaseDate'] = {};

  Object.entries(rawState.logIdsByPhaseId ?? {}).forEach(
    ([phaseId, phaseLogIds]) => {
      if (!Array.isArray(phaseLogIds)) {
        logIdsByPhaseId[phaseId] = [];
        return;
      }

      logIdsByPhaseId[phaseId] = [];
      (phaseLogIds as string[]).forEach((logId) => {
        const rawLog = rawState.logsById?.[logId];
        if (!rawLog) return;
        const normalized = normalizeLogRecord(rawLog);
        if (!normalized) return;

        logsById[normalized.id] = normalized;
        logIdsByPhaseId[phaseId].push(normalized.id);
        if (!logIdByPhaseDate[phaseId]) {
          logIdByPhaseDate[phaseId] = {};
        }
        logIdByPhaseDate[phaseId][normalized.date] = normalized.id;
      });
    }
  );

  const normalized = {
    ...base,
    version:
      Number(rawState.version) === PHASE_V2_VERSION
        ? PHASE_V2_VERSION
        : PHASE_V2_VERSION,
    phasesById,
    phaseOrder: phaseOrder.filter((id) => Boolean(phasesById[id])),
    logsById,
    logIdsByPhaseId,
    logIdByPhaseDate,
    activePhaseId: rawState.activePhaseId ?? null,
  };

  return normalizeActivePhase(normalized, normalized.activePhaseId);
};

export const buildDailyLogId = (phaseId: EntityId, date: DateKey): string =>
  `${phaseId}:${date}`;

export const deriveDailyLogStatus = (
  log: Pick<PhaseLog, 'links' | 'notes'> | null | undefined
): 'empty' | 'partial' | 'complete' => {
  if (!log) {
    return LOG_COMPLETION_STATUS.EMPTY;
  }

  const links = normalizeLinks(log.links);
  const hasPrimaryMetric =
    Boolean(links.weightEntryId) || Boolean(links.bodyFatEntryId);
  const hasSecondarySource =
    Boolean(links.nutritionDayKey) ||
    Boolean(links.stepEntryId) ||
    links.trainingSessionIds.length > 0 ||
    (typeof log.notes === 'string' && log.notes.trim().length > 0);

  if (hasPrimaryMetric && hasSecondarySource) {
    return LOG_COMPLETION_STATUS.COMPLETE;
  }

  if (hasPrimaryMetric || hasSecondarySource) {
    return LOG_COMPLETION_STATUS.PARTIAL;
  }

  return LOG_COMPLETION_STATUS.EMPTY;
};

export const upsertPhaseLogV2DailyLog = (
  rawState: StoredPhaseLogV2 | null | undefined,
  phaseId: EntityId,
  date: unknown,
  logData: PhaseLogInput = {}
): PhaseLogV2 => {
  const normalizedState = normalizePhaseLogV2State(rawState);
  const normalizedDate = normalizeDateKey(date);

  if (!phaseId || !normalizedDate || !normalizedState.phasesById[phaseId]) {
    return normalizedState;
  }

  const next = {
    ...normalizedState,
    logsById: { ...normalizedState.logsById },
    logIdsByPhaseId: {
      ...normalizedState.logIdsByPhaseId,
      [phaseId]: [...(normalizedState.logIdsByPhaseId[phaseId] ?? [])],
    },
    logIdByPhaseDate: {
      ...normalizedState.logIdByPhaseDate,
      [phaseId]: {
        ...(normalizedState.logIdByPhaseDate[phaseId] ?? {}),
      },
    },
  };

  const logId =
    next.logIdByPhaseDate[phaseId][normalizedDate] ||
    buildDailyLogId(phaseId, normalizedDate);
  const existingLog = next.logsById[logId];

  const linkPatch = normalizeLinks({
    ...(existingLog?.links ?? {}),
    weightEntryId:
      logData.weightEntryId ??
      logData.weightRef ??
      existingLog?.links?.weightEntryId,
    bodyFatEntryId:
      logData.bodyFatEntryId ??
      logData.bodyFatRef ??
      existingLog?.links?.bodyFatEntryId,
    nutritionDayKey:
      logData.nutritionDayKey ??
      logData.nutritionRef ??
      existingLog?.links?.nutritionDayKey,
    stepEntryId:
      logData.stepEntryId ?? logData.stepRef ?? existingLog?.links?.stepEntryId,
    trainingSessionIds:
      logData.trainingSessionIds ?? existingLog?.links?.trainingSessionIds,
  });

  next.logsById[logId] = {
    id: logId,
    phaseId,
    date: normalizedDate,
    links: linkPatch,
    notes:
      typeof logData.notes === 'string'
        ? logData.notes
        : (existingLog?.notes ?? ''),
    metadata: {
      ...(existingLog?.metadata ?? {}),
      ...(logData.metadata ?? {}),
    },
    createdAt: existingLog?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  };

  if (!next.logIdByPhaseDate[phaseId][normalizedDate]) {
    next.logIdByPhaseDate[phaseId][normalizedDate] = logId;
    next.logIdsByPhaseId[phaseId].push(logId);
  }

  return next;
};

export const removePhaseLogV2DailyLog = (
  rawState: StoredPhaseLogV2 | null | undefined,
  phaseId: EntityId,
  date: unknown
): PhaseLogV2 => {
  const normalizedState = normalizePhaseLogV2State(rawState);
  const normalizedDate = normalizeDateKey(date);

  if (!phaseId || !normalizedDate) {
    return normalizedState;
  }

  const logId = normalizedState.logIdByPhaseDate?.[phaseId]?.[normalizedDate];
  if (!logId) {
    return normalizedState;
  }

  const next = {
    ...normalizedState,
    logsById: { ...normalizedState.logsById },
    logIdsByPhaseId: {
      ...normalizedState.logIdsByPhaseId,
      [phaseId]: [...(normalizedState.logIdsByPhaseId[phaseId] ?? [])],
    },
    logIdByPhaseDate: {
      ...normalizedState.logIdByPhaseDate,
      [phaseId]: {
        ...(normalizedState.logIdByPhaseDate[phaseId] ?? {}),
      },
    },
  };

  delete next.logsById[logId];
  delete next.logIdByPhaseDate[phaseId][normalizedDate];
  next.logIdsByPhaseId[phaseId] = next.logIdsByPhaseId[phaseId].filter(
    (id) => id !== logId
  );

  return next;
};
