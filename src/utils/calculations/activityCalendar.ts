import { HealthConnectStatus } from '../../constants/health/healthSources.ts';
import { isHeartRateTrackingEnabled } from '../../constants/health/heartRate.ts';
import {
  formatDateKeyUtc,
  getTodayDateKey,
  getWindowDateKeys,
  normalizeDateKey,
  shiftDateKey,
} from '../data/dateKeys.ts';
import {
  calculateCardioCalories,
  calculateTrainingSessionCalories,
} from './calculations.ts';
import {
  resolveCardioSessionEpoc,
  resolveTrainingSessionEpoc,
} from './epoc.ts';
import {
  getHeartRateZone,
  resolveHeartRateProfile,
  resolveHeartRateZones,
} from './heartRate.ts';
import { resolveStepDetailsForDay } from './steps.ts';
import { getSessionActiveMinutes } from '../sessions/sessionTiming.ts';
import type { DateKey } from '../../types/primitives.ts';
import type { StepEntry } from '../../types/measurements.ts';
import type {
  CardioSession,
  CardioType,
  CardioTypeCatalog,
  TrainingSession,
  TrainingType,
  TrainingTypeCatalog,
} from '../../types/sessions.ts';
import type { UserDataInput } from '../../types/userData.ts';
import type { HeartRateZoneModel } from './heartRate.ts';
import type { StepMetrics } from './steps.ts';

export type ActivityCalendarFilter =
  (typeof ACTIVITY_CALENDAR_FILTERS)[keyof typeof ACTIVITY_CALENDAR_FILTERS];

export type LiveStepData = (StepMetrics & { stepCount?: number | null }) | null;

interface TrackedStepsInput {
  stepEntries?: StepEntry[] | null;
  liveStepData?: LiveStepData;
  healthConnectStatus?: string | null;
  todayDateKey?: string;
}

interface ActivityInput extends TrackedStepsInput {
  trainingSessions?: TrainingSession[] | null;
  cardioSessions?: CardioSession[] | null;
  trainingTypes?: TrainingTypeCatalog;
  cardioTypes?: CardioTypeCatalog;
  userData?: UserDataInput;
  stepGoal?: number | null;
}

interface ItemContext {
  dateKey: DateKey;
  userData: UserDataInput;
  epocEnabled: boolean;
  hrTrackingEnabled: boolean;
  heartRateZoneModel: HeartRateZoneModel | null;
}

interface DayRecordInput {
  dateKey: DateKey;
  steps: number;
  stepEntry?: StepEntry | null;
  stepGoal: number;
  rawTrainingSessions: TrainingSession[];
  rawCardioSessions: CardioSession[];
  trainingTypes: TrainingTypeCatalog;
  cardioTypes: CardioTypeCatalog;
  userData: UserDataInput;
  liveStepData: LiveStepData;
  healthConnectStatus: string | null;
  todayDateKey: DateKey;
}

export type ActivityDayRecord = ReturnType<typeof buildActivityDayRecord>;
export type ActivityDayIndex = Map<DateKey, ActivityDayRecord>;
export type ActivityItem =
  ReturnType<typeof resolveTrainingItem> | ReturnType<typeof resolveCardioItem>;
export type ActivityMonthSummary = ReturnType<typeof summarizeActivityMonth>;

interface MonthSummaryInput {
  dayIndex?: ActivityDayIndex | null;
  year: number;
  month: number;
  todayDateKey?: string;
  stepGoal?: number | null;
}

interface BurnSegment {
  key: string;
  label: string;
  value: number;
  colorClass: string;
}

export const ACTIVITY_CALENDAR_FILTERS = Object.freeze({
  ALL: 'all',
  STEPS: 'steps',
  WORKOUT: 'workout',
  CARDIO: 'cardio',
});

const VALID_FILTERS = new Set(Object.values(ACTIVITY_CALENDAR_FILTERS));

