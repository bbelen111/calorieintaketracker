/**
 * Net energy cost of level and uphill walking / running (pure; Node-tested in
 * tests/utils/locomotionCost.test.js). Everything is NET of resting burn, like
 * the step formula, whose pace anchors this shares.
 *
 * - Walking follows `STEP_PACE_PRESETS`, then a curve that leaves the brisk
 *   anchor at the same slope and reaches 0.95 kcal/kg/km at 2.2 m/s, where
 *   walking becomes as costly as running.
 * - Running is ACSM's 1.0 kcal/kg/km at any speed.
 * - Climbing is ACSM's vertical cost: 0.009 kcal/kg/m walked, half that run.
 *
 * One `runShare` blends all of it, so no speed has a jump in cost.
 */
import { STEP_PACE_PRESETS } from '../../constants/activity/stepBurn.ts';

type Gait = 'walk' | 'run';

interface LocomotionInput {
  gait: Gait;
  speedMps: number;
  distanceMeters: number;
  climbMeters: number;
  weightKg: number;
}

const RUN_KCAL_PER_KG_KM = 1.0;
const WALK_CLIMB_KCAL_PER_KG_M = 0.009;
const RUN_CLIMB_KCAL_PER_KG_M = 0.0045;

const WALK_CURVE_END_MPS = 2.2;
const WALK_CURVE_END_COST = 0.95;

/** Where each gait starts to turn into running, and over how many m/s. */
const RUN_BLEND: Record<Gait, { from: number; span: number }> = {
  walk: { from: WALK_CURVE_END_MPS, span: 0.3 },
  run: { from: 1.2, span: 0.4 },
};

const MIN_PLAUSIBLE_MPS = 0.3;
const MAX_PLAUSIBLE_MPS = 7;
const MAX_PLAUSIBLE_GRADE = 0.5;

const ANCHORS = STEP_PACE_PRESETS.map((preset) => ({
  speed: preset.speedKmh / 3.6,
  cost: preset.netKcalPerKgKm,
})).sort((a, b) => a.speed - b.speed);

const clamp01 = (value: number): number => Math.min(Math.max(value, 0), 1);

/** Net kcal/kg/km for level walking. */
export const getWalkingCost = (speedMps: number): number => {
  const first = ANCHORS[0];
  const last = ANCHORS[ANCHORS.length - 1];
  if (speedMps <= first.speed) {
    return first.cost;
  }
  for (let index = 1; index < ANCHORS.length; index += 1) {
    const from = ANCHORS[index - 1];
    const to = ANCHORS[index];
    if (speedMps <= to.speed) {
      const share = (speedMps - from.speed) / (to.speed - from.speed);
      return from.cost + share * (to.cost - from.cost);
    }
  }
  const previous = ANCHORS[ANCHORS.length - 2];
  const slope = (last.cost - previous.cost) / (last.speed - previous.speed);
  const span = WALK_CURVE_END_MPS - last.speed;
  const curvature =
    (WALK_CURVE_END_COST - last.cost - slope * span) / span ** 2;
  const delta = Math.min(speedMps, WALK_CURVE_END_MPS) - last.speed;
  return last.cost + slope * delta + curvature * delta ** 2;
};

const getRunShare = (speedMps: number, gait: Gait): number => {
  const blend = RUN_BLEND[gait];
  return clamp01((speedMps - blend.from) / blend.span);
};

export const isPlausibleSpeed = (speedMps: number): boolean =>
  speedMps >= MIN_PLAUSIBLE_MPS && speedMps <= MAX_PLAUSIBLE_MPS;

export const isPlausibleClimb = (
  climbMeters: number,
  distanceMeters: number
): boolean =>
  climbMeters >= 0 && climbMeters <= distanceMeters * MAX_PLAUSIBLE_GRADE;

/**
 * @param {{ gait: 'walk'|'run', speedMps: number, distanceMeters: number,
 *   climbMeters: number, weightKg: number }} input
 * @returns {{ calories: number, levelCost: number, climbCost: number }}
 *   calories (unrounded), kcal/kg/km on the level, kcal/kg per metre climbed
 */
export const calculateLocomotionCalories = ({
  gait,
  speedMps,
  distanceMeters,
  climbMeters,
  weightKg,
}: LocomotionInput): {
  calories: number;
  levelCost: number;
  climbCost: number;
} => {
  const run = getRunShare(speedMps, gait);
  const levelCost =
    (1 - run) * getWalkingCost(speedMps) + run * RUN_KCAL_PER_KG_KM;
  const climbCost =
    (1 - run) * WALK_CLIMB_KCAL_PER_KG_M + run * RUN_CLIMB_KCAL_PER_KG_M;
  return {
    calories:
      weightKg *
      ((levelCost * distanceMeters) / 1000 + climbCost * climbMeters),
    levelCost,
    climbCost,
  };
};
