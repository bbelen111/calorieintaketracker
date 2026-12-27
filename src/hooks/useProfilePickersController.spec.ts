import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAnimatedModal } from './useAnimatedModal';
import { useProfilePickersController } from './useProfilePickersController';
import type { Overrides } from '../tests/types.ts';

type Controller = ReturnType<typeof useProfilePickersController>;
type MacroLocks = Parameters<Controller['handleMacroLocksChange']>[0];

type Options = Parameters<typeof useProfilePickersController>[0];

const buildUserData = (overrides = {}) => ({
  age: 30,
  height: 175,
  epocCarryoverHours: 6,
  customTdeeModifierPercent: 0,
  macroRecommendationSplit: { protein: 30, carbs: 40, fats: 30 },
  macroLocks: { protein: false, carbs: false, fats: false },
  ...overrides,
});

const renderPickers = (
  initialUserData = buildUserData(),
  overrides: Overrides<Options> = {}
) => {
  const onUserDataChange = overrides.onUserDataChange ?? vi.fn();
  const onSetStepGoal = overrides.onSetStepGoal ?? vi.fn();

  const view = renderHook(
    ({ userData }) => {
      const ageModal = useAnimatedModal(false, 180);
      const heightModal = useAnimatedModal(false, 180);
      const epocWindowPickerModal = useAnimatedModal(false, 180);
      const customTdeeModifierPickerModal = useAnimatedModal(false, 180);
      const macroPickerModal = useAnimatedModal(false, 180);
      const stepGoalPickerModal = useAnimatedModal(false, 180);
      const controller = useProfilePickersController({
        userData,
        ageModal,
        heightModal,
        epocWindowPickerModal,
        customTdeeModifierPickerModal,
        macroPickerModal,
        stepGoalPickerModal,
        onUserDataChange,
        onSetStepGoal,
      } as unknown as Options);
      return {
        ageModal,
        heightModal,
        epocWindowPickerModal,
        customTdeeModifierPickerModal,
        macroPickerModal,
        stepGoalPickerModal,
        controller,
      };
    },
    { initialProps: { userData: initialUserData } }
  );

  return { ...view, onUserDataChange, onSetStepGoal };
};

