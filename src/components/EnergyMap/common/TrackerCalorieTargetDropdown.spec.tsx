import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrackerCalorieTargetDropdown } from './TrackerCalorieTargetDropdown';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore';
import { getDefaultEnergyMapData } from '../../../utils/data/storage';
import { DEFAULT_UNIT_PREFERENCES } from '../../../constants/units/units';
import { closeTopmostStackedModal } from '../../../utils/visuals/modalStack';
import type { CalorieTargetOption } from '../../../hooks/useCalorieTargetAndBreakdown.ts';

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

const renderDropdown = (overrides = {}) => {
  const props = {
    isOpen: true,
    onClose: vi.fn(),
    anchorRef: { current: null },
    options: SAMPLE_OPTIONS,
    selectedKey: 'step_range:12k',
    onSelect: vi.fn(),
    reducedMotion: true,
    ...overrides,
  };
  return { ...render(<TrackerCalorieTargetDropdown {...props} />), props };
};

describe('TrackerCalorieTargetDropdown', () => {
  beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true;
    seedStore();
  });

  afterEach(() => {
    MotionGlobalConfig.skipAnimations = false;
    seedStore();
  });

  it('renders nothing into document.body when closed', () => {
    renderDropdown({ isOpen: false });

    expect(
      screen.queryByRole('dialog', { name: 'Calorie target selector' })
    ).toBeNull();
    expect(screen.queryByTestId('calorie-target-backdrop')).toBeNull();
  });

  it('groups tracked options above Quick Estimates and sorts pinned items first per section', () => {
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
    };
    const dailyTargetOption = {
      id: 'step_goal',
      key: 'step_goal',
      type: 'step_goal',
      label: 'Daily Step Target',
      steps: 10000,
      targetCalories: 2965,
      tdee: 2465,
      difference: 500,
    };
    const averageOption = {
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
    };

    renderDropdown({
      options: [
        liveOption,
        dailyTargetOption,
        averageOption,
        ...SAMPLE_OPTIONS,
      ],
      selectedKey: 'live_steps',
      pinnedCalorieTargets: ['average_steps:30d', 'step_range:12k'],
    });

    const listbox = screen.getByRole('listbox', {
      name: 'Calorie target options',
    });
    const separator = within(listbox).getByRole('separator', {
      name: 'Quick Estimates',
    });
    const avg30 = within(listbox).getByRole('option', {
      name: /Average Steps\s*30d/i,
    });
    const todayLive = within(listbox).getByRole('option', {
      name: /Today's Steps\s*Live/i,
    });
    const dailyGoal = within(listbox).getByRole('option', {
      name: /Daily Step Target/i,
    });
    const twelveK = within(listbox).getByRole('option', {
      name: /12k steps/i,
    });
    const tenK = within(listbox).getByRole('option', {
      name: /10k steps/i,
    });

    expect(todayLive).toHaveAttribute('aria-selected', 'true');
    expect(tenK).toHaveAttribute('aria-selected', 'false');

    const { DOCUMENT_POSITION_FOLLOWING } = window.Node;
    expect(
      avg30.compareDocumentPosition(todayLive) & DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      todayLive.compareDocumentPosition(dailyGoal) & DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      dailyGoal.compareDocumentPosition(separator) & DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      separator.compareDocumentPosition(twelveK) & DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      twelveK.compareDocumentPosition(tenK) & DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('displays ±tolerance bands in active units and updates with custom tolerance', () => {
    seedStore({
      onTargetToleranceKcal: 150,
      unitPreferences: { ...DEFAULT_UNIT_PREFERENCES, energy: 'kJ' },
    });

    renderDropdown({
      options: [
        {
          id: 'step_range:10k',
          key: 'step_range:10k',
          type: 'step_range',
          label: 'Step Range',
          steps: '10k',
          targetCalories: 2000,
          tdee: 2000,
          difference: 0,
        },
      ],
      selectedKey: 'step_range:10k',
    });

    // 2,000 kcal ± 150 -> 1,850 – 2,150 kcal -> 7,740 – 8,996 kJ
    expect(
      screen.getByTestId('calorie-target-dropdown-range')
    ).toHaveTextContent('(7,740 – 8,996)');
    expect(screen.getByText('±628 kJ band')).toBeInTheDocument();
  });

  it('selects a different target in one tap and avoids redundant onSelect for the current option', () => {
    const { props } = renderDropdown();

    fireEvent.click(screen.getByRole('option', { name: /10k steps/i }));
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onSelect).toHaveBeenCalledWith(SAMPLE_OPTIONS[0]);
    expect(props.onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('option', { name: /12k steps/i }));
    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(2);
  });

  it('dismisses on backdrop click, Escape key (restoring focus), and modal stack back', () => {
    const triggerButton = document.createElement('button');
    document.body.appendChild(triggerButton);
    const focusSpy = vi.spyOn(triggerButton, 'focus');

    const { props, unmount } = renderDropdown({
      anchorRef: { current: triggerButton },
    });

    fireEvent.click(screen.getByTestId('calorie-target-backdrop'));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(focusSpy).toHaveBeenCalledTimes(1);

    act(() => {
      closeTopmostStackedModal();
    });
    expect(props.onClose).toHaveBeenCalledTimes(3);

    unmount();
    triggerButton.remove();
  });

  it('supports ArrowDown, ArrowUp, Home, and End keyboard navigation', () => {
    renderDropdown();

    const dialog = screen.getByRole('dialog', {
      name: 'Calorie target selector',
    });
    const options = screen.getAllByRole('option');

    options[0].focus();
    expect(document.activeElement).toBe(options[0]);

    fireEvent.keyDown(dialog, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(options[1]);

    fireEvent.keyDown(dialog, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(options[0]);

    fireEvent.keyDown(dialog, { key: 'End' });
    expect(document.activeElement).toBe(options[1]);

    fireEvent.keyDown(dialog, { key: 'Home' });
    expect(document.activeElement).toBe(options[0]);
  });

  it('delegates Ranges and Options footer buttons after closing the dropdown', () => {
    const onManageStepRanges = vi.fn();
    const onOpenFullModal = vi.fn();
    const { props } = renderDropdown({
      onManageStepRanges,
      onOpenFullModal,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Manage step ranges' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(onManageStepRanges).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'Open calorie target options' })
    );
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(onOpenFullModal).toHaveBeenCalledTimes(1);
  });

  it('renders an empty state with Manage Step Ranges CTA when options are empty', async () => {
    const onManageStepRanges = vi.fn();
    const { props, rerender } = renderDropdown({
      options: [],
      selectedKey: null,
      onManageStepRanges,
    });

    expect(
      screen.getByText('No calorie targets available')
    ).toBeInTheDocument();

    const listbox = screen.getByRole('listbox', {
      name: 'Calorie target options',
    });
    fireEvent.click(
      within(listbox).getByRole('button', { name: 'Manage Step Ranges' })
    );
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(onManageStepRanges).toHaveBeenCalledTimes(1);

    rerender(
      <TrackerCalorieTargetDropdown
        isOpen={false}
        onClose={props.onClose}
        anchorRef={props.anchorRef}
        options={[]}
        selectedKey={null}
        onSelect={props.onSelect}
        reducedMotion
      />
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Calorie target selector' })
      ).toBeNull()
    );
  });
});
