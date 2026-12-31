import { memo, useCallback, useMemo } from 'react';
import {
  CardioIcon,
  TrainingIcon,
} from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import {
  STEP_SOURCES,
  resolveStepDetailsForDay,
  resolveStepInputForDate,
} from '../../../utils/calculations/steps.ts';
import {
  getDateKeyDayDifference,
  getTodayDateKey,
  getWindowDateKeys,
  normalizeDateKey,
} from '../../../utils/data/dateKeys.ts';
import {
  ACTIVITY_HERO_KEYS,
  normalizeActivityHeroOrder,
} from '../../../constants/activity/activityHeroes.ts';
import { HealthConnectStatus } from '../../../constants/health/healthSources.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { useStackGlide } from '../../../hooks/useStackGlide.ts';
import { LiveStepsCard } from '../common/LiveStepsCard.tsx';
import { ActivityCalendarCard } from '../common/ActivityCalendarCard.tsx';
import { ActivityBurnBand } from '../common/ActivityBurnBand.tsx';
import { ActivitySessionCard } from '../common/ActivitySessionCard.tsx';
import { DrillBar } from '../common/DrillBar.tsx';
import { ActivityHeaderActions } from '../common/ActivityHeaderActions.tsx';
import { ActivityHubTitle } from '../common/ActivityHubTitle.tsx';
import { TabDrillContainer } from '../common/TabDrillContainer.tsx';
import { getSessionActiveMinutes } from '../../../utils/sessions/sessionTiming.ts';
import type { ComponentProps, ReactNode } from 'react';
import type {
  ActivityBurnBandProps,
  ActivityBurnHub,
} from '../common/ActivityBurnBand.tsx';
import type {
  CardioSession,
  CardioTypeCatalog,
  Session,
  TrainingSession,
  TrainingTypeCatalog,
} from '../../../types/sessions.ts';
import type { DateKey } from '../../../types/primitives.ts';
import type { ActivityHeroKey, UserData } from '../../../types/userData.ts';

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
  onOpenStepsHub?: () => void;
  onOpenWorkoutHub?: () => void;
  onOpenCardioHub?: () => void;
  onAddTrainingSession?: () => void;
  onAddCardioSession?: () => void;
  onOpenActivityCalendar?: () => void;
  trainingSessions?: TrainingSession[];
  trainingTypes?: TrainingTypeCatalog;
  cardioTypes?: CardioTypeCatalog;
  cardioSessions?: CardioSession[];
  healthSyncConnected?: boolean | null;
}

interface ActivityScreenProps
  extends
    ActivityHeroListProps,
    Pick<
      ActivityBurnBandProps,
      | 'selectedGoal'
      | 'trainingCalories'
      | 'calculateCardioCalories'
      | 'totalCardioBurn'
      | 'onOpenTodayBreakdown'
      | 'onOpenDailyActivityOverride'
    > {
  /** The hub open inside the tab, and what it shows. */
  activeHub?: ComponentProps<typeof ActivityHubTitle>['activeHub'];
  hubContent?: ReactNode;
  onBack?: () => void;
  onOpenActivitySettings?: () => void;
}

const RELATIVE_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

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
    const dateKey = normalizeDateKey(session?.date);
    if (dateKey != null && (!latestDateKey || dateKey >= latestDateKey)) {
      latestDateKey = dateKey;
      latestSession = session;
    }
    const bucket = dateKey ? byDate.get(dateKey) : undefined;
    if (!bucket) continue;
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

const summarizeToday = <Item extends Session>(
  sessions: Item[],
  getLabel: (type: Item['type']) => string | undefined,
  fallbackLabel: string
) => {
  const latest = sessions[sessions.length - 1];
  return {
    count: sessions.length,
    minutes: Math.round(
      sessions.reduce(
        (sum, session) => sum + getSessionActiveMinutes(session),
        0
      )
    ),
    label: latest ? (getLabel(latest.type) ?? fallbackLabel) : null,
  };
};

