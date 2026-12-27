import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAnimatedModal } from './useAnimatedModal.ts';
import { useDatedMetricEntry } from './useDatedMetricEntry.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { clampWeight } from '../utils/measurements/weight.ts';
import type { DateKey } from '../types/primitives.ts';
import type { Overrides } from '../tests/types.ts';

type Options = Parameters<typeof useDatedMetricEntry>[0];

const WEIGHT_COPY = {
  invalidDateError: 'Select a valid date.',
  invalidValueError: 'Select a valid weight.',
  editConflictError:
    'An entry already exists for this date. Edit that entry instead.',
  overwriteTitle: 'Overwrite weight entry?',
  overwriteDescription:
    'A weight entry already exists for this date. Do you want to overwrite it?',
  overwriteLabel: 'Overwrite',
  overwriteTone: 'default',
};

const TODAY = getTodayDateKey();
const PAST_DATE = '2026-01-15' as DateKey;
const OTHER_PAST_DATE = '2026-01-10' as DateKey;

const renderMetricHook = (
  overrides: Overrides<Omit<Options, 'entries'>> & {
    entries?: { date: string; weight: number }[];
  } = {}
) => {
  const onSaveEntry = overrides.onSaveEntry ?? vi.fn();
  const onDeleteEntry = overrides.onDeleteEntry ?? vi.fn();
  const onRequestOverwriteConfirm =
    overrides.onRequestOverwriteConfirm ?? vi.fn();

  const initialProps = {
    entries: [{ date: PAST_DATE, weight: 74 }],
    valueKey: 'weight',
    clampValue: clampWeight,
    addFallbackValue: 74,
    editFallbackValue: 75,
    resetFallbackValue: 75,
    defaultValue: 75,
    onSaveEntry,
    onDeleteEntry,
    onRequestOverwriteConfirm,
    copy: WEIGHT_COPY,
    ...overrides,
  };

  const view = renderHook(
    (props) => {
      const modal = useAnimatedModal();
      const entry = useDatedMetricEntry({
        ...props,
        modal,
      } as unknown as Options);
      return { modal, entry };
    },
    { initialProps }
  );

  return {
    ...view,
    onSaveEntry,
    onDeleteEntry,
    onRequestOverwriteConfirm,
  };
};

