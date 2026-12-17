import assert from 'node:assert/strict';
import test from 'node:test';

import {
  freezeDevClock,
  getDevClockState,
  jumpDevClockToDateKey,
  resetDevClock,
  resumeDevClock,
  shiftDevClockDays,
  subscribeDevClock,
} from '../../src/dev/clock.js';
import {
  clearDevNetworkLog,
  detectDevApiService,
  getDevNetworkState,
  resetDevNetworkConfig,
  setDevNetworkConfig,
  setDevNetworkRule,
} from '../../src/dev/network.js';

test.afterEach(() => {
  resetDevClock();
  resetDevNetworkConfig();
  clearDevNetworkLog();
});

test('clock shim shifts, freezes, resumes and restores Date', () => {
  const RealDate = Date;
  const realNow = RealDate.now();

  assert.equal(getDevClockState().installed, false);
  assert.equal(getDevClockState().mode, 'real');

  let notifications = 0;
  const unsubscribe = subscribeDevClock(() => {
    notifications += 1;
  });

  shiftDevClockDays(2);
  assert.notEqual(Date, RealDate);
  const shifted = getDevClockState();
  assert.equal(shifted.installed, true);
  assert.equal(shifted.mode, 'offset');
  assert.equal(shifted.offsetMs, 2 * 24 * 60 * 60 * 1000);
  assert.ok(Date.now() - realNow >= 2 * 24 * 60 * 60 * 1000 - 50);

  const frozenAt = Date.now();
  freezeDevClock();
  assert.equal(getDevClockState().mode, 'frozen');
  assert.equal(Date.now(), getDevClockState().frozenAtMs);
  assert.ok(frozenAt > 0);
  assert.equal(new Date().getTime(), getDevClockState().frozenAtMs);
  assert.equal(Date.now(), getDevClockState().frozenAtMs);

  shiftDevClockDays(1);
  assert.equal(Date.now(), getDevClockState().frozenAtMs);

  resumeDevClock();
  assert.equal(getDevClockState().mode, 'offset');
  assert.ok(Date.now() > getDevClockState().frozenAtMs - 1000);

  // Argument-bearing construction stays normal.
  assert.equal(
    new Date('2020-01-02T03:04:05Z').toISOString(),
    '2020-01-02T03:04:05.000Z'
  );
  assert.equal(
    Date.parse('2020-01-02T03:04:05Z'),
    Date.parse.call(RealDate, '2020-01-02T03:04:05Z')
  );

  resetDevClock();
  assert.equal(Date, RealDate);
  assert.equal(getDevClockState().mode, 'real');
  assert.ok(notifications >= 4);
  unsubscribe();
});

test('jumpDevClockToDateKey targets a local calendar date and keeps time of day', () => {
  const targetKey = '2024-02-29';
  assert.equal(jumpDevClockToDateKey(targetKey), true);
  assert.equal(getDevClockState().dateKey, targetKey);
  assert.equal(jumpDevClockToDateKey('2025-02-29'), false);
  assert.equal(jumpDevClockToDateKey('nope'), false);
});

test('network service detection maps app API URLs and ignores others', () => {
  assert.equal(
    detectDevApiService(
      'https://calorieintaketracker.vercel.app/api/foods?action=search'
    ),
    'foods'
  );
  assert.equal(detectDevApiService('/api/usda?query=x'), 'foods');
  assert.equal(
    detectDevApiService('https://example.com/api/openfoodfacts?action=barcode'),
    'openfoodfacts'
  );
  assert.equal(
    detectDevApiService('https://example.com/api/openrouter'),
    'openrouter'
  );
  assert.equal(
    detectDevApiService('https://example.com/api/push/register'),
    'push'
  );
  assert.equal(detectDevApiService('/src/main.jsx'), null);
  assert.equal(detectDevApiService('https://fonts.googleapis.com/css'), null);
  assert.equal(
    detectDevApiService('/node_modules/.vite/deps/api/foods.js'),
    null
  );
});

test('network config stores rules/latency and clamps values', () => {
  setDevNetworkConfig({ offline: true, latencyMs: 999999 });
  setDevNetworkRule('foods', 'error');
  setDevNetworkRule('push', 'not-a-rule');
  const state = getDevNetworkState();
  assert.equal(state.offline, true);
  assert.equal(state.latencyMs, 30000);
  assert.equal(state.rules.foods, 'error');
  assert.equal(state.rules.push, 'normal');
  resetDevNetworkConfig();
  assert.equal(getDevNetworkState().offline, false);
  assert.equal(getDevNetworkState().latencyMs, 0);
});
