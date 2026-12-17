import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearDevNetworkLog,
  getDevNetworkState,
  installDevNetwork,
  resetDevNetworkConfig,
  setDevNetworkConfig,
  setDevNetworkRule,
  uninstallDevNetwork,
} from '../../src/dev/network.js';

const realFetch = globalThis.fetch;

test.afterEach(() => {
  uninstallDevNetwork();
  resetDevNetworkConfig();
  clearDevNetworkLog();
  globalThis.fetch = realFetch;
});

test('network wrapper logs API calls, passes other requests through and injects faults', async () => {
  const realCalls = [];
  globalThis.fetch = async (input) => {
    realCalls.push(String(input));
    return new globalThis.Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  assert.equal(installDevNetwork(), true);
  assert.equal(installDevNetwork(), false);

  // Non-API URL passes straight through and is not logged.
  await globalThis.fetch('https://example.com/some-asset.json');
  assert.equal(realCalls.length, 1);
  assert.equal(getDevNetworkState().log.length, 0);

  // API call passes through and is logged.
  const okResponse = await globalThis.fetch(
    'https://calorieintaketracker.vercel.app/api/foods?action=search'
  );
  assert.equal(okResponse.status, 200);
  assert.equal(realCalls.length, 2);
  let state = getDevNetworkState();
  assert.equal(state.log.length, 1);
  assert.equal(state.log[0].service, 'foods');
  assert.equal(state.log[0].status, 200);
  assert.equal(state.log[0].ok, true);
  assert.equal(state.log[0].simulated, false);

  // Server error rule returns 500 without touching real fetch.
  setDevNetworkRule('openrouter', 'error');
  const errorResponse = await globalThis.fetch(
    'https://calorieintaketracker.vercel.app/api/openrouter',
    { method: 'POST' }
  );
  assert.equal(errorResponse.status, 500);
  assert.equal(realCalls.length, 2);
  state = getDevNetworkState();
  assert.equal(state.log[0].service, 'openrouter');
  assert.equal(state.log[0].method, 'POST');
  assert.equal(state.log[0].status, 500);
  assert.equal(state.log[0].simulated, true);
  assert.equal(state.log[0].rule, 'error');

  // Rate limit rule returns 429 + Retry-After.
  setDevNetworkRule('foods', 'rate_limit');
  const limited = await globalThis.fetch('/api/foods?action=search');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '30');
  assert.equal(getDevNetworkState().log[0].rule, 'rate_limit');

  // Per-service offline rejects.
  resetDevNetworkConfig();
  setDevNetworkRule('push', 'offline');
  await assert.rejects(
    () => globalThis.fetch('/api/push/register'),
    /Failed to fetch/
  );
  assert.equal(getDevNetworkState().log[0].rule, 'offline');

  // Global offline rejects everything intercepted.
  resetDevNetworkConfig();
  setDevNetworkConfig({ offline: true });
  await assert.rejects(
    () => globalThis.fetch('/api/openfoodfacts?action=barcode'),
    /Failed to fetch/
  );
  assert.equal(getDevNetworkState().log[0].rule, 'offline');
  assert.equal(getDevNetworkState().log[0].status, 0);

  clearDevNetworkLog();
  assert.equal(getDevNetworkState().log.length, 0);

  uninstallDevNetwork();
  await globalThis.fetch('https://example.com/after-uninstall.json');
  assert.equal(realCalls.length, 3);
});
