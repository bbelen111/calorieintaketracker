import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { TrainingIcon } from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import {
  EMPTY_STATE_ACTION_CLASS,
  MODAL_LIST_MIN_HEIGHT_CLASS,
  ModalEmptyState,
} from '../../common/ModalEmptyState.tsx';
import { ModalShell } from '../../common/ModalShell.tsx';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { ConfirmActionModal } from '../common/ConfirmActionModal.tsx';
import { useUnits } from '../../../../hooks/useUnits.ts';
import {
  getSessionActiveMinutes,
  getSessionActiveSeconds,
} from '../../../../utils/sessions/sessionTiming.ts';
import type { EntityId } from '../../../../types/primitives.ts';
import type {
  TrainingSession,
  TrainingTypeCatalog,
  SessionDraft,
  SessionFavourite,
} from '../../../../types/sessions.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';
import type { UnitFormatter } from '../../../../utils/units/unitFormatter.ts';

type TrainingDraft = SessionDraft<TrainingSession>;

interface TrainingFavouritesModalProps extends ModalBaseProps {
  favourites?: SessionFavourite<TrainingSession>[];
  trainingTypes?: TrainingTypeCatalog;
  currentSession?: TrainingDraft | null;
  onSelectFavourite?: (favourite: SessionFavourite<TrainingSession>) => void;
  onCreateFavourite?: (template?: TrainingDraft | null) => void;
  onDeleteFavourite?: (id: EntityId) => void;
  calculateTrainingCalories?: (session: TrainingDraft) => number;
}

const getTrainingLabel = (
  trainingTypes: TrainingTypeCatalog | undefined,
  type: string | undefined
) => trainingTypes?.[type ?? '']?.label ?? 'Custom Training';

const formatDuration = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 'Unknown duration';
  }
  return `${Math.round(numeric)} min`;
};

const formatEffortSummary = (session: TrainingDraft | null | undefined) => {
  const effortType = session?.effortType ?? 'intensity';
  if (effortType === 'heartRate') {
    const heartRate = Number(session?.averageHeartRate);
    if (!Number.isFinite(heartRate) || heartRate <= 0) {
      return 'Heart rate';
    }
    return `${heartRate} bpm avg`;
  }

  const intensity = (session?.intensity ?? 'moderate').toString();
  return `${intensity.charAt(0).toUpperCase()}${intensity.slice(1)} intensity`;
};

const getCaloriesSummary = (
  calculateCalories: ((session: TrainingDraft) => number) | undefined,
  session: TrainingDraft,
  energy: UnitFormatter['energy']
) => {
  if (typeof calculateCalories !== 'function') {
    return null;
  }
  const value = Number(calculateCalories(session));
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return `~${energy.value(value, { grouping: false })} ${energy.longUnit}`;
};

const normalizeFavouriteSession = <Draft extends TrainingDraft>(
  session: Draft
): Draft => {
  const preferredEffortType =
    session.effortType === 'heartRate' ? 'heartRate' : 'intensity';
  const parsedHeartRate = Number.parseInt(String(session.averageHeartRate), 10);
  const hasValidHeartRate =
    Number.isFinite(parsedHeartRate) && parsedHeartRate > 0;
  const effortType =
    preferredEffortType === 'heartRate' && hasValidHeartRate
      ? 'heartRate'
      : 'intensity';

  return {
    ...session,
    effortType,
    intensity: session.intensity ?? 'moderate',
    averageHeartRate: effortType === 'heartRate' ? parsedHeartRate : '',
  };
};

