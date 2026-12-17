import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearDevBackup,
  getDevBackup,
  restoreDevBackup,
  saveDevBackup,
  subscribeDevBackup,
} from '../../src/dev/devBackup.js';

test.afterEach(() => clearDevBackup());

test('restoreDevBackup puts back an earlier snapshot without changing its data', () => {
  let notifications = 0;
  const unsubscribe = subscribeDevBackup(() => {
    notifications += 1;
  });

  const first = saveDevBackup({ age: 29, weightEntries: [] }, 'first action');
  assert.equal(first.label, 'first action');
  saveDevBackup({ age: 40, weightEntries: [] }, 'second action');
  assert.equal(getDevBackup().label, 'second action');

  const restored = restoreDevBackup(first);
  assert.equal(restored, first);
  assert.equal(getDevBackup().label, 'first action');
  assert.deepEqual(getDevBackup().data, { age: 29, weightEntries: [] });

  restoreDevBackup(null);
  assert.equal(getDevBackup(), null);
  assert.ok(notifications >= 4);
  unsubscribe();
});

test('saveDevBackup clones data so a failed apply cannot mutate the backup', () => {
  const source = { age: 31, nested: { weight: 74 } };
  saveDevBackup(source, 'before');
  source.nested.weight = 99;
  assert.equal(getDevBackup().data.nested.weight, 74);
});
