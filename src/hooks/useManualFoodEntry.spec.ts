import { act, renderHook } from '@testing-library/react';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { showFoodLogToast } from '../services/toast.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import { useManualFoodEntry } from './useManualFoodEntry.ts';
import type { FoodEntry } from '../types/food.ts';
import type { Overrides } from '../tests/types.ts';

type Options = Parameters<typeof useManualFoodEntry>[0];

vi.mock('../services/toast.ts', () => ({
  showFoodLogToast: vi.fn(),
}));

const UNITS = { energy: { isKj: false } };
const DATE_KEY = '2026-02-10';

const renderManualEntry = (overrides: Overrides<Options> = {}) => {
  const callbacks = {
    onAddFoodEntry: overrides.onAddFoodEntry ?? vi.fn(),
    onUpdateFoodEntry: overrides.onUpdateFoodEntry ?? vi.fn(),
    onUpdateFoodFavourite: overrides.onUpdateFoodFavourite ?? vi.fn(),
  };

  const initialProps = {
    foodMealType: 'lunch',
    trackerSelectedDate: DATE_KEY,
    units: UNITS,
    ...overrides,
    ...callbacks,
  };

  const view = renderHook(
    (props) => {
      const modal = useAnimatedModal(false, 180);
      const searchModal = useAnimatedModal(false, 180);
      const manualEntry = useManualFoodEntry({
        ...props,
        modal,
        searchModal,
      } as unknown as Options);
      return { modal, searchModal, manualEntry };
    },
    { initialProps }
  );

  return { ...view, ...callbacks, initialProps };
};

