/**
 * Turns a workout read from the health store into a session draft (pure;
 * Node-tested in tests/utils/workoutImport.test.ts). The reads live in
 * services/workoutImport.ts.
 *
 * An import only prefills a draft: the user reviews and saves it. A value the
 * health store did not provide stays absent, so it is never mistaken for a
 * measured zero.
 */
import {
  INDOOR_WORKOUT_CARDIO_TYPE,
  STRENGTH_WORKOUT_TYPES,
  WORKOUT_TYPE_TO_CARDIO_TYPE,
} from '../../constants/health/workoutTypeMap.ts';
import {
  applyHeartRateSummary,
  clearHeartRateFields,
} from '../calculations/sessionHeartRate.ts';
import {
  getDateKeyFromEpochMs,
  getTimeOfDayFromEpochMs,
} from '../formatting/time.ts';
import { aggregateQuantityBySourceDetailed } from '../healthConnectWindow.ts';
import { clipIntervals, getOverlapMs } from './intervals.ts';
import { buildStoredRoute } from './routePolyline.ts';
import { sanitizeCardioMetrics } from './sessionFields.ts';
import {
  averageOverActiveTime,
  buildTelemetry,
  getActiveSegments,
} from './telemetry.ts';
import type {
  CardioMetrics,
  CardioTypeCatalog,
  GeoPoint,
  HeartRateSource,
  SessionDetails,
  SessionDraft,
  SessionImportMeta,
  SessionLap,
  SessionTiming,
  TelemetrySample,
  TimeWindow,
} from '../../types/sessions.ts';
import type { SessionHeartRateSummary } from '../calculations/heartRate.ts';

interface WorkoutLap
  extends
    TimeWindow,
    Omit<SessionLap, 'startOffsetSeconds' | 'durationSeconds'> {}

/** A workout as `readWorkoutsForDate` lists it; `null` = not recorded. */
export interface HealthWorkout extends TimeWindow {
  id: string;
  workoutType: string;
  durationSeconds?: number | null;
  /** Whole minutes, for display and the unimported-workout reminder. */
  durationMinutes?: number;
  distanceMeters?: number | null;
  totalEnergyBurned?: number | null;
  sourceName?: string | null;
  sourceId?: string | null;
  title?: string | null;
  isIndoor?: boolean;
  laps?: WorkoutLap[] | null;
}

/** What `readWorkoutDetails` adds to it. */
export interface HealthWorkoutDetails {
  title: string | null;
  notes: string | null;
  distanceMeters: number | null;
  elevationGainMeters: number | null;
  pauses: TimeWindow[];
  laps: WorkoutLap[];
  speed: TelemetrySample[];
  power: TelemetrySample[];
  route: (GeoPoint & { timeMs: number; altitude?: number | null })[];
}

/** From `readSessionHeartRate`. */
export interface WorkoutHeartRate {
  samples: { startDate: string; value: number | string }[];
  summary: SessionHeartRateSummary;
}

interface QuantitySample {
  startDate: string;
  endDate?: string;
  value: number | string;
  sourceId?: string;
  sourceName?: string;
}

type WorkoutCounts = Pick<
  CardioMetrics,
  'recordedSteps' | 'recordedStepsSource' | 'floorsClimbed'
>;

interface WorkoutTiming extends Pick<
  SessionTiming,
  'activeDurationSeconds' | 'pausedSeconds'
> {
  pauses: TimeWindow[];
}

export interface WorkoutImport {
  workout: HealthWorkout;
  timing: WorkoutTiming;
  heartRate: WorkoutHeartRate | null | undefined;
  title: string | null;
  notes: string | null;
  metrics: CardioMetrics;
  importMeta: SessionImportMeta;
  details: SessionDetails;
}

/**
 * The `heartRateSource` of an import: every health store, HealthKit included,
 * is `healthConnect`.
 */
export type ImportedHeartRateSource = Extract<
  HeartRateSource,
  'healthConnect' | 'file'
>;

/** Cardio type key for a workout, or null when the user should pick. */
export const mapWorkoutTypeToCardioType = (
  workoutType: string,
  cardioTypes: CardioTypeCatalog | null = {},
  isIndoor = false
): string | null => {
  const key =
    (isIndoor && INDOOR_WORKOUT_CARDIO_TYPE[workoutType]) ||
    WORKOUT_TYPE_TO_CARDIO_TYPE[workoutType];
  return key && cardioTypes?.[key] ? key : null;
};

export const isStrengthWorkout = (workoutType: string): boolean =>
  STRENGTH_WORKOUT_TYPES.has(workoutType);

/**
 * Active and paused time. Known pauses decide; without them, HealthKit's
 * duration already leaves the pauses out, while Health Connect's covers the
 * whole window.
 */
