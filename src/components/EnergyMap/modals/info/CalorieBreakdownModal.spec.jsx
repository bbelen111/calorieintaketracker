import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CalorieBreakdownModal } from './CalorieBreakdownModal';
import { getTodayDateKey } from '../../../../utils/data/dateKeys';

const GOALS_FIXTURE = {
  cutting: {
    label: 'Cutting',
    desc: '-500 kcal deficit',
    color: 'bg-accent-yellow',
  },
};

// Minimal breakdown shaped like `calculateCalorieBreakdown` output.
const BREAKDOWN_FIXTURE = {
  total: 2631,
  baselineTotal: 2631,
  bmr: 1780,
  bmrDetails: { method: 'mifflin-st-jeor' },
  baseActivity: 391,
  activityMultiplier: 0.22,
  rawActivityMultiplier: 0.22,
  effectiveActivityMultiplier: 0.12,
  tefOffsetApplied: 0.1,
  tefMode: 'target',
  smartTefCalories: 264,
  smartTefDetails: { source: 'target-macros' },
  epocEnabled: false,
  epocCalories: 0,
  trainingEpoc: 0,
  cardioEpoc: 0,
  epocFromTodaySessions: 0,
  epocCarryInCalories: 0,
  adaptiveThermogenesisMode: 'off',
  adaptiveThermogenesisCorrection: 0,
  adaptiveThermogenesis: null,
  estimatedSteps: 8000,
  stepCalories: 196,
  stepDetails: { estimatedSteps: 8000 },
  trainingBurn: 0,
  cardioBurn: 0,
  trainingDuration: 0,
  trainingCaloriesPerHour: 0,
  cardioDetails: [],
};

const renderModal = (props = {}) =>
  render(
    <CalorieBreakdownModal
      isOpen
      isClosing={false}
      stepRange={8000}
      selectedDay="rest"
      selectedGoal="cutting"
      goals={GOALS_FIXTURE}
      breakdown={BREAKDOWN_FIXTURE}
      targetCalories={2131}
      difference={-500}
      onClose={vi.fn()}
      {...props}
    />
  );

