import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getTodayDateKey } from '../utils/data/dateKeys';
import { getTimeOfDayFromEpochMs } from '../utils/formatting/time';
import { useAnimatedModal } from './useAnimatedModal';
import { useTrainingSessionController } from './useTrainingSessionController';

const TRAINING_TYPES = {
  trainingtype_1: { label: 'Upper Body' },
  trainingtype_2: { label: 'Lower Body' },
  trainingtype_3: { label: 'Full Body' },
};

const TODAY = getTodayDateKey();
const PAST_DATE = '2026-01-15';
const FUTURE_DATE = '2099-12-31';

const renderTrainingController = (overrides = {}) => {
  const callbacks = {
    onUserDataChange: overrides.onUserDataChange ?? vi.fn(),
    onAddTrainingSession: overrides.onAddTrainingSession ?? vi.fn(),
    onUpdateTrainingSession: overrides.onUpdateTrainingSession ?? vi.fn(),
    onRemoveTrainingSession: overrides.onRemoveTrainingSession ?? vi.fn(),
    onAddTrainingFavourite: overrides.onAddTrainingFavourite ?? vi.fn(),
    onRemoveTrainingFavourite: overrides.onRemoveTrainingFavourite ?? vi.fn(),
    onRequestConfirmAction: overrides.onRequestConfirmAction ?? vi.fn(),
    onOpenTimePicker: overrides.onOpenTimePicker ?? vi.fn(),
    onOpenDurationPicker: overrides.onOpenDurationPicker ?? vi.fn(),
  };

  const initialProps = {
    trainingSessions: [],
    trainingTypes: TRAINING_TYPES,
    trainingTypeMap: TRAINING_TYPES,
    selectedTrainingType: 'trainingtype_2',
    trainingDuration: 1.5,
    ...overrides,
    ...callbacks,
  };

  const view = renderHook(
    (props) => {
      const trainingModal = useAnimatedModal();
      const trainingFavouritesModal = useAnimatedModal();
      const trainingFavouriteEditorModal = useAnimatedModal();
      const controller = useTrainingSessionController({
        ...props,
        trainingModal,
        trainingFavouritesModal,
        trainingFavouriteEditorModal,
      });
      return {
        trainingModal,
        trainingFavouritesModal,
        trainingFavouriteEditorModal,
        controller,
      };
    },
    { initialProps }
  );

  return { ...view, ...callbacks, initialProps };
};

