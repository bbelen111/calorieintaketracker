import test from 'node:test';
import assert from 'node:assert/strict';

import {
  describeHeartRateHint,
  describeIntensityHint,
  describeTimeHint,
} from '../../src/utils/formatting/sessionHints.ts';
import { buildHundredthsWheel } from '../../src/utils/units/wheelConfigs.ts';

const intensity = (
  overrides?: Partial<Parameters<typeof describeIntensityHint>[0]>
) =>
  describeIntensityHint({
    kind: 'cardio',
    intensity: 'moderate',
    tier: 'met',
    epocEnabled: true,
    ...overrides,
  });

test('an intensity hint only claims to set the burn when it does', () => {
  assert.match(intensity(), /40–59% heart rate reserve. Scales burn and EPOC/);
  assert.match(
    intensity({ tier: 'distance' }),
    /Affects EPOC only; burn is set by dist/
  );
  assert.match(intensity({ tier: 'power' }), /set by power/);
  assert.match(intensity({ kind: 'training', tier: 'rpe' }), /^Set by RPE/);
});

test('a heart-rate hint says so when distance outranks it', () => {
  const hint = (
    overrides?: Partial<Parameters<typeof describeHeartRateHint>[0]>
  ) =>
    describeHeartRateHint({
      kind: 'cardio',
      hasHeartRate: true,
      tier: 'heartRate',
      epocEnabled: true,
      ...overrides,
    });
  assert.match(hint(), /Scales burn and EPOC/);
  assert.match(hint({ tier: 'distance' }), /set by distance/);
  // Distance prices only because no heart rate is set yet
  assert.match(
    hint({ hasHeartRate: false, tier: 'distance' }),
    /Scales burn and EPOC/
  );
});

test('no hint mentions EPOC while it is turned off', () => {
  const off = { epocEnabled: false };
  for (const text of [
    describeTimeHint(false),
    intensity(off),
    intensity({ ...off, tier: 'distance' }),
  ]) {
    assert.doesNotMatch(text, /EPOC/);
  }
});

test('the hundredths wheel splits and joins without drift', () => {
  const wheel = buildHundredthsWheel({ min: 0.01, max: 300 });
  for (const value of [0.01, 0.29, 1.1, 5.25, 42.2, 299.99]) {
    const { major, minor } = wheel.split(value);
    assert.equal(wheel.join(major, minor), value);
  }
  assert.equal(wheel.formatMinor(5), '.05');
});
