import { useCallback, useMemo, useState } from 'react';
import { applyHeartRateSummary } from '../utils/calculations/sessionHeartRate.ts';
import { isStepBasedCardioType } from '../utils/calculations/steps.ts';
import { getTodayDateKey, normalizeDateKey } from '../utils/data/dateKeys.ts';
import { saveLastSelectedCardioType } from '../utils/data/storage.ts';
import {
  getCurrentLocalTimeString,
  getTimeOfDayFromEpochMs,
  normalizeTimeOfDay,
} from '../utils/formatting/time.ts';
import { toLocalDateKey } from '../utils/healthConnectWindow.ts';
import { toFavouriteTemplate } from '../utils/sessions/sessionRecord.ts';
import {
  applySessionTimingEdit,
  getSessionActiveMinutes,
  getSessionActiveSeconds,
  minutesToSeconds,
} from '../utils/sessions/sessionTiming.ts';
import {
  defaultCardioSession,
  getDefaultCardioSessionForType,
  sanitizeCardioDraft,
} from '../utils/sessions/cardioSessionDraft.ts';
import type { EntityId } from '../types/primitives.ts';
import type {
  CardioSession,
  CardioTypeCatalog,
  SessionDraft,
} from '../types/sessions.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type {
  EntryMode,
  ModalControl,
  RequestConfirmAction,
} from '../types/ui.ts';
import type { LiveRecordingSummary } from '../utils/calculations/sessionHeartRate.ts';

type CardioDraft = SessionDraft<CardioSession>;
type NextCardioDraft = CardioDraft | ((previous: CardioDraft) => CardioDraft);

interface CardioFormState {
  draft: CardioDraft;
  mode: EntryMode;
  editingId: EntityId | null;
}

interface CardioSessionOptions {
  cardioSessions: CardioSession[];
  cardioTypes: CardioTypeCatalog;
  lastSelectedCardioType: string;
  cardioModal: ModalControl;
  cardioFavouritesModal: ModalControl;
  cardioFavouriteEditorModal: ModalControl;
  onUserDataChange: EnergyMapActions['handleUserDataChange'];
  onAddCardioSession: EnergyMapActions['addCardioSession'];
  onUpdateCardioSession: EnergyMapActions['updateCardioSession'];
  onRemoveCardioSession: EnergyMapActions['removeCardioSession'];
  onAddCardioFavourite: EnergyMapActions['addCardioFavourite'];
  onRemoveCardioFavourite: EnergyMapActions['removeCardioFavourite'];
  onRequestConfirmAction: RequestConfirmAction;
  onOpenTimePicker?: (target: string, initialTime: string) => void;
}

