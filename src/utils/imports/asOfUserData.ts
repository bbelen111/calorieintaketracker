/**
 * The user as they were on a past day. A snapshot built for an imported day
 * must not use today's weight, goal or TDEE modifier: a year of food imported
 * during a cut would be priced at the wrong weight and read as a year-long cut.
 */
import { readPhaseGoalOn } from '../phases/phaseRecords.ts';
import type { GoalKey } from '../../types/phases.ts';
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

/** The goal a phase set for that day, else maintenance (no invented verdict). */
export const resolveGoalAsOf = (
  userData: UserData,
  dateKey: DateKey
): { goalKey: GoalKey; goalDeltaOverride: SurplusKcal | null } => {
  const phaseGoal = readPhaseGoalOn(userData.phasePlans ?? [], dateKey);
  return {
    goalKey: phaseGoal?.goalKey ?? 'maintenance',
    goalDeltaOverride: phaseGoal?.delta ?? null,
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
