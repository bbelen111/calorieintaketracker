import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StepsHubScreen } from './StepsHubScreen.tsx';
import { WorkoutHubScreen } from './WorkoutHubScreen.tsx';
import { CardioHubScreen } from './CardioHubScreen.tsx';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { HealthConnectStatus } from '../../../constants/health/healthSources.ts';
import {
  getTodayDateKey,
  getWindowDateKeys,
} from '../../../utils/data/dateKeys.ts';
import type { StepEntry } from '../../../types/measurements.ts';
import type { UserData } from '../../../types/userData.ts';

let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
});

afterEach(() => {
  useEnergyMapStore.setState(initialStoreState, true);
});

describe('StepsHubScreen', () => {
  const USER = {
    weight: 75,
    height: 175,
    age: 30,
    gender: 'male',
    cardioSessions: [],
  } as unknown as UserData;
  const TODAY = getTodayDateKey();
  const WEEK = getWindowDateKeys(TODAY, 7);

  const renderHub = (props = {}) =>
    render(
      <StepsHubScreen
        userData={USER}
        stepEntries={
          [
            { date: WEEK[4], steps: 8000 },
            { date: WEEK[5], steps: 12000 },
            { date: TODAY, steps: 7500 },
          ] as StepEntry[]
        }
        stepGoal={10000}
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        onOpenStepTracker={vi.fn()}
        {...props}
      />
    );
  const count = () => screen.getByTestId('steps-hub-count');

  it('opens on today with goal progress, averages, and its actions', async () => {
    const user = userEvent.setup();
    const handlers = {
      onOpenStepTracker: vi.fn(),
      onOpenCalorieMap: vi.fn(),
      onOpenStepsInfo: vi.fn(),
      onOpenStepGoalPicker: vi.fn(),
      onOpenActivityDay: vi.fn(),
    };
    renderHub(handlers);

    expect(
      screen.getByRole('heading', { name: "Today's Steps", level: 2 })
    ).toBeInTheDocument();
    expect(count()).toHaveTextContent('7,500/ 10,000 steps');
    expect(screen.getByText('75%')).toHaveClass('text-accent-blue');
    expect(
      screen.getByText(/^2,500 to go, about \d+ min of walking \(\+\d+ kcal\)$/)
    ).toBeInTheDocument();
    expect(screen.getAllByText('9,167')).toHaveLength(2);
    expect(screen.getByText('of 3')).toBeInTheDocument();
    expect(screen.queryByTestId('step-deduction-note')).not.toBeInTheDocument();
    expect(screen.queryByText(/\blog/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open Step Tracker' }));
    await user.click(screen.getByRole('button', { name: /^Calorie Map/ }));
    await user.click(screen.getByRole('button', { name: /^Set goal/ }));
    await user.click(
      screen.getByRole('button', { name: 'About step calories' })
    );
    await user.click(screen.getByRole('button', { name: 'Day details' }));
    for (const handler of Object.values(handlers)) {
      expect(handler).toHaveBeenCalledTimes(1);
    }
    expect(handlers.onOpenActivityDay).toHaveBeenCalledWith(TODAY);
  });

  it('switches the reading to a tapped day and keeps the full layout for a missing day', async () => {
    const user = userEvent.setup();
    const onOpenActivityDay = vi.fn();
    renderHub({ onOpenActivityDay });

    const metDay = screen.getByRole('button', { name: /12,000 steps$/ });
    await user.click(metDay);
    expect(metDay).toHaveAttribute('aria-pressed', 'true');
    expect(count()).toHaveTextContent('12,000');
    expect(screen.getByText('Goal reached')).toBeInTheDocument();
    expect(screen.getByText('2,000 over goal')).toBeInTheDocument();
    expect(screen.getByText('120%')).toHaveClass('text-accent-green');
    await user.click(screen.getByRole('button', { name: 'Day details' }));
    expect(onOpenActivityDay).toHaveBeenCalledWith(WEEK[5]);

    await user.click(screen.getByRole('button', { name: /8,000 steps$/ }));
    expect(screen.getByText('2,000 short of goal')).toBeInTheDocument();

    await user.click(
      screen.getAllByRole('button', { name: /no steps recorded$/ })[0]
    );
    expect(count()).toHaveTextContent(/^No steps recorded$/);
    expect(screen.getByText('Nothing synced')).toBeInTheDocument();
    expect(
      screen.getByText('This day is left out of your averages')
    ).toBeInTheDocument();
    expect(screen.getByTestId('steps-hub-day-stats')).toHaveTextContent(
      '—Step burn—Distance—Floors'
    );
  });

  it('explains steps that a cardio session already covers and leaves them out of the burn', () => {
    const readBurn = () =>
      Number.parseInt(
        screen.getByText('Step burn').previousElementSibling!.textContent,
        10
      );
    const { unmount } = renderHub();
    const grossBurn = readBurn();
    unmount();

    renderHub({
      userData: {
        ...USER,
        cardioSessions: [
          {
            id: 1,
            date: TODAY,
            type: 'treadmill_jog',
            activeDurationSeconds: 1200,
            stepOverlapMode: 'manual',
            manualSteps: 2500,
          },
        ],
      },
    });

    expect(screen.getByTestId('step-deduction-note')).toHaveTextContent(
      /^2,500 steps from .+Already in your cardio burn, so step burn and distance only count the other 5,000\.$/
    );
    expect(count()).toHaveTextContent('7,500');
    expect(readBurn()).toBeLessThan(grossBurn);
  });

  it('closes the cardio note on days without one', async () => {
    const user = userEvent.setup();
    renderHub({
      userData: {
        ...USER,
        cardioSessions: [
          {
            id: 1,
            date: TODAY,
            type: 'treadmill_jog',
            activeDurationSeconds: 1200,
            stepOverlapMode: 'manual',
            manualSteps: 9000,
          },
        ],
      },
    });
    const drawer = () =>
      screen.getByTestId('step-deduction-note').closest('[aria-hidden]');

    expect(screen.getByTestId('step-deduction-note')).toHaveTextContent(
      /^All steps from /
    );
    expect(drawer()).toHaveAttribute('aria-hidden', 'false');
    await user.click(screen.getByRole('button', { name: /12,000 steps$/ }));
    expect(drawer()).toHaveAttribute('aria-hidden', 'true');
    await user.click(screen.getByRole('button', { name: /7,500 steps$/ }));
    expect(drawer()).toHaveAttribute('aria-hidden', 'false');
  });

  it('shows a live zero as zero and refreshes from the sync line', async () => {
    const user = userEvent.setup();
    const onRefreshSteps = vi.fn();
    renderHub({
      stepEntries: [],
      healthConnectStatus: HealthConnectStatus.CONNECTED,
      liveStepData: { stepCount: 0, lastSynced: new Date() },
      onRefreshSteps,
    });

    expect(count()).toHaveTextContent('0/ 10,000 steps');
    expect(screen.getByTestId('steps-hub-live-dot')).toHaveClass(
      'bg-accent-green',
      'animate-pulse'
    );
    await user.click(
      screen.getByRole('button', { name: 'Nothing synced. Refresh steps' })
    );
    expect(onRefreshSteps).toHaveBeenCalledTimes(1);
  });

  it('shows the live green dot only for today when connected and hides it on past days or when offline', async () => {
    const user = userEvent.setup();
    const { rerender } = renderHub({
      healthConnectStatus: HealthConnectStatus.CONNECTED,
      liveStepData: { stepCount: 7500, lastSynced: new Date() },
    });

    expect(screen.getByTestId('steps-hub-live-dot')).toHaveClass(
      'bg-accent-green',
      'animate-pulse'
    );

    await user.click(screen.getByRole('button', { name: /12,000 steps$/ }));
    expect(screen.queryByTestId('steps-hub-live-dot')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /7,500 steps$/ }));
    expect(screen.getByTestId('steps-hub-live-dot')).toBeInTheDocument();

    rerender(
      <StepsHubScreen
        userData={USER}
        stepEntries={[{ date: TODAY, steps: 7500 }] as StepEntry[]}
        stepGoal={10000}
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        onOpenStepTracker={vi.fn()}
      />
    );
    expect(screen.queryByTestId('steps-hub-live-dot')).not.toBeInTheDocument();
  });

  it('shows what the goal takes when today has no steps and sync is unavailable', () => {
    renderHub({ stepEntries: [] });

    expect(count()).toHaveTextContent(/^No steps yet$/);
    expect(
      screen.getByText(/^Your goal is about .+ of walking \(\+\d+ kcal\)$/)
    ).toBeInTheDocument();
    expect(screen.getByTestId('steps-hub-day-stats')).toBeInTheDocument();
  });

  it('offers to connect when sync is off while past days stay readable', async () => {
    const user = userEvent.setup();
    const onConnectHealth = vi.fn();
    const props = {
      stepEntries: [{ date: WEEK[5], steps: 12000 }] as StepEntry[],
      onConnectHealth,
    };
    const { rerender } = renderHub({
      ...props,
      healthConnectStatus: HealthConnectStatus.DISCONNECTED,
    });

    expect(count()).toHaveTextContent(/^No steps yet$/);
    expect(screen.getByText('Step sync is off')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Connect Health' }));
    expect(onConnectHealth).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /12,000 steps$/ }));
    expect(count()).toHaveTextContent('12,000');
    expect(
      screen.queryByRole('button', { name: 'Connect Health' })
    ).not.toBeInTheDocument();

    rerender(
      <StepsHubScreen
        key="not-installed"
        userData={USER}
        stepGoal={10000}
        {...props}
        healthConnectStatus={HealthConnectStatus.NOT_INSTALLED}
      />
    );
    expect(
      screen.getByRole('link', { name: 'Get Health Connect' })
    ).toBeInTheDocument();
  });

  it('opens filtered Activity Calendar from Steps, Workout, and Cardio hubs', async () => {
    const user = userEvent.setup();
    const onOpenActivityCalendar = vi.fn();

    const { rerender } = render(
      <StepsHubScreen
        userData={initialStoreState.userData}
        stepEntries={[]}
        stepGoal={10000}
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        onOpenStepTracker={vi.fn()}
        onOpenActivityCalendar={onOpenActivityCalendar}
      />
    );

    await user.click(screen.getByRole('button', { name: /^Last 30 days/ }));
    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(1);

    rerender(
      <WorkoutHubScreen
        userData={initialStoreState.userData}
        trainingSessions={[]}
        trainingTypes={{}}
        onAddTrainingSession={vi.fn()}
        onOpenActivityCalendar={onOpenActivityCalendar}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open workout calendar' })
    );
    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(2);

    rerender(
      <CardioHubScreen
        userData={initialStoreState.userData}
        cardioSessions={[]}
        cardioTypes={{}}
        onAddCardioSession={vi.fn()}
        onOpenActivityCalendar={onOpenActivityCalendar}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open cardio calendar' })
    );
    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(3);
  });
});
