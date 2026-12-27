/**
 * Pure normalization & nutrition-integrity helpers for AI food parser entries.
 *
 * Keeps human-facing entry names cleanly Title-Cased with explicit counts /
 * portion qualifiers preserved ("Pepperoni Pizza (2 Large Slices)"), provides
 * quantity-stripped & spelling-normalized lookup strings for database search
 * ("egg omelette" -> "egg omelet"), and checks Atwater macro-to-calorie
 * plausibility so obviously broken rows or LLM estimates cannot slip through
 * as verified nutrition.
 */

import type { FoodEntry, NutritionValues } from '../../types/food.ts';
import type { Untrusted } from '../../types/primitives.ts';

interface PortionPhrase {
  count: string;
  size: string;
  unit: string;
}

export interface NutritionCheck {
  valid: boolean;
  reason: string | null;
  macroCalories?: number;
  calories?: number;
}

const MINOR_TITLE_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'or',
  'per',
  'the',
  'to',
  'with',
  'without',
  'w/',
]);

const KNOWN_MIXED_CASE_TOKENS = new Map([
  ['bbq', 'BBQ'],
  ['blt', 'BLT'],
  ['pb&j', 'PB&J'],
  ['kfc', 'KFC'],
  ['ipa', 'IPA'],
  ['mre', 'MRE'],
  ['tvp', 'TVP'],
  ['usda', 'USDA'],
  ['xl', 'XL'],
  ['xxl', 'XXL'],
  ['mcdonalds', "McDonald's"],
  ["mcdonald's", "McDonald's"],
  ['ihop', 'IHOP'],
]);

// Unambiguous US/UK/common food spelling aliases used when matching queries
// against USDA-centric local and online catalogs.
export const FOOD_SPELLING_ALIASES: Readonly<Record<string, string>> =
  Object.freeze({
    omelette: 'omelet',
    omelettes: 'omelet',
    yoghurt: 'yogurt',
    yoghurts: 'yogurt',
    doughnut: 'donut',
    doughnuts: 'donut',
    chilli: 'chili',
    chillies: 'chili',
    barbeque: 'barbecue',
    aubergine: 'eggplant',
    aubergines: 'eggplant',
    courgette: 'zucchini',
    courgettes: 'zucchini',
    coriander: 'cilantro',
    flavoured: 'flavored',
    unsweetened: 'unsweetened',
  });

const ALCOHOL_KEYWORDS =
  /\b(vodka|whiskey|whisky|gin|rum|tequila|brandy|bourbon|scotch|cognac|liqueur|wine|beer|lager|ale|stout|ipa|cider|champagne|prosecco|sake|soju|cocktail|margarita|martini|mojito|seltzer|alcohol|spirits)\b/i;

const PURE_PORTION_UNITS_PATTERN = [
  'slices?',
  'pieces?',
  'pcs?',
  'cups?',
  'bowls?',
  'plates?',
  'servings?',
  'portions?',
  'scoops?',
  'packs?',
  'packets?',
  'cans?',
  'bottles?',
  'glasses?',
  'mugs?',
  'shots?',
  'strips?',
  'links?',
  'sticks?',
  'stalks?',
  'spears?',
  'florets?',
  'leaves?',
  'handfuls?',
  'tbsp',
  'tablespoons?',
  'tsp',
  'teaspoons?',
  'ounces?',
  'pounds?',
  'grams?',
  'liters?',
  'litres?',
].join('|');

const COUNT_UNITS_PATTERN = [
  PURE_PORTION_UNITS_PATTERN,
  'eggs?',
  'bars?',
  'patt(?:y|ies)',
  'wings?',
  'thighs?',
  'breasts?',
  'drumsticks?',
  'fillets?',
  'tenders?',
  'nuggets?',
  'rolls?',
  'buns?',
  'tortillas?',
  'wraps?',
  'tacos?',
  'pancakes?',
  'waffles?',
  'muffins?',
  'bagels?',
  'biscuits?',
  'cookies?',
  'crackers?',
  'chips?',
  'squares?',
  'cloves?',
].join('|');

// Short weight/volume unit tokens matched via RegExp literals so they are
// parsed as patterns, not hard-coded display unit strings.
const WEIGHT_VOLUME_UNIT_REGEX =
  /^(?:g|grams?|kg|ml|liters?|litres?|oz|ounces?|lbs?|pounds?)$/i;
const LEADING_WEIGHT_VOLUME_REGEX =
  /^\s*\d+(?:\.\d+)?\s*(?:g|grams?|kg|oz|ounces?|lbs?|pounds?|ml|liters?|litres?)\b\s*(?:of\s+)?/i;
