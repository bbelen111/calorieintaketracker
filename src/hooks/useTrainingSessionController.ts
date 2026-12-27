import { useCallback, useMemo, useState } from 'react';
import { applyHeartRateSummary } from '../utils/calculations/sessionHeartRate.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import {
  getCurrentLocalTimeString,
  getTimeOfDayFromEpochMs,
  normalizeTimeOfDay,
} from '../utils/formatting/time.ts';
import { toLocalDateKey } from '../utils/healthConnectWindow.ts';
import { normalizeDateKey } from '../utils/measurements/weight.ts';
import { toFavouriteTemplate } from '../utils/sessions/sessionRecord.ts';
import {
  applySessionTimingEdit,
  getSessionActiveHours,
  getSessionActiveMinutes,
  getSessionActiveSeconds,
  hoursToSeconds,
  minutesToSeconds,
} from '../utils/sessions/sessionTiming.ts';
import {
  DEFAULT_TRAINING_INTENSITY,
  getDefaultTrainingDraftForType,
  sanitizeTrainingSession,
} from '../utils/sessions/trainingSessionDraft.ts';
import type { EntityId } from '../types/primitives.ts';
import type {
  SessionDraft,
  TrainingSession,
  TrainingTypeCatalog,
} from '../types/sessions.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type { ModalControl, RequestConfirmAction } from '../types/ui.ts';
import type { LiveRecordingSummary } from '../utils/calculations/sessionHeartRate.ts';

type TrainingDraft = SessionDraft<TrainingSession>;
type NextTrainingDraft =
  TrainingDraft | ((previous: TrainingDraft) => TrainingDraft);

interface TrainingFormState {
  draft: TrainingDraft;
  mode: 'session' | 'favourite';
  editingId: EntityId | null;
}

interface TrainingSessionOptions {
  trainingSessions: TrainingSession[];
  trainingTypes: TrainingTypeCatalog;
  trainingTypeMap: TrainingTypeCatalog;
  selectedTrainingType: string;
  /** Hours. */
  trainingDuration: number;
  trainingModal: ModalControl;
  trainingFavouritesModal: ModalControl;
  trainingFavouriteEditorModal: ModalControl;
  onUserDataChange: EnergyMapActions['handleUserDataChange'];
  onAddTrainingSession: EnergyMapActions['addTrainingSession'];
  onUpdateTrainingSession: EnergyMapActions['updateTrainingSession'];
  onRemoveTrainingSession: EnergyMapActions['removeTrainingSession'];
  onAddTrainingFavourite: EnergyMapActions['addTrainingFavourite'];
  onRemoveTrainingFavourite: EnergyMapActions['removeTrainingFavourite'];
  onRequestConfirmAction: RequestConfirmAction;
  onOpenTimePicker?: (target: string, initialTime: string) => void;
  onOpenDurationPicker?: (
    initialHours: number,
    onConfirm: (hours: number) => void
  ) => void;
}

