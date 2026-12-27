import { memo, useMemo } from 'react';
import { ChevronRight, Dumbbell, Heart, Plus } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { calculateTrainingSessionCalories } from '../../../utils/calculations/calculations.ts';
import { resolveStepDetailsForDay } from '../../../utils/calculations/steps.ts';
import {
  resolveCardioSessionEpoc,
  resolveTrainingSessionEpoc,
} from '../../../utils/calculations/epoc.ts';
import {
  getDateKeyDayDifference,
  getTodayDateKey,
  getWindowDateKeys,
} from '../../../utils/data/dateKeys.ts';
import {
  ACTIVITY_HERO_KEYS,
  normalizeActivityHeroOrder,
} from '../../../constants/activity/activityHeroes.ts';
import { HealthConnectStatus } from '../../../constants/health/healthSources.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { LiveStepsCard } from '../common/LiveStepsCard.tsx';
import { ActivityCalendarCard } from '../common/ActivityCalendarCard.tsx';
import { CardHintAnchor, CardHintFooter } from '../common/CardHint.tsx';
import { ActivityHeaderActions } from '../common/ActivityHeaderActions.tsx';
import { ActivityHubTitle } from '../common/ActivityHubTitle.tsx';
import { TabDrillContainer } from '../common/TabDrillContainer.tsx';
import { getSessionActiveMinutes } from '../../../utils/sessions/sessionTiming.ts';
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';
import type {
  CardioSession,
  CardioTypeCatalog,
  Session,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../../types/sessions.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { ActivityHeroKey, UserData } from '../../../types/userData.ts';

interface WeekSummary {
  days: {
    dateKey: DateKey;
    isToday: boolean;
    count: number;
    minutes: number;
  }[];
  sessionCount: number;
  totalMinutes: number;
}

interface LatestSession {
  label: string;
  dateKey: DateKey | null;
  relativeDate: string;
}

interface WeeklyStripProps {
  weekSummary: WeekSummary;
  latestContext: LatestSession | null;
  accent: 'red' | 'blue';
}

interface ActivityHeroListProps extends Pick<
  ComponentProps<typeof LiveStepsCard>,
  | 'liveStepData'
  | 'healthConnectStatus'
  | 'healthConnectLoading'
  | 'healthConnectError'
  | 'onConnectHealth'
  | 'onRefreshSteps'
  | 'onOpenBreakdown'
  | 'onOpenStepTracker'
  | 'stepGoal'
> {
  userData?: UserData;
  isLiveStepsTarget?: boolean;
  onOpenStepsHub?: () => void;
  onOpenWorkoutHub?: () => void;
  onOpenCardioHub?: () => void;
  onAddTrainingSession?: () => void;
  onAddCardioSession?: () => void;
  onOpenActivityCalendar?: () => void;
  trainingCalories?: number;
  trainingSessions?: TrainingSession[];
  trainingTypes?: TrainingTypeCatalog;
  cardioTypes?: CardioTypeCatalog;
  cardioSessions?: CardioSession[];
  calculateCardioCalories?: (session: CardioSession) => number;
  totalCardioBurn?: number;
}

interface ActivityScreenProps extends ActivityHeroListProps {
  /** The hub open inside the tab, and what it shows. */
  activeHub?: ComponentProps<typeof ActivityHubTitle>['activeHub'];
  hubContent?: ReactNode;
  onBack?: () => void;
  onOpenActivitySettings?: () => void;
  /** Passed by the caller, not read. */
  onOpenCalorieMap?: () => void;
}

const RELATIVE_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

const toDateKey = (value: unknown) => {
  if (value == null) return null;
  const normalized = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized)
    ? (normalized as DateKey)
    : null;
};

const formatRelativeSessionDate = (
  dateKey: DateKey | null,
  todayDateKey: DateKey
) => {
  const diff = getDateKeyDayDifference(dateKey, todayDateKey);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff != null && diff >= 2 && diff <= 13) return `${diff}d ago`;
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateKey ?? '';
  return RELATIVE_DATE_FORMATTER.format(date);
};

