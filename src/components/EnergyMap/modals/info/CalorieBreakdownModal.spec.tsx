import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CalorieBreakdownModal } from './CalorieBreakdownModal.tsx';
import { GOAL_KEYS } from '../../../../constants/goals/goalDefinitions.ts';
import { goals as fullGoals } from '../../../../constants/goals/goals.ts';
import { DEFAULT_UNIT_PREFERENCES } from '../../../../constants/units/units.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { getTodayDateKey } from '../../../../utils/data/dateKeys.ts';
import { getDefaultEnergyMapData } from '../../../../utils/data/storage.ts';
import type { ComponentProps } from 'react';
import type { EnergyMapState } from '../../../../store/useEnergyMapStore.ts';
import type { DateKey } from '../../../../types/primitives.ts';

type ModalProps = ComponentProps<typeof CalorieBreakdownModal>;

const GOALS_FIXTURE = {
  cutting: {
    label: 'Cutting',
    desc: '-500 kcal deficit',
    color: 'bg-accent-yellow',
  },
} as unknown as ModalProps['goals'];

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
} as unknown as ModalProps['breakdown'];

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

  it('shows a formatted past date chip and hides Today on historical days', () => {
    renderModal({ dateKey: '2020-01-01', isToday: true });

    const chip = screen.getByText(/2020/);
    expect(chip).toBeInTheDocument();
    expect(chip).toHaveClass('rounded-full');
    expect(screen.queryByText('Today')).toBeNull();
  });

  it('shows a Today chip and keeps Compare Goals when viewing today', () => {
    const today = getTodayDateKey();

    const { unmount } = renderModal({ dateKey: today });
    const todayChip = screen.getByText('Today');
    expect(todayChip).toBeInTheDocument();
    expect(todayChip).toHaveClass('rounded-full');
    expect(screen.queryByText(new RegExp(today.slice(0, 4)))).toBeNull();
    expect(
      screen.getByRole('group', { name: 'Calorie breakdown view' })
    ).toBeInTheDocument();
    unmount();

    const todayFlag = renderModal({ dateKey: null, isToday: true });
    expect(screen.getByText('Today')).toHaveClass('rounded-full');
    expect(
      screen.getByRole('group', { name: 'Calorie breakdown view' })
    ).toBeInTheDocument();
    todayFlag.unmount();

    renderModal({ dateKey: null });
    expect(screen.queryByText('Today')).toBeNull();
    expect(screen.queryByText(/2020/)).toBeNull();
  });

  it('labels estimated steps across header, Compare Goals, Steps row, and explanation note', async () => {
    const user = userEvent.setup();

    const targetRender = renderModal({
      stepRange: '12k',
      stepSource: 'calorie_target',
      stepSourceLabel: '12k steps',
    });
    expect(
      screen.getByText('12k steps (est.) • Rest day • Cutting')
    ).toBeInTheDocument();
    expect(screen.getByText('Steps (~8,000 steps · Est.)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Steps \(/i }));
    expect(
      screen.getByText('Estimated from active Calorie Target (12k steps).')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Compare Goals' }));
    expect(
      screen.getByText(
        /Targets at 12k steps \(est\.\) · Rest day\. Tap a goal for weekly rate\./
      )
    ).toBeInTheDocument();
    targetRender.unmount();

    const estimateRender = renderModal({
      stepRange: 11000,
      stepSource: 'estimate',
      stepSourceLabel: 'Step Estimator',
    });
    expect(
      screen.getByText('11,000 steps (est.) • Rest day • Cutting')
    ).toBeInTheDocument();
    expect(screen.getByText('Steps (~8,000 steps · Est.)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Steps \(/i }));
    expect(
      screen.getByText('Estimated steps (Step Estimator) — not tracked steps.')
    ).toBeInTheDocument();
    estimateRender.unmount();

    renderModal({ stepSource: 'tracked' });
    expect(
      screen.getByText('8,000 steps • Rest day • Cutting')
    ).toBeInTheDocument();
    expect(screen.getByText('Steps (~8,000 steps)')).toBeInTheDocument();
    expect(screen.queryByText(/\(est\.\)|· Est\./)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Steps \(/i }));
    expect(
      screen.queryByText(/Estimated (from active Calorie Target|steps)/i)
    ).toBeNull();
  });

  it('renders nothing while closed', () => {
    renderModal({ isOpen: false });

    expect(screen.queryByText('Calorie Breakdown')).toBeNull();
  });

  it.each([
    [12, 'Goal history used: 12 days'],
    [1, 'Goal history used: 1 day'],
  ])('says how much goal history Staged mode read (%i)', (windowDays, text) => {
    renderModal({
      breakdown: {
        ...BREAKDOWN_FIXTURE,
        adaptiveThermogenesisMode: 'crude',
        adaptiveThermogenesisCorrection: -50,
        adaptiveThermogenesis: {
          mode: 'crude',
          correction: -50,
          details: { goalType: 'cut', windowDays },
        },
      },
    });

    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/Goal duration/)).not.toBeInTheDocument();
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
      const learnMore = container!.querySelector('button:not([aria-expanded])');
      expect(learnMore).not.toBeNull();
      await user.click(learnMore!);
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
        breakdown={
          {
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
          } as unknown as ModalProps['breakdown']
        }
        targetCalories={2131}
        difference={-500}
        onClose={vi.fn()}
      />
    );

    expect(
      screen.getByText('Steps (~4,500 net of 12,000 steps · Est.)')
    ).toBeInTheDocument();
  });

  describe('Target Comparison tab', () => {
    let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

    beforeEach(() => {
      initialStoreState = useEnergyMapStore.getState();
      const baseUserData = getDefaultEnergyMapData();
      useEnergyMapStore.setState({
        ...initialStoreState,
        bmr: 1740,
        isGoalSetByPhase: false,
        selectedGoal: 'cutting',
        userData: {
          ...initialStoreState.userData,
          ...baseUserData,
          weight: 75,
          height: 175,
          age: 30,
          gender: 'male',
          smartTefEnabled: true,
          selectedGoal: 'cutting',
          unitPreferences: DEFAULT_UNIT_PREFERENCES,
        },
      });
    });

    afterEach(() => {
      useEnergyMapStore.setState(initialStoreState, true);
    });

    it('defaults to Breakdown and switches to Compare Goals with exact per-goal calculations and expandable rows', async () => {
      const user = userEvent.setup();
      renderModal({
        stepRange: 10000,
        selectedDay: 'training',
        selectedGoal: 'cutting',
        goals: fullGoals,
        tefContext: { mode: 'target' },
      });

      const toggleGroup = screen.getByRole('group', {
        name: 'Calorie breakdown view',
      });
      const breakdownTab = within(toggleGroup).getByRole('button', {
        name: 'Breakdown',
      });
      const compareTab = within(toggleGroup).getByRole('button', {
        name: 'Compare Goals',
      });

      expect(breakdownTab).toHaveAttribute('aria-pressed', 'true');
      expect(compareTab).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByText('Total TDEE')).toBeInTheDocument();
      expect(
        screen.queryByRole('region', { name: 'Target Comparison' })
      ).toBeNull();

      await user.click(compareTab);

      expect(breakdownTab).toHaveAttribute('aria-pressed', 'false');
      expect(compareTab).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByText('Total TDEE')).toBeNull();

      const comparison = screen.getByRole('region', {
        name: 'Target Comparison',
      });
      expect(
        within(comparison).getByText(
          /Targets at 10,000 steps · Training day\. Tap a goal for weekly rate\./
        )
      ).toBeInTheDocument();

      const goalsList = within(comparison).getByRole('list', {
        name: 'Calorie targets across goals',
      });
      const items = within(goalsList).getAllByRole('listitem');
      expect(items).toHaveLength(5);

      const expectedLabels = GOAL_KEYS.map((key) => fullGoals[key].label);
      expect(
        items
          .map((item) => item.textContent)
          .map((text, idx) => text.includes(expectedLabels[idx]))
      ).toEqual([true, true, true, true, true]);

      const { calculateTargetForGoal } = useEnergyMapStore.getState();
      const expectedByGoal = GOAL_KEYS.map((key) => ({
        key,
        label: fullGoals[key].label,
        ...calculateTargetForGoal(10000, true, key, {
          tefContext: { mode: 'target' },
        }),
      }));

      expectedByGoal.forEach((entry, idx) => {
        expect(items[idx]).toHaveTextContent(
          `${Math.round(entry.targetCalories).toLocaleString()} kcal`
        );
      });

      expect(within(goalsList).getByText('Current')).toBeInTheDocument();

      const maintenanceRow = within(goalsList).getByRole('button', {
        name: /Maintenance/i,
      });
      await user.click(maintenanceRow);
      expect(maintenanceRow).toHaveAttribute('aria-expanded', 'true');
      await waitFor(() => {
        expect(within(goalsList).getByText('Hold steady')).toBeInTheDocument();
      });

      const currentRow = within(goalsList).getByRole('button', {
        name: /Moderate Cut/i,
      });
      await user.click(currentRow);
      expect(currentRow).toHaveAttribute('aria-expanded', 'true');
      expect(maintenanceRow).toHaveAttribute('aria-expanded', 'false');
      await waitFor(() => {
        expect(within(goalsList).getByText('Active goal')).toBeInTheDocument();
      });
    });

    it('shows the Phase badge and custom delta during an active target-mode phase', async () => {
      const user = userEvent.setup();
      useEnergyMapStore.setState(
        (state) =>
          ({
            ...state,
            isGoalSetByPhase: true,
            selectedGoal: 'aggressive_bulk',
            userData: {
              ...state.userData,
              selectedGoal: 'aggressive_bulk',
              phaseGoalCalorieDelta: 692,
              phaseGoalCalorieDeltaSourcePhaseId: 'phase-1',
            },
          }) as unknown as Partial<EnergyMapState>
      );

      renderModal({
        stepRange: '10k',
        selectedDay: 'training',
        selectedGoal: 'aggressive_bulk',
        goals: fullGoals,
        tefContext: { mode: 'target' },
      });

      await user.click(screen.getByRole('button', { name: 'Compare Goals' }));

      const goalsList = screen.getByRole('list', {
        name: 'Calorie targets across goals',
      });
      expect(within(goalsList).getByText('Phase')).toBeInTheDocument();
      expect(within(goalsList).queryByText('Current')).toBeNull();
      expect(within(goalsList).getByText('+692')).toBeInTheDocument();
      expect(within(goalsList).getByText('+300')).toBeInTheDocument();
      expect(within(goalsList).getByText('-300')).toBeInTheDocument();
      expect(within(goalsList).getByText('-500')).toBeInTheDocument();

      const activeRow = within(goalsList).getByRole('button', {
        name: /Aggressive Bulk/i,
      });
      await user.click(activeRow);
      await waitFor(() => {
        expect(
          within(goalsList).getByText('Active phase goal')
        ).toBeInTheDocument();
      });
    });

    it('hides the view toggle and Target Comparison on historical days', () => {
      renderModal({
        stepRange: 8420,
        dateKey: '2020-01-01',
        goals: fullGoals,
      });

      expect(
        screen.queryByRole('group', { name: 'Calorie breakdown view' })
      ).toBeNull();
      expect(
        screen.queryByRole('region', { name: 'Target Comparison' })
      ).toBeNull();
      expect(screen.getByText('Total TDEE')).toBeInTheDocument();
    });

    it('formats Compare Goals targets, deltas, and weekly rates in kJ and lb', async () => {
      const user = userEvent.setup();
      useEnergyMapStore.setState((state) => ({
        ...state,
        userData: {
          ...state.userData,
          unitPreferences: {
            ...DEFAULT_UNIT_PREFERENCES,
            energy: 'kJ',
            bodyWeight: 'lb',
          },
        },
      }));

      renderModal({
        stepRange: 10000,
        selectedDay: 'rest',
        selectedGoal: 'cutting',
        goals: fullGoals,
      });

      await user.click(screen.getByRole('button', { name: 'Compare Goals' }));

      const goalsList = screen.getByRole('list', {
        name: 'Calorie targets across goals',
      });
      expect(within(goalsList).getAllByText(/[\d,]+\s+kJ$/)).toHaveLength(5);

      const leanBulkRow = within(goalsList).getByRole('button', {
        name: /Lean Bulk/i,
      });
      await user.click(leanBulkRow);
      expect(leanBulkRow).toHaveAttribute('aria-expanded', 'true');
      const leanBulkItem = leanBulkRow.closest('li');
      await waitFor(() => {
        expect(
          within(leanBulkItem!).getByText(/~\+[\d.]+\s*lb\/wk/)
        ).toBeInTheDocument();
        expect(
          within(leanBulkItem!).getByText(/kJ\/day vs current/)
        ).toBeInTheDocument();
      });
    });

    it('resets the active tab to Breakdown when closed and reopened', async () => {
      const user = userEvent.setup();
      const { rerender } = renderModal({
        stepRange: 10000,
        selectedDay: 'rest',
        selectedGoal: 'cutting',
        goals: fullGoals,
      });

      await user.click(screen.getByRole('button', { name: 'Compare Goals' }));
      expect(
        screen.getByRole('region', { name: 'Target Comparison' })
      ).toBeInTheDocument();

      rerender(
        <CalorieBreakdownModal
          isOpen={false}
          isClosing={false}
          stepRange={10000}
          selectedDay="rest"
          selectedGoal="cutting"
          goals={fullGoals}
          breakdown={BREAKDOWN_FIXTURE}
          targetCalories={2131}
          difference={-500}
          onClose={vi.fn()}
        />
      );

      rerender(
        <CalorieBreakdownModal
          isOpen
          isClosing={false}
          stepRange={10000}
          selectedDay="rest"
          selectedGoal="cutting"
          goals={fullGoals}
          breakdown={BREAKDOWN_FIXTURE}
          targetCalories={2131}
          difference={-500}
          onClose={vi.fn()}
        />
      );

      expect(screen.getByRole('button', { name: 'Breakdown' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(screen.getByText('Total TDEE')).toBeInTheDocument();
      expect(
        screen.queryByRole('region', { name: 'Target Comparison' })
      ).toBeNull();
    });

    it('captures resting Breakdown height once and applies minHeight only on Compare Goals', async () => {
      const user = userEvent.setup();
      let mockHeight = 420;
      const heightSpy = vi
        .spyOn(window.HTMLElement.prototype, 'offsetHeight', 'get')
        .mockImplementation(() => mockHeight);

      try {
        renderModal({
          stepRange: 10000,
          selectedDay: 'rest',
          selectedGoal: 'cutting',
          goals: fullGoals,
        });

        const tabBody = screen.getByTestId('breakdown-tab-body');
        // Never sets minHeight on Breakdown so collapsing dropdowns shrink cleanly
        expect(tabBody.style.minHeight).toBe('');

        // Simulate taller height mid-collapse after opening and closing BMR
        await user.click(screen.getByRole('button', { name: /BMR/i }));
        mockHeight = 580;
        await user.click(screen.getByRole('button', { name: /BMR/i }));
        expect(tabBody.style.minHeight).toBe('');

        // Switching to Compare Goals uses the initial 420px floor, not 580px
        await user.click(screen.getByRole('button', { name: 'Compare Goals' }));
        expect(tabBody.style.minHeight).toBe('420px');

        // Switching back to Breakdown clears minHeight
        await user.click(screen.getByRole('button', { name: 'Breakdown' }));
        expect(tabBody.style.minHeight).toBe('');
      } finally {
        heightSpy.mockRestore();
      }
    });

    it('renders Change Goal button in Compare Goals, pre-selecting an expanded non-current goal', async () => {
      const user = userEvent.setup();
      const onOpenGoalModal = vi.fn();

      renderModal({
        stepRange: 10000,
        selectedDay: 'rest',
        selectedGoal: 'cutting',
        goals: fullGoals,
        onOpenGoalModal,
      });

      await user.click(screen.getByRole('button', { name: 'Compare Goals' }));

      const changeBtn = screen.getByRole('button', { name: 'Change Goal' });
      await user.click(changeBtn);
      expect(onOpenGoalModal).toHaveBeenCalledWith(undefined);

      const goalsList = screen.getByRole('list', {
        name: 'Calorie targets across goals',
      });
      await user.click(
        within(goalsList).getByRole('button', { name: /Lean Bulk/i })
      );

      const switchBtn = screen.getByRole('button', {
        name: 'Switch to Lean Bulk',
      });
      await user.click(switchBtn);
      expect(onOpenGoalModal).toHaveBeenLastCalledWith('bulking');

      // Expanding the already-current goal stays on generic "Change Goal"
      await user.click(
        within(goalsList).getByRole('button', { name: /Moderate Cut/i })
      );
      expect(
        screen.getByRole('button', { name: 'Change Goal' })
      ).toBeInTheDocument();
    });

    it('offers to edit or end the phase while one sets the goal', async () => {
      const user = userEvent.setup();
      const onOpenGoalModal = vi.fn();

      useEnergyMapStore.setState((state) => ({
        ...state,
        isGoalSetByPhase: true,
      }));

      renderModal({
        stepRange: 10000,
        selectedDay: 'rest',
        selectedGoal: 'cutting',
        goals: fullGoals,
        onOpenGoalModal,
      });

      await user.click(screen.getByRole('button', { name: 'Compare Goals' }));

      await user.click(
        screen.getByRole('button', { name: 'Edit or end phase' })
      );
      expect(onOpenGoalModal).toHaveBeenCalledWith(undefined);
      expect(screen.queryByRole('button', { name: /Change Goal/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /Switch to/ })).toBeNull();
    });
  });

  it('shows Custom TDEE Modifier row when active and opens info modal on Learn more', async () => {
    const user = userEvent.setup();
    const onOpenCustomTdeeModifierInfo = vi.fn();

    renderModal({
      breakdown: {
        ...BREAKDOWN_FIXTURE,
        unmodifiedBaselineTotal: 2500,
        baselineTotal: 2750,
        total: 2750,
        customTdeeModifierEnabled: true,
        customTdeeModifierPercent: 10,
        customTdeeModifierCalories: 250,
      },
      onOpenCustomTdeeModifierInfo,
    });

    const rowButton = screen.getByRole('button', {
      name: /Custom TDEE Modifier \(\+10%\)/i,
    });
    expect(rowButton).toHaveTextContent('+250 kcal');
    await user.click(rowButton);

    expect(
      screen.getByText(/Unmodified baseline: 2,500 kcal/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Modifier \(\+10%\): \+250 kcal/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Adjusted baseline: 2,750 kcal/i)
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Learn more' }));
    expect(onOpenCustomTdeeModifierInfo).toHaveBeenCalledTimes(1);
  });

  it('hides Custom TDEE Modifier row when disabled or 0%', () => {
    renderModal({
      breakdown: {
        ...BREAKDOWN_FIXTURE,
        customTdeeModifierEnabled: false,
        customTdeeModifierPercent: 0,
        customTdeeModifierCalories: 0,
      },
    });

    expect(
      screen.queryByRole('button', { name: /Custom TDEE Modifier/i })
    ).toBeNull();
  });

  it('renders Change Target button on both tabs, stays enabled during a phase, and hides for historical days', async () => {
    const user = userEvent.setup();
    const onOpenCalorieMap = vi.fn();

    useEnergyMapStore.setState((state) => ({
      ...state,
      isGoalSetByPhase: true,
    }));

    const { rerender } = renderModal({
      stepRange: 10000,
      selectedDay: 'rest',
      selectedGoal: 'cutting',
      goals: fullGoals,
      onOpenCalorieMap,
      stepSource: 'estimate',
      stepSourceLabel: 'Estimate',
    });

    expect(screen.getByText(/Estimate/)).toBeInTheDocument();

    // Visible and clickable on Breakdown tab even during a phase.
    const changeTargetBtn = screen.getByRole('button', {
      name: /Change Target/i,
    });
    await user.click(changeTargetBtn);
    expect(onOpenCalorieMap).toHaveBeenCalledTimes(1);

    // Still visible and clickable on Compare Goals tab during a phase.
    await user.click(screen.getByRole('button', { name: 'Compare Goals' }));
    await user.click(screen.getByRole('button', { name: /Change Target/i }));
    expect(onOpenCalorieMap).toHaveBeenCalledTimes(2);

    // Hidden on historical ledger snapshots (when dateKey is provided).
    rerender(
      <CalorieBreakdownModal
        isOpen
        isClosing={false}
        stepRange={10000}
        selectedDay="rest"
        selectedGoal="cutting"
        goals={fullGoals}
        breakdown={BREAKDOWN_FIXTURE}
        targetCalories={2131}
        difference={-500}
        dateKey={'2026-12-01' as DateKey}
        onOpenCalorieMap={onOpenCalorieMap}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.queryByRole('button', { name: /Change Target/i })
    ).not.toBeInTheDocument();
  });

  it('closes on Escape and backdrop click via ModalShell', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ onClose });

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