const isSameSession = (
  current: TrainingDraft | null | undefined,
  favourite: TrainingDraft
) => {
  if (!current) {
    return false;
  }
  const normalizedCurrent = normalizeFavouriteSession(current);
  const normalizedFavourite = normalizeFavouriteSession(favourite);

  const currentEffort = normalizedCurrent.effortType ?? 'intensity';
  const favouriteEffort = normalizedFavourite.effortType ?? 'intensity';

  if (
    (normalizedCurrent.type ?? 'trainingtype_1') !==
    (normalizedFavourite.type ?? 'trainingtype_1')
  ) {
    return false;
  }

  if (
    getSessionActiveSeconds(normalizedCurrent) !==
    getSessionActiveSeconds(normalizedFavourite)
  ) {
    return false;
  }

  if (currentEffort !== favouriteEffort) {
    return false;
  }

  if (currentEffort === 'heartRate') {
    const currentHeartRate = Number(normalizedCurrent.averageHeartRate);
    const favouriteHeartRate = Number(normalizedFavourite.averageHeartRate);
    return currentHeartRate === favouriteHeartRate;
  }

  return (
    (normalizedCurrent.intensity ?? 'moderate') ===
    (normalizedFavourite.intensity ?? 'moderate')
  );
};

export const TrainingFavouritesModal = ({
  isOpen,
  isClosing,
  favourites,
  trainingTypes,
  currentSession,
  onSelectFavourite,
  onCreateFavourite,
  onDeleteFavourite,
  onClose,
  calculateTrainingCalories,
}: TrainingFavouritesModalProps) => {
  const units = useUnits();
  const {
    trainingTypes: storeTrainingTypes,
    trainingFavourites,
    calculateTrainingSessionCalories,
  } = useEnergyMapStore(
    (state) => ({
      trainingTypes: state.trainingTypes,
      trainingFavourites: state.trainingFavourites,
      calculateTrainingSessionCalories: state.calculateTrainingSessionCalories,
    }),
    shallow
  );
  const resolvedTrainingTypes = trainingTypes ?? storeTrainingTypes;
  const resolvedFavourites = favourites ?? trainingFavourites;
  const resolvedCalculateCalories =
    calculateTrainingCalories ?? calculateTrainingSessionCalories;
  const [pendingDeleteId, setPendingDeleteId] = useState<EntityId | null>(null);
  const {
    isOpen: isConfirmOpen,
    isClosing: isConfirmClosing,
    open: openConfirm,
    requestClose: requestConfirmClose,
    forceClose: forceConfirmClose,
  } = useAnimatedModal(false);

  const sortedFavourites = useMemo(() => {
    if (!Array.isArray(resolvedFavourites)) {
      return [];
    }

    return resolvedFavourites
      .filter(Boolean)
      .slice()
      .sort((a, b) => {
        const labelA = getTrainingLabel(
          resolvedTrainingTypes,
          a.type
        ).toLowerCase();
        const labelB = getTrainingLabel(
          resolvedTrainingTypes,
          b.type
        ).toLowerCase();
        if (labelA === labelB) {
          return getSessionActiveSeconds(a) - getSessionActiveSeconds(b);
        }
        return labelA.localeCompare(labelB);
      });
  }, [resolvedTrainingTypes, resolvedFavourites]);

  const hasFavourites = sortedFavourites.length > 0;
  const canCreate = typeof onCreateFavourite === 'function';

  useEffect(() => {
    if (!isOpen) {
      forceConfirmClose();
    }
  }, [forceConfirmClose, isOpen]);

  useEffect(() => {
    if (!isConfirmOpen && !isConfirmClosing) {
      const timeout = setTimeout(() => {
        setPendingDeleteId(null);
      }, 0);
      return () => clearTimeout(timeout);
    }
  }, [isConfirmClosing, isConfirmOpen]);

  if (!isOpen) return null;

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      overlayClassName="bg-surface/80 z-60"
      contentClassName="p-4 md:p-6 w-full md:max-w-lg"
    >
      <div className="flex flex-col gap-4 md:gap-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-foreground font-bold text-xl md:text-2xl">
              Favourite Training Sessions
            </h3>
            <p className="text-muted text-sm md:text-base mt-1">
              Save your go-to workouts for quick reuse.
            </p>
          </div>
          {canCreate && hasFavourites && (
            <button
              type="button"
              onClick={() => onCreateFavourite(currentSession)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface-highlight px-3 py-2 text-sm font-medium text-foreground transition-colors md:hover:border-accent-amber focus-ring pressable"
            >
              <Plus size={16} />
              Add
            </button>
          )}
        </div>

        {hasFavourites ? (
          <div
            className={`space-y-3 overflow-y-auto pr-1 max-h-[60vh] ${MODAL_LIST_MIN_HEIGHT_CLASS}`}
            role="list"
          >
            {sortedFavourites.map((favourite) => {
              const normalizedFavourite = normalizeFavouriteSession(favourite);
              const key =
                favourite.id ??
                `${favourite.type}-${getSessionActiveSeconds(favourite)}`;
              const label = getTrainingLabel(
                resolvedTrainingTypes,
                favourite.type
              );
              const effortSummary = formatEffortSummary(normalizedFavourite);
              const caloriesSummary = getCaloriesSummary(
                resolvedCalculateCalories,
                normalizedFavourite,
                units.energy
              );

              // Kept for accessibility, no longer used for visual styling differences
              const active = isSameSession(currentSession, normalizedFavourite);

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectFavourite?.(normalizedFavourite)}
                  className="w-full text-left p-3 md:p-4 rounded-xl flex flex-col gap-2 transition-all pressable-card focus-ring border border-primary bg-primary/90 text-primary-foreground shadow-xs"
                  role="listitem"
                  aria-current={active ? 'true' : 'false'}
                >
                  <div className="flex items-center gap-2 md:gap-3">
                    <div className="shrink-0 rounded-full p-2 bg-surface-highlight/20">
                      <TrainingIcon
                        size={18}
                        className="text-primary-foreground"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-base md:text-lg leading-tight truncate">
                        {label}
                      </p>
                      <p className="text-xs md:text-sm mt-0.5 truncate text-primary-foreground/80">
                        {formatDuration(getSessionActiveMinutes(favourite))} |{' '}
                        {effortSummary}
                        {caloriesSummary ? ` | ${caloriesSummary}` : ''}
                      </p>
                    </div>
                    {typeof onDeleteFavourite === 'function' &&
                      favourite.id != null && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setPendingDeleteId(favourite.id);
                            openConfirm();
                          }}
                          className="shrink-0 w-8 h-8 rounded-full bg-surface-highlight/20 md:hover:bg-surface-highlight/40 pressable-inline focus-ring flex items-center justify-center text-primary-foreground"
                          aria-label="Delete favourite training session"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <ModalEmptyState
            icon={TrainingIcon}
            iconClassName="text-accent-blue"
            title="No favourites yet"
            description="Save a session you repeat, like your usual leg day, then fill in the form with one tap."
          >
            {canCreate && (
              <button
                type="button"
                onClick={() => onCreateFavourite(currentSession)}
                className={EMPTY_STATE_ACTION_CLASS}
              >
                <Plus size={18} aria-hidden="true" />
                Add favourite
              </button>
            )}
          </ModalEmptyState>
        )}

        <div className="flex gap-3">
          <button
            onClick={onClose}
            type="button"
            className="flex-1 bg-surface-highlight text-foreground px-4 py-3 rounded-xl transition-all active:scale-95 font-medium"
          >
            Close
          </button>
        </div>
      </div>
      <ConfirmActionModal
        isOpen={isConfirmOpen}
        isClosing={isConfirmClosing}
        title="Remove favourite session?"
        description={
          pendingDeleteId != null
            ? 'This favourite will be removed from your quick list. You can recreate it anytime from a session.'
            : 'This favourite will be removed from your quick list.'
        }
        confirmLabel="Delete"
        cancelLabel="Keep"
        tone="danger"
        onConfirm={() => {
          requestConfirmClose();
          if (pendingDeleteId != null) {
            onDeleteFavourite?.(pendingDeleteId);
          }
        }}
        onCancel={() => requestConfirmClose()}
      />
    </ModalShell>
  );
};
