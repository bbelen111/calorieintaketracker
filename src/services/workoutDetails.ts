/**
 * Guarded access to the app's own `WorkoutDetails` plugin
 * (WorkoutDetailsPlugin.java / .swift): the pauses, laps, elevation, speed,
 * power and route of one workout, which the health plugin does not expose.
 *
 * Never throws: on the web, on an older native build or when a read is
 * refused, the missing parts are simply empty.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { isNative } from '../utils/platform.ts';
import { isRecord } from '../utils/data/typedObject.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import type { TelemetrySample, TimeWindow } from '../types/sessions.ts';
import type { HealthWorkoutDetails } from '../utils/sessions/workoutImport.ts';

/** What native code answers; every part is checked before use. */
type NativeWorkoutDetails = {
  [Part in keyof HealthWorkoutDetails]?: unknown;
};

interface WorkoutDetailsPlugin {
  readWorkout: (options: {
    workoutId: string;
    askForRoute: boolean;
  }) => Promise<NativeWorkoutDetails>;
}

const PLUGIN_NAME = 'WorkoutDetails';

let plugin: WorkoutDetailsPlugin | null = null;
const getPlugin = (): WorkoutDetailsPlugin | null => {
  if (!isNative() || !Capacitor.isPluginAvailable(PLUGIN_NAME)) {
    return null;
  }
  plugin ??= registerPlugin<WorkoutDetailsPlugin>(PLUGIN_NAME);
  return plugin;
};

const toList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const toText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const toNumber = (value: unknown): number | null =>
  Number.isFinite(value) ? value : null;

const toIntervals = (value: unknown): TimeWindow[] =>
  toList(value).filter(
    (item): item is TimeWindow =>
      isRecord(item) &&
      Number.isFinite(item.startMs) &&
      Number.isFinite(item.endMs) &&
      item.endMs > item.startMs
  );

/** `[timeMs, value]` pairs. */
const toSeries = (value: unknown): TelemetrySample[] =>
  toList(value).filter(
    (item): item is TelemetrySample =>
      Array.isArray(item) &&
      Number.isFinite(item[0]) &&
      Number.isFinite(item[1])
  );

/** `[timeMs, latitude, longitude, altitude?]` points. */
const toRoute = (value: unknown): HealthWorkoutDetails['route'] =>
  toList(value).flatMap((point) => {
    const [timeMs, lat, lng, altitude] = toList(point);
    return Number.isFinite(timeMs) &&
      Number.isFinite(lat) &&
      Number.isFinite(lng)
      ? [{ timeMs, lat, lng, altitude: toNumber(altitude) }]
      : [];
  });

/**
 * May show the permission sheet (once) and, on Android, Health Connect's own
 * route consent for this workout, unless `askForRoute` is off (a route that
 * needs no consent is still read).
 * `workoutId` is the platform id from `readWorkoutsForDate`.
 */
export const readWorkoutDetails = async (
  workoutId: string,
  { askForRoute = true }: { askForRoute?: boolean } = {}
): Promise<HealthWorkoutDetails> => {
  let result: NativeWorkoutDetails | null | undefined = null;
  try {
    result = await getPlugin()?.readWorkout({ workoutId, askForRoute });
  } catch (error) {
    console.warn(
      '[WorkoutDetails] Read failed; importing without details:',
      getErrorMessage(error, String(error))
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
    route: toRoute(result?.route),
  };
};
