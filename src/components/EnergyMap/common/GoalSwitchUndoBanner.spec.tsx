import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goals as fullGoals } from '../../../constants/goals/goals';
import {
  setMotionMode,
  resetMotionMode,
} from '../../../utils/visuals/motionPreference';
import {
  GOAL_SWITCH_UNDO_DURATION_MS,
  type GoalSwitchUndo,
  GoalSwitchUndoBanner,
} from './GoalSwitchUndoBanner';

const BASE_UNDO_STATE = {
  id: 'goal-undo-1',
  previousGoal: 'cutting',
  previousGoalChangedAt: 1_700_000_000_000,
  previousDurationDays: 41,
  nextGoal: 'bulking',
} as GoalSwitchUndo;

describe('GoalSwitchUndoBanner', () => {
  beforeEach(() => {
    resetMotionMode();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetMotionMode();
  });

  it('renders nothing when undoState is null', () => {
    render(
      <GoalSwitchUndoBanner
        undoState={null}
        goals={fullGoals}
        onUndo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(
      screen.queryByRole('region', { name: 'Goal switch undo' })
    ).toBeNull();
  });

  it('renders switched goal, Day N restoration copy, and wires Undo and Dismiss', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();
    const onDismiss = vi.fn();

    render(
      <GoalSwitchUndoBanner
        undoState={BASE_UNDO_STATE}
        goals={fullGoals}
        onUndo={onUndo}
        onDismiss={onDismiss}
      />
    );

    expect(screen.getByText('Switched to Lean Bulk')).toBeInTheDocument();
    expect(
      screen.getByText('Undo to restore Moderate Cut · Day 42')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole('button', { name: 'Dismiss goal switch undo' })
    );
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('omits Day N from restore subtitle when previousDurationDays is 0', () => {
    render(
      <GoalSwitchUndoBanner
        undoState={{
          ...BASE_UNDO_STATE,
          previousGoal: 'maintenance',
          previousDurationDays: 0,
        }}
        goals={fullGoals}
        onUndo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.getByText('Undo to restore Maintenance')).toBeInTheDocument();
    expect(screen.queryByText(/Day \d+/)).toBeNull();
  });

  it('auto-dismisses after the undo window and pauses while hovered or focused', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();

    render(
      <GoalSwitchUndoBanner
        undoState={BASE_UNDO_STATE}
        goals={fullGoals}
        onUndo={vi.fn()}
        onDismiss={onDismiss}
      />
    );

    const region = screen.getByRole('region', { name: 'Goal switch undo' });
    expect(region).toHaveClass('backdrop-blur-2xl', 'backdrop-saturate-150');
    const progressBar = screen.getByTestId('goal-switch-undo-progress');
    expect(progressBar).toHaveStyle({ animationPlayState: 'running' });

    fireEvent.mouseEnter(region);
    expect(progressBar).toHaveStyle({ animationPlayState: 'paused' });

    act(() => {
      vi.advanceTimersByTime(GOAL_SWITCH_UNDO_DURATION_MS + 1000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.mouseLeave(region);
    expect(progressBar).toHaveStyle({ animationPlayState: 'running' });

    act(() => {
      vi.advanceTimersByTime(GOAL_SWITCH_UNDO_DURATION_MS);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('hides the countdown progress bar when motion mode is off', () => {
    setMotionMode('off');

    render(
      <GoalSwitchUndoBanner
        undoState={BASE_UNDO_STATE}
        goals={fullGoals}
        onUndo={vi.fn()}
        onDismiss={vi.fn()}
      />
    );

    expect(screen.queryByTestId('goal-switch-undo-progress')).toBeNull();
  });
});
