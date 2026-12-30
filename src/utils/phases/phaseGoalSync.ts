/**
 * Hands the running phase's calories to the settings everything else reads
 * (`selectedGoal`, `phaseGoalCalorieDelta`), and gives the user's own goal back
 * when no phase runs. The macro split stays the user's: it divides whatever
 * calories the phase sets.
 *
 * Runs on every store write, so a scheduled phase starts, a break ends and an
 * ignored review lapses without anyone pressing a button.
 */
import { resolvePhaseGoalKey } from './phasePlanning.ts';
import { phaseDeltaToday } from './phaseProgress.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { GoalKey } from '../../types/phases.ts';
import type { DateKey, SurplusKcal } from '../../types/primitives.ts';
import type { UserData } from '../../types/userData.ts';

interface PhaseInForce {
  phase: PhasePlan;
  delta: SurplusKcal;
}

/** The phase that sets today's calories, with the change it sets. */
export const findPhaseInForce = (
  userData: Pick<UserData, 'phasePlans' | 'weightEntries'>,
  today: DateKey
): PhaseInForce | null => {
  for (const phase of userData.phasePlans ?? []) {
    const delta = phaseDeltaToday(phase, userData.weightEntries ?? [], today);
    if (delta !== null) {
      return { phase, delta };
    }
  }
  return null;
};

const withGoal = (userData: UserData, goal: GoalKey, now: number): UserData =>
  userData.selectedGoal === goal
    ? userData
    : {
        ...userData,
        selectedGoal: goal,
        goalChangedAt: now,
        dismissedGoalNudge: null,
      };

const releaseGoal = (userData: UserData, now: number): UserData => {
  const ownerId = userData.phaseGoalCalorieDeltaSourcePhaseId;
  if (ownerId == null && userData.phaseGoalCalorieDelta == null) {
    return userData;
  }
  const owner = userData.phasePlans?.find(({ id }) => id === ownerId);
  // A deleted phase leaves things as they were before it.
  const goal = owner
    ? (owner.closing?.nextGoal ?? 'maintenance')
    : (userData.goalBeforePhase ?? userData.selectedGoal);
  return {
    ...withGoal(userData, goal, now),
    goalBeforePhase: null,
    phaseGoalCalorieDelta: null,
    phaseGoalCalorieDeltaSourcePhaseId: null,
  };
};

/** Returns `userData` itself when nothing changes. */
export const syncPhaseGoal = (
  userData: UserData,
  today: DateKey,
  now: number
): UserData => {
  const inForce = findPhaseInForce(userData, today);
  if (!inForce) {
    return releaseGoal(userData, now);
  }
  const { phase, delta } = inForce;
  const goal =
    delta === 0 ? 'maintenance' : resolvePhaseGoalKey(phase.direction, delta);

  let next = userData;
  if (next.goalBeforePhase == null) {
    next = { ...next, goalBeforePhase: next.selectedGoal };
  }
  if (
    next.phaseGoalCalorieDeltaSourcePhaseId !== phase.id ||
    next.phaseGoalCalorieDelta !== delta
  ) {
    next = {
      ...next,
      phaseGoalCalorieDelta: delta,
      phaseGoalCalorieDeltaSourcePhaseId: phase.id,
    };
  }
  return withGoal(next, goal, now);
};
