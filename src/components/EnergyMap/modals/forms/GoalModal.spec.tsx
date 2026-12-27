import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Flame, Snowflake } from 'lucide-react';

import { GoalModal } from './GoalModal';
import { goals as canonicalGoals } from '../../../../constants/goals/goals';
import { DEFAULT_UNIT_PREFERENCES } from '../../../../constants/units/units';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import type { ComponentProps } from 'react';

const GOALS_FIXTURE = {
  bulk: {
    label: 'Lean Bulk',
    desc: '+300 kcal surplus',
    color: 'bg-accent-green',
    icon: Flame,
  },
  cut: {
    label: 'Moderate Cut',
    desc: '-300 kcal deficit',
    color: 'bg-accent-yellow',
    warning: 'Hard to sustain long term.',
    icon: Snowflake,
  },
} as unknown as ComponentProps<typeof GoalModal>['goals'];

const renderModal = (props = {}) =>
  render(
    <GoalModal
      isOpen
      isClosing={false}
      goals={GOALS_FIXTURE}
      tempSelectedGoal={null}
      onSelect={vi.fn()}
      onCancel={vi.fn()}
      onSave={vi.fn()}
      {...props}
    />
  );

/**
 * Goal selection drives the calorie target, so the selection state must be
 * visible (active styling + marker) and every action must be wired.
 */