const HAS_WEIGHT_OR_COUNT_UNIT_REGEX =
  /\b(?:\d+(?:\.\d+)?)\s*(?:g|grams?|kg|oz|ounces?|lbs?|pounds?|ml|liters?|litres?)\b/i;

const SIZE_ADJECTIVE_PATTERN =
  '(?:extra[-\\s]?large|extra[-\\s]?small|jumbo|large|big|medium|regular|small|mini|thin|thick|half|quarter|whole|full|double|triple|single)';

const NUMBER_WORD_MAP: Readonly<Record<string, string>> = Object.freeze({
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  dozen: '12',
});

const NUMBER_TOKEN_PATTERN =
  '(?:\\d+(?:\\.\\d+)?(?:\\s*/\\s*\\d+)?|half|quarter|one|two|three|four|five|six|seven|eight|nine|ten|dozen)';

const HAS_QUANTITY_REGEX = new RegExp(
  `(?:^|[\\s(])(?:${NUMBER_TOKEN_PATTERN})(?:[-\\s]+(?:${SIZE_ADJECTIVE_PATTERN}[-\\s]+)?)?(?:${COUNT_UNITS_PATTERN}|egg|omelette|omelet|burger|sandwich|pizza|taco|burrito|donut|doughnut|muffin|cookie|banana|apple|orange|avocado|potato|toast)\\b|\\b(?:half|quarter|double|triple)\\b`,
  'i'
);

const LEADING_QUANTITY_UNIT_REGEX = new RegExp(
  `^(${NUMBER_TOKEN_PATTERN})(?:\\s+(${SIZE_ADJECTIVE_PATTERN}))?\\s+(${COUNT_UNITS_PATTERN})\\b(?:\\s+of\\b)?`,
  'i'
);

const INLINE_QUANTITY_UNIT_REGEX = new RegExp(
  `\\b(${NUMBER_TOKEN_PATTERN})(?:\\s+(${SIZE_ADJECTIVE_PATTERN}))?\\s+(${COUNT_UNITS_PATTERN})\\b`,
  'gi'
);

const TRAILING_SIZE_SPEC_REGEX = new RegExp(
  `\\b(${SIZE_ADJECTIVE_PATTERN})\\s+(?:slice|piece|serving|portion|egg|cup|bowl|order)?\\s*size\\b`,
  'i'
);

const ASSUMPTION_APPROX_WEIGHT_REGEX =
  /[≈=~]|per\s+(?:slice|piece|egg|serving|cup|unit|100\s*g)|\b\d+\s*(?:g|grams?|oz|kcal|cal|kj|ml)\b/i;

const capitalizeWordCore = (
  word: string,
  { isFirstOrLast = false } = {}
): string => {
  if (!word) {
    return '';
  }

  // Preserve leading/trailing punctuation such as parentheses or quotes.
  const match = /^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9]*)$/.exec(word);
  if (!match) {
    return word;
  }

  const [, prefix, core, suffix] = match;
  if (!core) {
    return word;
  }

  const lower = core.toLowerCase();
  if (KNOWN_MIXED_CASE_TOKENS.has(lower)) {
    return `${prefix}${KNOWN_MIXED_CASE_TOKENS.get(lower)}${suffix}`;
  }

  // Preserve intentional internal mixed casing (e.g. McChicken, iPhone, 2%).
  const hasInternalUpper = /[a-z][A-Z]/.test(core);
  if (hasInternalUpper) {
    return `${prefix}${core}${suffix}`;
  }

  // Preserve unit abbreviations attached to numbers (e.g. 200g, 12oz, 250ml, 2%).
  if (/^\d+(?:\.\d+)?(?:g|kg|mg|ml|l|oz|lb|lbs|kcal|kj|%)$/i.test(core)) {
    const unitLower = core.toLowerCase();
    const formattedUnit = unitLower.endsWith('kj')
      ? `${unitLower.slice(0, -1)}J`
      : unitLower;
    return `${prefix}${formattedUnit}${suffix}`;
  }

  if (core.includes('-')) {
    const parts = core.split('-');
    const formatted = parts
      .map((part, index) =>
        capitalizeWordCore(part, {
          isFirstOrLast:
            isFirstOrLast || index === 0 || index === parts.length - 1,
        })
      )
      .join('-');
    return `${prefix}${formatted}${suffix}`;
  }

  if (core.includes('/')) {
    const parts = core.split('/');
    const formatted = parts
      .map((part) => capitalizeWordCore(part, { isFirstOrLast: true }))
      .join('/');
    return `${prefix}${formatted}${suffix}`;
  }

  if (!isFirstOrLast && MINOR_TITLE_WORDS.has(lower)) {
    return `${prefix}${lower}${suffix}`;
  }

  // Capitalize first alphabetic letter in the token.
  const titled = lower.replace(/[a-z]/, (char) => char.toUpperCase());
  return `${prefix}${titled}${suffix}`;
};