export const normalizeActivityCalendarFilter = (
  value: unknown
): ActivityCalendarFilter => {
  if (typeof value !== 'string') {
    return ACTIVITY_CALENDAR_FILTERS.ALL;
  }
  const normalized = value.trim().toLowerCase();
  return VALID_FILTERS.has(normalized)
    ? normalized
    : ACTIVITY_CALENDAR_FILTERS.ALL;
};

const resolveSessionDotKind = (
  hasTraining: boolean,
  hasCardio: boolean
): 'both' | 'training' | 'cardio' | null => {
  if (hasTraining && hasCardio) return 'both';
  if (hasTraining) return 'training';
  if (hasCardio) return 'cardio';
  return null;
};

const indexStepEntriesByDate = (
  stepEntries: StepEntry[] | null | undefined
) => {
  const byDate = new Map<DateKey, StepEntry>();
  if (Array.isArray(stepEntries)) {
    for (const entry of stepEntries) {
      const dateKey = normalizeDateKey(entry?.date);
      if (dateKey) byDate.set(dateKey, entry);
    }
  }
  return byDate;
};

/**
 * Resolve tracked-only steps per date (`YYYY-MM-DD`).
 * Never reads injected `calorie_target` snapshot steps.
 */
export const buildTrackedStepsByDateMap = ({
  stepEntries = [],
  liveStepData = null,
  healthConnectStatus = null,
  todayDateKey = getTodayDateKey(),
}: TrackedStepsInput = {}): Map<DateKey, number> => {
  const stepsByDate = new Map<DateKey, number>();
  const normalizedToday = normalizeDateKey(todayDateKey) ?? getTodayDateKey();

  if (Array.isArray(stepEntries)) {
    for (const entry of stepEntries) {
      const dateKey = normalizeDateKey(entry?.date);
      const rawSteps = Number(entry?.steps);
      if (dateKey && Number.isFinite(rawSteps) && rawSteps > 0) {
        stepsByDate.set(dateKey, Math.round(rawSteps));
      }
    }
  }

  if (
    healthConnectStatus === HealthConnectStatus.CONNECTED &&
    liveStepData?.stepCount != null
  ) {
    const liveSteps = Math.max(
      0,
      Math.round(Number(liveStepData.stepCount) || 0)
    );
    if (liveSteps > 0) {
      stepsByDate.set(normalizedToday, liveSteps);
    } else {
      stepsByDate.delete(normalizedToday);
    }
  }

  return stepsByDate;
};

const resolveStepGoal = (
  stepGoal: unknown,
  userData: UserDataInput
): number => {
  const candidate = Number(stepGoal ?? userData?.stepGoal ?? 10000);
  return Number.isFinite(candidate) && candidate > 0
    ? Math.round(candidate)
    : 10000;
};

const resolveTrainingItem = (
  session: TrainingSession,
  {
    dateKey,
    userData,
    trainingTypes,
    epocEnabled,
    hrTrackingEnabled,
    heartRateZoneModel,
  }: ItemContext & { trainingTypes: TrainingTypeCatalog }
) => {
  const trainingType: TrainingType | null =
    trainingTypes?.[session?.type] ?? null;
  const durationMinutes = Math.round(getSessionActiveMinutes(session));
  const calories = Math.round(
    calculateTrainingSessionCalories(
      { ...session, date: session?.date ?? dateKey },
      userData,
      trainingTypes
    ) || 0
  );
  const epoc = epocEnabled
    ? resolveTrainingSessionEpoc({
        session: { ...session, date: session?.date ?? dateKey },
        exerciseCalories: calories,
        trainingType,
        userData,
      })
    : null;
  const epocCalories = Math.round(Number(epoc?.totalCalories) || 0);
  const effortType = session?.effortType ?? 'intensity';
  const heartRateZone =
    hrTrackingEnabled && effortType === 'heartRate' && heartRateZoneModel
      ? getHeartRateZone(session?.averageHeartRate, heartRateZoneModel)
      : null;

  return {
    kind: 'training' as const,
    id: session?.id,
    session,
    label: trainingType?.label ?? 'Unknown training type',
    durationMinutes,
    calories,
    epocCalories,
    isMissingType: !trainingType,
    effortType,
    intensity: session?.intensity ?? 'moderate',
    averageHeartRate: session?.averageHeartRate ?? null,
    heartRateSource: session?.heartRateSource ?? null,
    heartRateZone,
    startTime: session?.startTime ?? null,
  };
};