describe('useProfilePickersController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses derived idle state for age and height and saves explicit or draft values', () => {
    const { result, rerender, onUserDataChange } = renderPickers();

    expect(result.current.controller.tempAge).toBe(30);
    expect(result.current.controller.tempHeight).toBe(175);

    // External updates flow through while idle
    rerender({ userData: buildUserData({ age: 34, height: 182 }) });
    expect(result.current.controller.tempAge).toBe(34);
    expect(result.current.controller.tempHeight).toBe(182);

    // Open age picker and stage edit: stays isolated from external changes while open & closing
    act(() => {
      result.current.controller.openAgeModal();
    });
    act(() => {
      result.current.controller.setTempAge(40);
    });
    rerender({ userData: buildUserData({ age: 35, height: 182 }) });
    expect(result.current.controller.tempAge).toBe(40);

    // Save fallback to tempAge
    act(() => {
      result.current.controller.handleAgeSave();
    });
    expect(onUserDataChange).toHaveBeenCalledWith('age', 40);
    expect(result.current.ageModal.isClosing).toBe(true);
    expect(result.current.controller.tempAge).toBe(40);

    // After close settles, derives back to live userData
    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(result.current.controller.tempAge).toBe(35);

    // Explicit value overrides draft on save for height
    act(() => {
      result.current.controller.openHeightModal();
    });
    act(() => {
      result.current.controller.setTempHeight(190);
      result.current.controller.handleHeightSave(188);
    });
    expect(onUserDataChange).toHaveBeenCalledWith('height', 188);
  });

  it('clamps EPOC window (1..24) and custom TDEE modifier (-25..25) and resets on cancel', () => {
    const { result, onUserDataChange } = renderPickers(
      buildUserData({ epocCarryoverHours: 8, customTdeeModifierPercent: 5 })
    );

    expect(result.current.controller.tempEpocWindowValue).toBe(8);
    expect(result.current.controller.tempCustomTdeeModifierPercent).toBe(5);

    // EPOC save clamps and rounds
    act(() => {
      result.current.controller.openEpocWindowPickerModal();
    });
    act(() => {
      result.current.controller.handleEpocWindowSave(30.4);
    });
    expect(onUserDataChange).toHaveBeenCalledWith('epocCarryoverHours', 24);
    act(() => {
      vi.advanceTimersByTime(180);
    });
    act(() => {
      result.current.controller.openEpocWindowPickerModal();
    });
    act(() => {
      result.current.controller.handleEpocWindowSave(0.2);
    });
    expect(onUserDataChange).toHaveBeenCalledWith('epocCarryoverHours', 1);

    // EPOC cancel closes cleanly
    act(() => {
      vi.advanceTimersByTime(180);
    });
    act(() => {
      result.current.controller.openEpocWindowPickerModal();
    });
    act(() => {
      result.current.controller.handleEpocWindowCancel();
    });
    expect(result.current.epocWindowPickerModal.isClosing).toBe(true);

    // Custom TDEE modifier clamps
    act(() => {
      result.current.controller.openCustomTdeeModifierPickerModal();
    });
    act(() => {
      result.current.controller.handleCustomTdeeModifierSave(99);
    });
    expect(onUserDataChange).toHaveBeenCalledWith(
      'customTdeeModifierPercent',
      25
    );
    act(() => {
      vi.advanceTimersByTime(180);
    });
    act(() => {
      result.current.controller.openCustomTdeeModifierPickerModal();
    });
    act(() => {
      result.current.controller.handleCustomTdeeModifierSave(-99);
    });
    expect(onUserDataChange).toHaveBeenCalledWith(
      'customTdeeModifierPercent',
      -25
    );
    act(() => {
      vi.advanceTimersByTime(180);
    });
    act(() => {
      result.current.controller.openCustomTdeeModifierPickerModal();
    });
    act(() => {
      result.current.controller.handleCustomTdeeModifierCancel();
    });
    expect(result.current.customTdeeModifierPickerModal.isClosing).toBe(true);
  });

  it('normalizes macro split/locks, toggles smart TEF live target mode, and saves step goal', () => {
    const { result, onUserDataChange, onSetStepGoal } = renderPickers();

    act(() => {
      result.current.controller.openMacroPickerModal();
    });
    expect(result.current.macroPickerModal.isOpen).toBe(true);

    act(() => {
      result.current.controller.handleMacroPickerChange({
        protein: 35,
        carbs: 35,
        fats: 30,
      });
      result.current.controller.handleMacroLocksChange({
        protein: true,
        carbs: false,
        fats: false,
      } as unknown as MacroLocks);
    });
    act(() => {
      result.current.controller.handleMacroPickerSave({
        protein: 35,
        carbs: 35,
        fats: 30,
      });
    });

    expect(onUserDataChange).toHaveBeenCalledWith('macroRecommendationSplit', {
      protein: 0.35,
      carbs: 0.35,
      fats: 0.3,
    });
    expect(onUserDataChange).toHaveBeenCalledWith('macroLocks', {
      protein: 1,
      carbs: 0,
      fats: null,
    });
    expect(result.current.macroPickerModal.isClosing).toBe(true);

    // Smart TEF live target mode toggle
    onUserDataChange.mockClear();
    act(() => {
      result.current.controller.handleToggleSmartTefLiveTargetMode(true);
    });
    expect(onUserDataChange.mock.calls).toEqual([
      ['smartTefQuickEstimatesTargetMode', true],
      ['smartTefLiveCardTargetMode', true],
    ]);

    onUserDataChange.mockClear();
    act(() => {
      result.current.controller.handleToggleSmartTefLiveTargetMode(false);
    });
    expect(onUserDataChange.mock.calls).toEqual([
      ['smartTefLiveCardTargetMode', false],
    ]);

    // Step goal picker
    act(() => {
      result.current.controller.openStepGoalPicker();
    });
    expect(result.current.stepGoalPickerModal.isOpen).toBe(true);
    act(() => {
      result.current.controller.handleStepGoalSave(12500);
    });
    expect(onSetStepGoal).toHaveBeenCalledWith(12500);
    expect(result.current.stepGoalPickerModal.isClosing).toBe(true);
  });
});
