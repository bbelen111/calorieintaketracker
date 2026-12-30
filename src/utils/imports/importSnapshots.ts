/**
 * Snapshots of the days an import or its undo touched (pure). Past days are
 * priced as the user was then (`asOfUserData.ts`); today is left to the
 * store's own `upsertDailySnapshot`.
 */
import { calculateBMR, isGoalKey } from '../calculations/calculations.ts';
import {
  areDailySnapshotsEquivalent,
  buildDailySnapshot,
} from '../calculations/dailySnapshots.ts';
import { toSurplusKcal } from '../calculations/energySign.ts';
import { buildUserDataAsOf, resolveGoalAsOf } from './asOfUserData.ts';
import type { ImportBatch } from '../../types/imports.ts';
import type { DateKey } from '../../types/primitives.ts';
import type {
  CardioTypeCatalog,
  TrainingTypeCatalog,
} from '../../types/sessions.ts';
import type { DailySnapshot, DailySnapshots } from '../../types/snapshots.ts';
import type { UserData } from '../../types/userData.ts';
import type { SnapshotDays } from './applyImport.ts';

interface SnapshotContext {
  cardioTypes: CardioTypeCatalog;
  trainingTypes: TrainingTypeCatalog;
  todayKey: DateKey;
  now: number;
}

const hasLoggedAnything = (userData: UserData, dateKey: DateKey): boolean =>
  Object.values(userData.nutritionData?.[dateKey] ?? {}).some(
    (entries) => entries?.length > 0
  ) ||
  [
    ...(userData.cardioSessions ?? []),
    ...(userData.trainingSessions ?? []),
  ].some((session) => session.date === dateKey);

const buildPastSnapshot = (
  userData: UserData,
  dateKey: DateKey,
  existing: DailySnapshot | undefined,
  { cardioTypes, trainingTypes, todayKey, now }: SnapshotContext
): DailySnapshot | null => {
  // A recorded day keeps the goal it was lived under.
  const goal =
    existing && isGoalKey(existing.goalAtSnapshot)
      ? {
          goalKey: existing.goalAtSnapshot,
          goalDeltaOverride:
            existing.goalTarget === null
              ? null
              : toSurplusKcal(0 - existing.goalTarget),
        }
      : resolveGoalAsOf(userData, dateKey);
  const asOf = buildUserDataAsOf(userData, dateKey, goal.goalKey);
  const snapshot = buildDailySnapshot({
    dateKey,
    userData: asOf,
    bmr: calculateBMR(asOf),
    cardioTypes,
    trainingTypes,
    existingSnapshot: existing,
    ...goal,
    todayKey,
  });
  if (!snapshot) {
    return null;
  }
  return {
    ...snapshot,
    // Nobody knows which macro targets an unrecorded day was eaten under.
    ...(existing
      ? {}
      : { macroSplit: null, macroLocks: null, macroTargets: null }),
    updatedAt: now,
  };
};

/**
 * Oldest day first, each building on the ones before it, because adaptive
 * corrections and EPOC look back. A day without food or a workout never gains
 * a snapshot: intake 0 would distort Rolling Balance.
 */
export const rebuildPastSnapshots = (
  userData: UserData,
  { logged, affected }: SnapshotDays,
  context: SnapshotContext
): {
  dailySnapshots: DailySnapshots;
  previous: ImportBatch['previousSnapshots'];
} => {
  const previous: ImportBatch['previousSnapshots'] = {};
  let dailySnapshots = userData.dailySnapshots ?? {};

  Array.from(new Set([...logged, ...affected]))
    .filter((dateKey) => dateKey < context.todayKey)
    .sort()
    .forEach((dateKey) => {
      const existing: DailySnapshot | undefined = dailySnapshots[dateKey];
      if (!existing && !logged.has(dateKey)) {
        return;
      }
      if (!existing && !hasLoggedAnything(userData, dateKey)) {
        return;
      }
      const next = buildPastSnapshot(
        { ...userData, dailySnapshots },
        dateKey,
        existing,
        context
      );
      if (!next || areDailySnapshotsEquivalent(existing, next)) {
        return;
      }
      previous[dateKey] = existing ?? null;
      dailySnapshots = { ...dailySnapshots, [dateKey]: next };
    });

  return { dailySnapshots, previous };
};

/** Puts back the snapshots nothing else has rebuilt since the import. */
export const restoreSnapshots = (
  userData: UserData,
  batch: ImportBatch,
  days: SnapshotDays,
  context: SnapshotContext
): DailySnapshots => {
  const dailySnapshots = { ...(userData.dailySnapshots ?? {}) };
  const rebuild: SnapshotDays = {
    logged: new Set(days.logged),
    affected: new Set(days.affected),
  };

  Object.values(dailySnapshots).forEach(({ date, updatedAt }) => {
    const previous = batch.previousSnapshots[date];
    if (previous === undefined) {
      return;
    }
    if (updatedAt === batch.createdAt) {
      rebuild.logged.delete(date);
      rebuild.affected.delete(date);
      if (previous) {
        dailySnapshots[date] = previous;
      } else {
        delete dailySnapshots[date];
      }
    } else if (!previous && !hasLoggedAnything(userData, date)) {
      delete dailySnapshots[date];
    }
  });

  return rebuildPastSnapshots({ ...userData, dailySnapshots }, rebuild, context)
    .dailySnapshots;
};