const resolveCardioItem = (
  session: CardioSession,
  {
    dateKey,
    userData,
    cardioTypes,
    epocEnabled,
    hrTrackingEnabled,
    heartRateZoneModel,
  }: ItemContext & { cardioTypes: CardioTypeCatalog }
) => {
  const cardioType: CardioType | null = cardioTypes?.[session?.type] ?? null;
  const durationMinutes = Math.round(getSessionActiveMinutes(session));
  const calories = Math.round(
    calculateCardioCalories(
      { ...session, date: session?.date ?? dateKey },
      userData,
      cardioTypes
    ) || 0
  );
  const epoc = epocEnabled
    ? resolveCardioSessionEpoc({
        session: { ...session, date: session?.date ?? dateKey },
        exerciseCalories: calories,
        cardioType,
        userData,
      })
    : null;
  const epocCalories = Math.round(Number(epoc?.totalCalories) || 0);
  const effortType = session?.effortType ?? 'intensity';
  const heartRateZone =
    hrTrackingEnabled && effortType === 'heartRate' && heartRateZoneModel
      ? getHeartRateZone(session?.averageHeartRate, heartRateZoneModel)
      : null;

  return {
    kind: 'cardio' as const,
    id: session?.id,
    session,
    label: cardioType?.label ?? 'Unknown cardio type',
    durationMinutes,
    calories,
    epocCalories,
    isMissingType: !cardioType,
    effortType,
    intensity: session?.intensity ?? 'moderate',
    averageHeartRate: session?.averageHeartRate ?? null,
    heartRateSource: session?.heartRateSource ?? null,
    heartRateZone,
    startTime: session?.startTime ?? null,
    stepOverlapEnabled: Boolean(session?.stepOverlapEnabled),
  };
};

/** In the order they happened; sessions without a start time come last. */
const sortByStartTime = <Item extends { startTime: string | null }>(
  items: Item[]
): Item[] =>
  items.sort((a, b) =>
    a.startTime && b.startTime
      ? a.startTime.localeCompare(b.startTime)
      : Number(!a.startTime) - Number(!b.startTime)
  );

