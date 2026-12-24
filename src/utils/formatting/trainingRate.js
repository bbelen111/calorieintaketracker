import { TRAINING_REFERENCE_WEIGHT_KG } from '../../constants/activity/trainingEffort.js';

/**
 * A training type's hourly rate. Types store it for a 75 kg person, so the
 * label says so and adds what it means for this user when that differs.
 */
export const formatTrainingRate = (caloriesPerHour, { units, massFactor }) => {
  const { bodyWeight, energy } = units;
  const rate = (value) =>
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
