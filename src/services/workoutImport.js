/**
 * Reads everything the health store knows about one picked workout. The reads
 * are independent: whatever is missing or refused is left out of the import.
 * Assembly is pure and lives in utils/sessions/workoutImport.js.
 */
import { Health } from '@capgo/capacitor-health';
import {
  buildLocalDayReadWindow,
  toLocalDateKey,
} from '../utils/healthConnectWindow.js';
import { isIOS } from '../utils/platform.js';
import {
  buildWorkoutImport,
  resolveWorkoutCounts,
  resolveWorkoutTiming,
} from '../utils/sessions/workoutImport.js';
import { readSessionHeartRate } from './heartRateHealth.js';
import { readWorkoutDetails } from './workoutDetails.js';

const readDaySamples = async (dataType, window) => {
  if (!window) {
    return null;
  }
  try {
    const result = await Health.readSamples({
      dataType,
      ...window,
      // Every record: the day's busiest source decides which one counts.
      limit: 0,
      ascending: true,
    });
    return result?.samples ?? null;
  } catch (error) {
    console.info(
      `[WorkoutImport] Optional ${dataType} read skipped:`,
      error?.message ?? error
    );
    return null;
  }
};

/** @param {object} workout one entry of `readWorkoutsForDate` */
export const readWorkoutImport = async (workout, { zoneModel } = {}) => {
  // Pauses first: the average heart rate must leave them out, because it is
  // priced over active time.
  const native = await readWorkoutDetails(workout.id);
  const timing = resolveWorkoutTiming(workout, native.pauses);
  const dayWindow = buildLocalDayReadWindow(toLocalDateKey(workout.startMs));
  const [heartRate, stepSamples, floorSamples] = await Promise.all([
    readSessionHeartRate({
      start: workout.startMs,
      end: workout.endMs,
      preferredSourceId: workout.sourceId,
      zoneModel,
      excludeIntervals: timing.pauses,
    }),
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
