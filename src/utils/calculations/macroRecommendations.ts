import type { MacroKey, MacroLocks, MacroMap } from '../../types/food.ts';
import type { Untrusted } from '../../types/primitives.ts';
import type { UserDataInput } from '../../types/userData.ts';

type SplitInput = Untrusted<MacroMap>;
type LocksInput = Untrusted<MacroLocks>;
type GramsInput = Partial<MacroMap> | null | undefined;

interface MacroTarget {
  targetCalories?: unknown;
  userData?: UserDataInput;
}

interface MacroRequest extends MacroTarget {
  macroSplit?: SplitInput;
  macroLocks?: LocksInput;
}

interface GramRange {
  min: number;
  max: number;
}

interface ProteinMass {
  bodyweightKg: number;
  leanMassKg: number | null;
  massForProteinKg: number;
}

/** Gram limits per macro, and whether the calories can cover the lowest. */
export interface MacroBounds extends ProteinMass {
  protein: GramRange;
  fats: GramRange;
  carbs: GramRange & { softMin: number };
  hardFloorCalories: number;
  softFloorCalories: number;
  isHardFloorInfeasible: boolean;
  isSoftFloorInfeasible: boolean;
}

interface Point {
  x: number;
  y: number;
}
type TriangleVertices = Record<MacroKey, Point>;
export interface TriangleGeometry {
  width: number;
  height: number;
  vertices: TriangleVertices;
}
type TriangleInput = Pick<TriangleGeometry, 'vertices'>;

export type MacroRecommendation = ReturnType<
  typeof calculateMacroRecommendations
>;

export interface MacroPreset {
  id: string;
  label: string;
  detail: string;
  group: 'flexible' | 'anchored';
  pinnedKeys: MacroKey[];
  split: MacroMap;
  macroLocks: MacroLocks;
  previewGrams: MacroMap;
}

interface MacroSettings {
  split: MacroMap;
  macroLocks: MacroLocks;
}

const PROTEIN_CALORIES_PER_GRAM = 4;
const CARB_CALORIES_PER_GRAM = 4;
const FAT_CALORIES_PER_GRAM = 9;
const DEFAULT_WEIGHT_KG = 70;
export const PROTEIN_FLOOR_PER_KG = 1.6;
export const PROTEIN_CEILING_PER_KG = 2.8;
export const FAT_FLOOR_PER_KG = 0.6;
export const FAT_CEILING_PER_KG = 1.6;
export const CARB_SOFT_FLOOR_GRAMS = 50;

export const DEFAULT_MACRO_RECOMMENDATION_SPLIT: MacroMap = {
  protein: 0.3,
  carbs: 0.4,
  fats: 0.3,
};

const MACRO_KEYS: MacroKey[] = ['protein', 'carbs', 'fats'];

export const MAX_MACRO_LOCKS = 2;

export const EMPTY_MACRO_LOCKS: MacroLocks = {
  protein: null,
  carbs: null,
  fats: null,
};

const KCAL_PER_GRAM: MacroMap = {
  protein: PROTEIN_CALORIES_PER_GRAM,
  carbs: CARB_CALORIES_PER_GRAM,
  fats: FAT_CALORIES_PER_GRAM,
};

export const hasAnyMacroLock = (macroLocks: LocksInput): boolean =>
  MACRO_KEYS.some((key) => {
    const value = macroLocks?.[key];
    return value != null && Number.isFinite(Number(value));
  });

export const normalizeMacroLocks = (value: LocksInput): MacroLocks => {
  const normalized = { ...EMPTY_MACRO_LOCKS };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return normalized;
  }

  const lockedKeys: MacroKey[] = [];

  MACRO_KEYS.forEach((key) => {
    const raw = value[key];
    if (raw == null || raw === '') {
      return;
    }
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && numeric >= 0) {
      normalized[key] = roundToTenth(numeric);
      lockedKeys.push(key);
    }
  });

  // Enforce the maximum number of locks. When more than MAX_MACRO_LOCKS are
  // present, later keys in canonical order are dropped so protein/carbs win.
  while (lockedKeys.length > MAX_MACRO_LOCKS) {
    const dropped = lockedKeys.pop()!;
    normalized[dropped] = null;
  }

  return normalized;
};

export const getLockedMacroKeys = (macroLocks: LocksInput): MacroKey[] => {
  const normalized = normalizeMacroLocks(macroLocks);
  return MACRO_KEYS.filter((key) => normalized[key] != null);
};

export const getUnlockedMacroKeys = (macroLocks: LocksInput): MacroKey[] => {
  const normalized = normalizeMacroLocks(macroLocks);
  return MACRO_KEYS.filter((key) => normalized[key] == null);
};

/**
 * Returns the calorie-weighted ratio (0-1) of the first unlocked macro
 * relative to the other unlocked macro, based on the final grams output.
 * Used to drive the 1D horizontal slider when exactly one macro is locked.
 */
export const getUnlockedMacroRatio = ({
  grams,
  macroLocks,
}: {
  grams: GramsInput;
  macroLocks: LocksInput;
}): number => {
  const unlockedKeys = getUnlockedMacroKeys(macroLocks);
  if (unlockedKeys.length < 2) {
    return 0.5;
  }

  const [first, second] = unlockedKeys;
  const firstKcal = toSafeRatio(grams?.[first]) * KCAL_PER_GRAM[first];
  const secondKcal = toSafeRatio(grams?.[second]) * KCAL_PER_GRAM[second];
  const total = firstKcal + secondKcal;

  if (total <= 0) {
    return 0.5;
  }

  return clamp01(firstKcal / total);
};

/**
 * Builds a normalized macro split where the two unlocked macros sit at
 * `ratio : (1 - ratio)` calorie split while preserving the locked macro's
 * calorie share. Falls back to the normalized input split unless exactly
 * one macro is locked (i.e. exactly two macros are unlocked).
 */
