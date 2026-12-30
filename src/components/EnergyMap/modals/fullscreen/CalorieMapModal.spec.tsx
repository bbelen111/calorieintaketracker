import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CalorieMapModal } from './CalorieMapModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { DEFAULT_STEP_RANGES } from '../../../../utils/calculations/steps.ts';
import { describeActiveTargetCue } from '../../../../utils/calculations/calorieTargetPresentation.ts';
import { getToastState, resetToastState } from '../../../../services/toast.ts';
import type { CalorieTargetOption } from '../../../../hooks/useCalorieTargetAndBreakdown.ts';
import type { EatingTargetResolution } from '../../../../utils/calculations/steps.ts';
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
  pinnedCalorieTargets: [],
  unitPreferences: {
    energy: 'kcal',
    bodyWeight: 'kg',
    height: 'cm',
    distance: 'km',
    foodWeight: 'g',
  },
} as unknown as UserData;

const SAMPLE_OPTIONS: CalorieTargetOption[] = [
  {
    id: 'live_steps',
    key: 'live_steps',
    type: 'live_steps',
    label: "Today's Steps",
    badge: 'Live',
    badgeTone: 'live',
    steps: 6420,
    targetCalories: 2292,
    tdee: 2592,
    difference: -300,
  },
  {
    id: 'step_goal',
    key: 'step_goal',
    type: 'step_goal',
    label: 'Daily Step Target',
    steps: 10000,
    targetCalories: 2435,
    tdee: 2735,
    difference: -300,
  },
  {
    id: 'average_steps:7d',
    key: 'average_steps:7d',
    type: 'average_steps',
    windowKey: '7d',
    badge: '7d',
    label: 'Average Steps',
    steps: 9200,
    targetCalories: 2403,
    tdee: 2703,
    difference: -300,
  },
  {
    id: 'average_steps:30d',
    key: 'average_steps:30d',
    type: 'average_steps',
    windowKey: '30d',
    badge: '30d',
    label: 'Average Steps',
    steps: 8600,
    targetCalories: 2379,
    tdee: 2679,
    difference: -300,
  },
  {
    id: 'step_range:8k',
    key: 'step_range:8k',
    type: 'step_range',
    label: 'Step Range',
    steps: '8k',
    targetCalories: 2350,
    tdee: 2650,
    difference: -300,
  },
  {
    id: 'step_range:10k',
    key: 'step_range:10k',
    type: 'step_range',
    label: 'Step Range',
    steps: '10k',
    targetCalories: 2435,
    tdee: 2735,
    difference: -300,
  },
  {
    id: 'step_range:12k',
    key: 'step_range:12k',
    type: 'step_range',
    label: 'Step Range',
    steps: '12k',
    targetCalories: 2515,
    tdee: 2815,
    difference: -300,
  },
];

let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
  useEnergyMapStore.setState({
    ...initialStoreState,
    stepGoal: BASE_USER_DATA.stepGoal,
    stepEntries: [],
    pinnedCalorieTargets: [],
    userData: {
      ...initialStoreState.userData,
      ...BASE_USER_DATA,
    },
  });
});

afterEach(() => {
  useEnergyMapStore.setState(initialStoreState, true);
});

const renderModal = (
  props: Partial<Parameters<typeof CalorieMapModal>[0]> = {}
) =>
  render(
    <CalorieMapModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      selectedGoal="cutting"
      selectedDay="training"
      activeStepRange="10k"
      stepRanges={['8k', '10k', '12k']}
      calorieTargetOptions={SAMPLE_OPTIONS}
      selectedCalorieTargetKey="live_steps"
      healthSyncConnected
      liveStepData={{ stepCount: 6420 }}
      onSelectCalorieTarget={vi.fn()}
      onTogglePinnedCalorieTarget={vi.fn()}
      pinnedCalorieTargets={[]}
      onManageStepRanges={vi.fn()}
      onOpenBreakdown={vi.fn()}
      isSelectedRange={() => false}
      {...props}
    />
  );

