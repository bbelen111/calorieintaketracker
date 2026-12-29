import { memo, useCallback } from 'react';
import { TrainingIcon } from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { calculateTrainingSessionCalories } from '../../../utils/calculations/calculations.ts';
import { resolveTrainingSessionEpoc } from '../../../utils/calculations/epoc.ts';
import { ActivityHubView } from '../common/ActivityHubView.tsx';
import { getSessionActiveMinutes } from '../../../utils/sessions/sessionTiming.ts';
import type { ComponentProps } from 'react';
import type {
  TrainingSession,
  TrainingTypeCatalog,
} from '../../../types/sessions.ts';
import type { UserData } from '../../../types/userData.ts';

type HubViewProps = ComponentProps<typeof ActivityHubView>;

interface WorkoutHubScreenProps {
  userData?: UserData;
  trainingSessions?: TrainingSession[];
  trainingTypes?: TrainingTypeCatalog;
  onAddTrainingSession: HubViewProps['onAddSession'];
  onEditTrainingSession?: HubViewProps['onEditSession'];
  onRemoveTrainingSession?: HubViewProps['onRemoveSession'];
  onOpenTrainingInfo?: () => void;
  onOpenLiveHeartRate?: (kind: 'training') => void;
  onOpenTrainingFavourites?: () => void;
  onOpenActivityCalendar?: () => void;
}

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
  onOpenActivityCalendar,
}: WorkoutHubScreenProps) {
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

  const resolveSessionItem = useCallback(
    (session: TrainingSession) => {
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
        durationMinutes: Math.round(getSessionActiveMinutes(session)),
        calories,
        epocCalories: Number(epoc?.totalCalories) || 0,
        isMissingType: !trainingType,
      };
    },
    [epocEnabled, resolvedTypes, resolvedUserData]
  );

  const handleOpenLiveHeartRate = useCallback(
    () => onOpenLiveHeartRate?.('training'),
    [onOpenLiveHeartRate]
  );

  const handleOpenCalendar = useCallback(
    () => onOpenActivityCalendar?.(),
    [onOpenActivityCalendar]
  );

  return (
    <ActivityHubView
      title="Workouts"
      subtitle="Strength sessions & training history"
      icon={TrainingIcon}
      iconClass="text-accent-blue"
      infoLabel="Training burn info"
      addButtonLabel="Log"
      emptyTitle="Add Training Session"
      emptyDescription="Track your strength training"
      missingTypeWarning="Training type removed; consider replacing this session."
      sessions={resolvedSessions}
      resolveSessionItem={resolveSessionItem}
      userData={resolvedUserData}
      heartRateProfile={store.heartRateProfile}
      onOpenInfo={onOpenTrainingInfo}
      onAddSession={onAddTrainingSession}
      onEditSession={onEditTrainingSession}
      onRemoveSession={onRemoveTrainingSession}
      onOpenLiveHeartRate={onOpenLiveHeartRate ? handleOpenLiveHeartRate : null}
      onOpenFavourites={onOpenTrainingFavourites}
      onOpenCalendar={onOpenActivityCalendar ? handleOpenCalendar : null}
      calendarLabel="Open workout calendar"
    />
  );
});
