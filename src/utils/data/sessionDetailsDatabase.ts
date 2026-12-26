/**
 * The Dexie `sessionDetails` table: one lazily loaded record per session that
 * was imported with pauses, laps, telemetry or a route. It is kept out of
 * `historyDocuments` because startup reads that whole table.
 *
 * Rows are `{ id, updatedAt, ...details }`, keyed by the session id as a
 * string. A session without a row is normal: nothing here ever throws.
 */
import { normalizeSessionDetails } from '../sessions/sessionDetails.ts';
import { SESSION_DETAILS_TABLE, getDatabase } from './historyDatabase.ts';
import type { Table } from 'dexie';
import type { EntityId, Untrusted } from '../../types/primitives.ts';
import type {
  SessionDetails,
  SessionDetailsRecord,
} from '../../types/sessions.ts';

type DetailsTable = Table<SessionDetailsRecord, string>;

/** Detail records of a session still being recorded or reviewed. */
const DRAFT_ID_PREFIX = 'draft:';

const runOnTable = async <Result>(
  label: string,
  fallback: Result,
  run: (table: DetailsTable) => Result | PromiseLike<Result>
): Promise<Result> => {
  try {
    const table = getDatabase()?.table<SessionDetailsRecord, string>(
      SESSION_DETAILS_TABLE
    );
    return table ? await run(table) : fallback;
  } catch (error) {
    console.warn(`Failed to ${label} session details`, error);
    return fallback;
  }
};

const toRow = (
  sessionId: EntityId,
  details: Untrusted<SessionDetails>,
  updatedAt: number
): SessionDetailsRecord | null => {
  const normalized = normalizeSessionDetails(details);
  return normalized && { id: String(sessionId), updatedAt, ...normalized };
};

/** Resolves to whether a record now exists for the session. */
export const saveSessionDetails = async (
  sessionId: EntityId,
  details: Untrusted<SessionDetails>
): Promise<boolean> => {
  const row = toRow(sessionId, details, Date.now());
  return row
    ? runOnTable('save', false, async (table) => {
        await table.put(row);
        return true;
      })
    : false;
};

export const loadSessionDetails = (
  sessionId: EntityId
): Promise<SessionDetailsRecord | null> =>
  runOnTable(
    'load',
    null,
    async (table) => (await table.get(String(sessionId))) ?? null
  );

export const deleteSessionDetails = (sessionId: EntityId): Promise<boolean> =>
  runOnTable('delete', false, async (table) => {
    await table.delete(String(sessionId));
    return true;
  });

/** `null` when the table can't be read. */
export const loadAllSessionDetails = async (): Promise<
  SessionDetailsRecord[] | null
> =>
  getDatabase() ? runOnTable('read all', null, (table) => table.toArray()) : [];

/** Swaps the whole table for the records of an imported backup. */
export const replaceAllSessionDetails = (
  records: SessionDetailsRecord[]
): Promise<boolean> =>
  runOnTable('replace', false, async (table) => {
    const now = Date.now();
    const rows = records
      .map(({ id, ...details }) => toRow(id, details, now))
      .filter(Boolean);
    await table.db.transaction('rw', table, async () => {
      await table.clear();
      await table.bulkPut(rows);
    });
    return true;
  });

/**
 * Deletes records whose session no longer exists (the app was closed between
 * the two writes). `getSessionIds` is read inside the transaction, and rows
 * written since `appStartedAt` are left alone, so a session being saved right
 * now can't lose its record.
 *
 * Only call this after history loaded successfully: a failed load looks like
 * an empty one, and would make every record an orphan.
 */
export const pruneSessionDetails = ({
  getSessionIds,
  appStartedAt,
}: {
  getSessionIds: () => Iterable<string>;
  appStartedAt: number;
}): Promise<number> =>
  runOnTable('prune', 0, (table) =>
    table.db.transaction('rw', table, async () => {
      // Keys only: the records themselves are large.
      const ids = await table
        .where('updatedAt')
        .below(appStartedAt)
        .primaryKeys();
      const sessionIds = new Set(getSessionIds());
      const orphans = ids.filter(
        (id) => !id.startsWith(DRAFT_ID_PREFIX) && !sessionIds.has(id)
      );
      await table.bulkDelete(orphans);
      return orphans.length;
    })
  );