const ActivityHeroList = memo(function ActivityHeroList({
  userData,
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
  trainingSessions,
  trainingTypes,
  cardioTypes,
  cardioSessions,
  healthSyncConnected = null,
  stepGoal,
}: ActivityHeroListProps) {
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      trainingSessions: state.trainingSessions ?? [],
      trainingTypes: state.trainingTypes ?? {},
      cardioTypes: state.cardioTypes ?? {},
      cardioSessions: state.userData?.cardioSessions ?? [],
      stepGoal: state.stepGoal ?? 10000,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedTrainingSessions = trainingSessions ?? store.trainingSessions;
  const resolvedTrainingTypes = trainingTypes ?? store.trainingTypes;
  const resolvedCardioTypes = cardioTypes ?? store.cardioTypes;
  const resolvedCardioSessionsList = cardioSessions ?? store.cardioSessions;
  const resolvedStepGoal = stepGoal ?? store.stepGoal;
  const stepsHint = useCardHint(CARD_HINT_KEYS.ACTIVITY_STEPS);
  const workoutHint = useCardHint(CARD_HINT_KEYS.ACTIVITY_WORKOUT);
  const cardioHint = useCardHint(CARD_HINT_KEYS.ACTIVITY_CARDIO);
  const todayDateKey = getTodayDateKey();
  const windowDateKeys = useMemo(
    () => getWindowDateKeys(todayDateKey, 7),
    [todayDateKey]
  );

  const stepsWeekSummary = useMemo(() => {
    const stepsByDate = new Map<DateKey, number>();
    if (Array.isArray(resolvedUserData?.stepEntries)) {
      for (const entry of resolvedUserData.stepEntries) {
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
      (item) => normalizeDateKey(item?.date) === todayDateKey
    );
    return Number(entry?.steps) || 0;
  }, [resolvedUserData, todayDateKey]);

  const todayCardioSessions = useMemo(
    () =>
      resolvedCardioSessionsList.filter(
        (session) => normalizeDateKey(session?.date) === todayDateKey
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
        (session) => normalizeDateKey(session?.date) === todayDateKey
      ),
    [resolvedTrainingSessions, todayDateKey]
  );

  // Not synced: the burn above stands on these planned steps, so the card says so.
  const plannedSteps = useMemo(() => {
    const input = resolveStepInputForDate({
      dateKey: todayDateKey,
      todayKey: todayDateKey,
      userData: resolvedUserData,
      healthSyncConnected,
    });
    return input.stepSource === STEP_SOURCES.CALORIE_TARGET ? input.steps : 0;
  }, [healthSyncConnected, resolvedUserData, todayDateKey]);

  const stackRef = useStackGlide(
    `${todayTrainingSessions.length > 0}|${todayCardioSessions.length > 0}`
  );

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
            plannedSteps={plannedSteps}
            className="shadow-lg"
            footerActionLabel="Steps hub"
            hintSeen={stepsHint.isSeen}
            onHintSeen={stepsHint.markSeen}
          />
        );

      case ACTIVITY_HERO_KEYS.WORKOUT:
        return (
          <ActivitySessionCard
            key={heroKey}
            kind="workout"
            icon={TrainingIcon}
            title="Workouts"
            today={summarizeToday(
              todayTrainingSessions,
              (type) => resolvedTrainingTypes?.[type]?.label,
              'Strength session'
            )}
            week={workoutWeekSummary}
            latest={latestWorkoutContext}
            totalLogged={resolvedTrainingSessions.length}
            hintKey={CARD_HINT_KEYS.ACTIVITY_WORKOUT}
            hint={workoutHint}
            onOpenHub={onOpenWorkoutHub}
            onLog={onAddTrainingSession}
          />
        );

      case ACTIVITY_HERO_KEYS.CARDIO:
        return (
          <ActivitySessionCard
            key={heroKey}
            kind="cardio"
            icon={CardioIcon}
            title="Cardio"
            today={summarizeToday(
              todayCardioSessions,
              (type) => resolvedCardioTypes?.[type]?.label,
              'Cardio session'
            )}
            week={cardioWeekSummary}
            latest={latestCardioContext}
            totalLogged={resolvedCardioSessionsList.length}
            hintKey={CARD_HINT_KEYS.ACTIVITY_CARDIO}
            hint={cardioHint}
            onOpenHub={onOpenCardioHub}
            onLog={onAddCardioSession}
          />
        );

      default:
        return null;
    }
  };

  return (
    <div ref={stackRef} className="flex flex-col gap-5">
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
 * Main Activity tab screen: a bar with today's burn, three user-reorderable hero
 * cards (Live Steps, Workouts, Cardio) with quick-log actions, and drill-downs.
 */
export const ActivityScreen = memo(function ActivityScreen({
  userData,
  activeHub = null,
  hubContent = null,
  onBack,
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
  selectedGoal,
  healthSyncConnected = null,
  onOpenTodayBreakdown,
  onOpenDailyActivityOverride,
  stepGoal,
}: ActivityScreenProps) {
  const showHub = Boolean(activeHub && hubContent);

  const handleOpenHub = useCallback(
    (hub: ActivityBurnHub) => {
      if (hub === 'steps') onOpenStepsHub?.();
      else if (hub === 'workout') onOpenWorkoutHub?.();
      else onOpenCardioHub?.();
    },
    [onOpenCardioHub, onOpenStepsHub, onOpenWorkoutHub]
  );

  return (
    <div data-drill-scope className="space-y-5 pb-10">
      {/* Persistent top bar; today's burn closes away inside a hub */}
      <DrillBar
        isCollapsed={showHub}
        band={
          <ActivityBurnBand
            userData={userData}
            selectedGoal={selectedGoal}
            healthSyncConnected={healthSyncConnected}
            trainingCalories={trainingCalories}
            trainingSessions={trainingSessions}
            trainingTypes={trainingTypes}
            cardioTypes={cardioTypes}
            cardioSessions={cardioSessions}
            calculateCardioCalories={calculateCardioCalories}
            totalCardioBurn={totalCardioBurn}
            onOpenTodayBreakdown={onOpenTodayBreakdown}
            onOpenDailyActivityOverride={onOpenDailyActivityOverride}
            onOpenActivityHub={handleOpenHub}
          />
        }
      >
        <div className="flex items-center justify-between gap-2 md:gap-3">
          <ActivityHubTitle activeHub={activeHub} onBack={onBack} />
          <ActivityHeaderActions
            isHubOpen={Boolean(activeHub)}
            onBack={onBack}
            onOpenSettings={onOpenActivitySettings}
            onOpenCalendar={onOpenActivityCalendar}
          />
        </div>
      </DrillBar>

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
            trainingSessions={trainingSessions}
            trainingTypes={trainingTypes}
            cardioTypes={cardioTypes}
            cardioSessions={cardioSessions}
            healthSyncConnected={healthSyncConnected}
            stepGoal={stepGoal}
          />
        )}
      </TabDrillContainer>
    </div>
  );
});