const buildActivityDayRecord = ({
  dateKey,
  steps,
  stepEntry = null,
  stepGoal,
  rawTrainingSessions,
  rawCardioSessions,
  trainingTypes,
  cardioTypes,
  userData,
  liveStepData,
  healthConnectStatus,
  todayDateKey,
}: DayRecordInput) => {
  const resolvedSteps =
    Number.isFinite(Number(steps)) && Number(steps) > 0
      ? Math.round(Number(steps))
      : 0;
  const resolvedGoal = resolveStepGoal(stepGoal, userData);
  const hasSteps = resolvedSteps > 0;
  const stepProgress =
    hasSteps && resolvedGoal > 0
      ? Math.min(100, (resolvedSteps / resolvedGoal) * 100)
      : null;
  const stepGoalMet =
    hasSteps && resolvedGoal > 0 && resolvedSteps >= resolvedGoal;

  const useLiveExtras =
    dateKey === todayDateKey &&
    healthConnectStatus === HealthConnectStatus.CONNECTED &&
    liveStepData?.stepCount != null;

  // Same resolver as TDEE and Step Tracker: steps taken inside a step-based
  // cardio session are already priced in the cardio burn.
  const stepDetails = hasSteps
    ? resolveStepDetailsForDay({
        steps: resolvedSteps,
        stepEntry: stepEntry ?? { date: dateKey, steps: resolvedSteps },
        stepMetrics: useLiveExtras
          ? {
              distanceMeters: liveStepData?.distanceMeters,
              flightsClimbed: liveStepData?.flightsClimbed,
            }
          : undefined,
        dateKey,
        userData,
        cardioSessions: rawCardioSessions,
        cardioTypes,
      })
    : null;
  const stepCalories = stepDetails ? Math.round(stepDetails.calories || 0) : 0;
  const stepDistanceKm = stepDetails ? Number(stepDetails.distanceKm) || 0 : 0;

  const epocEnabled = userData?.epocEnabled ?? true;
  const hrTrackingEnabled = isHeartRateTrackingEnabled(userData);
  const hasAnyHrSession =
    hrTrackingEnabled &&
    (rawTrainingSessions.some((s) => s?.effortType === 'heartRate') ||
      rawCardioSessions.some((s) => s?.effortType === 'heartRate'));
  const heartRateZoneModel = hasAnyHrSession
    ? resolveHeartRateZones(resolveHeartRateProfile(userData, dateKey))
    : null;

  const resolvedTraining = sortByStartTime(
    rawTrainingSessions.map((session) =>
      resolveTrainingItem(session, {
        dateKey,
        userData,
        trainingTypes,
        epocEnabled,
        hrTrackingEnabled,
        heartRateZoneModel,
      })
    )
  );
  const resolvedCardio = sortByStartTime(
    rawCardioSessions.map((session) =>
      resolveCardioItem(session, {
        dateKey,
        userData,
        cardioTypes,
        epocEnabled,
        hrTrackingEnabled,
        heartRateZoneModel,
      })
    )
  );

  const trainingCount = resolvedTraining.length;
  const trainingMinutes = resolvedTraining.reduce(
    (sum, item) => sum + item.durationMinutes,
    0
  );
  const trainingCalories = resolvedTraining.reduce(
    (sum, item) => sum + item.calories,
    0
  );
  const trainingEpoc = resolvedTraining.reduce(
    (sum, item) => sum + item.epocCalories,
    0
  );

  const cardioCount = resolvedCardio.length;
  const cardioMinutes = resolvedCardio.reduce(
    (sum, item) => sum + item.durationMinutes,
    0
  );
  const cardioCalories = resolvedCardio.reduce(
    (sum, item) => sum + item.calories,
    0
  );
  const cardioEpoc = resolvedCardio.reduce(
    (sum, item) => sum + item.epocCalories,
    0
  );

  const hasTraining = trainingCount > 0;
  const hasCardio = cardioCount > 0;
  const hasAnyActivity = hasSteps || hasTraining || hasCardio;
  const totalSessions = trainingCount + cardioCount;
  const totalSessionMinutes = trainingMinutes + cardioMinutes;
  const totalEpoc = trainingEpoc + cardioEpoc;
  const totalActiveBurn =
    stepCalories + trainingCalories + cardioCalories + totalEpoc;

  return {
    date: dateKey,
    steps: resolvedSteps,
    stepGoal: resolvedGoal,
    stepProgress,
    stepGoalMet,
    stepCalories,
    stepDistanceKm,
    stepDetails,
    trainingSessions: resolvedTraining,
    cardioSessions: resolvedCardio,
    trainingCount,
    trainingMinutes,
    trainingCalories,
    trainingEpoc,
    cardioCount,
    cardioMinutes,
    cardioCalories,
    cardioEpoc,
    totalSessions,
    totalSessionMinutes,
    totalActiveBurn,
    totalEpoc,
    hasTraining,
    hasCardio,
    hasSteps,
    hasAnyActivity,
    sessionDotKind: resolveSessionDotKind(hasTraining, hasCardio),
  };
};

/**
 * Index all dates with tracked steps, workouts, or cardio sessions.
 */