export const macroSplitFromUnlockedRatio = ({
  macroSplit,
  macroLocks,
  ratio,
}: Pick<MacroRequest, 'macroSplit' | 'macroLocks'> & {
  ratio: unknown;
}): MacroMap => {
  const normalizedSplit = normalizeMacroRecommendationSplit(macroSplit);
  const unlockedKeys = getUnlockedMacroKeys(macroLocks);
  if (unlockedKeys.length !== 2) {
    return normalizedSplit;
  }

  const [first, second] = unlockedKeys;
  const normalizedLocks = normalizeMacroLocks(macroLocks);
  const lockedKey = MACRO_KEYS.find((key) => normalizedLocks[key] != null);
  const safeRatio = clamp01(ratio);
  const next = { ...normalizedSplit };

  if (lockedKey) {
    const lockedShare = normalizedSplit[lockedKey];
    const remaining = Math.max(0, 1 - lockedShare);
    if (remaining <= 0) {
      next[first] = 0.5;
      next[second] = 0.5;
    } else {
      next[first] = remaining * safeRatio;
      next[second] = remaining * (1 - safeRatio);
    }
  } else {
    next[first] = safeRatio;
    next[second] = 1 - safeRatio;
  }

  return normalizeMacroRecommendationSplit(next);
};

const toSafeRatio = (value: unknown): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return 0;
  }
  return numeric;
};

const roundToTenth = (value: number): number => Math.round(value * 10) / 10;
const roundToHundredth = (value: number): number =>
  Math.round(value * 100) / 100;
const clamp01 = (value: unknown): number =>
  Math.min(1, Math.max(0, Number(value) || 0));

const toPositiveNumber = (value: unknown, fallback: number): number => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return fallback;
  }
  return numeric;
};

const toBodyFatPercent = (value: unknown): number | null => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric >= 100) {
    return null;
  }
  return numeric;
};

export const normalizeMacroRecommendationSplit = (
  value: SplitInput
): MacroMap => {
  const source =
    value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : DEFAULT_MACRO_RECOMMENDATION_SPLIT;

  const raw = {
    protein: toSafeRatio(source.protein),
    carbs: toSafeRatio(source.carbs),
    fats: toSafeRatio(source.fats),
  };

  const total = raw.protein + raw.carbs + raw.fats;
  const fallbackTotal =
    DEFAULT_MACRO_RECOMMENDATION_SPLIT.protein +
    DEFAULT_MACRO_RECOMMENDATION_SPLIT.carbs +
    DEFAULT_MACRO_RECOMMENDATION_SPLIT.fats;

  if (total <= 0) {
    return {
      protein:
        DEFAULT_MACRO_RECOMMENDATION_SPLIT.protein / (fallbackTotal || 1),
      carbs: DEFAULT_MACRO_RECOMMENDATION_SPLIT.carbs / (fallbackTotal || 1),
      fats: DEFAULT_MACRO_RECOMMENDATION_SPLIT.fats / (fallbackTotal || 1),
    };
  }

  return {
    protein: raw.protein / total,
    carbs: raw.carbs / total,
    fats: raw.fats / total,
  };
};

const resolveProteinMassContext = (
  userData: UserDataInput = {}
): ProteinMass => {
  const bodyweightKg = toPositiveNumber(userData?.weight, DEFAULT_WEIGHT_KG);
  const bodyFatTrackingEnabled = Boolean(userData?.bodyFatTrackingEnabled);
  const bodyFatEntries = Array.isArray(userData?.bodyFatEntries)
    ? userData.bodyFatEntries
    : [];
  let leanMassKg = null;

  if (bodyFatTrackingEnabled && bodyFatEntries.length > 0) {
    for (let index = bodyFatEntries.length - 1; index >= 0; index -= 1) {
      const entry = bodyFatEntries[index];
      const bodyFatPercent = toBodyFatPercent(entry?.bodyFat);
      if (bodyFatPercent == null) {
        continue;
      }

      const computedLeanMass = bodyweightKg * (1 - bodyFatPercent / 100);
      if (Number.isFinite(computedLeanMass) && computedLeanMass > 0) {
        leanMassKg = computedLeanMass;
        break;
      }
    }
  }

  const massForProteinKg = leanMassKg ?? bodyweightKg;

  return {
    bodyweightKg,
    leanMassKg,
    massForProteinKg,
  };
};

const computeMacroBounds = ({
  targetCalories,
  userData,
}: MacroTarget): MacroBounds => {
  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  const proteinMassContext = resolveProteinMassContext(userData);
  const proteinMin = proteinMassContext.massForProteinKg * PROTEIN_FLOOR_PER_KG;
  const proteinMax =
    proteinMassContext.massForProteinKg * PROTEIN_CEILING_PER_KG;
  const fatsMin = proteinMassContext.bodyweightKg * FAT_FLOOR_PER_KG;
  const fatsMax = proteinMassContext.bodyweightKg * FAT_CEILING_PER_KG;
  const hardFloorCalories =
    proteinMin * PROTEIN_CALORIES_PER_GRAM + fatsMin * FAT_CALORIES_PER_GRAM;
  const softFloorCalories =
    hardFloorCalories + CARB_SOFT_FLOOR_GRAMS * CARB_CALORIES_PER_GRAM;
  const carbsMax = Math.max(
    0,
    (safeTargetCalories -
      proteinMin * PROTEIN_CALORIES_PER_GRAM -
      fatsMin * FAT_CALORIES_PER_GRAM) /
      CARB_CALORIES_PER_GRAM
  );

  return {
    protein: {
      min: proteinMin,
      max: proteinMax,
    },
    fats: {
      min: fatsMin,
      max: fatsMax,
    },
    carbs: {
      min: CARB_SOFT_FLOOR_GRAMS,
      max: carbsMax,
      softMin: CARB_SOFT_FLOOR_GRAMS,
    },
    massForProteinKg: proteinMassContext.massForProteinKg,
    bodyweightKg: proteinMassContext.bodyweightKg,
    leanMassKg: proteinMassContext.leanMassKg,
    hardFloorCalories,
    softFloorCalories,
    isHardFloorInfeasible: hardFloorCalories > safeTargetCalories,
    isSoftFloorInfeasible: softFloorCalories > safeTargetCalories,
  };
};