const buildSessionWeeklyContext = <Item extends Session>({
  sessions,
  windowDateKeys,
  todayDateKey,
  getLabel,
}: {
  sessions: Item[];
  windowDateKeys: DateKey[];
  todayDateKey: DateKey;
  getLabel: (session: Item) => string;
}) => {
  const byDate = new Map(
    windowDateKeys.map((dateKey) => [dateKey, { count: 0, minutes: 0 }])
  );
  let sessionCount = 0;
  let totalMinutes = 0;
  let latestSession: Item | null = null;
  let latestDateKey: DateKey | null = null;

  for (const session of sessions) {
    const dateKey = toDateKey(session?.date);
    if (dateKey != null && (!latestDateKey || dateKey >= latestDateKey)) {
      latestDateKey = dateKey;
      latestSession = session;
    }
    if (!dateKey || !byDate.has(dateKey)) continue;
    const bucket = byDate.get(dateKey)!;
    const minutes = getSessionActiveMinutes(session);
    bucket.count += 1;
    bucket.minutes += minutes;
    sessionCount += 1;
    totalMinutes += minutes;
  }

  const days = windowDateKeys.map((dateKey) => {
    const bucket = byDate.get(dateKey) ?? { count: 0, minutes: 0 };
    return {
      dateKey,
      isToday: dateKey === todayDateKey,
      count: bucket.count,
      minutes: Math.round(bucket.minutes),
    };
  });

  const latestContext = latestSession
    ? {
        label: getLabel(latestSession),
        dateKey: latestDateKey,
        relativeDate: formatRelativeSessionDate(latestDateKey, todayDateKey),
      }
    : null;

  return {
    weekSummary: {
      days,
      sessionCount,
      totalMinutes: Math.round(totalMinutes),
    },
    latestContext,
  };
};

const ActivitySessionWeeklyStrip = ({
  weekSummary,
  latestContext,
  accent,
}: WeeklyStripProps) => {
  const activePillClass = accent === 'red' ? 'bg-accent-red' : 'bg-accent-blue';

  let rightCaption = '0 this week';
  if (weekSummary.sessionCount > 0) {
    rightCaption = `${weekSummary.sessionCount} this week · ${weekSummary.totalMinutes} min`;
  } else if (latestContext) {
    rightCaption = `Last: ${latestContext.label} · ${latestContext.relativeDate}`;
  }

  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-xs font-medium text-muted/80 leading-none">
          Last 7d
        </span>
        <div className="flex items-center gap-1.5">
          {weekSummary.days.map((day) => {
            const isActive = day.count > 0;
            const pillClass = isActive
              ? activePillClass
              : day.isToday
                ? 'bg-surface-highlight'
                : 'bg-surface-highlight/55';

            return (
              <div
                key={day.dateKey}
                className={`h-2.5 w-3.5 rounded-[3px] transition-colors ${pillClass}`}
                title={
                  isActive
                    ? `${day.dateKey}: ${day.minutes} min`
                    : `${day.dateKey}: Rest`
                }
              />
            );
          })}
        </div>
      </div>
      <span className="text-sm text-muted tabular-nums truncate">
        {rightCaption}
      </span>
    </div>
  );
};

