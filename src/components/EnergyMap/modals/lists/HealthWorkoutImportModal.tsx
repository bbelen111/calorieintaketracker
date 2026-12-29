import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  HeartOff,
  Loader2,
  RefreshCw,
  Unplug,
  Watch,
} from 'lucide-react';
import { TrainingIcon } from '../../../../constants/appearance/appIcons.ts';
import {
  EMPTY_STATE_ACTION_CLASS,
  MODAL_LIST_MIN_HEIGHT_CLASS,
  ModalEmptyState,
} from '../../common/ModalEmptyState.tsx';
import { ModalShell } from '../../common/ModalShell.tsx';
import { SmoothHeight } from '../../common/SmoothHeight.tsx';
import { WorkoutImportReview } from '../../common/WorkoutImportReview.tsx';
import { readWorkoutsForDate } from '../../../../services/heartRateHealth.ts';
import { formatWorkoutTypeLabel } from '../../../../constants/health/workoutTypeMap.ts';
import { isStrengthWorkout } from '../../../../utils/sessions/workoutImport.ts';
import {
  HealthConnectStatus,
  getHealthSourceName,
} from '../../../../constants/health/healthSources.ts';
import { isHeartRateTrackingEnabled } from '../../../../constants/health/heartRate.ts';
import {
  connectHeartRateSync,
  useHeartRateSyncState,
} from '../../../../services/heartRateSync.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { formatDateLabel } from '../../../../utils/measurements/weight.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import type { LucideIcon } from 'lucide-react';
import type { HeartRateSyncState } from '../../../../services/heartRateSync.ts';
import type { DateKey } from '../../../../types/primitives.ts';
import type { CardioTypeCatalog } from '../../../../types/sessions.ts';
import type { SessionKind } from '../../../../utils/notifications/notificationPlanner.ts';
import type {
  HealthWorkout,
  WorkoutImport,
} from '../../../../utils/sessions/workoutImport.ts';

interface ReloadActionProps {
  pending: boolean;
  label: string;
  pendingLabel: string;
  onClick: () => void;
}

interface ConnectionPrompt {
  icon: LucideIcon;
  iconClassName?: string;
  title: string;
  description: string;
  error?: string | null;
  canConnect?: boolean;
}

interface HealthWorkoutImportModalProps {
  isOpen: boolean;
  isClosing: boolean;
  dateKey: DateKey;
  kind: SessionKind;
  cardioTypes?: CardioTypeCatalog;
  importedIds?: Set<string>;
  onRead: (workout: HealthWorkout) => Promise<WorkoutImport>;
  onConfirm: (imported: WorkoutImport) => void;
  onClose: () => void;
}

interface WorkoutListState {
  status: 'loading' | 'error' | 'ready';
  workouts: HealthWorkout[];
}

const formatClock = (epochMs: number) =>
  new Date(epochMs).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });

/** Inline pending action for the reloadable empty states (no sheet swap). */
const ReloadAction = ({
  pending,
  label,
  pendingLabel,
  onClick,
}: ReloadActionProps) => (
  <button
    type="button"
    onClick={onClick}
    disabled={pending}
    aria-busy={pending ? 'true' : undefined}
    className={`${EMPTY_STATE_ACTION_CLASS} disabled:cursor-not-allowed disabled:opacity-60`}
  >
    {pending ? (
      <Loader2 size={16} aria-hidden="true" className="animate-spin" />
    ) : (
      <RefreshCw size={16} aria-hidden="true" />
    )}
    {pending ? pendingLabel : label}
  </button>
);

/** Why the list cannot be read yet, and whether connecting would help. */
const describeConnection = (
  trackingEnabled: boolean,
  sync: HeartRateSyncState
): ConnectionPrompt => {
  const source = getHealthSourceName();
  if (!trackingEnabled) {
    return {
      icon: HeartOff,
      iconClassName: 'text-muted',
      title: 'Heart rate is turned off',
      description: 'Turn it on in Settings to import workouts from your watch.',
    };
  }
  if (sync.status === HealthConnectStatus.UNAVAILABLE) {
    return {
      icon: Unplug,
      iconClassName: 'text-muted',
      title: "Can't import here",
      description: `${source} isn't available on this device.`,
    };
  }
  if (sync.status === HealthConnectStatus.NOT_INSTALLED) {
    return {
      icon: Unplug,
      iconClassName: 'text-muted',
      title: `${source} isn't installed`,
      description: 'Install it from Google Play, then come back to connect.',
    };
  }
  return {
    icon: Watch,
    title: 'Connect your watch data',
    description: `Import the workouts your watch saves to ${source}. You review each one before it fills in the form.`,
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
}: HealthWorkoutImportModalProps) => {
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
  const [state, setState] = useState<WorkoutListState>({
    status: 'loading',
    workouts: [],
  });
  const [isChecking, setIsChecking] = useState(false);
  const [readingId, setReadingId] = useState<string | null>(null);
  const [imported, setImported] = useState<WorkoutImport | null>(null);
  const [readCount, setReadCount] = useState(0);
  const dayLabel = formatDateLabel(dateKey, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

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
        setIsChecking(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [dateKey, isConnected, readCount]);

  const handleReload = () => {
    if (isChecking) return;
    setIsChecking(true);
    setReadCount((count) => count + 1);
  };

  // Every real content change gets its own key so SmoothHeight fades it in;
  // an in-place re-check keeps the same key (no full empty-state flash).
  const contentKey = connection
    ? 'connect'
    : imported
      ? 'review'
      : state.status === 'loading'
        ? 'loading'
        : state.status === 'error'
          ? 'error'
          : state.workouts.length > 0
            ? 'list'
            : 'empty';

  const handleSelect = async (workout: HealthWorkout) => {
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
        {getHealthSourceName()} · {dayLabel}
      </p>

      <SmoothHeight swapKey={contentKey}>
        {connection ? (
          <ModalEmptyState
            icon={connection.icon}
            iconClassName={connection.iconClassName}
            title={connection.title}
            description={connection.description}
            error={connection.error}
          />
        ) : imported ? (
          <WorkoutImportReview
            imported={imported}
            kind={kind}
            cardioTypes={cardioTypes}
          />
        ) : (
          <>
            {state.status === 'loading' && (
              <ModalEmptyState
                icon={Loader2}
                iconClassName="animate-spin text-muted"
                title="Reading workouts…"
              />
            )}
            {state.status === 'error' && (
              <ModalEmptyState
                icon={CircleAlert}
                iconClassName="text-accent-orange"
                title="Couldn't read workouts"
                description={`Check the workout permission in ${getHealthSourceName()}, then try again.`}
              >
                <ReloadAction
                  pending={isChecking}
                  label="Try again"
                  pendingLabel="Trying…"
                  onClick={handleReload}
                />
              </ModalEmptyState>
            )}
            {state.status === 'ready' && state.workouts.length === 0 && (
              <ModalEmptyState
                icon={Watch}
                title={`No workouts on ${dayLabel}`}
                description="Just finished one? Sync your watch first, then check again."
              >
                <ReloadAction
                  pending={isChecking}
                  label="Check again"
                  pendingLabel="Checking…"
                  onClick={handleReload}
                />
              </ModalEmptyState>
            )}

            {state.status === 'ready' && state.workouts.length > 0 && (
              <ul
                className={`max-h-[50vh] space-y-2 overflow-y-auto ${MODAL_LIST_MIN_HEIGHT_CLASS}`}
              >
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
                              <TrainingIcon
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
