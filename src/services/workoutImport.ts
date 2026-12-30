/**
 * Reads everything the health store knows about one picked workout. The reads
 * are independent: whatever is missing or refused is left out of the import.
 * Assembly is pure and lives in utils/sessions/workoutImport.ts.
 */
import { Health } from '@capgo/capacitor-health';
import {
  buildLocalDayReadWindow,
  toLocalDateKey,
} from '../utils/healthConnectWindow.ts';
import { isIOS } from '../utils/platform.ts';
import {
  buildWorkoutImport,
  resolveWorkoutCounts,
  resolveWorkoutTiming,
} from '../utils/sessions/workoutImport.ts';
import { readSessionHeartRate } from './heartRateHealth.ts';
import { readWorkoutDetails } from './workoutDetails.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import type { HealthDataType, HealthSample } from '@capgo/capacitor-health';
import type { HeartRateZoneModel } from '../utils/calculations/heartRate.ts';
import type { ReadWindow } from '../utils/healthConnectWindow.ts';
import type {
  HealthWorkout,
  WorkoutImport,
} from '../utils/sessions/workoutImport.ts';

/** More than a day can hold, even with several sources writing each minute. */
const MAX_DAY_SAMPLES = 10_000;

const readDaySamples = async (
  dataType: HealthDataType,
  window: ReadWindow | null
): Promise<HealthSample[] | null> => {
  if (!window) {
    return null;
  }
  try {
    const result = await Health.readSamples({
      dataType,
      ...window,
      // Every record: the day's busiest source decides which one counts. With
      // `limit: 0` Android would page through them 100 at a time.
      limit: MAX_DAY_SAMPLES,
      ascending: true,
    });
    return result?.samples ?? null;
  } catch (error) {
    console.info(
      `[WorkoutImport] Optional ${dataType} read skipped:`,
      getErrorMessage(error, String(error))
    );
    return null;
  }
};

/**
 * `workout` is one entry of `readWorkouts`. The bulk options: `askForRoute:
 * false` skips Android's consent screen, which opens once per workout;
 * `isStrict` throws when the heart rate can't be read, instead of importing the
 * workout as if it had none.
 */
export const readWorkoutImport = async (
  workout: HealthWorkout,
  {
    zoneModel,
    askForRoute = true,
    canReadHeartRate = true,
    isStrict = false,
  }: {
    zoneModel?: HeartRateZoneModel | null;
    askForRoute?: boolean;
    canReadHeartRate?: boolean;
    isStrict?: boolean;
  } = {}
): Promise<WorkoutImport> => {
  // Pauses first: the average heart rate must leave them out, because it is
  // priced over active time.
  const native = await readWorkoutDetails(workout.id, { askForRoute });
  const timing = resolveWorkoutTiming(workout, native.pauses);
  const dayWindow = buildLocalDayReadWindow(toLocalDateKey(workout.startMs));
  const [heartRate, stepSamples, floorSamples] = await Promise.all([
    canReadHeartRate
      ? readSessionHeartRate({
          start: workout.startMs,
          end: workout.endMs,
          preferredSourceId: workout.sourceId,
          zoneModel,
          excludeIntervals: timing.pauses,
          isStrict,
        })
      : null,
    readDaySamples('steps', dayWindow),
    readDaySamples('flightsClimbed', dayWindow),
  ]);

  return buildWorkoutImport({
    workout,
    native,
    timing,
    heartRate,
    counts: resolveWorkoutCounts(workout, { stepSamples, floorSamples }),
    platform: isIOS() ? 'appleHealth' : 'healthConnect',
  });
};