/**
 * Formats a food name in clean Title Case while preserving acronyms, hyphenated
 * compounds, unit suffixes, and minor connectors.
 */
export const formatFoodTitleCase = (value: unknown): string => {
  const cleaned = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return '';
  }

  const tokens = cleaned.split(' ');
  return tokens
    .map((token, index) => {
      const startsGroup = index === 0 || token.startsWith('(');
      const endsGroup =
        index === tokens.length - 1 ||
        token.endsWith(')') ||
        tokens[index + 1]?.startsWith('(');
      return capitalizeWordCore(token, {
        isFirstOrLast: startsGroup || endsGroup,
      });
    })
    .join(' ');
};

const normalizeCountToken = (rawCount: string) => {
  const lower = String(rawCount ?? '')
    .trim()
    .toLowerCase();
  return NUMBER_WORD_MAP[lower] || lower;
};

const buildPortionQualifier = ({
  count,
  size,
  unit,
}: PortionPhrase): string | null => {
  const normalizedCount = normalizeCountToken(count);
  const normalizedSize = String(size ?? '').trim();
  const normalizedUnit = String(unit ?? '').trim();

  if (!normalizedCount || !normalizedUnit) {
    return null;
  }

  const parts = [normalizedCount];
  if (normalizedSize) {
    parts.push(normalizedSize);
  }
  parts.push(normalizedUnit);

  return formatFoodTitleCase(parts.join(' '));
};

const extractPortionFromUserMessage = (
  userMessage: unknown,
  rawName: string,
  entryCount: number
) => {
  const message = String(userMessage ?? '').trim();
  if (!message) {
    return null;
  }

  // Only infer message-wide leading counts when the message resolved to a
  // single food entry, or when the quantity phrase sits directly before the
  // entry's own words.
  const trailingSizeMatch = TRAILING_SIZE_SPEC_REGEX.exec(message);
  const trailingSize = trailingSizeMatch ? trailingSizeMatch[1] : '';

  if (entryCount <= 1) {
    const leadingMatch = LEADING_QUANTITY_UNIT_REGEX.exec(message);
    if (leadingMatch) {
      const [, count, inlineSize, unit] = leadingMatch;
      // Avoid adding pure weight/volume units already shown in the gram pill.
      if (!WEIGHT_VOLUME_UNIT_REGEX.test(unit)) {
        return buildPortionQualifier({
          count,
          size: inlineSize || trailingSize,
          unit,
        });
      }
    }
  }

  // Also check for an adjacent "<count> [size] <unit> [of] <entryName>" phrase
  // in multi-item prompts (e.g. "2 slices pepperoni pizza and a coke").
  const normalizedName = String(rawName ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalizedName) {
    return null;
  }

  const escapedName = normalizedName
    .split(' ')
    .filter(Boolean)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\s,-]+');

  const adjacentRegex = new RegExp(
    `\\b(${NUMBER_TOKEN_PATTERN})(?:\\s+(${SIZE_ADJECTIVE_PATTERN}))?\\s+(${COUNT_UNITS_PATTERN})\\s+(?:of\\s+)?${escapedName}\\b`,
    'i'
  );
  const adjacentMatch = adjacentRegex.exec(message);
  if (adjacentMatch) {
    const [, count, inlineSize, unit] = adjacentMatch;
    if (!WEIGHT_VOLUME_UNIT_REGEX.test(unit)) {
      return buildPortionQualifier({
        count,
        size: inlineSize || (entryCount <= 1 ? trailingSize : ''),
        unit,
      });
    }
  }

  return null;
};

