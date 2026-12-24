import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import { shallow } from 'zustand/shallow';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal';
import {
  resolveHeartRateProfile,
  resolveHeartRateZones,
} from '../../../utils/calculations/heartRate';
import { applyWorkoutImport } from '../../../utils/sessions/workoutImport';
import { HealthConnectStatus } from '../../../constants/health/healthSources';
import { isHeartRateTrackingEnabled } from '../../../constants/health/heartRate';
import { useHeartRateSyncState } from '../../../services/heartRateSync';
import { readWorkoutImport } from '../../../services/workoutImport';
import { HealthWorkoutImportModal } from '../modals/lists/HealthWorkoutImportModal';

const MODAL_CLOSE_DELAY = 180;

/**
 * "Import" button for the cardio / training form headers (it sits next to
 * Favourites). Sessions stay manual: this only PREFILLS the draft with what the
 * health store knows about a workout the user picks and confirms, and the user
 * still saves it.
 *
 * Renders nothing unless heart-rate tracking is on and its sync is connected.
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
}) => {
  const { userData, cardioSessions, trainingSessions } = useEnergyMapStore(
    (state) => ({
      userData: state.userData,
      cardioSessions: state.userData?.cardioSessions,
      trainingSessions: state.userData?.trainingSessions,
    }),
    shallow
  );
  const sync = useHeartRateSyncState();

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

  if (
    !isHeartRateTrackingEnabled(userData) ||
    sync.status !== HealthConnectStatus.CONNECTED
  ) {
    return null;
  }

  const handleRead = (workout) =>
    readWorkoutImport(workout, {
      zoneModel: resolveHeartRateZones(
        resolveHeartRateProfile(userData, dateKey)
      ),
    });

  const handleConfirm = (imported) => {
    const { heartRate } = imported;
    onChange?.(applyWorkoutImport(session, imported, { kind, cardioTypes }));
    onNote?.(
      heartRate
        ? `Imported · avg ${heartRate.summary.average} bpm. Review it, then save.`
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
        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-foreground transition-colors press-feedback focus-ring md:hover:border-accent-blue"
      >
        <Download size={14} />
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