const projectSplitToConstrainedGrams = ({
  targetCalories,
  macroSplit,
  userData,
}: Omit<MacroRequest, 'macroLocks'>) => {
  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  const normalizedSplit = normalizeMacroRecommendationSplit(macroSplit);
  const bounds = computeMacroBounds({
    targetCalories: safeTargetCalories,
    userData,
  });

  if (safeTargetCalories <= 0) {
    return {
      split: normalizedSplit,
      constrainedSplit: DEFAULT_MACRO_RECOMMENDATION_SPLIT,
      grams: {
        protein: 0,
        carbs: 0,
        fats: 0,
      },
      calories: {
        protein: 0,
        carbs: 0,
        fats: 0,
      },
      bounds,
      warnings: ['zero_target_calories'],
      isConstrained: true,
      calorieDelta: 0,
    };
  }

  const requestedProtein =
    (safeTargetCalories * normalizedSplit.protein) / PROTEIN_CALORIES_PER_GRAM;
  const requestedFats =
    (safeTargetCalories * normalizedSplit.fats) / FAT_CALORIES_PER_GRAM;

  let protein = Math.min(
    Math.max(requestedProtein, bounds.protein.min),
    bounds.protein.max
  );
  let fats = Math.min(
    Math.max(requestedFats, bounds.fats.min),
    bounds.fats.max
  );
  let carbs =
    (safeTargetCalories -
      protein * PROTEIN_CALORIES_PER_GRAM -
      fats * FAT_CALORIES_PER_GRAM) /
    CARB_CALORIES_PER_GRAM;

  const warnings: string[] = [];

  if (carbs < bounds.carbs.softMin) {
    const carbDeficit = bounds.carbs.softMin - carbs;
    const neededKcal = carbDeficit * CARB_CALORIES_PER_GRAM;
    const reducibleFatKcal = Math.max(
      0,
      (fats - bounds.fats.min) * FAT_CALORIES_PER_GRAM
    );
    const fatKcalShift = Math.min(neededKcal, reducibleFatKcal);

    if (fatKcalShift > 0) {
      fats -= fatKcalShift / FAT_CALORIES_PER_GRAM;
      carbs += fatKcalShift / CARB_CALORIES_PER_GRAM;
    }
  }

  if (carbs < bounds.carbs.softMin) {
    warnings.push('carb_soft_floor_relaxed');
  }

  if (carbs < 0) {
    warnings.push('hard_floor_exceeds_budget');
  }

  const proteinCalories = protein * PROTEIN_CALORIES_PER_GRAM;
  const fatCalories = fats * FAT_CALORIES_PER_GRAM;
  const carbCalories = carbs * CARB_CALORIES_PER_GRAM;
  const totalCalories = proteinCalories + fatCalories + carbCalories;
  const constrainedSplit = normalizeMacroRecommendationSplit({
    protein: proteinCalories,
    carbs: carbCalories,
    fats: fatCalories,
  });

  const hasConstraintDelta =
    Math.abs(protein - requestedProtein) > 1e-6 ||
    Math.abs(fats - requestedFats) > 1e-6 ||
    warnings.length > 0;

  return {
    split: normalizedSplit,
    constrainedSplit,
    grams: {
      protein: roundToTenth(protein),
      carbs: roundToTenth(carbs),
      fats: roundToTenth(fats),
    },
    calories: {
      protein: Math.round(proteinCalories),
      carbs: Math.round(carbCalories),
      fats: Math.round(fatCalories),
    },
    bounds,
    warnings,
    isConstrained: hasConstraintDelta,
    calorieDelta: Math.round(totalCalories - safeTargetCalories),
  };
};

export const projectMacroSplitToConstraints = ({
  targetCalories,
  macroSplit,
  userData,
}: Omit<MacroRequest, 'macroLocks'>) =>
  projectSplitToConstrainedGrams({
    targetCalories,
    macroSplit,
    userData,
  });

const applyMacroLocks = ({
  grams,
  macroLocks,
  targetCalories,
  bounds,
}: {
  grams: MacroMap;
  macroLocks: LocksInput;
  targetCalories: number;
  bounds: MacroBounds;
}): {
  grams: MacroMap;
  lockedKeys: MacroKey[];
  /** Locks moved to stay within the macro's limits. */ relaxedKeys: MacroKey[];
  lockWarnings: string[];
} => {
  const normalizedLocks = normalizeMacroLocks(macroLocks);
  const lockedKeys = getLockedMacroKeys(normalizedLocks);
  if (lockedKeys.length === 0) {
    return {
      grams,
      lockedKeys: [],
      relaxedKeys: [],
      lockWarnings: [],
    };
  }

  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  const nextGrams = { ...grams };
  const relaxedKeys: MacroKey[] = [];
  const lockWarnings: string[] = [];

  // Apply locked anchors first, clamped to their safety bounds (soft anchors).
  lockedKeys.forEach((key) => {
    const anchor = normalizedLocks[key]!;
    const keyBounds = bounds[key];
    const min = keyBounds?.min ?? 0;
    const max = keyBounds?.max ?? Infinity;
    const clamped = Math.min(Math.max(anchor, min), max);

    if (Math.abs(clamped - anchor) > 1e-6) {
      relaxedKeys.push(key);
      lockWarnings.push(`${key}_lock_relaxed`);
    }

    nextGrams[key] = clamped;
  });

  // Redistribute residual calories to unlocked macros by their relative
  // calorie ratio. When the unlocked macros already fill the residual (the
  // normal locked-macro case) this is an identity, so the user's chosen grams
  // round-trip cleanly instead of being re-scaled non-linearly.
  const unlockedKeys = MACRO_KEYS.filter((key) => !lockedKeys.includes(key));
  const lockedCalories = lockedKeys.reduce(
    (sum, key) => sum + nextGrams[key] * KCAL_PER_GRAM[key],
    0
  );
  const residualCalories = Math.max(0, safeTargetCalories - lockedCalories);

  const unlockedKcalTotal = unlockedKeys.reduce(
    (sum, key) => sum + toSafeRatio(grams[key]) * KCAL_PER_GRAM[key],
    0
  );

  if (unlockedKeys.length > 0 && unlockedKcalTotal > 0) {
    unlockedKeys.forEach((key) => {
      const kcalRatio =
        (toSafeRatio(grams[key]) * KCAL_PER_GRAM[key]) / unlockedKcalTotal;
      nextGrams[key] = (residualCalories * kcalRatio) / KCAL_PER_GRAM[key];
    });
  } else if (unlockedKeys.length > 0) {
    // Fallback: split residual evenly among unlocked macros.
    const evenShare = residualCalories / unlockedKeys.length;
    unlockedKeys.forEach((key) => {
      nextGrams[key] = evenShare / KCAL_PER_GRAM[key];
    });
  }

  return {
    grams: nextGrams,
    lockedKeys,
    relaxedKeys,
    lockWarnings,
  };
};

