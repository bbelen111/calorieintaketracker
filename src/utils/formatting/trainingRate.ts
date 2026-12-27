import { TRAINING_REFERENCE_WEIGHT_KG } from '../../constants/activity/trainingEffort.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

/**
 * A training type's hourly rate. Types store it for a 75 kg person, so the
 * label says so and adds what it means for this user when that differs.
 */
export const formatTrainingRate = (
  caloriesPerHour: unknown,
  { units, massFactor }: { units: UnitFormatter; massFactor: number }
): string => {
  const { bodyWeight, energy } = units;
  const rate = (value: number) =>
    `${energy.value(value, { grouping: false })} ${energy.unit}/hr`;
  const base = Number(caloriesPerHour);
  if (caloriesPerHour == null || !Number.isFinite(base)) {
    return `-- ${energy.unit}/hr`;
  }
  const label = `${rate(base)} at ${bodyWeight.format(TRAINING_REFERENCE_WEIGHT_KG)}`;
  return Math.abs(massFactor - 1) < 0.005
    ? label
    : `${label} · ${rate(base * massFactor)} for you`;
};
