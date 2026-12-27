import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PreferencesMock } from '../tests/mocks/capacitor.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { getTimeOfDayFromEpochMs } from '../utils/formatting/time.ts';
import { toLocalDateKey } from '../utils/healthConnectWindow.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import { useCardioSessionController } from './useCardioSessionController.ts';
import type { DateKey } from '../types/primitives.ts';
import type { Overrides } from '../tests/types.ts';
import type { LiveRecordingSummary } from '../utils/calculations/sessionHeartRate.ts';

type Options = Parameters<typeof useCardioSessionController>[0];

const CARDIO_TYPES = {
  treadmill_walk: { label: 'Treadmill Walk', ambulatory: true },
  running: { label: 'Running', ambulatory: true },
  cycling: { label: 'Cycling', ambulatory: false },
};

const TODAY = getTodayDateKey();
const PAST_DATE = '2026-01-15' as DateKey;
const FUTURE_DATE = '2099-12-31' as DateKey;

const renderCardioController = (overrides: Overrides<Options> = {}) => {
  const callbacks = {
    onUserDataChange: overrides.onUserDataChange ?? vi.fn(),
    onAddCardioSession: overrides.onAddCardioSession ?? vi.fn(),
    onUpdateCardioSession: overrides.onUpdateCardioSession ?? vi.fn(),
    onRemoveCardioSession: overrides.onRemoveCardioSession ?? vi.fn(),
    onAddCardioFavourite: overrides.onAddCardioFavourite ?? vi.fn(),
    onRemoveCardioFavourite: overrides.onRemoveCardioFavourite ?? vi.fn(),
    onRequestConfirmAction: overrides.onRequestConfirmAction ?? vi.fn(),
    onOpenTimePicker: overrides.onOpenTimePicker ?? vi.fn(),
  };

  const initialProps = {
    cardioSessions: [],
    cardioTypes: CARDIO_TYPES,
    lastSelectedCardioType: 'running',
    ...overrides,
    ...callbacks,
  };

  const view = renderHook(
    (props) => {
      const cardioModal = useAnimatedModal();
      const cardioFavouritesModal = useAnimatedModal();
      const cardioFavouriteEditorModal = useAnimatedModal();
      const controller = useCardioSessionController({
        ...props,
        cardioModal,
        cardioFavouritesModal,
        cardioFavouriteEditorModal,
      } as unknown as Options);
      return {
        cardioModal,
        cardioFavouritesModal,
        cardioFavouriteEditorModal,
        controller,
      };
    },
    { initialProps }
  );

  return { ...view, ...callbacks, initialProps };
};