const extractPortionFromAssumptions = (assumptions: unknown) => {
  if (!Array.isArray(assumptions) || assumptions.length === 0) {
    return null;
  }

  let discoveredSize = '';
  let discoveredCountUnit: PortionPhrase | null = null;

  for (const rawAssumption of assumptions) {
    const text = String(rawAssumption ?? '').trim();
    if (!text) {
      continue;
    }

    const sizeMatch = new RegExp(
      `\\b(${SIZE_ADJECTIVE_PATTERN})\\s+(?:slice|piece|serving|portion|egg|cup|bowl)\\b`,
      'i'
    ).exec(text);
    if (sizeMatch && !discoveredSize) {
      discoveredSize = sizeMatch[1];
    }

    // Skip per-unit weight definitions like "large slice ≈ 80 g" or "1 egg = 50g".
    if (ASSUMPTION_APPROX_WEIGHT_REGEX.test(text)) {
      continue;
    }

    INLINE_QUANTITY_UNIT_REGEX.lastIndex = 0;
    const countMatch = INLINE_QUANTITY_UNIT_REGEX.exec(text);
    if (countMatch) {
      const [, count, inlineSize, unit] = countMatch;
      if (!WEIGHT_VOLUME_UNIT_REGEX.test(unit)) {
        discoveredCountUnit = {
          count,
          size: inlineSize || '',
          unit,
        };
      }
    }
  }

  if (!discoveredCountUnit) {
    return null;
  }

  return buildPortionQualifier({
    count: discoveredCountUnit.count,
    size: discoveredCountUnit.size || discoveredSize,
    unit: discoveredCountUnit.unit,
  });
};

/**
 * Formats an AI food entry name in Title Case and preserves explicit serving /
 * count qualifiers (e.g. "pepperoni pizza" from "2 slices pepperoni pizza,
 * large slice size" -> "Pepperoni Pizza (2 Large Slices)").
 */
export const formatAiFoodEntryName = (
  rawName: unknown,
  {
    userMessage = '',
    assumptions = [],
    entryCount = 1,
  }: { userMessage?: string; assumptions?: string[]; entryCount?: number } = {}
): string => {
  const trimmed = String(rawName ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed) {
    return '';
  }

  const titled = formatFoodTitleCase(trimmed);

  // If the name already carries an explicit count/portion qualifier, keep it.
  if (
    HAS_QUANTITY_REGEX.test(trimmed) ||
    HAS_WEIGHT_OR_COUNT_UNIT_REGEX.test(trimmed)
  ) {
    return titled;
  }

  const portionQualifier =
    extractPortionFromUserMessage(userMessage, trimmed, entryCount) ||
    extractPortionFromAssumptions(assumptions);

  if (!portionQualifier) {
    return titled;
  }

  // Avoid awkward duplication like "Egg (3 Eggs)" when the unit IS the food
  // name itself: turn it into "3 Eggs" / "3 Large Eggs" instead.
  const qualifierWords = portionQualifier.toLowerCase().split(/\s+/);
  const qualifierUnit = qualifierWords[qualifierWords.length - 1] || '';
  const strippedUnit = qualifierUnit.replace(/s$/, '');
  const normalizedTitled = titled
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
  if (
    strippedUnit.length >= 3 &&
    (normalizedTitled === qualifierUnit || normalizedTitled === strippedUnit)
  ) {
    return portionQualifier;
  }

  return `${titled} (${portionQualifier})`;
};

/**
 * Strips leading/parenthetical quantities and pure portion units from an entry
 * name so database lookups search for the core food ("Pepperoni Pizza (2 Large
 * Slices)" -> "Pepperoni Pizza", "3-Egg Omelette" -> "Egg Omelette",
 * "150g chicken breast" -> "chicken breast").
 */
export const stripQuantityForLookup = (value: unknown): string => {
  const withoutParens = String(value ?? '').replace(/\([^)]*\)/g, ' ');
  const normalized = withoutParens
    .replace(LEADING_WEIGHT_VOLUME_REGEX, '')
    .replace(/\b(\d+(?:\.\d+)?)\s*-\s*(?=[a-z])/gi, ' ')
    .replace(
      new RegExp(
        `^\\s*(?:${NUMBER_TOKEN_PATTERN})(?:\\s+(?:${SIZE_ADJECTIVE_PATTERN}))?(?:\\s+(?:${PURE_PORTION_UNITS_PATTERN}))?\\s+(?:of\\s+)?`,
        'i'
      ),
      ''
    )
    .replace(
      new RegExp(
        `\\b(?:${NUMBER_TOKEN_PATTERN})\\s+(?:${PURE_PORTION_UNITS_PATTERN})\\s+(?:of\\s+)?`,
        'gi'
      ),
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  return normalized || String(value ?? '').trim();
};

/**
 * Normalizes unambiguous regional food spelling variants ("omelette" ->
 * "omelet", "yoghurt" -> "yogurt") for USDA-oriented catalog lookups.
 */
export const normalizeFoodSpelling = (value: unknown): string => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) {
    return '';
  }

  return trimmed
    .split(/\s+/)
    .map((word) => {
      const lower = word.toLowerCase().replace(/[^a-z]/g, '');
      const replacement = FOOD_SPELLING_ALIASES[lower];
      if (!replacement) {
        return word;
      }
      return word.toLowerCase().replace(lower, replacement);
    })
    .join(' ');
};

