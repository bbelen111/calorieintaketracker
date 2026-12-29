import { memo, useCallback } from 'react';
import { CardioIcon } from '../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { resolveCardioSessionEpoc } from '../../../utils/calculations/epoc.ts';
import { ActivityHubView } from '../common/ActivityHubView.tsx';
import { getSessionActiveMinutes } from '../../../utils/sessions/sessionTiming.ts';
import type { ComponentProps } from 'react';
import type {
  CardioSession,
  CardioTypeCatalog,
} from '../../../types/sessions.ts';
import type { UserData } from '../../../types/userData.ts';

type HubViewProps = ComponentProps<typeof ActivityHubView>;

interface CardioHubScreenProps {
  userData?: UserData;
  cardioSessions?: CardioSession[];
  cardioTypes?: CardioTypeCatalog;
  calculateCardioCalories?: (session: CardioSession) => number;
  onAddCardioSession: HubViewProps['onAddSession'];
  onEditCardioSession?: HubViewProps['onEditSession'];
  onRemoveCardioSession?: HubViewProps['onRemoveSession'];
  onOpenCardioInfo?: () => void;
  onOpenLiveHeartRate?: (kind: 'cardio') => void;
  onOpenCardioFavourites?: () => void;
  onOpenActivityCalendar?: () => void;
}

/**
 * In-tab Cardio Hub (swaps inside the Activity tab like Logbook <-> PhaseDetail).
 * Renders today's cardio sessions, quick-start / Live HR / Favourites actions,
 * and recent cardio history.
 */
export const CardioHubScreen = memo(function CardioHubScreen({
  userData,
  cardioSessions,
  cardioTypes,
  calculateCardioCalories,
  onAddCardioSession,
  onEditCardioSession,
  onRemoveCardioSession,
  onOpenCardioInfo,
  onOpenLiveHeartRate,
  onOpenCardioFavourites,
  onOpenActivityCalendar,
}: CardioHubScreenProps) {
  const store = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      cardioSessions: state.userData?.cardioSessions ?? [],
      cardioTypes: state.cardioTypes ?? {},
      heartRateProfile: state.heartRateProfile,
    }),
    shallow
  );

  const resolvedUserData = userData ?? store.userData;
  const resolvedSessions = cardioSessions ?? store.cardioSessions;
  const resolvedTypes = cardioTypes ?? store.cardioTypes;
  const epocEnabled = resolvedUserData?.epocEnabled ?? true;

  const resolveSessionItem = useCallback(
    (session: CardioSession) => {
      const cardioType = resolvedTypes[session.type];
      const calories =
        typeof calculateCardioCalories === 'function'
          ? calculateCardioCalories(session)
          : 0;
      const epoc = epocEnabled
        ? resolveCardioSessionEpoc({
            session,
            exerciseCalories: calories,
            cardioType,
            userData: resolvedUserData,
          })
        : null;
      return {
        session,
        label: cardioType?.label ?? 'Unknown cardio type',
        durationMinutes: Math.round(getSessionActiveMinutes(session)),
        calories,
        epocCalories: Number(epoc?.totalCalories) || 0,
        isMissingType: !cardioType,
      };
    },
    [calculateCardioCalories, epocEnabled, resolvedTypes, resolvedUserData]
  );

  const handleOpenLiveHeartRate = useCallback(
    () => onOpenLiveHeartRate?.('cardio'),
    [onOpenLiveHeartRate]
  );

  const handleOpenCalendar = useCallback(
    () => onOpenActivityCalendar?.(),
    [onOpenActivityCalendar]
  );

  return (
    <ActivityHubView
      title="Cardio"
      subtitle="Cardio sessions & activity history"
      icon={CardioIcon}
      iconClass="text-accent-red"
      infoLabel="Cardio burn info"
      addButtonLabel="Log"
      emptyTitle="Add Cardio Session"
      emptyDescription="Track your cardio activities"
      missingTypeWarning="Cardio type removed; consider replacing this session."
      sessions={resolvedSessions}
      resolveSessionItem={resolveSessionItem}
      userData={resolvedUserData}
      heartRateProfile={store.heartRateProfile}
      onOpenInfo={onOpenCardioInfo}
      onAddSession={onAddCardioSession}
      onEditSession={onEditCardioSession}
      onRemoveSession={onRemoveCardioSession}
      onOpenLiveHeartRate={onOpenLiveHeartRate ? handleOpenLiveHeartRate : null}
      onOpenFavourites={onOpenCardioFavourites}
      onOpenCalendar={onOpenActivityCalendar ? handleOpenCalendar : null}
      calendarLabel="Open cardio calendar"
    />
  );
});
