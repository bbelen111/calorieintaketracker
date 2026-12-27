import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NUTRIENT_PICKER_FIELDS } from '../utils/food/nutrientPicker.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import { useFoodNutrientPicker } from './useFoodNutrientPicker.ts';
import type { Overrides } from '../tests/types.ts';

type Options = Parameters<typeof useFoodNutrientPicker>[0];
type PickerField = keyof typeof NUTRIENT_PICKER_FIELDS;

const DEFAULT_VALUES = {
  calories: '253',
  protein: '25.3',
  carbs: '40',
  fats: '12.5',
  fiber: '6.2',
  sodium: '314',
  saturatedFats: '3.4',
  sugars: '',
};

const renderPicker = (overrides: Overrides<Options> = {}) => {
  const onChangeField = overrides.onChangeField ?? vi.fn();
  const initialProps = {
    values: DEFAULT_VALUES,
    isEnergyKj: false,
    ...overrides,
    onChangeField,
  };

  const view = renderHook(
    (props) => {
      const modal = useAnimatedModal(false, 180);
      const picker = useFoodNutrientPicker({ ...props, modal });
      return { modal, picker };
    },
    { initialProps }
  );

  return { ...view, onChangeField, initialProps };
};

describe('useFoodNutrientPicker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('no-ops on unknown field keys without opening modal or setting config', () => {
    const { result } = renderPicker();

    act(() => {
      result.current.picker.openPicker('unknown' as PickerField);
    });

    expect(result.current.modal.isOpen).toBe(false);
    expect(result.current.picker.config).toBe(null);
  });

  it('opens all 8 numeric fields with canonical bounds, snaps values, and formats saves', () => {
    const cases = [
      { key: 'calories', expectedOpen: 255, save: 312, expectedSave: '310' },
      { key: 'protein', expectedOpen: 25.5, save: 32.5, expectedSave: '32.5' },
      { key: 'carbs', expectedOpen: 40, save: 30.0, expectedSave: '30' },
      { key: 'fats', expectedOpen: 12.5, save: 999, expectedSave: '500' },
      { key: 'fiber', expectedOpen: 6, save: 8.5, expectedSave: '8.5' },
      { key: 'sodium', expectedOpen: 310, save: 423, expectedSave: '420' },
      {
        key: 'saturatedFats',
        expectedOpen: 3.5,
        save: 4.5,
        expectedSave: '4.5',
      },
      { key: 'sugars', expectedOpen: 0, save: 0, expectedSave: '0' },
    ];

    const { result, onChangeField } = renderPicker();

    cases.forEach(({ key, expectedOpen, save, expectedSave }) => {
      onChangeField.mockClear();

      act(() => {
        result.current.picker.openPicker(key as PickerField);
      });

      expect(result.current.modal.isOpen).toBe(true);
      expect(result.current.picker.config).toMatchObject({
        ...NUTRIENT_PICKER_FIELDS[key as PickerField],
        fieldKey: key,
        isEnergy: false,
        value: expectedOpen,
      });

      act(() => {
        result.current.picker.handleSave(save);
      });

      expect(onChangeField).toHaveBeenCalledTimes(1);
      expect(onChangeField).toHaveBeenCalledWith(key, expectedSave);
      expect(result.current.modal.isClosing).toBe(true);

      act(() => {
        vi.advanceTimersByTime(180);
      });
    });
  });

  it('skips onChangeField when saving an unchanged snapped numeric value so raw text is preserved', () => {
    const { result, onChangeField } = renderPicker({
      values: { ...DEFAULT_VALUES, calories: '253' },
    });

    act(() => {
      result.current.picker.openPicker('calories');
    });
    expect(result.current.picker.config!.value).toBe(255);

    act(() => {
      result.current.picker.handleSave(255);
    });

    expect(onChangeField).not.toHaveBeenCalled();
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('supports kJ energy mode for calories only while preserving empty-to-zero saves', () => {
    const { result, onChangeField, rerender, initialProps } = renderPicker({
      isEnergyKj: true,
      values: { ...DEFAULT_VALUES, calories: '253.4', protein: '20.3' },
    });

    // Un-snapped raw kcal value for calories in kJ mode
    act(() => {
      result.current.picker.openPicker('calories');
    });
    expect(result.current.picker.config!.isEnergy).toBe(true);
    expect(result.current.picker.config!.value).toBe(253.4);

    // Unchanged exact kcal value skips write
    act(() => {
      result.current.picker.handleSave(253.4);
    });
    expect(onChangeField).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Changed exact kcal value writes String(Number(nextValue)) without step snapping
    act(() => {
      result.current.picker.openPicker('calories');
    });
    act(() => {
      result.current.picker.handleSave(301.2);
    });
    expect(onChangeField).toHaveBeenCalledWith('calories', '301.2');

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Non-calorie field stays numeric even when isEnergyKj is true
    act(() => {
      result.current.picker.openPicker('protein');
    });
    expect(result.current.picker.config!.isEnergy).toBe(false);
    expect(result.current.picker.config!.value).toBe(20.5);

    act(() => {
      result.current.picker.handleCancel();
      vi.advanceTimersByTime(180);
    });

    // Empty calories in kJ mode starts at 0 and records '0' when saved
    onChangeField.mockClear();
    rerender({
      ...initialProps,
      values: { ...DEFAULT_VALUES, calories: '' },
    });
    act(() => {
      result.current.picker.openPicker('calories');
    });
    expect(result.current.picker.config!.isEnergy).toBe(true);
    expect(result.current.picker.config!.value).toBe(0);
    act(() => {
      result.current.picker.handleSave(0);
    });
    expect(onChangeField).toHaveBeenCalledWith('calories', '0');
  });

  it('guards handleSave when closed and cancels without saving', () => {
    const { result, onChangeField } = renderPicker();

    act(() => {
      result.current.picker.handleSave(100);
    });
    expect(onChangeField).not.toHaveBeenCalled();
    expect(result.current.modal.isOpen).toBe(false);

    act(() => {
      result.current.picker.openPicker('protein');
    });
    act(() => {
      result.current.picker.handleCancel();
    });
    expect(onChangeField).not.toHaveBeenCalled();
    expect(result.current.modal.isClosing).toBe(true);
  });

  it('retains config through 179ms of close animation then resets to null at 180ms', () => {
    const { result } = renderPicker();

    act(() => {
      result.current.picker.openPicker('sodium');
    });
    act(() => {
      result.current.picker.handleCancel();
    });

    act(() => {
      vi.advanceTimersByTime(179);
    });
    expect(result.current.modal.isClosing).toBe(true);
    expect(result.current.picker.config).toMatchObject({
      fieldKey: 'sodium',
      title: 'Sodium',
      value: 310,
      isEnergy: false,
    });

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.modal.isOpen).toBe(false);
    expect(result.current.modal.isClosing).toBe(false);
    expect(result.current.picker.config).toBe(null);
  });
});
