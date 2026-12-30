/**
 * A workout that a file lists as one line: day, activity, duration (pure;
 * Node-tested in tests/utils/imports/files/fileWorkout.test.ts).
 */
import { applyHeartRateSummary } from '../../calculations/sessionHeartRate.ts';
import { mapWorkoutTypeToCardioType } from '../../sessions/workoutImport.ts';
import { STRENGTH_WORKOUT_TYPES } from '../../../constants/health/workoutTypeMap.ts';
import { getTimeOfDayFromEpochMs } from '../../formatting/time.ts';
import type { WorkoutCandidate } from '../../../types/imports.ts';
import type { CardioTypeCatalog } from '../../../types/sessions.ts';
import type { Moment } from './fileValues.ts';

/** Everyday names of the health-store types in `workoutTypeMap.ts`. */
const WORKOUT_TYPE_BY_NAME: Record<string, string> = {
  run: 'running',
  running: 'running',
  jog: 'running',
  jogging: 'running',
  'trail run': 'running',
  'trail running': 'running',
  'virtual run': 'runningTreadmill',
  walk: 'walking',
  walking: 'walking',
  hike: 'hiking',
  hiking: 'hiking',
  ride: 'cycling',
  cycling: 'cycling',
  biking: 'cycling',
  'virtual ride': 'bikingStationary',
  swim: 'swimming',
  swimming: 'swimming',
  rowing: 'rowing',
  elliptical: 'elliptical',
  'weight training': 'strengthTraining',
  'strength training': 'strengthTraining',
};

/** Only an exact name counts: "Running (treadmill)" is something else. */
export const findWorkoutType = (name: string): string | null =>
  WORKOUT_TYPE_BY_NAME[
    name.trim().toLowerCase().replace(/[_-]/g, ' ').replace(/\s+/g, ' ')
  ] ?? null;

/** The key is made of the line itself, so importing a file twice adds nothing. */
export const toFileWorkout = (
  {
    moment,
    name,
    durationSeconds,
    distanceMeters = null,
    calories = null,
    averageHeartRate = null,
  }: {
    moment: Moment;
    name: string;
    durationSeconds: number;
    distanceMeters?: number | null;
    calories?: number | null;
    averageHeartRate?: number | null;
  },
  {
    sourceLabel,
    cardioTypes,
    nowMs = Date.now(),
  }: {
    sourceLabel: string;
    cardioTypes: CardioTypeCatalog;
    nowMs?: number;
  }
): WorkoutCandidate => {
  const label = name.trim() || 'Workout';
  const workoutType = findWorkoutType(label);
  const { date, timeMs } = moment;
  const kind =
    workoutType && STRENGTH_WORKOUT_TYPES.has(workoutType)
      ? 'training'
      : 'cardio';
  return {
    key: `file:${timeMs ?? date}:${label.toLowerCase()}:${durationSeconds}`,
    kind,
    date,
    startMs: timeMs,
    label,
    type:
      kind === 'cardio' && workoutType
        ? mapWorkoutTypeToCardioType(workoutType, cardioTypes)
        : null,
    draft: applyHeartRateSummary(
      {
        date,
        startTime: getTimeOfDayFromEpochMs(timeMs) ?? undefined,
        startedAt: timeMs ?? undefined,
        activeDurationSeconds: durationSeconds,
        ...(kind === 'cardio' &&
          distanceMeters !== null &&
          distanceMeters > 0 && { metrics: { distanceMeters } }),
        importMeta: {
          sourceLabel,
          rawWorkoutType: label,
          sourceCalories: calories === null ? null : Math.abs(calories),
          importedAt: nowMs,
        },
      },
      { average: averageHeartRate },
      'file'
    ),
  };
};