describe('useDatedMetricEntry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens add mode using prefillDate or today and latest fallback value', () => {
    const { result } = renderMetricHook({ addFallbackValue: 72.4 });

    act(() => {
      result.current.entry.openAdd('2026-02-01');
    });

    expect(result.current.modal.isOpen).toBe(true);
    expect(result.current.entry.mode).toBe('add');
    expect(result.current.entry.date).toBe('2026-02-01');
    expect(result.current.entry.value).toBe(72.4);
    expect(result.current.entry.isDateLocked).toBe(false);
    expect(result.current.entry.error).toBe('');

    act(() => {
      result.current.entry.openAdd();
    });

    expect(result.current.entry.date).toBe(TODAY);
  });

  it('opens edit mode, locks today entries, unlocks past entries, and ignores invalid entries', () => {
    const { result } = renderMetricHook();

    act(() => {
      result.current.entry.openEdit(null);
      result.current.entry.openEdit({ date: 'bad-date', weight: 70 });
    });
    expect(result.current.modal.isOpen).toBe(false);

    act(() => {
      result.current.entry.openEdit({ date: TODAY, weight: 73.2 });
    });
    expect(result.current.modal.isOpen).toBe(true);
    expect(result.current.entry.mode).toBe('edit');
    expect(result.current.entry.date).toBe(TODAY);
    expect(result.current.entry.value).toBe(73.2);
    expect(result.current.entry.originalDate).toBe(TODAY);
    expect(result.current.entry.isDateLocked).toBe(true);

    act(() => {
      result.current.entry.openEdit({ date: PAST_DATE, weight: 74 });
    });
    expect(result.current.entry.date).toBe(PAST_DATE);
    expect(result.current.entry.isDateLocked).toBe(false);
  });

  it('reports exact validation errors without saving or closing', () => {
    const { result, onSaveEntry } = renderMetricHook();

    act(() => {
      result.current.entry.openAdd('invalid-date');
    });
    act(() => {
      result.current.entry.handleSave();
    });
    expect(result.current.entry.error).toBe('Select a valid date.');
    expect(onSaveEntry).not.toHaveBeenCalled();
    expect(result.current.modal.isOpen).toBe(true);

    act(() => {
      result.current.entry.openEdit({ date: PAST_DATE, weight: NaN });
    });
    expect(result.current.entry.value).toBe(75);
    act(() => {
      result.current.entry.openAdd(OTHER_PAST_DATE);
    });
    // Force an invalid value through a hook render with NaN default/fallback
    const badValueHook = renderMetricHook({
      addFallbackValue: NaN,
      defaultValue: NaN,
    });
    act(() => {
      badValueHook.result.current.entry.openAdd(OTHER_PAST_DATE);
    });
    act(() => {
      badValueHook.result.current.entry.handleSave();
    });
    expect(badValueHook.result.current.entry.error).toBe(
      'Select a valid weight.'
    );
    expect(badValueHook.onSaveEntry).not.toHaveBeenCalled();
  });

  it('prefers the picker nextValue argument over stale draft state and falls back to draft when omitted', () => {
    const { result, onSaveEntry } = renderMetricHook();

    act(() => {
      result.current.entry.openAdd(OTHER_PAST_DATE);
    });
    act(() => {
      result.current.entry.handleSave(71.5);
    });
    expect(onSaveEntry).toHaveBeenCalledWith(
      { date: OTHER_PAST_DATE, weight: 71.5 },
      null
    );
    expect(result.current.modal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });
    act(() => {
      result.current.entry.openAdd(OTHER_PAST_DATE);
    });
    act(() => {
      result.current.entry.handleSave();
    });
    expect(onSaveEntry).toHaveBeenLastCalledWith(
      { date: OTHER_PAST_DATE, weight: 74 },
      null
    );
  });

  it('requests overwrite confirmation on add conflict and saves only when confirmed', () => {
    const { result, onSaveEntry, onRequestOverwriteConfirm } =
      renderMetricHook();

    act(() => {
      result.current.entry.openAdd(PAST_DATE);
    });
    act(() => {
      result.current.entry.handleSave(73.1);
    });

    expect(onSaveEntry).not.toHaveBeenCalled();
    expect(result.current.modal.isClosing).toBe(false);
    expect(onRequestOverwriteConfirm).toHaveBeenCalledTimes(1);

    const request = onRequestOverwriteConfirm.mock.calls[0][0];
    expect(request.title).toBe(WEIGHT_COPY.overwriteTitle);
    expect(request.description).toBe(WEIGHT_COPY.overwriteDescription);
    expect(request.label).toBe(WEIGHT_COPY.overwriteLabel);
    expect(request.tone).toBe(WEIGHT_COPY.overwriteTone);

    act(() => {
      request.onConfirm();
    });

    expect(onSaveEntry).toHaveBeenCalledWith(
      { date: PAST_DATE, weight: 73.1 },
      null
    );
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('shows inline error on edit conflict and allows saving the same original date', () => {
    const { result, onSaveEntry, onRequestOverwriteConfirm } = renderMetricHook(
      {
        entries: [
          { date: PAST_DATE, weight: 74 },
          { date: OTHER_PAST_DATE, weight: 75 },
        ],
      }
    );

    act(() => {
      result.current.entry.openEdit({ date: PAST_DATE, weight: 74 });
    });
    act(() => {
      result.current.entry.handleDateChange(OTHER_PAST_DATE);
    });
    act(() => {
      result.current.entry.handleSave(73.8);
    });

    expect(onRequestOverwriteConfirm).not.toHaveBeenCalled();
    expect(onSaveEntry).not.toHaveBeenCalled();
    expect(result.current.entry.error).toBe(WEIGHT_COPY.editConflictError);

    act(() => {
      result.current.entry.handleDateChange(PAST_DATE);
    });
    expect(result.current.entry.error).toBe('');
    act(() => {
      result.current.entry.handleSave(73.8);
    });

    expect(onSaveEntry).toHaveBeenCalledWith(
      { date: PAST_DATE, weight: 73.8 },
      PAST_DATE
    );
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('deletes by originalDate when editing and closes safely on invalid target date', () => {
    const { result, onDeleteEntry } = renderMetricHook();

    act(() => {
      result.current.entry.openEdit({ date: PAST_DATE, weight: 74 });
    });
    act(() => {
      result.current.entry.handleDateChange(OTHER_PAST_DATE);
    });
    act(() => {
      result.current.entry.handleDelete();
    });

    expect(onDeleteEntry).toHaveBeenCalledWith(PAST_DATE);
    expect(result.current.modal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });
    act(() => {
      result.current.entry.openAdd('invalid-date');
    });
    act(() => {
      result.current.entry.handleDelete();
    });
    expect(onDeleteEntry).toHaveBeenCalledTimes(1);
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('handles value changes (ignoring null clamps), clearError, and close-reset timing', () => {
    const { result, rerender } = renderMetricHook({ resetFallbackValue: 75 });

    act(() => {
      result.current.entry.openEdit({ date: PAST_DATE, weight: 74 });
    });
    act(() => {
      result.current.entry.handleValueChange(NaN);
    });
    expect(result.current.entry.value).toBe(74);

    act(() => {
      result.current.entry.handleValueChange(72.5);
    });
    expect(result.current.entry.value).toBe(72.5);

    act(() => {
      result.current.entry.handleDateChange('bad-date');
    });
    act(() => {
      result.current.entry.handleSave();
    });
    expect(result.current.entry.error).toBe('Select a valid date.');

    act(() => {
      result.current.entry.clearError();
    });
    expect(result.current.entry.error).toBe('');

    act(() => {
      result.current.entry.handleSave();
    });
    expect(result.current.entry.error).toBe('Select a valid date.');

    act(() => {
      result.current.modal.requestClose();
    });
    // Still closing: retain edit state and error for the 180ms animation window.
    expect(result.current.modal.isClosing).toBe(true);
    expect(result.current.entry.mode).toBe('edit');
    expect(result.current.entry.value).toBe(72.5);
    expect(result.current.entry.error).toBe('Select a valid date.');

    rerender({
      entries: [{ date: PAST_DATE, weight: 74 }],
      valueKey: 'weight',
      clampValue: clampWeight,
      addFallbackValue: 74,
      editFallbackValue: 75,
      resetFallbackValue: 80,
      defaultValue: 75,
      onSaveEntry: vi.fn(),
      onDeleteEntry: vi.fn(),
      onRequestOverwriteConfirm: vi.fn(),
      copy: WEIGHT_COPY,
    });

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(result.current.modal.isOpen).toBe(false);
    expect(result.current.modal.isClosing).toBe(false);
    expect(result.current.entry.mode).toBe('add');
    expect(result.current.entry.date).toBe(TODAY);
    expect(result.current.entry.value).toBe(80);
    expect(result.current.entry.originalDate).toBe(null);
    expect(result.current.entry.isDateLocked).toBe(false);
    expect(result.current.entry.error).toBe('');
  });
});
