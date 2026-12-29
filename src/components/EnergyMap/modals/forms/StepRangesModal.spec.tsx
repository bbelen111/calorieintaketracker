import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StepRangesModal } from './StepRangesModal.tsx';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../../utils/visuals/motionPreference.ts';
import {
  DEFAULT_STEP_RANGES,
  STEP_RANGE_PRESETS,
  getStepDetails,
} from '../../../../utils/calculations/steps.ts';
import type { UserData } from '../../../../types/userData.ts';

const BASE_PROFILE = {
  weight: 75,
  height: 175,
  gender: 'male',
  stepGoal: 10000,
  stepRanges: DEFAULT_STEP_RANGES,
  unitPreferences: {
    energy: 'kcal',
    bodyWeight: 'kg',
    height: 'cm',
    distance: 'km',
    foodWeight: 'g',
  },
} as UserData;

let initialStoreState: ReturnType<typeof useEnergyMapStore.getState>;

beforeEach(() => {
  initialStoreState = useEnergyMapStore.getState();
  useEnergyMapStore.setState({
    ...initialStoreState,
    stepGoal: BASE_PROFILE.stepGoal,
    userData: {
      ...initialStoreState.userData,
      ...BASE_PROFILE,
    },
  });
});

afterEach(() => {
  resetMotionMode();
  useEnergyMapStore.setState(initialStoreState, true);
});

const renderModal = (props = {}) =>
  render(
    <StepRangesModal
      isOpen
      isClosing={false}
      stepRanges={DEFAULT_STEP_RANGES}
      activeStepRange="12k"
      onSelectActiveRange={vi.fn()}
      onAddRange={vi.fn()}
      onRemoveRange={vi.fn()}
      onReplaceRanges={vi.fn()}
      onClose={vi.fn()}
      {...props}
    />
  );

