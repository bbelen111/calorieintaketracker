import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StepsHubScreen } from './StepsHubScreen';
import { WorkoutHubScreen } from './WorkoutHubScreen';
import { CardioHubScreen } from './CardioHubScreen';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { HealthConnectStatus } from '../../../constants/health/healthSources';
import {
  getTodayDateKey,
  getWindowDateKeys,
} from '../../../utils/data/dateKeys';

let initialStoreState;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
});

afterEach(() => {
  useEnergyMapStore.setState(initialStoreState, true);
});

describe('StepsHubScreen', () => {
  it('displays today steps, 7d/30d averages, recent history, and opens Tracker/Map/Goal/Info actions', async () => {
    const user = userEvent.setup();
    const today = getTodayDateKey();
    const windowKeys = getWindowDateKeys(today, 3);
    const stepEntries = [
      { date: windowKeys[0], steps: 8000 },
      { date: windowKeys[1], steps: 12000 },
      { date: today, steps: 10000 },
    ];

    const onOpenStepTracker = vi.fn();
    const onOpenCalorieMap = vi.fn();
    const onOpenStepsInfo = vi.fn();
    const onOpenStepGoalPicker = vi.fn();

    render(
      <StepsHubScreen
        userData={{
          ...initialStoreState.userData,
          weight: 75,
          height: 175,
          gender: 'male',
          stepGoal: 10000,
        }}
        stepEntries={stepEntries}
        stepGoal={10000}
        healthConnectStatus={HealthConnectStatus.UNAVAILABLE}
        onOpenStepTracker={onOpenStepTracker}
        onOpenCalorieMap={onOpenCalorieMap}
        onOpenStepsInfo={onOpenStepsInfo}
        onOpenStepGoalPicker={onOpenStepGoalPicker}
      />
    );

    expect(
      screen.getByRole('heading', { name: 'Steps', level: 2 })
    ).toBeInTheDocument();
    expect(screen.getByText('Goal: 10,000 steps')).toBeInTheDocument();
    expect(screen.getAllByText('10,000').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('7-day avg')).toBeInTheDocument();
    expect(screen.getByText('30-day avg')).toBeInTheDocument();
    const statSplit = screen.getByText('7-day avg').closest('.grid-cols-2');
    expect(statSplit).not.toBeNull();
    expect(
      statSplit.querySelector('.border-l.border-border\\/50')
    ).not.toBeNull();
    expect(statSplit.querySelector('.bg-surface-highlight\\/60')).toBeNull();
    expect(screen.getByText('3 days')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tracker' }));
    expect(onOpenStepTracker).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Calorie Map' }));
    expect(onOpenCalorieMap).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Step Goal' }));
    expect(onOpenStepGoalPicker).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'About step calories' })
    );
    expect(onOpenStepsInfo).toHaveBeenCalledTimes(1);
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

    await user.click(
      screen.getByRole('button', { name: 'Open steps calendar' })
    );
    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(1);

    rerender(
      <WorkoutHubScreen
        userData={initialStoreState.userData}
        trainingSessions={[]}
        trainingTypes={{}}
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
        onOpenActivityCalendar={onOpenActivityCalendar}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Open cardio calendar' })
    );
    expect(onOpenActivityCalendar).toHaveBeenCalledTimes(3);
  });
});
