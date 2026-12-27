import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_RESTING_HEART_RATE_BPM } from '../constants/health/heartRate.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import { useRestingHeartRateEntry } from './useRestingHeartRateEntry.ts';
import type { HeartRateEntry } from '../types/measurements.ts';
import type { Loose, Overrides } from '../tests/types.ts';

type Options = Parameters<typeof useRestingHeartRateEntry>[0];

const TODAY = getTodayDateKey();
const PAST_DATE = '2026-01-14';
const WATCH_DATE = '2026-01-15';

const renderRestingHr = (
  entries: Loose<HeartRateEntry>[] = [],
  overrides: Overrides<Options> = {}
) => {
  const callbacks = {
    getHeartRateEntries: overrides.getHeartRateEntries ?? vi.fn(() => entries),
    onSaveManualRestingHeartRate:
      overrides.onSaveManualRestingHeartRate ?? vi.fn(),
    onRequestConfirmAction: overrides.onRequestConfirmAction ?? vi.fn(),
  };

  const view = renderHook(() => {
    const modal = useAnimatedModal(false, 180);
    const hr = useRestingHeartRateEntry({
      ...callbacks,
      modal,
    } as unknown as Options);
    return { modal, hr };
  });

  return { ...view, ...callbacks };
};

describe('useRestingHeartRateEntry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens add/edit drafts, treats watch-only days as add, and increments version on every open', () => {
    const entries = [
      { date: PAST_DATE, restingHr: 56, restingHrMethod: 'manual' },
      { date: WATCH_DATE, restingHr: 59, restingHrMethod: 'healthConnect' },
    ];
    const { result } = renderRestingHr(entries);

    act(() => {
      result.current.hr.openAdd();
    });
    expect(result.current.modal.isOpen).toBe(true);
    expect(result.current.hr.entry).toEqual({
      version: 1,
      mode: 'add',
      date: TODAY,
      originalDate: null,
      bpm: DEFAULT_RESTING_HEART_RATE_BPM,
      error: '',
    });

    // Manual entry opened with edit mode
    act(() => {
      result.current.hr.openEdit(PAST_DATE);
    });
    expect(result.current.hr.entry).toEqual({
      version: 2,
      mode: 'edit',
      date: PAST_DATE,
      originalDate: PAST_DATE,
      bpm: 56,
      error: '',
    });

    // Watch-only entry opened with wantsEdit still opens as 'add' pre-filled with watch bpm
    act(() => {
      result.current.hr.openEdit(WATCH_DATE);
    });
    expect(result.current.hr.entry).toEqual({
      version: 3,
      mode: 'add',
      date: WATCH_DATE,
      originalDate: null,
      bpm: 59,
      error: '',
    });
  });

  it('prefers nextBpm over stale draft, enforces 30-120 bpm bounds, and validates dates', () => {
    const { result, onSaveManualRestingHeartRate } = renderRestingHr();

    act(() => {
      result.current.hr.openAdd(PAST_DATE);
    });
    act(() => {
      result.current.hr.handleSave(200);
    });
    expect(result.current.hr.entry.error).toBe(
      'Select a valid resting heart rate.'
    );
    expect(onSaveManualRestingHeartRate).not.toHaveBeenCalled();

    act(() => {
      result.current.hr.handleSave(52);
    });
    expect(onSaveManualRestingHeartRate).toHaveBeenCalledWith(PAST_DATE, 52);
    expect(result.current.modal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Out-of-range bpm changes are ignored; valid changes clear error
    act(() => {
      result.current.hr.openAdd(PAST_DATE);
      result.current.hr.handleBpmChange(20);
      result.current.hr.handleBpmChange(150);
    });
    expect(result.current.hr.entry.bpm).toBe(DEFAULT_RESTING_HEART_RATE_BPM);

    act(() => {
      result.current.hr.handleBpmChange(58);
      result.current.hr.handleDateChange('');
    });
    expect(result.current.hr.entry.bpm).toBe(58);
    expect(result.current.hr.entry.date).toBe(PAST_DATE);

    act(() => {
      result.current.hr.handleDateChange('bad-date');
    });
    act(() => {
      result.current.hr.handleSave();
    });
    expect(result.current.hr.entry.error).toBe('Select a valid date.');
  });

  it('confirms overwrite only for manual conflicts (not watch-only or same edit date) and deletes cleanly', () => {
    const entries = [
      { date: PAST_DATE, restingHr: 56, restingHrMethod: 'manual' },
      { date: WATCH_DATE, restingHr: 59, restingHrMethod: 'healthConnect' },
    ];
    const { result, onRequestConfirmAction, onSaveManualRestingHeartRate } =
      renderRestingHr(entries);

    // Watch-only date saves without conflict
    act(() => {
      result.current.hr.openAdd(WATCH_DATE);
    });
    act(() => {
      result.current.hr.handleSave(57);
    });
    expect(onRequestConfirmAction).not.toHaveBeenCalled();
    expect(onSaveManualRestingHeartRate).toHaveBeenCalledWith(WATCH_DATE, 57);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Adding on a date with existing manual reading requests confirmation
    act(() => {
      result.current.hr.openAdd(PAST_DATE);
    });
    act(() => {
      result.current.hr.handleSave(54);
    });
    expect(onRequestConfirmAction).toHaveBeenCalledTimes(1);
    const req = onRequestConfirmAction.mock.calls[0][0];
    expect(req.title).toBe('Overwrite resting heart rate?');
    expect(req.description).toBe(
      'A manual reading already exists for this date. Do you want to overwrite it?'
    );
    expect(req.label).toBe('Overwrite');
    expect(req.tone).toBe('default');

    act(() => {
      req.onConfirm();
    });
    expect(onSaveManualRestingHeartRate).toHaveBeenLastCalledWith(
      PAST_DATE,
      54
    );

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Editing same date saves directly without conflict, and delete sends null
    act(() => {
      result.current.hr.openEdit(PAST_DATE);
    });
    act(() => {
      result.current.hr.handleSave(55);
    });
    expect(onRequestConfirmAction).toHaveBeenCalledTimes(1);
    expect(onSaveManualRestingHeartRate).toHaveBeenLastCalledWith(
      PAST_DATE,
      55
    );

    act(() => {
      vi.advanceTimersByTime(180);
    });
    act(() => {
      result.current.hr.openEdit(PAST_DATE);
    });
    act(() => {
      result.current.hr.handleDelete();
    });
    expect(onSaveManualRestingHeartRate).toHaveBeenLastCalledWith(
      PAST_DATE,
      null
    );
    expect(result.current.modal.isClosing).toBe(true);
  });
});
