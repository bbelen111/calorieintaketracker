/**
 * Past workouts in bulk, for the import hub. Newest first, so stopping early
 * leaves the oldest ones for a next import.
 */
import { readWorkouts } from './heartRateHealth.ts';
import { readWorkoutImport } from './workoutImport.ts';
import {
  resolveHeartRateProfile,
  resolveHeartRateZones,
} from '../utils/calculations/heartRate.ts';
import { getDateKeyFromEpochMs } from '../utils/formatting/time.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import {
  toKnownWorkoutCandidate,
  toWorkoutCandidate,
} from '../utils/imports/workoutCandidate.ts';
import type { WorkoutCandidate } from '../types/imports.ts';
import type { CardioTypeCatalog } from '../types/sessions.ts';
import type { UserData } from '../types/userData.ts';
import type { ReadWindow } from '../utils/healthConnectWindow.ts';
import type { HealthWorkout } from '../utils/sessions/workoutImport.ts';

/**
 * Reading one workout in full takes about ten calls, and Health Connect stops
 * answering an app that makes too many within 15 minutes.
 */
export const MAX_WORKOUTS_PER_IMPORT = 100;

export interface WorkoutHistoryRead {
  workouts: WorkoutCandidate[];
  /** False when a read failed; `workouts` holds what came before it. */
  isComplete: boolean;
  /** More new workouts exist than one import takes. */
  hasMore: boolean;
}

export const readWorkoutHistory = async (
  windows: readonly ReadWindow[],
  {
    userData,
    cardioTypes,
    canReadHeartRate,
    signal,
    onProgress,
  }: {
    userData: UserData;
    cardioTypes: CardioTypeCatalog;
    canReadHeartRate: boolean;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<WorkoutHistoryRead> => {
  const knownIds = new Set(
    [
      ...(userData.cardioSessions ?? []),
      ...(userData.trainingSessions ?? []),
    ].map((session) => session.healthWorkoutId)
  );
  const candidates: WorkoutCandidate[] = [];
  const unread: HealthWorkout[] = [];
  let isComplete = true;

  for (const window of windows) {
    if (signal?.aborted || unread.length > MAX_WORKOUTS_PER_IMPORT) {
      break;
    }
    const workouts = await readWorkouts(window);
    if (!workouts) {
      isComplete = false;
      break;
    }
    workouts.reverse().forEach((workout) => {
      if (knownIds.has(workout.id)) {
        candidates.push(toKnownWorkoutCandidate(workout, cardioTypes));
      } else {
        unread.push(workout);
      }
    });
  }

  const toRead = unread.slice(0, MAX_WORKOUTS_PER_IMPORT);
  for (const [index, workout] of toRead.entries()) {
    if (signal?.aborted) {
      break;
    }
    onProgress?.(index, toRead.length);
    try {
      const imported = await readWorkoutImport(workout, {
        zoneModel: resolveHeartRateZones(
          resolveHeartRateProfile(
            userData,
            getDateKeyFromEpochMs(workout.startMs) ?? undefined
          )
        ),
        askForRoute: false,
        canReadHeartRate,
        isStrict: true,
      });
      candidates.push(toWorkoutCandidate(imported, cardioTypes));
    } catch (error) {
      console.warn(
        '[Import] Workout read failed:',
        getErrorMessage(error, String(error))
      );
      isComplete = false;
      break;
    }
  }

  return {
    workouts: candidates,
    isComplete,
    hasMore: unread.length > toRead.length,
  };
};
