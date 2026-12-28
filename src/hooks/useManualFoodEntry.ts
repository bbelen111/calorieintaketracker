import { useCallback, useMemo, useState } from 'react';
import { showFoodLogToast } from '../services/toast.ts';
import { pickManualRelogIdentity } from '../utils/food/loggedEntry.ts';
import type {
  FoodEntry,
  FoodFavourite,
  MacroKey,
  NutrientKey,
} from '../types/food.ts';
import type { DateKey, EntityId } from '../types/primitives.ts';
import type { EnergyMapActions } from '../types/store.ts';
import type { EntryMode, ModalControl } from '../types/ui.ts';
import type { UnitFormatter } from '../utils/units/unitFormatter.ts';

export type NutrientFieldKey = 'calories' | MacroKey | NutrientKey;

/** The form's text fields; empty = not entered. */
type ManualEntryFields = { name: string } & Record<NutrientFieldKey, string>;

interface ManualEntryState extends ManualEntryFields {
  mode: EntryMode;
  editingFoodEntryId: EntityId | null;
  editingMealType: string | null;
  editingManualFavouriteId: EntityId | null;
  manualRelogEntry: Partial<FoodEntry> | null;
}

/** `closeModal` is the default for both modals. */
export interface CloseEntryOptions {
  closeModal?: boolean;
  closeEntryModal?: boolean;
  closeSearchModal?: boolean;
}

interface ManualFoodEntryOptions {
  modal: ModalControl;
  searchModal: ModalControl;
  foodMealType: string | null;
  trackerSelectedDate: DateKey;
  units: UnitFormatter;
  onAddFoodEntry: EnergyMapActions['addFoodEntry'];
  onUpdateFoodEntry: EnergyMapActions['updateFoodEntry'];
  onUpdateFoodFavourite: EnergyMapActions['updateFoodFavourite'];
}

const IDLE_STATE: ManualEntryState = {
  name: '',
  calories: '',
  protein: '',
  carbs: '',
  fats: '',
  fiber: '',
  sodium: '',
  saturatedFats: '',
  sugars: '',
  mode: 'add',
  editingFoodEntryId: null,
  editingMealType: null,
  editingManualFavouriteId: null,
  manualRelogEntry: null,
};

const NUTRIENT_FIELD_KEYS = new Set<string>([
  'calories',
  'protein',
  'carbs',
  'fats',
  'fiber',
  'sodium',
  'saturatedFats',
  'sugars',
]);

const buildFieldsFromEntry = (
  entry: Partial<FoodEntry> | FoodFavourite = {}
): ManualEntryFields => ({
  name: entry.name || '',
  calories: String(entry.calories || ''),
  protein: String(entry.protein || ''),
  carbs: String(entry.carbs || ''),
  fats: String(entry.fats || ''),
  fiber: entry.fiber != null ? String(entry.fiber) : '',
  sodium: entry.sodium != null ? String(entry.sodium) : '',
  saturatedFats: entry.saturatedFats != null ? String(entry.saturatedFats) : '',
  sugars: entry.sugars != null ? String(entry.sugars) : '',
});

