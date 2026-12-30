/**
 * The user as they were on a past day. A snapshot built for an imported day
 * must not use today's weight, goal or TDEE modifier: a year of food imported
 * during a cut would be priced at the wrong weight and read as a year-long cut.
 */
import { isGoalKey } from '../calculations/calculations.ts';
import { toSurplusKcal } from '../calculations/energySign.ts';
import type { GoalKey, Phase } from '../../types/phases.ts';
import type { DateKey, SurplusKcal } from '../../types/primitives.ts';
import type { UserData } from '../../types/userData.ts';

/** The last entry on or before the day, else the earliest one after it. */
const pickAsOf = <Entry extends { date: DateKey }>(
  sortedEntries: readonly Entry[],
  dateKey: DateKey
): Entry | null =>
  sortedEntries.findLast((entry) => entry.date <= dateKey) ??
  sortedEntries[0] ??
  null;

const coversDay = (phase: Phase, dateKey: DateKey): boolean => {
  if (phase.status === 'draft' || !(phase.startDate <= dateKey)) {
    return false;
  }
  // Without an end date only a phase that is still running covers the day.
  return phase.endDate ? dateKey <= phase.endDate : phase.status === 'active';
};

/** The goal a phase set for that day, else maintenance (no invented verdict). */
export const resolveGoalAsOf = (
  userData: UserData,
  dateKey: DateKey
): { goalKey: GoalKey; goalDeltaOverride: SurplusKcal | null } => {
  const phase = Object.values(userData.phaseLogV2?.phasesById ?? {})
    .filter(
      (candidate) =>
        isGoalKey(candidate?.goalType) && coversDay(candidate, dateKey)
    )
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .at(-1);
  if (!phase || !isGoalKey(phase.goalType)) {
    return { goalKey: 'maintenance', goalDeltaOverride: null };
  }
  const delta =
    phase.creationMode === 'target'
      ? phase.smartCaloriePlan?.requiredDailyDeltaCalories
      : null;
  return {
    goalKey: phase.goalType,
    goalDeltaOverride: Number.isFinite(delta)
      ? toSurplusKcal(Math.round(delta))
      : null,
  };
};

/** `weightEntries` and `bodyFatEntries` must be sorted by date. */
export const buildUserDataAsOf = (
  userData: UserData,
  dateKey: DateKey,
  goalKey: GoalKey
): UserData => {
  const bodyFat = pickAsOf(userData.bodyFatEntries ?? [], dateKey);
  return {
    ...userData,
    weight:
      pickAsOf(userData.weightEntries ?? [], dateKey)?.weight ??
      userData.weight,
    // BMR reads the newest reading in the list.
    bodyFatEntries: bodyFat ? [bodyFat] : [],
    selectedGoal: goalKey,
    customTdeeModifierEnabled: false,
  };
};
