/**
 * The Dexie `importBatches` table: what each import added and replaced, so it
 * can be undone. Only the newest are kept. Nothing here ever throws; an import
 * whose record could not be saved simply cannot be undone.
 */
import { IMPORT_BATCHES_TABLE, getDatabase } from './historyDatabase.ts';
import type { Table } from 'dexie';
import type { ImportBatch } from '../../types/imports.ts';

const MAX_KEPT_BATCHES = 10;

const runOnTable = async <Result>(
  label: string,
  fallback: Result,
  run: (table: Table<ImportBatch, string>) => PromiseLike<Result>
): Promise<Result> => {
  try {
    const table = getDatabase()?.table<ImportBatch, string>(
      IMPORT_BATCHES_TABLE
    );
    return table ? await run(table) : fallback;
  } catch (error) {
    console.warn(`Failed to ${label} import records`, error);
    return fallback;
  }
};

/** Resolves to whether the import can be undone later. */
export const saveImportBatch = (batch: ImportBatch): Promise<boolean> =>
  runOnTable('save', false, async (table) => {
    await table.put(batch);
    const ids = await table.orderBy('createdAt').primaryKeys();
    await table.bulkDelete(ids.slice(0, -MAX_KEPT_BATCHES));
    return true;
  });

/** Newest first. */
export const loadImportBatches = (): Promise<ImportBatch[]> =>
  runOnTable('load', [], (table) =>
    table.orderBy('createdAt').reverse().toArray()
  );

export const loadImportBatch = (id: string): Promise<ImportBatch | null> =>
  runOnTable('load', null, async (table) => (await table.get(id)) ?? null);

export const deleteImportBatch = (id: string): Promise<boolean> =>
  runOnTable('delete', false, async (table) => {
    await table.delete(id);
    return true;
  });

/** After a full backup replaced the data the records describe. */
export const clearImportBatches = (): Promise<boolean> =>
  runOnTable('clear', false, async (table) => {
    await table.clear();
    return true;
  });
