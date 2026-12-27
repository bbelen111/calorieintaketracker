import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearDevBackup,
  getDevBackup,
  restoreDevBackup,
  saveDevBackup,
  subscribeDevBackup,
} from '../../src/dev/devBackup.ts';
import type { UserData } from '../../src/types/userData.ts';

/** `nested` is not a real field: it only shows that the copy is deep. */
type NestedData = UserData & { nested: { weight: number } };

test.afterEach(() => clearDevBackup());

test('restoreDevBackup puts back an earlier snapshot without changing its data', () => {
  let notifications = 0;
  const unsubscribe = subscribeDevBackup(() => {
    notifications += 1;
  });

  const first = saveDevBackup(
    { age: 29, weightEntries: [] } as unknown as UserData,
    'first action'
  );
  assert.equal(first!.label, 'first action');
  saveDevBackup(
    { age: 40, weightEntries: [] } as unknown as UserData,
    'second action'
  );
  assert.equal(getDevBackup()!.label, 'second action');

  const restored = restoreDevBackup(first);
  assert.equal(restored, first);
  assert.equal(getDevBackup()!.label, 'first action');
  assert.deepEqual(getDevBackup()!.data, { age: 29, weightEntries: [] });

  restoreDevBackup(null);
  assert.equal(getDevBackup(), null);
  assert.ok(notifications >= 4);
  unsubscribe();
});

test('saveDevBackup clones data so a failed apply cannot mutate the backup', () => {
  const source = { age: 31, nested: { weight: 74 } } as unknown as NestedData;
  saveDevBackup(source, 'before');
  source.nested.weight = 99;
  assert.equal((getDevBackup()!.data as NestedData).nested.weight, 74);
});
