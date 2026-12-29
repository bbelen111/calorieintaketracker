import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Save, Search, Trash2 } from 'lucide-react';
import { TrainingIcon } from '../../../../constants/appearance/appIcons.ts';
import { shallow } from 'zustand/shallow';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import { PinHintToast } from '../../common/PinHintToast.tsx';
import { useOneTimeHint } from '../../../../hooks/useOneTimeHint.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { ConfirmActionModal } from '../common/ConfirmActionModal.tsx';
import { getDefaultEnergyMapData } from '../../../../utils/data/storage.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { resolveTrainingMassFactor } from '../../../../utils/calculations/calculations.ts';
import { formatTrainingRate } from '../../../../utils/formatting/trainingRate.ts';
import type { PointerEvent } from 'react';
import type { TrainingTypeCatalog } from '../../../../types/sessions.ts';
import type { ModalBaseProps } from '../../../../types/ui.ts';

interface TrainingTypeListModalProps extends ModalBaseProps {
  trainingTypes?: TrainingTypeCatalog;
  customTrainingTypes?: TrainingTypeCatalog;
  selectedType?: string | null;
  onSelect: (typeKey: string) => void;
  onCreateCustomTrainingType?: () => void;
  onDeleteCustomTrainingType?: (typeKey: string) => void;
}

const LONG_PRESS_DURATION = 650;
const DEFAULT_TRAINING_TYPE_CATALOG =
  getDefaultEnergyMapData().trainingType ?? {};

