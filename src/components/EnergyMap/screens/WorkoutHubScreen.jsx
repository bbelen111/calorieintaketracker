import React, { memo, useMemo } from 'react';
import { Dumbbell } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { calculateTrainingSessionCalories } from '../../../utils/calculations/calculations';
import { resolveTrainingSessionEpoc } from '../../../utils/calculations/epoc';
import { ActivityHubView } from '../common/ActivityHubView';

/**
 * In-tab Workout Hub (swaps inside the Activity tab like Logbook <-> PhaseDetail).
 * Renders today's training sessions, quick-start / Live HR / Favourites actions,
 * and recent training history.
 */
export const WorkoutHubScreen = memo(function WorkoutHubScreen({
  userData,
  trainingSessions,
  trainingTypes,
  onAddTrainingSession,
  onEditTrainingSession,
  onRemoveTrainingSession,
  onOpenTrainingInfo,
  onOpenLiveHeartRate,
  onOpenTrainingFavourites,
}) {
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      trainingSessions: state.trainingSessions ?? [],
      trainingTypes: state.trainingTypes ?? {},
      heartRateProfile: state.heartRateProfile,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedSessions = trainingSessions ?? store.trainingSessions;
  const resolvedTypes = trainingTypes ?? store.trainingTypes;
  const epocEnabled = resolvedUserData?.epocEnabled ?? true;

  const items = useMemo(
    () =>
      resolvedSessions.map((session) => {
        const trainingType = resolvedTypes[session.type];
        const calories = calculateTrainingSessionCalories(
          session,
          resolvedUserData,
          resolvedTypes
        );
        const epoc = epocEnabled
          ? resolveTrainingSessionEpoc({
              session,
              exerciseCalories: calories,
              trainingType,
              userData: resolvedUserData,
            })
          : null;
        return {
          session,
          label: trainingType?.label ?? 'Unknown training type',
          durationMinutes: Number.isFinite(Number(session.duration))
            ? Number(session.duration)
            : 0,
          calories,
          epocCalories: Number(epoc?.totalCalories) || 0,
          isMissingType: !trainingType,
        };
      }),
    [epocEnabled, resolvedSessions, resolvedTypes, resolvedUserData]
  );

  return (
    <ActivityHubView
      title="Workouts"
      subtitle="Strength sessions & training history"
      icon={Dumbbell}
      iconClass="text-accent-blue"
      infoLabel="Training burn info"
      addButtonLabel="Log"
      emptyTitle="Add Training Session"
      emptyDescription="Track your strength training"
      missingTypeWarning="Training type removed; consider replacing this session."
      items={items}
      userData={resolvedUserData}
      heartRateProfile={store.heartRateProfile}
      onOpenInfo={onOpenTrainingInfo}
      onAddSession={onAddTrainingSession}
      onEditSession={onEditTrainingSession}
      onRemoveSession={onRemoveTrainingSession}
      onOpenLiveHeartRate={
        onOpenLiveHeartRate ? () => onOpenLiveHeartRate('training') : null
      }
      onOpenFavourites={onOpenTrainingFavourites}
    />
  );
});