export const buildActivityDayIndex = ({
  stepEntries = [],
  trainingSessions = [],
  cardioSessions = [],
  trainingTypes = {},
  cardioTypes = {},
  userData = {},
  liveStepData = null,
  healthConnectStatus = null,
  stepGoal,
  todayDateKey = getTodayDateKey(),
}: ActivityInput = {}): ActivityDayIndex => {
  const normalizedToday = normalizeDateKey(todayDateKey) ?? getTodayDateKey();
  const resolvedGoal = resolveStepGoal(stepGoal, userData);
  const stepsByDate = buildTrackedStepsByDateMap({
    stepEntries,
    liveStepData,
    healthConnectStatus,
    todayDateKey: normalizedToday,
  });
  const stepEntryByDate = indexStepEntriesByDate(stepEntries);

  const trainingByDate = new Map<DateKey, TrainingSession[]>();
  if (Array.isArray(trainingSessions)) {
    for (const session of trainingSessions) {
      const dateKey = normalizeDateKey(session?.date);
      if (!dateKey) continue;
      let list = trainingByDate.get(dateKey);
      if (!list) {
        list = [];
        trainingByDate.set(dateKey, list);
      }
      list.push(session);
    }
  }

  const cardioByDate = new Map<DateKey, CardioSession[]>();
  if (Array.isArray(cardioSessions)) {
    for (const session of cardioSessions) {
      const dateKey = normalizeDateKey(session?.date);
      if (!dateKey) continue;
      let list = cardioByDate.get(dateKey);
      if (!list) {
        list = [];
        cardioByDate.set(dateKey, list);
      }
      list.push(session);
    }
  }

  const allDates = new Set([
    ...stepsByDate.keys(),
    ...trainingByDate.keys(),
    ...cardioByDate.keys(),
  ]);

  const index: ActivityDayIndex = new Map();
  for (const dateKey of allDates) {
    const record = buildActivityDayRecord({
      dateKey,
      steps: stepsByDate.get(dateKey) ?? 0,
      stepEntry: stepEntryByDate.get(dateKey),
      stepGoal: resolvedGoal,
      rawTrainingSessions: trainingByDate.get(dateKey) ?? [],
      rawCardioSessions: cardioByDate.get(dateKey) ?? [],
      trainingTypes,
      cardioTypes,
      userData,
      liveStepData,
      healthConnectStatus,
      todayDateKey: normalizedToday,
    });
    if (record.hasAnyActivity) {
      index.set(dateKey, record);
    }
  }

  return index;
};

/**
 * Build a single-date ActivityDayRecord for any arbitrary date (including rest days).
 */
export const buildActivityDayDetail = (
  dateKey: unknown,
  {
    stepEntries = [],
    trainingSessions = [],
    cardioSessions = [],
    trainingTypes = {},
    cardioTypes = {},
    userData = {},
    liveStepData = null,
    healthConnectStatus = null,
    stepGoal,
    todayDateKey = getTodayDateKey(),
  }: ActivityInput = {}
): ActivityDayRecord | null => {
  const normalizedDate = normalizeDateKey(dateKey);
  const normalizedToday = normalizeDateKey(todayDateKey) ?? getTodayDateKey();
  const resolvedGoal = resolveStepGoal(stepGoal, userData);

  if (!normalizedDate) {
    return null;
  }

  const stepsByDate = buildTrackedStepsByDateMap({
    stepEntries,
    liveStepData,
    healthConnectStatus,
    todayDateKey: normalizedToday,
  });

  const rawTrainingSessions = Array.isArray(trainingSessions)
    ? trainingSessions.filter(
        (session) => normalizeDateKey(session?.date) === normalizedDate
      )
    : [];
  const rawCardioSessions = Array.isArray(cardioSessions)
    ? cardioSessions.filter(
        (session) => normalizeDateKey(session?.date) === normalizedDate
      )
    : [];

  return buildActivityDayRecord({
    dateKey: normalizedDate,
    steps: stepsByDate.get(normalizedDate) ?? 0,
    stepEntry: indexStepEntriesByDate(stepEntries).get(normalizedDate),
    stepGoal: resolvedGoal,
    rawTrainingSessions,
    rawCardioSessions,
    trainingTypes,
    cardioTypes,
    userData,
    liveStepData,
    healthConnectStatus,
    todayDateKey: normalizedToday,
  });
};