export const TrainingTypeListModal = ({
  isOpen,
  isClosing,
  trainingTypes,
  customTrainingTypes,
  selectedType,
  onSelect,
  onClose,
  onCreateCustomTrainingType,
  onDeleteCustomTrainingType,
}: TrainingTypeListModalProps) => {
  const units = useUnits();
  const {
    storeTrainingTypes,
    storeCustomTypes,
    userData,
    storePinnedTrainingTypes,
    togglePinnedTrainingType,
    hasSeenPinHint,
    markPinHintSeen,
  } = useEnergyMapStore(
    (state) => ({
      storeTrainingTypes: state.trainingTypes,
      storeCustomTypes: state.userData?.trainingType,
      userData: state.userData,
      storePinnedTrainingTypes: state.pinnedTrainingTypes,
      togglePinnedTrainingType: state.togglePinnedTrainingType,
      hasSeenPinHint: state.userData?.hasSeenTypePinHint === true,
      markPinHintSeen: state.markTypePinHintSeen,
    }),
    shallow
  );
  const resolvedTrainingTypes = trainingTypes ?? storeTrainingTypes;
  const massFactor = resolveTrainingMassFactor(userData);
  const resolvedCustomTypes = useMemo(() => {
    // Only entries that are NOT part of the built-in preset catalog are
    // considered user-created training types (same semantics as cardio).
    const raw = customTrainingTypes ?? storeCustomTypes;
    if (!raw || typeof raw !== 'object') {
      return {};
    }

    return Object.entries(raw).reduce<TrainingTypeCatalog>(
      (acc, [key, entry]) => {
        if (!DEFAULT_TRAINING_TYPE_CATALOG[key]) {
          acc[key] = entry;
        }
        return acc;
      },
      {}
    );
  }, [customTrainingTypes, storeCustomTypes]);
  const resolvedPinnedTrainingTypes = useMemo(
    () =>
      Array.isArray(storePinnedTrainingTypes) ? storePinnedTrainingTypes : [],
    [storePinnedTrainingTypes]
  );
  const [query, setQuery] = useState('');
  // The tapped type; it is applied only on Save.
  const [draftType, setDraftType] = useState<string | null>(null);
  const chosenType = draftType ?? selectedType;
  const chosenLabel = resolvedTrainingTypes?.[chosenType ?? '']?.label;
  const [pendingDeleteKey, setPendingDeleteKey] = useState<string | null>(null);
  const [longPressingId, setLongPressingId] = useState<string | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextClickRef = useRef(false);
  const {
    isOpen: isConfirmOpen,
    isClosing: isConfirmClosing,
    open: openConfirm,
    requestClose: requestConfirmClose,
    forceClose: forceConfirmClose,
  } = useAnimatedModal(false);

  // Reset state when modal closes (avoid setState in effect)
  useEffect(() => {
    if (!isOpen) {
      // Delay state reset until after close animation
      const timer = setTimeout(() => {
        setQuery('');
        setDraftType(null);
        setPendingDeleteKey(null);
      }, 200); // match ModalShell exit animation duration
      forceConfirmClose();
      return () => clearTimeout(timer);
    }
  }, [forceConfirmClose, isOpen]);

  // Reset pendingDeleteKey after confirm modal closes (avoid setState in effect)
  useEffect(() => {
    if (!isConfirmOpen && !isConfirmClosing) {
      const timer = setTimeout(() => {
        setPendingDeleteKey(null);
      }, 200); // match ConfirmActionModal exit animation duration
      return () => clearTimeout(timer);
    }
  }, [isConfirmClosing, isConfirmOpen]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const filteredTypes = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const entries = Object.entries(resolvedTrainingTypes ?? {});

    const sorted = (
      !normalizedQuery
        ? entries
        : entries.filter(([key, type]) => {
            const labelMatch = type.label
              .toLowerCase()
              .includes(normalizedQuery);
            const keyMatch = key
              .replace(/[_-]/g, ' ')
              .toLowerCase()
              .includes(normalizedQuery);
            return labelMatch || keyMatch;
          })
    ).sort((a, b) => {
      const aCustom = Boolean(resolvedCustomTypes?.[a[0]]);
      const bCustom = Boolean(resolvedCustomTypes?.[b[0]]);
      if (aCustom !== bCustom) {
        return aCustom ? -1 : 1;
      }
      return a[1].label.localeCompare(b[1].label);
    });

    return sorted.sort((a, b) => {
      const aIsPinned = resolvedPinnedTrainingTypes.includes(a[0]);
      const bIsPinned = resolvedPinnedTrainingTypes.includes(b[0]);

      if (aIsPinned && !bIsPinned) return -1;
      if (!aIsPinned && bIsPinned) return 1;
      return 0;
    });
  }, [
    query,
    resolvedCustomTypes,
    resolvedPinnedTrainingTypes,
    resolvedTrainingTypes,
  ]);

  const pinHint = useOneTimeHint({
    canShow: isOpen && !isClosing && filteredTypes.length > 0,
    hasSeen: hasSeenPinHint,
    onSeen: markPinHintSeen,
  });

  const handlePressStart = (typeKey: string, event: PointerEvent) => {
    if (event?.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    setLongPressingId(typeKey);
    skipNextClickRef.current = false;

    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }

    longPressTimerRef.current = setTimeout(() => {
      togglePinnedTrainingType?.(typeKey);
      skipNextClickRef.current = true;
      pinHint.dismiss();
      setLongPressingId(null);
    }, LONG_PRESS_DURATION);
  };

  const handlePressEnd = (shouldResetSkip = false) => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
    }
    setLongPressingId(null);

    if (shouldResetSkip) {
      skipNextClickRef.current = false;
    }
  };

  const handleSelectType = (typeKey: string) => {
    if (skipNextClickRef.current) {
      skipNextClickRef.current = false;
      return;
    }

    setDraftType(typeKey);
  };

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      overlayClassName="bg-surface/80 z-70"
      contentClassName="p-4 md:p-6 w-full md:max-w-2xl"
    >
      <div className="flex flex-col gap-4 md:gap-6 h-full">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2 mb-1">
            <h3 className="text-foreground font-bold text-xl flex-1">
              Browse Training Types
            </h3>
            {onCreateCustomTrainingType && (
              <button
                type="button"
                onClick={() => onCreateCustomTrainingType()}
                className="p-2 rounded-lg border border-border bg-surface-highlight text-foreground md:hover:border-accent-blue transition-colors ml-2"
                aria-label="Add custom training type"
              >
                <Plus size={18} />
              </button>
            )}
          </div>
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search training types by name"
              className="w-full bg-surface-highlight text-foreground placeholder:text-muted pl-10 pr-4 py-2 rounded-lg border border-border focus:border-accent-blue focus:outline-hidden"
              type="text"
            />
          </div>
        </div>

        <div className="relative">
          <PinHintToast isVisible={pinHint.isVisible}>
            Hold a type to pin it to the top
          </PinHintToast>
          <div
            className="space-y-3 overflow-y-auto pr-1 max-h-[60vh]"
            role="list"
          >
            {filteredTypes.length === 0 ? (
              <div className="text-center text-muted text-sm py-6">
                No training types match that search. Try a different keyword.
              </div>
            ) : (
              filteredTypes.map(([key, type]) => {
                const isActive = chosenType === key;
                const caloriesDisplay = formatTrainingRate(
                  type.caloriesPerHour,
                  {
                    units,
                    massFactor,
                  }
                );
                const isCustom = Boolean(resolvedCustomTypes?.[key]);
                const isPinned = resolvedPinnedTrainingTypes.includes(key);
                const isLongPressing = longPressingId === key;
                const baseSurfaceClass = isActive
                  ? 'border-primary bg-primary'
                  : isPinned || isLongPressing
                    ? 'border-accent-blue bg-surface-highlight md:hover:bg-surface-highlight/60'
                    : 'border-border bg-surface-highlight md:hover:bg-surface-highlight/60';

                return (
                  <button
                    type="button"
                    key={key}
                    onClick={() => handleSelectType(key)}
                    onPointerDown={(event) => handlePressStart(key, event)}
                    onPointerUp={() => handlePressEnd(false)}
                    onPointerLeave={() => handlePressEnd(true)}
                    onPointerCancel={() => handlePressEnd(true)}
                    className={`relative w-full rounded-xl border px-4 py-4 text-left transition-all focus-ring flex flex-col gap-2 ${baseSurfaceClass} ${
                      isLongPressing ? 'scale-[0.98]' : 'pressable-card'
                    }`}
                    role="listitem"
                    aria-current={isActive}
                  >
                    {isPinned && (
                      <div
                        className={`absolute top-2 right-2 w-1.5 h-1.5 rounded-full ${isActive ? 'bg-primary-foreground' : 'bg-accent-blue'}`}
                      />
                    )}
                    <div className="flex items-center gap-3">
                      <div className="shrink-0 rounded-full p-1 bg-surface-highlight/20">
                        <TrainingIcon
                          size={24}
                          className={
                            isActive
                              ? 'text-primary-foreground'
                              : 'text-foreground'
                          }
                        />
                      </div>
                      <div className="flex-1">
                        <p
                          className={`font-semibold text-base md:text-lg leading-tight ${isActive ? 'text-primary-foreground' : 'text-foreground'}`}
                        >
                          {type.label}
                        </p>
                        <p
                          className={`text-xs md:text-sm ${isActive ? 'text-primary-foreground' : 'text-muted'}`}
                        >
                          {caloriesDisplay}
                        </p>
                      </div>
                      {isCustom && (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            if (!onDeleteCustomTrainingType) {
                              return;
                            }
                            setPendingDeleteKey(key);
                            openConfirm();
                          }}
                          onPointerDown={(event) => event.stopPropagation()}
                          onPointerUp={(event) => event.stopPropagation()}
                          onPointerCancel={(event) => event.stopPropagation()}
                          className="shrink-0 w-8 h-8 rounded-full bg-foreground/10 md:hover:bg-foreground/20 transition-colors flex items-center justify-center focus-ring pressable"
                          aria-label="Delete custom training type"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* The chosen row may be scrolled or searched out of view. */}
        <div>
          <p className="mb-2 truncate text-center text-xs text-muted">
            {chosenLabel ? `Selected: ${chosenLabel}` : 'Nothing selected'}
          </p>
          <div className="flex gap-3">
            <button
              onClick={onClose}
              type="button"
              className="flex-1 bg-surface-highlight text-foreground px-4 py-3 rounded-lg font-medium focus-ring press-feedback"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                if (chosenType) onSelect(chosenType);
              }}
              type="button"
              disabled={!chosenLabel}
              className="flex-1 inline-flex items-center justify-center gap-2 bg-primary text-primary-foreground px-4 py-3 rounded-lg font-medium focus-ring press-feedback disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save size={20} aria-hidden="true" />
              Save
            </button>
          </div>
        </div>
      </div>

      <ConfirmActionModal
        isOpen={isConfirmOpen}
        isClosing={isConfirmClosing}
        title="Delete training type?"
        description={
          pendingDeleteKey
            ? `This will remove ${resolvedTrainingTypes?.[pendingDeleteKey]?.label ?? 'the selected option'} from your library. Any sessions using it will revert to a default.`
            : 'This will remove the selected training type.'
        }
        confirmLabel="Delete"
        cancelLabel="Keep"
        tone="danger"
        onConfirm={() => {
          if (pendingDeleteKey) {
            onDeleteCustomTrainingType?.(pendingDeleteKey);
            if (draftType === pendingDeleteKey) {
              setDraftType(null);
            }
          }
          requestConfirmClose();
        }}
        onCancel={() => {
          requestConfirmClose();
        }}
      />
    </ModalShell>
  );
};