export const resolveWorkoutTiming = (
  workout: Pick<HealthWorkout, keyof TimeWindow | 'durationSeconds'>,
  pauses: TimeWindow[] = []
): WorkoutTiming => {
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
const sumWithinWindow = (
  samples: QuantitySample[],
  startMs: number,
  endMs: number
): number =>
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

const getSourceKey = (sample: QuantitySample): string =>
  sample.sourceId || sample.sourceName || 'unknown';

/**
 * Steps and floors counted during the workout, from the source the daily step
 * total uses (the one with the most steps that day): only steps that are in
 * the daily total may be taken out of it. No samples at all means "unknown";
 * a day with samples but none in the window is a real 0.
 *
 * @param day every record of the workout's local day
 */
export const resolveWorkoutCounts = (
  { startMs, endMs }: TimeWindow,
  {
    stepSamples,
    floorSamples,
  }: {
    stepSamples: QuantitySample[] | null;
    floorSamples: QuantitySample[] | null;
  }
): WorkoutCounts => {
  const steps = aggregateQuantityBySourceDetailed({ samples: stepSamples });
  const floors = aggregateQuantityBySourceDetailed({ samples: floorSamples });
  const countFrom = (samples: QuantitySample[], sourceKey: string | null) =>
    Math.round(
      sumWithinWindow(
        samples.filter((sample) => getSourceKey(sample) === sourceKey),
        startMs,
        endMs
      )
    );

  const counts: WorkoutCounts = {};
  if (stepSamples && steps.sourceKey) {
    counts.recordedSteps = countFrom(stepSamples, steps.sourceKey);
    counts.recordedStepsSource = steps.sourceKey;
  }
  if (floorSamples && floors.hasSamples) {
    counts.floorsClimbed = countFrom(
      floorSamples,
      floors.bySource[steps.sourceKey ?? ''] > 0
        ? steps.sourceKey
        : floors.sourceKey
    );
  }
  return counts;
};

/** Seconds of active time between the workout's start and an instant. */
const toActiveOffsetSeconds = (
  epochMs: number,
  startMs: number,
  pauses: TimeWindow[]
): number =>
  Math.max(
    0,
    Math.round(
      (epochMs - startMs - getOverlapMs(pauses, startMs, epochMs)) / 1000
    )
  );

const buildLaps = (
  laps: WorkoutLap[] | null | undefined,
  { startMs, endMs }: TimeWindow,
  pauses: TimeWindow[]
): SessionLap[] =>
  (laps ?? []).map(({ startMs: lapStart, endMs: lapEnd, ...lap }) => {
    const from = toActiveOffsetSeconds(lapStart, startMs, pauses);
    return {
      ...lap,
      startOffsetSeconds: from,
      durationSeconds:
        toActiveOffsetSeconds(Math.min(lapEnd, endMs), startMs, pauses) - from,
    };
  });

const getChannelMax = (
  values: (number | null)[] | undefined
): number | null => {
  const known = (values ?? []).filter(Number.isFinite);
  return known.length > 0 ? Math.max(...known) : null;
};

/**
 * Everything one workout contributes to a session, not yet tied to a draft.
 *
 * @param params.workout from `readWorkoutsForDate`
 * @param params.native from `readWorkoutDetails`
 * @param params.timing from `resolveWorkoutTiming`
 * @param params.heartRate from `readSessionHeartRate`
 * @param params.counts from `resolveWorkoutCounts`
 */
export const buildWorkoutImport = ({
  workout,
  native,
  timing,
  heartRate,
  counts,
  platform,
  nowMs = Date.now(),
}: {
  workout: HealthWorkout;
  native: HealthWorkoutDetails;
  timing: WorkoutTiming;
  heartRate?: WorkoutHeartRate | null;
  counts?: WorkoutCounts;
  platform?: string;
  nowMs?: number;
}): WorkoutImport => {
  const laps = buildLaps(
    native.laps.length > 0 ? native.laps : workout.laps,
    workout,
    timing.pauses
  );
  const segments = getActiveSegments(workout, timing.pauses);
  const telemetry = buildTelemetry(segments, {
    hr: heartRate?.samples.map((sample): TelemetrySample => [
      Date.parse(sample.startDate),
      Number(sample.value),
    ]),
    speedMps: native.speed,
    altitudeM: native.route.flatMap(
      ({ timeMs, altitude }): TelemetrySample[] =>
        altitude == null ? [] : [[timeMs, altitude]]
    ),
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
  draft: SessionDraft,
  imported: WorkoutImport,
  {
    kind,
    cardioTypes,
    source = 'healthConnect',
  }: {
    kind?: 'cardio' | 'training';
    cardioTypes?: CardioTypeCatalog | null;
    source?: ImportedHeartRateSource;
  } = {}
): SessionDraft => {
  const { workout, timing, heartRate, title, notes, metrics } = imported;
  const next: SessionDraft = {
    ...(draft.heartRateSource === 'healthConnect' ||
    draft.heartRateSource === 'file'
      ? { ...clearHeartRateFields(draft), effortType: 'intensity' }
      : draft),
    date: getDateKeyFromEpochMs(workout.startMs) ?? draft.date,
    startTime: getTimeOfDayFromEpochMs(workout.startMs) ?? draft.startTime,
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
    ? applyHeartRateSummary(next, heartRate.summary, source)
    : next;
};
