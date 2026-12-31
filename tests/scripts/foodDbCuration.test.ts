import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COOKED_METHOD_RE,
  buildGroupKey,
  describeState,
} from '../../scripts/food-db/build.ts';
import { CURATION } from '../../scripts/food-db/config/curation.ts';

test('COOKED_METHOD_RE matches every non-generic CURATION.cookedPreference entry', () => {
  const methods = CURATION.cookedPreference.filter(
    (method) => method !== 'cooked'
  );

  for (const method of methods) {
    const input = `Chicken breast, cooked, ${method}`;
    const match = COOKED_METHOD_RE.exec(input);
    assert.ok(match, `expected COOKED_METHOD_RE to match "${method}"`);
    assert.equal(match[1].toLowerCase(), method);
    assert.deepEqual(describeState(input), {
      state: 'cooked',
      method,
    });
  }
});

test('COOKED_METHOD_RE is case-insensitive for accented sautéed and stateless', () => {
  assert.equal(COOKED_METHOD_RE.global, false);
  const first = COOKED_METHOD_RE.exec('Mushrooms, COOKED, SAUTÉED');
  const second = COOKED_METHOD_RE.exec('Spinach, cooked, sautéed');
  assert.equal(first?.[1].toLowerCase(), 'sautéed');
  assert.equal(second?.[1].toLowerCase(), 'sautéed');
});

test('buildGroupKey strips accented and repeated cooked method tokens', () => {
  assert.equal(
    buildGroupKey('Chicken, cooked, sautéed', 'protein', 'poultry'),
    buildGroupKey('Chicken, cooked, roasted', 'protein', 'poultry')
  );
  assert.equal(
    buildGroupKey(
      'Chicken, cooked, sautéed, cooked, baked',
      'protein',
      'poultry'
    ),
    'collapse|protein|poultry|chicken'
  );
});