export const calculateMacroRecommendations = ({
  targetCalories,
  macroSplit,
  userData,
  macroLocks,
}: MacroRequest) => {
  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  const projected = projectSplitToConstrainedGrams({
    targetCalories: safeTargetCalories,
    macroSplit,
    userData,
  });
  const { grams, split, constrainedSplit, bounds, isConstrained } = projected;

  const lockResult = applyMacroLocks({
    grams,
    macroLocks,
    targetCalories: safeTargetCalories,
    bounds,
  });
  const lockedGrams = lockResult.grams;
  const lockedCalories = {
    protein: lockedGrams.protein * PROTEIN_CALORIES_PER_GRAM,
    carbs: lockedGrams.carbs * CARB_CALORIES_PER_GRAM,
    fats: lockedGrams.fats * FAT_CALORIES_PER_GRAM,
  };

  return {
    targetCalories: Math.round(safeTargetCalories),
    split,
    constrainedSplit,
    calories: {
      protein: Math.round(lockedCalories.protein),
      carbs: Math.round(lockedCalories.carbs),
      fats: Math.round(lockedCalories.fats),
    },
    grams: {
      protein: roundToTenth(lockedGrams.protein),
      carbs: roundToTenth(lockedGrams.carbs),
      fats: roundToTenth(lockedGrams.fats),
    },
    macroLocks: {
      ...normalizeMacroLocks(macroLocks),
      lockedKeys: lockResult.lockedKeys,
      relaxedKeys: lockResult.relaxedKeys,
      lockWarnings: lockResult.lockWarnings,
    },
    bounds: {
      protein: {
        min: roundToTenth(bounds.protein.min),
        max: roundToTenth(bounds.protein.max),
      },
      carbs: {
        min: roundToTenth(bounds.carbs.min),
        max: roundToTenth(bounds.carbs.max),
        softMin: roundToTenth(bounds.carbs.softMin),
      },
      fats: {
        min: roundToTenth(bounds.fats.min),
        max: roundToTenth(bounds.fats.max),
      },
      massForProteinKg: roundToTenth(bounds.massForProteinKg),
      bodyweightKg: roundToTenth(bounds.bodyweightKg),
      leanMassKg:
        bounds.leanMassKg == null ? null : roundToTenth(bounds.leanMassKg),
      hardFloorCalories: Math.round(bounds.hardFloorCalories),
      softFloorCalories: Math.round(bounds.softFloorCalories),
      isHardFloorInfeasible: bounds.isHardFloorInfeasible,
      isSoftFloorInfeasible: bounds.isSoftFloorInfeasible,
    },
    isConstrained,
    warnings: projected.warnings,
    calorieDelta: projected.calorieDelta,
    ranges: {
      protein: {
        min: Math.round(bounds.protein.min),
        max: Math.round(bounds.protein.max),
      },
      fats: {
        min: Math.round(bounds.fats.min),
        max: Math.round(bounds.fats.max),
      },
    },
  };
};

export const createMacroTriangleGeometry = ({
  width = 320,
  height = 280,
  padding = 24,
}: {
  width?: number;
  height?: number;
  padding?: number;
} = {}): TriangleGeometry => {
  const usableWidth = Math.max(1, width - padding * 2);
  const usableHeight = Math.max(1, height - padding * 2);
  const triangleHeight = Math.min(
    usableHeight,
    (Math.sqrt(3) / 2) * usableWidth
  );
  const triangleWidth = (2 / Math.sqrt(3)) * triangleHeight;
  const left = (width - triangleWidth) / 2;
  const right = left + triangleWidth;
  const bottom = height - padding;
  const top = bottom - triangleHeight;

  return {
    width,
    height,
    vertices: {
      protein: { x: (left + right) / 2, y: top },
      fats: { x: left, y: bottom },
      carbs: { x: right, y: bottom },
    },
  };
};

const toBarycentric = (
  { x, y }: Point,
  vertices: TriangleVertices
): MacroMap => {
  const { protein, fats, carbs } = vertices;
  const denominator =
    (fats.y - carbs.y) * (protein.x - carbs.x) +
    (carbs.x - fats.x) * (protein.y - carbs.y);

  if (Math.abs(denominator) < 1e-9) {
    return { protein: 1 / 3, fats: 1 / 3, carbs: 1 / 3 };
  }

  const proteinWeight =
    ((fats.y - carbs.y) * (x - carbs.x) + (carbs.x - fats.x) * (y - carbs.y)) /
    denominator;
  const fatsWeight =
    ((carbs.y - protein.y) * (x - carbs.x) +
      (protein.x - carbs.x) * (y - carbs.y)) /
    denominator;
  const carbsWeight = 1 - proteinWeight - fatsWeight;

  return {
    protein: proteinWeight,
    fats: fatsWeight,
    carbs: carbsWeight,
  };
};

const fromBarycentric = (
  weights: MacroMap,
  vertices: TriangleVertices
): Point => {
  const { protein, fats, carbs } = vertices;
  const proteinWeight = toSafeRatio(weights.protein);
  const fatsWeight = toSafeRatio(weights.fats);
  const carbsWeight = toSafeRatio(weights.carbs);
  const sum = proteinWeight + fatsWeight + carbsWeight || 1;

  const normalized = {
    protein: proteinWeight / sum,
    fats: fatsWeight / sum,
    carbs: carbsWeight / sum,
  };

  return {
    x:
      normalized.protein * protein.x +
      normalized.fats * fats.x +
      normalized.carbs * carbs.x,
    y:
      normalized.protein * protein.y +
      normalized.fats * fats.y +
      normalized.carbs * carbs.y,
  };
};

export const projectPointToMacroTriangle = (
  point: Point,
  geometry: TriangleInput
): Point => {
  const barycentric = toBarycentric(point, geometry.vertices);
  return fromBarycentric(barycentric, geometry.vertices);
};

export const macroSplitFromTrianglePoint = (
  point: Point,
  geometry: TriangleInput
): MacroMap => {
  const projected = projectPointToMacroTriangle(point, geometry);
  const raw = toBarycentric(projected, geometry.vertices);
  const normalized = normalizeMacroRecommendationSplit(raw);

  return {
    protein: roundToHundredth(normalized.protein),
    carbs: roundToHundredth(normalized.carbs),
    fats: roundToHundredth(normalized.fats),
  };
};

let cachedVertexKey: string | null = null;
let cachedVertexMacros: Record<MacroKey, MacroMap> | null = null;

