/**
 * Guarded access to the app's own `WorkoutDetails` plugin
 * (WorkoutDetailsPlugin.java / .swift): the pauses, laps, elevation, speed,
 * power and route of one workout, which the health plugin does not expose.
 *
 * Never throws: on the web, on an older native build or when a read is
 * refused, the missing parts are simply empty.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNative } from '../utils/platform.js';

const PLUGIN_NAME = 'WorkoutDetails';

let plugin = null;
const getPlugin = () => {
  if (!isNative() || !Capacitor.isPluginAvailable(PLUGIN_NAME)) {
    return null;
  }
  plugin ??= registerPlugin(PLUGIN_NAME);
  return plugin;
};

const toList = (value) => (Array.isArray(value) ? value : []);

const toText = (value) =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const toNumber = (value) => (Number.isFinite(value) ? value : null);

const toIntervals = (value) =>
  toList(value).filter(
    (item) =>
      Number.isFinite(item?.startMs) &&
      Number.isFinite(item?.endMs) &&
      item.endMs > item.startMs
  );

/** `[timeMs, value]` pairs. */
const toSeries = (value) =>
  toList(value).filter(
    (item) => Number.isFinite(item?.[0]) && Number.isFinite(item?.[1])
  );

/**
 * May show the permission sheet (once) and, on Android, Health Connect's own
 * route consent for this workout.
 *
 * @param {string} workoutId the platform id from `readWorkoutsForDate`
 */
export const readWorkoutDetails = async (workoutId) => {
  let result = null;
  try {
    result = await getPlugin()?.readWorkout({ workoutId });
  } catch (error) {
    console.warn(
      '[WorkoutDetails] Read failed; importing without details:',
      error?.message ?? error
    );
  }
  return {
    title: toText(result?.title),
    notes: toText(result?.notes),
    distanceMeters: toNumber(result?.distanceMeters),
    elevationGainMeters: toNumber(result?.elevationGainMeters),
    pauses: toIntervals(result?.pauses),
    laps: toIntervals(result?.laps),
    speed: toSeries(result?.speed),
    power: toSeries(result?.power),
    route: toList(result?.route).map(([timeMs, lat, lng, altitude]) => ({
      timeMs,
      lat,
      lng,
      altitude,
    })),
  };
};