describe('StepRangesModal', () => {
  it('renders nothing while closed', () => {
    renderModal({ isOpen: false });
    expect(screen.queryByText('Step Ranges')).not.toBeInTheDocument();
  });

  it('shows each range with estimated steps, burn, and locks the Active goal row', () => {
    renderModal();

    const list = screen.getByRole('list', { name: 'Configured step ranges' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(DEFAULT_STEP_RANGES.length);

    expect(within(list).getByText('~7,500 steps')).toBeInTheDocument();
    expect(within(list).getByText('10,000 steps')).toBeInTheDocument();
    expect(within(list).getByText('~23,000 steps')).toBeInTheDocument();

    const expected10kBurn = getStepDetails('10k', BASE_PROFILE).calories;
    expect(
      within(list).getByText(`+${expected10kBurn} kcal`)
    ).toBeInTheDocument();

    // 12k is the active goal: badged "Active goal" and locked instead of deletable.
    const activeRow = items[2];
    expect(within(activeRow).getByText('12k')).toBeInTheDocument();
    expect(within(activeRow).getByText('Active goal')).toBeInTheDocument();
    expect(
      within(activeRow).getByLabelText(
        '12k is the active goal and cannot be removed'
      )
    ).toBeInTheDocument();
    expect(
      within(activeRow).queryByRole('button', {
        name: 'Remove 12k step range',
      })
    ).not.toBeInTheDocument();
  });

  it('omits the legacy Target header button', () => {
    renderModal();

    expect(
      screen.queryByRole('button', { name: /Target/i })
    ).not.toBeInTheDocument();
  });

  it('leaves every range deletable when activeStepRange is null (implicit fallback)', () => {
    renderModal({ activeStepRange: null });

    const list = screen.getByRole('list', { name: 'Configured step ranges' });
    expect(within(list).queryByText('Active goal')).not.toBeInTheDocument();
    expect(
      within(list).getByRole('button', { name: 'Remove 12k step range' })
    ).toBeInTheDocument();
  });

  it('respects kJ energy unit preference for range burn values', () => {
    useEnergyMapStore.setState((state) => ({
      ...state,
      userData: {
        ...state.userData,
        unitPreferences: {
          ...state.userData.unitPreferences,
          energy: 'kJ',
        },
      },
    }));

    renderModal({ stepRanges: ['10k'] });

    const list = screen.getByRole('list', { name: 'Configured step ranges' });
    expect(within(list).getByText(/\+[\d,]+ kJ/)).toBeInTheDocument();
    expect(within(list).queryByText(/kcal/)).not.toBeInTheDocument();
  });

  it('adds exact, under, over, and bracket ranges from the builder', async () => {
    const user = userEvent.setup();
    const onAddRange = vi.fn();

    renderModal({ onAddRange });

    // Default suggestion for DEFAULT_STEP_RANGES is 15k (not yet in defaults).
    await user.click(screen.getByRole('button', { name: /^Add$/ }));
    expect(onAddRange).toHaveBeenLastCalledWith('15k');

    // Nudge +1,000 -> 16k (already in defaults), then +1,000 -> 17k (new).
    await user.click(
      screen.getByRole('button', { name: 'Increase step count' })
    );
    expect(screen.getByText(/Already added/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Add$/ })).toBeDisabled();

    await user.click(
      screen.getByRole('button', { name: 'Increase step count' })
    );
    await user.click(screen.getByRole('button', { name: /^Add$/ }));
    expect(onAddRange).toHaveBeenLastCalledWith('17k');

    // Switch to Under -> nudges to <8k if coming from 15k, or decrement from 17k.
    await user.click(screen.getByRole('button', { name: 'Under' }));
    await user.click(
      screen.getByRole('button', { name: 'Decrease step count' })
    );
    await user.click(screen.getByRole('button', { name: /^Add$/ }));
    expect(onAddRange).toHaveBeenLastCalledWith('<16k');

    // Switch to Over -> defaults up to >25k if <= 15k, or stays at current >16k.
    await user.click(screen.getByRole('button', { name: 'Over' }));
    await user.click(screen.getByRole('button', { name: /^Add$/ }));
    expect(onAddRange).toHaveBeenLastCalledWith('>16k');

    // Switch to Range -> defaults to 10k-12k.
    await user.click(screen.getByRole('button', { name: 'Range' }));
    await user.click(screen.getByRole('button', { name: /^Add$/ }));
    expect(onAddRange).toHaveBeenLastCalledWith('10k-12k');
  });

  it('supports selecting 500-step values through the wheel picker', async () => {
    const user = userEvent.setup();
    const onAddRange = vi.fn();

    renderModal({ onAddRange });

    await user.click(
      screen.getByRole('button', { name: 'Open step count wheel picker' })
    );
    expect(screen.getByText('Step Count')).toBeInTheDocument();

    await user.click(screen.getByText('7,500'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await user.click(screen.getByRole('button', { name: /^Add$/ }));
    expect(onAddRange).toHaveBeenCalledWith('7.5k');
  });

  it('blocks semantically equivalent legacy ranges with explanatory feedback', async () => {
    const user = userEvent.setup();

    renderModal({ stepRanges: ['<10k', '10000', '20k+'] });

    // Switch to Over (>25k default), then nudge down to >20k (covered by 20k+).
    await user.click(screen.getByRole('button', { name: 'Over' }));
    for (let i = 0; i < 5; i += 1) {
      await user.click(
        screen.getByRole('button', { name: 'Decrease step count' })
      );
    }

    expect(screen.getByText(/Covered by 20k\+/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Add$/ })).toBeDisabled();
  });

  it('removes a non-active range directly', async () => {
    const user = userEvent.setup();
    const onRemoveRange = vi.fn();

    renderModal({ onRemoveRange });

    await user.click(
      screen.getByRole('button', { name: 'Remove 14k step range' })
    );
    expect(onRemoveRange).toHaveBeenCalledWith('14k');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('confirms before switching to a preset ladder and remaps active goal when missing', async () => {
    const user = userEvent.setup();
    const onReplaceRanges = vi.fn();
    const onSelectActiveRange = vi.fn();

    renderModal({
      activeStepRange: '14k',
      onReplaceRanges,
      onSelectActiveRange,
    });

    await user.click(screen.getByRole('button', { name: 'Presets' }));
    expect(screen.getByText('Active')).toBeInTheDocument();

    const bandedPreset = STEP_RANGE_PRESETS.find((p) => p.id === 'banded');
    await user.click(screen.getByRole('button', { name: /Banded/ }));

    expect(onReplaceRanges).not.toHaveBeenCalled();
    expect(onSelectActiveRange).not.toHaveBeenCalled();
    expect(screen.getByText('Apply Banded preset?')).toBeInTheDocument();
    expect(
      screen.getByText(
        /override your current step ranges with Banded.*active goal \(14k\) will switch to 12k-15k/i
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(onReplaceRanges).toHaveBeenCalledWith(bandedPreset!.ranges);
    expect(onSelectActiveRange).toHaveBeenCalledWith('12k-15k');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // Switching back to Presets and applying another preset renders cleanly
    // without re-mounting a fade-in swap wrapper (`header-stat-in`) over the list.
    await user.click(screen.getByRole('button', { name: 'Presets' }));
    const highVolumePreset = STEP_RANGE_PRESETS.find(
      (p) => p.id === 'high_volume'
    );
    await user.click(screen.getByRole('button', { name: /High Volume/ }));
    expect(screen.getByText('Apply High Volume preset?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onReplaceRanges).toHaveBeenLastCalledWith(highVolumePreset!.ranges);
    expect(
      screen
        .getByRole('list', { name: 'Configured step ranges' })
        .closest('.header-stat-in')
    ).toBeNull();
  });

  it('keeps existing ranges and stays on Presets when cancelling the preset confirmation', async () => {
    const user = userEvent.setup();
    const onReplaceRanges = vi.fn();
    const onSelectActiveRange = vi.fn();

    renderModal({
      activeStepRange: '12k',
      onReplaceRanges,
      onSelectActiveRange,
    });

    await user.click(screen.getByRole('button', { name: 'Presets' }));
    await user.click(screen.getByRole('button', { name: /Everyday/ }));

    expect(screen.getByText('Apply Everyday preset?')).toBeInTheDocument();
    expect(
      screen.getByText(
        /override your current step ranges with Everyday\. Any custom ranges will be replaced\./i
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/will switch to/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onReplaceRanges).not.toHaveBeenCalled();
    expect(onSelectActiveRange).not.toHaveBeenCalled();
    expect(screen.getByText('Step Ladders')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByText('Apply Everyday preset?')
      ).not.toBeInTheDocument();
    });
  });

  it('skips confirmation when tapping the already-active preset or applying over an empty list', async () => {
    const user = userEvent.setup();
    const onReplaceRanges = vi.fn();

    const { rerender } = renderModal({ onReplaceRanges });

    await user.click(screen.getByRole('button', { name: 'Presets' }));
    await user.click(screen.getByRole('button', { name: /Standard \(2k\)/ }));

    expect(screen.queryByText(/Apply .* preset\?/)).not.toBeInTheDocument();
    expect(onReplaceRanges).not.toHaveBeenCalled();
    expect(
      screen.getByRole('list', { name: 'Configured step ranges' })
    ).toBeInTheDocument();

    rerender(
      <StepRangesModal
        isOpen
        isClosing={false}
        stepRanges={[]}
        activeStepRange={null}
        onSelectActiveRange={vi.fn()}
        onOpenCalorieTargetModal={vi.fn()}
        onAddRange={vi.fn()}
        onRemoveRange={vi.fn()}
        onReplaceRanges={onReplaceRanges}
        onClose={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Presets' }));
    const bandedPreset = STEP_RANGE_PRESETS.find((p) => p.id === 'banded');
    await user.click(screen.getByRole('button', { name: /Banded/ }));

    expect(screen.queryByText('Apply Banded preset?')).not.toBeInTheDocument();
    expect(onReplaceRanges).toHaveBeenCalledWith(bandedPreset!.ranges);
  });

  it('prunes stale pinnedCalorieTargets when removing or replacing step ranges in the store', async () => {
    const user = userEvent.setup();
    useEnergyMapStore.setState((state) => ({
      ...state,
      pinnedCalorieTargets: ['live_steps', 'step_range:14k', 'step_range:12k'],
      userData: {
        ...state.userData,
        pinnedCalorieTargets: [
          'live_steps',
          'step_range:14k',
          'step_range:12k',
        ],
      },
    }));

    render(
      <StepRangesModal
        isOpen
        isClosing={false}
        activeStepRange="12k"
        onClose={vi.fn()}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Remove 14k step range' })
    );

    expect(useEnergyMapStore.getState().pinnedCalorieTargets).toEqual([
      'live_steps',
      'step_range:12k',
    ]);
  });

  it('renders an actionable empty state with Restore defaults', async () => {
    const user = userEvent.setup();
    const onReplaceRanges = vi.fn();

    renderModal({ stepRanges: [], onReplaceRanges });

    expect(screen.getByText('No step ranges yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restore defaults' }));

    expect(onReplaceRanges).toHaveBeenCalledWith(DEFAULT_STEP_RANGES);
  });

  it('toggles the estimation info popover', async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(
      screen.getByRole('button', { name: 'How step ranges are estimated' })
    );
    expect(screen.getByText('How ranges are estimated')).toBeInTheDocument();
    expect(screen.getByText(/75% of the limit/)).toBeInTheDocument();
    expect(screen.getByText(/115% of the floor/)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Close step range info' })
    );
    await waitFor(() => {
      expect(
        screen.queryByText('How ranges are estimated')
      ).not.toBeInTheDocument();
    });
  });

  it('closes on Done button and Escape key', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    renderModal({ onClose });

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('uses the standard accented sliding pill and updates live store rows on add and delete', async () => {
    const user = userEvent.setup();

    render(<StepRangesModal isOpen isClosing={false} onClose={vi.fn()} />);

    expect(screen.getByTestId('segmented-toggle-pill')).toHaveClass(
      'bg-accent-blue'
    );

    // Add 15k directly into the store and confirm the new row mounts.
    await user.click(screen.getByRole('button', { name: /^Add$/ }));
    const list = screen.getByRole('list', { name: 'Configured step ranges' });
    expect(within(list).getByText('15k')).toBeInTheDocument();

    // Remove 15k and confirm it unmounts after its exit animation.
    await user.click(
      screen.getByRole('button', { name: 'Remove 15k step range' })
    );
    await waitFor(() => {
      expect(within(list).queryByText('15k')).not.toBeInTheDocument();
    });
  });

  it('applies subtle directional CSS transitions between Active Ranges and Presets and honors reduced motion', async () => {
    const user = userEvent.setup();
    const { rerender } = renderModal();

    // No swap animation on initial modal open.
    const initialPanel = screen.getByTestId('step-ranges-view-panel');
    expect(initialPanel).not.toHaveClass('step-ranges-view-forward');
    expect(initialPanel).not.toHaveClass('step-ranges-view-back');

    // Switching to Presets animates forward.
    await user.click(screen.getByRole('button', { name: 'Presets' }));
    const presetsPanel = screen.getByTestId('step-ranges-view-panel');
    expect(presetsPanel).toHaveClass('step-ranges-view-forward');
    expect(presetsPanel).not.toHaveClass('step-ranges-view-back');

    // Switching back to Active Ranges animates back.
    await user.click(screen.getByRole('button', { name: 'Back to list' }));
    const rangesPanel = screen.getByTestId('step-ranges-view-panel');
    expect(rangesPanel).toHaveClass('step-ranges-view-back');
    expect(rangesPanel).not.toHaveClass('step-ranges-view-forward');

    // Reduced motion disables the swap animation classes.
    setMotionMode('reduced');
    await user.click(screen.getByRole('button', { name: 'Presets' }));
    expect(screen.getByTestId('step-ranges-view-panel')).not.toHaveClass(
      'step-ranges-view-forward'
    );
    expect(screen.getByTestId('step-ranges-view-panel')).not.toHaveClass(
      'step-ranges-view-back'
    );

    // Reopening the modal resets back to Active Ranges with no swap animation.
    resetMotionMode();
    rerender(
      <StepRangesModal
        isOpen={false}
        isClosing={false}
        stepRanges={DEFAULT_STEP_RANGES}
        activeStepRange="12k"
        onClose={vi.fn()}
      />
    );
    rerender(
      <StepRangesModal
        isOpen
        isClosing={false}
        stepRanges={DEFAULT_STEP_RANGES}
        activeStepRange="12k"
        onClose={vi.fn()}
      />
    );
    const reopenedPanel = screen.getByTestId('step-ranges-view-panel');
    expect(reopenedPanel).not.toHaveClass('step-ranges-view-forward');
    expect(reopenedPanel).not.toHaveClass('step-ranges-view-back');
  });
});