/**
 * Aggregate activity metrics for a calendar month (up to `todayDateKey`).
 *
 * Today is still in progress, so everything counted per day (steps, step
 * goals, burn, active days and their averages) leaves it out until it is over.
 * A logged session is already final, so today's count straight away.
 */
export const summarizeActivityMonth = ({
  dayIndex = new Map(),
  year,
  month,
  todayDateKey = getTodayDateKey(),
  stepGoal,
}: MonthSummaryInput) => {
  const normalizedToday = normalizeDateKey(todayDateKey) ?? getTodayDateKey();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const resolvedGoal =
    Number.isFinite(Number(stepGoal)) && Number(stepGoal) > 0
      ? Math.round(Number(stepGoal))
      : null;

  let finishedDays = 0;
  let recordedDays = 0;
  let activeDays = 0;
  let workoutDays = 0;
  let workoutSessions = 0;
  let workoutMinutes = 0;
  let workoutCalories = 0;
  let cardioDays = 0;
  let cardioSessions = 0;
  let cardioMinutes = 0;
  let cardioCalories = 0;
  let stepLoggedDays = 0;
  let stepGoalMetDays = 0;
  let totalSteps = 0;
  let bestSteps = 0;
  let bestStepDate: DateKey | null = null;
  let totalStepCalories = 0;
  let totalStepDistanceKm = 0;
  let totalActiveBurn = 0;
  let totalEpoc = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = formatDateKeyUtc(new Date(Date.UTC(year, month, day)));
    if (!dateKey || dateKey > normalizedToday) {
      continue;
    }
    const isFinished = dateKey < normalizedToday;
    if (isFinished) {
      finishedDays += 1;
    }

    const record = dayIndex?.get(dateKey);
    if (!record || !record.hasAnyActivity) {
      continue;
    }

    recordedDays += 1;

    if (record.hasTraining) {
      workoutDays += 1;
      workoutSessions += record.trainingCount;
      workoutMinutes += record.trainingMinutes;
      workoutCalories += record.trainingCalories;
    }

    if (record.hasCardio) {
      cardioDays += 1;
      cardioSessions += record.cardioCount;
      cardioMinutes += record.cardioMinutes;
      cardioCalories += record.cardioCalories;
    }

    if (!isFinished) {
      continue;
    }

    activeDays += 1;
    totalActiveBurn += record.totalActiveBurn;
    totalEpoc += record.totalEpoc;

    if (record.hasSteps) {
      stepLoggedDays += 1;
      totalSteps += record.steps;
      totalStepCalories += record.stepCalories;
      totalStepDistanceKm += record.stepDistanceKm;
      if (record.steps > bestSteps) {
        bestSteps = record.steps;
        bestStepDate = dateKey;
      }
      const goalMet = resolvedGoal
        ? record.steps >= resolvedGoal
        : record.stepGoalMet;
      if (goalMet) {
        stepGoalMetDays += 1;
      }
    }
  }

  return {
    daysInMonth,
    /** Days of the month that are over. */
    finishedDays,
    /** Days with any activity, today included: the rows in the month's list. */
    recordedDays,
    /** Finished days with any activity. */
    activeDays,
    workoutDays,
    workoutSessions,
    workoutMinutes,
    workoutCalories,
    avgWorkoutMinutes:
      workoutSessions > 0 ? Math.round(workoutMinutes / workoutSessions) : 0,
    avgWorkoutCalories:
      workoutSessions > 0 ? Math.round(workoutCalories / workoutSessions) : 0,
    cardioDays,
    cardioSessions,
    cardioMinutes,
    cardioCalories,
    avgCardioMinutes:
      cardioSessions > 0 ? Math.round(cardioMinutes / cardioSessions) : 0,
    avgCardioCalories:
      cardioSessions > 0 ? Math.round(cardioCalories / cardioSessions) : 0,
    stepLoggedDays,
    stepGoalMetDays,
    avgSteps: stepLoggedDays > 0 ? Math.round(totalSteps / stepLoggedDays) : 0,
    totalSteps,
    bestSteps,
    bestStepDate,
    totalStepCalories,
    totalStepDistanceKm: Math.round(totalStepDistanceKm * 100) / 100,
    totalActiveBurn,
    avgActiveBurn:
      activeDays > 0 ? Math.round(totalActiveBurn / activeDays) : 0,
    totalEpoc,
  };
};

