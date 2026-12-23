import { getTodayDateKey } from '../data/dateKeys.js';

export const parseNullablePhaseNumber = (value) => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  const numeric = Number(trimmed);
  return Number.isFinite(numeric) ? numeric : null;
};

export const createDefaultPhaseDraft = () => ({
  name: '',
  creationMode: 'goal',
  startDate: getTodayDateKey(),
  endDate: '',
  goalType: 'maintenance',
  targetWeight: '',
  targetBodyFat: '',
});
