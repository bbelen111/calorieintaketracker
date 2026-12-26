import { useCallback, useEffect, useRef, useState } from 'react';
import {
  discardInterruptedRecording,
  readInterruptedRecording,
} from '../services/heartRateSensor.ts';
import type { ModalControl, RequestConfirmAction } from '../types/ui.ts';
import type { LiveRecordingSummary } from '../utils/calculations/sessionHeartRate.ts';

export const useLiveHeartRateFlow = ({
  isLoaded,
  modal,
  onApplyCardioRecording,
  onApplyTrainingRecording,
  onRequestConfirmAction,
}: {
  isLoaded: boolean;
  modal: ModalControl;
  onApplyCardioRecording: (summary: LiveRecordingSummary) => void;
  onApplyTrainingRecording: (summary: LiveRecordingSummary) => void;
  onRequestConfirmAction: RequestConfirmAction;
}) => {
  const { open: openModal, requestClose: closeModal } = modal;
  const [liveRecordingKind, setLiveRecordingKind] =
    useState<LiveRecordingSummary['kind']>('cardio');
  const hasCheckedInterruptedRef = useRef(false);

  const openLiveHeartRate = useCallback(
    (kind: string) => {
      setLiveRecordingKind(kind === 'training' ? 'training' : 'cardio');
      openModal();
    },
    [openModal]
  );

  /**
   * A finished live recording (or one recovered after an app kill) fills the
   * cardio / training form, which the user then saves the normal way. Opens
   * the form when the recording outlived it.
   */
  const applyLiveRecordingToDraft = useCallback(
    (summary: LiveRecordingSummary | null | undefined) => {
      if (!summary) {
        return;
      }
      if (summary.kind === 'training') {
        onApplyTrainingRecording(summary);
        return;
      }
      onApplyCardioRecording(summary);
    },
    [onApplyCardioRecording, onApplyTrainingRecording]
  );

  const handleLiveRecordingFinish = useCallback(
    (summary: LiveRecordingSummary | null | undefined) => {
      closeModal();
      applyLiveRecordingToDraft(summary);
    },
    [applyLiveRecordingToDraft, closeModal]
  );

  // A recording interrupted by an app kill: offer to keep it, once.
  useEffect(() => {
    if (!isLoaded || hasCheckedInterruptedRef.current) {
      return undefined;
    }
    hasCheckedInterruptedRef.current = true;
    let cancelled = false;
    readInterruptedRecording().then((summary) => {
      if (cancelled || !summary) {
        return;
      }
      discardInterruptedRecording();
      onRequestConfirmAction({
        title: 'Save interrupted recording?',
        description: `A ${summary.durationMinutes} min heart-rate recording (avg ${summary.averageHeartRate} bpm) stopped when the app closed. Add it as a ${summary.kind === 'training' ? 'training' : 'cardio'} session?`,
        label: 'Review session',
        tone: 'success',
        onConfirm: () => applyLiveRecordingToDraft(summary),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [applyLiveRecordingToDraft, isLoaded, onRequestConfirmAction]);

  return {
    liveRecordingKind,
    openLiveHeartRate,
    applyLiveRecordingToDraft,
    handleLiveRecordingFinish,
  };
};