const getConstrainedTriangleVertexMacros = ({
  targetCalories,
  userData,
}: MacroTarget): Record<MacroKey, MacroMap> => {
  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  if (safeTargetCalories <= 0) {
    return {
      protein: { protein: 0, fats: 0, carbs: 0 },
      fats: { protein: 0, fats: 0, carbs: 0 },
      carbs: { protein: 0, fats: 0, carbs: 0 },
    };
  }

  const { massForProteinKg, bodyweightKg } =
    resolveProteinMassContext(userData);
  const cacheKey = `${safeTargetCalories}|${massForProteinKg}|${bodyweightKg}`;
  if (cachedVertexKey === cacheKey && cachedVertexMacros) {
    return cachedVertexMacros;
  }

  const proteinVertex = calculateMacroRecommendations({
    targetCalories: safeTargetCalories,
    macroSplit: { protein: 1, fats: 0, carbs: 0 },
    userData,
  }).grams;
  const fatsVertex = calculateMacroRecommendations({
    targetCalories: safeTargetCalories,
    macroSplit: { protein: 0, fats: 1, carbs: 0 },
    userData,
  }).grams;
  const carbsVertex = calculateMacroRecommendations({
    targetCalories: safeTargetCalories,
    macroSplit: { protein: 0, fats: 0, carbs: 1 },
    userData,
  }).grams;

  const result = {
    protein: proteinVertex,
    fats: fatsVertex,
    carbs: carbsVertex,
  };
  cachedVertexKey = cacheKey;
  cachedVertexMacros = result;
  return result;
};

const blendConstrainedVertexMacros = ({
  weights,
  vertices,
}: {
  weights: MacroMap;
  vertices: Record<MacroKey, MacroMap>;
}): MacroMap => ({
  protein:
    weights.protein * vertices.protein.protein +
    weights.fats * vertices.fats.protein +
    weights.carbs * vertices.carbs.protein,
  fats:
    weights.protein * vertices.protein.fats +
    weights.fats * vertices.fats.fats +
    weights.carbs * vertices.carbs.fats,
  carbs:
    weights.protein * vertices.protein.carbs +
    weights.fats * vertices.fats.carbs +
    weights.carbs * vertices.carbs.carbs,
});

const normalizeBarycentricWeights = (weights: SplitInput): MacroMap => {
  const safeWeights = {
    protein: clamp01(weights?.protein),
    fats: clamp01(weights?.fats),
    carbs: clamp01(weights?.carbs),
  };
  return normalizeMacroRecommendationSplit(safeWeights);
};

const barycentricFromMacroBlend = ({
  grams,
  vertices,
}: {
  grams: MacroMap;
  vertices: Record<MacroKey, MacroMap>;
}): MacroMap => {
  const triangle = {
    protein: {
      x: vertices.protein.protein,
      y: vertices.protein.fats,
    },
    fats: {
      x: vertices.fats.protein,
      y: vertices.fats.fats,
    },
    carbs: {
      x: vertices.carbs.protein,
      y: vertices.carbs.fats,
    },
  };

  const raw = toBarycentric(
    {
      x: grams.protein,
      y: grams.fats,
    },
    triangle
  );

  return normalizeBarycentricWeights(raw);
};

export const macroSplitFromConstrainedTrianglePoint = (
  point: Point,
  geometry: TriangleInput,
  options: Omit<MacroRequest, 'macroSplit'> = {}
): MacroMap => {
  const projected = projectPointToMacroTriangle(point, geometry);
  const weights = normalizeBarycentricWeights(
    toBarycentric(projected, geometry.vertices)
  );
  const vertices = getConstrainedTriangleVertexMacros({
    targetCalories: options.targetCalories,
    userData: options.userData,
  });
  const blended = blendConstrainedVertexMacros({ weights, vertices });
  const blendedSplit = normalizeMacroRecommendationSplit({
    protein: blended.protein * PROTEIN_CALORIES_PER_GRAM,
    fats: blended.fats * FAT_CALORIES_PER_GRAM,
    carbs: blended.carbs * CARB_CALORIES_PER_GRAM,
  });

  return calculateMacroRecommendations({
    targetCalories: options.targetCalories,
    macroSplit: blendedSplit,
    userData: options.userData,
    macroLocks: options.macroLocks,
  }).constrainedSplit;
};

export const macroSplitToConstrainedTrianglePoint = (
  macroSplit: SplitInput,
  geometry: TriangleInput,
  options: Omit<MacroRequest, 'macroSplit'> = {}
): Point => {
  const recommendation = calculateMacroRecommendations({
    targetCalories: options.targetCalories,
    macroSplit,
    userData: options.userData,
    macroLocks: options.macroLocks,
  });
  const vertices = getConstrainedTriangleVertexMacros({
    targetCalories: options.targetCalories,
    userData: options.userData,
  });
  const barycentric = barycentricFromMacroBlend({
    grams: recommendation.grams,
    vertices,
  });

  return fromBarycentric(barycentric, geometry.vertices);
};

export const constrainMacroSplitForTarget = ({
  macroSplit,
  targetCalories,
  userData,
}: Omit<MacroRequest, 'macroLocks'>): MacroMap => {
  const recommendation = calculateMacroRecommendations({
    targetCalories,
    macroSplit,
    userData,
  });
  return {
    ...recommendation.constrainedSplit,
  };
};

export const macroSplitToTrianglePoint = (
  macroSplit: SplitInput,
  geometry: TriangleInput,
  options: MacroTarget = {}
): Point => {
  const constrained = options?.targetCalories
    ? constrainMacroSplitForTarget({
        macroSplit,
        targetCalories: options.targetCalories,
        userData: options.userData,
      })
    : normalizeMacroRecommendationSplit(macroSplit);
  const normalized = normalizeMacroRecommendationSplit(constrained);
  return fromBarycentric(normalized, geometry.vertices);
};

export const formatMacroSplitPercent = (macroSplit: SplitInput): MacroMap => {
  const normalized = normalizeMacroRecommendationSplit(macroSplit);
  return MACRO_KEYS.reduce((acc, key) => {
    acc[key] = Math.round(normalized[key] * 100);
    return acc;
  }, {} as MacroMap);
};

/**
 * Returns the feasible gram range for the first unlocked macro when exactly
 * one macro is locked. The second unlocked macro fills the residual calories.
 */
