import { normalizeDateKey } from '../measurements/weight.js';
import { hasLoggedFood } from './dailySnapshots.js';

const GOAL_CUT_KEYS = new Set(['cutting', 'aggressive_cut']);
const GOAL_SURPLUS_KEYS = new Set(['bulking', 'aggressive_bulk']);

/**
 * Crude-mode correction milestones keyed by signed balance pressure.
 * `minPressure` is the threshold magnitude: a cut milestone applies when
 * `pressure <= -minPressure`, a surplus milestone when `pressure >= minPressure`.
 */
export const CRUDE_CUT_STAGES = [
  { minPressure: 3, kcal: -50 },
  { minPressure: 7, kcal: -100 },
  { minPressure: 14, kcal: -175 },
  { minPressure: 21, kcal: -250 },
];

export const CRUDE_SURPLUS_STAGES = [
  { minPressure: 7, kcal: 50 },
  { minPressure: 14, kcal: 100 },
  { minPressure: 21, kcal: 150 },
];

/**
 * Signed, asymmetric pressure accumulator for Crude mode. Each day's recorded
 * goal drives the pressure: cut days deepen it, surplus days unwind it fastest,
 * and maintenance days slowly decay it toward neutral, so an isolated goal
 * switch never resets weeks of accumulated adaptation. The lookback window is
 * capped at this many snapshots (kept in sync with the +/-28 pressure bounds).
 */
export const CRUDE_WINDOW_DAYS = 28;

// Each side of the split accumulator is bounded to [0, CRUDE_MAX_PRESSURE].
const CRUDE_MAX_PRESSURE = CRUDE_WINDOW_DAYS;
const CRUDE_CUT_DECAY_STEP = 1.0;
const CRUDE_CUT_RESET_VALUE = 1.0;
const CRUDE_SURPLUS_RECOVERY_STEP = 2.0;
const CRUDE_SURPLUS_ACCUMULATION_STEP = 0.75;
const CRUDE_MAINTENANCE_NEGATIVE_DECAY = 0.25;
const CRUDE_MAINTENANCE_POSITIVE_DECAY = 0.5;

const SMART_WINDOW_DAYS = 28;
const SMART_MIN_VALID_DAYS = 14;
const SMART_MIN_WEIGHT_ENTRIES = 4;

/**
 * Max allowed age (in days) of the newest weigh-in before the smart-mode
 * weight-trend signal is considered stale. Tune here; surfaced via the
 * `weight-data-stale` status reason.
 */
export const SMART_WEIGHT_STALENESS_MAX_AGE_DAYS = 3;
const MS_PER_DAY = 86_400_000;

const SMART_NOISE_FLOOR_KG = 0.15;
const SMART_SMOOTHING_DEFAULT_WINDOW_DAYS = 7;
const SMART_SMOOTHING_MIN_WINDOW_DAYS = 3;
const SMART_SMOOTHING_MAX_WINDOW_DAYS = 14;
const KCAL_PER_KG = 7700;
const MAX_CORRECTION_KCAL = 300;
const MIN_CORRECTION_KCAL = -300;

const clampCorrection = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 0;
  }

  return Math.max(MIN_CORRECTION_KCAL, Math.min(MAX_CORRECTION_KCAL, numeric));
};

const normalizeAdaptiveMode = (value) => {
  const normalized = String(value ?? '').trim();
  if (normalized === 'smart') {
    return 'smart';
  }
  if (normalized === 'crude') {
    return 'crude';
  }
  return 'off';
};

