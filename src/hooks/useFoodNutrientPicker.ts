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

      const currentValue = Number.parseFloat(values?.[fieldKey] ?? '');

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
    [isEnergyKj, modal, values]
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
