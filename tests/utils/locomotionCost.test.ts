import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calculateLocomotionCalories,
  getWalkingCost,
} from '../../src/utils/calculations/locomotionCost.ts';

const near = (actual: number, expected: number, tolerance = 0.0006) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} is not ~${expected}`
  );

test('walking cost passes through the step pace presets and ends at 0.95', () => {
  near(getWalkingCost(0.5), 0.48);
  near(getWalkingCost(4.0 / 3.6), 0.48);
  near(getWalkingCost(4.7 / 3.6), 0.53);
  near(getWalkingCost(5.8 / 3.6), 0.62);
  near(getWalkingCost(1.8), 0.692);
  near(getWalkingCost(2.0), 0.803);
  near(getWalkingCost(2.2), 0.95);
});

const costAt = (gait: 'walk' | 'run', speedMps: number, climbMeters: number) =>
  calculateLocomotionCalories({
    gait,
    speedMps,
    distanceMeters: 1000,
    climbMeters,
    weightKg: 1,
  }).calories;

test('gait decides the cost only where walking and running overlap', () => {
  near(costAt('walk', 2.35, 0), 0.975);
  near(costAt('walk', 2.5, 0), 1);
  near(costAt('run', 1.4, 0), 0.779);
  near(costAt('run', 1.6, 0), 1);
  // 1 kg climbing 100 m: 0.9 kcal walked, 0.45 run, plus the level km.
  near(costAt('walk', 1.0, 100), 0.48 + 0.9);
  near(costAt('run', 3.0, 100), 1 + 0.45);
});

test('no speed has a jump in cost, level or uphill', () => {
  for (const gait of ['walk', 'run']) {
    for (const climb of [0, 100]) {
      for (let speed = 0.5; speed < 4; speed += 0.001) {
        const step = Math.abs(
          costAt(gait as 'run' | 'walk', speed + 0.001, climb) -
            costAt(gait as 'run' | 'walk', speed, climb)
        );
        assert.ok(step < 0.004, `${gait} ${climb} m at ${speed}: ${step}`);
      }
    }
  }
});
