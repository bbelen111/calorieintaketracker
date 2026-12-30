/**
 * The three moments a phase sends a reminder: a check-in is ready, a break
 * ends, the phase is finished. Read by the scheduled notifications and by the
 * in-app inbox.
 */
import { isCheckInReady, lastCheckInDate } from './phaseCheckIn.ts';
import { addDays } from './phasePlanning.ts';
import { breakEndsOn } from './phaseRecords.ts';
import { findCurrentPhase, finishedOn } from './phaseProgress.ts';
import type { PhasePlan } from '../../types/phasePlan.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { PhaseData } from './phaseProgress.ts';

export interface PhaseReminder {
  type: 'checkIn' | 'breakEnding' | 'finished';
  phaseId: string;
  date: DateKey;
  /** "HH:MM", local time. */
  time: string;
  title: string;
  body: string;
}

const MORNING = '10:00';
const EVENING = '19:00';

/**
 * The reminders that fall in the `days` days from `today` on. A coming
 * check-in counts once its week already has enough logged.
 */
export const buildPhaseReminders = (
  phases: readonly PhasePlan[],
  data: PhaseData,
  today: DateKey,
  days: number
): PhaseReminder[] => {
  const phase = findCurrentPhase(phases, today);
  if (!phase) {
    return [];
  }
  const { id: phaseId, name } = phase;
  return Array.from({ length: days }, (_, offset) =>
    addDays(today, offset)
  ).flatMap((date): PhaseReminder[] => {
    // The day after, so a finish that a weigh-in decides is known by then.
    if (finishedOn(phase, data.weightEntries, date) === addDays(date, -1)) {
      return [
        {
          type: 'finished',
          phaseId,
          date,
          time: MORNING,
          title: `${name} is complete`,
          body: 'The end review is ready.',
        },
      ];
    }
    if (breakEndsOn(phase, date) === date) {
      return [
        {
          type: 'breakEnding',
          phaseId,
          date,
          time: EVENING,
          title: 'Break ends today',
          body: `${name} resumes tomorrow.`,
        },
      ];
    }
    return lastCheckInDate(phase, date) === date &&
      isCheckInReady(phase, data, date)
      ? [
          {
            type: 'checkIn',
            phaseId,
            date,
            time: MORNING,
            title: 'Weekly check-in ready',
            body: `Review the past week of ${name}.`,
          },
        ]
      : [];
  });
};
