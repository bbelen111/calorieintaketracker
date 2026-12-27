import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CalorieTargetModal } from './CalorieTargetModal';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore';
import { getDefaultEnergyMapData } from '../../../../utils/data/storage';
import { DEFAULT_UNIT_PREFERENCES } from '../../../../constants/units/units';
import type { CalorieTargetOption } from '../../../../hooks/useCalorieTargetAndBreakdown.ts';

const SAMPLE_OPTIONS = [
  {
    id: 'step_range:10k',
    key: 'step_range:10k',
    type: 'step_range',
    label: 'Step Range',
    steps: '10k',
    targetCalories: 2965,
    tdee: 2465,
    difference: 500,
  },
  {
    id: 'step_range:12k',
    key: 'step_range:12k',
    type: 'step_range',
    label: 'Step Range',
    steps: '12k',
    targetCalories: 3045,
    tdee: 2545,
    difference: 500,
  },
] as CalorieTargetOption[];

const seedStore = (overrides = {}) =>
  act(() => {
    useEnergyMapStore.setState({
      userData: { ...getDefaultEnergyMapData(), ...overrides },
      pinnedCalorieTargets: [],
    });
  });

const renderModal = (props = {}) =>
  render(
    <CalorieTargetModal
      isOpen
      isClosing={false}
      onClose={vi.fn()}
      options={SAMPLE_OPTIONS}
      selectedKey="step_range:12k"
      onSelect={vi.fn()}
      selectedGoal="aggressive_bulk"
      selectedDay="training"
      {...props}
    />
  );

