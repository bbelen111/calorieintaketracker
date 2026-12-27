import type { MacroValues, NutrientKey } from '../../types/food.ts';
import type { UnitFormatter } from '../units/unitFormatter.ts';

/** What the numeric wheel offers for one field. */
export interface NumericPickerField {
  title: string;
  unitLabel: string;
  min: number;
  max: number;
  step: number;
}

type PickerRange = Partial<Pick<NumericPickerField, 'min' | 'max' | 'step'>>;

// Numeric picker fields + value helpers shared by the Manual Food Entry modal
// and the Add Custom Food form. Bounds are canonical: calories in kcal,
// macros/micros in grams, sodium in milligrams. Used with
// `NumericValuePickerModal` so both forms snap values to the same steps.
export const NUTRIENT_PICKER_FIELDS: Record<
  keyof MacroValues | NutrientKey,
  NumericPickerField
> = {
  calories: {
    title: 'Calories',
    unitLabel: 'kcal',
    min: 0,
    max: 5000,
    step: 5,
  },
  protein: {
    title: 'Protein',
    unitLabel: 'grammes',
    min: 0,
    max: 500,
    step: 0.5,
  },
  carbs: {
    title: 'Carbs',
    unitLabel: 'grammes',
    min: 0,
    max: 500,
    step: 0.5,
  },
  fats: {
    title: 'Fats',
    unitLabel: 'grammes',
    min: 0,
    max: 500,
    step: 0.5,
  },
  fiber: {
    title: 'Fiber',
    unitLabel: 'grammes',
    min: 0,
    max: 200,
    step: 0.5,
  },
  sodium: {
    title: 'Sodium',
    unitLabel: 'milligrams',
    min: 0,
    max: 5000,
    step: 10,
  },
  saturatedFats: {
    title: 'Saturated Fat',
    unitLabel: 'grammes',
    min: 0,
    max: 200,
    step: 0.5,
  },
  sugars: {
    title: 'Sugars',
    unitLabel: 'grammes',
    min: 0,
    max: 200,
    step: 0.5,
  },
};

/**
 * A form's energy text (kcal) as its trigger button shows it: `250 kcal`, or
 * the same energy in kJ.
 */
export const formatEnergyFieldValue = (
  text: string,
  energy: UnitFormatter['energy'] | null | undefined
): string => {
  if (!energy?.isKj) {
    return formatPickerDisplayValue(text, 'kcal');
  }
  const kcal = Number.parseFloat(text);
  return energy.format(Number.isFinite(kcal) ? kcal : 0);
};

// Custom-portion weight in grams (Add Custom Food only).
export const PORTION_GRAMS_PICKER_FIELD: NumericPickerField = {
  title: 'Portion Grams',
  unitLabel: 'grammes',
  min: 1,
  max: 1000,
  step: 1,
};

// The same custom-portion weight in ounces (up to the same 1000 g).
const PORTION_OUNCES_PICKER_FIELD: NumericPickerField = {
  title: 'Portion Weight',
  unitLabel: 'ounces',
  min: 0.1,
  max: 35.3,
  step: 0.1,
};

/** Portion-weight field for a food unit (`units.food`). */
export const getPortionWeightField = (
  foodUnit: Pick<UnitFormatter['food'], 'isOunce'> | null | undefined
): NumericPickerField =>
  foodUnit?.isOunce ? PORTION_OUNCES_PICKER_FIELD : PORTION_GRAMS_PICKER_FIELD;

/**
 * Whether a picker save leaves a field as it was: the wheel still shows the
 * existing value (snapped to its step), so keep that value's exact text. An
 * unset field is never "unchanged" - picking 0 records a measured zero.
 */
export const isPickerValueUnchanged = (
  currentText: string | number,
  picked: number,
  config: PickerRange
): boolean => {
  const current = Number.parseFloat(currentText as string);
  return (
    Number.isFinite(current) && normalizePickerValue(current, config) === picked
  );
};

// Recipe builder weights. Capped at 1000 g / 5000 g so the wheel stays a
// reasonable number of rows (an ingredient above 1 kg is added as two lines).
export const RECIPE_INGREDIENT_GRAMS_PICKER_FIELD: NumericPickerField = {
  title: 'Ingredient Weight',
  unitLabel: 'grammes',
  min: 1,
  max: 1000,
  step: 1,
};

export const RECIPE_COOKED_WEIGHT_PICKER_FIELD: NumericPickerField = {
  title: 'Cooked Weight',
  unitLabel: 'grammes',
  min: 10,
  max: 5000,
  step: 5,
};

export const getStepPrecision = (step: number | undefined): number => {
  const normalized = String(step ?? 1);
  if (!normalized.includes('.')) {
    return 0;
  }

  return normalized.split('.')[1]?.length ?? 0;
};

export const normalizePickerValue = (
  value: number | null | undefined,
  config: PickerRange | null | undefined
): number => {
  const { min = 0, max = 100, step = 1 } = config ?? {};
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  const precision = getStepPrecision(safeStep);
  const scale = 10 ** precision;

  const minInt = Math.round(min * scale);
  const maxInt = Math.round(max * scale);
  const stepInt = Math.max(1, Math.round(safeStep * scale));
  const numericValue = Number.isFinite(value) ? value : min;
  const valueInt = Math.round(
    Math.min(Math.max(numericValue, min), max) * scale
  );
  const steppedInt =
    minInt + Math.round((valueInt - minInt) / stepInt) * stepInt;
  const clampedInt = Math.min(Math.max(steppedInt, minInt), maxInt);

  return clampedInt / scale;
};

export const formatPickerValueForState = (
  value: number,
  step: number | undefined
): string => {
  const precision = getStepPrecision(step);
  if (precision <= 0) {
    return String(Math.round(value));
  }

  return value
    .toFixed(precision)
    .replace(/\.0+$/, '')
    .replace(/(\.\d*?)0+$/, '$1');
};

// Trigger-button label for a picker field: `12.5 g`, `0 g` when unset.
export const formatPickerDisplayValue = (
  value: string | number | null | undefined,
  unit = ''
): string => {
  const numericValue = Number.parseFloat(value as string);
  if (!Number.isFinite(numericValue)) {
    return unit ? `0 ${unit}` : '0';
  }

  const formatted = Number.isInteger(numericValue)
    ? String(numericValue)
    : numericValue.toFixed(1).replace(/\.0$/, '');

  return unit ? `${formatted} ${unit}` : formatted;
};