const ActivityHeroList = memo(function ActivityHeroList({
  userData,
  isLiveStepsTarget = false,
  liveStepData,
  healthConnectStatus,
  healthConnectLoading,
  healthConnectError,
  onConnectHealth,
  onRefreshSteps,
  onOpenBreakdown,
  onOpenStepTracker,
  onOpenStepsHub,
  onOpenWorkoutHub,
  onOpenCardioHub,
  onAddTrainingSession,
  onAddCardioSession,
  onOpenActivityCalendar,
  trainingCalories,
  trainingSessions,
  trainingTypes,
  cardioTypes,
  cardioSessions,
  calculateCardioCalories,
  totalCardioBurn,
  stepGoal,
}: ActivityHeroListProps) {
  const units = useUnits();
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      trainingCalories: state.trainingCalories,
      trainingSessions: state.trainingSessions ?? [],
      trainingTypes: state.trainingTypes ?? {},
      cardioTypes: state.cardioTypes ?? {},
      totalCardioBurn: state.totalCardioBurn,
      cardioSessions: state.userData?.cardioSessions ?? [],
      stepGoal: state.stepGoal ?? 10000,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedTrainingCalories = trainingCalories ?? store.trainingCalories;
  const resolvedTrainingSessions = trainingSessions ?? store.trainingSessions;
  const resolvedTrainingTypes = trainingTypes ?? store.trainingTypes;
  const resolvedCardioTypes = cardioTypes ?? store.cardioTypes;
  const resolvedCardioSessionsList = cardioSessions ?? store.cardioSessions;
  const resolvedTotalCardioBurn = totalCardioBurn ?? store.totalCardioBurn;
  const resolvedStepGoal = stepGoal ?? store.stepGoal;
  const stepsHint = useCardHint(CARD_HINT_KEYS.ACTIVITY_STEPS);
  const workoutHint = useCardHint(CARD_HINT_KEYS.ACTIVITY_WORKOUT);
  const cardioHint = useCardHint(CARD_HINT_KEYS.ACTIVITY_CARDIO);
  const todayDateKey = getTodayDateKey();
  const epocEnabled = resolvedUserData?.epocEnabled ?? true;
  const windowDateKeys = useMemo(
    () => getWindowDateKeys(todayDateKey, 7),
    [todayDateKey]
  );

  const stepsWeekSummary = useMemo(() => {
    const stepsByDate = new Map();
    if (Array.isArray(resolvedUserData?.stepEntries)) {
      for (const entry of resolvedUserData.stepEntries) {
        const dateKey = toDateKey(entry?.date);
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
      stepsByDate.set(
        todayDateKey,
        Math.max(0, Math.round(Number(liveStepData.stepCount) || 0))
      );
    }

    const days = windowDateKeys.map((dateKey) => {
      const steps = stepsByDate.get(dateKey) ?? 0;
      return {
        dateKey,
        steps,
        isToday: dateKey === todayDateKey,
        goalMet: resolvedStepGoal > 0 && steps >= resolvedStepGoal,
      };
    });

    const loggedDays = days.filter((day) => day.steps > 0);
    const totalLoggedSteps = loggedDays.reduce(
      (sum, day) => sum + day.steps,
      0
    );
    const averageSteps =
      loggedDays.length > 0
        ? Math.round(totalLoggedSteps / loggedDays.length)
        : 0;
    const goalHitDays = days.filter((day) => day.goalMet).length;
    const maxSteps = Math.max(
      resolvedStepGoal > 0 ? resolvedStepGoal : 0,
      ...days.map((day) => day.steps),
      1
    );

    return {
      days,
      averageSteps,
      goalHitDays,
      maxSteps,
    };
  }, [
    healthConnectStatus,
    liveStepData,
    resolvedStepGoal,
    resolvedUserData,
    todayDateKey,
    windowDateKeys,
  ]);

  const todayStepCount = useMemo(() => {
    if (!Array.isArray(resolvedUserData?.stepEntries)) return 0;
    const entry = resolvedUserData.stepEntries.find(
      (item) => toDateKey(item?.date) === todayDateKey
    );
    return Number(entry?.steps) || 0;
  }, [resolvedUserData, todayDateKey]);

  const todayCardioSessions = useMemo(
    () =>
      resolvedCardioSessionsList.filter(
        (session) => toDateKey(session?.date) === todayDateKey
      ),
    [resolvedCardioSessionsList, todayDateKey]
  );

  const todayStepDetails = useMemo(
    () =>
      todayStepCount > 0
        ? resolveStepDetailsForDay({
            steps: todayStepCount,
            dateKey: todayDateKey,
            userData: resolvedUserData,
            cardioSessions: todayCardioSessions,
            cardioTypes: resolvedCardioTypes,
          })
        : null,
    [
      resolvedCardioTypes,
      resolvedUserData,
      todayCardioSessions,
      todayDateKey,
      todayStepCount,
    ]
  );

  const todayStepCalories = todayStepDetails
    ? Math.round(todayStepDetails.calories)
    : 0;
  const todayStepDistanceKm = todayStepDetails
    ? todayStepDetails.distanceKm
    : 0;

  const liveStepDetails = useMemo(() => {
    const liveSteps = Number(liveStepData?.stepCount) || 0;
    if (liveSteps <= 0) return null;
    return resolveStepDetailsForDay({
      steps: liveSteps,
      stepMetrics: {
        distanceMeters: liveStepData?.distanceMeters,
        flightsClimbed: liveStepData?.flightsClimbed,
      },
      dateKey: todayDateKey,
      userData: resolvedUserData,
      cardioSessions: todayCardioSessions,
      cardioTypes: resolvedCardioTypes,
    });
  }, [
    liveStepData?.stepCount,
    liveStepData?.distanceMeters,
    liveStepData?.flightsClimbed,
    resolvedCardioTypes,
    resolvedUserData,
    todayCardioSessions,
    todayDateKey,
  ]);

  const todayTrainingSessions = useMemo(
    () =>
      resolvedTrainingSessions.filter(
        (session) => toDateKey(session?.date) === todayDateKey
      ),
    [resolvedTrainingSessions, todayDateKey]
  );

  const todayTrainingSummary = useMemo(() => {
    let totalMinutes = 0;
    let totalEpoc = 0;
    for (const session of todayTrainingSessions) {
      totalMinutes += getSessionActiveMinutes(session);
      if (epocEnabled) {
        const calories = calculateTrainingSessionCalories(
          session,
          resolvedUserData,
          resolvedTrainingTypes
        );
        const epoc = resolveTrainingSessionEpoc({
          session,
          exerciseCalories: calories,
          trainingType: resolvedTrainingTypes?.[session?.type],
          userData: resolvedUserData,
        });
        totalEpoc += Number(epoc?.totalCalories) || 0;
      }
    }
    return {
      count: todayTrainingSessions.length,
      minutes: Math.round(totalMinutes),
      calories: Math.round(Number(resolvedTrainingCalories) || 0),
      epoc: Math.round(totalEpoc),
    };
  }, [
    epocEnabled,
    resolvedTrainingCalories,
    resolvedTrainingTypes,
    resolvedUserData,
    todayTrainingSessions,
  ]);

  const todayCardioSummary = useMemo(() => {
    let totalMinutes = 0;
    let totalEpoc = 0;
    for (const session of todayCardioSessions) {
      totalMinutes += getSessionActiveMinutes(session);
      if (epocEnabled && typeof calculateCardioCalories === 'function') {
        const calories = calculateCardioCalories(session);
        const epoc = resolveCardioSessionEpoc({
          session,
          exerciseCalories: calories,
          cardioType: resolvedCardioTypes?.[session?.type],
          userData: resolvedUserData,
        });
        totalEpoc += Number(epoc?.totalCalories) || 0;
      }
    }
    return {
      count: todayCardioSessions.length,
      minutes: Math.round(totalMinutes),
      calories: Math.round(Number(resolvedTotalCardioBurn) || 0),
      epoc: Math.round(totalEpoc),
    };
  }, [
    calculateCardioCalories,
    epocEnabled,
    resolvedCardioTypes,
    resolvedTotalCardioBurn,
    resolvedUserData,
    todayCardioSessions,
  ]);

  const {
    weekSummary: workoutWeekSummary,
    latestContext: latestWorkoutContext,
  } = useMemo(
    () =>
      buildSessionWeeklyContext({
        sessions: resolvedTrainingSessions,
        windowDateKeys,
        todayDateKey,
        getLabel: (session) =>
          resolvedTrainingTypes?.[session?.type]?.label ?? 'Strength session',
      }),
    [
      resolvedTrainingSessions,
      resolvedTrainingTypes,
      todayDateKey,
      windowDateKeys,
    ]
  );

  const { weekSummary: cardioWeekSummary, latestContext: latestCardioContext } =
    useMemo(
      () =>
        buildSessionWeeklyContext({
          sessions: resolvedCardioSessionsList,
          windowDateKeys,
          todayDateKey,
          getLabel: (session) =>
            resolvedCardioTypes?.[session?.type]?.label ?? 'Cardio session',
        }),
      [
        resolvedCardioSessionsList,
        resolvedCardioTypes,
        todayDateKey,
        windowDateKeys,
      ]
    );

  const heroOrder = useMemo(
    () => normalizeActivityHeroOrder(resolvedUserData?.activityHeroOrder),
    [resolvedUserData?.activityHeroOrder]
  );

  const handleCardKeyDown = (event: KeyboardEvent, action: () => void) => {
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action?.();
    }
  };

  const renderHero = (heroKey: ActivityHeroKey) => {
    switch (heroKey) {
      case ACTIVITY_HERO_KEYS.STEPS:
        return (
          <LiveStepsCard
            key={heroKey}
            variant="activity"
            liveStepData={liveStepData}
            healthConnectStatus={healthConnectStatus}
            healthConnectLoading={healthConnectLoading}
            healthConnectError={healthConnectError}
            isTarget={isLiveStepsTarget}
            onConnectHealth={onConnectHealth}
            onRefreshSteps={onRefreshSteps}
            onOpenBreakdown={onOpenBreakdown}
            onOpenStepTracker={onOpenStepsHub ?? onOpenStepTracker}
            onOpenStepTrackerShortcut={onOpenStepTracker}
            showUnavailableFallback
            fallbackStepCount={todayStepCount}
            fallbackStepCalories={todayStepCalories}
            fallbackDistanceKm={todayStepDistanceKm}
            liveDistanceKm={liveStepDetails?.distanceKm ?? 0}
            liveStepCalories={
              liveStepDetails ? Math.round(liveStepDetails.calories) : 0
            }
            weeklySteps={stepsWeekSummary}
            stepGoal={resolvedStepGoal}
            className="shadow-lg"
            footerActionLabel="Steps hub"
            hintSeen={stepsHint.isSeen}
            onHintSeen={stepsHint.markSeen}
          />
        );

      case ACTIVITY_HERO_KEYS.WORKOUT: {
        const hasSessions = todayTrainingSummary.count > 0;
        const latestSession = hasSessions
          ? todayTrainingSessions[todayTrainingSessions.length - 1]
          : null;
        const latestLabel = latestSession
          ? (resolvedTrainingTypes?.[latestSession.type]?.label ??
            'Strength session')
          : null;

        return (
          <div
            key={heroKey}
            role="button"
            tabIndex={0}
            onClick={() => {
              workoutHint.markSeen();
              onOpenWorkoutHub?.();
            }}
            onKeyDown={(event) =>
              handleCardKeyDown(event, () => {
                workoutHint.markSeen();
                onOpenWorkoutHub?.();
              })
            }
            className="w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left md:hover:border-accent-blue/40 transition-all focus-ring cursor-pointer active:scale-[0.99] activity-hero-card activity-hero-card-workout"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <Dumbbell
                  className="text-accent-blue shrink-0"
                  size={24}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <span className="inline-flex items-center">
                    <h2 className="text-foreground font-bold text-lg leading-tight">
                      Workouts
                    </h2>
                    <CardHintAnchor
                      show={workoutHint.isSeen}
                      hintKey={CARD_HINT_KEYS.ACTIVITY_WORKOUT}
                      size={14}
                    />
                  </span>
                  <p className="text-muted text-sm truncate mt-0.5">
                    {hasSessions
                      ? `${todayTrainingSummary.count} session${todayTrainingSummary.count === 1 ? '' : 's'} · ${latestLabel}`
                      : 'No workouts logged today'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onAddTrainingSession?.();
                }}
                aria-label="Log workout"
                className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
              >
                <Plus size={20} aria-hidden="true" />
                <span className="leading-none md:leading-normal">Log</span>
              </button>
            </div>

            <div className="grid grid-cols-2 items-start">
              <div className="pr-4">
                <p
                  className={`font-extrabold text-3xl tabular-nums leading-none ${
                    hasSessions && todayTrainingSummary.minutes > 0
                      ? 'text-foreground'
                      : 'text-muted/70'
                  }`}
                >
                  {hasSessions ? todayTrainingSummary.minutes : 0}
                  <span className="text-sm font-normal text-muted ml-1">
                    min
                  </span>
                </p>
                <p className="text-muted text-xs mt-1.5">Duration today</p>
              </div>
              <div className="pl-4 border-l border-border/50">
                <p
                  className={`font-extrabold text-3xl tabular-nums leading-none ${
                    hasSessions && todayTrainingSummary.calories > 0
                      ? 'text-accent-blue'
                      : 'text-muted/70'
                  }`}
                >
                  {units.energy.value(todayTrainingSummary.calories, {
                    grouping: false,
                  })}
                  <span className="text-sm font-normal text-muted ml-1">
                    {units.energy.unit}
                  </span>
                </p>
                <p className="text-muted text-xs mt-1.5">
                  {epocEnabled && todayTrainingSummary.epoc > 0
                    ? `+${units.energy.value(todayTrainingSummary.epoc, { grouping: false })} EPOC`
                    : 'Burn today'}
                </p>
              </div>
            </div>

            <ActivitySessionWeeklyStrip
              weekSummary={workoutWeekSummary}
              latestContext={latestWorkoutContext}
              accent="blue"
            />

            <CardHintFooter
              show={!workoutHint.isSeen}
              hintKey={CARD_HINT_KEYS.ACTIVITY_WORKOUT}
              className="flex items-center justify-between pt-3 gap-2"
            >
              <span className="text-muted text-xs">
                {resolvedTrainingSessions.length > 0
                  ? `${resolvedTrainingSessions.length} total logged`
                  : 'View sessions & history'}
              </span>
              <span className="inline-flex items-center gap-0.5 text-accent-blue text-xs font-medium shrink-0">
                <span>Workout hub</span>
                <ChevronRight size={14} aria-hidden="true" />
              </span>
            </CardHintFooter>
          </div>
        );
      }

      case ACTIVITY_HERO_KEYS.CARDIO: {
        const hasSessions = todayCardioSummary.count > 0;
        const latestSession = hasSessions
          ? todayCardioSessions[todayCardioSessions.length - 1]
          : null;
        const latestLabel = latestSession
          ? (resolvedCardioTypes?.[latestSession.type]?.label ??
            'Cardio session')
          : null;

        return (
          <div
            key={heroKey}
            role="button"
            tabIndex={0}
            onClick={() => {
              cardioHint.markSeen();
              onOpenCardioHub?.();
            }}
            onKeyDown={(event) =>
              handleCardKeyDown(event, () => {
                cardioHint.markSeen();
                onOpenCardioHub?.();
              })
            }
            className="w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left md:hover:border-accent-red/40 transition-all focus-ring cursor-pointer active:scale-[0.99] activity-hero-card activity-hero-card-cardio"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <Heart
                  className="text-accent-red shrink-0"
                  size={24}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <span className="inline-flex items-center">
                    <h2 className="text-foreground font-bold text-lg leading-tight">
                      Cardio
                    </h2>
                    <CardHintAnchor
                      show={cardioHint.isSeen}
                      hintKey={CARD_HINT_KEYS.ACTIVITY_CARDIO}
                      size={14}
                    />
                  </span>
                  <p className="text-muted text-sm truncate mt-0.5">
                    {hasSessions
                      ? `${todayCardioSummary.count} session${todayCardioSummary.count === 1 ? '' : 's'} · ${latestLabel}`
                      : 'No cardio logged today'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onAddCardioSession?.();
                }}
                aria-label="Log cardio"
                className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
              >
                <Plus size={20} aria-hidden="true" />
                <span className="leading-none md:leading-normal">Log</span>
              </button>
            </div>

            <div className="grid grid-cols-2 items-start">
              <div className="pr-4">
                <p
                  className={`font-extrabold text-3xl tabular-nums leading-none ${
                    hasSessions && todayCardioSummary.minutes > 0
                      ? 'text-foreground'
                      : 'text-muted/70'
                  }`}
                >
                  {hasSessions ? todayCardioSummary.minutes : 0}
                  <span className="text-sm font-normal text-muted ml-1">
                    min
                  </span>
                </p>
                <p className="text-muted text-xs mt-1.5">Duration today</p>
              </div>
              <div className="pl-4 border-l border-border/50">
                <p
                  className={`font-extrabold text-3xl tabular-nums leading-none ${
                    hasSessions && todayCardioSummary.calories > 0
                      ? 'text-accent-red'
                      : 'text-muted/70'
                  }`}
                >
                  {units.energy.value(todayCardioSummary.calories, {
                    grouping: false,
                  })}
                  <span className="text-sm font-normal text-muted ml-1">
                    {units.energy.unit}
                  </span>
                </p>
                <p className="text-muted text-xs mt-1.5">
                  {epocEnabled && todayCardioSummary.epoc > 0
                    ? `+${units.energy.value(todayCardioSummary.epoc, { grouping: false })} EPOC`
                    : 'Burn today'}
                </p>
              </div>
            </div>

            <ActivitySessionWeeklyStrip
              weekSummary={cardioWeekSummary}
              latestContext={latestCardioContext}
              accent="red"
            />

            <CardHintFooter
              show={!cardioHint.isSeen}
              hintKey={CARD_HINT_KEYS.ACTIVITY_CARDIO}
              className="flex items-center justify-between pt-3 gap-2"
            >
              <span className="text-muted text-xs">
                {resolvedCardioSessionsList.length > 0
                  ? `${resolvedCardioSessionsList.length} total logged`
                  : 'View sessions & history'}
              </span>
              <span className="inline-flex items-center gap-0.5 text-accent-blue text-xs font-medium shrink-0">
                <span>Cardio hub</span>
                <ChevronRight size={14} aria-hidden="true" />
              </span>
            </CardHintFooter>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {heroOrder.map(renderHero)}
      {onOpenActivityCalendar && (
        <ActivityCalendarCard
          userData={resolvedUserData}
          stepEntries={resolvedUserData?.stepEntries}
          stepGoal={resolvedStepGoal}
          liveStepData={liveStepData}
          healthConnectStatus={healthConnectStatus}
          trainingSessions={resolvedTrainingSessions}
          cardioSessions={resolvedCardioSessionsList}
          trainingTypes={resolvedTrainingTypes}
          cardioTypes={resolvedCardioTypes}
          onOpen={() => onOpenActivityCalendar()}
        />
      )}
    </div>
  );
});

/**
 * Main Activity tab screen: three user-reorderable hero cards
 * (Live Steps, Workouts, Cardio) plus quick-log actions and drill-downs.
 */
export const ActivityScreen = memo(function ActivityScreen({
  userData,
  activeHub = null,
  hubContent = null,
  onBack,
  isLiveStepsTarget = false,
  liveStepData,
  healthConnectStatus,
  healthConnectLoading,
  healthConnectError,
  onConnectHealth,
  onRefreshSteps,
  onOpenBreakdown,
  onOpenStepTracker,
  onOpenStepsHub,
  onOpenWorkoutHub,
  onOpenCardioHub,
  onAddTrainingSession,
  onAddCardioSession,
  onOpenActivitySettings,
  onOpenActivityCalendar,
  trainingCalories,
  trainingSessions,
  trainingTypes,
  cardioTypes,
  cardioSessions,
  calculateCardioCalories,
  totalCardioBurn,
  stepGoal,
}: ActivityScreenProps) {
  const showHub = Boolean(activeHub && hubContent);

  return (
    <div className="space-y-5 pb-10">
      {/* Persistent Top Activity Header */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-2 md:gap-3">
          <ActivityHubTitle activeHub={activeHub} onBack={onBack} />
          <ActivityHeaderActions
            isHubOpen={Boolean(activeHub)}
            onBack={onBack}
            onOpenSettings={onOpenActivitySettings}
            onOpenCalendar={onOpenActivityCalendar}
          />
        </div>
      </div>

      {/* Swapping Body Below Header */}
      <TabDrillContainer
        isDetail={showHub}
        viewKey={showHub ? `activity-hub-${activeHub}` : 'activity-heroes'}
      >
        {showHub ? (
          hubContent
        ) : (
          <ActivityHeroList
            userData={userData}
            isLiveStepsTarget={isLiveStepsTarget}
            liveStepData={liveStepData}
            healthConnectStatus={healthConnectStatus}
            healthConnectLoading={healthConnectLoading}
            healthConnectError={healthConnectError}
            onConnectHealth={onConnectHealth}
            onRefreshSteps={onRefreshSteps}
            onOpenBreakdown={onOpenBreakdown}
            onOpenStepTracker={onOpenStepTracker}
            onOpenStepsHub={onOpenStepsHub}
            onOpenWorkoutHub={onOpenWorkoutHub}
            onOpenCardioHub={onOpenCardioHub}
            onAddTrainingSession={onAddTrainingSession}
            onAddCardioSession={onAddCardioSession}
            onOpenActivityCalendar={onOpenActivityCalendar}
            trainingCalories={trainingCalories}
            trainingSessions={trainingSessions}
            trainingTypes={trainingTypes}
            cardioTypes={cardioTypes}
            cardioSessions={cardioSessions}
            calculateCardioCalories={calculateCardioCalories}
            totalCardioBurn={totalCardioBurn}
            stepGoal={stepGoal}
          />
        )}
      </TabDrillContainer>
    </div>
  );
});