export const useCardioSessionController = ({
  cardioSessions,
  cardioTypes,
  lastSelectedCardioType,
  cardioModal,
  cardioFavouritesModal,
  cardioFavouriteEditorModal,
  onUserDataChange,
  onAddCardioSession,
  onUpdateCardioSession,
  onRemoveCardioSession,
  onAddCardioFavourite,
  onRemoveCardioFavourite,
  onRequestConfirmAction,
  onOpenTimePicker,
}: CardioSessionOptions) => {
  const {
    requestClose: hideCardioFavouritesModal,
    open: showCardioFavouritesModal,
  } = cardioFavouritesModal;
  const {
    requestClose: hideCardioFavouriteEditorModal,
    open: showCardioFavouriteEditorModal,
  } = cardioFavouriteEditorModal;
  const { open: showCardioModal, requestClose: hideCardioModal } = cardioModal;
  const idleCardioDraft = useMemo(
    () => getDefaultCardioSessionForType(lastSelectedCardioType, cardioTypes),
    [cardioTypes, lastSelectedCardioType]
  );

  const [sessionState, setSessionState] = useState<CardioFormState>(() => ({
    draft: idleCardioDraft,
    mode: 'add',
    editingId: null,
  }));
  const [favouriteDraftState, setFavouriteDraftState] = useState<CardioDraft>(
    () => idleCardioDraft
  );

  const isCardioModalActive = cardioModal.isOpen || cardioModal.isClosing;
  const isFavouriteEditorActive =
    cardioFavouriteEditorModal.isOpen || cardioFavouriteEditorModal.isClosing;

  const draft = isCardioModalActive ? sessionState.draft : idleCardioDraft;
  const mode = isCardioModalActive ? sessionState.mode : 'add';
  const editingId = isCardioModalActive ? sessionState.editingId : null;
  const favouriteDraft = isFavouriteEditorActive
    ? favouriteDraftState
    : idleCardioDraft;
  const showFavouritesButton =
    mode !== 'edit' && !cardioFavouriteEditorModal.isOpen;

  const draftDate = draft?.date;
  const draftStartTime = draft?.startTime;
  const favouriteStartTime = favouriteDraft?.startTime;

  const persistLastSelectedCardioType = useCallback(
    (typeKey: unknown) => {
      const normalizedTypeKey = String(typeKey ?? '').trim();
      if (!normalizedTypeKey) {
        return;
      }

      onUserDataChange('lastSelectedCardioType', normalizedTypeKey);
      void saveLastSelectedCardioType(normalizedTypeKey);
    },
    [onUserDataChange]
  );

  const handleDraftChange = useCallback(
    (nextDraft: NextCardioDraft | null | undefined) => {
      setSessionState((prev) => {
        const resolvedNextDraft =
          typeof nextDraft === 'function' ? nextDraft(prev.draft) : nextDraft;

        if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
          return prev;
        }

        const nextType = String(resolvedNextDraft.type ?? '').trim();
        const previousType = String(prev.draft?.type ?? '').trim();
        if (nextType && nextType !== previousType) {
          persistLastSelectedCardioType(nextType);
        }

        return {
          ...prev,
          draft: resolvedNextDraft,
        };
      });
    },
    [persistLastSelectedCardioType]
  );

  const handleFavouriteDraftChange = useCallback(
    (nextDraft: NextCardioDraft | null | undefined) => {
      setFavouriteDraftState((prevDraft) => {
        const resolvedNextDraft =
          typeof nextDraft === 'function' ? nextDraft(prevDraft) : nextDraft;

        if (!resolvedNextDraft || typeof resolvedNextDraft !== 'object') {
          return prevDraft;
        }

        const nextType = String(resolvedNextDraft.type ?? '').trim();
        const previousType = String(prevDraft?.type ?? '').trim();
        if (nextType && nextType !== previousType) {
          persistLastSelectedCardioType(nextType);
        }

        return resolvedNextDraft;
      });
    },
    [persistLastSelectedCardioType]
  );

  const openAdd = useCallback(
    (targetDateKey?: unknown) => {
      const resolvedDate =
        typeof targetDateKey === 'string'
          ? (normalizeDateKey(targetDateKey) ?? getTodayDateKey())
          : getTodayDateKey();

      setSessionState({
        draft: {
          ...getDefaultCardioSessionForType(
            lastSelectedCardioType,
            cardioTypes
          ),
          date: resolvedDate,
        },
        mode: 'add',
        editingId: null,
      });
      showCardioModal();
    },
    [showCardioModal, cardioTypes, lastSelectedCardioType]
  );

  const openEdit = useCallback(
    (sessionId: EntityId) => {
      const existing = cardioSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const normalizedEffortType = existing.effortType ?? 'intensity';
      const nextDraft: CardioDraft = {
        ...defaultCardioSession,
        ...existing,
        type: existing.type ?? defaultCardioSession.type,
        startTime: normalizeTimeOfDay(
          existing?.startTime,
          getTimeOfDayFromEpochMs(
            existing?.startedAt,
            getCurrentLocalTimeString()
          )
        ),
        activeDurationSeconds:
          getSessionActiveSeconds(existing) ||
          defaultCardioSession.activeDurationSeconds,
        intensity: existing.intensity ?? defaultCardioSession.intensity,
        effortType: normalizedEffortType,
        averageHeartRate:
          normalizedEffortType === 'heartRate'
            ? (existing.averageHeartRate ?? '')
            : '',
        stepOverlapEnabled: isStepBasedCardioType(
          existing.type,
          cardioTypes?.[existing.type]
        )
          ? (existing.stepOverlapEnabled ?? true)
          : false,
      };

      setSessionState({
        draft: nextDraft,
        mode: 'edit',
        editingId: sessionId,
      });
      showCardioModal();
    },
    [showCardioModal, cardioSessions, cardioTypes]
  );

  const requestDelete = useCallback(
    (sessionId: EntityId) => {
      const existing = cardioSessions.find(
        (session) => session.id === sessionId
      );
      if (!existing) {
        return;
      }

      const cardioLabel =
        cardioTypes?.[existing.type]?.label ?? 'this cardio session';
      const duration = Math.round(getSessionActiveMinutes(existing));
      const durationText = duration > 0 ? ` (${duration} min)` : '';

      onRequestConfirmAction({
        title: 'Delete Cardio Session',
        description: `Are you sure you want to delete ${cardioLabel}${durationText}? This action cannot be undone.`,
        label: 'Delete',
        tone: 'danger',
        onConfirm: () => {
          onRemoveCardioSession(sessionId);
        },
      });
    },
    [cardioSessions, cardioTypes, onRemoveCardioSession, onRequestConfirmAction]
  );

  const handleSave = useCallback(() => {
    const sessionToSave = sanitizeCardioDraft(draft, cardioTypes);
    if (!sessionToSave) {
      return;
    }

    const todayDate = getTodayDateKey();
    const normalizedDraftDate = normalizeDateKey(sessionToSave.date);
    if (!normalizedDraftDate || normalizedDraftDate > todayDate) {
      return;
    }

    const resolvedSession = {
      ...sessionToSave,
      date: normalizedDraftDate,
    };

    if (editingId != null) {
      onUpdateCardioSession(editingId, resolvedSession, draft.pendingDetails);
    } else {
      onAddCardioSession(resolvedSession, draft.pendingDetails);
    }

    hideCardioModal();
  }, [
    hideCardioModal,
    cardioTypes,
    draft,
    editingId,
    onAddCardioSession,
    onUpdateCardioSession,
  ]);

  const handleFavouriteSave = useCallback(() => {
    const favouriteToSave = sanitizeCardioDraft(favouriteDraft, cardioTypes);
    if (!favouriteToSave) {
      return;
    }

    onAddCardioFavourite(toFavouriteTemplate(favouriteToSave));
    hideCardioFavouriteEditorModal();
  }, [
    hideCardioFavouriteEditorModal,
    cardioTypes,
    favouriteDraft,
    onAddCardioFavourite,
  ]);

  const handleApplyFavourite = useCallback(
    (favourite: CardioDraft) => {
      const resolvedDate = isCardioModalActive
        ? (normalizeDateKey(draftDate) ?? getTodayDateKey())
        : getTodayDateKey();
      const sanitized = sanitizeCardioDraft(
        {
          ...favourite,
          date: resolvedDate,
        },
        cardioTypes
      );
      if (!sanitized) {
        return;
      }

      const effortType = sanitized.effortType ?? 'intensity';
      const nextDraft = {
        ...defaultCardioSession,
        ...sanitized,
        date: resolvedDate,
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

      if (mode === 'edit' && editingId != null) {
        onUpdateCardioSession(editingId, sanitized);
      } else {
        onAddCardioSession(sanitized);
      }

      persistLastSelectedCardioType(sanitized.type);

      hideCardioFavouritesModal();
      hideCardioModal();
    },
    [
      hideCardioFavouritesModal,
      hideCardioModal,
      cardioTypes,
      draftDate,
      editingId,
      isCardioModalActive,
      mode,
      onAddCardioSession,
      onUpdateCardioSession,
      persistLastSelectedCardioType,
    ]
  );

  const openFavourites = useCallback(() => {
    showCardioFavouritesModal();
  }, [showCardioFavouritesModal]);

  const openFavouritesFromHub = useCallback(() => {
    setSessionState((prev) => ({
      ...prev,
      editingId: null,
      mode: 'add',
    }));
    showCardioFavouritesModal();
  }, [showCardioFavouritesModal]);

  const openFavouriteEditor = useCallback(
    (template?: CardioDraft | null) => {
      const source = template ?? draft;
      const effortType = source?.effortType ?? 'intensity';
      const nextDraft = {
        ...defaultCardioSession,
        ...toFavouriteTemplate(source),
        startTime: normalizeTimeOfDay(
          source?.startTime,
          getCurrentLocalTimeString()
        ),
        effortType,
        averageHeartRate:
          effortType === 'heartRate' ? (source?.averageHeartRate ?? '') : '',
      };
      setFavouriteDraftState(nextDraft);
      showCardioFavouriteEditorModal();
    },
    [showCardioFavouriteEditorModal, draft]
  );

  const handleRemoveFavourite = useCallback(
    (id: EntityId) => {
      onRemoveCardioFavourite(id);
    },
    [onRemoveCardioFavourite]
  );

  const openStartTimePicker = useCallback(() => {
    onOpenTimePicker?.('cardio', normalizeTimeOfDay(draftStartTime, '12:00'));
  }, [draftStartTime, onOpenTimePicker]);

  const openFavouriteStartTimePicker = useCallback(() => {
    onOpenTimePicker?.(
      'favourite-cardio',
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

  const applyLiveRecording = useCallback(
    (summary: LiveRecordingSummary | null | undefined) => {
      if (!summary) {
        return;
      }

      const shouldOpenModal = !cardioModal.isOpen;
      setSessionState((prev) => {
        const baseDraft = isCardioModalActive
          ? (prev.draft ??
            getDefaultCardioSessionForType(lastSelectedCardioType, cardioTypes))
          : getDefaultCardioSessionForType(lastSelectedCardioType, cardioTypes);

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
            mode: 'add',
            editingId: null,
          };
        }

        return {
          ...prev,
          draft: nextDraft,
        };
      });

      if (shouldOpenModal) {
        cardioModal.open();
      }
    },
    [cardioModal, cardioTypes, isCardioModalActive, lastSelectedCardioType]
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
    applyLiveRecording,
  };
};
