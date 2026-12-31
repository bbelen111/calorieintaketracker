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
  subtitle: string;
  value: string;
  unit: string;
  facts: SessionFact[];
}

interface ContentOptions {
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

const buildSubtitle = (
  session: SessionBase,
  { typeLabel, dateKey, todayKey }: ContentOptions
): string =>
  `${session.title?.trim() || typeLabel} · ${formatSessionDay(dateKey, todayKey)}`;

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

const formatMinutes = (session: SessionBase): string =>
  Math.round(getSessionActiveMinutes(session)).toLocaleString();

export const buildWorkoutContent = (
  session: TrainingSession,
  options: ContentOptions
): SessionCardContent => {
  const region = session.bodyRegion && REGION_SCENES[session.bodyRegion];
  return {
    subtitle: buildSubtitle(session, options),
    value: formatMinutes(session),
    unit: 'min',
    facts: [
      ...(region ? [{ strong: region.label }] : []),
      buildEffortFact(session, options.showHeartRate),
      ...buildOthersFact(options.othersThatDay),
    ],
  };
};

/** Pace for a walk or a run, speed for everything else. */
const buildSpeedFact = (
  distanceKm: number,
  hours: number,
  gait: CardioType['gait'],
  { distance }: UnitFormatter
): SessionFact[] => {
  if (hours <= 0) return [];
  const kmh = distanceKm / hours;
  if (gait) {
    const pace = distance.pace(kmh);
    return pace ? [{ strong: pace, text: distance.paceUnit }] : [];
  }
  const speed = distance.toNumber(kmh);
  return speed ? [{ strong: speed.toFixed(1), text: distance.speedUnit }] : [];
};

export const buildCardioContent = (
  session: CardioSession,
  {
    units,
    gait,
    ...options
  }: ContentOptions & { units: UnitFormatter; gait?: CardioType['gait'] }
): SessionCardContent => {
  const minutes = formatMinutes(session);
  const effort = buildEffortFact(session, options.showHeartRate);
  const others = buildOthersFact(options.othersThatDay);
  const subtitle = buildSubtitle(session, options);
  const distanceKm = Number(session.metrics?.distanceMeters) / 1000;
  const distance = distanceKm > 0 ? units.distance.toNumber(distanceKm) : null;
  if (distance == null || distance < 0.05) {
    return {
      subtitle,
      value: minutes,
      unit: 'min',
      facts: [effort, ...others],
    };
  }
  return {
    subtitle,
    value: distance.toFixed(1),
    unit: units.distance.unit,
    facts: [
      { strong: minutes, text: 'min' },
      ...buildSpeedFact(
        distanceKm,
        getSessionActiveHours(session),
        gait,
        units
      ),
      effort,
      ...others,
    ],
  };
};