describe('useCardioSessionController', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    await PreferencesMock.clear();
    PreferencesMock.set.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens add mode with lastSelectedCardioType defaults and resolves date fallbacks', () => {
    const { result } = renderCardioController({
      lastSelectedCardioType: 'cycling',
    });

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
    });

    expect(result.current.cardioModal.isOpen).toBe(true);
    expect(result.current.controller.mode).toBe('add');
    expect(result.current.controller.editingId).toBe(null);
    expect(result.current.controller.showFavouritesButton).toBe(true);
    expect(result.current.controller.draft.type).toBe('cycling');
    expect(result.current.controller.draft.date).toBe(PAST_DATE);
    expect(result.current.controller.draft.stepOverlapEnabled).toBe(false);

    act(() => {
      result.current.controller.openAdd({ type: 'click' });
    });
    expect(result.current.controller.draft.date).toBe(TODAY);

    act(() => {
      result.current.controller.openAdd('not-a-date');
    });
    expect(result.current.controller.draft.date).toBe(TODAY);
  });

  it('opens edit mode hydrating HR fields, stepOverlapEnabled, and startTime fallback while ignoring missing IDs', () => {
    const startedAt = new Date(2026, 0, 15, 7, 45, 0).getTime();
    const expectedFallbackTime = getTimeOfDayFromEpochMs(startedAt, '12:00');
    const sessions = [
      {
        id: 'hr-cycle',
        date: PAST_DATE,
        type: 'cycling',
        startedAt,
        activeDurationSeconds: 2400,
        intensity: 'vigorous',
        effortType: 'heartRate',
        averageHeartRate: 152,
        stepOverlapEnabled: true,
      },
      {
        id: 'int-run',
        date: PAST_DATE,
        type: 'running',
        startTime: '06:30',
        activeDurationSeconds: 1500,
        intensity: 'moderate',
        effortType: 'intensity',
        averageHeartRate: 165,
      },
    ];

    const { result } = renderCardioController({ cardioSessions: sessions });

    act(() => {
      result.current.controller.openEdit('missing-id');
    });
    expect(result.current.cardioModal.isOpen).toBe(false);

    act(() => {
      result.current.controller.openEdit('hr-cycle');
    });
    expect(result.current.cardioModal.isOpen).toBe(true);
    expect(result.current.controller.mode).toBe('edit');
    expect(result.current.controller.editingId).toBe('hr-cycle');
    expect(result.current.controller.showFavouritesButton).toBe(false);
    expect(result.current.controller.draft.startTime).toBe(
      expectedFallbackTime
    );
    expect(result.current.controller.draft.effortType).toBe('heartRate');
    expect(result.current.controller.draft.averageHeartRate).toBe(152);
    expect(result.current.controller.draft.stepOverlapEnabled).toBe(false);

    act(() => {
      result.current.controller.openEdit('int-run');
    });
    expect(result.current.controller.editingId).toBe('int-run');
    expect(result.current.controller.draft.startTime).toBe('06:30');
    expect(result.current.controller.draft.averageHeartRate).toBe('');
    expect(result.current.controller.draft.stepOverlapEnabled).toBe(true);
  });

  it('handles object/functional draft updates and persists lastSelectedCardioType only on type change', () => {
    const { result, onUserDataChange } = renderCardioController({
      lastSelectedCardioType: 'running',
    });

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
    });

    act(() => {
      result.current.controller.handleDraftChange(null);
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 2700,
      }));
    });
    expect(result.current.controller.draft.type).toBe('running');
    expect(result.current.controller.draft.activeDurationSeconds).toBe(2700);
    expect(onUserDataChange).not.toHaveBeenCalled();
    expect(PreferencesMock.set).not.toHaveBeenCalled();

    act(() => {
      result.current.controller.handleDraftChange({
        ...result.current.controller.draft,
        type: 'cycling',
      });
    });
    expect(result.current.controller.draft.type).toBe('cycling');
    expect(onUserDataChange).toHaveBeenCalledWith(
      'lastSelectedCardioType',
      'cycling'
    );
    expect(PreferencesMock.set).toHaveBeenCalledWith({
      key: 'energyMapLastSelectedCardioType',
      value: 'cycling',
    });

    onUserDataChange.mockClear();
    PreferencesMock.set.mockClear();

    act(() => {
      result.current.controller.handleFavouriteDraftChange((prev) => ({
        ...prev,
        type: 'treadmill_walk',
      }));
    });
    expect(onUserDataChange).toHaveBeenCalledWith(
      'lastSelectedCardioType',
      'treadmill_walk'
    );
    expect(PreferencesMock.set).toHaveBeenCalledWith({
      key: 'energyMapLastSelectedCardioType',
      value: 'treadmill_walk',
    });
  });

  it('validates invalid and future drafts on save and routes add vs edit', () => {
    const existing = {
      id: 'c-1',
      date: PAST_DATE,
      type: 'running',
      startTime: '08:00',
      activeDurationSeconds: 1800,
      intensity: 'moderate',
      effortType: 'intensity',
    };
    const { result, onAddCardioSession, onUpdateCardioSession } =
      renderCardioController({ cardioSessions: [existing] });

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
    });
    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 0,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onAddCardioSession).not.toHaveBeenCalled();
    expect(result.current.cardioModal.isClosing).toBe(false);

    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 2100,
        date: FUTURE_DATE,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onAddCardioSession).not.toHaveBeenCalled();
    expect(result.current.cardioModal.isClosing).toBe(false);

    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        date: PAST_DATE,
        effortType: 'heartRate',
        averageHeartRate: 145,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onAddCardioSession).toHaveBeenCalledTimes(1);
    expect(onAddCardioSession.mock.calls[0][0]).toMatchObject({
      date: PAST_DATE,
      activeDurationSeconds: 2100,
      effortType: 'heartRate',
      averageHeartRate: 145,
    });
    expect(result.current.cardioModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    act(() => {
      result.current.controller.openEdit('c-1');
    });
    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 3000,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onUpdateCardioSession).toHaveBeenCalledTimes(1);
    expect(onUpdateCardioSession.mock.calls[0][0]).toBe('c-1');
    expect(onUpdateCardioSession.mock.calls[0][1]).toMatchObject({
      date: PAST_DATE,
      activeDurationSeconds: 3000,
    });
    expect(result.current.cardioModal.isClosing).toBe(true);
  });

  it('requests delete confirmation with exact copy and deletes only on confirm', () => {
    const sessions = [
      { id: 's-1', type: 'running', activeDurationSeconds: 2520 },
      { id: 's-2', type: 'unknown_type', activeDurationSeconds: 0 },
    ];
    const { result, onRequestConfirmAction, onRemoveCardioSession } =
      renderCardioController({ cardioSessions: sessions });

    act(() => {
      result.current.controller.requestDelete('missing');
    });
    expect(onRequestConfirmAction).not.toHaveBeenCalled();

    act(() => {
      result.current.controller.requestDelete('s-1');
    });
    expect(onRequestConfirmAction).toHaveBeenCalledTimes(1);
    const firstCall = onRequestConfirmAction.mock.calls[0][0];
    expect(firstCall.title).toBe('Delete Cardio Session');
    expect(firstCall.description).toBe(
      'Are you sure you want to delete Running (42 min)? This action cannot be undone.'
    );
    expect(firstCall.label).toBe('Delete');
    expect(firstCall.tone).toBe('danger');
    expect(onRemoveCardioSession).not.toHaveBeenCalled();

    act(() => {
      firstCall.onConfirm();
    });
    expect(onRemoveCardioSession).toHaveBeenCalledWith('s-1');

    act(() => {
      result.current.controller.requestDelete('s-2');
    });
    const secondCall = onRequestConfirmAction.mock.calls[1][0];
    expect(secondCall.description).toBe(
      'Are you sure you want to delete this cardio session? This action cannot be undone.'
    );
  });

  it('supports favourite editor save, hub open, apply (add vs edit), and remove', () => {
    const existing = {
      id: 'edit-1',
      date: PAST_DATE,
      type: 'running',
      startTime: '09:00',
      activeDurationSeconds: 1200,
      intensity: 'light',
      effortType: 'intensity',
    };
    const {
      result,
      onAddCardioFavourite,
      onRemoveCardioFavourite,
      onAddCardioSession,
      onUpdateCardioSession,
      onUserDataChange,
    } = renderCardioController({ cardioSessions: [existing] });

    act(() => {
      result.current.controller.openFavouriteEditor({
        id: 'fav-source',
        date: PAST_DATE,
        type: 'cycling',
        activeDurationSeconds: 1800,
        startTime: '07:15',
        effortType: 'heartRate',
        averageHeartRate: 140,
      });
    });
    expect(result.current.cardioFavouriteEditorModal.isOpen).toBe(true);
    expect(result.current.controller.showFavouritesButton).toBe(false);
    expect(result.current.controller.favouriteDraft.id).toBeUndefined();
    expect(result.current.controller.favouriteDraft.type).toBe('cycling');
    expect(result.current.controller.favouriteDraft.averageHeartRate).toBe(140);

    act(() => {
      result.current.controller.handleFavouriteDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 0,
      }));
    });
    act(() => {
      result.current.controller.handleFavouriteSave();
    });
    expect(onAddCardioFavourite).not.toHaveBeenCalled();

    act(() => {
      result.current.controller.handleFavouriteDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 2700,
      }));
    });
    act(() => {
      result.current.controller.handleFavouriteSave();
    });
    expect(onAddCardioFavourite).toHaveBeenCalledTimes(1);
    expect(onAddCardioFavourite.mock.calls[0][0]).toMatchObject({
      type: 'cycling',
      activeDurationSeconds: 2700,
      effortType: 'heartRate',
      averageHeartRate: 140,
    });
    expect(result.current.cardioFavouriteEditorModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Apply from Hub (cardioModal closed) -> uses today and adds session
    act(() => {
      result.current.controller.openFavouritesFromHub();
    });
    expect(result.current.cardioFavouritesModal.isOpen).toBe(true);
    act(() => {
      result.current.controller.handleApplyFavourite({
        type: 'cycling',
        activeDurationSeconds: 1800,
        startTime: '10:00',
        intensity: 'moderate',
        effortType: 'intensity',
      });
    });
    expect(onAddCardioSession).toHaveBeenCalledTimes(1);
    expect(onAddCardioSession.mock.calls[0][0]).toMatchObject({
      date: TODAY,
      type: 'cycling',
      activeDurationSeconds: 1800,
    });
    expect(onUserDataChange).toHaveBeenCalledWith(
      'lastSelectedCardioType',
      'cycling'
    );
    expect(result.current.cardioFavouritesModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Apply while editing -> uses active draft date and updates session
    act(() => {
      result.current.controller.openEdit('edit-1');
    });
    act(() => {
      result.current.controller.openFavourites();
    });
    act(() => {
      result.current.controller.handleApplyFavourite({
        type: 'treadmill_walk',
        activeDurationSeconds: 2400,
        startTime: '11:30',
        intensity: 'vigorous',
        effortType: 'intensity',
      });
    });
    expect(onUpdateCardioSession).toHaveBeenCalledTimes(1);
    expect(onUpdateCardioSession.mock.calls[0][0]).toBe('edit-1');
    expect(onUpdateCardioSession.mock.calls[0][1]).toMatchObject({
      date: PAST_DATE,
      type: 'treadmill_walk',
      activeDurationSeconds: 2400,
    });
    expect(result.current.cardioFavouritesModal.isClosing).toBe(true);
    expect(result.current.cardioModal.isClosing).toBe(true);

    act(() => {
      result.current.controller.handleRemoveFavourite('fav-1');
    });
    expect(onRemoveCardioFavourite).toHaveBeenCalledWith('fav-1');
  });

  it('applies live BLE recordings cleanly whether cardioModal is closed or open without leaking stale edit state', () => {
    const startedAt = new Date(2026, 0, 20, 8, 15, 0).getTime();
    const expectedDate = toLocalDateKey(startedAt);
    const summary = {
      kind: 'cardio',
      startedAt,
      startTime: '08:15',
      durationMinutes: 38,
      averageHeartRate: 148,
      peakHeartRate: 171,
      samples: [],
    } as LiveRecordingSummary;
    const { result } = renderCardioController({
      lastSelectedCardioType: 'running',
      cardioSessions: [
        {
          id: 'old-edit',
          date: PAST_DATE,
          type: 'cycling',
          startTime: '19:00',
          activeDurationSeconds: 3600,
          intensity: 'vigorous',
          effortType: 'intensity',
        },
      ],
    });

    // No-op on null summary
    act(() => {
      result.current.controller.applyLiveRecording(null);
    });
    expect(result.current.cardioModal.isOpen).toBe(false);

    // Open and close an edit session so hidden sessionState holds 'cycling'
    act(() => {
      result.current.controller.openEdit('old-edit');
    });
    act(() => {
      result.current.cardioModal.requestClose();
    });
    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(result.current.cardioModal.isOpen).toBe(false);

    // Live recording when closed must start fresh from lastSelectedCardioType ('running')
    act(() => {
      result.current.controller.applyLiveRecording(summary);
    });
    expect(result.current.cardioModal.isOpen).toBe(true);
    expect(result.current.controller.mode).toBe('add');
    expect(result.current.controller.editingId).toBe(null);
    expect(result.current.controller.draft.type).toBe('running');
    expect(result.current.controller.draft.date).toBe(expectedDate);
    expect(result.current.controller.draft.startTime).toBe('08:15');
    expect(result.current.controller.draft.activeDurationSeconds).toBe(2280);
    expect(result.current.controller.draft.effortType).toBe('heartRate');
    expect(result.current.controller.draft.averageHeartRate).toBe(148);
    expect(result.current.controller.draft.heartRateSource).toBe('ble');

    // Live recording while already open preserves chosen cardio type and edit mode
    act(() => {
      result.current.controller.openEdit('old-edit');
    });
    act(() => {
      result.current.controller.applyLiveRecording({
        ...summary,
        durationMinutes: 52,
        averageHeartRate: 155,
      });
    });
    expect(result.current.controller.mode).toBe('edit');
    expect(result.current.controller.editingId).toBe('old-edit');
    expect(result.current.controller.draft.type).toBe('cycling');
    expect(result.current.controller.draft.activeDurationSeconds).toBe(3120);
    expect(result.current.controller.draft.averageHeartRate).toBe(155);
  });

  it('wires time picker openers and normalized setters for session and favourite drafts', () => {
    const { result, onOpenTimePicker } = renderCardioController();

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
      result.current.controller.setStartTime('07:20');
    });
    expect(result.current.controller.draft.startTime).toBe('07:20');

    act(() => {
      result.current.controller.openStartTimePicker();
    });
    expect(onOpenTimePicker).toHaveBeenCalledWith('cardio', '07:20');

    act(() => {
      result.current.controller.openFavouriteEditor({
        type: 'running',
        activeDurationSeconds: 1800,
        startTime: '18:05',
      });
    });
    act(() => {
      result.current.controller.openFavouriteStartTimePicker();
    });
    expect(onOpenTimePicker).toHaveBeenLastCalledWith(
      'favourite-cardio',
      '18:05'
    );

    act(() => {
      result.current.controller.setFavouriteStartTime('invalid-time');
    });
    expect(result.current.controller.favouriteDraft.startTime).toBe('12:00');
  });

  it('preserves state during the 180ms close animation then resets to derived idle defaults', () => {
    const { result, rerender, initialProps } = renderCardioController({
      lastSelectedCardioType: 'running',
      cardioSessions: [
        {
          id: 'c-edit',
          date: PAST_DATE,
          type: 'cycling',
          startTime: '06:00',
          activeDurationSeconds: 3300,
          intensity: 'vigorous',
          effortType: 'intensity',
        },
      ],
    });

    act(() => {
      result.current.controller.openEdit('c-edit');
      result.current.controller.openFavouriteEditor({
        type: 'cycling',
        activeDurationSeconds: 2700,
        startTime: '17:30',
      });
    });

    act(() => {
      result.current.cardioModal.requestClose();
      result.current.cardioFavouriteEditorModal.requestClose();
    });

    expect(result.current.cardioModal.isClosing).toBe(true);
    expect(result.current.cardioFavouriteEditorModal.isClosing).toBe(true);
    expect(result.current.controller.mode).toBe('edit');
    expect(result.current.controller.editingId).toBe('c-edit');
    expect(result.current.controller.draft.type).toBe('cycling');
    expect(result.current.controller.favouriteDraft.activeDurationSeconds).toBe(
      2700
    );

    rerender({ ...initialProps, lastSelectedCardioType: 'treadmill_walk' });

    act(() => {
      vi.advanceTimersByTime(179);
    });
    expect(result.current.controller.mode).toBe('edit');
    expect(result.current.controller.draft.type).toBe('cycling');
    expect(result.current.controller.favouriteDraft.activeDurationSeconds).toBe(
      2700
    );

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.cardioModal.isOpen).toBe(false);
    expect(result.current.cardioModal.isClosing).toBe(false);
    expect(result.current.controller.mode).toBe('add');
    expect(result.current.controller.editingId).toBe(null);
    expect(result.current.controller.draft.type).toBe('treadmill_walk');
    expect(result.current.controller.favouriteDraft.type).toBe(
      'treadmill_walk'
    );
    expect(result.current.controller.favouriteDraft.activeDurationSeconds).toBe(
      1800
    );
  });
});