export const useManualFoodEntry = ({
  modal,
  searchModal,
  foodMealType,
  trackerSelectedDate,
  units,
  onAddFoodEntry,
  onUpdateFoodEntry,
  onUpdateFoodFavourite,
}: ManualFoodEntryOptions) => {
  const { requestClose: hideSearchModal } = searchModal;
  const { open: showModal, requestClose: hideModal } = modal;
  const [formState, setFormState] = useState(IDLE_STATE);

  const isModalActive = modal.isOpen || modal.isClosing;
  const state = isModalActive ? formState : IDLE_STATE;

  const nutrientValues = useMemo(
    () => ({
      calories: state.calories,
      protein: state.protein,
      carbs: state.carbs,
      fats: state.fats,
      fiber: state.fiber,
      sodium: state.sodium,
      saturatedFats: state.saturatedFats,
      sugars: state.sugars,
    }),
    [
      state.calories,
      state.carbs,
      state.fats,
      state.fiber,
      state.protein,
      state.saturatedFats,
      state.sodium,
      state.sugars,
    ]
  );

  const reset = useCallback(() => {
    setFormState(IDLE_STATE);
  }, []);

  const setName = useCallback(
    (nextName: string | ((previousName: string) => string)) => {
      setFormState((prev) => ({
        ...prev,
        name: typeof nextName === 'function' ? nextName(prev.name) : nextName,
      }));
    },
    []
  );

  const setNutrientField = useCallback(
    (fieldKey: string, nextValue: string) => {
      if (!NUTRIENT_FIELD_KEYS.has(fieldKey)) {
        return;
      }
      setFormState((prev) => ({
        ...prev,
        [fieldKey]: nextValue,
      }));
    },
    []
  );

  const openAdd = useCallback(() => {
    setFormState(IDLE_STATE);
    showModal();
  }, [showModal]);

  const openEditEntry = useCallback(
    (entry: FoodEntry, mealType: string) => {
      setFormState({
        ...IDLE_STATE,
        ...buildFieldsFromEntry(entry),
        mode: 'edit',
        editingFoodEntryId: entry.id,
        editingMealType: mealType,
      });
      showModal();
    },
    [showModal]
  );

  const openRelogRecent = useCallback(
    (recentEntry: Partial<FoodEntry>) => {
      setFormState({
        ...IDLE_STATE,
        ...buildFieldsFromEntry(recentEntry),
        mode: 'add',
        manualRelogEntry: recentEntry,
      });
      showModal();
    },
    [showModal]
  );

  const openEditFavourite = useCallback(
    (favourite: FoodFavourite) => {
      setFormState({
        ...IDLE_STATE,
        ...buildFieldsFromEntry(favourite),
        mode: 'edit',
        editingManualFavouriteId: favourite.id,
      });
      showModal();
    },
    [showModal]
  );

  const handleSave = useCallback(
    (options: CloseEntryOptions = {}) => {
      const shouldCloseEntryModal =
        options?.closeEntryModal ?? options?.closeModal !== false;
      const shouldCloseSearchModal =
        options?.closeSearchModal ?? shouldCloseEntryModal;

      // If editing a manual favourite, update the favourite AND add to tracker
      if (state.editingManualFavouriteId) {
        onUpdateFoodFavourite(state.editingManualFavouriteId, {
          calories: parseFloat(state.calories) || 0,
          protein: parseFloat(state.protein) || 0,
          carbs: parseFloat(state.carbs) || 0,
          fats: parseFloat(state.fats) || 0,
          fiber: state.fiber !== '' ? parseFloat(state.fiber) : null,
          sodium: state.sodium !== '' ? parseFloat(state.sodium) : null,
          saturatedFats:
            state.saturatedFats !== '' ? parseFloat(state.saturatedFats) : null,
          sugars: state.sugars !== '' ? parseFloat(state.sugars) : null,
        });

        if (foodMealType) {
          const entry = {
            id: Date.now(),
            name: state.name.trim(),
            calories: parseFloat(state.calories) || 0,
            protein: parseFloat(state.protein) || 0,
            carbs: parseFloat(state.carbs) || 0,
            fats: parseFloat(state.fats) || 0,
            fiber: state.fiber !== '' ? parseFloat(state.fiber) : null,
            sodium: state.sodium !== '' ? parseFloat(state.sodium) : null,
            saturatedFats:
              state.saturatedFats !== ''
                ? parseFloat(state.saturatedFats)
                : null,
            sugars: state.sugars !== '' ? parseFloat(state.sugars) : null,
            grams: null,
            timestamp: new Date().toISOString(),
          };
          onAddFoodEntry(trackerSelectedDate, foodMealType, entry);
          showFoodLogToast(
            {
              action: 'logged',
              name: entry.name,
              mealType: foodMealType,
              grams: entry.grams,
              calories: entry.calories,
              dateKey: trackerSelectedDate,
            },
            { units }
          );
        }

        if (shouldCloseEntryModal) {
          hideModal();
        }

        if (shouldCloseSearchModal) {
          setTimeout(() => {
            hideSearchModal();
          }, 250);
        }
        return;
      }

      const entry = {
        ...pickManualRelogIdentity(state.manualRelogEntry, state.name),
        id: state.editingFoodEntryId || Date.now(),
        name: state.name.trim(),
        calories: parseFloat(state.calories) || 0,
        protein: parseFloat(state.protein) || 0,
        carbs: parseFloat(state.carbs) || 0,
        fats: parseFloat(state.fats) || 0,
        fiber: state.fiber !== '' ? parseFloat(state.fiber) : null,
        sodium: state.sodium !== '' ? parseFloat(state.sodium) : null,
        saturatedFats:
          state.saturatedFats !== '' ? parseFloat(state.saturatedFats) : null,
        sugars: state.sugars !== '' ? parseFloat(state.sugars) : null,
        // Manual entries do not have a measured gram amount by default.
        grams: null,
        timestamp: new Date().toISOString(),
      };

      if (state.editingFoodEntryId && state.editingMealType) {
        onUpdateFoodEntry(trackerSelectedDate, state.editingMealType, entry);
        showFoodLogToast(
          {
            action: 'updated',
            name: entry.name,
            mealType: state.editingMealType,
            grams: entry.grams,
            calories: entry.calories,
            dateKey: trackerSelectedDate,
          },
          { units }
        );
      } else if (foodMealType) {
        onAddFoodEntry(trackerSelectedDate, foodMealType, entry);
        showFoodLogToast(
          {
            action: 'logged',
            name: entry.name,
            mealType: foodMealType,
            grams: entry.grams,
            calories: entry.calories,
            dateKey: trackerSelectedDate,
          },
          { units }
        );
      }

      if (shouldCloseEntryModal) {
        hideModal();
      }

      if (shouldCloseSearchModal && !state.editingFoodEntryId) {
        setTimeout(() => {
          hideSearchModal();
        }, 250);
      }
    },
    [
      foodMealType,
      hideModal,
      onAddFoodEntry,
      onUpdateFoodEntry,
      onUpdateFoodFavourite,
      hideSearchModal,
      state,
      trackerSelectedDate,
      units,
    ]
  );

  return {
    name: state.name,
    calories: state.calories,
    protein: state.protein,
    carbs: state.carbs,
    fats: state.fats,
    fiber: state.fiber,
    sodium: state.sodium,
    saturatedFats: state.saturatedFats,
    sugars: state.sugars,
    mode: state.mode,
    nutrientValues,
    setName,
    setNutrientField,
    reset,
    openAdd,
    openEditEntry,
    openRelogRecent,
    openEditFavourite,
    handleSave,
  };
};
