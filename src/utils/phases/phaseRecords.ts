/** Stored phases: reading them back safely, and the small edits to one. */
import { isGoalKey } from '../../constants/goals/goalDefinitions.ts';
import { toSurplusKcal } from '../calculations/energySign.ts';
import { normalizeDateKey } from '../data/dateKeys.ts';
import { isRecord } from '../data/typedObject.ts';
import {
  addDays,
  isBreakDay,
  MAX_PHASE_SPAN_DAYS,
  resolvePhaseGoalKey,
  revisionOn,
} from './phasePlanning.ts';
import type {
  PhaseBreak,
  PhaseCheckInChoice,
  PhaseClosing,
  PhaseDirection,
  PhasePlan,
  PhaseRevision,
} from '../../types/phasePlan.ts';
import type { GoalKey } from '../../types/phases.ts';
import type { DateKey, SurplusKcal } from '../../types/primitives.ts';

const DIRECTIONS: readonly unknown[] = [
  'cut',
  'bulk',
  'maintain',
] satisfies PhaseDirection[];
const CHOICES: readonly unknown[] = [
  'keep',
  'calories',
  'date',
] satisfies PhaseCheckInChoice[];

const positive = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : null;

const time = (value: unknown): number => positive(value) ?? 0;

const readList = <Item>(
  value: unknown,
  read: (item: Record<string, unknown>) => Item | null
): Item[] =>
  Array.isArray(value)
    ? value.flatMap((item): Item[] => {
        const result = isRecord(item) ? read(item) : null;
        return result === null ? [] : [result];
      })
    : [];

const readRevision = (
  raw: Record<string, unknown>,
  direction: PhaseDirection
): PhaseRevision | null => {
  const from = normalizeDateKey(raw.from);
  const weight = positive(raw.weight);
  const targetWeight = positive(raw.targetWeight);
  const dailyDelta = Number(raw.dailyDelta);
  const span = Number(raw.span);
  if (
    !from ||
    weight === null ||
    !Number.isFinite(dailyDelta) ||
    !Number.isInteger(span) ||
    span < 0 ||
    span > MAX_PHASE_SPAN_DAYS ||
    (direction !== 'maintain' && targetWeight === null)
  ) {
    return null;
  }
  return {
    from,
    weight,
    targetWeight: direction === 'maintain' ? null : targetWeight,
    dailyDelta: toSurplusKcal(Math.round(dailyDelta)),
    span,
  };
};

const readBreak = (raw: Record<string, unknown>): PhaseBreak | null => {
  const startDate = normalizeDateKey(raw.startDate);
  const endDate = normalizeDateKey(raw.endDate);
  return startDate && endDate && startDate <= endDate
    ? { startDate, endDate }
    : null;
};

const readClosing = (value: unknown): PhaseClosing | null => {
  if (!isRecord(value)) {
    return null;
  }
  const lastDay = normalizeDateKey(value.lastDay);
  return lastDay
    ? {
        lastDay,
        reason: value.reason === 'finished' ? 'finished' : 'endedEarly',
        nextGoal: isGoalKey(value.nextGoal) ? value.nextGoal : 'maintenance',
      }
    : null;
};

