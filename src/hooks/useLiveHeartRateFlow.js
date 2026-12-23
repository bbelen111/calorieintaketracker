import { useCallback, useEffect, useRef, useState } from 'react';
import {
  discardInterruptedRecording,
  readInterruptedRecording,
} from '../services/heartRateSensor.js';

export const useLiveHeartRateFlow = ({
  isLoaded,
  modal,
  onApplyCardioRecording,
  onApplyTrainingRecording,
  onRequestConfirmAction,
}) => {
  const { open: openModal, requestClose: closeModal } = modal;
  const [liveRecordingKind, setLiveRecordingKind] = useState('cardio');
  const hasCheckedInterruptedRef = useRef(false);

  const openLiveHeartRate = useCallback(
    (kind) => {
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
    (summary) => {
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
    (summary) => {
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