describe('CalorieBreakdownModal', () => {
  it('renders the breakdown and total TDEE', () => {
    renderModal();

    expect(screen.getByText('Calorie Breakdown')).toBeInTheDocument();
    expect(screen.getByText('Total TDEE')).toBeInTheDocument();
    expect(screen.getByText(/2,631 kcal/)).toBeInTheDocument();
  });

  it('shows a date chip only when the breakdown is for a past day', () => {
    renderModal({ dateKey: '2020-01-01' });

    expect(screen.getByText(/2020/)).toBeInTheDocument();
  });

  it('hides the date chip for today and when no date is supplied', () => {
    const today = getTodayDateKey();

    const { unmount } = renderModal({ dateKey: today });
    expect(screen.queryByText(new RegExp(today.slice(0, 4)))).toBeNull();
    unmount();

    renderModal({ dateKey: null });
    expect(screen.queryByText(/2020/)).toBeNull();
  });

  it('renders nothing while closed', () => {
    renderModal({ isOpen: false });

    expect(screen.queryByText('Calorie Breakdown')).toBeNull();
  });

  it('clarifies that NEAT excludes steps and walking is counted separately', () => {
    renderModal();

    expect(screen.getByText(/NEAT \(excl\. steps, ~12%\)/)).toBeInTheDocument();
    expect(
      screen.getByText(/Non-exercise daily movement excluding steps/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Walking and steps are counted separately below/i)
    ).toBeInTheDocument();
  });

  it('toggles breakdown dropdowns cleanly with aria-expanded and aria-hidden sync', async () => {
    const user = userEvent.setup();
    renderModal();

    const bmrButton = screen.getByRole('button', { name: /BMR/i });
    const neatButton = screen.getByRole('button', { name: /NEAT/i });

    expect(bmrButton).toHaveAttribute('aria-expanded', 'false');
    expect(neatButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(bmrButton);
    expect(bmrButton).toHaveAttribute('aria-expanded', 'true');
    expect(neatButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(neatButton);
    expect(bmrButton).toHaveAttribute('aria-expanded', 'false');
    expect(neatButton).toHaveAttribute('aria-expanded', 'true');

    await user.click(neatButton);
    expect(neatButton).toHaveAttribute('aria-expanded', 'false');
  });

  it('displays net step burn, Step length, synced distance, and floors breakdown', async () => {
    const user = userEvent.setup();
    renderModal({
      breakdown: {
        ...BREAKDOWN_FIXTURE,
        estimatedSteps: 10000,
        stepCalories: 288,
        stepDetails: {
          estimatedSteps: 10000,
          weightKg: 75,
          stepLengthMeters: 0.65,
          stepLengthSource: 'synced',
          stepPace: 'normal',
          stepPaceLabel: 'Normal',
          distanceSource: 'synced',
          distanceKm: 6.5,
          distanceMiles: 6.5 / 1.609344,
          stepsPerKm: 1538.46,
          stepsPerMile: 2475.9,
          caloriesPerKm: 39.75,
          caloriesPerMile: 63.97,
          walkingCalories: 258.4,
          flightsClimbed: 17,
          elevationCalories: 29.3,
          calories: 288,
        },
      },
    });

    await user.click(screen.getByRole('button', { name: /^Steps \(/i }));

    expect(
      screen.getByText(/Net calories burned above resting metabolism/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Synced distance: 6\.50 km/)).toBeInTheDocument();
    expect(screen.getByText(/Floors: 17 floors/)).toBeInTheDocument();
    expect(
      screen.getByText(/Step length: 0\.65 m \(from distance\)/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Stride length/i)).toBeNull();
  });

  it('opens NEAT, Steps, Training, and Cardio info modals from their Learn more buttons', async () => {
    const user = userEvent.setup();
    const onOpenNeatInfo = vi.fn();
    const onOpenStepsInfo = vi.fn();
    const onOpenTrainingInfo = vi.fn();
    const onOpenCardioInfo = vi.fn();

    renderModal({
      onOpenNeatInfo,
      onOpenStepsInfo,
      onOpenTrainingInfo,
      onOpenCardioInfo,
    });

    const sections = [
      [/^NEAT \(/i, onOpenNeatInfo],
      [/^Steps \(/i, onOpenStepsInfo],
      [/^Training/i, onOpenTrainingInfo],
      [/^Cardio/i, onOpenCardioInfo],
    ];

    for (const [buttonName, handler] of sections) {
      const toggle = screen.getByRole('button', { name: buttonName });
      await user.click(toggle);
      const container = toggle.closest('div');
      const learnMore = container.querySelector('button:not([aria-expanded])');
      expect(learnMore).not.toBeNull();
      await user.click(learnMore);
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it('clarifies net vs original steps in the Steps row when cardio overlap deducts steps', () => {
    const { rerender } = renderModal({
      stepRange: 8682,
      breakdown: {
        ...BREAKDOWN_FIXTURE,
        estimatedSteps: 0,
        originalEstimatedSteps: 8682,
        deductedSteps: 8682,
        remainingEstimatedSteps: 0,
        stepCalories: 0,
        stepDetails: {
          estimatedSteps: 0,
          originalEstimatedSteps: 8682,
          deductedSteps: 8682,
          remainingEstimatedSteps: 0,
        },
      },
    });

    expect(
      screen.getByText('Steps (0 net of 8,682 steps)')
    ).toBeInTheDocument();

    rerender(
      <CalorieBreakdownModal
        isOpen
        isClosing={false}
        stepRange={12000}
        selectedDay="training"
        selectedGoal="cutting"
        goals={GOALS_FIXTURE}
        stepSource="calorie_target"
        stepSourceLabel="12k steps"
        breakdown={{
          ...BREAKDOWN_FIXTURE,
          estimatedSteps: 4500,
          originalEstimatedSteps: 12000,
          deductedSteps: 7500,
          remainingEstimatedSteps: 4500,
          stepCalories: 110,
          stepDetails: {
            estimatedSteps: 4500,
            originalEstimatedSteps: 12000,
            deductedSteps: 7500,
            remainingEstimatedSteps: 4500,
          },
        }}
        targetCalories={2131}
        difference={-500}
        onClose={vi.fn()}
      />
    );

    expect(
      screen.getByText('Steps (~4,500 net of 12,000 steps · Est.)')
    ).toBeInTheDocument();
  });
});