describe('GoalModal', () => {
  afterEach(() => {
    useEnergyMapStore.setState(useEnergyMapStore.getInitialState());
  });

  it('renders a card per goal, including descriptions and warnings', () => {
    renderModal();

    expect(screen.getByText('Select Goal')).toBeInTheDocument();
    expect(screen.getByText('Lean Bulk')).toBeInTheDocument();
    expect(screen.getByText('+300 kcal surplus')).toBeInTheDocument();
    expect(screen.getByText('Moderate Cut')).toBeInTheDocument();
    expect(screen.getByText('Hard to sustain long term.')).toBeInTheDocument();
  });

  it('falls back to the canonical goals when none are supplied', () => {
    // The orchestrator normally passes resolved goals, but the modal must stay
    // usable standalone (e.g. nested inside PhaseCreationModal).
    renderModal({ goals: undefined });

    expect(screen.getByText('Maintenance')).toBeInTheDocument();
    expect(screen.getByText('Aggressive Bulk')).toBeInTheDocument();
  });

  it('highlights only the staged goal', () => {
    renderModal({ tempSelectedGoal: 'cut' });

    const active = screen.getByRole('button', { name: /Moderate Cut/ });
    const inactive = screen.getByRole('button', { name: /Lean Bulk/ });

    expect(active).toHaveClass('bg-accent-yellow', 'border-accent-yellow');
    expect(inactive).not.toHaveClass('bg-accent-green');
    expect(inactive).toHaveClass('bg-surface-highlight');
  });

  it('reports the selected goal key', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    renderModal({ onSelect });

    await user.click(screen.getByRole('button', { name: /Lean Bulk/ }));
    expect(onSelect).toHaveBeenCalledWith('bulk');
  });

  it('wires cancel and save', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onSave = vi.fn();

    renderModal({ onCancel, onSave });

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Close/ }));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('renders nothing while closed', () => {
    renderModal({ isOpen: false });

    expect(screen.queryByText('Select Goal')).not.toBeInTheDocument();
  });

  it('wires the top-right Info button and clickable TDEE pill in kcal and kJ', async () => {
    const user = userEvent.setup();
    const onOpenInfo = vi.fn();
    const onOpenBreakdown = vi.fn();

    const { rerender } = renderModal({
      goals: canonicalGoals,
      currentGoal: 'cutting',
      tempSelectedGoal: 'cutting',
      goalDurationDays: 41,
      tdee: 2450,
      onOpenInfo,
      onOpenBreakdown,
    });

    const tdeeBtn = screen.getByRole('button', {
      name: 'Open calorie breakdown',
    });
    expect(tdeeBtn).toHaveTextContent('TDEE 2,450 kcal');
    await user.click(tdeeBtn);
    expect(onOpenBreakdown).toHaveBeenCalledTimes(1);

    const infoBtn = screen.getByRole('button', { name: 'About goals' });
    await user.click(infoBtn);
    expect(onOpenInfo).toHaveBeenCalledTimes(1);

    useEnergyMapStore.setState((state) => ({
      ...state,
      userData: {
        ...state.userData,
        unitPreferences: {
          ...DEFAULT_UNIT_PREFERENCES,
          energy: 'kJ',
        },
      },
    }));

    rerender(
      <GoalModal
        isOpen
        isClosing={false}
        goals={canonicalGoals}
        tempSelectedGoal="cutting"
        currentGoal="cutting"
        goalDurationDays={41}
        tdee={2450}
        onSelect={vi.fn()}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onOpenInfo={onOpenInfo}
        onOpenBreakdown={onOpenBreakdown}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Open calorie breakdown' })
    ).toHaveTextContent(/TDEE 10,251 kJ/);
  });

  it('shows Current pill and disabled Current Goal CTA until a different goal is staged', () => {
    renderModal({
      goals: canonicalGoals,
      currentGoal: 'cutting',
      tempSelectedGoal: 'cutting',
      goalDurationDays: 41,
      tdee: 2450,
    });

    const currentCard = screen.getByRole('button', { name: /Moderate Cut/ });
    expect(within(currentCard).getByText('Current')).toBeInTheDocument();
    expect(screen.getByText(/Day 42/)).toBeInTheDocument();

    const primaryBtn = screen.getByRole('button', { name: 'Current Goal' });
    expect(primaryBtn).toBeDisabled();
  });

  it('shows inline impact shift (kcal & kJ) and Day N reset warning only when goalDurationDays >= 1', () => {
    const { rerender } = renderModal({
      goals: canonicalGoals,
      currentGoal: 'cutting',
      tempSelectedGoal: 'bulking',
      goalDurationDays: 41,
      tdee: 2450,
    });

    const switchBtn = screen.getByRole('button', { name: 'Switch Goal' });
    expect(switchBtn).toBeEnabled();

    const impactBanner = screen.getByTestId('goal-impact-banner');
    expect(impactBanner).toHaveTextContent('2,150');
    expect(impactBanner).toHaveTextContent('2,750 kcal/day');
    expect(impactBanner).toHaveTextContent('-300');
    expect(impactBanner).toHaveTextContent('+300 kcal');
    expect(impactBanner).toHaveTextContent(
      'Resets your Day 42 counter to Day 1'
    );

    // Day 1 (goalDurationDays === 0): omits counter reset warning
    rerender(
      <GoalModal
        isOpen
        isClosing={false}
        goals={canonicalGoals}
        currentGoal="maintenance"
        tempSelectedGoal="cutting"
        goalDurationDays={0}
        tdee={2450}
        onSelect={vi.fn()}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />
    );

    expect(
      screen.queryByText(/Resets your Day \d+ counter to Day 1/)
    ).toBeNull();
    expect(screen.getByTestId('goal-impact-banner')).toHaveTextContent(
      '2,150 kcal/day'
    );

    // kJ mode updates the inline impact copy
    useEnergyMapStore.setState((state) => ({
      ...state,
      userData: {
        ...state.userData,
        unitPreferences: {
          ...DEFAULT_UNIT_PREFERENCES,
          energy: 'kJ',
        },
      },
    }));

    rerender(
      <GoalModal
        isOpen
        isClosing={false}
        goals={canonicalGoals}
        currentGoal="maintenance"
        tempSelectedGoal="cutting"
        goalDurationDays={0}
        tdee={2450}
        onSelect={vi.fn()}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />
    );

    expect(screen.getByTestId('goal-impact-banner')).toHaveTextContent(
      /8,996 kJ\/day/
    );
  });
});
