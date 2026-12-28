import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ActivityDayModal } from './ActivityDayModal.tsx';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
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

    const hero = document.querySelector('[data-part="day-hero"]')!;
    expect(hero.querySelector('[data-part="burn-bar"]')).toBeInTheDocument();
    expect(hero).toHaveTextContent('8,500 steps2 sessions');
    expect(screen.getByText('Workout + Cardio')).toBeInTheDocument();
    expect(screen.getByText('8,500')).toBeInTheDocument();
    expect(screen.getByText('85% of step goal')).toBeInTheDocument();
    expect(document.querySelector('[data-part="step-bar"]')).toHaveClass(
      'bg-accent-blue'
    );

    expect(screen.queryByRole('button', { name: /edit step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /log step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /add step/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /delete step/i })).toBeNull();
  });

  it('turns the step bar green at the goal and shows floors only when synced', () => {
    const { unmount } = renderModal();
    expect(screen.queryByText('Floors')).toBeNull();
    unmount();

    renderModal({
      stepEntries: [
        {
          date: '2026-03-10',
          steps: 12000,
          source: 'healthConnect',
          flightsClimbed: 12,
        },
      ],
    });
    expect(screen.getByText('Step goal hit')).toBeInTheDocument();
    expect(document.querySelector('[data-part="step-bar"]')).toHaveClass(
      'bg-accent-green'
    );
    expect(screen.getByText('Floors').parentElement).toHaveTextContent('12');
  });

  it('lists sessions in the order they happened, with totals for several', () => {
    const session = (id: number, startTime: string | null) => ({
      id,
      date: '2026-03-10',
      type: 'strength',
      activeDurationSeconds: 1800,
      intensity: 'moderate',
      startTime,
    });
    renderModal({
      trainingSessions: [
        session(1, null),
        session(2, '18:30'),
        session(3, '07:10'),
      ],
    });

    expect(
      screen.getByRole('heading', {
        name: /^Workouts · 3 · 1h 30m · \d+ kcal$/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/30 min · Moderate/).map((row) => row.textContent)
    ).toEqual([
      '07:10 · 30 min · Moderate',
      '18:30 · 30 min · Moderate',
      '30 min · Moderate',
      '30 min · Moderate', // the cardio session
    ]);
    // One session's row already says how long it was.
    expect(screen.getByRole('heading', { name: 'Cardio · 1' })).toBeVisible();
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

  describe('energy balance link', () => {
    const at = (overrides = {}) =>
      ({
        '2026-03-10': {
          date: '2026-03-10',
          tdee: 2400,
          intake: 2100,
          deficit: 300,
          ...overrides,
        },
      }) as unknown as DailySnapshots;
    const getLink = () =>
      screen.queryByRole('button', { name: /^Energy balance/ });

    it('shows only for a day the Ledger has, and opens it', async () => {
      const user = userEvent.setup();
      const onOpenDayLedger = vi.fn();
      const { unmount } = renderModal();
      expect(getLink()).toBeNull();
      unmount();

      renderModal({ dailySnapshots: at(), onOpenDayLedger });
      expect(getLink()).toHaveTextContent('2,100 eaten · 2,400 burned-300');
      expect(screen.getByText('-300')).toHaveClass('text-accent-red');
      await user.click(getLink()!);
      expect(onOpenDayLedger).toHaveBeenCalledWith('2026-03-10');
    });

    it('shows no figure without food, or for today', () => {
      const { unmount } = renderModal({
        dailySnapshots: at({ intake: 0, deficit: 2400 }),
      });
      expect(getLink()).toHaveTextContent('No food logged—');
      unmount();

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-03-10T12:00:00'));
      try {
        renderModal({ dailySnapshots: at() });
        expect(getLink()).toHaveTextContent('2,100 eaten · 2,400 burned—');
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
