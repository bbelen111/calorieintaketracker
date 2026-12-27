import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ActivityDayModal } from './ActivityDayModal';
import { getTodayDateKey } from '../../../../utils/data/dateKeys';
import type { DateKey } from '../../../../types/primitives.ts';
import type { DailySnapshots } from '../../../../types/snapshots.ts';
import type { UserDataInput } from '../../../../types/userData.ts';
import type { StepEntry } from '../../../../types/measurements.ts';
import type {
  CardioSession,
  TrainingSession,
} from '../../../../types/sessions.ts';

const TRAINING_TYPES = {
  strength: { label: 'Strength Training', caloriesPerHour: 400 },
};

const CARDIO_TYPES = {
  running: {
    label: 'Running',
    met: { light: 7, moderate: 9.8, vigorous: 11.5 },
    ambulatory: true,
  },
};

const USER_DATA = {
  weight: 75,
  height: 175,
  age: 30,
  gender: 'male',
  stepGoal: 10000,
  epocEnabled: true,
} as UserDataInput;

const renderModal = (props = {}) =>
  render(
    <ActivityDayModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      dateKey={'2026-03-10' as DateKey}
      onSelectDate={vi.fn()}
      stepEntries={
        [{ date: '2026-03-10' as DateKey, steps: 8500 }] as StepEntry[]
      }
      stepGoal={10000}
      trainingSessions={
        [
          {
            id: 101,
            date: '2026-03-10' as DateKey,
            type: 'strength',
            activeDurationSeconds: 3000,
            intensity: 'moderate',
          },
        ] as TrainingSession[]
      }
      cardioSessions={
        [
          {
            id: 202,
            date: '2026-03-10' as DateKey,
            type: 'running',
            activeDurationSeconds: 1800,
            intensity: 'moderate',
          },
        ] as CardioSession[]
      }
      trainingTypes={TRAINING_TYPES}
      cardioTypes={CARDIO_TYPES}
      userData={USER_DATA}
      dailySnapshots={{}}
      onAddTrainingSession={vi.fn()}
      onEditTrainingSession={vi.fn()}
      onRemoveTrainingSession={vi.fn()}
      onAddCardioSession={vi.fn()}
      onEditCardioSession={vi.fn()}
      onRemoveCardioSession={vi.fn()}
      onOpenDayLedger={vi.fn()}
      {...props}
    />
  );

describe('ActivityDayModal', () => {
  it('renders hero composition card, read-only steps, and zero step edit/add controls', () => {
    renderModal();

    expect(screen.getByTestId('activity-day-hero')).toBeInTheDocument();
    expect(screen.getByTestId('activity-day-burn-bar')).toBeInTheDocument();
    expect(screen.getByText('Training + Cardio')).toBeInTheDocument();
    expect(screen.getByText('8,500')).toBeInTheDocument();
    expect(screen.getByText('85%')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /edit step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /log step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /add step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /delete step/i })).toBeNull();
  });

  it('says which steps a cardio session already covers', () => {
    const { unmount } = renderModal();
    expect(screen.getByTestId('step-deduction-note')).toHaveTextContent(
      /steps from Running.*Already in your cardio burn/
    );
    unmount();

    renderModal({ cardioSessions: [] });
    expect(screen.queryByTestId('step-deduction-note')).toBeNull();
  });

  it('wires workout and cardio add/edit/delete callbacks with dateKey or sessionId', async () => {
    const user = userEvent.setup();
    const onAddTrainingSession = vi.fn();
    const onEditTrainingSession = vi.fn();
    const onRemoveTrainingSession = vi.fn();
    const onAddCardioSession = vi.fn();
    const onEditCardioSession = vi.fn();
    const onRemoveCardioSession = vi.fn();

    renderModal({
      onAddTrainingSession,
      onEditTrainingSession,
      onRemoveTrainingSession,
      onAddCardioSession,
      onEditCardioSession,
      onRemoveCardioSession,
    });

    await user.click(
      screen.getByRole('button', { name: 'Log workout for this day' })
    );
    expect(onAddTrainingSession).toHaveBeenCalledWith('2026-03-10');

    await user.click(
      screen.getByRole('button', { name: 'Edit Strength Training' })
    );
    expect(onEditTrainingSession).toHaveBeenCalledWith(101);

    await user.click(
      screen.getByRole('button', { name: 'Delete Strength Training' })
    );
    expect(onRemoveTrainingSession).toHaveBeenCalledWith(101);

    await user.click(
      screen.getByRole('button', { name: 'Log cardio for this day' })
    );
    expect(onAddCardioSession).toHaveBeenCalledWith('2026-03-10');

    await user.click(screen.getByRole('button', { name: 'Edit Running' }));
    expect(onEditCardioSession).toHaveBeenCalledWith(202);

    await user.click(screen.getByRole('button', { name: 'Delete Running' }));
    expect(onRemoveCardioSession).toHaveBeenCalledWith(202);
  });

  it('steps days via Prev/Next buttons and disables Next on today', () => {
    const onSelectDate = vi.fn();
    const today = getTodayDateKey();

    const { rerender } = renderModal({
      dateKey: '2026-03-10',
      onSelectDate,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(onSelectDate).toHaveBeenCalledWith('2026-03-09');

    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(onSelectDate).toHaveBeenCalledWith('2026-03-11');

    rerender(
      <ActivityDayModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        dateKey={today}
        onSelectDate={onSelectDate}
        userData={USER_DATA}
      />
    );

    expect(screen.getByRole('button', { name: 'Next day' })).toBeDisabled();
  });

  it('shows Ledger cross-link only when a valid snapshot exists for the date', async () => {
    const user = userEvent.setup();
    const onOpenDayLedger = vi.fn();
    const { rerender } = renderModal({
      dailySnapshots: {},
      onOpenDayLedger,
    });

    expect(
      screen.queryByRole('button', { name: /View full day in Ledger/i })
    ).toBeNull();

    rerender(
      <ActivityDayModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        dateKey={'2026-03-10' as DateKey}
        onSelectDate={vi.fn()}
        userData={USER_DATA}
        dailySnapshots={
          {
            '2026-03-10': {
              date: '2026-03-10' as DateKey,
              tdee: 2400,
              intake: 2100,
            },
          } as DailySnapshots
        }
        onOpenDayLedger={onOpenDayLedger}
      />
    );

    await user.click(
      screen.getByRole('button', { name: /View full day in Ledger/i })
    );
    expect(onOpenDayLedger).toHaveBeenCalledWith('2026-03-10');
  });
});
