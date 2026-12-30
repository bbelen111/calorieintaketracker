/**
 * Turns a workout from any reader into what the import review works with
 * (pure; Node-tested in tests/utils/imports/workoutCandidate.test.ts).
 */
import { formatWorkoutTypeLabel } from '../../constants/health/workoutTypeMap.ts';
import { getDateKeyFromEpochMs } from '../formatting/time.ts';
import {
  applyWorkoutImport,
  buildWorkoutImport,
  isStrengthWorkout,
  mapWorkoutTypeToCardioType,
  resolveWorkoutTiming,
} from '../sessions/workoutImport.ts';
import type { WorkoutCandidate } from '../../types/imports.ts';
import type { CardioTypeCatalog } from '../../types/sessions.ts';
import type {
  HealthWorkout,
  HealthWorkoutDetails,
  ImportedHeartRateSource,
  WorkoutImport,
} from '../sessions/workoutImport.ts';

const NO_DETAILS: HealthWorkoutDetails = {
  title: null,
  notes: null,
  distanceMeters: null,
  elevationGainMeters: null,
  pauses: [],
  laps: [],
  speed: [],
  power: [],
  route: [],
};

/**
 * The session a bulk import would save. A strength workout becomes Training
 * and a cardio activity without an honest match has no type: in both cases the
 * user picks one, once per activity. Without heart rate the draft keeps the
 * default effort (moderate).
 */
export const toWorkoutCandidate = (
  imported: WorkoutImport,
  cardioTypes: CardioTypeCatalog | null | undefined,
  source?: ImportedHeartRateSource
): WorkoutCandidate => {
  const { workout } = imported;
  const kind = isStrengthWorkout(workout.workoutType) ? 'training' : 'cardio';
  const { pendingDetails, ...draft } = applyWorkoutImport({}, imported, {
    kind,
    cardioTypes,
    source,
  });
  return {
    key: workout.id,
    kind,
    date: getDateKeyFromEpochMs(workout.startMs) ?? '',
    startMs: workout.startMs,
    label: formatWorkoutTypeLabel(workout.workoutType),
    type:
      kind === 'cardio'
        ? mapWorkoutTypeToCardioType(
            workout.workoutType,
            cardioTypes,
            workout.isIndoor
          )
        : null,
    draft,
    details: pendingDetails ?? null,
  };
};

/** A workout that is in the app already, listed without reading any more. */
export const toKnownWorkoutCandidate = (
  workout: HealthWorkout,
  cardioTypes: CardioTypeCatalog | null | undefined
): WorkoutCandidate =>
  toWorkoutCandidate(
    buildWorkoutImport({
      workout,
      native: NO_DETAILS,
      timing: resolveWorkoutTiming(workout),
    }),
    cardioTypes
  );