export const getUnlockedMacroGramRange = ({
  grams,
  macroLocks,
  targetCalories,
  userData,
}: MacroTarget & { grams: GramsInput; macroLocks: LocksInput }): GramRange & {
  first: MacroKey | null;
  second: MacroKey | null;
} => {
  const unlockedKeys = getUnlockedMacroKeys(macroLocks);
  if (unlockedKeys.length !== 2) {
    return { min: 0, max: 0, first: null, second: null };
  }

  const [first, second] = unlockedKeys;
  const bounds = computeMacroBounds({ targetCalories, userData });
  const lockedKey = MACRO_KEYS.find((key) => macroLocks?.[key] != null);

  const lockedCalories = lockedKey
    ? (grams?.[lockedKey] || 0) * KCAL_PER_GRAM[lockedKey]
    : 0;
  const residualCalories = Math.max(
    0,
    (Number(targetCalories) || 0) - lockedCalories
  );

  const firstMin = bounds[first]?.min || 0;
  const firstMax = bounds[first]?.max || Infinity;
  const secondMin = bounds[second]?.min || 0;
  const secondMax = bounds[second]?.max || Infinity;

  const minFirstGrams = Math.max(
    firstMin,
    (residualCalories - secondMax * KCAL_PER_GRAM[second]) /
      KCAL_PER_GRAM[first]
  );
  const maxFirstGrams = Math.min(
    firstMax,
    (residualCalories - secondMin * KCAL_PER_GRAM[second]) /
      KCAL_PER_GRAM[first]
  );

  return {
    min: Math.max(0, roundToTenth(minFirstGrams)),
    max: roundToTenth(Math.max(minFirstGrams, maxFirstGrams)),
    first,
    second,
  };
};

const GOAL_LABELS = Object.freeze({
  aggressive_bulk: 'Aggressive Bulk',
  bulking: 'Lean Bulk',
  maintenance: 'Maintenance',
  cutting: 'Moderate Cut',
  aggressive_cut: 'Aggressive Cut',
});

const GOAL_PRESET_SPLITS = Object.freeze({
  aggressive_cut: { protein: 0.38, carbs: 0.37, fats: 0.25 },
  cutting: { protein: 0.35, carbs: 0.4, fats: 0.25 },
  maintenance: { protein: 0.3, carbs: 0.4, fats: 0.3 },
  bulking: { protein: 0.27, carbs: 0.48, fats: 0.25 },
  aggressive_bulk: { protein: 0.25, carbs: 0.52, fats: 0.23 },
});

const FLEXIBLE_PRESET_SPECS = [
  {
    id: 'balanced',
    label: 'Balanced',
    split: { protein: 0.3, carbs: 0.4, fats: 0.3 },
  },
  {
    id: 'high_protein',
    label: 'High Protein',
    split: { protein: 0.35, carbs: 0.4, fats: 0.25 },
  },
  {
    id: 'high_carb',
    label: 'High Carb',
    split: { protein: 0.25, carbs: 0.55, fats: 0.2 },
  },
  {
    id: 'lower_carb',
    label: 'Lower Carb',
    split: { protein: 0.3, carbs: 0.25, fats: 0.45 },
  },
];

const minFloorForKey = (bounds: MacroBounds, key: MacroKey): number =>
  key === 'carbs'
    ? bounds.isSoftFloorInfeasible
      ? 0
      : bounds.carbs.softMin
    : bounds[key].min;

/**
 * Returns the flexible and anchored macro presets tailored to the user's
 * active goal, body weight (or lean mass), and current calorie target.
 */
export const getMacroPresets = ({
  targetCalories,
  userData,
}: MacroTarget = {}): MacroPreset[] => {
  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  const selectedGoal = userData?.selectedGoal || 'maintenance';
  const goalLabel = GOAL_LABELS[selectedGoal] ?? GOAL_LABELS.maintenance;
  const goalSplit =
    GOAL_PRESET_SPLITS[selectedGoal] ?? GOAL_PRESET_SPLITS.maintenance;
  const bounds = computeMacroBounds({
    targetCalories: safeTargetCalories,
    userData,
  });

  const buildFlexiblePreset = ({
    id,
    label,
    rawSplit,
    detailOverride,
  }: {
    id: string;
    label: string;
    rawSplit: MacroMap;
    detailOverride?: string;
  }): MacroPreset => {
    const rec = calculateMacroRecommendations({
      targetCalories: safeTargetCalories,
      macroSplit: rawSplit,
      userData,
      macroLocks: EMPTY_MACRO_LOCKS,
    });
    const pct = formatMacroSplitPercent(rec.calories);
    return {
      id,
      label,
      detail: detailOverride ?? `${pct.protein} / ${pct.carbs} / ${pct.fats}%`,
      group: 'flexible',
      pinnedKeys: [],
      split: { ...rec.constrainedSplit },
      macroLocks: { ...EMPTY_MACRO_LOCKS },
      previewGrams: { ...rec.grams },
    };
  };

  const flexiblePresets = [
    buildFlexiblePreset({
      id: 'match_goal',
      label: 'Match Goal',
      rawSplit: goalSplit,
      detailOverride: goalLabel,
    }),
    ...FLEXIBLE_PRESET_SPECS.map((spec) =>
      buildFlexiblePreset({
        id: spec.id,
        label: spec.label,
        rawSplit: spec.split,
      })
    ),
  ];

  const isCut = selectedGoal === 'cutting' || selectedGoal === 'aggressive_cut';
  const targetProteinPerKg = isCut ? 2.2 : 2.0;
  const proteinMinInt = Math.ceil(bounds.protein.min);
  const proteinMaxInt = Math.max(proteinMinInt, Math.floor(bounds.protein.max));
  const proteinGrams = Math.min(
    Math.max(
      Math.round(bounds.massForProteinKg * targetProteinPerKg),
      proteinMinInt
    ),
    proteinMaxInt
  );

  // Protein Anchor (1 lock: protein)
  const proteinKcal = proteinGrams * PROTEIN_CALORIES_PER_GRAM;
  const residualAfterProtein = Math.max(0, safeTargetCalories - proteinKcal);
  const proteinAnchorLocks = normalizeMacroLocks({
    protein: proteinGrams,
    carbs: null,
    fats: null,
  });
  const proteinAnchorRec = calculateMacroRecommendations({
    targetCalories: safeTargetCalories,
    macroSplit: {
      protein: proteinKcal,
      carbs: residualAfterProtein * 0.6,
      fats: residualAfterProtein * 0.4,
    },
    userData,
    macroLocks: proteinAnchorLocks,
  });
  const proteinAnchorPreset: MacroPreset = {
    id: 'protein_anchor',
    label: 'Protein Anchor',
    detail: `Pins P · ${Math.round(proteinAnchorRec.grams.protein)}g`,
    group: 'anchored',
    pinnedKeys: ['protein'],
    split: normalizeMacroRecommendationSplit(proteinAnchorRec.calories),
    macroLocks: proteinAnchorLocks,
    previewGrams: { ...proteinAnchorRec.grams },
  };

  // Carb-Flex (2 locks: protein + fats, carbs absorb daily TDEE shifts)
  const fatMinInt = Math.ceil(bounds.fats.min);
  const fatMaxInt = Math.max(fatMinInt, Math.floor(bounds.fats.max));
  let fatGrams = Math.min(
    Math.max(Math.round(bounds.bodyweightKg * 0.8), fatMinInt),
    fatMaxInt
  );
  if (safeTargetCalories > 0) {
    const maxFatForCarbFloor = Math.floor(
      (safeTargetCalories -
        proteinGrams * PROTEIN_CALORIES_PER_GRAM -
        CARB_SOFT_FLOOR_GRAMS * CARB_CALORIES_PER_GRAM) /
        FAT_CALORIES_PER_GRAM
    );
    if (fatGrams > maxFatForCarbFloor) {
      fatGrams = Math.min(Math.max(maxFatForCarbFloor, fatMinInt), fatMaxInt);
    }
  }

  const carbFlexLocks = normalizeMacroLocks({
    protein: proteinGrams,
    carbs: null,
    fats: fatGrams,
  });
  const fatKcal = fatGrams * FAT_CALORIES_PER_GRAM;
  const residualCarbsKcal = Math.max(
    0,
    safeTargetCalories - proteinKcal - fatKcal
  );
  const carbFlexRec = calculateMacroRecommendations({
    targetCalories: safeTargetCalories,
    macroSplit: {
      protein: proteinKcal,
      carbs: residualCarbsKcal,
      fats: fatKcal,
    },
    userData,
    macroLocks: carbFlexLocks,
  });
  const carbFlexPreset: MacroPreset = {
    id: 'carb_flex',
    label: 'Carb-Flex',
    detail: 'Pins P & F · Carbs flex',
    group: 'anchored',
    pinnedKeys: ['protein', 'fats'],
    split: normalizeMacroRecommendationSplit(carbFlexRec.calories),
    macroLocks: carbFlexLocks,
    previewGrams: { ...carbFlexRec.grams },
  };

  return [...flexiblePresets, proteinAnchorPreset, carbFlexPreset];
};

