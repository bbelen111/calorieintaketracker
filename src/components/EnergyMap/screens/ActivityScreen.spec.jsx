import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ActivityScreen } from './ActivityScreen';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { HealthConnectStatus } from '../../../constants/health/healthSources';
import { getTodayDateKey } from '../../../utils/data/dateKeys';

let initialStoreState;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
});

afterEach(() => {
  useEnergyMapStore.setState(initialStoreState, true);
});

const renderActivityScreen = (props = {}) =>
  render(
    <ActivityScreen
      healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
      onOpenStepTracker={vi.fn()}
      onOpenStepsHub={vi.fn()}
      onOpenCalorieMap={vi.fn()}
      onOpenWorkoutHub={vi.fn()}
      onOpenCardioHub={vi.fn()}
      onAddTrainingSession={vi.fn()}
      onAddCardioSession={vi.fn()}
      onOpenActivitySettings={vi.fn()}
      calculateCardioCalories={() => 180}
      {...props}
    />
  );

describe('ActivityScreen', () => {
  it('renders a clean Activity top bar without subtitle and shows all three hero cards in default order', () => {
    const today = getTodayDateKey();
    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        stepEntries: [{ date: today, steps: 6420 }],
        stepGoal: 10000,
      },
      trainingSessions: [],
      trainingCalories: 0,
      cardioSessions: [],
      totalCardioBurn: 0,
    });

    expect(
      screen.getByRole('heading', { name: 'Activity', level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Steps, workouts and cardio')
    ).not.toBeInTheDocument();
    const orderButton = screen.getByRole('button', {
      name: 'Customize Activity order',
    });
    expect(orderButton).toBeInTheDocument();
    expect(orderButton).toHaveClass(
      'rounded-xl',
      'px-3.5',
      'py-2.5',
      'shrink-0'
    );

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual(["Today's Steps", 'Workouts', 'Cardio']);
    expect(screen.getByText('6,420')).toBeInTheDocument();
  });

  it('respects user-configured activityHeroOrder', () => {
    renderActivityScreen({
      userData: {
        ...initialStoreState.userData,
        activityHeroOrder: ['cardio', 'workout', 'steps'],
      },
    });

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings).toEqual(['Cardio', 'Workouts', "Today's Steps"]);
  });

  it('opens Steps hub from the Steps hero and Calorie Map from its shortcut without opening the hub', async () => {
    const user = userEvent.setup();
    const onOpenCalorieMap = vi.fn();
    const onOpenStepsHub = vi.fn();
    const onOpenStepTracker = vi.fn();

    renderActivityScreen({
      onOpenCalorieMap,
      onOpenStepsHub,
      onOpenStepTracker,
    });

    await user.click(screen.getByRole('button', { name: 'Open Calorie Map' }));
    expect(onOpenCalorieMap).toHaveBeenCalledTimes(1);
    expect(onOpenStepsHub).not.toHaveBeenCalled();

    const stepsCard = screen
      .getByRole('heading', { name: "Today's Steps" })
      .closest('[role="button"]');
    await user.click(stepsCard);
    expect(onOpenStepsHub).toHaveBeenCalledTimes(1);
    expect(onOpenStepTracker).not.toHaveBeenCalled();
  });

  it('fires quick Log buttons without opening the hubs and opens hubs on hero tap', async () => {
    const user = userEvent.setup();
    const onOpenWorkoutHub = vi.fn();
    const onOpenCardioHub = vi.fn();
    const onAddTrainingSession = vi.fn();
    const onAddCardioSession = vi.fn();

    renderActivityScreen({
      onOpenWorkoutHub,
      onOpenCardioHub,
      onAddTrainingSession,
      onAddCardioSession,
    });

    await user.click(screen.getByRole('button', { name: 'Log workout' }));
    expect(onAddTrainingSession).toHaveBeenCalledTimes(1);
    expect(onOpenWorkoutHub).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Log cardio' }));
    expect(onAddCardioSession).toHaveBeenCalledTimes(1);
    expect(onOpenCardioHub).not.toHaveBeenCalled();

    const workoutCard = screen
      .getByRole('heading', { name: 'Workouts' })
      .closest('[role="button"]');
    await user.click(workoutCard);
    expect(onOpenWorkoutHub).toHaveBeenCalledTimes(1);

    const cardioCard = screen
      .getByRole('heading', { name: 'Cardio' })
      .closest('[role="button"]');
    await user.click(cardioCard);
    expect(onOpenCardioHub).toHaveBeenCalledTimes(1);
  });

  it('keeps the persistent Activity header and swaps the Order button for Back when a hub is active', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();

    renderActivityScreen({
      activeHub: 'workout',
      onBack,
      hubContent: <div>Mock Hub Content</div>,
    });

    expect(
      screen.getByRole('heading', { name: 'Activity', level: 1 })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Customize Activity order' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Mock Hub Content')).toBeInTheDocument();

    const backButton = screen.getByRole('button', { name: 'Back to Activity' });
    expect(backButton).toHaveClass(
      'rounded-xl',
      'px-3.5',
      'py-2.5',
      'shrink-0'
    );
    await user.click(backButton);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
