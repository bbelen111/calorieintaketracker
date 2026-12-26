import { getTodayDateKey } from '../data/dateKeys.ts';
import type { GoalKey, PhaseCreationMode } from '../../types/phases.ts';

/** The phase form's working copy; numbers stay text while being typed. */
export interface PhaseDraft {
  name: string;
  creationMode: PhaseCreationMode;
  startDate: string;
  endDate: string;
  goalType: GoalKey;
  targetWeight: string | number;
  targetBodyFat: string | number;
}

export const parseNullablePhaseNumber = (value: unknown): number | null => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : null;
};

export const createDefaultPhaseDraft = (): PhaseDraft => ({
  name: '',
  creationMode: 'goal',
  startDate: getTodayDateKey(),
  endDate: '',
  goalType: 'maintenance',
  targetWeight: '',
  targetBodyFat: '',
});