describe('useTrainingSessionController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens add mode with selectedTrainingType and trainingDuration defaults and resolves date fallbacks', () => {
    const { result } = renderTrainingController({
      selectedTrainingType: 'trainingtype_2',
      trainingDuration: 1.5,
    });

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
    });

    expect(result.current.trainingModal.isOpen).toBe(true);
    expect(result.current.controller.mode).toBe('session');
    expect(result.current.controller.editingId).toBe(null);
    expect(result.current.controller.showFavouritesButton).toBe(true);
    expect(result.current.controller.draft.type).toBe('trainingtype_2');
    expect(result.current.controller.draft.activeDurationSeconds).toBe(5400);
    expect(result.current.controller.draft.date).toBe(PAST_DATE);

    act(() => {
      result.current.controller.openAdd({ type: 'click' });
    });
    expect(result.current.controller.draft.date).toBe(TODAY);

    act(() => {
      result.current.controller.openAdd('invalid-date');
    });
    expect(result.current.controller.draft.date).toBe(TODAY);
  });

  it('preserves legacy Keytel hrBurnModel, explicit intensity hrBurnModel, and wearable details across edit and save', () => {
    const startedAt = new Date(2026, 0, 15, 6, 40, 0).getTime();
    const expectedFallbackTime = getTimeOfDayFromEpochMs(startedAt, '12:00');
    const sessions = [
      {
        id: 'legacy-keytel',
        date: PAST_DATE,
        type: 'trainingtype_1',
        startedAt,
        activeDurationSeconds: 4500,
        intensity: 'moderate',
        effortType: 'heartRate',
        averageHeartRate: 138,
        maxHeartRate: 172,
        heartRateSource: 'healthConnect',
        heartRateCoverage: 0.92,
        heartRateZoneSeconds: [600, 1200, 1500, 900, 300],
        healthWorkoutId: 'hc-workout-1',
      },
      {
        id: 'modern-intensity',
        date: PAST_DATE,
        type: 'trainingtype_3',
        startTime: '17:00',
        activeDurationSeconds: 3600,
        intensity: 'vigorous',
        effortType: 'heartRate',
        hrBurnModel: 'intensity',
        averageHeartRate: 146,
      },
      {
        id: 'int-only',
        date: PAST_DATE,
        type: 'trainingtype_2',
        startTime: '10:15',
        activeDurationSeconds: 0,
        intensity: 'light',
        effortType: 'intensity',
        averageHeartRate: 155,
      },
    ];

    const { result, onUpdateTrainingSession } = renderTrainingController({
      trainingSessions: sessions,
      trainingDuration: 1.5,
    });

    // Missing ID is ignored
    act(() => {
      result.current.controller.openEdit('does-not-exist');
    });
    expect(result.current.trainingModal.isOpen).toBe(false);

    // Legacy Keytel HR session stays on 'keytel' and preserves wearable details
    act(() => {
      result.current.controller.openEdit('legacy-keytel');
    });
    expect(result.current.trainingModal.isOpen).toBe(true);
    expect(result.current.controller.editingId).toBe('legacy-keytel');
    expect(result.current.controller.showFavouritesButton).toBe(false);
    expect(result.current.controller.draft.activeDurationSeconds).toBe(4500);
    expect(result.current.controller.draft.startTime).toBe(
      expectedFallbackTime
    );
    expect(result.current.controller.draft.hrBurnModel).toBe('keytel');
    expect(result.current.controller.draft.maxHeartRate).toBe(172);
    expect(result.current.controller.draft.heartRateSource).toBe(
      'healthConnect'
    );
    expect(result.current.controller.draft.heartRateCoverage).toBe(0.92);
    expect(result.current.controller.draft.heartRateZoneSeconds).toEqual([
      600, 1200, 1500, 900, 300,
    ]);
    expect(result.current.controller.draft.healthWorkoutId).toBe(
      'hc-workout-1'
    );

    act(() => {
      result.current.controller.handleSave();
    });
    expect(onUpdateTrainingSession).toHaveBeenCalledTimes(1);
    expect(onUpdateTrainingSession.mock.calls[0][0]).toBe('legacy-keytel');
    expect(onUpdateTrainingSession.mock.calls[0][1]).toMatchObject({
      effortType: 'heartRate',
      averageHeartRate: 138,
      hrBurnModel: 'keytel',
      maxHeartRate: 172,
      heartRateSource: 'healthConnect',
      heartRateCoverage: 0.92,
      heartRateZoneSeconds: [600, 1200, 1500, 900, 300],
      healthWorkoutId: 'hc-workout-1',
    });

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Explicit intensity-model HR session stays on 'intensity'
    act(() => {
      result.current.controller.openEdit('modern-intensity');
    });
    expect(result.current.controller.draft.hrBurnModel).toBe('intensity');
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onUpdateTrainingSession).toHaveBeenCalledTimes(2);
    expect(onUpdateTrainingSession.mock.calls[1][1].hrBurnModel).toBe(
      'intensity'
    );

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Intensity session clears averageHeartRate and falls back durationHours to trainingDuration
    act(() => {
      result.current.controller.openEdit('int-only');
    });
    expect(result.current.controller.draft.activeDurationSeconds).toBe(5400);
    expect(result.current.controller.draft.startTime).toBe('10:15');
    expect(result.current.controller.draft.averageHeartRate).toBe('');
  });

  it('saves to the opened past day, keeps exact minutes, and re-applies a saved favourite', () => {
    const existing = {
      id: 't-75',
      date: PAST_DATE,
      type: 'trainingtype_1',
      startTime: '09:00',
      activeDurationSeconds: 4500,
      intensity: 'moderate',
      effortType: 'intensity',
      healthWorkoutId: 'hc-9',
      importMeta: { platform: 'healthConnect' },
      hasDetails: true,
    };
    const {
      result,
      onAddTrainingSession,
      onAddTrainingFavourite,
      onUpdateTrainingSession,
    } = renderTrainingController({ trainingSessions: [existing] });

    act(() => result.current.controller.openEdit('t-75'));
    act(() => result.current.controller.setDurationHours(1.25));
    act(() => result.current.controller.handleSave());
    expect(onUpdateTrainingSession.mock.calls[0][1]).toMatchObject({
      date: PAST_DATE,
      activeDurationSeconds: 4500,
    });

    act(() => result.current.controller.openFavouriteEditor(existing));
    act(() => result.current.controller.handleFavouriteSave());
    const favourite = onAddTrainingFavourite.mock.calls[0][0];
    expect(favourite.activeDurationSeconds).toBe(4500);
    ['healthWorkoutId', 'importMeta', 'hasDetails'].forEach((key) =>
      expect(favourite).not.toHaveProperty(key)
    );

    act(() => vi.advanceTimersByTime(180));
    act(() => result.current.controller.openFavouritesFromHub());
    act(() => result.current.controller.handleApplyFavourite(favourite));
    expect(onAddTrainingSession.mock.calls[0][0]).toMatchObject({
      type: 'trainingtype_1',
      activeDurationSeconds: 4500,
    });
  });

  it('stamps hrBurnModel intensity on new HR saves, strips HR fields on intensity switch, and validates date/duration/HR', () => {
    const existingHr = {
      id: 'hr-to-int',
      date: PAST_DATE,
      type: 'trainingtype_1',
      startTime: '09:00',
      activeDurationSeconds: 3600,
      intensity: 'moderate',
      effortType: 'heartRate',
      hrBurnModel: 'keytel',
      averageHeartRate: 140,
      maxHeartRate: 168,
      heartRateSource: 'ble',
      heartRateCoverage: 0.85,
      heartRateZoneSeconds: [100, 200, 300, 400, 500],
    };

    const { result, onAddTrainingSession, onUpdateTrainingSession } =
      renderTrainingController({ trainingSessions: [existingHr] });

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
    });

    // Invalid duration
    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 0,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onAddTrainingSession).not.toHaveBeenCalled();

    // Future date
    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 3600,
        date: FUTURE_DATE,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onAddTrainingSession).not.toHaveBeenCalled();

    // Invalid HR
    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        date: PAST_DATE,
        effortType: 'heartRate',
        averageHeartRate: 25,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onAddTrainingSession).not.toHaveBeenCalled();

    // Valid new HR session stamps hrBurnModel: 'intensity'
    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        averageHeartRate: 144,
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onAddTrainingSession).toHaveBeenCalledTimes(1);
    expect(onAddTrainingSession.mock.calls[0][0]).toMatchObject({
      effortType: 'heartRate',
      averageHeartRate: 144,
      hrBurnModel: 'intensity',
    });
    expect(result.current.trainingModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Switching existing HR session to intensity strips all HR fields
    act(() => {
      result.current.controller.openEdit('hr-to-int');
    });
    act(() => {
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        effortType: 'intensity',
        intensity: 'vigorous',
      }));
    });
    act(() => {
      result.current.controller.handleSave();
    });
    expect(onUpdateTrainingSession).toHaveBeenCalledTimes(1);
    const saved = onUpdateTrainingSession.mock.calls[0][1];
    expect(saved.effortType).toBe('intensity');
    expect(saved.intensity).toBe('vigorous');
    expect('averageHeartRate' in saved).toBe(false);
    expect('hrBurnModel' in saved).toBe(false);
    expect('maxHeartRate' in saved).toBe(false);
    expect('heartRateSource' in saved).toBe(false);
    expect('heartRateCoverage' in saved).toBe(false);
    expect('heartRateZoneSeconds' in saved).toBe(false);
  });

  it('persists selectedTrainingType only when session draft type changes and not for favourite drafts', () => {
    const { result, onUserDataChange } = renderTrainingController({
      selectedTrainingType: 'trainingtype_1',
    });

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
    });
    act(() => {
      result.current.controller.handleDraftChange(null);
      result.current.controller.handleDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 7200,
      }));
    });
    expect(onUserDataChange).not.toHaveBeenCalled();

    act(() => {
      result.current.controller.handleDraftChange({
        ...result.current.controller.draft,
        type: 'trainingtype_3',
      });
    });
    expect(onUserDataChange).toHaveBeenCalledWith(
      'selectedTrainingType',
      'trainingtype_3'
    );

    onUserDataChange.mockClear();

    act(() => {
      result.current.controller.handleFavouriteDraftChange(null);
      result.current.controller.handleFavouriteDraftChange((prev) => ({
        ...prev,
        type: 'trainingtype_2',
      }));
    });
    expect(onUserDataChange).not.toHaveBeenCalled();
  });

  it('requests delete confirmation with exact copy and deletes only on confirm', () => {
    const sessions = [
      { id: 't-1', type: 'trainingtype_1', activeDurationSeconds: 5400 },
      { id: 't-2', type: 'unknown_type', activeDurationSeconds: 0 },
    ];
    const { result, onRequestConfirmAction, onRemoveTrainingSession } =
      renderTrainingController({ trainingSessions: sessions });

    act(() => {
      result.current.controller.requestDelete('missing');
    });
    expect(onRequestConfirmAction).not.toHaveBeenCalled();

    act(() => {
      result.current.controller.requestDelete('t-1');
    });
    const first = onRequestConfirmAction.mock.calls[0][0];
    expect(first.title).toBe('Delete Training Session');
    expect(first.description).toBe(
      'Are you sure you want to delete Upper Body (90 min)? This action cannot be undone.'
    );
    expect(first.label).toBe('Delete');
    expect(first.tone).toBe('danger');
    expect(onRemoveTrainingSession).not.toHaveBeenCalled();

    act(() => {
      first.onConfirm();
    });
    expect(onRemoveTrainingSession).toHaveBeenCalledWith('t-1');

    act(() => {
      result.current.controller.requestDelete('t-2');
    });
    const second = onRequestConfirmAction.mock.calls[1][0];
    expect(second.description).toBe(
      'Are you sure you want to delete this training session? This action cannot be undone.'
    );
  });

  it('supports favourite editor save, hub apply (add vs edit), and remove', () => {
    const existing = {
      id: 'edit-t',
      date: PAST_DATE,
      type: 'trainingtype_1',
      startTime: '08:00',
      activeDurationSeconds: 3600,
      intensity: 'moderate',
      effortType: 'intensity',
    };
    const {
      result,
      onAddTrainingFavourite,
      onRemoveTrainingFavourite,
      onAddTrainingSession,
      onUpdateTrainingSession,
      onUserDataChange,
    } = renderTrainingController({ trainingSessions: [existing] });

    act(() => {
      result.current.controller.openFavouriteEditor({
        type: 'trainingtype_3',
        activeDurationSeconds: 4500,
        startTime: '16:30',
        effortType: 'heartRate',
        averageHeartRate: 135,
      });
    });
    expect(result.current.trainingFavouriteEditorModal.isOpen).toBe(true);
    expect(result.current.controller.showFavouritesButton).toBe(false);
    expect(result.current.controller.favouriteDraft.type).toBe(
      'trainingtype_3'
    );
    expect(result.current.controller.favouriteDraft.averageHeartRate).toBe(135);

    // Invalid duration ignored
    act(() => {
      result.current.controller.handleFavouriteDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 0,
      }));
    });
    act(() => {
      result.current.controller.handleFavouriteSave();
    });
    expect(onAddTrainingFavourite).not.toHaveBeenCalled();

    // Valid favourite saves and closes editor
    act(() => {
      result.current.controller.handleFavouriteDraftChange((prev) => ({
        ...prev,
        activeDurationSeconds: 5400,
      }));
    });
    act(() => {
      result.current.controller.handleFavouriteSave();
    });
    expect(onAddTrainingFavourite).toHaveBeenCalledTimes(1);
    expect(onAddTrainingFavourite.mock.calls[0][0]).toMatchObject({
      type: 'trainingtype_3',
      activeDurationSeconds: 5400,
      effortType: 'heartRate',
      averageHeartRate: 135,
    });
    expect(result.current.trainingFavouriteEditorModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Apply from Hub -> adds session & updates selectedTrainingType
    act(() => {
      result.current.controller.openFavouritesFromHub();
    });
    expect(result.current.trainingFavouritesModal.isOpen).toBe(true);
    act(() => {
      result.current.controller.handleApplyFavourite({
        type: 'trainingtype_3',
        activeDurationSeconds: 3600,
        startTime: '11:00',
        intensity: 'vigorous',
        effortType: 'intensity',
      });
    });
    expect(onAddTrainingSession).toHaveBeenCalledTimes(1);
    expect(onAddTrainingSession.mock.calls[0][0]).toMatchObject({
      type: 'trainingtype_3',
      activeDurationSeconds: 3600,
      intensity: 'vigorous',
    });
    expect(onUserDataChange).toHaveBeenCalledWith(
      'selectedTrainingType',
      'trainingtype_3'
    );
    expect(result.current.trainingFavouritesModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Apply while editing -> updates editingId & closes both modals
    act(() => {
      result.current.controller.openEdit('edit-t');
    });
    act(() => {
      result.current.controller.openFavourites();
    });
    act(() => {
      result.current.controller.handleApplyFavourite({
        type: 'trainingtype_2',
        activeDurationSeconds: 7200,
        startTime: '18:00',
        intensity: 'moderate',
        effortType: 'intensity',
      });
    });
    expect(onUpdateTrainingSession).toHaveBeenCalledTimes(1);
    expect(onUpdateTrainingSession.mock.calls[0][0]).toBe('edit-t');
    expect(onUpdateTrainingSession.mock.calls[0][1]).toMatchObject({
      type: 'trainingtype_2',
      activeDurationSeconds: 7200,
    });
    expect(result.current.trainingFavouritesModal.isClosing).toBe(true);
    expect(result.current.trainingModal.isClosing).toBe(true);

    act(() => {
      result.current.controller.handleRemoveFavourite('fav-1');
    });
    expect(onRemoveTrainingFavourite).toHaveBeenCalledWith('fav-1');
  });

  it('applies live BLE recordings cleanly when closed or open without leaking stale edit state', () => {
    const summary = {
      kind: 'training',
      startTime: '07:10',
      durationMinutes: 90,
      averageHeartRate: 136,
      peakHeartRate: 164,
      samples: [],
    };
    const { result } = renderTrainingController({
      selectedTrainingType: 'trainingtype_1',
      trainingSessions: [
        {
          id: 'prev-edit',
          date: PAST_DATE,
          type: 'trainingtype_3',
          startTime: '19:00',
          activeDurationSeconds: 2700,
          intensity: 'vigorous',
          effortType: 'intensity',
        },
      ],
    });

    // No-op on null summary
    act(() => {
      result.current.controller.applyLiveRecording(null);
    });
    expect(result.current.trainingModal.isOpen).toBe(false);

    // Open and close an edit session so hidden sessionState holds 'trainingtype_3'
    act(() => {
      result.current.controller.openEdit('prev-edit');
    });
    act(() => {
      result.current.trainingModal.requestClose();
    });
    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Live recording when closed starts fresh from selectedTrainingType ('trainingtype_1')
    act(() => {
      result.current.controller.applyLiveRecording(summary);
    });
    expect(result.current.trainingModal.isOpen).toBe(true);
    expect(result.current.controller.mode).toBe('session');
    expect(result.current.controller.editingId).toBe(null);
    expect(result.current.controller.draft.type).toBe('trainingtype_1');
    expect(result.current.controller.draft.startTime).toBe('07:10');
    expect(result.current.controller.draft.activeDurationSeconds).toBe(5400);
    expect(result.current.controller.draft.effortType).toBe('heartRate');
    expect(result.current.controller.draft.averageHeartRate).toBe(136);
    expect(result.current.controller.draft.heartRateSource).toBe('ble');

    // Live recording while already open preserves chosen type/mode/editingId
    act(() => {
      result.current.controller.openEdit('prev-edit');
    });
    act(() => {
      result.current.controller.applyLiveRecording({
        ...summary,
        durationMinutes: 60,
        averageHeartRate: 142,
      });
    });
    expect(result.current.controller.editingId).toBe('prev-edit');
    expect(result.current.controller.draft.type).toBe('trainingtype_3');
    expect(result.current.controller.draft.activeDurationSeconds).toBe(3600);
    expect(result.current.controller.draft.averageHeartRate).toBe(142);
  });

  it('wires time picker and duration picker helpers for session and favourite drafts', () => {
    const { result, onOpenTimePicker, onOpenDurationPicker } =
      renderTrainingController();

    act(() => {
      result.current.controller.openAdd(PAST_DATE);
      result.current.controller.setStartTime('06:15');
    });
    expect(result.current.controller.draft.startTime).toBe('06:15');

    act(() => {
      result.current.controller.openStartTimePicker();
    });
    expect(onOpenTimePicker).toHaveBeenCalledWith('training', '06:15');

    act(() => {
      result.current.controller.openDurationPicker();
    });
    const [initialSessionHours, sessionDurationSetter] =
      onOpenDurationPicker.mock.calls[0];
    expect(initialSessionHours).toBe(1.5);
    act(() => {
      sessionDurationSetter(2.5);
    });
    expect(result.current.controller.draft.activeDurationSeconds).toBe(9000);

    act(() => {
      result.current.controller.openFavouriteEditor({
        type: 'trainingtype_2',
        activeDurationSeconds: 3600,
        startTime: '17:45',
      });
    });
    act(() => {
      result.current.controller.openFavouriteStartTimePicker();
    });
    expect(onOpenTimePicker).toHaveBeenLastCalledWith(
      'favourite-training',
      '17:45'
    );

    act(() => {
      result.current.controller.setFavouriteStartTime('bad');
    });
    expect(result.current.controller.favouriteDraft.startTime).toBe('12:00');

    act(() => {
      result.current.controller.openFavouriteDurationPicker();
    });
    const [initialFavHours, favDurationSetter] =
      onOpenDurationPicker.mock.calls[1];
    expect(initialFavHours).toBe(1);
    act(() => {
      favDurationSetter(3);
    });
    expect(result.current.controller.favouriteDraft.activeDurationSeconds).toBe(
      10800
    );
  });

  it('preserves state through 179ms of close animation then resets to derived idle defaults at 180ms', () => {
    const { result, rerender, initialProps } = renderTrainingController({
      selectedTrainingType: 'trainingtype_1',
      trainingDuration: 1.5,
      trainingSessions: [
        {
          id: 't-edit',
          date: PAST_DATE,
          type: 'trainingtype_3',
          startTime: '06:00',
          activeDurationSeconds: 7200,
          intensity: 'vigorous',
          effortType: 'intensity',
        },
      ],
    });

    act(() => {
      result.current.controller.openEdit('t-edit');
      result.current.controller.openFavouriteEditor({
        type: 'trainingtype_3',
        activeDurationSeconds: 9000,
        startTime: '18:00',
      });
    });

    act(() => {
      result.current.trainingModal.requestClose();
      result.current.trainingFavouriteEditorModal.requestClose();
    });

    rerender({
      ...initialProps,
      selectedTrainingType: 'trainingtype_2',
      trainingDuration: 1,
    });

    act(() => {
      vi.advanceTimersByTime(179);
    });
    expect(result.current.controller.editingId).toBe('t-edit');
    expect(result.current.controller.draft.type).toBe('trainingtype_3');
    expect(result.current.controller.favouriteDraft.activeDurationSeconds).toBe(
      9000
    );

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.trainingModal.isOpen).toBe(false);
    expect(result.current.trainingModal.isClosing).toBe(false);
    expect(result.current.controller.mode).toBe('session');
    expect(result.current.controller.editingId).toBe(null);
    expect(result.current.controller.draft.type).toBe('trainingtype_2');
    expect(result.current.controller.draft.activeDurationSeconds).toBe(3600);
    expect(result.current.controller.favouriteDraft.type).toBe(
      'trainingtype_2'
    );
    expect(result.current.controller.favouriteDraft.activeDurationSeconds).toBe(
      3600
    );
  });
});
