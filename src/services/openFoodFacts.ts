import { Capacitor } from '@capacitor/core';
import {
  convertOpenFoodFactsSodium,
  normalizeNutrients,
  normalizeNutrientValue,
  scaleNutrientValues,
} from '../constants/nutrients/nutrients.ts';
import { KJ_PER_KCAL, roundTo } from '../utils/units/unitFormatter.ts';
import { isRecord } from '../utils/data/typedObject.ts';
import {
  getErrorMessage,
  isAbortError,
  getApiErrorText,
} from '../utils/formatting/errorMessage.ts';
import type { OpenFoodFactsSodium } from '../constants/nutrients/nutrients.ts';
import type {
  FoodItem,
  FoodPortion,
  MacroMap,
  NutritionValues,
} from '../types/food.ts';

type OffNutriments = OpenFoodFactsSodium & Record<string, unknown>;

/** The fields read from an Open Food Facts product; none are validated. */
interface OffProduct {
  nutriments?: OffNutriments | null;
  product_name?: unknown;
  brands?: unknown;
  serving_size?: string;
  serving_quantity?: unknown;
  serving_quantity_unit?: unknown;
}

/** A scanned product: each portion carries its own values. */
export interface BarcodeFood extends FoodItem {
  barcode: string;
  portions: (FoodPortion & { macros: NutritionValues })[];
  cachedAt: number;
}

const API_BASE = (
  (typeof import.meta.env?.VITE_OPENFOODFACTS_API_BASE === 'string'
    ? import.meta.env.VITE_OPENFOODFACTS_API_BASE
    : '') || 'https://calorieintaketracker.vercel.app/api/openfoodfacts'
).trim();

export class OpenFoodFactsError extends Error {
  declare status: number;
  declare details: unknown;

  constructor(message: string, status = 0, details: unknown = null) {
    super(message);
    this.name = 'OpenFoodFactsError';
    this.status = status;
    this.details = details;
  }
}

function round2(num: unknown) {
  return Math.round(Number(num || 0) * 100) / 100;
}

function normalizeBarcode(barcode: unknown) {
  return String(barcode ?? '')
    .replace(/\D/g, '')
    .trim();
}

