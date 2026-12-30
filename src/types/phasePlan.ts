import type { MacroLocks } from './food.ts';
import type { GoalKey } from './phases.ts';
import type { DateKey, SurplusKcal } from './primitives.ts';

export type PhaseDirection = 'cut' | 'bulk' | 'maintain';

/**
 * What ends a phase: reaching the target weight (the date is a forecast) or
 * reaching the end date (the weight is a forecast). A maintain phase always
 * ends on a date.
 */
export type PhaseFinishBy = 'weight' | 'date';

/**
 * The plan from one day on. Creating a phase writes the first revision; an
 * edit or an accepted check-in adds one, so earlier days keep the plan they
 * had.
 */
export interface PhaseRevision {
  from: DateKey;
  /** Trend weight (kg) on `from`. */
  weight: number;
  /** kg; `null` for a maintain phase. */
  targetWeight: number | null;
  dailyDelta: SurplusKcal;
  /**
   * Days from `from` to the last day, breaks not counted. A break moves the
   * end of a `weight` phase back; the end of a `date` phase stays.
   */
  span: number;
}

/** Days eaten at TDEE inside a phase, both ends included. */
export interface PhaseBreak {
  startDate: DateKey;
  endDate: DateKey;
}

export type PhaseCheckInChoice = 'keep' | 'calories' | 'date';

/** An answered check-in; `date` is the day it was due. */
export interface PhaseCheckInRecord {
  date: DateKey;
  choice: PhaseCheckInChoice;
}

export interface PhaseClosing {
  /** The phase's last day. */
  lastDay: DateKey;
  reason: 'finished' | 'endedEarly';
  /** The goal to go on with when no phase follows. */
  nextGoal: GoalKey;
}

export interface PhasePlan {
  id: string;
  name: string;
  direction: PhaseDirection;
  finishBy: PhaseFinishBy;
  /**
   * The first day. `null` for a queued phase that starts when the one before
   * it has been reviewed.
   */
  startDate: DateKey | null;
  /** Oldest first, never empty; the last one is the plan in force. */
  revisions: PhaseRevision[];
  /** g/day; `null` leaves the macro settings alone. */
  proteinTarget: number | null;
  breaks: PhaseBreak[];
  checkIns: PhaseCheckInRecord[];
  closing: PhaseClosing | null;
  createdAt: number;
  updatedAt: number;
}

/** The user's own settings, put back when no phase sets them any more. */
export interface SettingsBeforePhase {
  goal: GoalKey;
  macroLocks: MacroLocks;
}