describe('CalorieTargetModal', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    seedStore();
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    seedStore();
  });

  it('shows the ± on-target range inline to the left of each option’s target calories', () => {
    renderModal();

    const ranges = screen.getAllByTestId('calorie-target-range');
    expect(ranges).toHaveLength(2);
    expect(ranges[0]).toHaveTextContent('(2,865 – 3,065)');
    expect(ranges[0]).toHaveClass('text-muted');
    expect(ranges[1]).toHaveTextContent('(2,945 – 3,145)');
    expect(ranges[1]).toHaveClass('text-primary-foreground/85');
    expect(ranges[1].parentElement).toHaveClass('whitespace-nowrap');
    expect(ranges[1].parentElement).not.toHaveClass('flex-wrap');
    expect(ranges[1].parentElement).toHaveTextContent('(2,945 – 3,145)3,045');
  });

  it('follows the On-target range setting from the store as it changes', async () => {
    seedStore({ onTargetToleranceKcal: 250 });
    renderModal();

    expect(screen.getAllByTestId('calorie-target-range')[1]).toHaveTextContent(
      '(2,795 – 3,295)'
    );

    seedStore({ onTargetToleranceKcal: 50 });

    await waitFor(() =>
      expect(
        screen.getAllByTestId('calorie-target-range')[1]
      ).toHaveTextContent('(2,995 – 3,095)')
    );
  });

  it('prefers the tolerance prop over the stored setting and normalizes invalid values', () => {
    seedStore({ onTargetToleranceKcal: 50 });
    const { rerender } = renderModal({ onTargetToleranceKcal: 150 });

    expect(screen.getAllByTestId('calorie-target-range')[1]).toHaveTextContent(
      '(2,895 – 3,195)'
    );

    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        options={SAMPLE_OPTIONS}
        selectedKey="step_range:12k"
        onSelect={vi.fn()}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
        onTargetToleranceKcal={'invalid' as unknown as number}
      />
    );

    expect(screen.getAllByTestId('calorie-target-range')[1]).toHaveTextContent(
      '(2,945 – 3,145)'
    );
  });

  it('writes each end of the range in kilojoules for kJ users', () => {
    seedStore({
      unitPreferences: { ...DEFAULT_UNIT_PREFERENCES, energy: 'kJ' },
    });
    renderModal({
      options: [
        {
          id: 'step_range:10k',
          key: 'step_range:10k',
          label: 'Step Range',
          steps: '10k',
          targetCalories: 2000,
          tdee: 2000,
          difference: 0,
        },
      ],
      selectedKey: 'step_range:10k',
    });

    // 2,000 kcal ± 100 kcal -> 1,900 – 2,100 kcal -> 7,950 – 8,786 kJ
    expect(screen.getByTestId('calorie-target-range')).toHaveTextContent(
      '(7,950 – 8,786)'
    );
  });

  it('omits the range when targetCalories is not positive and clamps the lower bound at zero', () => {
    renderModal({
      onTargetToleranceKcal: 250,
      options: [
        {
          id: 'zero',
          key: 'zero',
          label: 'Step Range',
          steps: '0',
          targetCalories: 0,
          tdee: 0,
          difference: 0,
        },
        {
          id: 'low',
          key: 'low',
          label: 'Step Range',
          steps: '2k',
          targetCalories: 150,
          tdee: 150,
          difference: 0,
        },
      ],
      selectedKey: 'low',
    });

    const ranges = screen.getAllByTestId('calorie-target-range');
    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toHaveTextContent('(0 – 400)');
  });

  it('shows up-to-date guidance in the info popover and dismisses on outside tap or modal close', async () => {
    seedStore({
      onTargetToleranceKcal: 150,
      unitPreferences: { ...DEFAULT_UNIT_PREFERENCES, energy: 'kJ' },
    });
    const { rerender } = renderModal();

    fireEvent.click(
      screen.getByRole('button', { name: 'Show calorie target list info' })
    );

    const popover = screen.getByRole('region', {
      name: 'Calorie target list info',
    });
    expect(popover).toHaveTextContent('±628 kJ');
    expect(popover).toHaveTextContent('Today’s Steps');
    expect(popover).toHaveTextContent('Daily Step Target');
    expect(popover).toHaveTextContent('Average Steps');
    expect(popover).toHaveTextContent('Press and hold');
    expect(popover).toHaveTextContent('Activity & Steps');
    expect(popover).toHaveTextContent('Food & Macros');

    // Clicking the backdrop closes the popover.
    fireEvent.click(screen.getByTestId('calorie-target-info-backdrop'));
    await waitFor(() =>
      expect(
        screen.queryByRole('region', { name: 'Calorie target list info' })
      ).not.toBeInTheDocument()
    );

    // Re-opening and closing the modal resets the popover state for next open.
    fireEvent.click(
      screen.getByRole('button', { name: 'Show calorie target list info' })
    );
    expect(
      screen.getByRole('region', { name: 'Calorie target list info' })
    ).toBeInTheDocument();

    rerender(
      <CalorieTargetModal
        isOpen={false}
        isClosing={false}
        onClose={vi.fn()}
        options={SAMPLE_OPTIONS}
        selectedKey="step_range:12k"
        onSelect={vi.fn()}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
      />
    );
    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        options={SAMPLE_OPTIONS}
        selectedKey="step_range:12k"
        onSelect={vi.fn()}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
      />
    );

    expect(
      screen.queryByRole('region', { name: 'Calorie target list info' })
    ).not.toBeInTheDocument();
  });

  it('matches StepRangesModal inset surface styling and links to Step Ranges from header and empty state', () => {
    const onManageStepRanges = vi.fn();
    const { rerender } = renderModal({ onManageStepRanges });

    // Inactive item uses the same bg-surface-highlight/50 surface as StepRangesModal.
    const inactiveButton = screen.getByRole('button', {
      name: /10k steps/i,
    });
    expect(inactiveButton).toHaveClass(
      'bg-surface-highlight/50',
      'border-border/50'
    );

    // Header Ranges button opens StepRangesModal.
    fireEvent.click(screen.getByRole('button', { name: /Ranges/i }));
    expect(onManageStepRanges).toHaveBeenCalledTimes(1);

    // Empty options render a helpful empty state with Manage Step Ranges CTA.
    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        options={[]}
        selectedKey={null}
        onSelect={vi.fn()}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
        onManageStepRanges={onManageStepRanges}
      />
    );

    expect(
      screen.getByText('No calorie targets available')
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Manage Step Ranges/i })
    );
    expect(onManageStepRanges).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('stages selection on row click and only applies on Save while Cancel discards changes', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const { rerender } = renderModal({ onSelect, onClose });

    const tenKButton = screen.getByRole('button', { name: /10k steps/i });
    const twelveKButton = screen.getByRole('button', { name: /12k steps/i });

    expect(twelveKButton).toHaveAttribute('aria-pressed', 'true');
    expect(tenKButton).toHaveAttribute('aria-pressed', 'false');

    // Clicking a row stages it without committing or closing.
    fireEvent.click(tenKButton);
    expect(tenKButton).toHaveAttribute('aria-pressed', 'true');
    expect(twelveKButton).toHaveAttribute('aria-pressed', 'false');
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    // Cancel closes without invoking onSelect.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Reopening resets staged selection back to selectedKey.
    rerender(
      <CalorieTargetModal
        isOpen={false}
        isClosing={false}
        onClose={onClose}
        options={SAMPLE_OPTIONS}
        selectedKey="step_range:12k"
        onSelect={onSelect}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
      />
    );
    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={onClose}
        options={SAMPLE_OPTIONS}
        selectedKey="step_range:12k"
        onSelect={onSelect}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
      />
    );

    expect(screen.getByRole('button', { name: /12k steps/i })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // Selecting 10k and clicking Save commits the option and closes.
    fireEvent.click(screen.getByRole('button', { name: /10k steps/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(SAMPLE_OPTIONS[0]);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('segments Quick Estimates only when primary step targets are present', () => {
    const liveOption = {
      id: 'live_steps',
      key: 'live_steps',
      type: 'live_steps',
      label: "Today's Steps",
      badge: 'Live',
      badgeTone: 'live',
      steps: 9420,
      targetCalories: 2940,
      tdee: 2440,
      difference: 500,
    } as CalorieTargetOption;
    const dailyTargetOption = {
      id: 'step_goal',
      key: 'step_goal',
      type: 'step_goal',
      label: 'Daily Step Target',
      steps: 10000,
      targetCalories: 2965,
      tdee: 2465,
      difference: 500,
    } as CalorieTargetOption;
    const averageOptions = [
      {
        id: 'average_steps:7d',
        key: 'average_steps:7d',
        type: 'average_steps',
        windowKey: '7d',
        badge: '7d',
        label: 'Average Steps',
        steps: 8500,
        targetCalories: 2905,
        tdee: 2405,
        difference: 500,
      },
      {
        id: 'average_steps:30d',
        key: 'average_steps:30d',
        type: 'average_steps',
        windowKey: '30d',
        badge: '30d',
        label: 'Average Steps',
        steps: 9100,
        targetCalories: 2925,
        tdee: 2425,
        difference: 500,
      },
      {
        id: 'average_steps:12m',
        key: 'average_steps:12m',
        type: 'average_steps',
        windowKey: '12m',
        badge: '12m',
        label: 'Average Steps',
        steps: 9800,
        targetCalories: 2955,
        tdee: 2455,
        difference: 500,
      },
    ] as CalorieTargetOption[];

    // Step ranges only -> no Quick Estimates divider.
    const { rerender } = renderModal({ options: SAMPLE_OPTIONS });
    expect(
      screen.queryByRole('separator', { name: 'Quick Estimates' })
    ).not.toBeInTheDocument();

    // Daily Step Target + Average Steps without Today's Steps -> divider appears and all rows render.
    const onSelect = vi.fn();
    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        options={[dailyTargetOption, ...averageOptions, ...SAMPLE_OPTIONS]}
        selectedKey="step_range:12k"
        onSelect={onSelect}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
      />
    );

    const divider = screen.getByRole('separator', { name: 'Quick Estimates' });
    expect(divider).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Daily Step Target/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Average Steps\s*7d/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Average Steps\s*30d/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Average Steps\s*12m/i })
    ).toBeInTheDocument();

    // Selecting Daily Step Target and saving commits that option.
    fireEvent.click(screen.getByRole('button', { name: /Daily Step Target/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSelect).toHaveBeenCalledWith(dailyTargetOption);

    // Selecting Average Steps 30d and saving commits that option.
    fireEvent.click(
      screen.getByRole('button', { name: /Average Steps\s*30d/i })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSelect).toHaveBeenCalledWith(averageOptions[1]);

    // Today's Steps (with Live badge) + Daily Step Target + Average Steps + Step Ranges ->
    // pinned items stay within their own section.
    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        options={[
          liveOption,
          dailyTargetOption,
          ...averageOptions,
          ...SAMPLE_OPTIONS,
        ]}
        selectedKey="live_steps"
        onSelect={vi.fn()}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
        pinnedCalorieTargets={['average_steps:30d', 'step_range:12k']}
      />
    );

    const separator = screen.getByRole('separator', {
      name: 'Quick Estimates',
    });
    const avg30Button = screen.getByRole('button', {
      name: /Average Steps\s*30d/i,
    });
    const todayButton = screen.getByRole('button', {
      name: /Today's Steps\s*Live/i,
    });
    const dailyTargetButton = screen.getByRole('button', {
      name: /Daily Step Target/i,
    });
    const twelveKButton = screen.getByRole('button', { name: /12k steps/i });
    const tenKButton = screen.getByRole('button', { name: /10k steps/i });

    const { DOCUMENT_POSITION_FOLLOWING } = window.Node;

    // Pinned Average Steps 30d floats above Today's Steps inside the top section.
    expect(
      avg30Button.compareDocumentPosition(todayButton) &
        DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // Primary step rows (including Daily Step Target) sit above the Quick Estimates divider.
    expect(
      todayButton.compareDocumentPosition(dailyTargetButton) &
        DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      dailyTargetButton.compareDocumentPosition(separator) &
        DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // Pinned 12k step range stays below Quick Estimates divider, above 10k.
    expect(
      separator.compareDocumentPosition(twelveKButton) &
        DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      twelveKButton.compareDocumentPosition(tenKButton) &
        DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // Primary options only (no step ranges) -> no dangling Quick Estimates divider.
    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={vi.fn()}
        options={[liveOption, dailyTargetOption, ...averageOptions]}
        selectedKey="live_steps"
        onSelect={vi.fn()}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
      />
    );
    expect(
      screen.queryByRole('separator', { name: 'Quick Estimates' })
    ).not.toBeInTheDocument();
  });

  it('stages the inject-steps toggle with Save/Cancel and disables it for live steps', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const onInjectStepsToTdeeChange = vi.fn();
    const liveOption = {
      id: 'live_steps',
      key: 'live_steps',
      type: 'live_steps',
      label: "Today's Steps",
      badge: 'Live',
      badgeTone: 'live',
      steps: 4500,
      targetCalories: 2700,
      tdee: 2200,
      difference: 500,
    } as CalorieTargetOption;

    const { rerender } = render(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={onClose}
        options={[liveOption, ...SAMPLE_OPTIONS]}
        selectedKey="step_range:12k"
        onSelect={onSelect}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
        injectStepsToTdee={false}
        onInjectStepsToTdeeChange={onInjectStepsToTdeeChange}
      />
    );

    const toggle = screen.getByRole('switch', {
      name: "Use target steps for today's TDEE",
    });
    expect(toggle).not.toBeDisabled();
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    // Stage toggle ON, then Cancel -> nothing committed.
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onInjectStepsToTdeeChange).not.toHaveBeenCalled();

    // Reopen, toggle ON, and Save -> committed.
    rerender(
      <CalorieTargetModal
        isOpen={false}
        isClosing={false}
        onClose={onClose}
        options={[liveOption, ...SAMPLE_OPTIONS]}
        selectedKey="step_range:12k"
        onSelect={onSelect}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
        injectStepsToTdee={false}
        onInjectStepsToTdeeChange={onInjectStepsToTdeeChange}
      />
    );
    rerender(
      <CalorieTargetModal
        isOpen
        isClosing={false}
        onClose={onClose}
        options={[liveOption, ...SAMPLE_OPTIONS]}
        selectedKey="step_range:12k"
        onSelect={onSelect}
        selectedGoal="aggressive_bulk"
        selectedDay="training"
        injectStepsToTdee={false}
        onInjectStepsToTdeeChange={onInjectStepsToTdeeChange}
      />
    );

    const reopenedToggle = screen.getByRole('switch', {
      name: "Use target steps for today's TDEE",
    });
    expect(reopenedToggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(reopenedToggle);

    // Highlighting Today's Steps (Live) greys out the switch with an info note.
    fireEvent.click(
      screen.getByRole('button', { name: /Today's Steps\s*Live/i })
    );
    expect(reopenedToggle).toBeDisabled();
    expect(reopenedToggle).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByText(/Unavailable with Today's Steps \(Live\)/i)
    ).toBeInTheDocument();

    // Switching back to a non-live target restores the staged toggle and saves.
    fireEvent.click(screen.getByRole('button', { name: /10k steps/i }));
    expect(reopenedToggle).not.toBeDisabled();
    expect(reopenedToggle).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onInjectStepsToTdeeChange).toHaveBeenCalledWith(true);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'step_range:10k' })
    );
  });
});