function parseServingGrams(product: OffProduct | null | undefined) {
  const directQuantity = Number(product?.serving_quantity);
  if (
    Number.isFinite(directQuantity) &&
    directQuantity > 0 &&
    String(product?.serving_quantity_unit || '').toLowerCase() === 'g'
  ) {
    return Math.round(directQuantity);
  }

  const servingSize = String(product?.serving_size || '').trim();
  const match = servingSize.match(/([\d.,]+)\s*g\b/i);
  if (!match) {
    return null;
  }

  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

// Build the micro-nutrient profile for an OFF product (per 100g). Sodium
// arrives in GRAMS with an explicit `_unit` marker, so it must be converted to
// mg (with a salt fallback). OFF follows the EU/international label standard:
// "carbohydrates" is net carbs and fiber is listed separately, so fiber is not
// constrained against carbs here.
function buildOffMicroNutrients(
  nutriments: OffNutriments,
  parentTotals: Pick<MacroMap, 'carbs' | 'fats'>
) {
  const raw = {
    fiber: normalizeNutrientValue(nutriments.fiber_100g, 'fiber'),
    sodium: convertOpenFoodFactsSodium(nutriments),
    saturatedFats: normalizeNutrientValue(
      nutriments['saturated-fat_100g'],
      'saturatedFats'
    ),
    sugars: normalizeNutrientValue(nutriments.sugars_100g, 'sugars'),
  };

  return normalizeNutrients(raw, {
    parentTotals,
    source: 'off',
  }).nutrients;
}

const toFiniteOrNull = (value: unknown) => {
  if (value == null || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

// Per-100g energy in kcal. Products that only declare kilojoules are converted:
// `energy-kj_100g`, else `energy_100g`, which Open Food Facts keeps in kJ.
function resolveEnergyKcal(nutriments: OffNutriments) {
  const kcal = toFiniteOrNull(nutriments['energy-kcal_100g']);
  if (kcal != null) {
    return Math.max(0, Math.round(kcal));
  }
  const kilojoules =
    toFiniteOrNull(nutriments['energy-kj_100g']) ??
    toFiniteOrNull(nutriments.energy_100g);
  return kilojoules == null
    ? 0
    : Math.max(0, roundTo(kilojoules / KJ_PER_KCAL, 2));
}

function mapProductToFood(product: OffProduct, barcode: string): BarcodeFood {
  const nutriments: OffNutriments = product?.nutriments || {};

  const baseMacros = {
    calories: resolveEnergyKcal(nutriments),
    protein: Math.max(0, round2(nutriments.proteins_100g)),
    carbs: Math.max(0, round2(nutriments.carbohydrates_100g)),
    fats: Math.max(0, round2(nutriments.fat_100g)),
  };

  const per100g = {
    ...baseMacros,
    ...buildOffMicroNutrients(nutriments, baseMacros),
  };

  const servingGrams = parseServingGrams(product);
  const portions = [
    {
      id: 'p_100g',
      label: '100g',
      grams: 100,
      macros: per100g,
    },
  ];

  if (servingGrams && servingGrams !== 100) {
    const factor = servingGrams / 100;
    portions.push({
      id: 'p_serving',
      label: product?.serving_size || `${servingGrams}g`,
      grams: servingGrams,
      macros: {
        calories: Math.max(0, Math.round(per100g.calories * factor)),
        protein: Math.max(0, round2(per100g.protein * factor)),
        carbs: Math.max(0, round2(per100g.carbs * factor)),
        fats: Math.max(0, round2(per100g.fats * factor)),
        ...scaleNutrientValues(
          {
            fiber: per100g.fiber,
            sodium: per100g.sodium,
            saturatedFats: per100g.saturatedFats,
            sugars: per100g.sugars,
          },
          factor
        ),
      },
    });
  }

  const productName = String(product?.product_name || '').trim();
  const brandName = String(product?.brands || '').trim();

  return {
    id: `off_${barcode}`,
    barcode,
    name: productName || `Barcode ${barcode}`,
    brand: brandName || null,
    category: 'cached',
    subcategory: brandName ? 'branded' : 'generic',
    per100g,
    portions,
    source: 'openfoodfacts',
    cachedAt: Date.now(),
  };
}

async function apiRequest(
  action: string,
  params: Record<string, unknown> = {}
): Promise<{ product?: OffProduct | null } | null> {
  const resolvedBase = API_BASE || '/api/openfoodfacts';

  if (Capacitor.isNativePlatform() && resolvedBase.startsWith('/')) {
    throw new OpenFoodFactsError(
      'OpenFoodFacts API base not configured for native. Set VITE_OPENFOODFACTS_API_BASE to your deployed URL.',
      0
    );
  }

  const url = resolvedBase.startsWith('http')
    ? new URL(resolvedBase)
    : new URL(resolvedBase, window.location.origin);

  url.searchParams.set('action', action);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new OpenFoodFactsError(
        getApiErrorText(errorData, `Request failed: ${response.status}`),
        response.status,
        errorData
      );
    }

    const payload = await response.json();
    return isRecord(payload) ? payload : null;
  } catch (error) {
    clearTimeout(timeoutId);

    if (isAbortError(error)) {
      throw new OpenFoodFactsError('Request timed out', 408);
    }

    if (error instanceof OpenFoodFactsError) {
      throw error;
    }

    throw new OpenFoodFactsError(
      'Network error - check your connection',
      0,
      getErrorMessage(error)
    );
  }
}

export async function searchBarcode(barcode: unknown): Promise<BarcodeFood> {
  const cleanBarcode = normalizeBarcode(barcode);
  if (!cleanBarcode || cleanBarcode.length < 8) {
    throw new OpenFoodFactsError('Invalid barcode format', 400);
  }

  const data = await apiRequest('barcode', { barcode: cleanBarcode });
  if (!data?.product) {
    throw new OpenFoodFactsError('Barcode not found in database', 404, data);
  }

  return mapProductToFood(data.product, cleanBarcode);
}
