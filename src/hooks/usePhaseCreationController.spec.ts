import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { createUnitFormatter } from '../utils/units/unitFormatter.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import { usePhaseCreationController } from './usePhaseCreationController.ts';
import type { GoalKey } from '../types/phases.ts';
import type { Overrides } from '../tests/types.ts';
import type { PhaseTemplate } from '../constants/phases/phaseTemplates.ts';

type Options = Parameters<typeof usePhaseCreationController>[0];

const METRIC_UNITS = createUnitFormatter({});
const STONE_UNITS = createUnitFormatter({ bodyWeight: 'st' });

const renderPhaseCreation = (overrides: Overrides<Options> = {}) => {
  const onCreatePhase = overrides.onCreatePhase ?? vi.fn();
  const initialProps = {
    units: METRIC_UNITS,
    bodyFatTrackingEnabled: true,
    userWeight: 80,
    latestWeight: 79,
    latestBodyFat: 18,
    ...overrides,
    onCreatePhase,
  };

  const view = renderHook(
    (props) => {
      const modal = useAnimatedModal(false, 180);
      const controller = usePhaseCreationController({
        ...props,
        modal,
      } as unknown as Options);
      return { modal, controller };
    },
    { initialProps }
  );

  return { ...view, onCreatePhase, initialProps };
};

describe('usePhaseCreationController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens with fresh defaults, updates fields, and clears endDate when switching to goal mode', () => {
    const { result } = renderPhaseCreation();

    act(() => {
      result.current.controller.open();
    });
    expect(result.current.modal.isOpen).toBe(true);
    expect(result.current.controller.error).toBe('');
    expect(result.current.controller.draft.creationMode).toBe('goal');

    act(() => {
      result.current.controller.setCreationMode('target');
      result.current.controller.setField('name', 'Summer Cut');
      result.current.controller.setField('endDate', '2027-06-01');
    });
    expect(result.current.controller.draft.creationMode).toBe('target');
    expect(result.current.controller.draft.endDate).toBe('2027-06-01');

    act(() => {
      result.current.controller.setCreationMode('goal');
    });
    expect(result.current.controller.draft.creationMode).toBe('goal');
    expect(result.current.controller.draft.endDate).toBe('');
  });

  it('validates name, dates, weight bounds (metric & stone), and body fat bounds', () => {
    const { result, onCreatePhase, rerender, initialProps } =
      renderPhaseCreation();

    act(() => {
      result.current.controller.open();
    });

    // Empty name
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe('Please enter a phase name');

    // Empty start date
    act(() => {
      result.current.controller.setField('name', 'Test Phase');
      result.current.controller.setField('startDate', '');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe('Please select a start date');

    // End date before start date
    act(() => {
      result.current.controller.setField('startDate', '2026-06-10');
      result.current.controller.setField('endDate', '2026-06-01');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe(
      'End date must be after start date'
    );

    // Weight bounds in metric
    act(() => {
      result.current.controller.setField('endDate', '2026-08-10');
      result.current.controller.setField('targetWeight', '10');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toContain(
      'Target weight must be between'
    );

    // Weight bounds in stone units
    rerender({ ...initialProps, units: STONE_UNITS });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toContain('st');

    // Body fat bounds
    act(() => {
      result.current.controller.setField('targetWeight', '');
      result.current.controller.setField('targetBodyFat', '105');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe(
      'Target body fat must be between 1 and 99%'
    );
    expect(onCreatePhase).not.toHaveBeenCalled();
  });

  it('validates target mode endDate, required metrics, and aggressiveness, then creates target phase', () => {
    const { result, onCreatePhase } = renderPhaseCreation({
      latestWeight: 80,
      userWeight: 80,
      bodyFatTrackingEnabled: false,
    });

    act(() => {
      result.current.controller.open();
      result.current.controller.setField('name', 'Target Cut');
      result.current.controller.setField('startDate', '2026-01-01');
      result.current.controller.setCreationMode('target');
    });

    // Requires end date
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe(
      'Target mode requires an end date.'
    );

    // Requires target weight when body fat tracking is disabled
    act(() => {
      result.current.controller.setField('endDate', '2026-04-01');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe(
      'Set a target weight for target mode.'
    );

    // Blocked aggressiveness (10kg loss in 7 days)
    act(() => {
      result.current.controller.setField('endDate', '2026-01-08');
      result.current.controller.setField('targetWeight', '70');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe(
      'Selected target/date pair is too aggressive. Choose a less aggressive pace or a longer timeline.'
    );

    // Valid target plan
    act(() => {
      result.current.controller.setField('endDate', '2026-05-01');
      result.current.controller.setField('targetWeight', '75');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onCreatePhase).toHaveBeenCalledTimes(1);
    expect(onCreatePhase.mock.calls[0][0]).toMatchObject({
      name: 'Target Cut',
      startDate: '2026-01-01',
      endDate: '2026-05-01',
      creationMode: 'target',
      targetWeight: 75,
      targetBodyFat: null,
    });
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('applies templates and retains state through 179ms of close animation before resetting at 180ms', () => {
    const { result, onCreatePhase } = renderPhaseCreation({
      latestWeight: 82,
    });

    act(() => {
      result.current.controller.open();
      result.current.controller.handleTemplateSelect(null);
      result.current.controller.handleTemplateSelect({
        defaultName: 'Lean Bulk',
        creationMode: 'goal',
        suggestedDuration: 90,
        goalType: 'lean_bulk' as GoalKey,
        targetWeightChange: 3,
      } as PhaseTemplate);
    });
    expect(result.current.controller.draft.name).toBe('Lean Bulk');
    expect(result.current.controller.draft.creationMode).toBe('goal');
    expect(result.current.controller.draft.startDate).toBe(getTodayDateKey());
    expect(result.current.controller.draft.targetWeight).toBe('85');
    expect(result.current.controller.error).toBe('');

    act(() => {
      result.current.controller.setField('goalType', 'invalid_goal' as GoalKey);
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe('Please select a valid goal.');
    expect(onCreatePhase).not.toHaveBeenCalled();

    act(() => {
      result.current.modal.requestClose();
    });
    act(() => {
      vi.advanceTimersByTime(179);
    });
    expect(result.current.controller.draft.name).toBe('Lean Bulk');
    expect(result.current.controller.error).toBe('Please select a valid goal.');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.modal.isOpen).toBe(false);
    expect(result.current.controller.draft.name).toBe('');
    expect(result.current.controller.error).toBe('');
  });
});