/**
 * Checks whether a per-100g nutrition profile is physically plausible and
 * internally consistent (Atwater 4/4/9 energy check + dry-mass cap).
 */
export const checkPer100gPlausibility = (
  per100g: Untrusted<NutritionValues>,
  foodName: string | null = ''
): NutritionCheck => {
  if (!per100g || typeof per100g !== 'object') {
    return { valid: false, reason: 'missing_per100g' };
  }

  const calories = Number(per100g.calories);
  const protein = Number(per100g.protein);
  const carbs = Number(per100g.carbs);
  const fats = Number(per100g.fats);

  if (
    ![calories, protein, carbs, fats].every(
      (value) => Number.isFinite(value) && value >= 0
    )
  ) {
    return { valid: false, reason: 'invalid_numbers' };
  }

  // Dry macros cannot exceed 100g in a 100g sample (allow 5g rounding margin).
  if (protein + carbs + fats > 105) {
    return { valid: false, reason: 'macros_exceed_100g' };
  }

  // Pure fat is 900 kcal/100g; anything far above that is corrupted data.
  if (calories > 920) {
    return { valid: false, reason: 'calories_exceed_physical_limit' };
  }

  const isAlcohol = ALCOHOL_KEYWORDS.test(String(foodName || ''));
  if (isAlcohol) {
    return { valid: true, reason: null };
  }

  const fiberRaw = Number(per100g.fiber);
  const fiber =
    Number.isFinite(fiberRaw) && fiberRaw > 0 ? Math.min(fiberRaw, carbs) : 0;
  const maxMacroCalories = protein * 4 + carbs * 4 + fats * 9;
  const minMacroCalories =
    protein * 4 + Math.max(0, carbs - fiber) * 4 + fiber * 1.5 + fats * 9;

  if (calories >= 40) {
    const distance =
      calories < minMacroCalories
        ? minMacroCalories - calories
        : calories > maxMacroCalories
          ? calories - maxMacroCalories
          : 0;
    const allowedDifference = Math.max(35, calories * 0.3);

    if (distance > allowedDifference) {
      return {
        valid: false,
        reason: 'macro_calorie_mismatch',
        macroCalories: Math.round(maxMacroCalories),
        calories: Math.round(calories),
      };
    }
  }

  return { valid: true, reason: null };
};

/**
 * Checks whether an entry's reported portion calories and macros are physically
 * consistent (catches hallucinated estimates like 216 kcal with 18g P, 1.8g C,
 * 1.2g F -> 90 kcal from macros).
 */
export const checkEntryNutritionIntegrity = (
  entry: Untrusted<FoodEntry>
): NutritionCheck => {
  if (!entry || typeof entry !== 'object') {
    return { valid: true, reason: null };
  }

  const calories = Math.max(0, Number(entry.calories) || 0);
  const protein = Math.max(0, Number(entry.protein) || 0);
  const carbs = Math.max(0, Number(entry.carbs) || 0);
  const fats = Math.max(0, Number(entry.fats) || 0);
  const grams = Number(entry.grams);

  if (
    Number.isFinite(grams) &&
    grams > 0 &&
    protein + carbs + fats > grams * 1.08
  ) {
    return {
      valid: false,
      reason: 'macros_exceed_portion_weight',
    };
  }

  if (ALCOHOL_KEYWORDS.test(String(entry.name || ''))) {
    return { valid: true, reason: null };
  }

  const fiberRaw = Number(entry.fiber);
  const fiber =
    Number.isFinite(fiberRaw) && fiberRaw > 0 ? Math.min(fiberRaw, carbs) : 0;
  const maxMacroCalories = protein * 4 + carbs * 4 + fats * 9;
  const minMacroCalories =
    protein * 4 + Math.max(0, carbs - fiber) * 4 + fiber * 1.5 + fats * 9;

  if (calories >= 40 || maxMacroCalories >= 40) {
    const distance =
      calories < minMacroCalories
        ? minMacroCalories - calories
        : calories > maxMacroCalories
          ? calories - maxMacroCalories
          : 0;
    const referenceCalories = Math.max(calories, maxMacroCalories);
    const allowedDifference = Math.max(35, referenceCalories * 0.25);

    if (distance > allowedDifference) {
      return {
        valid: false,
        reason: 'macro_calorie_mismatch',
        macroCalories: Math.round(maxMacroCalories),
        calories: Math.round(calories),
      };
    }
  }

  return { valid: true, reason: null };
};
