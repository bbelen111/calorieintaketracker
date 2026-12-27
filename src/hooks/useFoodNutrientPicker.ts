import { useCallback, useState } from 'react';
import {
  NUTRIENT_PICKER_FIELDS,
  formatPickerValueForState,
  isPickerValueUnchanged,
  normalizePickerValue,
} from '../utils/food/nutrientPicker.ts';
import type { ModalControl } from '../types/ui.ts';
import type { NumericPickerField } from '../utils/food/nutrientPicker.ts';
import type { NutrientFieldKey } from './useManualFoodEntry.ts';

interface FoodNutrientPickerOptions {
  modal: ModalControl;
  /** Text as typed; empty while a field is unset. */
  values: Partial<Record<NutrientFieldKey, string>> | null | undefined;
  onChangeField: (field: NutrientFieldKey, value: string) => void;
  isEnergyKj?: boolean;
}

interface PickerConfig extends NumericPickerField {
  fieldKey: NutrientFieldKey;
  isEnergy: boolean;
  value: number;
  currentValue: number;
}

export const useFoodNutrientPicker = ({
  modal,
  values,
  onChangeField,
  isEnergyKj = false,
}: FoodNutrientPickerOptions) => {
  const {
    calories,
    protein,
    carbs,
    fats,
    fiber,
    sodium,
    saturatedFats,
    sugars,
  } = values ?? {};

  const [pickerConfigState, setPickerConfigState] =
    useState<PickerConfig | null>(null);

  const isModalActive = modal.isOpen || modal.isClosing;
  const config = isModalActive ? pickerConfigState : null;

  const openPicker = useCallback(
    (fieldKey: NutrientFieldKey) => {
      const fieldConfig = NUTRIENT_PICKER_FIELDS[fieldKey];
      if (!fieldConfig) {
        return;
      }

      let currentValue = 0;
      if (fieldKey === 'calories') {
        currentValue = Number.parseFloat(calories!);
      } else if (fieldKey === 'protein') {
        currentValue = Number.parseFloat(protein!);
      } else if (fieldKey === 'carbs') {
        currentValue = Number.parseFloat(carbs!);
      } else if (fieldKey === 'fats') {
        currentValue = Number.parseFloat(fats!);
      } else if (fieldKey === 'fiber') {
        currentValue = Number.parseFloat(fiber!);
      } else if (fieldKey === 'sodium') {
        currentValue = Number.parseFloat(sodium!);
      } else if (fieldKey === 'saturatedFats') {
        currentValue = Number.parseFloat(saturatedFats!);
      } else if (fieldKey === 'sugars') {
        currentValue = Number.parseFloat(sugars!);
      }

      // Energy in kJ has its own picker, so a label's value can be entered to
      // the unit; it works in kcal on both sides.
      const isEnergy = fieldKey === 'calories' && Boolean(isEnergyKj);
      setPickerConfigState({
        ...fieldConfig,
        fieldKey,
        isEnergy,
        value: isEnergy
          ? currentValue || 0
          : normalizePickerValue(currentValue, fieldConfig),
        currentValue,
      });
      modal.open();
    },
    [
      calories,
      carbs,
      fats,
      fiber,
      isEnergyKj,
      modal,
      protein,
      saturatedFats,
      sodium,
      sugars,
    ]
  );

  const handleSave = useCallback(
    (nextValue: string | number) => {
      if (!config?.fieldKey) {
        modal.requestClose();
        return;
      }

      const { fieldKey, isEnergy, currentValue, step } = config;
      const normalizedValue = isEnergy
        ? Number(nextValue)
        : normalizePickerValue(Number(nextValue), config);
      const isUnchanged = isEnergy
        ? normalizedValue === currentValue
        : isPickerValueUnchanged(currentValue, normalizedValue, config);

      if (isUnchanged) {
        modal.requestClose();
        return;
      }

      const formattedValue = isEnergy
        ? String(normalizedValue)
        : formatPickerValueForState(normalizedValue, step);

      onChangeField(fieldKey, formattedValue);
      modal.requestClose();
    },
    [config, modal, onChangeField]
  );

  const handleCancel = useCallback(() => {
    modal.requestClose();
  }, [modal]);

  return {
    config,
    openPicker,
    handleSave,
    handleCancel,
  };
};