/** A stored phase, or `null` when it could not be followed as a plan. */
export const normalizePhasePlan = (raw: unknown): PhasePlan | null => {
  if (!isRecord(raw) || !DIRECTIONS.includes(raw.direction)) {
    return null;
  }
  const direction = raw.direction as PhaseDirection;
  const id = String(raw.id ?? '').trim();
  const revisions = readList(raw.revisions, (item) =>
    readRevision(item, direction)
  ).sort((a, b) => a.from.localeCompare(b.from));
  const startDate = normalizeDateKey(raw.startDate);
  // A phase that lost its start date must not come back as a queued one.
  if (!id || revisions.length === 0 || (raw.startDate != null && !startDate)) {
    return null;
  }
  return {
    id,
    name: String(raw.name ?? '').trim() || 'Phase',
    direction,
    finishBy:
      direction !== 'maintain' && raw.finishBy === 'weight' ? 'weight' : 'date',
    startDate,
    revisions,
    proteinTarget: positive(raw.proteinTarget),
    breaks: mergeBreaks(readList(raw.breaks, readBreak)),
    checkIns: readList(raw.checkIns, (item) => {
      const date = normalizeDateKey(item.date);
      return date && CHOICES.includes(item.choice)
        ? { date, choice: item.choice as PhaseCheckInChoice }
        : null;
    }),
    closing: readClosing(raw.closing),
    createdAt: time(raw.createdAt),
    updatedAt: time(raw.updatedAt),
  };
};

export const normalizePhasePlans = (value: unknown): PhasePlan[] => {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap((raw): PhasePlan[] => {
    const phase = normalizePhasePlan(raw);
    if (!phase || seen.has(phase.id)) {
      return [];
    }
    seen.add(phase.id);
    return [phase];
  });
};

/** Breaks in order, with those that touch or overlap joined into one. */
export const mergeBreaks = (breaks: readonly PhaseBreak[]): PhaseBreak[] =>
  [...breaks]
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .reduce<PhaseBreak[]>((merged, next) => {
      const last = merged[merged.length - 1];
      if (last && next.startDate <= addDays(last.endDate, 1)) {
        merged[merged.length - 1] = {
          startDate: last.startDate,
          endDate: last.endDate > next.endDate ? last.endDate : next.endDate,
        };
      } else {
        merged.push(next);
      }
      return merged;
    }, []);

export const addBreak = (
  phase: PhasePlan,
  startDate: DateKey,
  days: number,
  now: number
): PhasePlan =>
  days < 1
    ? phase
    : {
        ...phase,
        breaks: mergeBreaks([
          ...phase.breaks,
          { startDate, endDate: addDays(startDate, days - 1) },
        ]),
        updatedAt: now,
      };

/** The day the running break ends, or `null`. */
export const breakEndsOn = (phase: PhasePlan, today: DateKey): DateKey | null =>
  phase.breaks.find(
    ({ startDate, endDate }) => startDate <= today && today <= endDate
  )?.endDate ?? null;

/** Resumes the plan today: the break ends yesterday, or never happened. */
export const endBreak = (
  phase: PhasePlan,
  today: DateKey,
  now: number
): PhasePlan =>
  isBreakDay(phase.breaks, today)
    ? {
        ...phase,
        breaks: phase.breaks.flatMap((pause): PhaseBreak[] => {
          if (today < pause.startDate || pause.endDate < today) {
            return [pause];
          }
          return pause.startDate === today
            ? []
            : [{ ...pause, endDate: addDays(today, -1) }];
        }),
        updatedAt: now,
      }
    : phase;

/** The phase a past day (or today) belonged to. */
export const findPhaseOn = (
  phases: readonly PhasePlan[],
  date: DateKey
): PhasePlan | null =>
  phases.find(
    (phase) =>
      phase.startDate !== null &&
      phase.startDate <= date &&
      (phase.closing === null || date <= phase.closing.lastDay)
  ) ?? null;

/** The goal and daily change a phase set on a past day; `null` without one. */
export const readPhaseGoalOn = (
  phases: readonly PhasePlan[],
  date: DateKey
): { goalKey: GoalKey; delta: SurplusKcal } | null => {
  const phase = findPhaseOn(phases, date);
  if (!phase) {
    return null;
  }
  if (isBreakDay(phase.breaks, date)) {
    return { goalKey: 'maintenance', delta: toSurplusKcal(0) };
  }
  const { dailyDelta } = revisionOn(phase, date);
  return {
    goalKey: resolvePhaseGoalKey(phase.direction, dailyDelta),
    delta: dailyDelta,
  };
};
