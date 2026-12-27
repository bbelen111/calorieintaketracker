import { act, renderHook } from '@testing-library/react';
import type { Mock } from 'vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { showFoodLogToast } from '../services/toast.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import { useAnimatedModal } from './useAnimatedModal.ts';
import { useFoodLoggingFlow } from './useFoodLoggingFlow.ts';
import type { FoodEntry, FoodItem, Recipe } from '../types/food.ts';
import type { DateKey } from '../types/primitives.ts';
import type { Overrides } from '../tests/types.ts';

type Options = Parameters<typeof useFoodLoggingFlow>[0];

const mockGetFoodById = vi.fn();

vi.mock('../services/foodCatalog.ts', () => ({
  getFoodById: (...args: unknown[]) => mockGetFoodById(...args),
}));

vi.mock('../services/toast.ts', () => ({
  showFoodLogToast: vi.fn(),
}));

const UNITS = { energy: { isKj: false } };
const TODAY = getTodayDateKey();
const PAST_DATE = '2026-01-12' as DateKey;

const SAMPLE_RECIPE = {
  id: 'recipe-1',
  name: 'Overnight Oats',
  servings: 2,
  cookedWeightGrams: 400,
  ingredients: [
    {
      name: 'Oats',
      grams: 100,
      per100g: {
        calories: 380,
        protein: 13,
        carbs: 67,
        fats: 7,
      },
    },
  ],
};

const renderFoodFlow = (overrides: Overrides<Options> = {}) => {
  const callbacks = {
    setMealType: overrides.setMealType ?? vi.fn(),
    onSetTrackerSelectedDate: overrides.onSetTrackerSelectedDate ?? vi.fn(),
    getNutritionData: overrides.getNutritionData ?? vi.fn(() => ({})),
    onAddFoodEntry: overrides.onAddFoodEntry ?? vi.fn(),
    onUpdateFoodEntry: overrides.onUpdateFoodEntry ?? vi.fn(),
    onDeleteFoodEntry: overrides.onDeleteFoodEntry ?? vi.fn(),
    onDeleteMeal: overrides.onDeleteMeal ?? vi.fn(),
    onAddFoodFavourite: overrides.onAddFoodFavourite ?? vi.fn(),
    onUpdateFoodFavourite: overrides.onUpdateFoodFavourite ?? vi.fn(),
    onRemoveFoodFavourite: overrides.onRemoveFoodFavourite ?? vi.fn(),
    onAddRecipe: overrides.onAddRecipe ?? vi.fn(() => true),
    onUpdateRecipe: overrides.onUpdateRecipe ?? vi.fn(() => true),
    onResetManualEntry: overrides.onResetManualEntry ?? vi.fn(),
    onOpenManualEdit: overrides.onOpenManualEdit ?? vi.fn(),
    onOpenManualRelog: overrides.onOpenManualRelog ?? vi.fn(),
    onOpenManualEditFavourite: overrides.onOpenManualEditFavourite ?? vi.fn(),
  };

  const initialProps = {
    mealType: 'lunch',
    trackerSelectedDate: PAST_DATE,
    nutritionData: {},
    recipes: [],
    foodFavourites: [],
    cachedFoods: [],
    units: UNITS,
    ...overrides,
    ...callbacks,
  };

  const view = renderHook(
    (props) => {
      const mealTypePickerModal = useAnimatedModal(false, 180);
      const foodSearchModal = useAnimatedModal(false, 180);
      const foodPortionModal = useAnimatedModal(false, 180);
      const flow = useFoodLoggingFlow({
        ...props,
        mealTypePickerModal,
        foodSearchModal,
        foodPortionModal,
      } as unknown as Options);
      return {
        mealTypePickerModal,
        foodSearchModal,
        foodPortionModal,
        flow,
      };
    },
    { initialProps }
  );

  return { ...view, ...callbacks, initialProps };
};

