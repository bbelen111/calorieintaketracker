/**
 * Turns a workout read from the health store into a session draft (pure;
 * Node-tested in tests/utils/workoutImport.test.js). The reads live in
 * services/workoutImport.js.
 *
 * An import only prefills a draft: the user reviews and saves it. A value the
 * health store did not provide stays absent, so it is never mistaken for a
 * measured zero.
 */
import {
  INDOOR_WORKOUT_CARDIO_TYPE,
  STRENGTH_WORKOUT_TYPES,
  WORKOUT_TYPE_TO_CARDIO_TYPE,
} from '../../constants/health/workoutTypeMap.js';
import {
  applyHeartRateSummary,
  clearHeartRateFields,
} from '../calculations/sessionHeartRate.js';
import {
  getDateKeyFromEpochMs,
  getTimeOfDayFromEpochMs,
} from '../formatting/time.js';
import { aggregateQuantityBySourceDetailed } from '../healthConnectWindow.js';
import { clipIntervals, getOverlapMs } from './intervals.js';
import { buildStoredRoute } from './routePolyline.js';
import { sanitizeCardioMetrics } from './sessionFields.js';
import {
  averageOverActiveTime,
  buildTelemetry,
  getActiveSegments,
} from './telemetry.js';

/** The `heartRateSource` of every health store, HealthKit included. */
const HEALTH_STORE_SOURCE = 'healthConnect';

/** Cardio type key for a workout, or null when the user should pick. */
export const mapWorkoutTypeToCardioType = (
  workoutType,
  cardioTypes = {},
  isIndoor = false
) => {
  const key =
    (isIndoor && INDOOR_WORKOUT_CARDIO_TYPE[workoutType]) ||
    WORKOUT_TYPE_TO_CARDIO_TYPE[workoutType];
  return key && cardioTypes?.[key] ? key : null;
};

export const isStrengthWorkout = (workoutType) =>
  STRENGTH_WORKOUT_TYPES.has(workoutType);

/**
 * Active and paused time. Known pauses decide; without them, HealthKit's
 * duration already leaves the pauses out, while Health Connect's covers the
 * whole window.
 *
 * @param {Array<{ startMs: number, endMs: number }>} pauses
 */
export const resolveWorkoutTiming = (workout, pauses = []) => {
  const { startMs, endMs, durationSeconds } = workout;
  const clipped = clipIntervals(pauses, startMs, endMs);
  const elapsedSeconds = Math.max(1, Math.round((endMs - startMs) / 1000));
  const unreportedSeconds =
    elapsedSeconds - (durationSeconds ?? elapsedSeconds);
  const pausedSeconds =
    clipped.length > 0
      ? Math.round(getOverlapMs(clipped, startMs, endMs) / 1000)
      : // One second is rounding, not a pause.
        unreportedSeconds > 1
        ? unreportedSeconds
        : 0;
  const activeDurationSeconds = Math.max(1, elapsedSeconds - pausedSeconds);
  return {
    activeDurationSeconds,
    pausedSeconds: elapsedSeconds - activeDurationSeconds,
    pauses: clipped,
  };
};

/** The share of each record that falls inside the window, summed. */
const sumWithinWindow = (samples, startMs, endMs) =>
  samples.reduce((sum, sample) => {
    const from = Date.parse(sample.startDate);
    const to = Date.parse(sample.endDate ?? sample.startDate);
    const value = Number(sample.value);
    if (!Number.isFinite(from) || !Number.isFinite(value)) {
      return sum;
    }
    if (!(to > from)) {
      return from >= startMs && from < endMs ? sum + value : sum;
    }
    return (
      sum + (value * getOverlapMs([{ startMs, endMs }], from, to)) / (to - from)
    );
  }, 0);

const getSourceKey = (sample) =>
  sample.sourceId || sample.sourceName || 'unknown';

/**
 * Steps and floors counted during the workout, from the source the daily step
 * total uses (the one with the most steps that day): only steps that are in
 * the daily total may be taken out of it. No samples at all means "unknown";
 * a day with samples but none in the window is a real 0.
 *
 * @param {{ stepSamples: object[] | null, floorSamples: object[] | null }} day
 *   every record of the workout's local day
 */
export const resolveWorkoutCounts = (
  { startMs, endMs },
  { stepSamples, floorSamples }
) => {
  const steps = aggregateQuantityBySourceDetailed({ samples: stepSamples });
  const floors = aggregateQuantityBySourceDetailed({ samples: floorSamples });
  const countFrom = (samples, sourceKey) =>
    Math.round(
      sumWithinWindow(
        samples.filter((sample) => getSourceKey(sample) === sourceKey),
        startMs,
        endMs
      )
    );

  const counts = {};
  if (steps.hasSamples) {
    counts.recordedSteps = countFrom(stepSamples, steps.sourceKey);
    counts.recordedStepsSource = steps.sourceKey;
  }
  if (floors.hasSamples) {
    counts.floorsClimbed = countFrom(
      floorSamples,
      floors.bySource[steps.sourceKey] > 0 ? steps.sourceKey : floors.sourceKey
    );
  }
  return counts;
};

