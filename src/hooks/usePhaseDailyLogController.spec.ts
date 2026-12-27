import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTodayDateKey } from '../utils/data/dateKeys';
import { useAnimatedModal } from './useAnimatedModal';
import { usePhaseDailyLogController } from './usePhaseDailyLogController';
import type { DateKey } from '../types/primitives.ts';
import type { Overrides } from '../tests/types.ts';
import type { PhaseDailyLog } from '../types/phases.ts';

type Options = Parameters<typeof usePhaseDailyLogController>[0];

const TODAY = getTodayDateKey();
const PAST_DATE = '2026-01-20' as DateKey;
const FUTURE_DATE = '2099-05-01' as DateKey;
const PHASE = { id: 'phase-1', name: 'Spring Cut' };

const renderDailyLog = (overrides: Overrides<Options> = {}) => {
  const callbacks = {
    onAddDailyLog: overrides.onAddDailyLog ?? vi.fn(),
    onUpdateDailyLog: overrides.onUpdateDailyLog ?? vi.fn(),
    onDeleteDailyLog: overrides.onDeleteDailyLog ?? vi.fn(),
    onRequestConfirmAction: overrides.onRequestConfirmAction ?? vi.fn(),
    onNavigateToTrackerDate: overrides.onNavigateToTrackerDate ?? vi.fn(),
  };

  const initialProps = {
    selectedPhase: PHASE,
    nutritionData: {
      [PAST_DATE]: { breakfast: [{ id: '1', name: 'Eggs', calories: 200 }] },
    },
    weightEntries: [{ date: PAST_DATE, weight: 78 }],
    bodyFatEntries: [{ date: PAST_DATE, bodyFat: 16 }],
    ...overrides,
    ...callbacks,
  };

  const view = renderHook(
    (props) => {
      const modal = useAnimatedModal(false, 180);
      const controller = usePhaseDailyLogController({
        ...props,
        modal,
      } as unknown as Options);
      return { modal, controller };
    },
    { initialProps }
  );

  return { ...view, ...callbacks, initialProps };
};

describe('usePhaseDailyLogController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens add mode, auto-links matching refs on save, and calls onAddDailyLog', () => {
    const { result, onAddDailyLog } = renderDailyLog();

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
    });
    expect(result.current.modal.isOpen).toBe(true);
    expect(result.current.controller.mode).toBe('add');
    expect(result.current.controller.isDateLocked).toBe(false);
    expect(result.current.controller.nutritionRef).toBe(PAST_DATE);

    act(() => {
      result.current.controller.setNotes('  Strong session  ');
      result.current.controller.setCompleted(true);
    });
    act(() => {
      result.current.controller.handleSave();
    });

    expect(onAddDailyLog).toHaveBeenCalledWith('phase-1', PAST_DATE, {
      weightRef: PAST_DATE,
      bodyFatRef: PAST_DATE,
      nutritionRef: PAST_DATE,
      notes: 'Strong session',
      completed: true,
    });
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('opens edit mode with locked date, updates on save, and validates missing phase/date', () => {
    const { result, onUpdateDailyLog, rerender, initialProps } =
      renderDailyLog();

    act(() => {
      result.current.controller.openEdit(null);
    });
    expect(result.current.modal.isOpen).toBe(false);

    act(() => {
      result.current.controller.openEdit({
        date: PAST_DATE,
        weightRef: '2026-01-19',
        bodyFatRef: '2026-01-19',
        notes: 'Initial note',
        completed: false,
      } as PhaseDailyLog);
    });
    expect(result.current.controller.mode).toBe('edit');
    expect(result.current.controller.isDateLocked).toBe(true);
    expect(result.current.controller.nutritionRef).toBe(PAST_DATE);

    act(() => {
      result.current.controller.setNotes('Updated note');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onUpdateDailyLog).toHaveBeenCalledWith(
      'phase-1',
      PAST_DATE,
      expect.objectContaining({ notes: 'Updated note' })
    );

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Missing date error
    act(() => {
      result.current.controller.openAdd(PAST_DATE);
      result.current.controller.setDate('');
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe('Please select a date');

    // Missing phase error
    rerender({ ...initialProps, selectedPhase: null });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(result.current.controller.error).toBe('No phase selected');
  });

  it('navigates to Tracker clamped to today and requires confirmation before deleting', () => {
    const {
      result,
      onNavigateToTrackerDate,
      onRequestConfirmAction,
      onDeleteDailyLog,
    } = renderDailyLog();

    act(() => {
      result.current.controller.openAdd(FUTURE_DATE);
    });
    act(() => {
      result.current.controller.handleManageNutrition();
    });
    expect(onNavigateToTrackerDate).toHaveBeenCalledWith(TODAY);
    expect(result.current.modal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    act(() => {
      result.current.controller.openEdit({
        date: PAST_DATE,
        notes: 'x',
      } as PhaseDailyLog);
    });
    act(() => {
      result.current.controller.handleDelete();
    });
    expect(onRequestConfirmAction).toHaveBeenCalledTimes(1);
    const req = onRequestConfirmAction.mock.calls[0][0];
    expect(req.title).toBe('Delete Daily Log');
    expect(req.description).toBe(
      `Are you sure you want to delete the daily log for ${PAST_DATE}? This action cannot be undone.`
    );
    expect(req.label).toBe('Delete');
    expect(req.tone).toBe('danger');
    expect(onDeleteDailyLog).not.toHaveBeenCalled();

    act(() => {
      req.onConfirm();
    });
    expect(onDeleteDailyLog).toHaveBeenCalledWith('phase-1', PAST_DATE);
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('retains state through 179ms of close animation then resets to idle defaults at 180ms', () => {
    const { result } = renderDailyLog();

    act(() => {
      result.current.controller.openEdit({
        date: PAST_DATE,
        notes: 'Keep during close',
        completed: true,
      } as PhaseDailyLog);
    });
    act(() => {
      result.current.modal.requestClose();
    });

    act(() => {
      vi.advanceTimersByTime(179);
    });
    expect(result.current.controller.mode).toBe('edit');
    expect(result.current.controller.notes).toBe('Keep during close');
    expect(result.current.controller.isDateLocked).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.modal.isOpen).toBe(false);
    expect(result.current.controller.mode).toBe('add');
    expect(result.current.controller.date).toBe(TODAY);
    expect(result.current.controller.notes).toBe('');
    expect(result.current.controller.completed).toBe(false);
    expect(result.current.controller.isDateLocked).toBe(false);
  });
});
