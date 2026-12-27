import { scaleNutrientValues } from '../../constants/nutrients/nutrients.ts';
import { isRecord } from '../data/typedObject.ts';
import type {
  FoodItem,
  NutritionValues,
  FoodPortion,
} from '../../types/food.ts';

/** A catalog row's portions: a list, or the JSON text of one. */
export const parseStoredPortions = (value: unknown): FoodPortion[] => {
  let list = value;
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return (Array.isArray(list) ? list : [])
    .filter(isRecord)
    .map(({ id, label, grams }) => ({
      id: String(id ?? ''),
      label: String(label ?? ''),
      grams: Number(grams) || 0,
    }))
    .filter(({ id, grams }) => id && grams > 0);
};

interface EntryAmount {
  grams?: unknown;
  quantity?: unknown;
  unit?: unknown;
}

interface ResolvedGrams {
  grams: number;
  method: string;
  /** Whether the weight was worked out rather than given. */
  assumed: boolean;
}

const DEFAULT_UNIT_GRAMS = Object.freeze({
  g: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  kilogram: 1000,
  kilograms: 1000,
  oz: 28.3495,
  ounce: 28.3495,
  ounces: 28.3495,
  lb: 453.592,
  pound: 453.592,
  pounds: 453.592,
  ml: 1,
  milliliter: 1,
  milliliters: 1,
  l: 1000,
  liter: 1000,
  liters: 1000,
  tsp: 5,
  teaspoon: 5,
  teaspoons: 5,
  tbsp: 15,
  tablespoon: 15,
  tablespoons: 15,
  cup: 240,
  cups: 240,
  slice: 30,
  slices: 30,
  piece: 50,
  pieces: 50,
  serving: 100,
  servings: 100,
  tasa: 240,
  tasas: 240,
  kutsara: 15,
  kutsarang: 15,
  kutsarita: 5,
  kutsaritaful: 5,
  bilao: 1400,
  'half bilao': 700,
  'quarter bilao': 350,
  'tasang gatas': 240,
  'tasa ng gatas': 240,
  pulutan: 90,
  'pulutan portion': 90,
  'ulam serving': 120,
  'kanin serving': 160,
});

const toFiniteNumber = (value: unknown): number | null => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const normalizePortionUnit = (unit: unknown): string => {
  return String(unit ?? '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

export const resolveEntryGrams = (
  entry: EntryAmount | null | undefined,
  options: {
    fallbackGrams?: unknown;
    unitGramMap?: Record<string, number>;
  } = {}
): ResolvedGrams => {
  const fallbackGrams = Math.max(1, Number(options.fallbackGrams) || 100);
  const unitGramMap: Record<string, number> = {
    ...DEFAULT_UNIT_GRAMS,
    ...(options.unitGramMap && typeof options.unitGramMap === 'object'
      ? options.unitGramMap
      : {}),
  };

  const explicitGrams = toFiniteNumber(entry?.grams);
  if (explicitGrams && explicitGrams > 0) {
    return {
      grams: explicitGrams,
      method: 'explicit_grams',
      assumed: false,
    };
  }

  const quantity = toFiniteNumber(entry?.quantity);
  const unit = normalizePortionUnit(entry?.unit);
  const unitGrams = unit ? toFiniteNumber(unitGramMap[unit]) : null;

  if (quantity && quantity > 0 && unitGrams && unitGrams > 0) {
    return {
      grams: quantity * unitGrams,
      method: `quantity_unit:${unit}`,
      assumed: true,
    };
  }

  return {
    grams: fallbackGrams,
    method: 'fallback_default',
    assumed: true,
  };
};

export const scaleMacrosFromPer100g = (
  per100g: Partial<FoodItem['per100g']> | null = {},
  grams: unknown = 100
): NutritionValues => {
  const safeGrams = Math.max(1, Number(grams) || 100);
  const factor = safeGrams / 100;

  const calories = Math.max(
    0,
    Math.round((Number(per100g?.calories) || 0) * factor)
  );
  const protein = Math.max(
    0,
    Math.round((Number(per100g?.protein) || 0) * factor * 10) / 10
  );
  const carbs = Math.max(
    0,
    Math.round((Number(per100g?.carbs) || 0) * factor * 10) / 10
  );
  const fats = Math.max(
    0,
    Math.round((Number(per100g?.fats) || 0) * factor * 10) / 10
  );

  // Micro nutrients scale with the same gram factor but are null-preserving:
  // untracked stays untracked, measured zero stays zero, real values round to
  // the canonical per-nutrient decimals (g x 1 decimal, sodium mg integer).
  const micros = scaleNutrientValues(
    {
      fiber: per100g?.fiber,
      sodium: per100g?.sodium,
      saturatedFats: per100g?.saturatedFats,
      sugars: per100g?.sugars,
    },
    factor
  );

  return {
    calories,
    protein,
    carbs,
    fats,
    ...micros,
  };
};