/**
 * Positive non-zero energy burn segments for one activity day, in canonical order.
 */
export const buildActivityBurnSegments = (
  dayRecord: Partial<ActivityDayRecord> | null | undefined,
  { epocEnabled = true }: { epocEnabled?: boolean } = {}
): BurnSegment[] => {
  if (!dayRecord || typeof dayRecord !== 'object') {
    return [];
  }

  const segments: BurnSegment[] = [];
  const stepCalories = Math.max(
    0,
    Math.round(Number(dayRecord.stepCalories) || 0)
  );
  const trainingCalories = Math.max(
    0,
    Math.round(Number(dayRecord.trainingCalories) || 0)
  );
  const cardioCalories = Math.max(
    0,
    Math.round(Number(dayRecord.cardioCalories) || 0)
  );
  const epocCalories = epocEnabled
    ? Math.max(0, Math.round(Number(dayRecord.totalEpoc) || 0))
    : 0;

  if (stepCalories > 0) {
    segments.push({
      key: 'steps',
      label: 'Steps',
      value: stepCalories,
      colorClass: 'bg-accent-green',
    });
  }
  if (trainingCalories > 0) {
    segments.push({
      key: 'workout',
      label: 'Workouts',
      value: trainingCalories,
      colorClass: 'bg-accent-blue',
    });
  }
  if (cardioCalories > 0) {
    segments.push({
      key: 'cardio',
      label: 'Cardio',
      value: cardioCalories,
      colorClass: 'bg-accent-red',
    });
  }
  if (epocCalories > 0) {
    segments.push({
      key: 'epoc',
      label: 'EPOC',
      value: epocCalories,
      colorClass: 'bg-accent-teal',
    });
  }

  return segments;
};

/**
 * Filter indexed activity records up to `todayDateKey` by pillar filter,
 * sorted newest-first for CalendarListView.
 */
export const filterActivityDayRecords = (
  dayIndex: ActivityDayIndex | null | undefined,
  {
    filter = ACTIVITY_CALENDAR_FILTERS.ALL,
    todayDateKey = getTodayDateKey(),
  }: { filter?: string; todayDateKey?: string } = {}
): ActivityDayRecord[] => {
  if (!(dayIndex instanceof Map) || dayIndex.size === 0) {
    return [];
  }

  const normalizedToday = normalizeDateKey(todayDateKey) ?? getTodayDateKey();
  const normalizedFilter = normalizeActivityCalendarFilter(filter);
  const items: ActivityDayRecord[] = [];

  for (const record of dayIndex.values()) {
    if (!record?.date || record.date > normalizedToday) {
      continue;
    }
    const matches =
      normalizedFilter === ACTIVITY_CALENDAR_FILTERS.STEPS
        ? record.hasSteps
        : normalizedFilter === ACTIVITY_CALENDAR_FILTERS.WORKOUT
          ? record.hasTraining
          : normalizedFilter === ACTIVITY_CALENDAR_FILTERS.CARDIO
            ? record.hasCardio
            : record.hasAnyActivity;

    if (matches) {
      items.push(record);
    }
  }

  items.sort((a, b) => b.date.localeCompare(a.date));
  return items;
};