export const useTrainingSessionController = ({
  trainingSessions,
  trainingTypes,
  trainingTypeMap,
  selectedTrainingType,
  trainingDuration,
  trainingModal,
  trainingFavouritesModal,
  trainingFavouriteEditorModal,
  onUserDataChange,
  onAddTrainingSession,
  onUpdateTrainingSession,
  onRemoveTrainingSession,
  onAddTrainingFavourite,
  onRemoveTrainingFavourite,
  onRequestConfirmAction,
  onOpenTimePicker,
  onOpenDurationPicker,
}: TrainingSessionOptions) => {
  const trainingDefaultConfig = useMemo(
    () => ({
      trainingType: trainingTypeMap,
      trainingDuration,
    }),
    [trainingDuration, trainingTypeMap]
  );

  const idleTrainingDraft = useMemo(
    () =>
      getDefaultTrainingDraftForType(
        selectedTrainingType,
        trainingDefaultConfig
      ),
    [selectedTrainingType, trainingDefaultConfig]
  );

  const [sessionState, setSessionState] = useState<TrainingFormState>(() => ({
    draft: idleTrainingDraft,
    mode: 'session',
    editingId: null,
  }));
  const [favouriteDraftState, setFavouriteDraftState] = useState<TrainingDraft>(
    () => idleTrainingDraft
  );

  const isTrainingModalActive = trainingModal.isOpen || trainingModal.isClosing;
  const isFavouriteEditorActive =
    trainingFavouriteEditorModal.isOpen ||
    trainingFavouriteEditorModal.isClosing;

  const draft = isTrainingModalActive ? sessionState.draft : idleTrainingDraft;
  const mode = isTrainingModalActive ? sessionState.mode : 'session';
  const editingId = isTrainingModalActive ? sessionState.editingId : null;
  const favouriteDraft = isFavouriteEditorActive
    ? favouriteDraftState
    : idleTrainingDraft;
  const showFavouritesButton =
    editingId == null && !trainingFavouriteEditorModal.isOpen;

  const draftDate = draft?.date;
  const draftStartTime = draft?.startTime;
  const draftDurationHours = getSessionActiveHours(draft);
  const favouriteStartTime = favouriteDraft?.startTime;
  const favouriteDurationHours = getSessionActiveHours(favouriteDraft);

  const handleDraftChange = useCallback(
    (nextDraft: NextTrainingDraft | null | undefined) => {
      setSessionState((prev) => {
        const resolvedNextDraft =
          typeof nextDraft === 'function' ? nextDraft(prev.draft) : nextDraft;

        if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
          return prev;
        }

        const nextType = String(resolvedNextDraft.type ?? '').trim();
        const previousType = String(prev.draft?.type ?? '').trim();
        if (nextType && nextType !== previousType) {
          onUserDataChange('selectedTrainingType', nextType);
        }

        return {
          ...prev,
          draft: resolvedNextDraft,
        };
      });
    },
    [onUserDataChange]
  );

  const handleFavouriteDraftChange = useCallback(
    (nextDraft: NextTrainingDraft | null | undefined) => {
      setFavouriteDraftState((prevDraft) => {
        const resolvedNextDraft =
          typeof nextDraft === 'function' ? nextDraft(prevDraft) : nextDraft;

        if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
          return prevDraft;
        }

        return resolvedNextDraft;
      });
    },
    []
  );

  const openAdd = useCallback(
    (targetDateKey?: unknown) => {
      const resolvedDate =
        typeof targetDateKey === 'string'
          ? (normalizeDateKey(targetDateKey) ?? getTodayDateKey())
          : getTodayDateKey();

      setSessionState({
        draft: {
          ...getDefaultTrainingDraftForType(
            selectedTrainingType,
            trainingDefaultConfig
          ),
          date: resolvedDate,
        },
        mode: 'session',
        editingId: null,
      });
      trainingModal.open();
    },
    [selectedTrainingType, trainingDefaultConfig, trainingModal]
  );

  const openEdit = useCallback(
    (sessionId: EntityId) => {
      const existing = trainingSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const normalizedEffortType = existing.effortType ?? 'intensity';
      const nextDraft: TrainingDraft = {
        ...existing,
        date: normalizeDateKey(existing.date) ?? getTodayDateKey(),
        type: existing.type ?? selectedTrainingType,
        activeDurationSeconds:
          getSessionActiveSeconds(existing) || hoursToSeconds(trainingDuration),
        effortType: normalizedEffortType,
        intensity: existing.intensity ?? DEFAULT_TRAINING_INTENSITY,
        startTime: normalizeTimeOfDay(
          existing?.startTime,
          getTimeOfDayFromEpochMs(
            existing?.startedAt,
            getCurrentLocalTimeString()
          )
        ),
        averageHeartRate:
          normalizedEffortType === 'heartRate'
            ? (existing.averageHeartRate ?? '')
            : '',
      };

      setSessionState({
        draft: nextDraft,
        mode: 'session',
        editingId: sessionId,
      });
      trainingModal.open();
    },
    [selectedTrainingType, trainingDuration, trainingModal, trainingSessions]
  );

  const requestDelete = useCallback(
    (sessionId: EntityId) => {
      const existing = trainingSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const trainingLabel =
        trainingTypes?.[existing.type]?.label ?? 'this training session';
      const duration = Math.round(getSessionActiveMinutes(existing));
      const durationText = duration > 0 ? ` (${duration} min)` : '';

      onRequestConfirmAction({
        title: 'Delete Training Session',
        description: `Are you sure you want to delete ${trainingLabel}${durationText}? This action cannot be undone.`,
        label: 'Delete',
        tone: 'danger',
        onConfirm: () => {
          onRemoveTrainingSession(sessionId);
        },
      });
    },
    [
      onRemoveTrainingSession,
      onRequestConfirmAction,
      trainingSessions,
      trainingTypes,
    ]
  );

  const handleSave = useCallback(() => {
    if (mode === 'session') {
      const todayDate = getTodayDateKey();
      const resolvedDate = normalizeDateKey(draft?.date) ?? todayDate;
      if (resolvedDate > todayDate) {
        return;
      }

      const sessionToSave = sanitizeTrainingSession({
        ...draft,
        date: resolvedDate,
      });
      if (!sessionToSave) {
        return;
      }

      if (editingId != null) {
        onUpdateTrainingSession(editingId, sessionToSave, draft.pendingDetails);
      } else {
        onAddTrainingSession(sessionToSave, draft.pendingDetails);
      }

      trainingModal.requestClose();
      return;
    }

    onUserDataChange('selectedTrainingType', draft.type as string);
    onUserDataChange('trainingDuration', getSessionActiveHours(draft));
    trainingModal.requestClose();
  }, [
    draft,
    editingId,
    mode,
    onAddTrainingSession,
    onUpdateTrainingSession,
    onUserDataChange,
    trainingModal,
  ]);

  const handleFavouriteSave = useCallback(() => {
    const favouriteToSave = sanitizeTrainingSession({
      ...favouriteDraft,
    });
    if (!favouriteToSave) {
      return;
    }

    onAddTrainingFavourite(toFavouriteTemplate(favouriteToSave));
    trainingFavouriteEditorModal.requestClose();
  }, [favouriteDraft, onAddTrainingFavourite, trainingFavouriteEditorModal]);

  const openFavourites = useCallback(() => {
    trainingFavouritesModal.open();
  }, [trainingFavouritesModal]);

  const openFavouritesFromHub = useCallback(() => {
    setSessionState((prev) => ({
      ...prev,
      editingId: null,
      mode: 'session',
    }));
    trainingFavouritesModal.open();
  }, [trainingFavouritesModal]);

  const handleApplyFavourite = useCallback(
    (favourite: TrainingDraft) => {
      const resolvedDate = isTrainingModalActive
        ? (normalizeDateKey(draftDate) ?? getTodayDateKey())
        : getTodayDateKey();
      const sanitized = sanitizeTrainingSession({
        ...favourite,
        date: resolvedDate,
      });
      if (!sanitized) {
        return;
      }

      const effortType = sanitized.effortType ?? 'intensity';
      const nextDraft = {
        ...sanitized,
        effortType,
        intensity: sanitized.intensity ?? DEFAULT_TRAINING_INTENSITY,
        startTime: normalizeTimeOfDay(
          sanitized?.startTime,
          getCurrentLocalTimeString()
        ),
        averageHeartRate:
          effortType === 'heartRate' ? (sanitized.averageHeartRate ?? '') : '',
      };

      setSessionState((prev) => ({
        ...prev,
        draft: nextDraft,
      }));

      if (editingId != null) {
        onUpdateTrainingSession(editingId, sanitized);
      } else {
        onAddTrainingSession(sanitized);
      }

      onUserDataChange('selectedTrainingType', sanitized.type as string);

      trainingFavouritesModal.requestClose();
      trainingModal.requestClose();
    },
    [
      draftDate,
      editingId,
      isTrainingModalActive,
      onAddTrainingSession,
      onUpdateTrainingSession,
      onUserDataChange,
      trainingFavouritesModal,
      trainingModal,
    ]
  );

  const openFavouriteEditor = useCallback(
    (template?: TrainingDraft | null) => {
      const source = template ?? draft;
      const effortType = source?.effortType ?? 'intensity';
      setFavouriteDraftState({
        ...toFavouriteTemplate(source),
        date: getTodayDateKey(),
        type: source?.type ?? selectedTrainingType,
        activeDurationSeconds:
          getSessionActiveSeconds(source) || hoursToSeconds(trainingDuration),
        effortType,
        intensity: source?.intensity ?? DEFAULT_TRAINING_INTENSITY,
        startTime: normalizeTimeOfDay(
          source?.startTime,
          getCurrentLocalTimeString()
        ),
        averageHeartRate:
          effortType === 'heartRate' ? (source?.averageHeartRate ?? '') : '',
      });
      trainingFavouriteEditorModal.open();
    },
    [
      draft,
      selectedTrainingType,
      trainingDuration,
      trainingFavouriteEditorModal,
    ]
  );

  const handleRemoveFavourite = useCallback(
    (id: EntityId) => {
      onRemoveTrainingFavourite(id);
    },
    [onRemoveTrainingFavourite]
  );

  const openStartTimePicker = useCallback(() => {
    onOpenTimePicker?.('training', normalizeTimeOfDay(draftStartTime, '12:00'));
  }, [draftStartTime, onOpenTimePicker]);

  const openFavouriteStartTimePicker = useCallback(() => {
    onOpenTimePicker?.(
      'favourite-training',
      normalizeTimeOfDay(favouriteStartTime, '12:00')
    );
  }, [favouriteStartTime, onOpenTimePicker]);

  const setStartTime = useCallback((startTime: unknown) => {
    const normalizedStartTime = normalizeTimeOfDay(startTime, '12:00');
    setSessionState((prev) => ({
      ...prev,
      draft: applySessionTimingEdit(prev.draft, {
        startTime: normalizedStartTime,
      }),
    }));
  }, []);

  const setFavouriteStartTime = useCallback((startTime: unknown) => {
    const normalizedStartTime = normalizeTimeOfDay(startTime, '12:00');
    setFavouriteDraftState((prev) => ({
      ...prev,
      startTime: normalizedStartTime,
    }));
  }, []);

  const setDurationHours = useCallback((nextHours: number) => {
    const activeDurationSeconds = hoursToSeconds(nextHours);
    setSessionState((prev) =>
      // Re-confirming the shown minutes keeps an import's exact seconds.
      hoursToSeconds(getSessionActiveHours(prev.draft)) ===
      activeDurationSeconds
        ? prev
        : {
            ...prev,
            draft: applySessionTimingEdit(prev.draft, {
              activeDurationSeconds,
            }),
          }
    );
  }, []);

  const setFavouriteDurationHours = useCallback((nextHours: number) => {
    setFavouriteDraftState((prev) => ({
      ...prev,
      activeDurationSeconds: hoursToSeconds(nextHours),
    }));
  }, []);

  const openDurationPicker = useCallback(() => {
    onOpenDurationPicker?.(draftDurationHours, setDurationHours);
  }, [draftDurationHours, onOpenDurationPicker, setDurationHours]);

  const openFavouriteDurationPicker = useCallback(() => {
    onOpenDurationPicker?.(favouriteDurationHours, setFavouriteDurationHours);
  }, [favouriteDurationHours, onOpenDurationPicker, setFavouriteDurationHours]);

  const applyLiveRecording = useCallback(
    (summary: LiveRecordingSummary | null | undefined) => {
      if (!summary) {
        return;
      }

      const shouldOpenModal = !trainingModal.isOpen;
      setSessionState((prev) => {
        const baseDraft = isTrainingModalActive
          ? (prev.draft ??
            getDefaultTrainingDraftForType(
              selectedTrainingType,
              trainingDefaultConfig
            ))
          : getDefaultTrainingDraftForType(
              selectedTrainingType,
              trainingDefaultConfig
            );

        const nextDraft = applyHeartRateSummary(
          {
            ...baseDraft,
            date: toLocalDateKey(summary.startedAt) ?? getTodayDateKey(),
            startTime: summary.startTime,
            activeDurationSeconds: minutesToSeconds(summary.durationMinutes),
          },
          summary,
          'ble'
        );

        if (shouldOpenModal) {
          return {
            draft: nextDraft,
            mode: 'session',
            editingId: null,
          };
        }

        return {
          ...prev,
          draft: nextDraft,
        };
      });

      if (shouldOpenModal) {
        trainingModal.open();
      }
    },
    [
      isTrainingModalActive,
      selectedTrainingType,
      trainingDefaultConfig,
      trainingModal,
    ]
  );

  return {
    draft,
    favouriteDraft,
    mode,
    editingId,
    showFavouritesButton,
    handleDraftChange,
    handleFavouriteDraftChange,
    openAdd,
    openEdit,
    requestDelete,
    handleSave,
    handleFavouriteSave,
    handleApplyFavourite,
    openFavourites,
    openFavouritesFromHub,
    openFavouriteEditor,
    handleRemoveFavourite,
    openStartTimePicker,
    openFavouriteStartTimePicker,
    setStartTime,
    setFavouriteStartTime,
    openDurationPicker,
    openFavouriteDurationPicker,
    setDurationHours,
    setFavouriteDurationHours,
    applyLiveRecording,
  };
};
