import type { UserDataInput } from '../../types/userData.ts';

/** Replaces the stored modifier for one calculation. */
export interface CustomTdeeModifierContext {
  enabled?: boolean;
  percent?: number | null;
}

export const MIN_CUSTOM_TDEE_MODIFIER_PERCENT = -25;
export const MAX_CUSTOM_TDEE_MODIFIER_PERCENT = 25;
export const DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT = 0;

/**
 * Clamp a percentage modifier to the supported [-25, 25] integer range.
 * Normalizes `-0` to `0` and falls back for null, undefined, empty string, or NaN.
 */
export const clampCustomTdeeModifierPercent = (
  value: unknown,
  fallback = DEFAULT_CUSTOM_TDEE_MODIFIER_PERCENT
): number => {
  if (value === null || value === undefined || value === '') {
    return fallback;
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }

  const clamped = Math.min(
    Math.max(Math.round(numeric), MIN_CUSTOM_TDEE_MODIFIER_PERCENT),
    MAX_CUSTOM_TDEE_MODIFIER_PERCENT
  );

  return clamped === 0 ? 0 : clamped;
};

/** Format a percentage modifier with an explicit sign for positive values. */
export const formatCustomTdeeModifierPercent = (percent: unknown): string => {
  const normalized = clampCustomTdeeModifierPercent(percent);
  return normalized > 0 ? `+${normalized}%` : `${normalized}%`;
};

/**
 * Resolve whether the custom TDEE modifier is active and its signed percentage,
 * honoring an explicit `customTdeeModifierContext` override when provided.
 */
export const resolveCustomTdeeModifier = ({
  userData,
  customTdeeModifierContext,
}: {
  userData?: UserDataInput;
  customTdeeModifierContext?: CustomTdeeModifierContext | null;
} = {}): { enabled: boolean; percent: number } => {
  if (
    customTdeeModifierContext &&
    typeof customTdeeModifierContext === 'object'
  ) {
    if (customTdeeModifierContext.enabled === false) {
      return { enabled: false, percent: 0 };
    }

    if (
      customTdeeModifierContext.percent !== undefined &&
      customTdeeModifierContext.percent !== null
    ) {
      const percent = clampCustomTdeeModifierPercent(
        customTdeeModifierContext.percent,
        0
      );
      const enabled = customTdeeModifierContext.enabled ?? percent !== 0;
      return {
        enabled: Boolean(enabled),
        percent: enabled ? percent : 0,
      };
    }
  }

  const enabled = Boolean(userData?.customTdeeModifierEnabled);
  const percent = enabled
    ? clampCustomTdeeModifierPercent(userData?.customTdeeModifierPercent, 0)
    : 0;

  return { enabled, percent };
};

/**
 * Compute the rounded calorie delta applied to an unmodified baseline TDEE.
 */
export const calculateCustomTdeeModifierCalories = (
  unmodifiedBaselineTdee: unknown,
  percent: unknown
): number => {
  const base = Number(unmodifiedBaselineTdee);
  const normalizedPercent = clampCustomTdeeModifierPercent(percent, 0);
  if (!Number.isFinite(base) || base <= 0 || normalizedPercent === 0) {
    return 0;
  }

  const delta = Math.round(base * (normalizedPercent / 100));
  return delta === 0 ? 0 : delta;
};
