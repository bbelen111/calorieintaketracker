/**
 * Workout files, alone or from a zip, read one after another (pure;
 * Node-tested in tests/utils/imports/files/activityFiles.test.ts).
 */
import { getActivityKey, toActivityCandidate } from './fileActivity.ts';
import { ImportFileError } from './importFileError.ts';
import { decodeText } from './parseCsv.ts';
import { isFit, parseFit } from './parseFit.ts';
import { parseGpx, parseTcx } from './parseTrack.ts';
import type {
  ImportProblem,
  WorkoutCandidate,
} from '../../../types/imports.ts';
import type { CardioTypeCatalog } from '../../../types/sessions.ts';
import type { UserData } from '../../../types/userData.ts';
import type { FileActivity } from './fileActivity.ts';

export interface ActivityFile {
  name: string;
  read: () => Promise<Uint8Array<ArrayBuffer>>;
}

/** Each keeps its route and samples in memory until the import is saved. */
export const MAX_FILE_WORKOUTS = 300;

/** By content: a phone may hand over a file without its extension. */
export const getActivityParser = (
  bytes: Uint8Array<ArrayBuffer>
): ((bytes: Uint8Array<ArrayBuffer>) => FileActivity[]) | null => {
  if (isFit(bytes)) {
    return parseFit;
  }
  // Names and tags are ASCII; a cut character at the end does no harm here.
  const head = new TextDecoder().decode(bytes.subarray(0, 2000));
  if (/<(?:[\w.-]+:)?gpx[\s>]/.test(head)) {
    return (all) => parseGpx(decodeText(all));
  }
  return /<(?:[\w.-]+:)?TrainingCenterDatabase[\s>]/.test(head)
    ? (all) => parseTcx(decodeText(all))
    : null;
};

export interface ActivityFilesRead {
  workouts: WorkoutCandidate[];
  problems: ImportProblem[];
  /** More new workouts exist than one import takes. */
  hasMore: boolean;
}

export const readActivityFiles = async (
  files: readonly ActivityFile[],
  {
    sourceLabel,
    userData,
    cardioTypes,
    isHeartRateTracked,
    signal,
    onProgress,
  }: {
    sourceLabel: string;
    userData: UserData;
    cardioTypes: CardioTypeCatalog;
    isHeartRateTracked: boolean;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<ActivityFilesRead> => {
  const knownIds = new Set(
    [
      ...(userData.cardioSessions ?? []),
      ...(userData.trainingSessions ?? []),
    ].map((session) => session.healthWorkoutId)
  );
  const workouts: WorkoutCandidate[] = [];
  const problems: ImportProblem[] = [];
  let newCount = 0;

  for (const [index, file] of files.entries()) {
    if (signal?.aborted) {
      break;
    }
    if (newCount >= MAX_FILE_WORKOUTS) {
      return { workouts, problems, hasMore: true };
    }
    onProgress?.(index, files.length);
    try {
      const bytes = await file.read();
      const activities = getActivityParser(bytes)?.(bytes) ?? [];
      if (activities.length === 0) {
        problems.push({
          kind: 'workouts',
          label: file.name,
          reason: 'It holds no recorded workout',
        });
      }
      activities.forEach((activity) => {
        newCount += knownIds.has(getActivityKey(activity)) ? 0 : 1;
        workouts.push(
          toActivityCandidate(activity, {
            sourceLabel,
            userData,
            cardioTypes,
            isHeartRateTracked,
          })
        );
      });
    } catch (error) {
      problems.push({
        kind: 'workouts',
        label: file.name,
        reason:
          error instanceof ImportFileError
            ? error.message
            : "The file couldn't be read",
      });
    }
  }
  return { workouts, problems, hasMore: false };
};
