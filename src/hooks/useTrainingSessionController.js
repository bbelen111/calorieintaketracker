import { useCallback, useMemo, useState } from 'react';
import {
  applyHeartRateSummary,
  getStoredTrainingHrBurnModel,
  sanitizeSessionHeartRateDetails,
} from '../utils/calculations/sessionHeartRate.js';
import { getTodayDateKey } from '../utils/data/dateKeys';
import {
  getCurrentLocalTimeString,
  getTimeOfDayFromEpochMs,
  normalizeTimeOfDay,
} from '../utils/formatting/time';
import { toLocalDateKey } from '../utils/healthConnectWindow.js';
import { normalizeDateKey } from '../utils/measurements/weight';
import { toFavouriteTemplate } from '../utils/sessions/sessionRecord.js';
import {
  applySessionTimingEdit,
  getSessionActiveHours,
  getSessionActiveMinutes,
  getSessionActiveSeconds,
  hoursToSeconds,
  minutesToSeconds,
} from '../utils/sessions/sessionTiming.js';
import {
  DEFAULT_TRAINING_INTENSITY,
  getDefaultTrainingDraftForType,
  sanitizeTrainingSession,
} from '../utils/sessions/trainingSessionDraft';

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
}) => {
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

  const [sessionState, setSessionState] = useState(() => ({
    draft: idleTrainingDraft,
    mode: 'session',
    editingId: null,
  }));
  const [favouriteDraftState, setFavouriteDraftState] = useState(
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
    (nextDraft) => {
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

  const handleFavouriteDraftChange = useCallback((nextDraft) => {
    setFavouriteDraftState((prevDraft) => {
      const resolvedNextDraft =
        typeof nextDraft === 'function' ? nextDraft(prevDraft) : nextDraft;

      if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
        return prevDraft;
      }

      return resolvedNextDraft;
    });
  }, []);

  const openAdd = useCallback(
    (targetDateKey) => {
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
    (sessionId) => {
      const existing = trainingSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const normalizedEffortType = existing.effortType ?? 'intensity';
      const nextDraft = {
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
        // Keep how the stored session is priced (legacy HR sessions stay on
        // Keytel) and its wearable details.
        ...(normalizedEffortType === 'heartRate'
          ? sanitizeSessionHeartRateDetails({
              hrBurnModel: getStoredTrainingHrBurnModel(existing),
              maxHeartRate: existing.maxHeartRate,
              heartRateSource: existing.heartRateSource,
              heartRateCoverage: existing.heartRateCoverage,
              heartRateZoneSeconds: existing.heartRateZoneSeconds,
              healthWorkoutId: existing.healthWorkoutId,
            })
          : {}),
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
    (sessionId) => {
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
        onUpdateTrainingSession(editingId, sessionToSave);
      } else {
        onAddTrainingSession(sessionToSave);
      }

      trainingModal.requestClose();
      return;
    }

    onUserDataChange('selectedTrainingType', draft.type);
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
    (favourite) => {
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

      onUserDataChange('selectedTrainingType', sanitized.type);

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
    (template) => {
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
    (id) => {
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

  const setStartTime = useCallback((startTime) => {
    const normalizedStartTime = normalizeTimeOfDay(startTime, '12:00');
    setSessionState((prev) => ({
      ...prev,
      draft: applySessionTimingEdit(prev.draft, {
        startTime: normalizedStartTime,
      }),
    }));
  }, []);

  const setFavouriteStartTime = useCallback((startTime) => {
    const normalizedStartTime = normalizeTimeOfDay(startTime, '12:00');
    setFavouriteDraftState((prev) => ({
      ...prev,
      startTime: normalizedStartTime,
    }));
  }, []);

  const setDurationHours = useCallback((nextHours) => {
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

  const setFavouriteDurationHours = useCallback((nextHours) => {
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
    (summary) => {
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
