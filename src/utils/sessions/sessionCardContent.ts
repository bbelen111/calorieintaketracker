/**
 * What the Workouts and Cardio cards say about the latest session (pure;
 * Node-tested in tests/utils/sessionCardContent.test.ts).
 */
import { REGION_SCENES } from '../../constants/activity/bodyFigure/scenes.ts';
import { getDateKeyDayDifference } from '../data/dateKeys.ts';
import {
  getSessionActiveHours,
  getSessionActiveMinutes,
} from './sessionTiming.ts';
import type { DateKey } from '../../types/primitives.ts';
import type {
  CardioSession,
  CardioType,
  SessionBase,
  TrainingSession,
} from '../../types/sessions.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

/** `strong` stands out, `text` follows it quietly. */
export interface SessionFact {
  strong: string;
  text?: string;
}

export interface SessionCardContent {
  /** What it burned and when, under the card's title. */
  subtitle: string;
  /** What was done: the session's own name, or its type. */
  headline: string;
  minutes: string;
  facts: SessionFact[];
}

interface ContentOptions {
  units: UnitFormatter;
  /** Without EPOC, as in the hubs. */
  calories: number;
  typeLabel: string;
  dateKey: DateKey;
  todayKey: DateKey;
  /** Sessions on that same day besides this one. */
  othersThatDay: number;
  showHeartRate: boolean;
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  timeZone: 'UTC',
});
const MONTH_DAY = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

export const formatSessionDay = (
  dateKey: DateKey,
  todayKey: DateKey
): string => {
  const daysAgo = getDateKeyDayDifference(dateKey, todayKey);
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  const date = new Date(`${dateKey}T00:00:00Z`);
  return daysAgo != null && daysAgo > 1 && daysAgo < 7
    ? WEEKDAY.format(date)
    : MONTH_DAY.format(date);
};

const buildSubtitle = ({
  units: { energy },
  calories,
  dateKey,
  todayKey,
}: ContentOptions): string => {
  const day = formatSessionDay(dateKey, todayKey);
  return calories > 0
    ? `≈ ${energy.value(calories, { grouping: false })} ${energy.unit} · ${day}`
    : day;
};

const buildEffortFact = (
  session: TrainingSession,
  showHeartRate: boolean
): SessionFact => {
  const heartRate = Math.round(Number(session.averageHeartRate));
  if (showHeartRate && session.effortType === 'heartRate' && heartRate > 0) {
    return { strong: String(heartRate), text: 'bpm' };
  }
  if (session.rpe != null) return { strong: String(session.rpe), text: 'RPE' };
  const intensity = session.intensity || 'moderate';
  return {
    strong: intensity.charAt(0).toUpperCase() + intensity.slice(1),
    text: 'effort',
  };
};

const buildOthersFact = (count: number): SessionFact[] =>
  count > 0 ? [{ strong: `+${count}`, text: 'that day' }] : [];

const buildLead = (session: SessionBase, options: ContentOptions) => ({
  subtitle: buildSubtitle(options),
  headline: session.title?.trim() || options.typeLabel,
  minutes: Math.round(getSessionActiveMinutes(session)).toLocaleString(),
});

export const buildWorkoutContent = (
  session: TrainingSession,
  options: ContentOptions
): SessionCardContent => {
  const region = session.bodyRegion && REGION_SCENES[session.bodyRegion];
  return {
    ...buildLead(session, options),
    facts: [
      ...(region ? [{ strong: region.label }] : []),
      buildEffortFact(session, options.showHeartRate),
      ...buildOthersFact(options.othersThatDay),
    ],
  };
};

/** Pace for a walk or a run, speed for everything else. */
const buildDistanceFacts = (
  session: CardioSession,
  gait: CardioType['gait'],
  { distance }: UnitFormatter
): SessionFact[] => {
  const distanceKm = Number(session.metrics?.distanceMeters) / 1000;
  const covered = distanceKm > 0 ? distance.toNumber(distanceKm) : null;
  if (covered == null || covered < 0.05) return [];
  const facts = [{ strong: covered.toFixed(1), text: distance.unit }];
  const hours = getSessionActiveHours(session);
  if (hours <= 0) return facts;
  const kmh = distanceKm / hours;
  if (gait) {
    const pace = distance.pace(kmh);
    return pace ? [...facts, { strong: pace, text: distance.paceUnit }] : facts;
  }
  const speed = distance.toNumber(kmh);
  return speed
    ? [...facts, { strong: speed.toFixed(1), text: distance.speedUnit }]
    : facts;
};

export const buildCardioContent = (
  session: CardioSession,
  { gait, ...options }: ContentOptions & { gait?: CardioType['gait'] }
): SessionCardContent => ({
  ...buildLead(session, options),
  facts: [
    ...buildDistanceFacts(session, gait, options.units),
    buildEffortFact(session, options.showHeartRate),
    ...buildOthersFact(options.othersThatDay),
  ],
});
