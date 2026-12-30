import type { DateKey, EntityId } from './primitives.ts';

export type Intensity = 'light' | 'moderate' | 'vigorous';
export type EffortType = 'intensity' | 'heartRate';
export type HeartRateSource = 'manual' | 'healthConnect' | 'ble' | 'file';
export type BodyRegionId = 'lower' | 'full_body' | 'upper' | 'arms_core';

export interface CardioType {
  label: string;
  met: Record<Intensity, number>;
  /** Steps per minute at moderate effort. */
  cadence?: number;
  ambulatory?: boolean;
  gait?: 'walk' | 'run';
  powerEfficiency?: number;
  hilly?: boolean;
}
export type CardioTypeCatalog = Record<string, CardioType>;

export interface TrainingType {
  label: string;
  /** Net kcal/h for the reference person at moderate effort. */
  caloriesPerHour: number;
}
export type TrainingTypeCatalog = Record<string, TrainingType>;

/** Recorded values of a cardio workout; an unknown one is absent. */
export interface CardioMetrics {
  distanceMeters?: number;
  avgSpeedMps?: number;
  maxSpeedMps?: number;
  elevationGainMeters?: number;
  elevationLossMeters?: number;
  avgInclinePercent?: number;
  avgPowerWatts?: number;
  avgCadenceSpm?: number;
  recordedSteps?: number;
  recordedStepsSource?: string;
  floorsClimbed?: number;
  lapsCount?: number;
}

/** Where an imported session came from. */
export interface SessionImportMeta {
  platform?: string;
  sourceApp?: string | null;
  sourceLabel?: string | null;
  rawWorkoutType?: string;
  sourceCalories?: number | null;
  importedAt?: number;
}

/**
 * Owned by `utils/sessions/sessionTiming.ts`; read durations through its
 * getters. Only the active seconds may feed a burn formula.
 */
export interface SessionTiming {
  startTime: string;
  startedAt: number | null;
  endedAt: number | null;
  activeDurationSeconds: number;
  pausedSeconds: number;
  elapsedDurationSeconds: number;
}

/** Sessions saved by older versions may lack the derived timing fields. */
export interface SessionBase extends Partial<SessionTiming> {
  id: EntityId;
  date: DateKey;
  type: string;
  activeDurationSeconds: number;
  intensity: Intensity;
  effortType: EffortType;
  averageHeartRate?: number;
  maxHeartRate?: number;
  heartRateSource?: HeartRateSource;
  /** Share of the session the samples covered, 0..1. */
  heartRateCoverage?: number;
  /** Seconds in each of the five zones. */
  heartRateZoneSeconds?: number[];
  healthWorkoutId?: string;
  importMeta?: SessionImportMeta;
  title?: string;
  notes?: string;
  /** Whether the `sessionDetails` table holds a record for this session. */
  hasDetails?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface CardioSession extends SessionBase {
  stepOverlapEnabled?: boolean;
  stepOverlapMode?: 'manual';
  manualSteps?: number;
  metrics?: CardioMetrics;
}

export interface TrainingSession extends SessionBase {
  /** 1-10 in half steps; decides `intensity` when set. */
  rpe?: number;
  bodyRegion?: BodyRegionId;
}

export type Session = CardioSession | TrainingSession;
/** Every field either session type may carry. */
export type AnySessionFields = CardioSession & TrainingSession;

type DraftFields = 'date' | 'averageHeartRate' | 'manualSteps';

/** A form's working copy: not validated, and possibly incomplete. */
export type SessionDraft<S extends SessionBase = AnySessionFields> = Partial<
  Omit<S, DraftFields>
> & {
  /** Empty until the form sets it. */
  date?: string;
  /** Empty string while the field is blank. */
  averageHeartRate?: number | '';
  manualSteps?: number | null;
  /** Details of an import, saved with the session. */
  pendingDetails?: SessionDetails | null;
};

/** A reusable template: a session without the workout it came from. */
export type SessionFavourite<S extends SessionBase> = SessionDraft<S> & {
  id: EntityId;
};

export interface TimeWindow {
  startMs: number;
  endMs: number;
}

export type TelemetryChannel = 'hr' | 'speedMps' | 'altitudeM' | 'powerW';
/** `[epoch ms, value]` */
export type TelemetrySample = readonly [timeMs: number, value: number];

/** Channel values line up with `t` (active seconds); `null` breaks the line. */
export type SessionTelemetry = Partial<
  Record<TelemetryChannel, (number | null)[]>
> & {
  t: number[];
  sampleIntervalSeconds?: number;
};

export interface SessionLap {
  index?: number;
  startOffsetSeconds: number;
  durationSeconds: number;
  kind?: string;
  distanceMeters?: number;
  avgHeartRate?: number;
  avgSpeedMps?: number;
  elevationGainMeters?: number;
  avgPowerWatts?: number;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type RouteBounds = Record<
  'minLat' | 'maxLat' | 'minLng' | 'maxLng',
  number
>;

export interface SessionRoute {
  /** One encoded polyline per unpaused stretch. */
  polylines: string[];
  bounds: RouteBounds;
  source?: string;
}

export interface PauseInterval {
  pausedAt: number;
  resumedAt: number;
}

/** The lazy `sessionDetails` record; a part without data is absent. */
export interface SessionDetails {
  pauseIntervals?: PauseInterval[];
  laps?: SessionLap[];
  telemetry?: SessionTelemetry | null;
  route?: SessionRoute | null;
}

export interface SessionDetailsRecord extends SessionDetails {
  id: string;
  updatedAt?: number;
}
