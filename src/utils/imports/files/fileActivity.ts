/**
 * One recorded workout from a FIT, GPX or TCX file, turned into the same thing
 * a workout from the health store becomes (pure; Node-tested in
 * tests/utils/imports/files/fileActivity.test.ts).
 */
import {
  computeTimeWeightedHeartRate,
  resolveHeartRateProfile,
  resolveHeartRateZones,
} from '../../calculations/heartRate.ts';
import { getDateKeyFromEpochMs } from '../../formatting/time.ts';
import {
  buildWorkoutImport,
  resolveWorkoutTiming,
} from '../../sessions/workoutImport.ts';
import { toWorkoutCandidate } from '../workoutCandidate.ts';
import type { WorkoutCandidate } from '../../../types/imports.ts';
import type {
  CardioTypeCatalog,
  TelemetrySample,
  TimeWindow,
} from '../../../types/sessions.ts';
import type { UserData } from '../../../types/userData.ts';
import type { HealthWorkoutDetails } from '../../sessions/workoutImport.ts';

export interface FileActivity extends TimeWindow, HealthWorkoutDetails {
  /** A health-store type of `workoutTypeMap.ts`, or the file's own word. */
  workoutType: string;
  isIndoor?: boolean;
  /** Without the pauses; `null` when the file doesn't say. */
  durationSeconds: number | null;
  calories: number | null;
  heartRate: TelemetrySample[];
}

export const EMPTY_ACTIVITY_DETAILS: HealthWorkoutDetails = {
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

/** Stable, so the same workout in two files, or the same file twice, is one. */
export const getActivityKey = ({
  startMs,
  workoutType,
}: Pick<FileActivity, 'startMs' | 'workoutType'>): string =>
  `file:${startMs}:${workoutType}`;

export const toActivityCandidate = (
  activity: FileActivity,
  {
    sourceLabel,
    userData,
    cardioTypes,
    isHeartRateTracked,
  }: {
    sourceLabel: string;
    userData: UserData;
    cardioTypes: CardioTypeCatalog;
    isHeartRateTracked: boolean;
  }
): WorkoutCandidate => {
  const { startMs, endMs, heartRate } = activity;
  const workout = {
    id: getActivityKey(activity),
    workoutType: activity.workoutType,
    isIndoor: activity.isIndoor,
    startMs,
    endMs,
    durationSeconds: activity.durationSeconds,
    distanceMeters: activity.distanceMeters,
    totalEnergyBurned: activity.calories,
    sourceName: sourceLabel,
  };
  const timing = resolveWorkoutTiming(workout, activity.pauses);
  const samples = isHeartRateTracked
    ? heartRate.map(([timeMs, value]) => ({
        startDate: new Date(timeMs).toISOString(),
        value,
      }))
    : [];
  const summary =
    samples.length > 0
      ? computeTimeWeightedHeartRate(samples, {
          start: startMs,
          end: endMs,
          zoneModel: resolveHeartRateZones(
            resolveHeartRateProfile(
              userData,
              getDateKeyFromEpochMs(startMs) ?? undefined
            )
          ),
          excludeIntervals: timing.pauses,
        })
      : null;
  return toWorkoutCandidate(
    buildWorkoutImport({
      workout,
      native: activity,
      timing,
      heartRate: summary && { summary, samples },
      platform: 'file',
    }),
    cardioTypes,
    'file'
  );
};
