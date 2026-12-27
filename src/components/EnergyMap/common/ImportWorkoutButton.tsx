import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal.ts';
import {
  resolveHeartRateProfile,
  resolveHeartRateZones,
} from '../../../utils/calculations/heartRate.ts';
import { applyWorkoutImport } from '../../../utils/sessions/workoutImport.ts';
import { readWorkoutImport } from '../../../services/workoutImport.ts';
import { SESSION_FORM_ACTION_CLASS } from './SessionFormShell.tsx';
import { HealthWorkoutImportModal } from '../modals/lists/HealthWorkoutImportModal.tsx';
import type { DateKey } from '../../../types/primitives.ts';
import type {
  CardioTypeCatalog,
  SessionDraft,
} from '../../../types/sessions.ts';
import type { SessionKind } from '../../../utils/notifications/notificationPlanner.ts';
import type { SessionHeartRateSummary } from '../../../utils/calculations/heartRate.ts';
import type {
  HealthWorkout,
  WorkoutImport,
} from '../../../utils/sessions/workoutImport.ts';

interface ImportWorkoutButtonProps {
  kind: SessionKind;
  session: SessionDraft;
  onChange?: (session: SessionDraft) => void;
  dateKey: DateKey;
  cardioTypes?: CardioTypeCatalog;
  onNote?: (note: string) => void;
}

const MODAL_CLOSE_DELAY = 180;

/**
 * "Import" button for the cardio / training form headers (it sits next to
 * Favourites). Sessions stay manual: this only PREFILLS the draft with what the
 * health store knows about a workout the user picks and confirms, and the user
 * still saves it.
 *
 * Always shown: without a connected watch sync, the list offers to connect.
 * `onNote` receives a one-line result message for the form to show under its
 * header.
 */
export const ImportWorkoutButton = ({
  kind,
  session,
  onChange,
  dateKey,
  cardioTypes,
  onNote,
}: ImportWorkoutButtonProps) => {
  const { userData, cardioSessions, trainingSessions } = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      cardioSessions: state.userData?.cardioSessions,
      trainingSessions: state.userData?.trainingSessions,
    }),
    shallow
  );

  const {
    isOpen: isListOpen,
    isClosing: isListClosing,
    open: openList,
    requestClose: closeList,
  } = useAnimatedModal(false, MODAL_CLOSE_DELAY);

  // Workouts already imported (by platform id) are greyed out in the list.
  const importedIds = useMemo(
    () =>
      new Set(
        [...(cardioSessions ?? []), ...(trainingSessions ?? [])]
          .map((item) => item?.healthWorkoutId)
          .filter(Boolean)
      ),
    [cardioSessions, trainingSessions]
  );

  const handleRead = (workout: HealthWorkout) =>
    readWorkoutImport(workout, {
      zoneModel: resolveHeartRateZones(
        resolveHeartRateProfile(userData, dateKey)
      ),
    });

  const handleConfirm = (imported: WorkoutImport) => {
    const { heartRate } = imported;
    onChange?.(applyWorkoutImport(session, imported, { kind, cardioTypes }));
    onNote?.(
      heartRate
        ? `Imported · avg ${(heartRate.summary as SessionHeartRateSummary).average} bpm. Review it, then save.`
        : 'Imported. No heart rate was recorded with it.'
    );
    closeList();
  };

  return (
    <>
      <button
        type="button"
        onClick={openList}
        aria-label="Import workout from watch"
        className={SESSION_FORM_ACTION_CLASS}
      >
        <Download size={14} aria-hidden="true" />
        Import
      </button>

      {(isListOpen || isListClosing) && (
        <HealthWorkoutImportModal
          isOpen={isListOpen}
          isClosing={isListClosing}
          dateKey={dateKey}
          kind={kind}
          cardioTypes={cardioTypes}
          importedIds={importedIds}
          onRead={handleRead}
          onConfirm={handleConfirm}
          onClose={closeList}
        />
      )}
    </>
  );
};
