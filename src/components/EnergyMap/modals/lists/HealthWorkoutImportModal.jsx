import React, { useEffect, useState } from 'react';
import { CheckCircle2, Dumbbell, Loader2, Watch } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell';
import { SmoothHeight } from '../../common/SmoothHeight';
import { WorkoutImportReview } from '../../common/WorkoutImportReview';
import { readWorkoutsForDate } from '../../../../services/heartRateHealth';
import { formatWorkoutTypeLabel } from '../../../../constants/health/workoutTypeMap';
import { isStrengthWorkout } from '../../../../utils/sessions/workoutImport';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../../constants/health/healthSources';
import { isHeartRateTrackingEnabled } from '../../../../constants/health/heartRate';
import {
  connectHeartRateSync,
  useHeartRateSyncState,
} from '../../../../services/heartRateSync';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { formatDateLabel } from '../../../../utils/measurements/weight';
import { useUnits } from '../../../../hooks/useUnits';

const formatClock = (epochMs) =>
  new Date(epochMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

/** Why the list cannot be read yet, and whether connecting would help. */
const describeConnection = (trackingEnabled, sync) => {
  const source = getHealthSourceName();
  if (!trackingEnabled) {
    return {
      message:
        'Heart rate is turned off. Turn it on in Settings to import workouts.',
    };
  }
  if (sync.status === HealthConnectStatus.UNAVAILABLE) {
    return { message: `${source} isn't available on this device.` };
  }
  if (sync.status === HealthConnectStatus.NOT_INSTALLED) {
    return {
      message: `${source} isn't installed. Install it from Google Play, then come back to connect.`,
    };
  }
  return {
    message: `Connect ${source} to import workouts recorded by your watch. You review each one before it fills in the form.`,
    error: sync.error,
    canConnect: true,
  };
};

/**
 * Workouts the watch recorded on a day, to prefill a cardio / training draft.
 * Picking one reads it in full (`onRead`) and shows the result for review;
 * only "Use workout" hands it over (`onConfirm`).
 * Until watch sync is connected it offers to connect instead.
 * Mounted only while open (`isOpen || isClosing` in the parent), so each open
 * starts a fresh read. The watch's own calorie figure is shown for reference
 * only — the app always prices sessions with its own formulas.
 */
export const HealthWorkoutImportModal = ({
  isOpen,
  isClosing,
  dateKey,
  kind,
  cardioTypes,
  importedIds,
  onRead,
  onConfirm,
  onClose,
}) => {
  const units = useUnits();
  const trackingEnabled = useEnergyMapStore((store) =>
    isHeartRateTrackingEnabled(store.userData)
  );
  const sync = useHeartRateSyncState();
  const isConnected =
    trackingEnabled && sync.status === HealthConnectStatus.CONNECTED;
  const isConnecting = sync.status === HealthConnectStatus.CONNECTING;
  const connection = isConnected
    ? null
    : describeConnection(trackingEnabled, sync);
  const [state, setState] = useState({ status: 'loading', workouts: [] });
  const [readingId, setReadingId] = useState(null);
  const [imported, setImported] = useState(null);

  useEffect(() => {
    if (!isConnected) {
      return undefined;
    }
    let cancelled = false;
    readWorkoutsForDate(dateKey).then((workouts) => {
      if (!cancelled) {
        setState(
          workouts == null
            ? { status: 'error', workouts: [] }
            : { status: 'ready', workouts }
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [dateKey, isConnected]);

  const handleSelect = async (workout) => {
    setReadingId(workout.id);
    try {
      setImported(await onRead(workout));
    } finally {
      setReadingId(null);
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      contentClassName="w-full md:max-w-md p-6"
    >
      <h3 className="text-foreground font-bold text-xl">Import from watch</h3>
      <p className="text-muted text-sm mb-4">
        {getHealthSourceName()} ·{' '}
        {formatDateLabel(dateKey, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        })}
      </p>

      <SmoothHeight
        swapKey={connection ? 'connect' : imported ? 'review' : 'list'}
      >
        {connection ? (
          <div className="py-4 text-center text-sm">
            <p className="text-muted">{connection.message}</p>
            {connection.error && (
              <p role="alert" className="mt-2 text-accent-orange">
                {connection.error}
              </p>
            )}
          </div>
        ) : imported ? (
          <WorkoutImportReview
            imported={imported}
            kind={kind}
            cardioTypes={cardioTypes}
          />
        ) : (
          <>
            {state.status === 'loading' && (
              <div className="flex items-center justify-center gap-2 py-8 text-muted text-sm">
                <Loader2 size={18} className="animate-spin" /> Reading workouts…
              </div>
            )}
            {state.status === 'error' && (
              <p className="py-6 text-center text-sm text-accent-orange">
                Could not read workouts. Check the workout permission in{' '}
                {getHealthSourceName()}.
              </p>
            )}
            {state.status === 'ready' && state.workouts.length === 0 && (
              <p className="py-6 text-center text-sm text-muted">
                No workouts recorded on this day.
              </p>
            )}

            {state.status === 'ready' && state.workouts.length > 0 && (
              <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
                {state.workouts.map((workout) => {
                  const alreadyImported = importedIds?.has(workout.id);
                  const strength = isStrengthWorkout(workout.workoutType);
                  const mismatch =
                    (kind === 'cardio' && strength) ||
                    (kind === 'training' && !strength);
                  return (
                    <li key={workout.id}>
                      <button
                        type="button"
                        disabled={alreadyImported || readingId != null}
                        onClick={() => handleSelect(workout)}
                        className="w-full rounded-lg border border-border bg-surface-highlight/50 p-3 text-left pressable-card focus-ring disabled:opacity-50"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="flex items-center gap-2 font-semibold text-foreground">
                            {strength ? (
                              <Dumbbell
                                size={16}
                                className="text-accent-blue"
                              />
                            ) : (
                              <Watch size={16} className="text-accent-blue" />
                            )}
                            {formatWorkoutTypeLabel(workout.workoutType)}
                          </span>
                          {workout.id === readingId && (
                            <Loader2
                              size={16}
                              aria-label="Reading workout"
                              className="animate-spin text-muted"
                            />
                          )}
                          {alreadyImported && (
                            <span className="inline-flex items-center gap-1 text-xs text-accent-green">
                              <CheckCircle2 size={14} /> Imported
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted">
                          {formatClock(workout.startMs)} ·{' '}
                          {workout.durationMinutes} min
                          {workout.distanceMeters != null &&
                            ` · ${units.distance.format(workout.distanceMeters / 1000, { digits: 2 })}`}
                          {workout.totalEnergyBurned != null &&
                            ` · watch says ${
                              units.energy.isKj
                                ? units.energy.format(workout.totalEnergyBurned)
                                : `${workout.totalEnergyBurned} ${units.energy.unit}`
                            }`}
                          {workout.sourceName && ` · ${workout.sourceName}`}
                        </p>
                        {mismatch && !alreadyImported && (
                          <p className="mt-1 text-[11px] text-accent-amber">
                            {kind === 'cardio'
                              ? 'Looks like strength work — usually logged as Training.'
                              : 'Looks like cardio — usually logged as Cardio.'}
                          </p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </SmoothHeight>

      {connection?.canConnect ? (
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 bg-surface-highlight text-foreground px-6 py-3 rounded-lg font-medium focus-ring press-feedback"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => connectHeartRateSync()}
            disabled={isConnecting}
            className="flex-1 bg-primary text-primary-foreground px-6 py-3 rounded-lg font-medium focus-ring press-feedback disabled:opacity-60"
          >
            {isConnecting ? 'Connecting…' : 'Connect'}
          </button>
        </div>
      ) : !connection && imported ? (
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={() => setImported(null)}
            className="flex-1 bg-surface-highlight text-foreground px-6 py-3 rounded-lg font-medium focus-ring press-feedback"
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => onConfirm(imported)}
            className="flex-1 bg-primary text-primary-foreground px-6 py-3 rounded-lg font-medium focus-ring press-feedback"
          >
            Use workout
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full bg-surface-highlight text-foreground px-6 py-3 rounded-lg font-medium focus-ring press-feedback"
        >
          Close
        </button>
      )}
    </ModalShell>
  );
};