/**
 * Resolves a preset ID into cloned `{ split, macroLocks }` ready to apply.
 */
export const applyMacroPreset = (
  presetId: string | null | undefined,
  { targetCalories, userData }: MacroTarget = {}
): MacroSettings => {
  const presets = getMacroPresets({ targetCalories, userData });
  const match =
    presets.find((preset) => preset.id === presetId) ??
    presets.find((preset) => preset.id === 'balanced') ??
    presets[0];

  return {
    split: { ...match.split },
    macroLocks: { ...match.macroLocks },
  };
};

/**
 * Matches the current `{ macroSplit, macroLocks }` back to an active preset ID
 * or `null` (`Custom`) when edited away. `preferredPresetId` breaks ties when
 * `Match Goal` shares ratios with another flexible preset (e.g. Maintenance).
 */
export const matchActiveMacroPreset = ({
  macroSplit,
  macroLocks,
  targetCalories,
  userData,
  preferredPresetId = null,
}: MacroRequest & { preferredPresetId?: string | null } = {}):
  string | null => {
  const presets = getMacroPresets({ targetCalories, userData });
  const rec = calculateMacroRecommendations({
    targetCalories,
    macroSplit,
    userData,
    macroLocks,
  });
  const currentLocked = rec.macroLocks.lockedKeys;

  const doesPresetMatch = (preset: MacroPreset): boolean => {
    if (preset.pinnedKeys.length !== currentLocked.length) {
      return false;
    }
    const locksMatch = preset.pinnedKeys.every((key) =>
      currentLocked.includes(key)
    );
    if (!locksMatch) {
      return false;
    }
    return MACRO_KEYS.every(
      (key) => Math.abs(rec.grams[key] - preset.previewGrams[key]) <= 1.5
    );
  };

  if (preferredPresetId) {
    const preferred = presets.find((preset) => preset.id === preferredPresetId);
    if (preferred && doesPresetMatch(preferred)) {
      return preferred.id;
    }
  }

  const nonGoalMatch = presets.find(
    (preset) => preset.id !== 'match_goal' && doesPresetMatch(preset)
  );
  if (nonGoalMatch) {
    return nonGoalMatch.id;
  }

  const goalMatch = presets.find(
    (preset) => preset.id === 'match_goal' && doesPresetMatch(preset)
  );
  return goalMatch ? goalMatch.id : null;
};

/**
 * Computes the feasible integer gram range for editing a single macro in the
 * focused macro tray across 0-, 1-, and 2-lock states.
 */
