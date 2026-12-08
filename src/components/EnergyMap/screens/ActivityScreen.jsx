import React, { memo, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Heart,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { useUnits } from '../../../hooks/useUnits';
import { calculateTrainingSessionCalories } from '../../../utils/calculations/calculations';
import { calculateCaloriesFromSteps } from '../../../utils/calculations/steps';
import {
  resolveCardioSessionEpoc,
  resolveTrainingSessionEpoc,
} from '../../../utils/calculations/epoc';
import { getTodayDateKey } from '../../../utils/data/dateKeys';
import {
  ACTIVITY_HERO_KEYS,
  normalizeActivityHeroOrder,
} from '../../../constants/activity/activityHeroes';
import { LiveStepsCard } from '../common/LiveStepsCard';

const toDateKey = (value) => {
  if (value == null) return null;
  const normalized = String(value).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : null;
};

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
  onOpenCalorieMap,
  onOpenStepsHub,
  onOpenWorkoutHub,
  onOpenCardioHub,
  onAddTrainingSession,
  onAddCardioSession,
  onOpenActivitySettings,
  trainingCalories,
  trainingSessions,
  trainingTypes,
  cardioTypes,
  cardioSessions,
  calculateCardioCalories,
  totalCardioBurn,
  stepGoal,
}) {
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
  const todayDateKey = getTodayDateKey();
  const epocEnabled = resolvedUserData?.epocEnabled ?? true;

  const todayStepCount = useMemo(() => {
    if (!Array.isArray(resolvedUserData?.stepEntries)) return 0;
    const entry = resolvedUserData.stepEntries.find(
      (item) => toDateKey(item?.date) === todayDateKey
    );
    return Number(entry?.steps) || 0;
  }, [resolvedUserData, todayDateKey]);

  const todayStepCalories =
    todayStepCount > 0
      ? Math.round(calculateCaloriesFromSteps(todayStepCount, resolvedUserData))
      : 0;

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
      totalMinutes += Number.isFinite(Number(session?.duration))
        ? Number(session.duration)
        : 0;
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

  const todayCardioSessions = useMemo(
    () =>
      resolvedCardioSessionsList.filter(
        (session) => toDateKey(session?.date) === todayDateKey
      ),
    [resolvedCardioSessionsList, todayDateKey]
  );

  const todayCardioSummary = useMemo(() => {
    let totalMinutes = 0;
    let totalEpoc = 0;
    for (const session of todayCardioSessions) {
      totalMinutes += Number.isFinite(Number(session?.duration))
        ? Number(session.duration)
        : 0;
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

  const heroOrder = useMemo(
    () => normalizeActivityHeroOrder(resolvedUserData?.activityHeroOrder),
    [resolvedUserData?.activityHeroOrder]
  );

  const handleCardKeyDown = (event, action) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      action?.();
    }
  };

  const renderHero = (heroKey) => {
    switch (heroKey) {
      case ACTIVITY_HERO_KEYS.STEPS:
        return (
          <LiveStepsCard
            key={heroKey}
            liveStepData={liveStepData}
            healthConnectStatus={healthConnectStatus}
            healthConnectLoading={healthConnectLoading}
            healthConnectError={healthConnectError}
            isTarget={isLiveStepsTarget}
            onConnectHealth={onConnectHealth}
            onRefreshSteps={onRefreshSteps}
            onOpenBreakdown={onOpenBreakdown}
            onOpenStepTracker={onOpenStepsHub ?? onOpenStepTracker}
            onOpenCalorieMap={onOpenCalorieMap}
            showUnavailableFallback
            fallbackStepCount={todayStepCount}
            fallbackStepCalories={todayStepCalories}
            stepGoal={resolvedStepGoal}
            className="shadow-lg"
            footerActionLabel="Tap to open steps hub"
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
            onClick={() => onOpenWorkoutHub?.()}
            onKeyDown={(event) => handleCardKeyDown(event, onOpenWorkoutHub)}
            className="w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left md:hover:border-accent-blue/40 transition-all focus-ring cursor-pointer active:scale-[0.99]"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-accent-blue/15 rounded-xl shrink-0">
                  <Dumbbell className="text-accent-blue" size={22} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-foreground font-bold text-lg leading-tight">
                    Workouts
                  </h2>
                  <p className="text-muted text-sm truncate mt-0.5">
                    {hasSessions
                      ? `${todayTrainingSummary.count} session${todayTrainingSummary.count === 1 ? '' : 's'} today · ${latestLabel}`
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
                className="shrink-0 bg-primary text-primary-foreground px-3.5 py-2 rounded-lg flex items-center gap-1.5 text-sm font-semibold transition-all press-feedback focus-ring md:hover:brightness-110"
              >
                <Plus size={18} aria-hidden="true" />
                <span>Log</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-surface-highlight/60 rounded-xl px-3 py-3 text-center">
                <p className="font-bold text-2xl tabular-nums leading-tight text-foreground">
                  {hasSessions ? `${todayTrainingSummary.minutes}` : '0'}
                  <span className="text-sm font-normal text-muted ml-1">
                    min
                  </span>
                </p>
                <p className="text-muted text-xs mt-0.5">Duration today</p>
              </div>
              <div className="bg-surface-highlight/60 rounded-xl px-3 py-3 text-center">
                <p className="font-bold text-2xl tabular-nums leading-tight text-accent-blue">
                  {units.energy.value(todayTrainingSummary.calories, {
                    grouping: false,
                  })}
                  <span className="text-sm font-normal text-muted ml-1">
                    {units.energy.unit}
                  </span>
                </p>
                <p className="text-muted text-xs mt-0.5">
                  {epocEnabled && todayTrainingSummary.epoc > 0
                    ? `+${units.energy.value(todayTrainingSummary.epoc, { grouping: false })} EPOC`
                    : 'Burn today'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between mt-3 pt-3 border-t border-border/50 gap-2">
              <span className="text-muted text-xs">
                {resolvedTrainingSessions.length > 0
                  ? `${resolvedTrainingSessions.length} total logged`
                  : 'View sessions & history'}
              </span>
              <span className="inline-flex items-center gap-1 text-accent-blue/80 text-xs tracking-wide shrink-0">
                <span>Tap to open workout hub</span>
                <ChevronRight
                  size={14}
                  className="text-muted"
                  aria-hidden="true"
                />
              </span>
            </div>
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
            onClick={() => onOpenCardioHub?.()}
            onKeyDown={(event) => handleCardKeyDown(event, onOpenCardioHub)}
            className="w-full bg-surface rounded-2xl p-5 border border-border shadow-lg text-left md:hover:border-accent-blue/40 transition-all focus-ring cursor-pointer active:scale-[0.99]"
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-accent-red/15 rounded-xl shrink-0">
                  <Heart className="text-accent-red" size={22} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-foreground font-bold text-lg leading-tight">
                    Cardio
                  </h2>
                  <p className="text-muted text-sm truncate mt-0.5">
                    {hasSessions
                      ? `${todayCardioSummary.count} session${todayCardioSummary.count === 1 ? '' : 's'} today · ${latestLabel}`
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
                className="shrink-0 bg-primary text-primary-foreground px-3.5 py-2 rounded-lg flex items-center gap-1.5 text-sm font-semibold transition-all press-feedback focus-ring md:hover:brightness-110"
              >
                <Plus size={18} aria-hidden="true" />
                <span>Log</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-surface-highlight/60 rounded-xl px-3 py-3 text-center">
                <p className="font-bold text-2xl tabular-nums leading-tight text-foreground">
                  {hasSessions ? `${todayCardioSummary.minutes}` : '0'}
                  <span className="text-sm font-normal text-muted ml-1">
                    min
                  </span>
                </p>
                <p className="text-muted text-xs mt-0.5">Duration today</p>
              </div>
              <div className="bg-surface-highlight/60 rounded-xl px-3 py-3 text-center">
                <p className="font-bold text-2xl tabular-nums leading-tight text-accent-red">
                  {units.energy.value(todayCardioSummary.calories, {
                    grouping: false,
                  })}
                  <span className="text-sm font-normal text-muted ml-1">
                    {units.energy.unit}
                  </span>
                </p>
                <p className="text-muted text-xs mt-0.5">
                  {epocEnabled && todayCardioSummary.epoc > 0
                    ? `+${units.energy.value(todayCardioSummary.epoc, { grouping: false })} EPOC`
                    : 'Burn today'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between mt-3 pt-3 border-t border-border/50 gap-2">
              <span className="text-muted text-xs">
                {resolvedCardioSessionsList.length > 0
                  ? `${resolvedCardioSessionsList.length} total logged`
                  : 'View sessions & history'}
              </span>
              <span className="inline-flex items-center gap-1 text-accent-blue/80 text-xs tracking-wide shrink-0">
                <span>Tap to open cardio hub</span>
                <ChevronRight
                  size={14}
                  className="text-muted"
                  aria-hidden="true"
                />
              </span>
            </div>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Persistent Top Activity Header */}
      <div className="bg-surface rounded-2xl p-6 border border-border shadow-lg">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Activity
              className="text-accent-blue shrink-0"
              size={32}
              aria-hidden="true"
            />
            <h1 className="text-2xl md:text-3xl font-black text-foreground">
              Activity
            </h1>
          </div>
          {activeHub ? (
            <button
              type="button"
              onClick={() => onBack?.()}
              aria-label="Back to Activity"
              className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
            >
              <ChevronLeft size={20} aria-hidden="true" />
              <span className="leading-none md:leading-normal">Back</span>
            </button>
          ) : (
            onOpenActivitySettings && (
              <button
                type="button"
                onClick={onOpenActivitySettings}
                aria-label="Customize Activity order"
                title="Customize Activity order"
                className="shrink-0 px-3.5 py-2.5 bg-primary text-primary-foreground rounded-xl font-semibold transition-all inline-flex items-center justify-center gap-2 press-feedback focus-ring md:hover:brightness-110"
              >
                <SlidersHorizontal size={20} aria-hidden="true" />
                <span className="hidden sm:inline">Order</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Swapping Body Below Header */}
      <div className="relative overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {activeHub && hubContent ? (
            <motion.div
              key={`activity-hub-${activeHub}`}
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
            >
              {hubContent}
            </motion.div>
          ) : (
            <motion.div
              key="activity-heroes"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
              className="flex flex-col gap-6"
            >
              {heroOrder.map(renderHero)}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
});
