import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockCancelRecording = vi.fn();
const mockSensorState = {
  connection: 'connected',
  deviceId: 'hr-1',
  currentBpm: 142,
  batteryPercent: 88,
  error: null,
  recording: {
    kind: 'cardio',
    startedAt: 1_700_000_000_000,
    coveredSeconds: 120,
    areaBpmSeconds: 16800,
  },
};

vi.mock('../../../../services/heartRateSensor', () => ({
  cancelRecording: (...args: unknown[]) => mockCancelRecording(...args),
  connectSensor: vi.fn(),
  finishRecording: vi.fn(() => null),
  startRecording: vi.fn(),
  useHeartRateSensorState: () => mockSensorState,
}));

import { LiveHeartRateSessionModal } from './LiveHeartRateSessionModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';

const INITIAL_STATE = useEnergyMapStore.getState();

describe('LiveHeartRateSessionModal discard confirmation', () => {
  beforeEach(() => {
    mockCancelRecording.mockClear();
    useEnergyMapStore.setState({
      ...INITIAL_STATE,
      userData: {
        ...INITIAL_STATE.userData,
        heartRateSensor: { deviceId: 'hr-1', name: 'Polar H10' },
      },
    });
  });

  it('requires confirmation before discarding an active recording', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <LiveHeartRateSessionModal
        isOpen
        isClosing={false}
        kind="cardio"
        onClose={onClose}
        onFinish={vi.fn()}
        onOpenPairing={vi.fn()}
      />
    );

    await user.click(
      await screen.findByRole('button', { name: /Discard recording/i })
    );

    const confirmDialog = (
      await screen.findByRole('heading', { name: 'Discard live recording?' })
    ).closest<HTMLElement>('[role="dialog"]');
    expect(mockCancelRecording).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Keeping recording closes confirmation without cancelling or closing session
    await user.click(
      within(confirmDialog!).getByRole('button', { name: 'Keep recording' })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { name: 'Discard live recording?' })
      ).toBeNull()
    );
    expect(mockCancelRecording).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Confirming discard cancels recording and closes modal
    await user.click(
      screen.getByRole('button', { name: /Discard recording/i })
    );
    const secondDialog = (
      await screen.findByRole('heading', { name: 'Discard live recording?' })
    ).closest<HTMLElement>('[role="dialog"]');
    await user.click(
      within(secondDialog!).getByRole('button', { name: 'Discard' })
    );

    expect(mockCancelRecording).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
