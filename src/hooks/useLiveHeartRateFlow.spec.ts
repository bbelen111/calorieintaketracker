import { act, renderHook } from '@testing-library/react';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  discardInterruptedRecording,
  readInterruptedRecording,
} from '../services/heartRateSensor.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import { useLiveHeartRateFlow } from './useLiveHeartRateFlow.ts';
import type { Overrides } from '../tests/types.ts';
import type { LiveRecordingSummary } from '../utils/calculations/sessionHeartRate.ts';

type Options = Parameters<typeof useLiveHeartRateFlow>[0];

vi.mock('../services/heartRateSensor.ts', () => ({
  readInterruptedRecording: vi.fn(),
  discardInterruptedRecording: vi.fn(),
}));

const renderLiveFlow = (overrides: Overrides<Options> = {}) => {
  const callbacks = {
    onApplyCardioRecording: overrides.onApplyCardioRecording ?? vi.fn(),
    onApplyTrainingRecording: overrides.onApplyTrainingRecording ?? vi.fn(),
    onRequestConfirmAction: overrides.onRequestConfirmAction ?? vi.fn(),
  };

  const initialProps = {
    isLoaded: false,
    ...overrides,
    ...callbacks,
  };

  const view = renderHook(
    (props) => {
      const modal = useAnimatedModal(false, 180);
      const flow = useLiveHeartRateFlow({ ...props, modal });
      return { modal, flow };
    },
    { initialProps }
  );

  return { ...view, ...callbacks, initialProps };
};

describe('useLiveHeartRateFlow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (readInterruptedRecording as Mock).mockReset();
    (discardInterruptedRecording as Mock).mockReset();
    (readInterruptedRecording as Mock).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens live HR modal for cardio/training and routes finished recordings after closing', () => {
    const { result, onApplyCardioRecording, onApplyTrainingRecording } =
      renderLiveFlow({ isLoaded: true });

    act(() => {
      result.current.flow.openLiveHeartRate('training');
    });
    expect(result.current.modal.isOpen).toBe(true);
    expect(result.current.flow.liveRecordingKind).toBe('training');

    const trainingSummary = {
      kind: 'training',
      durationMinutes: 60,
    } as LiveRecordingSummary;
    act(() => {
      result.current.flow.handleLiveRecordingFinish(trainingSummary);
    });
    expect(result.current.modal.isClosing).toBe(true);
    expect(onApplyTrainingRecording).toHaveBeenCalledWith(trainingSummary);

    act(() => {
      vi.advanceTimersByTime(180);
      result.current.flow.openLiveHeartRate('other');
    });
    expect(result.current.flow.liveRecordingKind).toBe('cardio');

    const cardioSummary = {
      kind: 'cardio',
      durationMinutes: 35,
    } as LiveRecordingSummary;
    act(() => {
      result.current.flow.handleLiveRecordingFinish(cardioSummary);
    });
    expect(onApplyCardioRecording).toHaveBeenCalledWith(cardioSummary);

    act(() => {
      result.current.flow.applyLiveRecordingToDraft(null);
    });
    expect(onApplyCardioRecording).toHaveBeenCalledTimes(1);
    expect(onApplyTrainingRecording).toHaveBeenCalledTimes(1);
  });

  it('checks interrupted recording once after hydration, discards it, and prompts to review', async () => {
    const interrupted = {
      kind: 'training',
      durationMinutes: 42,
      averageHeartRate: 141,
    };
    (readInterruptedRecording as Mock).mockResolvedValue(interrupted);

    const {
      rerender,
      initialProps,
      onRequestConfirmAction,
      onApplyTrainingRecording,
    } = renderLiveFlow({ isLoaded: false });

    expect(readInterruptedRecording).not.toHaveBeenCalled();

    await act(async () => {
      rerender({ ...initialProps, isLoaded: true });
      await Promise.resolve();
    });

    expect(readInterruptedRecording).toHaveBeenCalledTimes(1);
    expect(discardInterruptedRecording).toHaveBeenCalledTimes(1);
    expect(onRequestConfirmAction).toHaveBeenCalledTimes(1);

    const req = onRequestConfirmAction.mock.calls[0][0];
    expect(req.title).toBe('Save interrupted recording?');
    expect(req.description).toBe(
      'A 42 min heart-rate recording (avg 141 bpm) stopped when the app closed. Add it as a training session?'
    );
    expect(req.label).toBe('Review session');
    expect(req.tone).toBe('success');

    act(() => {
      req.onConfirm();
    });
    expect(onApplyTrainingRecording).toHaveBeenCalledWith(interrupted);

    // Re-rendering does not re-check
    await act(async () => {
      rerender({ ...initialProps, isLoaded: true });
      await Promise.resolve();
    });
    expect(readInterruptedRecording).toHaveBeenCalledTimes(1);
  });

  it('cancels pending interrupted-recording prompt on unmount', async () => {
    let resolvePending: (summary: object) => void;
    (readInterruptedRecording as Mock).mockReturnValue(
      new Promise((resolve) => {
        resolvePending = resolve;
      })
    );

    const { unmount, onRequestConfirmAction } = renderLiveFlow({
      isLoaded: true,
    });
    unmount();

    await act(async () => {
      resolvePending({
        kind: 'cardio',
        durationMinutes: 20,
        averageHeartRate: 130,
      });
      await Promise.resolve();
    });

    expect(discardInterruptedRecording).not.toHaveBeenCalled();
    expect(onRequestConfirmAction).not.toHaveBeenCalled();
  });
});