describe('CalorieMapModal (Unified Target Hub)', () => {
  it('calls onClose when the Back button is pressed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderModal({ onClose });

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('has Edit Ranges and Info buttons in the header pill and opens CalorieMapInfoModal', async () => {
    const user = userEvent.setup();
    const onManageStepRanges = vi.fn();
    renderModal({ onManageStepRanges });

    expect(
      screen.queryByRole('button', { name: 'Calorie Target' })
    ).not.toBeInTheDocument();
    const editRangesBtn = screen.getByRole('button', { name: /Edit Ranges/i });
    const editRangesLabel = within(editRangesBtn).getByText('Edit Ranges');
    expect(editRangesLabel).not.toHaveClass('hidden');
    await user.click(editRangesBtn);
    expect(onManageStepRanges).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'About Calorie Map' }));
    expect(
      screen.getByRole('heading', { name: 'Calorie Map', level: 3 })
    ).toBeInTheDocument();
    expect(screen.getByText('Target options')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Got it' }));
  });

  it('orders sections Step-Based Targets -> Step Ranges -> Step Estimator with no divider above Step Estimator', () => {
    renderModal();

    const stepBased = screen.getByRole('region', {
      name: 'Step-Based Targets',
    });
    const stepRanges = screen.getByRole('region', { name: 'Step Ranges' });
    const estimator = screen.getByRole('region', { name: 'Step Estimator' });

    // Order in DOM
    expect(
      stepBased.compareDocumentPosition(stepRanges) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      stepRanges.compareDocumentPosition(estimator) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // No divider heading directly before Step Estimator (no "What-If" / "Step Estimator" separator line)
    expect(screen.queryByText(/What-If/i)).not.toBeInTheDocument();
    expect(estimator.previousElementSibling === stepRanges).toBe(true);
  });

  it('previews Average Steps chips when inactive and confirms switching windows when active', async () => {
    const user = userEvent.setup();
    const onSelectCalorieTarget = vi.fn();
    const { rerender } = renderModal({
      selectedCalorieTargetKey: 'live_steps',
      onSelectCalorieTarget,
    });

    // When Average Steps is not active, tapping 30d previews without prompting or selecting.
    await user.click(screen.getByRole('button', { name: /30d/i }));
    expect(screen.getByText('2,379')).toBeInTheDocument();
    expect(screen.queryByText(/Switch to 30d avg\?/i)).not.toBeInTheDocument();
    expect(onSelectCalorieTarget).not.toHaveBeenCalled();

    // Tapping the card opens confirmation for the previewed 30d window.
    await user.click(
      screen.getByRole('button', { name: 'Select Average Steps' })
    );
    expect(screen.getByText('Switch to 30d avg?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    expect(onSelectCalorieTarget).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'average_steps:30d' })
    );

    // When Average Steps is already active, tapping a different chip prompts immediately.
    onSelectCalorieTarget.mockClear();
    rerender(
      <CalorieMapModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        selectedGoal="cutting"
        selectedDay="training"
        activeStepRange="10k"
        stepRanges={['8k', '10k', '12k']}
        calorieTargetOptions={SAMPLE_OPTIONS}
        selectedCalorieTargetKey="average_steps:7d"
        healthSyncConnected
        liveStepData={{ stepCount: 6420 }}
        onSelectCalorieTarget={onSelectCalorieTarget}
        onTogglePinnedCalorieTarget={vi.fn()}
        pinnedCalorieTargets={[]}
        onManageStepRanges={vi.fn()}
        onOpenBreakdown={vi.fn()}
        isSelectedRange={() => false}
      />
    );
    await user.click(screen.getByRole('button', { name: /30d/i }));
    expect(screen.getByText('Switch to 30d avg?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Switch' }));
    expect(onSelectCalorieTarget).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'average_steps:30d' })
    );
  });

  it('confirms target switches, renders Breakdown text on every card, removes Pin buttons, and uses hold-to-pin on step ranges', async () => {
    vi.useFakeTimers();
    try {
      const onSelectCalorieTarget = vi.fn();
      const onTogglePinnedCalorieTarget = vi.fn();
      const onOpenBreakdown = vi.fn();

      renderModal({
        onSelectCalorieTarget,
        onTogglePinnedCalorieTarget,
        onOpenBreakdown,
      });

      // No Pin buttons on Step-Based Targets or Step Ranges
      expect(
        screen.queryByRole('button', { name: /Pin /i })
      ).not.toBeInTheDocument();

      // Already-active Live Steps tap is a no-op (no confirm modal).
      fireEvent.click(
        screen.getByRole('button', { name: /Select Live Steps/i })
      );
      expect(
        screen.queryByText(/Switch to Live Steps\?/i)
      ).not.toBeInTheDocument();
      expect(onSelectCalorieTarget).not.toHaveBeenCalled();

      // Every Breakdown button shows visible "Breakdown" text
      const rangeBreakdownBtn = screen.getByRole('button', {
        name: /View calorie breakdown for 10k steps/i,
      });
      expect(rangeBreakdownBtn).toHaveTextContent('Breakdown');
      onSelectCalorieTarget.mockClear();
      fireEvent.click(rangeBreakdownBtn);
      expect(onOpenBreakdown).toHaveBeenCalledWith(
        expect.objectContaining({ steps: '10k' })
      );
      expect(onSelectCalorieTarget).not.toHaveBeenCalled();

      // Hold a step range to pin it without opening confirmation or selecting on release
      const range12kBtn = screen.getByRole('button', {
        name: /Select 12k range/i,
      });
      fireEvent.pointerDown(range12kBtn, { pointerType: 'touch' });
      act(() => {
        vi.advanceTimersByTime(650);
      });
      fireEvent.pointerUp(range12kBtn);
      fireEvent.click(range12kBtn);
      expect(onTogglePinnedCalorieTarget).toHaveBeenCalledWith(
        'step_range:12k'
      );
      expect(
        screen.queryByText(/Switch to 12k steps\?/i)
      ).not.toBeInTheDocument();
      expect(onSelectCalorieTarget).not.toHaveBeenCalled();

      // Normal tap opens confirmation; Switch commits selection.
      fireEvent.click(range12kBtn);
      expect(screen.getByText('Switch to 12k steps?')).toBeInTheDocument();
      expect(onSelectCalorieTarget).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
      expect(onSelectCalorieTarget).toHaveBeenCalledWith(
        expect.objectContaining({ key: 'step_range:12k' })
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('sorts pinned step ranges first', () => {
    renderModal({
      stepRanges: ['8k', '10k', '12k'],
      pinnedCalorieTargets: ['step_range:12k'],
    });

    const stepRangesRegion = screen.getByRole('region', {
      name: 'Step Ranges',
    });
    const selectButtons = within(stepRangesRegion).getAllByRole('button', {
      name: /Select .* range/i,
    });
    expect(selectButtons[0]).toHaveAccessibleName(/Select 12k range/i);
  });

  it('shows Est. banner and offline Live Steps card when disconnected, auto-bump banner when above plan, and no banner for live/planned', () => {
    const offlineResolution: EatingTargetResolution = {
      mode: 'est_fallback',
      steps: 10000,
      plannedSteps: 10000,
      targetType: 'step_goal',
      sourceLabel: 'Daily Step Target',
      shortLabel: '10k',
      isImplicitRangeFallback: false,
    };
    const { rerender } = renderModal({
      healthSyncConnected: false,
      liveStepData: null,
      activeTargetResolution: offlineResolution,
      activeTargetCue: describeActiveTargetCue(offlineResolution),
    });
    expect(
      screen.getByText(/Health sync is disconnected/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Offline')).toBeInTheDocument();

    const bumpedResolution: EatingTargetResolution = {
      mode: 'auto_bumped',
      steps: 13200,
      plannedSteps: 10000,
      targetType: 'step_goal',
      sourceLabel: 'Daily Step Target',
      shortLabel: '10k',
      isImplicitRangeFallback: false,
    };
    rerender(
      <CalorieMapModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        selectedGoal="cutting"
        selectedDay="training"
        stepRanges={['8k', '10k', '12k']}
        calorieTargetOptions={SAMPLE_OPTIONS}
        selectedCalorieTargetKey="step_goal"
        healthSyncConnected
        liveStepData={{ stepCount: 13200 }}
        activeTargetResolution={bumpedResolution}
        activeTargetCue={describeActiveTargetCue(bumpedResolution)}
        onSelectCalorieTarget={vi.fn()}
        onManageStepRanges={vi.fn()}
        onOpenBreakdown={vi.fn()}
      />
    );
    expect(screen.getByText(/Above your 10k plan/i)).toBeInTheDocument();

    const liveResolution: EatingTargetResolution = {
      mode: 'live',
      steps: 6420,
      plannedSteps: null,
      targetType: 'live_steps',
      sourceLabel: null,
      shortLabel: '6.4k',
      isImplicitRangeFallback: false,
    };
    rerender(
      <CalorieMapModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        selectedGoal="cutting"
        selectedDay="training"
        stepRanges={['8k', '10k', '12k']}
        calorieTargetOptions={SAMPLE_OPTIONS}
        selectedCalorieTargetKey="live_steps"
        healthSyncConnected
        liveStepData={{ stepCount: 6420 }}
        activeTargetResolution={liveResolution}
        activeTargetCue={describeActiveTargetCue(liveResolution)}
        onSelectCalorieTarget={vi.fn()}
        onManageStepRanges={vi.fn()}
        onOpenBreakdown={vi.fn()}
      />
    );
    expect(
      screen.queryByText(/Health sync is disconnected/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Above your/i)).not.toBeInTheDocument();
  });

  it('passes stepSourceLabel "Estimate" when inspecting from Step Estimator and keeps swipe-safe controls', async () => {
    const user = userEvent.setup();
    const onOpenBreakdown = vi.fn();

    renderModal({
      stepRanges: ['10k'],
      onOpenBreakdown,
    });

    const estimator = screen.getByRole('region', { name: 'Step Estimator' });
    expect(within(estimator).queryByRole('slider')).not.toBeInTheDocument();

    await user.click(
      within(estimator).getByRole('button', {
        name: /View calorie breakdown for 10,000 estimated steps/i,
      })
    );
    expect(onOpenBreakdown).toHaveBeenCalledWith(
      expect.objectContaining({
        steps: 10000,
        stepSource: 'estimate',
        stepSourceLabel: 'Estimate',
      })
    );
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

  it('shows Syncing (not Offline) while healthSyncConnected is null', () => {
    renderModal({
      healthSyncConnected: null,
      liveStepData: null,
      activeTargetResolution: {
        mode: 'est_fallback',
        steps: 10000,
        plannedSteps: 10000,
        targetType: 'step_goal',
        sourceLabel: 'Daily Step Target',
        shortLabel: '10k',
        isImplicitRangeFallback: false,
      },
    });

    expect(screen.getByText('Syncing')).toBeInTheDocument();
    expect(screen.queryByText('Offline')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Health sync is disconnected')
    ).not.toBeInTheDocument();
  });

  it('shows (min – max) intake ranges on Step-Based cards and forwards live metrics on Live Steps Breakdown', async () => {
    const user = userEvent.setup();
    const onOpenBreakdown = vi.fn();
    renderModal({
      healthSyncConnected: true,
      onTargetToleranceKcal: 100,
      liveStepData: {
        stepCount: 6420,
        distanceMeters: 4800,
        flightsClimbed: 6,
        tefContext: {
          mode: 'dynamic',
          totals: { protein: 40, carbs: 50, fats: 15 },
        },
      },
      onOpenBreakdown,
    });

    // Live Steps (2292 ± 100), Daily Step Goal (2435 ± 100), Average Steps 7d (2403 ± 100)
    expect(screen.getByText('(2,192 – 2,392)')).toBeInTheDocument();
    expect(screen.getByText('(2,335 – 2,535)')).toBeInTheDocument();
    expect(screen.getByText('(2,303 – 2,503)')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'View calorie breakdown for Live Steps',
      })
    );
    expect(onOpenBreakdown).toHaveBeenCalledWith(
      expect.objectContaining({
        steps: 6420,
        stepSource: 'tracked',
        stepMetrics: { distanceMeters: 4800, flightsClimbed: 6 },
        tefContext: {
          mode: 'dynamic',
          totals: { protein: 40, carbs: 50, fats: 15 },
        },
      })
    );
  });

  it("shows tailored confirmation copy, respects Cancel, persists Don't show again on Switch, and skips future prompts", async () => {
    resetToastState();
    const user = userEvent.setup();
    const onSelectCalorieTarget = vi.fn();

    const { rerender } = renderModal({
      selectedCalorieTargetKey: 'live_steps',
      healthSyncConnected: true,
      onSelectCalorieTarget,
    });

    // Tapping already-active Live Steps does not prompt or toast.
    await user.click(screen.getByRole('button', { name: 'Select Live Steps' }));
    expect(screen.queryByText(/Switch to/i)).not.toBeInTheDocument();
    expect(getToastState()).toBeNull();

    // Switching to Daily Step Goal shows delta + planned copy; Cancel leaves preference & target intact.
    await user.click(
      screen.getByRole('button', { name: 'Select Daily Step Goal' })
    );
    expect(screen.getByText('Switch to Daily Step Goal?')).toBeInTheDocument();
    expect(screen.getByText('2,292 → 2,435 kcal')).toBeInTheDocument();
    expect(screen.getByText('+143')).toBeInTheDocument();
    expect(
      screen.getByText(/auto-bumps if live steps pass your plan/i)
    ).toBeInTheDocument();

    const dontShowCheckbox = screen.getByRole('checkbox', {
      name: "Don't show again",
    });
    await user.click(dontShowCheckbox);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSelectCalorieTarget).not.toHaveBeenCalled();
    expect(
      useEnergyMapStore.getState().userData.confirmCalorieTargetSwitch
    ).not.toBe(false);

    // Offline copy mentions Est. and TDEE.
    rerender(
      <CalorieMapModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        selectedGoal="cutting"
        selectedDay="training"
        activeStepRange="10k"
        stepRanges={['8k', '10k', '12k']}
        calorieTargetOptions={SAMPLE_OPTIONS}
        selectedCalorieTargetKey="step_goal"
        healthSyncConnected={false}
        liveStepData={null}
        onSelectCalorieTarget={onSelectCalorieTarget}
        onTogglePinnedCalorieTarget={vi.fn()}
        pinnedCalorieTargets={[]}
        onManageStepRanges={vi.fn()}
        onOpenBreakdown={vi.fn()}
        isSelectedRange={() => false}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Select 12k range' }));
    expect(
      screen.getByText(/estimates today's TDEE and Daily Ledger \(Est\.\)/i)
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Switch back online, check live copy, check Don't show again, and confirm.
    rerender(
      <CalorieMapModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        selectedGoal="cutting"
        selectedDay="training"
        activeStepRange="10k"
        stepRanges={['8k', '10k', '12k']}
        calorieTargetOptions={SAMPLE_OPTIONS}
        selectedCalorieTargetKey="step_goal"
        healthSyncConnected
        liveStepData={{ stepCount: 6420 }}
        onSelectCalorieTarget={onSelectCalorieTarget}
        onTogglePinnedCalorieTarget={vi.fn()}
        pinnedCalorieTargets={[]}
        onManageStepRanges={vi.fn()}
        onOpenBreakdown={vi.fn()}
        isSelectedRange={() => false}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Select Live Steps' }));
    expect(screen.getByText(/matching your Daily Ledger/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('checkbox', { name: "Don't show again" })
    );
    await user.click(screen.getByRole('button', { name: 'Switch' }));

    expect(
      useEnergyMapStore.getState().userData.confirmCalorieTargetSwitch
    ).toBe(false);
    expect(onSelectCalorieTarget).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'live_steps' })
    );
    expect(getToastState()).toMatchObject({
      tone: 'success',
      title: 'Target set to Live Steps',
    });

    // Subsequent switches skip confirmation and fire toast immediately.
    onSelectCalorieTarget.mockClear();
    await user.click(screen.getByRole('button', { name: 'Select 12k range' }));
    expect(
      screen.queryByText(/Switch to 12k steps\?/i)
    ).not.toBeInTheDocument();
    expect(onSelectCalorieTarget).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'step_range:12k' })
    );
    expect(getToastState()).toMatchObject({
      tone: 'success',
      title: 'Target set to 12k steps',
    });
    resetToastState();
  });

  it('shows the one-time hold-to-pin hint using hasSeenCalorieMapPinHint even when hasSeenTypePinHint is already true', () => {
    useEnergyMapStore.setState((state) => ({
      ...state,
      userData: {
        ...state.userData,
        hasSeenTypePinHint: true,
        hasSeenCalorieMapPinHint: false,
      },
    }));

    const { unmount } = renderModal();
    expect(
      screen.getByText('Hold a range to pin it to the top')
    ).toBeInTheDocument();
    expect(useEnergyMapStore.getState().userData.hasSeenCalorieMapPinHint).toBe(
      true
    );

    // Re-mounting after it has been seen keeps it hidden.
    unmount();
    renderModal();
    expect(
      screen.queryByText('Hold a range to pin it to the top')
    ).not.toBeInTheDocument();
  });
});