export const getSingleMacroGramRange = ({
  key,
  grams,
  macroLocks,
  targetCalories,
  userData,
}: MacroTarget & {
  key: MacroKey;
  grams: GramsInput;
  macroLocks: LocksInput;
}): GramRange & { editable: boolean; reason: 'auto_fills_residual' | null } => {
  if (!MACRO_KEYS.includes(key)) {
    return { min: 0, max: 0, editable: false, reason: null };
  }

  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  const bounds = computeMacroBounds({
    targetCalories: safeTargetCalories,
    userData,
  });
  const normalizedLocks = normalizeMacroLocks(macroLocks);
  const lockedKeys = getLockedMacroKeys(normalizedLocks);
  const unlockedKeys = getUnlockedMacroKeys(normalizedLocks);

  if (lockedKeys.length >= MAX_MACRO_LOCKS) {
    if (normalizedLocks[key] == null) {
      return { min: 0, max: 0, editable: false, reason: 'auto_fills_residual' };
    }
    const otherLocked = lockedKeys.find((locked) => locked !== key);
    const freeKey = unlockedKeys[0];
    const otherKcal = otherLocked
      ? (grams?.[otherLocked] ?? normalizedLocks[otherLocked] ?? 0) *
        KCAL_PER_GRAM[otherLocked]
      : 0;
    const freeMinKcal = freeKey
      ? minFloorForKey(bounds, freeKey) * KCAL_PER_GRAM[freeKey]
      : 0;
    const minVal = Math.ceil(bounds[key].min);
    const rawMax = Math.min(
      bounds[key].max,
      (safeTargetCalories - otherKcal - freeMinKcal) / KCAL_PER_GRAM[key]
    );
    return {
      min: minVal,
      max: Math.max(minVal, Math.floor(rawMax)),
      editable: true,
      reason: null,
    };
  }

  if (lockedKeys.length === 1) {
    const lockedKey = lockedKeys[0];
    if (key === lockedKey) {
      const unlockedMinKcal = unlockedKeys.reduce(
        (sum, k) => sum + minFloorForKey(bounds, k) * KCAL_PER_GRAM[k],
        0
      );
      const minVal = Math.ceil(bounds[key].min);
      const rawMax = Math.min(
        bounds[key].max,
        (safeTargetCalories - unlockedMinKcal) / KCAL_PER_GRAM[key]
      );
      return {
        min: minVal,
        max: Math.max(minVal, Math.floor(rawMax)),
        editable: true,
        reason: null,
      };
    }

    const unlockedRange = getUnlockedMacroGramRange({
      grams,
      macroLocks: normalizedLocks,
      targetCalories: safeTargetCalories,
      userData,
    });
    if (key === unlockedRange.first) {
      const minVal = Math.ceil(unlockedRange.min);
      return {
        min: minVal,
        max: Math.max(minVal, Math.floor(unlockedRange.max)),
        editable: true,
        reason: null,
      };
    }

    const lockedKcal =
      (grams?.[lockedKey] ?? normalizedLocks[lockedKey] ?? 0) *
      KCAL_PER_GRAM[lockedKey];
    const residualCalories = Math.max(0, safeTargetCalories - lockedKcal);
    const firstKcalMin =
      unlockedRange.min * KCAL_PER_GRAM[unlockedRange.first!];
    const firstKcalMax =
      unlockedRange.max * KCAL_PER_GRAM[unlockedRange.first!];
    const secMin = Math.max(
      bounds[key].min,
      (residualCalories - firstKcalMax) / KCAL_PER_GRAM[key]
    );
    const secMax = Math.min(
      bounds[key].max,
      (residualCalories - firstKcalMin) / KCAL_PER_GRAM[key]
    );
    const minVal = Math.ceil(Math.max(0, secMin));
    return {
      min: minVal,
      max: Math.max(minVal, Math.floor(secMax)),
      editable: true,
      reason: null,
    };
  }

  // 0 locks
  const others = MACRO_KEYS.filter((k) => k !== key);
  const otherMinKcal = others.reduce(
    (sum, k) => sum + minFloorForKey(bounds, k) * KCAL_PER_GRAM[k],
    0
  );
  const minVal = Math.ceil(bounds[key].min);
  const rawMax = Math.min(
    bounds[key].max,
    (safeTargetCalories - otherMinKcal) / KCAL_PER_GRAM[key]
  );
  return {
    min: minVal,
    max: Math.max(minVal, Math.floor(rawMax)),
    editable: true,
    reason: null,
  };
};

/**
 * Updates `{ split, macroLocks }` when the user edits a single macro directly
 * in grams, preserving locked macros and scaling unlocked ones proportionally.
 */
export const updateMacroSplitForGrams = ({
  key,
  targetGrams,
  macroSplit,
  macroLocks,
  targetCalories,
  userData,
}: MacroRequest & { key: MacroKey; targetGrams: unknown }): MacroSettings => {
  const safeTargetCalories = Math.max(0, Number(targetCalories) || 0);
  const normalizedSplit = normalizeMacroRecommendationSplit(macroSplit);
  const normalizedLocks = normalizeMacroLocks(macroLocks);

  const currentRec = calculateMacroRecommendations({
    targetCalories: safeTargetCalories,
    macroSplit: normalizedSplit,
    userData,
    macroLocks: normalizedLocks,
  });

  const range = getSingleMacroGramRange({
    key,
    grams: currentRec.grams,
    macroLocks: normalizedLocks,
    targetCalories: safeTargetCalories,
    userData,
  });

  if (!range.editable) {
    return {
      split: normalizedSplit,
      macroLocks: normalizedLocks,
    };
  }

  const numericTarget = Number(targetGrams);
  const fallbackGrams = currentRec.grams[key] ?? range.min;
  const clamped = Math.min(
    Math.max(
      Math.round(
        Number.isFinite(numericTarget) ? numericTarget : fallbackGrams
      ),
      range.min
    ),
    range.max
  );

  const nextLocks = { ...normalizedLocks };
  if (nextLocks[key] != null) {
    nextLocks[key] = clamped;
  }

  const targetKcal = clamped * KCAL_PER_GRAM[key];
  const lockedOthers = MACRO_KEYS.filter(
    (k) => k !== key && nextLocks[k] != null
  );
  const unlockedOthers = MACRO_KEYS.filter(
    (k) => k !== key && nextLocks[k] == null
  );

  const nextCalories = { ...currentRec.calories };
  nextCalories[key] = targetKcal;
  let lockedOthersKcal = 0;
  lockedOthers.forEach((otherKey) => {
    const otherGrams = currentRec.grams[otherKey] ?? nextLocks[otherKey] ?? 0;
    const kcal = otherGrams * KCAL_PER_GRAM[otherKey];
    nextCalories[otherKey] = kcal;
    lockedOthersKcal += kcal;
  });

  const residualCalories = Math.max(
    0,
    safeTargetCalories - targetKcal - lockedOthersKcal
  );
  if (unlockedOthers.length > 0) {
    const unlockedTotalKcal = unlockedOthers.reduce(
      (sum, otherKey) =>
        sum + toSafeRatio(currentRec.grams[otherKey]) * KCAL_PER_GRAM[otherKey],
      0
    );

    if (unlockedTotalKcal > 0) {
      unlockedOthers.forEach((otherKey) => {
        const share =
          (toSafeRatio(currentRec.grams[otherKey]) * KCAL_PER_GRAM[otherKey]) /
          unlockedTotalKcal;
        nextCalories[otherKey] = residualCalories * share;
      });
    } else {
      const evenShare = residualCalories / unlockedOthers.length;
      unlockedOthers.forEach((otherKey) => {
        nextCalories[otherKey] = evenShare;
      });
    }
  }

  return {
    split: normalizeMacroRecommendationSplit(nextCalories),
    macroLocks: normalizeMacroLocks(nextLocks),
  };
};
