import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CalorieMapModal } from './CalorieMapModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { DEFAULT_STEP_RANGES } from '../../../../utils/calculations/steps';
import type { UserData } from '../../../../types/userData.ts';

const BASE_USER_DATA = {
  weight: 75,
  height: 175,
  age: 30,
  gender: 'male',
  stepGoal: 10000,
  stepRanges: DEFAULT_STEP_RANGES,
  stepEntries: [],
  cardioSessions: [],
  trainingSessions: [],
  unitPreferences: {
    energy: 'kcal',
    bodyWeight: 'kg',
    height: 'cm',
    distance: 'km',
    foodWeight: 'g',
  },
} as unknown as UserData;

let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
  useEnergyMapStore.setState({
    ...initialStoreState,
    stepGoal: BASE_USER_DATA.stepGoal,
    stepEntries: [],
    userData: {
      ...initialStoreState.userData,
      ...BASE_USER_DATA,
    },
  });
});

afterEach(() => {
  useEnergyMapStore.setState(initialStoreState, true);
});

const renderModal = (props = {}) =>
  render(
    <CalorieMapModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      selectedGoal="cutting"
      selectedDay="training"
      activeStepRange="10k"
      onOpenCalorieTargetModal={vi.fn()}
      onManageStepRanges={vi.fn()}
      onOpenBreakdown={vi.fn()}
      isSelectedRange={() => false}
      {...props}
    />
  );