describe('useManualFoodEntry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (showFoodLogToast as Mock).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('adds a manual food entry with nullable micros, toasts, and closes search after 250ms', () => {
    const { result, onAddFoodEntry } = renderManualEntry();

    act(() => {
      result.current.searchModal.open();
      result.current.manualEntry.openAdd();
    });
    expect(result.current.modal.isOpen).toBe(true);
    expect(result.current.manualEntry.mode).toBe('add');

    act(() => {
      result.current.manualEntry.setName('  Protein Shake  ');
      result.current.manualEntry.setNutrientField('calories', '220');
      result.current.manualEntry.setNutrientField('protein', '30');
      result.current.manualEntry.setNutrientField('fiber', '0');
      result.current.manualEntry.setNutrientField('unknown', '999');
    });
    expect(result.current.manualEntry.nutrientValues).toMatchObject({
      calories: '220',
      protein: '30',
      fiber: '0',
      sodium: '',
    });

    act(() => {
      result.current.manualEntry.handleSave();
    });

    expect(onAddFoodEntry).toHaveBeenCalledTimes(1);
    const saved = onAddFoodEntry.mock.calls[0][2];
    expect(onAddFoodEntry.mock.calls[0][0]).toBe(DATE_KEY);
    expect(onAddFoodEntry.mock.calls[0][1]).toBe('lunch');
    expect(saved).toMatchObject({
      name: 'Protein Shake',
      calories: 220,
      protein: 30,
      carbs: 0,
      fats: 0,
      fiber: 0,
      sodium: null,
      saturatedFats: null,
      sugars: null,
      grams: null,
    });
    expect(showFoodLogToast).toHaveBeenCalledWith(
      {
        action: 'logged',
        name: 'Protein Shake',
        mealType: 'lunch',
        grams: null,
        calories: 220,
        dateKey: DATE_KEY,
      },
      { units: UNITS }
    );
    expect(result.current.modal.isClosing).toBe(true);
    expect(result.current.searchModal.isClosing).toBe(false);

    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(result.current.searchModal.isClosing).toBe(true);
  });

  it('edits an existing manual entry in place without closing the search modal', () => {
    const { result, onUpdateFoodEntry } = renderManualEntry();

    act(() => {
      result.current.searchModal.open();
      result.current.manualEntry.openEditEntry(
        {
          id: 'entry-42',
          name: 'Coffee',
          calories: 50,
          protein: 2,
          carbs: 5,
          fats: 2,
          fiber: 0,
          sodium: 30,
          saturatedFats: 1,
          sugars: 4,
        } as unknown as FoodEntry,
        'breakfast'
      );
    });
    expect(result.current.manualEntry.mode).toBe('edit');

    act(() => {
      result.current.manualEntry.setName((prev) => `${prev} Latte`);
      result.current.manualEntry.setNutrientField('calories', '120');
    });
    act(() => {
      result.current.manualEntry.handleSave();
    });

    expect(onUpdateFoodEntry).toHaveBeenCalledTimes(1);
    expect(onUpdateFoodEntry.mock.calls[0][1]).toBe('breakfast');
    expect(onUpdateFoodEntry.mock.calls[0][2]).toMatchObject({
      id: 'entry-42',
      name: 'Coffee Latte',
      calories: 120,
      fiber: 0,
      sodium: 30,
      saturatedFats: 1,
      sugars: 4,
      grams: null,
    });
    expect(showFoodLogToast).toHaveBeenCalledWith(
      {
        action: 'updated',
        name: 'Coffee Latte',
        mealType: 'breakfast',
        grams: null,
        calories: 120,
        dateKey: DATE_KEY,
      },
      { units: UNITS }
    );

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current.searchModal.isOpen).toBe(true);
  });

  it('preserves identity on weightless recent relog and drops it when renamed', () => {
    const { result, onAddFoodEntry } = renderManualEntry();
    const recent = {
      id: 'old-id',
      foodId: 'food-99',
      source: 'manual',
      name: 'Takeout Bowl',
      calories: 640,
      protein: 35,
      carbs: 70,
      fats: 22,
    };

    act(() => {
      result.current.manualEntry.openRelogRecent(recent);
    });
    expect(result.current.manualEntry.mode).toBe('add');
    act(() => {
      result.current.manualEntry.handleSave({ closeSearchModal: false });
    });
    expect(onAddFoodEntry.mock.calls[0][2]).toMatchObject({
      foodId: 'food-99',
      source: 'manual',
      name: 'Takeout Bowl',
      calories: 640,
    });
    expect(onAddFoodEntry.mock.calls[0][2].id).not.toBe('old-id');

    act(() => {
      vi.advanceTimersByTime(180);
    });

    act(() => {
      result.current.manualEntry.openRelogRecent(recent);
    });
    act(() => {
      result.current.manualEntry.setName('Homemade Bowl');
    });
    act(() => {
      result.current.manualEntry.handleSave({ closeSearchModal: false });
    });
    expect(onAddFoodEntry.mock.calls[1][2].name).toBe('Homemade Bowl');
    expect(onAddFoodEntry.mock.calls[1][2].foodId).toBeUndefined();
  });

  it('updates manual favourites and logs entry honoring close options', () => {
    const { result, onUpdateFoodFavourite, onAddFoodEntry } =
      renderManualEntry();

    act(() => {
      result.current.searchModal.open();
      result.current.manualEntry.openEditFavourite({
        id: 'fav-7',
        name: 'House Smoothie',
        calories: 310,
        protein: 24,
        carbs: 40,
        fats: 6,
      });
    });
    expect(result.current.manualEntry.mode).toBe('edit');

    act(() => {
      result.current.manualEntry.setNutrientField('calories', '340');
    });
    act(() => {
      result.current.manualEntry.handleSave({
        closeEntryModal: false,
        closeSearchModal: false,
      });
    });

    expect(onUpdateFoodFavourite).toHaveBeenCalledWith('fav-7', {
      calories: 340,
      protein: 24,
      carbs: 40,
      fats: 6,
      fiber: null,
      sodium: null,
      saturatedFats: null,
      sugars: null,
    });
    expect(onAddFoodEntry).toHaveBeenCalledTimes(1);
    expect(result.current.modal.isClosing).toBe(false);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(result.current.searchModal.isClosing).toBe(false);

    act(() => {
      result.current.manualEntry.handleSave();
    });
    expect(result.current.modal.isClosing).toBe(true);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(result.current.searchModal.isClosing).toBe(true);
  });

  it('retains form state through 179ms of close animation then resets to idle defaults at 180ms', () => {
    const { result } = renderManualEntry();

    act(() => {
      result.current.manualEntry.openEditEntry(
        { id: 'e-1', name: 'Oats', calories: 180 } as FoodEntry,
        'breakfast'
      );
    });
    act(() => {
      result.current.modal.requestClose();
    });

    act(() => {
      vi.advanceTimersByTime(179);
    });
    expect(result.current.modal.isClosing).toBe(true);
    expect(result.current.manualEntry.name).toBe('Oats');
    expect(result.current.manualEntry.calories).toBe('180');
    expect(result.current.manualEntry.mode).toBe('edit');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.modal.isOpen).toBe(false);
    expect(result.current.modal.isClosing).toBe(false);
    expect(result.current.manualEntry.name).toBe('');
    expect(result.current.manualEntry.calories).toBe('');
    expect(result.current.manualEntry.mode).toBe('add');
  });
});
