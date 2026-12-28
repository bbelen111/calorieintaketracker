import { useCallback, useState } from 'react';
import { showFoodLogToast } from '../services/toast.ts';
import { getTodayDateKey } from '../utils/data/dateKeys.ts';
import {
  buildFallbackFoodFromEntry,
  resolveFoodForRelog,
} from '../utils/food/loggedEntry.ts';
import { buildRecipeFood, getRecipeStartGrams } from '../utils/food/recipe.ts';
import type {
  FoodEntry,
  FoodFavourite,
  FoodItem,
  NutritionData,
  Recipe,
  FavouritePortion,
  FavouriteSourceFood,
} from '../types/food.ts';
import type { DateKey, EntityId } from '../types/primitives.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type { ModalControl } from '../types/ui.ts';
import type { RelogFood } from '../utils/food/loggedEntry.ts';
import type { UnitFormatter } from '../utils/units/unitFormatter.ts';

/** What the portion modal edits; its entry also names the meal it is in. */
type EditingEntry = FoodEntry & { mealType: string };

interface PortionState {
  selectedFood: RelogFood | null;
  editingEntry: EditingEntry | null;
  initialGrams: number | null | undefined;
}

/** `closeModal` is the default for both modals. */
export interface ClosePortionOptions {
  closeModal?: boolean;
  closePortionModal?: boolean;
  closeSearchModal?: boolean;
}

interface FoodLoggingOptions {
  mealType: string | null;
  setMealType: (mealType: string) => void;
  trackerSelectedDate: DateKey;
  onSetTrackerSelectedDate: (date: DateKey) => void;
  nutritionData: NutritionData;
  getNutritionData: () => NutritionData | null | undefined;
  recipes: Recipe[];
  foodFavourites: FoodFavourite[];
  cachedFoods: FoodItem[];
  units: UnitFormatter;
  mealTypePickerModal: ModalControl;
  foodSearchModal: ModalControl;
  foodPortionModal: ModalControl;
  onAddFoodEntry: EnergyMapActions['addFoodEntry'];
  onUpdateFoodEntry: EnergyMapActions['updateFoodEntry'];
  onDeleteFoodEntry: EnergyMapActions['deleteFoodEntry'];
  onDeleteMeal: EnergyMapActions['deleteMeal'];
  onAddFoodFavourite: EnergyMapActions['addFoodFavourite'];
  onUpdateFoodFavourite: EnergyMapActions['updateFoodFavourite'];
  onRemoveFoodFavourite: EnergyMapActions['removeFoodFavourite'];
  onAddRecipe: EnergyMapActions['addRecipe'];
  onUpdateRecipe: EnergyMapActions['updateRecipe'];
  onResetManualEntry: () => void;
  onOpenManualEdit: (entry: FoodEntry, mealType: string) => void;
  onOpenManualRelog: (entry: Partial<FoodEntry>) => void;
  onOpenManualEditFavourite: (favourite: FoodFavourite) => void;
}

const DEFAULT_PORTION_GRAMS = 100;

const IDLE_PORTION_STATE: PortionState = {
  selectedFood: null,
  editingEntry: null,
  initialGrams: null,
};