describe('CalorieMapModal', () => {
  it('calls onClose when the Back button is pressed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ onClose });

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('never renders the Today Steps card and keeps Step Estimator in the hero slot', () => {
    renderModal({ stepRanges: ['10k'] });

    expect(screen.queryByText("Today's Steps")).not.toBeInTheDocument();
    const estimators = screen.getAllByRole('region', {
      name: 'Step Estimator',
    });
    expect(estimators).toHaveLength(1);
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByText(/\bcal\b/i)).not.toBeInTheDocument();
  });

  it('keeps the hero card and Quick Estimates cards outside an enclosing card', () => {
    renderModal({ stepRanges: ['10k'] });

    const estimator = screen.getByRole('region', { name: 'Step Estimator' });
    const quickEstimates = screen.getByRole('region', {
      name: 'Quick Estimates',
    });

    // Both surfaces sit directly in the scrollable body: no card-in-card wrapper.
    expect(estimator.parentElement).toBe(quickEstimates.parentElement);
    expect(quickEstimates).not.toHaveClass('bg-surface');
  });

  it('summarises the goal and day in a compact card and keeps the header bare', () => {
    renderModal({
      stepRanges: ['10k'],
      selectedGoal: 'cutting',
      selectedDay: 'rest',
    });

    const summaryLine = screen.getByText('-300 kcal deficit · 10k steps');
    expect(
      within(summaryLine.closest('div')!).getByText('Moderate Cut')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Rest Day').length).toBeGreaterThan(0);

    // The goal/day line no longer lives under the header title.
    expect(
      screen.getByRole('heading', { name: 'Calorie Map' })
    ).toHaveTextContent(/^Calorie Map$/);
  });

  it('keeps Step Estimator as the only hero card when live step data is available', () => {
    const liveStepData = {
      stepCount: 9200,
      flightsClimbed: 12,
      targetCalories: 2350,
      breakdown: { total: 2650 },
      difference: -300,
      lastSynced: new Date(),
      tefContext: { mode: 'target' },
    };

    renderModal({
      stepRanges: ['10k'],
      liveStepData,
    });

    expect(screen.queryByText("Today's Steps")).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('region', { name: 'Step Estimator' })
    ).toHaveLength(1);
    expect(screen.getByText(/9,200 live steps/)).toBeInTheDocument();
  });

  it('renders an actionable empty state when 0 step ranges exist and restores defaults', async () => {
    const user = userEvent.setup();
    const onManageStepRanges = vi.fn();

    useEnergyMapStore.setState((state) => ({
      ...state,
      userData: { ...state.userData, stepRanges: [] },
    }));

    renderModal({ stepRanges: [], onManageStepRanges });

    expect(screen.getByText('No step ranges configured')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Manage ranges/i }));
    expect(onManageStepRanges).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Restore defaults/i }));
    expect(useEnergyMapStore.getState().userData.stepRanges).toEqual(
      DEFAULT_STEP_RANGES
    );
  });

  it('renders a featured full-width readout for 1 step range with Active target pill and kcal units', async () => {
    const user = userEvent.setup();
    const onOpenBreakdown = vi.fn();

    renderModal({
      stepRanges: ['10k'],
      activeStepRange: '10k',
      onOpenBreakdown,
    });

    expect(screen.getByText('Active target')).toBeInTheDocument();
    expect(screen.getByText('Breakdown')).toBeInTheDocument();
    const addRangeButton = screen.getByRole('button', {
      name: /Add step range or load a preset/i,
    });
    expect(addRangeButton).toBeInTheDocument();
    expect(addRangeButton).toHaveTextContent('');

    const breakdownButton = screen.getByRole('button', {
      name: 'View calorie breakdown for 10k steps',
    });
    expect(within(breakdownButton).getByText('Target')).toBeInTheDocument();

    await user.click(breakdownButton);
    expect(onOpenBreakdown).toHaveBeenCalledWith('10k');
  });

  it('renders full-width horizontal rows for 2–3 step ranges without grid orphan gaps', () => {
    renderModal({
      stepRanges: ['8k', '10k', '12k'],
      activeStepRange: '10k',
    });

    const rowButtons = ['8k', '10k', '12k'].map((steps) =>
      screen.getByRole('button', {
        name: `View calorie breakdown for ${steps} steps`,
      })
    );
    rowButtons.forEach((button) => {
      expect(button).toBeInTheDocument();
      const targetLabel = within(button).getByText('Target');
      expect(targetLabel).toBeInTheDocument();
      expect(targetLabel.previousElementSibling).toHaveTextContent(/kcal$/);
    });
    const addRangeButton = screen.getByRole('button', {
      name: /Add step range or load a preset/i,
    });
    expect(addRangeButton).toBeInTheDocument();
    expect(addRangeButton).toHaveTextContent('');
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(document.querySelector('.md\\:grid-cols-4')).toBeNull();
  });

  it('uses the dense tile grid when 4 or more step ranges exist', () => {
    renderModal({
      stepRanges: ['8k', '10k', '12k', '14k'],
      activeStepRange: '10k',
    });

    expect(document.querySelector('.md\\:grid-cols-4')).not.toBeNull();
    ['8k', '10k', '12k', '14k'].forEach((steps) => {
      const tileButton = screen.getByRole('button', {
        name: `View calorie breakdown for ${steps} steps`,
      });
      const targetLabel = within(tileButton).getByText('Target');
      expect(targetLabel).toHaveClass('text-xs');
      expect(targetLabel.parentElement).toHaveClass(
        'bg-primary',
        'rounded-2xl',
        'py-4'
      );
      const valueLine = targetLabel.previousElementSibling;
      expect(valueLine).toHaveClass('text-2xl');
      expect(valueLine).toHaveTextContent(/[\d,]+kcal$/);
      const unitSpan = within(valueLine as HTMLElement).getByText('kcal');
      expect(unitSpan).toHaveClass('text-sm');
    });
  });

  it('supports swipe-safe Step Estimator ±1k steppers, wheel picker, breakdown trigger, and Save range', async () => {
    const user = userEvent.setup();
    const onOpenBreakdown = vi.fn();

    useEnergyMapStore.setState((state) => ({
      ...state,
      userData: { ...state.userData, stepRanges: ['10k'] },
    }));

    renderModal({
      stepRanges: ['10k'],
      onOpenBreakdown,
    });

    const estimator = screen.getByRole('region', { name: 'Step Estimator' });

    // No slider or preset strip
    expect(within(estimator).queryByRole('slider')).not.toBeInTheDocument();
    expect(
      within(estimator).queryByRole('group', { name: 'Quick step presets' })
    ).not.toBeInTheDocument();

    // Starts at 10k (already saved)
    expect(within(estimator).getByText('Saved 10k')).toBeInTheDocument();

    // Nudge +1k to 11,000 and save 11k into store
    await user.click(
      within(estimator).getByRole('button', {
        name: 'Increase estimated steps',
      })
    );

    const saveBtn = await within(estimator).findByRole('button', {
      name: /Save 11k/i,
    });
    await user.click(saveBtn);
    expect(useEnergyMapStore.getState().userData.stepRanges).toContain('11k');

    // Open breakdown at 11,000
    await user.click(
      within(estimator).getByRole('button', {
        name: /View calorie breakdown for 11,000 estimated steps/i,
      })
    );
    expect(onOpenBreakdown).toHaveBeenCalledWith(
      expect.objectContaining({ steps: 11000 })
    );

    // Open vertical wheel picker
    await user.click(
      within(estimator).getByRole('button', {
        name: /Choose estimated steps, currently 11,000/i,
      })
    );
    expect(screen.getByText('Estimated Steps')).toBeInTheDocument();
  });

  it('does not render Target Comparison inside CalorieMapModal', () => {
    renderModal({
      stepRanges: ['10k'],
      selectedGoal: 'cutting',
      selectedDay: 'training',
    });

    expect(
      screen.queryByRole('region', { name: 'Target Comparison' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: 'Calorie targets across goals' })
    ).not.toBeInTheDocument();
  });

  it('opens Calorie Target and Step Ranges from the segmented header action pill', async () => {
    const user = userEvent.setup();
    const onOpenCalorieTargetModal = vi.fn();
    const onManageStepRanges = vi.fn();

    renderModal({ onOpenCalorieTargetModal, onManageStepRanges });

    const group = screen.getByRole('group', { name: 'Calorie map actions' });
    const targetButton = within(group).getByRole('button', {
      name: 'Calorie Target',
    });
    const rangesButton = within(group).getByRole('button', {
      name: 'Manage Step Ranges',
    });

    expect([...group.querySelectorAll('button')]).toEqual([
      targetButton,
      rangesButton,
    ]);

    await user.click(targetButton);
    expect(onOpenCalorieTargetModal).toHaveBeenCalledTimes(1);
    expect(onManageStepRanges).not.toHaveBeenCalled();

    await user.click(rangesButton);
    expect(onManageStepRanges).toHaveBeenCalledTimes(1);
    expect(onOpenCalorieTargetModal).toHaveBeenCalledTimes(1);
  });

  it('shows Custom TDEE Modifier pill in Calorie Map summary card when active', () => {
    useEnergyMapStore.setState((state) => ({
      ...state,
      userData: {
        ...state.userData,
        customTdeeModifierEnabled: true,
        customTdeeModifierPercent: -3,
      },
    }));

    renderModal();
    expect(screen.getByText('-3% TDEE')).toBeInTheDocument();
  });
});