const isStreakDay = (record: ActivityDayRecord | undefined): boolean =>
  Boolean(
    record && (record.stepGoalMet || record.hasTraining || record.hasCardio)
  );

/**
 * Projection for `ActivityCalendarCard` on ActivityScreen:
 * 14-day movement strip, 7d stats, total active days, and movement streak.
 */
export const buildActivityCardSummary = ({
  dayIndex = new Map(),
  todayDateKey = getTodayDateKey(),
  windowDays = 14,
}: {
  dayIndex?: ActivityDayIndex | null;
  todayDateKey?: string;
  windowDays?: number;
} = {}) => {
  const normalizedToday = normalizeDateKey(todayDateKey) ?? getTodayDateKey();
  const windowKeys = getWindowDateKeys(normalizedToday, windowDays);

  let totalActiveDays = 0;
  let firstActiveDate: DateKey | null = null;

  if (dayIndex instanceof Map) {
    for (const [dateKey, record] of dayIndex.entries()) {
      if (dateKey <= normalizedToday && record?.hasAnyActivity) {
        totalActiveDays += 1;
        if (!firstActiveDate || dateKey < firstActiveDate) {
          firstActiveDate = dateKey;
        }
      }
    }
  }

  const days = windowKeys.map((dateKey) => {
    const record = dayIndex?.get(dateKey) ?? null;
    return {
      date: dateKey,
      steps: record?.steps ?? 0,
      stepProgress: record?.stepProgress ?? null,
      stepGoalMet: record?.stepGoalMet ?? false,
      hasTraining: record?.hasTraining ?? false,
      hasCardio: record?.hasCardio ?? false,
      sessionDotKind: record?.sessionDotKind ?? null,
      hasAnyActivity: record?.hasAnyActivity ?? false,
      isToday: dateKey === normalizedToday,
    };
  });

  const last7Keys = windowKeys.slice(-7);
  let activeDays7 = 0;
  let sessions7 = 0;
  let minutes7 = 0;
  let stepDays7 = 0;
  let stepsSum7 = 0;
  let stepGoalHits7 = 0;
  let activeBurnSum7 = 0;

  for (const dateKey of last7Keys) {
    const record = dayIndex?.get(dateKey) ?? null;
    if (!record) continue;
    if (record.hasAnyActivity) {
      activeDays7 += 1;
      activeBurnSum7 += record.totalActiveBurn;
    }
    sessions7 += record.totalSessions;
    minutes7 += record.totalSessionMinutes;
    if (record.hasSteps) {
      stepDays7 += 1;
      stepsSum7 += record.steps;
      if (record.stepGoalMet) {
        stepGoalHits7 += 1;
      }
    }
  }

  const activeDays14 = days.filter((day) => day.hasAnyActivity).length;

  let streak = 0;
  if (dayIndex instanceof Map && dayIndex.size > 0) {
    const todayRecord = dayIndex.get(normalizedToday);
    let cursor = isStreakDay(todayRecord)
      ? normalizedToday
      : shiftDateKey(normalizedToday, -1);

    while (cursor && isStreakDay(dayIndex.get(cursor))) {
      streak += 1;
      cursor = shiftDateKey(cursor, -1);
    }
  }

  return {
    totalActiveDays,
    firstActiveDate,
    days,
    activeDays7,
    activeDays14,
    sessions7,
    minutes7,
    avgSteps7: stepDays7 > 0 ? Math.round(stepsSum7 / stepDays7) : 0,
    stepGoalHits7,
    avgActiveBurn7:
      activeDays7 > 0 ? Math.round(activeBurnSum7 / activeDays7) : 0,
    streak,
  };
};