export const useFoodLoggingFlow = ({
  mealType,
  setMealType,
  trackerSelectedDate,
  onSetTrackerSelectedDate,
  nutritionData,
  getNutritionData,
  recipes,
  foodFavourites,
  cachedFoods,
  units,
  mealTypePickerModal,
  foodSearchModal,
  foodPortionModal,
  onAddFoodEntry,
  onUpdateFoodEntry,
  onDeleteFoodEntry,
  onDeleteMeal,
  onAddFoodFavourite,
  onUpdateFoodFavourite,
  onRemoveFoodFavourite,
  onAddRecipe,
  onUpdateRecipe,
  onResetManualEntry,
  onOpenManualEdit,
  onOpenManualRelog,
  onOpenManualEditFavourite,
}: FoodLoggingOptions) => {
  const { open: showFoodPortionModal, requestClose: hideFoodPortionModal } =
    foodPortionModal;
  const { open: showMealTypePickerModal } = mealTypePickerModal;
  const { open: showFoodSearchModal, requestClose: hideFoodSearchModal } =
    foodSearchModal;
  const [portionState, setPortionState] = useState(IDLE_PORTION_STATE);
  const [customFoods, setCustomFoods] = useState<FoodItem[]>([]);

  const isPortionModalActive =
    foodPortionModal.isOpen || foodPortionModal.isClosing;
  const selectedFoodForPortion = isPortionModalActive
    ? portionState.selectedFood
    : null;
  const editingPortionEntry = isPortionModalActive
    ? portionState.editingEntry
    : null;
  const portionInitialGrams = isPortionModalActive
    ? portionState.initialGrams
    : null;

  const startMealEntryFlow = useCallback(
    (nextMealType = '') => {
      if (!nextMealType) {
        showMealTypePickerModal();
        return;
      }

      setMealType(nextMealType);
      onResetManualEntry();
      showFoodSearchModal();
    },
    [
      showFoodSearchModal,
      showMealTypePickerModal,
      onResetManualEntry,
      setMealType,
    ]
  );

  // Home's "Log food" shortcut pins the tracker date to today so a tap from
  // Home never silently logs onto whatever past date the Tracker was browsing.
  const handleLogFoodFromHome = useCallback(() => {
    onSetTrackerSelectedDate(getTodayDateKey());
    startMealEntryFlow();
  }, [onSetTrackerSelectedDate, startMealEntryFlow]);

  const handleMealTypeSelect = useCallback(
    (nextMealType: string) => {
      if (!nextMealType) {
        return;
      }

      setMealType(nextMealType);
      startMealEntryFlow(nextMealType);
    },
    [setMealType, startMealEntryFlow]
  );

  const openFoodSearchForMeal = useCallback(
    (nextMealType: string) => {
      startMealEntryFlow(nextMealType);
    },
    [startMealEntryFlow]
  );

  const handleFoodSearchCancel = useCallback(() => {
    hideFoodSearchModal();
  }, [hideFoodSearchModal]);

  const handleSelectFoodFromSearch = useCallback(
    (food: FoodItem) => {
      setPortionState({
        selectedFood: food,
        editingEntry: null,
        // A recipe opens on one serving's weight; every other food keeps the
        // portion modal's own default.
        initialGrams: getRecipeStartGrams(food),
      });
      showFoodPortionModal();
    },
    [showFoodPortionModal]
  );

  const handleAddFoodFromPortion = useCallback(
    (foodEntry: FoodEntry, options: ClosePortionOptions = {}) => {
      const shouldClosePortionModal =
        options?.closePortionModal ?? options?.closeModal !== false;
      const shouldCloseSearchModal =
        options?.closeSearchModal ?? shouldClosePortionModal;

      if (editingPortionEntry) {
        const targetMealType = editingPortionEntry.mealType || mealType;
        if (!targetMealType) {
          return;
        }

        // The portion modal only rebuilds the food and portion, so everything
        // else on the logged entry (category, source...) is carried over.
        const previousEntry: FoodEntry & { mealType?: string } = {
          ...editingPortionEntry,
        };
        delete previousEntry.mealType;

        const updatedEntry = {
          ...previousEntry,
          ...foodEntry,
          id: editingPortionEntry.id,
          timestamp: editingPortionEntry.timestamp ?? foodEntry.timestamp,
          foodId:
            foodEntry.foodId ??
            selectedFoodForPortion?.id ??
            editingPortionEntry.foodId,
        };

        onUpdateFoodEntry(trackerSelectedDate, targetMealType, updatedEntry);

        showFoodLogToast(
          {
            action: 'updated',
            name: updatedEntry.name,
            mealType: targetMealType,
            grams: updatedEntry.grams,
            calories: updatedEntry.calories,
            dateKey: trackerSelectedDate,
          },
          { units }
        );

        if (shouldClosePortionModal) {
          hideFoodPortionModal();
        }
        return;
      }

      if (!mealType) {
        return;
      }

      const nextEntry = {
        ...selectedFoodForPortion?.entryMetadata,
        ...foodEntry,
      };

      onAddFoodEntry(trackerSelectedDate, mealType, nextEntry);

      showFoodLogToast(
        {
          action: 'logged',
          name: nextEntry.name,
          mealType,
          grams: nextEntry.grams,
          calories: nextEntry.calories,
          dateKey: trackerSelectedDate,
        },
        { units }
      );

      if (shouldClosePortionModal) {
        hideFoodPortionModal();
      }

      if (shouldCloseSearchModal) {
        hideFoodSearchModal();
      }
    },
    [
      editingPortionEntry,
      hideFoodPortionModal,
      hideFoodSearchModal,
      mealType,
      onAddFoodEntry,
      onUpdateFoodEntry,
      selectedFoodForPortion,
      trackerSelectedDate,
      units,
    ]
  );

  const handleEditFoodEntry = useCallback(
    async (targetMealType: string, entryId: EntityId) => {
      const dateData = nutritionData[trackerSelectedDate] || {};
      const mealEntries = Array.isArray(dateData[targetMealType])
        ? dateData[targetMealType]
        : [];
      const existing = mealEntries.find((entry) => entry.id === entryId);
      if (!existing) {
        return;
      }

      const isManualEntry =
        !Number.isFinite(existing.grams) || existing.grams <= 0;

      if (isManualEntry) {
        setMealType(targetMealType);
        onOpenManualEdit(existing, targetMealType);
        return;
      }

      // Open FoodPortionModal for entries with grams. A recipe entry resolves
      // to the live recipe (so its "1 serving" portion is still offered); a
      // recipe that has since been deleted falls back to the entry's own
      // snapshot like any other custom food.
      const recipeFood = existing.foodId
        ? buildRecipeFood((recipes ?? []).find((r) => r.id === existing.foodId))
        : null;
      let resolvedFood: FoodItem | null = recipeFood;
      if (!resolvedFood) {
        const { getFoodById: getFoodByIdFromCatalog } =
          await import('../services/foodCatalog.ts');
        const resolvedFoodFromCatalog = existing.foodId
          ? await getFoodByIdFromCatalog(existing.foodId)
          : null;
        resolvedFood =
          resolvedFoodFromCatalog || buildFallbackFoodFromEntry(existing);
      }

      setMealType(targetMealType);
      setPortionState({
        selectedFood: resolvedFood,
        editingEntry: { ...existing, mealType: targetMealType },
        initialGrams: existing.grams,
      });
      showFoodPortionModal();
    },
    [
      showFoodPortionModal,
      nutritionData,
      onOpenManualEdit,
      recipes,
      setMealType,
      trackerSelectedDate,
    ]
  );

  const handleSelectRecentFood = useCallback(
    async (recentEntry: Partial<FoodEntry> | null | undefined) => {
      if (!recentEntry) {
        return;
      }

      if (!(Number(recentEntry.grams) > 0)) {
        onOpenManualRelog(recentEntry);
        return;
      }

      const food = await resolveFoodForRelog(recentEntry, {
        recipes,
        favourites: foodFavourites,
        cachedFoods,
        getCatalogFoodById: async (foodId) => {
          const { getFoodById } = await import('../services/foodCatalog.ts');
          return getFoodById(foodId);
        },
      });

      setPortionState({
        selectedFood: food,
        editingEntry: null,
        initialGrams: recentEntry.grams,
      });
      showFoodPortionModal();
    },
    [
      cachedFoods,
      foodFavourites,
      showFoodPortionModal,
      onOpenManualRelog,
      recipes,
    ]
  );

  const handleAddCustomFood = useCallback(
    (
      customFood: FoodItem,
      options: {
        isEditing?: boolean;
        favouriteId?: EntityId | null;
        log?: boolean;
      } = {}
    ) => {
      const favourite = {
        foodId: customFood.id,
        name: customFood.name,
        category: customFood.category || 'custom',
        tags:
          Array.isArray(customFood.tags) && customFood.tags.length > 0
            ? customFood.tags
            : [customFood.category || 'custom', 'custom'],
        grams: DEFAULT_PORTION_GRAMS,
        calories: customFood.per100g?.calories || 0,
        protein: customFood.per100g?.protein || 0,
        carbs: customFood.per100g?.carbs || 0,
        fats: customFood.per100g?.fats || 0,
        fiber: customFood.per100g?.fiber ?? null,
        sodium: customFood.per100g?.sodium ?? null,
        saturatedFats: customFood.per100g?.saturatedFats ?? null,
        sugars: customFood.per100g?.sugars ?? null,
        isCustom: true,
        source: 'user',
        per100g: customFood.per100g,
        portions: customFood.portions || [],
      };

      if (options.isEditing) {
        setCustomFoods((prev) =>
          prev.map((item) => (item.id === customFood.id ? customFood : item))
        );
        const targetFavouriteId =
          options.favouriteId ??
          (foodFavourites ?? []).find((fav) => fav.foodId === customFood.id)
            ?.id;
        if (targetFavouriteId != null) {
          onUpdateFoodFavourite(targetFavouriteId, favourite);
        } else {
          onAddFoodFavourite(favourite);
        }
      } else {
        setCustomFoods((prev) => [...prev, customFood]);
        onAddFoodFavourite(favourite);
      }

      if (options.log) {
        setPortionState({
          selectedFood: customFood,
          editingEntry: null,
          initialGrams: null,
        });
        showFoodPortionModal();
      }
    },
    [
      foodFavourites,
      showFoodPortionModal,
      onAddFoodFavourite,
      onUpdateFoodFavourite,
    ]
  );

  const handleDeleteFoodFavourite = useCallback(
    (favouriteId: EntityId) => {
      const target = (foodFavourites ?? []).find(
        (fav) => fav.id === favouriteId
      );
      if (target?.foodId) {
        setCustomFoods((prev) =>
          prev.filter((item) => item.id !== target.foodId)
        );
      }
      onRemoveFoodFavourite(favouriteId);
    },
    [foodFavourites, onRemoveFoodFavourite]
  );

  const handleSaveRecipe = useCallback(
    (
      recipe: Omit<Recipe, 'updatedAt'>,
      options: { isEditing?: boolean; log?: boolean } = {}
    ) => {
      const saved = options.isEditing
        ? onUpdateRecipe(recipe.id, recipe)
        : onAddRecipe(recipe);
      if (!saved || !options.log) {
        return;
      }

      const food = buildRecipeFood(recipe);
      if (!food) {
        return;
      }
      setPortionState({
        selectedFood: food,
        editingEntry: null,
        initialGrams: getRecipeStartGrams(food),
      });
      showFoodPortionModal();
    },
    [showFoodPortionModal, onAddRecipe, onUpdateRecipe]
  );

  const handleSelectFoodFavourite = useCallback(
    (foodEntry: FoodEntry, options: { closeModal?: boolean } = {}) => {
      if (!mealType) {
        return;
      }

      onAddFoodEntry(trackerSelectedDate, mealType, foodEntry);

      showFoodLogToast(
        {
          action: 'logged',
          name: foodEntry?.name,
          mealType,
          grams: foodEntry?.grams,
          calories: foodEntry?.calories,
          dateKey: trackerSelectedDate,
        },
        { units }
      );

      if (options?.closeModal === false) {
        return;
      }

      hideFoodSearchModal();
    },
    [hideFoodSearchModal, mealType, onAddFoodEntry, trackerSelectedDate, units]
  );

  const checkFoodExistsInFavourites = useCallback(
    (name: string | null | undefined) => {
      if (!name) return false;
      const lowerName = name.toLowerCase().trim();
      return foodFavourites.some(
        (fav) => fav.name?.toLowerCase().trim() === lowerName
      );
    },
    [foodFavourites]
  );

  const handleEditFoodFavourite = useCallback(
    (displayFood: FoodItem, favourite: FoodFavourite) => {
      if (favourite?.source === 'manual' || favourite?.category === 'manual') {
        onOpenManualEditFavourite(favourite);
        return;
      }

      setPortionState({
        selectedFood: displayFood,
        editingEntry: null,
        initialGrams: favourite?.grams ?? DEFAULT_PORTION_GRAMS,
      });
      showFoodPortionModal();
    },
    [showFoodPortionModal, onOpenManualEditFavourite]
  );

  const handleDeleteFoodEntry = useCallback(
    (date: DateKey, targetMealType: string, entryId: EntityId) => {
      if (!date || !targetMealType || entryId == null) {
        return;
      }

      const mealEntries = getNutritionData()?.[date]?.[targetMealType];
      const existing = Array.isArray(mealEntries)
        ? mealEntries.find((entry) => entry.id === entryId)
        : null;

      onDeleteFoodEntry(date, targetMealType, entryId);

      if (existing) {
        showFoodLogToast(
          {
            action: 'removed',
            name: existing.name,
            mealType: targetMealType,
            dateKey: date,
          },
          { units }
        );
      }
    },
    [getNutritionData, onDeleteFoodEntry, units]
  );

  const handleDeleteMeal = useCallback(
    (date: DateKey, targetMealType: string) => {
      if (!date || !targetMealType) {
        return;
      }

      const mealEntries = getNutritionData()?.[date]?.[targetMealType];
      const count = Array.isArray(mealEntries) ? mealEntries.length : 0;

      onDeleteMeal(date, targetMealType);

      if (count > 0) {
        showFoodLogToast(
          {
            action: 'removed_meal',
            mealType: targetMealType,
            count,
            dateKey: date,
          },
          { units }
        );
      }
    },
    [getNutritionData, onDeleteMeal, units]
  );

  const handleDeleteFoodEntryFromSearch = useCallback(
    (targetMealType: string, entryId: EntityId) => {
      handleDeleteFoodEntry(trackerSelectedDate, targetMealType, entryId);
    },
    [handleDeleteFoodEntry, trackerSelectedDate]
  );

  const handleCreateFoodFavourite = useCallback(
    (
      foodEntry:
        | (Omit<FoodEntry, 'id'> & { portionInfo?: FavouritePortion | null })
        | null
        | undefined,
      sourceFood?: FavouriteSourceFood | null
    ) => {
      if (!foodEntry) return;

      const source = foodEntry.source || sourceFood?.source || null;
      const resolvedCategory =
        foodEntry.category ||
        sourceFood?.category ||
        (source ? 'cached' : 'custom');

      const favourite = {
        foodId: foodEntry.foodId || sourceFood?.id || null,
        name: foodEntry.name || sourceFood?.name || 'Custom Food',
        brand: sourceFood?.brand || foodEntry.brand || null,
        category: resolvedCategory,
        grams: foodEntry.grams,
        calories: foodEntry.calories || 0,
        protein: foodEntry.protein || 0,
        carbs: foodEntry.carbs || 0,
        fats: foodEntry.fats || 0,
        fiber: foodEntry.fiber ?? null,
        sodium: foodEntry.sodium ?? null,
        saturatedFats: foodEntry.saturatedFats ?? null,
        sugars: foodEntry.sugars ?? null,
        isCustom: !foodEntry.foodId && !sourceFood?.id && !source,
        source,
        per100g: sourceFood?.per100g || null,
        portions: sourceFood?.portions || [],
        ...(foodEntry.portionInfo
          ? { portionInfo: foodEntry.portionInfo }
          : {}),
      };

      onAddFoodFavourite(favourite);
    },
    [onAddFoodFavourite]
  );

  return {
    selectedFoodForPortion,
    editingPortionEntry,
    portionInitialGrams,
    customFoods,
    startMealEntryFlow,
    handleLogFoodFromHome,
    handleMealTypeSelect,
    openFoodSearchForMeal,
    handleFoodSearchCancel,
    handleSelectFoodFromSearch,
    handleAddFoodFromPortion,
    handleEditFoodEntry,
    handleSelectRecentFood,
    handleAddCustomFood,
    handleDeleteFoodFavourite,
    handleSaveRecipe,
    handleSelectFoodFavourite,
    checkFoodExistsInFavourites,
    handleEditFoodFavourite,
    handleDeleteFoodEntry,
    handleDeleteMeal,
    handleDeleteFoodEntryFromSearch,
    handleCreateFoodFavourite,
  };
};