describe('useFoodLoggingFlow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    (showFoodLogToast as Mock).mockClear();
    mockGetFoodById.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('routes meal entry flow, Home log shortcut, meal type selection, and search cancel', () => {
    const {
      result,
      setMealType,
      onSetTrackerSelectedDate,
      onResetManualEntry,
    } = renderFoodFlow();

    act(() => {
      result.current.flow.startMealEntryFlow();
    });
    expect(result.current.mealTypePickerModal.isOpen).toBe(true);
    expect(result.current.foodSearchModal.isOpen).toBe(false);

    act(() => {
      result.current.flow.handleLogFoodFromHome();
    });
    expect(onSetTrackerSelectedDate).toHaveBeenCalledWith(TODAY);

    act(() => {
      result.current.flow.handleMealTypeSelect('dinner');
    });
    expect(setMealType).toHaveBeenCalledWith('dinner');
    expect(onResetManualEntry).toHaveBeenCalledTimes(1);
    expect(result.current.foodSearchModal.isOpen).toBe(true);

    act(() => {
      result.current.flow.handleFoodSearchCancel();
    });
    expect(result.current.foodSearchModal.isClosing).toBe(true);
  });

  it('adds and edits portioned foods while preserving metadata/id/timestamp and firing toasts', () => {
    const food = {
      id: 'f-1',
      name: 'Chicken Breast',
      entryMetadata: { source: 'local', category: 'protein' },
    } as unknown as FoodItem;
    const { result, onAddFoodEntry } = renderFoodFlow();

    act(() => {
      result.current.foodSearchModal.open();
      result.current.flow.handleSelectFoodFromSearch(food);
    });
    expect(result.current.foodPortionModal.isOpen).toBe(true);
    expect(result.current.flow.selectedFoodForPortion).toBe(food);

    act(() => {
      result.current.flow.handleAddFoodFromPortion({
        name: 'Chicken Breast',
        grams: 150,
        calories: 248,
      } as FoodEntry);
    });
    expect(onAddFoodEntry).toHaveBeenCalledWith(PAST_DATE, 'lunch', {
      source: 'local',
      category: 'protein',
      name: 'Chicken Breast',
      grams: 150,
      calories: 248,
    });
    expect(showFoodLogToast).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'logged', mealType: 'lunch' }),
      { units: UNITS }
    );
    expect(result.current.foodPortionModal.isClosing).toBe(true);
    expect(result.current.foodSearchModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });

    // Editing an existing entry preserves id, timestamp, and extra metadata
    const existing = {
      id: 'entry-9',
      foodId: 'f-1',
      source: 'local',
      timestamp: '2026-01-12T12:00:00.000Z',
      name: 'Chicken Breast',
      grams: 150,
      calories: 248,
    };
    const editHook = renderFoodFlow({
      recipes: [],
      nutritionData: { [PAST_DATE]: { dinner: [existing] } },
    });
    mockGetFoodById.mockResolvedValueOnce(food);

    act(() => {
      void editHook.result.current.flow.handleEditFoodEntry(
        'dinner',
        'entry-9'
      );
    });
    return Promise.resolve().then(async () => {
      await act(async () => {
        await Promise.resolve();
      });
      expect(editHook.result.current.foodPortionModal.isOpen).toBe(true);
      expect(editHook.result.current.flow.editingPortionEntry).toEqual({
        ...existing,
        mealType: 'dinner',
      });

      act(() => {
        editHook.result.current.flow.handleAddFoodFromPortion({
          name: 'Chicken Breast',
          grams: 200,
          calories: 330,
        } as FoodEntry);
      });
      expect(editHook.onUpdateFoodEntry).toHaveBeenCalledWith(
        PAST_DATE,
        'dinner',
        {
          id: 'entry-9',
          foodId: 'f-1',
          source: 'local',
          timestamp: '2026-01-12T12:00:00.000Z',
          name: 'Chicken Breast',
          grams: 200,
          calories: 330,
        }
      );
    });
  });

  it('delegates manual edits and weightless recents, and resolves recipes/catalog foods dynamically', async () => {
    const manualEntry = { id: 'm-1', name: 'Snack', grams: null };
    const recipeEntry = {
      id: 'r-1',
      foodId: 'recipe-1',
      name: 'Overnight Oats',
      grams: 200,
    };
    const catalogRecent = {
      id: 'rec-1',
      foodId: 'cat-42',
      name: 'Rice',
      grams: 180,
    };
    const catalogFood = {
      id: 'cat-42',
      name: 'Rice',
      per100g: { calories: 130, protein: 2.7, carbs: 28, fats: 0.3 },
    };
    mockGetFoodById.mockResolvedValue(catalogFood);

    const { result, onOpenManualEdit, onOpenManualRelog, setMealType } =
      renderFoodFlow({
        recipes: [SAMPLE_RECIPE],
        nutritionData: {
          [PAST_DATE]: { lunch: [manualEntry, recipeEntry] },
        },
      });

    await act(async () => {
      await result.current.flow.handleEditFoodEntry('lunch', 'm-1');
    });
    expect(setMealType).toHaveBeenCalledWith('lunch');
    expect(onOpenManualEdit).toHaveBeenCalledWith(manualEntry, 'lunch');

    await act(async () => {
      await result.current.flow.handleEditFoodEntry('lunch', 'r-1');
    });
    expect(result.current.foodPortionModal.isOpen).toBe(true);
    expect(result.current.flow.selectedFoodForPortion!.isRecipe).toBe(true);
    expect(result.current.flow.portionInitialGrams).toBe(200);
    expect(mockGetFoodById).not.toHaveBeenCalled();

    act(() => {
      result.current.foodPortionModal.forceClose();
    });

    await act(async () => {
      await result.current.flow.handleSelectRecentFood({
        id: 'wl-1',
        name: 'Quick Meal',
        grams: 0,
      });
    });
    expect(onOpenManualRelog).toHaveBeenCalledWith({
      id: 'wl-1',
      name: 'Quick Meal',
      grams: 0,
    });

    await act(async () => {
      await result.current.flow.handleSelectRecentFood(catalogRecent);
    });
    expect(mockGetFoodById).toHaveBeenCalledWith('cat-42');
    expect(result.current.flow.selectedFoodForPortion).toEqual(catalogFood);
    expect(result.current.flow.portionInitialGrams).toBe(180);
  });

  it('handles custom foods, recipe saves, favourites, deletes, and checkFoodExistsInFavourites', () => {
    const customFood = {
      id: 'custom-1',
      name: 'Homemade Chili',
      per100g: { calories: 140, protein: 12, carbs: 10, fats: 5 },
      portions: [],
    };
    const nutritionSnapshot = {
      [PAST_DATE]: {
        lunch: [{ id: 'del-1', name: 'Apple' }],
        dinner: [
          { id: 'd-1', name: 'Soup' },
          { id: 'd-2', name: 'Bread' },
        ],
      },
    };
    const {
      result,
      onAddFoodFavourite,
      onUpdateFoodFavourite,
      onRemoveFoodFavourite,
      onAddRecipe,
      onAddFoodEntry,
      onOpenManualEditFavourite,
      onDeleteFoodEntry,
      onDeleteMeal,
    } = renderFoodFlow({
      foodFavourites: [
        { id: 'fav-c', foodId: 'custom-1', name: 'Homemade Chili' },
        { id: 'fav-m', name: 'Shake', source: 'manual' },
      ],
      getNutritionData: (() => nutritionSnapshot) as Mock,
    });

    expect(
      result.current.flow.checkFoodExistsInFavourites('  homemade chili ')
    ).toBe(true);
    expect(result.current.flow.checkFoodExistsInFavourites('Missing')).toBe(
      false
    );

    act(() => {
      result.current.flow.handleAddCustomFood(customFood, { log: true });
    });
    expect(result.current.flow.customFoods).toEqual([customFood]);
    expect(onAddFoodFavourite).toHaveBeenCalledTimes(1);
    expect(result.current.foodPortionModal.isOpen).toBe(true);

    act(() => {
      result.current.flow.handleAddCustomFood(
        { ...customFood, name: 'Chili v2' },
        { isEditing: true }
      );
    });
    expect(onUpdateFoodFavourite).toHaveBeenCalledWith(
      'fav-c',
      expect.objectContaining({ name: 'Chili v2' })
    );

    act(() => {
      result.current.flow.handleDeleteFoodFavourite('fav-c');
    });
    expect(result.current.flow.customFoods).toEqual([]);
    expect(onRemoveFoodFavourite).toHaveBeenCalledWith('fav-c');

    act(() => {
      result.current.foodPortionModal.forceClose();
      result.current.flow.handleSaveRecipe(SAMPLE_RECIPE as unknown as Recipe, {
        log: true,
      });
    });
    expect(onAddRecipe).toHaveBeenCalledWith(SAMPLE_RECIPE);
    expect(result.current.foodPortionModal.isOpen).toBe(true);
    expect(result.current.flow.selectedFoodForPortion!.isRecipe).toBe(true);

    act(() => {
      result.current.flow.handleEditFoodFavourite(null!, {
        id: 'fav-m',
        source: 'manual',
      });
    });
    expect(onOpenManualEditFavourite).toHaveBeenCalledWith({
      id: 'fav-m',
      source: 'manual',
    });

    act(() => {
      result.current.flow.handleSelectFoodFavourite(
        { name: 'Banana', grams: 120, calories: 105 } as FoodEntry,
        { closeModal: false }
      );
    });
    expect(onAddFoodEntry).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.flow.handleDeleteFoodEntryFromSearch('lunch', 'del-1');
    });
    expect(onDeleteFoodEntry).toHaveBeenCalledWith(PAST_DATE, 'lunch', 'del-1');
    expect(showFoodLogToast).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'removed', name: 'Apple' }),
      { units: UNITS }
    );

    act(() => {
      result.current.flow.handleDeleteMeal(PAST_DATE, 'dinner');
    });
    expect(onDeleteMeal).toHaveBeenCalledWith(PAST_DATE, 'dinner');
    expect(showFoodLogToast).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'removed_meal', count: 2 }),
      { units: UNITS }
    );

    act(() => {
      result.current.flow.handleCreateFoodFavourite(
        { foodId: 'x', name: 'Yogurt', grams: 170, calories: 100 } as FoodEntry,
        { id: 'x', name: 'Yogurt', source: 'cloud' } as FoodItem
      );
    });
    expect(onAddFoodFavourite).toHaveBeenLastCalledWith(
      expect.objectContaining({
        foodId: 'x',
        name: 'Yogurt',
        source: 'cloud',
        isCustom: false,
      })
    );
  });

  it('saves a favourite with its fiber, sodium, saturated fat and sugars', () => {
    const { result, onAddFoodFavourite } = renderFoodFlow();

    act(() => {
      result.current.flow.handleCreateFoodFavourite({
        name: 'Bean chili',
        grams: null,
        calories: 420,
        protein: 24,
        carbs: 48,
        fats: 12,
        fiber: 14.5,
        sodium: 0,
        sugars: 6,
        source: 'ai',
      });
    });

    // Zero is a measured value; a missing one stays untracked.
    expect(onAddFoodFavourite).toHaveBeenCalledWith(
      expect.objectContaining({
        fiber: 14.5,
        sodium: 0,
        saturatedFats: null,
        sugars: 6,
      })
    );
  });

  it('retains portion state through 179ms of close animation then resets at 180ms', () => {
    const food = { id: 'f-2', name: 'Salmon' } as FoodItem;
    const { result } = renderFoodFlow();

    act(() => {
      result.current.flow.handleSelectFoodFromSearch(food);
    });
    act(() => {
      result.current.foodPortionModal.requestClose();
    });

    act(() => {
      vi.advanceTimersByTime(179);
    });
    expect(result.current.foodPortionModal.isClosing).toBe(true);
    expect(result.current.flow.selectedFoodForPortion).toBe(food);

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.foodPortionModal.isOpen).toBe(false);
    expect(result.current.foodPortionModal.isClosing).toBe(false);
    expect(result.current.flow.selectedFoodForPortion).toBe(null);
    expect(result.current.flow.editingPortionEntry).toBe(null);
    expect(result.current.flow.portionInitialGrams).toBe(null);
  });
});