/** Seconds of active time between the workout's start and an instant. */
const toActiveOffsetSeconds = (epochMs, startMs, pauses) =>
  Math.max(
    0,
    Math.round(
      (epochMs - startMs - getOverlapMs(pauses, startMs, epochMs)) / 1000
    )
  );

const buildLaps = (laps, { startMs, endMs }, pauses) =>
  (laps ?? []).map(({ startMs: lapStart, endMs: lapEnd, ...lap }) => {
    const from = toActiveOffsetSeconds(lapStart, startMs, pauses);
    return {
      ...lap,
      startOffsetSeconds: from,
      durationSeconds:
        toActiveOffsetSeconds(Math.min(lapEnd, endMs), startMs, pauses) - from,
    };
  });

const getChannelMax = (values) => {
  const known = (values ?? []).filter(Number.isFinite);
  return known.length > 0 ? Math.max(...known) : null;
};

/**
 * Everything one workout contributes to a session, not yet tied to a draft.
 *
 * @param {object} params.workout from `readWorkoutsForDate`
 * @param {object} params.native from `readWorkoutDetails`
 * @param {object} params.timing from `resolveWorkoutTiming`
 * @param {object | null} params.heartRate from `readSessionHeartRate`
 * @param {object} params.counts from `resolveWorkoutCounts`
 */
export const buildWorkoutImport = ({
  workout,
  native,
  timing,
  heartRate,
  counts,
  platform,
  nowMs = Date.now(),
}) => {
  const laps = buildLaps(
    native.laps.length > 0 ? native.laps : workout.laps,
    workout,
    timing.pauses
  );
  const segments = getActiveSegments(workout, timing.pauses);
  const telemetry = buildTelemetry(segments, {
    hr: heartRate?.samples.map((sample) => [
      Date.parse(sample.startDate),
      Number(sample.value),
    ]),
    speedMps: native.speed,
    altitudeM: native.route.map(({ timeMs, altitude }) => [timeMs, altitude]),
    powerW: native.power,
  });
  const route = buildStoredRoute(
    segments.map(({ startMs, endMs }) =>
      native.route.filter(({ timeMs }) => timeMs >= startMs && timeMs <= endMs)
    ),
    platform
  );
  return {
    workout,
    timing,
    heartRate,
    title: native.title ?? workout.title ?? null,
    notes: native.notes,
    metrics: sanitizeCardioMetrics({
      distanceMeters: workout.distanceMeters ?? native.distanceMeters,
      elevationGainMeters: native.elevationGainMeters,
      maxSpeedMps: getChannelMax(telemetry?.speedMps),
      avgPowerWatts: averageOverActiveTime(segments, native.power),
      ...counts,
      lapsCount: laps.length || null,
    }),
    importMeta: {
      platform,
      sourceApp: workout.sourceId,
      sourceLabel: workout.sourceName,
      rawWorkoutType: workout.workoutType,
      sourceCalories: workout.totalEnergyBurned,
      importedAt: nowMs,
    },
    details: {
      laps,
      telemetry,
      route,
      pauseIntervals: timing.pauses.map(({ startMs, endMs }) => ({
        pausedAt: startMs,
        resumedAt: endMs,
      })),
    },
  };
};

/**
 * Fills a draft from an import. The previous import's metrics, details and
 * watch heart rate go; a heart rate the user typed stays until the new
 * workout brings its own. Keeps the draft's type when the workout has no
 * honest match.
 */
export const applyWorkoutImport = (
  draft,
  imported,
  { kind, cardioTypes } = {}
) => {
  const { workout, timing, heartRate, title, notes, metrics } = imported;
  const next = {
    ...(draft.heartRateSource === HEALTH_STORE_SOURCE
      ? { ...clearHeartRateFields(draft), effortType: 'intensity' }
      : draft),
    date: getDateKeyFromEpochMs(workout.startMs),
    startTime: getTimeOfDayFromEpochMs(workout.startMs),
    startedAt: workout.startMs,
    activeDurationSeconds: timing.activeDurationSeconds,
    pausedSeconds: timing.pausedSeconds,
    healthWorkoutId: workout.id,
    importMeta: imported.importMeta,
    pendingDetails: imported.details,
  };
  if (title) {
    next.title = title;
  }
  if (notes) {
    next.notes = notes;
  }
  if (kind === 'cardio') {
    next.type =
      mapWorkoutTypeToCardioType(
        workout.workoutType,
        cardioTypes,
        workout.isIndoor
      ) ?? draft.type;
    next.metrics = metrics;
  }
  return heartRate
    ? applyHeartRateSummary(next, heartRate.summary, HEALTH_STORE_SOURCE)
    : next;
};