const toDateFromDateKey = (dateKey) => {
  const normalized = normalizeDateKey(dateKey);
  if (!normalized) {
    return null;
  }

  const date = new Date(`${normalized}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date;
};

const toDateKey = (date) => {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return null;
  }

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const buildWindowDateKeys = (dateKey, windowDays) => {
  const endDate = toDateFromDateKey(dateKey);
  if (!endDate) {
    return [];
  }

  const keys = [];
  for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
    const day = new Date(endDate);
    day.setUTCDate(day.getUTCDate() - offset);
    const dayKey = toDateKey(day);
    if (dayKey) {
      keys.push(dayKey);
    }
  }

  return keys;
};

/**
 * Resolves a snapshot's per-day goal to a crude direction. Accepts the
 * handoff-documented `selectedGoal` field first and falls back to the persisted
 * `goalAtSnapshot` for backward compatibility. Returns null for malformed or
 * unrecognised records so unknown days are simply skipped (never zero-filled).
 */
const normalizeSnapshotGoal = (snapshot) => {
  if (!snapshot || typeof snapshot !== 'object') {
    return null;
  }

  const raw = snapshot.selectedGoal ?? snapshot.goalAtSnapshot;
  const normalized = String(raw ?? '').trim();
  if (GOAL_CUT_KEYS.has(normalized)) {
    return 'cut';
  }
  if (GOAL_SURPLUS_KEYS.has(normalized)) {
    return 'surplus';
  }
  if (normalized === 'maintenance') {
    return 'maintenance';
  }
  return null;
};

/**
 * Signed, asymmetric pressure model for Crude mode, tracked as two non-negative
 * accumulators so branches read naturally per phase:
 *   - `cutPressure`      deficit depth (grows on cut days, shrinks on surplus/maintenance)
 *   - `surplusPressure`  surplus height (grows once a deficit is cleared, decays on maintenance)
 * At most one accumulator is ever non-zero, and their net (`surplus - cut`) is
 * what the milestone tiers consume. An isolated maintenance/refeed day decays
 * whichever side is active instead of resetting weeks of adaptation.
 */
const computeCrudePressureAccumulators = ({
  dailySnapshots,
  windowDateKeys,
}) => {
  let cutPressure = 0;
  let surplusPressure = 0;
  const dailyPressure = [];

  windowDateKeys.forEach((dateKey) => {
    const goal = normalizeSnapshotGoal(dailySnapshots?.[dateKey]);
    if (!goal) {
      return;
    }

    if (goal === 'cut') {
      // Leaving an active surplus resets to a fresh single cut day; otherwise
      // the cut side simply deepens by one.
      if (surplusPressure > 0) {
        cutPressure = CRUDE_CUT_RESET_VALUE;
        surplusPressure = 0;
      } else {
        cutPressure = Math.min(
          CRUDE_MAX_PRESSURE,
          cutPressure + CRUDE_CUT_DECAY_STEP
        );
      }
    } else if (goal === 'surplus') {
      // Surplus first unwinds any accumulated cut pressure quickly, then
      // starts building its own positive pressure.
      if (cutPressure > 0) {
        cutPressure = Math.max(0, cutPressure - CRUDE_SURPLUS_RECOVERY_STEP);
      } else {
        surplusPressure = Math.min(
          CRUDE_MAX_PRESSURE,
          surplusPressure + CRUDE_SURPLUS_ACCUMULATION_STEP
        );
      }
    } else {
      // Maintenance decays whichever side is active toward zero (slower out of
      // a deficit than surplus, faster out of a surplus).
      if (cutPressure > 0) {
        cutPressure = Math.max(
          0,
          cutPressure - CRUDE_MAINTENANCE_NEGATIVE_DECAY
        );
      } else if (surplusPressure > 0) {
        surplusPressure = Math.max(
          0,
          surplusPressure - CRUDE_MAINTENANCE_POSITIVE_DECAY
        );
      }
    }

    dailyPressure.push({
      date: dateKey,
      goal,
      cutPressure: Math.round(cutPressure * 100) / 100,
      surplusPressure: Math.round(surplusPressure * 100) / 100,
    });
  });

  return { cutPressure, surplusPressure, dailyPressure };
};

const resolveCrudeMilestone = (stages, cutPressure, surplusPressure) => {
  if (cutPressure > 0) {
    let milestone = null;
    (stages?.cut ?? []).forEach((stage) => {
      if (cutPressure >= stage.minPressure) {
        milestone = stage;
      }
    });
    return milestone;
  }

  if (surplusPressure > 0) {
    let milestone = null;
    (stages?.surplus ?? []).forEach((stage) => {
      if (surplusPressure >= stage.minPressure) {
        milestone = stage;
      }
    });
    return milestone;
  }

  return null;
};

/**
 * Crude-mode core: evaluates the split (cut/surplus) pressure accumulators
 * across up to CRUDE_WINDOW_DAYS of daily snapshots ending at `dateKey`, maps
 * the dominant accumulator to the correction milestone, and exposes the signed
 * net (`surplus - cut`) for the public API/UI. Deterministic and strictly
 * goal-driven — never reads intake, energy balance, or weight logs.
 */
const computeCrudeCorrection = ({ dateKey, dailySnapshots, selectedGoal }) => {
  const windowDateKeys = buildWindowDateKeys(dateKey, CRUDE_WINDOW_DAYS);
  if (!windowDateKeys.length) {
    return {
      mode: 'crude',
      correction: 0,
      active: false,
      insufficientData: false,
      confidence: 0,
      signal: null,
      details: {
        reason: 'invalid-date',
      },
    };
  }

  const { cutPressure, surplusPressure, dailyPressure } =
    computeCrudePressureAccumulators({
      dailySnapshots,
      windowDateKeys,
    });
  const roundedCutPressure = Math.round(cutPressure * 100) / 100;
  const roundedSurplusPressure = Math.round(surplusPressure * 100) / 100;
  const balancePressure =
    Math.round((surplusPressure - cutPressure) * 100) / 100;
  const isCut = GOAL_CUT_KEYS.has(selectedGoal);
  const isSurplus = GOAL_SURPLUS_KEYS.has(selectedGoal);
  const milestone = resolveCrudeMilestone(
    { cut: CRUDE_CUT_STAGES, surplus: CRUDE_SURPLUS_STAGES },
    roundedCutPressure,
    roundedSurplusPressure
  );
  const correction = clampCorrection(milestone?.kcal ?? 0);

  return {
    mode: 'crude',
    correction,
    active: milestone !== null,
    insufficientData: false,
    confidence: milestone ? 1 : 0,
    signal: {
      balancePressure,
      cutPressure: roundedCutPressure,
      surplusPressure: roundedSurplusPressure,
      windowDays: dailyPressure.length,
    },
    details: {
      // Current-goal type for display; the milestone carries the actual
      // adaptation direction so a maintenance/surplus day keeps its history.
      goalType: isCut ? 'cut' : isSurplus ? 'surplus' : 'maintenance',
      balancePressure,
      cutPressure: roundedCutPressure,
      surplusPressure: roundedSurplusPressure,
      windowDays: dailyPressure.length,
      windowStart: windowDateKeys[0],
      windowEnd: windowDateKeys[windowDateKeys.length - 1],
      milestone: milestone ?? null,
      dailyPressure,
    },
  };
};

const normalizeSmoothingWindowDays = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return SMART_SMOOTHING_DEFAULT_WINDOW_DAYS;
  }

  return Math.min(
    SMART_SMOOTHING_MAX_WINDOW_DAYS,
    Math.max(SMART_SMOOTHING_MIN_WINDOW_DAYS, Math.round(parsed))
  );
};

const normalizeSmoothingMethod = (value) => {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();

  return normalized === 'sma' ? 'sma' : 'ema';
};

const smoothWeightSeries = (values, { enabled, method, windowDays }) => {
  if (!enabled || values.length < 3) {
    return values;
  }

  const safeWindowDays = normalizeSmoothingWindowDays(windowDays);
  if (safeWindowDays <= 1) {
    return values;
  }

  if (normalizeSmoothingMethod(method) === 'sma') {
    return values.map((_, index) => {
      const start = Math.max(0, index - safeWindowDays + 1);
      const slice = values.slice(start, index + 1);
      return slice.reduce((sum, value) => sum + value, 0) / slice.length;
    });
  }

  const alpha = 2 / (safeWindowDays + 1);
  const smoothed = [];
  let previous = values[0];

  values.forEach((value, index) => {
    if (index === 0) {
      smoothed.push(value);
      return;
    }

    previous = alpha * value + (1 - alpha) * previous;
    smoothed.push(previous);
  });

  return smoothed;
};

const computeWeightSlopeKgPerDay = (
  weightEntries = [],
  smoothing = {
    enabled: false,
    method: 'ema',
    windowDays: SMART_SMOOTHING_DEFAULT_WINDOW_DAYS,
  }
) => {
  const points = weightEntries
    .map((entry) => {
      const date = toDateFromDateKey(entry?.date);
      const weight = Number(entry?.weight);
      if (!date || !Number.isFinite(weight)) {
        return null;
      }

      return {
        x: date.getTime(),
        y: weight,
      };
    })
    .filter(Boolean);

  const n = points.length;
  if (n < 2) {
    return null;
  }

  const sortedPoints = [...points].sort((a, b) => a.x - b.x);
  const yValues = sortedPoints.map((point) => point.y);
  const smoothedValues = smoothWeightSeries(yValues, smoothing);

  const preparedPoints = sortedPoints.map((point, index) => ({
    x: point.x,
    y: smoothedValues[index],
  }));

  const meanX = preparedPoints.reduce((sum, point) => sum + point.x, 0) / n;
  const meanY = preparedPoints.reduce((sum, point) => sum + point.y, 0) / n;

  const numerator = preparedPoints.reduce(
    (sum, point) => sum + (point.x - meanX) * (point.y - meanY),
    0
  );
  const denominator = preparedPoints.reduce(
    (sum, point) => sum + (point.x - meanX) ** 2,
    0
  );

  if (denominator === 0) {
    return null;
  }

  return (numerator / denominator) * MS_PER_DAY;
};

const getSmartWindowRecords = ({ dailySnapshots, windowDateKeys }) =>
  windowDateKeys.reduce((records, key) => {
    const snapshot = dailySnapshots?.[key];
    if (!snapshot || typeof snapshot !== 'object') {
      return records;
    }

    const intake = Number(snapshot.intake);
    const baselineTdee = Number(snapshot.baselineTdee ?? snapshot.tdee);
    if (!hasLoggedFood(snapshot) || !Number.isFinite(baselineTdee)) {
      return records;
    }

    records.push({
      date: key,
      intake,
      baselineTdee,
      energyBalance: intake - baselineTdee,
    });
    return records;
  }, []);

/**
 * Days between the newest weigh-in and `referenceDateKey` (0 = same day).
 * Returns null when there are no valid weigh-ins or the reference is invalid.
 */
const resolveLatestWeightEntryAgeDays = (weightEntries, referenceDateKey) => {
  const referenceKey = normalizeDateKey(referenceDateKey);
  if (!referenceKey) {
    return null;
  }

  let latestKey = null;
  (Array.isArray(weightEntries) ? weightEntries : []).forEach((entry) => {
    const normalized = normalizeDateKey(entry?.date);
    if (normalized && (!latestKey || normalized > latestKey)) {
      latestKey = normalized;
    }
  });
  if (!latestKey) {
    return null;
  }

  const diffDays = Math.round(
    (Date.parse(`${referenceKey}T00:00:00Z`) -
      Date.parse(`${latestKey}T00:00:00Z`)) /
      MS_PER_DAY
  );
  return Number.isFinite(diffDays) ? Math.max(0, diffDays) : null;
};

export const getAdaptiveThermogenesisSmartModeDataStatus = ({
  dateKey,
  dailySnapshots,
  weightEntries,
}) => {
  const windowDateKeys = buildWindowDateKeys(dateKey, SMART_WINDOW_DAYS);
  const latestWeightEntryAgeDays = resolveLatestWeightEntryAgeDays(
    weightEntries,
    dateKey
  );
  if (windowDateKeys.length === 0) {
    return {
      isSufficient: false,
      reason: 'invalid-date',
      windowDays: SMART_WINDOW_DAYS,
      minValidDays: SMART_MIN_VALID_DAYS,
      minWeightEntries: SMART_MIN_WEIGHT_ENTRIES,
      stalenessMaxAgeDays: SMART_WEIGHT_STALENESS_MAX_AGE_DAYS,
      validDays: 0,
      weightEntriesUsed: 0,
      latestWeightEntryAgeDays,
      windowStart: null,
      windowEnd: null,
    };
  }

  const windowStart = windowDateKeys[0];
  const windowEnd = windowDateKeys[windowDateKeys.length - 1];
  const records = getSmartWindowRecords({
    dailySnapshots,
    windowDateKeys,
  });
  const windowWeightEntries = (
    Array.isArray(weightEntries) ? weightEntries : []
  ).filter((entry) => {
    const normalized = normalizeDateKey(entry?.date);
    return normalized && normalized >= windowStart && normalized <= windowEnd;
  });

  // Staleness gate: the newest weigh-in must be recent enough for the
  // weight-slope signal to describe current behaviour, regardless of how
  // many historical entries exist inside the window.
  if (
    Number.isFinite(latestWeightEntryAgeDays) &&
    latestWeightEntryAgeDays > SMART_WEIGHT_STALENESS_MAX_AGE_DAYS
  ) {
    return {
      isSufficient: false,
      reason: 'weight-data-stale',
      windowDays: SMART_WINDOW_DAYS,
      minValidDays: SMART_MIN_VALID_DAYS,
      minWeightEntries: SMART_MIN_WEIGHT_ENTRIES,
      stalenessMaxAgeDays: SMART_WEIGHT_STALENESS_MAX_AGE_DAYS,
      validDays: records.length,
      weightEntriesUsed: windowWeightEntries.length,
      latestWeightEntryAgeDays,
      windowStart,
      windowEnd,
    };
  }

  if (records.length < SMART_MIN_VALID_DAYS) {
    return {
      isSufficient: false,
      reason: 'insufficient-intake-days',
      windowDays: SMART_WINDOW_DAYS,
      minValidDays: SMART_MIN_VALID_DAYS,
      minWeightEntries: SMART_MIN_WEIGHT_ENTRIES,
      stalenessMaxAgeDays: SMART_WEIGHT_STALENESS_MAX_AGE_DAYS,
      validDays: records.length,
      weightEntriesUsed: windowWeightEntries.length,
      latestWeightEntryAgeDays,
      windowStart,
      windowEnd,
    };
  }

  if (windowWeightEntries.length < SMART_MIN_WEIGHT_ENTRIES) {
    return {
      isSufficient: false,
      reason: 'insufficient-weight-entries',
      windowDays: SMART_WINDOW_DAYS,
      minValidDays: SMART_MIN_VALID_DAYS,
      minWeightEntries: SMART_MIN_WEIGHT_ENTRIES,
      stalenessMaxAgeDays: SMART_WEIGHT_STALENESS_MAX_AGE_DAYS,
      validDays: records.length,
      weightEntriesUsed: windowWeightEntries.length,
      latestWeightEntryAgeDays,
      windowStart,
      windowEnd,
    };
  }

  return {
    isSufficient: true,
    reason: null,
    windowDays: SMART_WINDOW_DAYS,
    minValidDays: SMART_MIN_VALID_DAYS,
    minWeightEntries: SMART_MIN_WEIGHT_ENTRIES,
    stalenessMaxAgeDays: SMART_WEIGHT_STALENESS_MAX_AGE_DAYS,
    validDays: records.length,
    weightEntriesUsed: windowWeightEntries.length,
    latestWeightEntryAgeDays,
    windowStart,
    windowEnd,
  };
};

const computeSmartCorrection = ({
  dateKey,
  dailySnapshots,
  weightEntries,
  selectedGoal,
  smoothing = {
    enabled: false,
    method: 'ema',
    windowDays: SMART_SMOOTHING_DEFAULT_WINDOW_DAYS,
  },
}) => {
  const dataStatus = getAdaptiveThermogenesisSmartModeDataStatus({
    dateKey,
    dailySnapshots,
    weightEntries,
  });

  if (!dataStatus.isSufficient) {
    return {
      correction: 0,
      active: false,
      insufficientData: true,
      confidence: 0,
      signal: null,
      details: {
        reason: dataStatus.reason ?? 'insufficient-data',
        validDays: dataStatus.validDays,
        weightEntriesUsed: dataStatus.weightEntriesUsed,
        minValidDays: dataStatus.minValidDays,
        minWeightEntries: dataStatus.minWeightEntries,
        stalenessMaxAgeDays: dataStatus.stalenessMaxAgeDays,
        latestWeightEntryAgeDays: dataStatus.latestWeightEntryAgeDays,
        windowStart: dataStatus.windowStart,
        windowEnd: dataStatus.windowEnd,
      },
    };
  }

  const windowDateKeys = buildWindowDateKeys(dateKey, SMART_WINDOW_DAYS);
  const windowStart = dataStatus.windowStart;
  const windowEnd = dataStatus.windowEnd;

  const records = getSmartWindowRecords({
    dailySnapshots,
    windowDateKeys,
  });

  const windowWeightEntries = (
    Array.isArray(weightEntries) ? weightEntries : []
  ).filter((entry) => {
    const normalized = normalizeDateKey(entry?.date);
    return normalized && normalized >= windowStart && normalized <= windowEnd;
  });

  const cumulativeEnergyBalance = records.reduce(
    (sum, record) => sum + record.energyBalance,
    0
  );
  const expectedWeightDeltaKg = cumulativeEnergyBalance / KCAL_PER_KG;
  const observedSlopeKgPerDay = computeWeightSlopeKgPerDay(
    windowWeightEntries,
    smoothing
  );

  if (!Number.isFinite(observedSlopeKgPerDay)) {
    return {
      correction: 0,
      active: false,
      insufficientData: true,
      confidence: 0,
      signal: null,
      details: {
        reason: 'weight-slope-unavailable',
      },
    };
  }

  const observedWeightDeltaKg = observedSlopeKgPerDay * SMART_WINDOW_DAYS;
  const divergenceKg = observedWeightDeltaKg - expectedWeightDeltaKg;
  const divergenceKcalPerDay = (divergenceKg * KCAL_PER_KG) / SMART_WINDOW_DAYS;
  const suppressedSignal =
    Math.abs(divergenceKg) < SMART_NOISE_FLOOR_KG ? 0 : divergenceKcalPerDay;
  const rawCorrection = clampCorrection(-suppressedSignal);

  const loggingCompleteness = records.length / SMART_WINDOW_DAYS;
  const weightDensity = Math.min(windowWeightEntries.length / 8, 1);
  const confidence = Math.min(
    1,
    loggingCompleteness * 0.65 + weightDensity * 0.35
  );

  return {
    correction: Math.round(rawCorrection),
    active: Math.abs(rawCorrection) >= 10,
    insufficientData: false,
    confidence: Math.round(confidence * 100) / 100,
    signal: {
      expectedWeightDeltaKg: Math.round(expectedWeightDeltaKg * 100) / 100,
      observedWeightDeltaKg: Math.round(observedWeightDeltaKg * 100) / 100,
      divergenceKg: Math.round(divergenceKg * 100) / 100,
      rawKcalPerDay: Math.round(divergenceKcalPerDay),
      appliedKcalPerDay: Math.round(suppressedSignal),
      noiseSuppressed: Math.abs(divergenceKg) < SMART_NOISE_FLOOR_KG,
      validDays: records.length,
      weightEntriesUsed: windowWeightEntries.length,
      smoothingEnabled: Boolean(smoothing?.enabled),
      smoothingMethod: normalizeSmoothingMethod(smoothing?.method),
      smoothingWindowDays: normalizeSmoothingWindowDays(smoothing?.windowDays),
    },
    details: {
      windowStart,
      windowEnd,
      cumulativeEnergyBalance: Math.round(cumulativeEnergyBalance),
      expectedRateKgPerWeek:
        Math.round((expectedWeightDeltaKg / 4) * 100) / 100,
      observedRateKgPerWeek: Math.round(observedSlopeKgPerDay * 700) / 100,
      goalType: GOAL_CUT_KEYS.has(selectedGoal)
        ? 'cut'
        : GOAL_SURPLUS_KEYS.has(selectedGoal)
          ? 'surplus'
          : 'maintenance',
    },
  };
};

export const resolveAdaptiveThermogenesisMode = ({
  userData,
  adaptiveThermogenesisContext,
}) => {
  const contextMode = normalizeAdaptiveMode(adaptiveThermogenesisContext?.mode);
  if (contextMode !== 'off') {
    return contextMode;
  }

  const enabled =
    adaptiveThermogenesisContext?.enabled ??
    Boolean(userData?.adaptiveThermogenesisEnabled);

  if (!enabled) {
    return 'off';
  }

  return userData?.adaptiveThermogenesisSmartMode ? 'smart' : 'crude';
};

export const computeAdaptiveThermogenesis = ({
  mode,
  selectedGoal,
  dateKey,
  dailySnapshots,
  weightEntries,
  adaptiveSmoothingEnabled,
  adaptiveSmoothingMethod,
  adaptiveSmoothingWindowDays,
}) => {
  const normalizedMode = normalizeAdaptiveMode(mode);

  if (normalizedMode === 'off') {
    return {
      mode: 'off',
      correction: 0,
      active: false,
      insufficientData: false,
      confidence: 0,
      signal: null,
      details: null,
    };
  }

  const isCut = GOAL_CUT_KEYS.has(selectedGoal);
  const isSurplus = GOAL_SURPLUS_KEYS.has(selectedGoal);

  if (normalizedMode === 'crude') {
    // Crude is strictly goal-driven (snapshot per-day goals only) and stays
    // active even when the current goal is maintenance, so isolated refeed
    // days decay pressure instead of discarding accumulated adaptation.
    return computeCrudeCorrection({ dateKey, dailySnapshots, selectedGoal });
  }

  if (!isCut && !isSurplus) {
    return {
      mode: 'smart',
      correction: 0,
      active: false,
      insufficientData: false,
      confidence: 0,
      signal: null,
      details: {
        reason: 'maintenance-goal',
      },
    };
  }

  return {
    mode: 'smart',
    ...computeSmartCorrection({
      dateKey,
      dailySnapshots,
      weightEntries,
      selectedGoal,
      smoothing: {
        enabled: Boolean(adaptiveSmoothingEnabled),
        method: normalizeSmoothingMethod(adaptiveSmoothingMethod),
        windowDays: normalizeSmoothingWindowDays(adaptiveSmoothingWindowDays),
      },
    }),
  };
};
