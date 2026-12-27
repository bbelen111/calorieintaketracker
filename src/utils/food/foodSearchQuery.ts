import { FOOD_SPELLING_ALIASES } from './aiEntryNormalization.ts';

interface SearchToken {
  token: string;
  stem: string;
}

/** One or two adjacent words that must match together. */
interface QueryUnit {
  raw: string;
  parts: SearchToken[];
  joined: SearchToken | null;
}

export interface ParsedSearchQuery {
  normalized: string;
  tokens: string[];
  stems: string[];
  uniqueStems: string[];
  rawTokenSet: Set<string>;
  stemSet: Set<string>;
  expandedStemSet: Set<string>;
  units: QueryUnit[];
  hasWith: boolean;
  hasBaby: boolean;
  hasIngredient: boolean;
  hasMeatless: boolean;
  hasEggPart: boolean;
}

interface FieldIndex {
  normalized: string;
  tokens: string[];
  stems: string[];
  tokenSet: Set<string>;
  stemSet: Set<string>;
}

/** The text of a food that a search looks at. */
export interface SearchableFood {
  name?: string | null;
  brand?: string | null;
  category?: string | null;
  subcategory?: string | null;
  tags?: string[] | null;
}

export type SearchQuery = string | ParsedSearchQuery | null;

// Unambiguous spelling equivalents beyond the AI normalizer's set.
const EXTRA_SPELLING_ALIASES = Object.freeze({
  fibre: 'fiber',
  fibres: 'fiber',
  flavour: 'flavor',
  flavours: 'flavor',
  colour: 'color',
  colours: 'color',
});

export const SEARCH_SPELLING_ALIASES: Readonly<Record<string, string>> =
  Object.freeze({
    ...FOOD_SPELLING_ALIASES,
    ...EXTRA_SPELLING_ALIASES,
  });

// Bidirectional compound-word equivalents common in USDA + grocery catalogs
// ("Yogurt, Greek, plain, lowfat" vs user typing "low fat greek yogurt").
const COMPOUND_SPLIT_TO_JOINED: Readonly<Record<string, string>> =
  Object.freeze({
    'low fat': 'lowfat',
    'non fat': 'nonfat',
    'fat free': 'fatfree',
    'soy milk': 'soymilk',
    'oat milk': 'oatmilk',
    'almond milk': 'almondmilk',
    'oat meal': 'oatmeal',
    'butter milk': 'buttermilk',
    'whole wheat': 'wholewheat',
    'whole grain': 'wholegrain',
    'egg white': 'eggwhite',
    'flat bread': 'flatbread',
    'corn bread': 'cornbread',
    'short bread': 'shortbread',
    'sour dough': 'sourdough',
    'chick pea': 'chickpea',
    'black berry': 'blackberry',
    'blue berry': 'blueberry',
    'straw berry': 'strawberry',
    'cran berry': 'cranberry',
    'rasp berry': 'raspberry',
    'water melon': 'watermelon',
    'pine apple': 'pineapple',
    'grape fruit': 'grapefruit',
    'pea nut': 'peanut',
    'sun flower': 'sunflower',
    'sea food': 'seafood',
    'meat ball': 'meatball',
    'meat loaf': 'meatloaf',
    'hot dog': 'hotdog',
    'pan cake': 'pancake',
    'cup cake': 'cupcake',
    'cheese cake': 'cheesecake',
    'ice cream': 'icecream',
  });

const COMPOUND_JOINED_TO_SPLIT: Readonly<Record<string, string[]>> =
  Object.freeze(
    Object.fromEntries(
      Object.entries(COMPOUND_SPLIT_TO_JOINED).map(([split, joined]) => [
        joined,
        split.split(' '),
      ])
    )
  );

// USDA umbrella category prefixes that precede the actual primary food noun
// (e.g. "Fish, salmon, raw", "Fish, tuna, canned", "Cereals, oats, ...").
const USDA_UMBRELLA_PREFIXES = new Set([
  'fish',
  'cereal',
  'beverage',
  'nut',
  'seed',
  'vegetable',
  'fruit',
  'legume',
  'poultry',
  'game meat',
  'fast food',
  'baked product',
]);

// Plain staple preparations rewarded over specialty dishes when tying.
const STAPLE_PRIMARY_TERMS = [
  'raw',
  'fresh',
  'cooked',
  'plain',
  'whole',
  'unprepared',
  'baked',
  'boiled',
  'grilled',
  'roasted',
  'steamed',
  'broiled',
  'poached',
  'low fat',
  'lowfat',
  'nonfat',
  'fat free',
  'reduced fat',
  'skim',
  'lean',
];

const SPECIALTY_PROCESSED_CHECKS = [
  { needle: 'candied', allowTokens: ['candied', 'candy'] },
  { needle: 'stuffed', allowTokens: ['stuffed'] },
  { needle: 'pickled', allowTokens: ['pickled', 'pickle'] },
  { needle: 'deviled', allowTokens: ['deviled'] },
  { needle: 'creamed', allowTokens: ['creamed', 'cream'] },
  { needle: 'benedict', allowTokens: ['benedict'] },
  { needle: 'dried', allowTokens: ['dried', 'dry', 'dehydrated'] },
  { needle: ', dry,', allowTokens: ['dry', 'dried', 'powder'] },
  { needle: 'dehydrated', allowTokens: ['dehydrated', 'dried', 'dry'] },
  { needle: 'powder', allowTokens: ['powder', 'protein', 'whey', 'casein'] },
  { needle: 'frozen mixture', allowTokens: ['frozen', 'mixture'] },
  { needle: 'evaporated', allowTokens: ['evaporated'] },
  { needle: 'condensed', allowTokens: ['condensed'] },
  { needle: 'reconstituted', allowTokens: ['reconstituted'] },
  { needle: 'dry mix', allowTokens: ['mix', 'dry'] },
];

export const normalizeSearchText = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const tokenizeSearchText = (value: unknown): string[] => {
  const normalized = normalizeSearchText(value);
  return normalized ? normalized.split(' ') : [];
};

/**
 * Light symmetric stemmer for food-search matching.
 *
 * Collapses US/UK spelling aliases and common English plural endings so both
 * sides of a comparison ("egg whites" vs "Egg, white, raw, fresh",
 * "strawberry" vs "Strawberries, raw", "cookies" vs "Cookie") normalize to
 * the same stem without distorting short or non-plural words ("bass", "swiss",
 * "hummus", "asparagus").
 */
export const stemSearchToken = (rawToken: unknown): string => {
  const lower = String(rawToken ?? '')
    .trim()
    .toLowerCase();
  if (!lower) {
    return '';
  }

  const aliased = SEARCH_SPELLING_ALIASES[lower] || lower;
  if (aliased.length <= 3) {
    return aliased;
  }

  let stemmed = aliased;
  if (/[^aeiou]ies$/.test(stemmed) && stemmed.length > 4) {
    stemmed = `${stemmed.slice(0, -3)}i`;
  } else if (/[^aeiou]ie$/.test(stemmed) && stemmed.length > 4) {
    stemmed = `${stemmed.slice(0, -2)}i`;
  } else if (/[^aeiou]y$/.test(stemmed) && stemmed.length > 4) {
    stemmed = `${stemmed.slice(0, -1)}i`;
  } else if (/oes$/.test(stemmed) && stemmed.length > 4) {
    stemmed = stemmed.slice(0, -2);
  } else if (/(ches|shes|sses|xes|zes)$/.test(stemmed) && stemmed.length > 5) {
    stemmed = stemmed.slice(0, -2);
  } else if (/[^sui]s$/.test(stemmed)) {
    stemmed = stemmed.slice(0, -1);
  }

  return SEARCH_SPELLING_ALIASES[stemmed] || stemmed;
};

/**
 * Produce the SQLite `LIKE` search roots for a single normalized token so
 * broad candidate retrieval catches singular/plural and US/UK spelling pairs
 * (e.g. "strawberry" -> ["strawberry", "strawberr"], "eggs" -> ["eggs", "egg"],
 * "yoghurt" -> ["yoghurt", "yogurt"]).
 */
export const getSqliteTokenRoots = (rawToken: unknown): string[] => {
  const lower = String(rawToken ?? '')
    .trim()
    .toLowerCase();
  if (!lower) {
    return [];
  }

  const roots = new Set([lower]);
  const aliased = SEARCH_SPELLING_ALIASES[lower] || lower;
  roots.add(aliased);

  if (aliased.length > 4 && /[^aeiou](?:ies|ie|y)$/.test(aliased)) {
    const base = aliased.replace(/(?:ies|ie|y)$/, '');
    if (base.length >= 3) {
      roots.add(base);
    }
  } else {
    const stemmed = stemSearchToken(aliased);
    if (stemmed && stemmed.length >= 3) {
      roots.add(stemmed);
    }
  }

  return Array.from(roots);
};

/**
 * Build compound-aware query units from a raw query string.
 * Adjacent tokens that form a known culinary compound (e.g. ["low", "fat"])
 * are grouped into a single unit that matches EITHER both split tokens OR the
 * joined form ("lowfat"); single joined tokens ("lowfat") likewise match their
 * split form ("low" + "fat").
 */
export const parseSearchQuery = (query: unknown): ParsedSearchQuery | null => {
  const normalized = normalizeSearchText(query);
  if (!normalized) {
    return null;
  }

  const tokens = normalized.split(' ');
  const stems = tokens.map(stemSearchToken);
  const units: QueryUnit[] = [];

  for (let index = 0; index < tokens.length; index += 1) {
    const currentToken = tokens[index];
    const currentStem = stems[index];

    if (index + 1 < tokens.length) {
      const nextToken = tokens[index + 1];
      const nextStem = stems[index + 1];
      const pairRaw = `${currentToken} ${nextToken}`;
      const pairStem = `${currentStem} ${nextStem}`;
      const joined =
        COMPOUND_SPLIT_TO_JOINED[pairRaw] || COMPOUND_SPLIT_TO_JOINED[pairStem];

      if (joined) {
        const joinedStem = stemSearchToken(joined);
        units.push({
          raw: pairRaw,
          parts: [
            { token: currentToken, stem: currentStem },
            { token: nextToken, stem: nextStem },
          ],
          joined: { token: joined, stem: joinedStem },
        });
        index += 1;
        continue;
      }
    }

    const splitPair =
      COMPOUND_JOINED_TO_SPLIT[currentToken] ||
      COMPOUND_JOINED_TO_SPLIT[currentStem];

    if (splitPair) {
      units.push({
        raw: currentToken,
        parts: splitPair.map((part) => ({
          token: part,
          stem: stemSearchToken(part),
        })),
        joined: { token: currentToken, stem: currentStem },
      });
      continue;
    }

    units.push({
      raw: currentToken,
      parts: [{ token: currentToken, stem: currentStem }],
      joined: null,
    });
  }

  const rawTokenSet = new Set(tokens);
  const stemSet = new Set(stems);
  // Add compound joined/split stems so segment-equality checks treat
  // "low fat" and "lowfat" identically.
  const expandedStemSet = new Set(stems);
  units.forEach((unit) => {
    if (unit.joined) {
      expandedStemSet.add(unit.joined.stem);
    }
    unit.parts.forEach((part) => expandedStemSet.add(part.stem));
  });

  return {
    normalized,
    tokens,
    stems,
    uniqueStems: Array.from(stemSet),
    rawTokenSet,
    stemSet,
    expandedStemSet,
    units,
    hasWith: rawTokenSet.has('with'),
    hasBaby:
      rawTokenSet.has('baby') ||
      rawTokenSet.has('toddler') ||
      rawTokenSet.has('infant'),
    hasIngredient:
      rawTokenSet.has('ingredient') || rawTokenSet.has('ingredients'),
    hasMeatless:
      rawTokenSet.has('meatless') ||
      rawTokenSet.has('imitation') ||
      rawTokenSet.has('substitute') ||
      rawTokenSet.has('vegan') ||
      rawTokenSet.has('vegetarian') ||
      rawTokenSet.has('plant'),
    hasEggPart:
      stemSet.has('yolk') || stemSet.has('white') || stemSet.has('eggwhite'),
  };
};

// Match quality codes: 2 = whole-word (exact or stem), 1 = word-prefix, 0 = none
const matchSingleTokenAgainstField = (part: SearchToken, field: FieldIndex) => {
  if (field.stemSet.has(part.stem) || field.tokenSet.has(part.token)) {
    return 2;
  }

  for (let i = 0; i < field.tokens.length; i += 1) {
    const candidateToken = field.tokens[i];
    const candidateStem = field.stems[i];
    if (
      candidateToken.startsWith(part.token) ||
      candidateStem.startsWith(part.stem)
    ) {
      return 1;
    }
  }

  return 0;
};

const matchUnitAgainstField = (unit: QueryUnit, field: FieldIndex) => {
  if (field.tokens.length === 0) {
    return 0;
  }

  let best = 0;

  if (unit.joined) {
    best = Math.max(best, matchSingleTokenAgainstField(unit.joined, field));
  }

  let partsMin = 2;
  for (let i = 0; i < unit.parts.length; i += 1) {
    const matchLevel = matchSingleTokenAgainstField(unit.parts[i], field);
    if (matchLevel === 0) {
      partsMin = 0;
      break;
    }
    if (matchLevel < partsMin) {
      partsMin = matchLevel;
    }
  }

  return Math.max(best, partsMin);
};

const buildFieldIndex = (rawText: unknown): FieldIndex => {
  const normalized = normalizeSearchText(rawText);
  const tokens = normalized ? normalized.split(' ') : [];
  const stems = tokens.map(stemSearchToken);
  return {
    normalized,
    tokens,
    stems,
    tokenSet: new Set(tokens),
    stemSet: new Set(stems),
  };
};

const evaluateUnitsAgainstField = (
  parsedQuery: ParsedSearchQuery,
  field: FieldIndex
) => {
  let allMatched = true;
  let allWholeWord = true;

  for (let i = 0; i < parsedQuery.units.length; i += 1) {
    const level = matchUnitAgainstField(parsedQuery.units[i], field);
    if (level === 0) {
      allMatched = false;
      allWholeWord = false;
      break;
    }
    if (level < 2) {
      allWholeWord = false;
    }
  }

  return { allMatched, allWholeWord };
};

const extractTagsText = (food: SearchableFood | null | undefined) =>
  Array.isArray(food?.tags)
    ? food.tags.map((tag) => String(tag ?? '').trim()).join(' ')
    : '';

const isSingleTokenSubstringMatch = (
  parsedQuery: ParsedSearchQuery,
  normalizedText: string
) => {
  if (!normalizedText || parsedQuery.tokens.length !== 1) {
    return false;
  }
  const token = parsedQuery.tokens[0];
  const stem = parsedQuery.stems[0];
  return (
    normalizedText.includes(token) ||
    (stem !== token && normalizedText.includes(stem))
  );
};

/**
 * Determine whether a food row matches a user search query.
 *
 * Supports multi-word order-independent matching ("ground beef" ->
 * "Beef, ground, 80% lean meat / 20% fat, raw"), punctuation-split ratios
 * ("93/7 ground beef"), plural/singular pairs ("egg whites" -> "Egg, white"),
 * US/UK spelling aliases ("yoghurt" -> "Yogurt"), and culinary compound words
 * ("low fat greek yogurt" -> "Yogurt, Greek, plain, lowfat"), across name,
 * brand, category, subcategory, and tags.
 */
export const matchesFoodSearchQuery = (
  query: SearchQuery,
  food: SearchableFood | null | undefined
): boolean => {
  const parsedQuery =
    typeof query === 'string' ? parseSearchQuery(query) : query;
  if (!parsedQuery) {
    return true;
  }

  const combinedText = [
    food?.name,
    food?.brand,
    food?.category,
    food?.subcategory,
    extractTagsText(food),
  ]
    .filter(Boolean)
    .join(' ');

  if (!combinedText) {
    return false;
  }

  const combinedField = buildFieldIndex(combinedText);
  if (
    parsedQuery.tokens.length === 1
      ? combinedField.normalized.includes(parsedQuery.normalized)
      : ` ${combinedField.normalized} `.includes(` ${parsedQuery.normalized} `)
  ) {
    return true;
  }

  const { allMatched } = evaluateUnitsAgainstField(parsedQuery, combinedField);
  if (allMatched) {
    return true;
  }

  return isSingleTokenSubstringMatch(parsedQuery, combinedField.normalized);
};

// Check whether every stem in a segment belongs to the query's stem set.
const isSegmentFullyCoveredByQuery = (
  segmentStems: string[],
  parsedQuery: ParsedSearchQuery
) =>
  segmentStems.length > 0 &&
  segmentStems.every((stem) => parsedQuery.expandedStemSet.has(stem));

// Check whether a sequence of segments covers every query unit (as whole words)
// with zero unmatched extra words inside those segments.
const coversAllQueryUnitsCleanly = (
  segmentList: FieldIndex[],
  parsedQuery: ParsedSearchQuery
) => {
  const combinedTokens: string[] = [];
  const combinedStems: string[] = [];

  for (let i = 0; i < segmentList.length; i += 1) {
    const seg = segmentList[i];
    if (!isSegmentFullyCoveredByQuery(seg.stems, parsedQuery)) {
      return false;
    }
    combinedTokens.push(...seg.tokens);
    combinedStems.push(...seg.stems);
  }

  const sliceField = {
    normalized: combinedTokens.join(' '),
    tokens: combinedTokens,
    stems: combinedStems,
    tokenSet: new Set(combinedTokens),
    stemSet: new Set(combinedStems),
  };

  return evaluateUnitsAgainstField(parsedQuery, sliceField).allWholeWord;
};

const isUmbrellaSegment = (seg: FieldIndex, parsedQuery: ParsedSearchQuery) => {
  if (!seg || seg.stems.length === 0) {
    return false;
  }
  const key = seg.stems.join(' ');
  if (!USDA_UMBRELLA_PREFIXES.has(key)) {
    return false;
  }
  // If the user explicitly searched for the umbrella word ("fish", "cereal",
  // "nuts"), do NOT treat it as an umbrella prefix to skip.
  return !seg.stems.every((stem) => parsedQuery.expandedStemSet.has(stem));
};

const computeNameAdjustments = (
  rawLowerName: string,
  nameSegments: FieldIndex[],
  parsedQuery: ParsedSearchQuery
) => {
  let delta = 0;

  if (
    !parsedQuery.hasIngredient &&
    (rawLowerName.includes('other than') ||
      rawLowerName.includes('as ingredient'))
  ) {
    delta -= 150;
  }

  if (
    !parsedQuery.hasBaby &&
    (rawLowerName.includes('baby toddler') ||
      rawLowerName.includes('babyfood') ||
      rawLowerName.includes('baby food'))
  ) {
    delta -= 150;
  }

  const hasWithClause =
    !parsedQuery.hasWith && ` ${rawLowerName} `.includes(' with ');
  if (hasWithClause) {
    delta -= 120;
  }

  if (
    !parsedQuery.hasMeatless &&
    (rawLowerName.includes('meatless') ||
      rawLowerName.includes('imitation') ||
      rawLowerName.includes('substitute'))
  ) {
    delta -= 220;
  }

  let hasSpecialtyPenalty = false;
  for (let i = 0; i < SPECIALTY_PROCESSED_CHECKS.length; i += 1) {
    const check = SPECIALTY_PROCESSED_CHECKS[i];
    if (!rawLowerName.includes(check.needle)) {
      continue;
    }
    const allowed = check.allowTokens.some(
      (tok) =>
        parsedQuery.rawTokenSet.has(tok) ||
        parsedQuery.stemSet.has(stemSearchToken(tok))
    );
    if (!allowed) {
      delta -= 40;
      hasSpecialtyPenalty = true;
      break;
    }
  }

  // When searching plain "egg" / "eggs" (without "yolk" or "white"), rank
  // whole eggs ahead of "Egg, yolk only" and "Egg, white only".
  const seg0 = nameSegments[0];
  if (
    seg0 &&
    seg0.stems.length === 1 &&
    seg0.stems[0] === 'egg' &&
    !parsedQuery.hasEggPart
  ) {
    if (rawLowerName.includes(', whole')) {
      delta += 30;
    } else if (
      rawLowerName.includes('yolk') ||
      rawLowerName.includes('white only')
    ) {
      delta -= 20;
    }
  }

  if (!hasWithClause && !hasSpecialtyPenalty) {
    const normalizedName = ` ${normalizeSearchText(rawLowerName)} `;
    const hasPrimaryStaple = STAPLE_PRIMARY_TERMS.some((term) =>
      normalizedName.includes(` ${term} `)
    );
    if (hasPrimaryStaple) {
      delta += 25;
    } else if (normalizedName.includes(' canned ')) {
      delta += 15;
    }
  }

  return delta;
};

/**
 * Score how relevant a food is to a typed search query.
 *
 * Ranking hierarchy (highest -> lowest):
 *   1000 : Exact normalized name match ("Rice", "Olive oil")
 *    960 : Exact stem-set match, any word order / commas ("Beef, ground" for "ground beef")
 *    880 : Primary comma-segment exact OR tight leading-segments match
 *          ("Beef, ground, 80% lean...", "Rice, brown, ...", "Sweet potato, raw")
 *    870 : Primary + second comma-segment both query tokens, remaining tokens later
 *          ("Beef, ground, 93% lean meat / 7% fat, raw" for "93/7 ground beef")
 *    840 : Primary segment fully covered by query tokens ("Egg, whole, boiled or poached")
 *    820 : USDA umbrella prefix + exact/leading food segment ("Fish, salmon, raw")
 *    700 : Forward whole-word phrase prefix ("Sweet potato tots", "Salmon salad")
 *    620 : Mid-word prefix at start of name ("Eggnog" for "egg")
 *    560 : Adjacent non-leading segments match all query words ("Beef, steak, sirloin")
 *    500 : Contiguous whole-word phrase inside name ("Wild rice mix", "Spanish rice with ground beef")
 *    460 : All query tokens matched whole-word anywhere in name
 *    340 : All query tokens matched in name (prefix-only on at least one token)
 *    250 : Mid-word substring in name ("Licorice" for "rice")
 *    180 : Cross-field match across name + brand ("chobani greek")
 *    140/100/80 : Brand match (exact / word-prefix / substring)
 *     60/30 : Subcategory match
 *     40/20 : Category match
 *     30/15 : Tag match
 */
export const scoreFoodSearchRelevance = (
  query: SearchQuery,
  food: SearchableFood | null | undefined,
  options: { preferBrandMatches?: boolean } = {}
): number => {
  const parsedQuery =
    typeof query === 'string' ? parseSearchQuery(query) : query;
  if (!parsedQuery) {
    return 0;
  }

  const preferBrandMatches = options?.preferBrandMatches === true;
  const rawName = String(food?.name ?? '').trim();
  const rawLowerName = rawName.toLowerCase();
  const nameField = buildFieldIndex(rawName);
  const brandField = buildFieldIndex(food?.brand);
  const categoryField = buildFieldIndex(food?.category);
  const subcategoryField = buildFieldIndex(food?.subcategory);
  const tagsField = buildFieldIndex(extractTagsText(food));

  if (
    !nameField.normalized &&
    !brandField.normalized &&
    !categoryField.normalized &&
    !subcategoryField.normalized &&
    !tagsField.normalized
  ) {
    return 0;
  }

  // Brand-intent shortcuts (used by AI lookup when explicit brand intent is set).
  if (preferBrandMatches && brandField.normalized) {
    if (brandField.normalized === parsedQuery.normalized) {
      return 820;
    }
  }

  const nameEval = evaluateUnitsAgainstField(parsedQuery, nameField);
  const nameSingleSubstring = isSingleTokenSubstringMatch(
    parsedQuery,
    nameField.normalized
  );

  if (nameEval.allMatched || nameSingleSubstring) {
    // Tier 1: Exact normalized name match.
    if (nameField.normalized === parsedQuery.normalized) {
      return 1000;
    }

    const rawSegments = rawName
      .split(',')
      .map((segment) => segment.trim())
      .filter(Boolean);
    const segments = rawSegments.map(buildFieldIndex);

    // Tier 1B: Exact stem-set match across entire name (zero extra words,
    // regardless of commas, word order, or singular/plural).
    if (
      nameEval.allWholeWord &&
      nameField.stems.length > 0 &&
      nameField.stems.every((stem) => parsedQuery.expandedStemSet.has(stem))
    ) {
      return 960;
    }

    let baseScore = 0;

    if (nameEval.allWholeWord && segments.length > 0) {
      const seg0 = segments[0];
      const seg1 = segments[1] || null;
      const seg0Covered = isSegmentFullyCoveredByQuery(seg0.stems, parsedQuery);

      // Tier 2A: First comma-segment alone cleanly matches the whole query
      // ("Rice, white", "Chicken breast, raw", "Sweet potato, raw, unprepared",
      // "Egg, whole, raw, fresh", "Black beans, from dried").
      if (coversAllQueryUnitsCleanly([seg0], parsedQuery)) {
        baseScore = 880;
      }
      // Tier 2B: Leading 2-3 comma segments cleanly match the whole query
      // ("Beef, ground, 80% lean...", "Rice, brown, ...", "Yogurt, Greek, ...",
      // "Cheese, cottage, low fat", "Chicken breast, cooked, roasted").
      else if (
        segments.length >= 2 &&
        (coversAllQueryUnitsCleanly(segments.slice(0, 2), parsedQuery) ||
          (segments.length >= 3 &&
            coversAllQueryUnitsCleanly(segments.slice(0, 3), parsedQuery)))
      ) {
        baseScore = 880;
      }
      // Tier 2C: First AND second comma-segments are both pure query tokens,
      // with extra query qualifiers in later segments
      // ("Beef, ground, 93% lean meat / 7% fat, raw" for "93/7 ground beef").
      else if (
        seg0Covered &&
        seg1 &&
        isSegmentFullyCoveredByQuery(seg1.stems, parsedQuery)
      ) {
        baseScore = 870;
      }
      // Tier 2D: Primary comma-segment is pure query token(s) and the rest of
      // the query matches whole words in later segments
      // ("Beef, grass-fed, ground, raw", "Egg, whole, boiled or poached").
      else if (seg0Covered) {
        baseScore = 840;
      }
      // Tier 2E: USDA umbrella category prefix followed by primary food noun
      // ("Fish, salmon, raw", "Fish, tuna, canned", "Cereals, oats, ...").
      else if (segments.length >= 2 && isUmbrellaSegment(seg0, parsedQuery)) {
        const afterUmbrella = segments.slice(1);
        if (
          coversAllQueryUnitsCleanly([afterUmbrella[0]], parsedQuery) ||
          (afterUmbrella.length >= 2 &&
            coversAllQueryUnitsCleanly(afterUmbrella.slice(0, 2), parsedQuery))
        ) {
          baseScore = 820;
        } else if (
          isSegmentFullyCoveredByQuery(afterUmbrella[0].stems, parsedQuery)
        ) {
          baseScore = 800;
        }
      }
    }

    // Tier 3: Forward phrase prefix (starts with query at word boundary).
    if (baseScore === 0) {
      if (
        nameField.normalized.startsWith(`${parsedQuery.normalized} `) ||
        (nameEval.allWholeWord &&
          nameField.stems.length >= parsedQuery.stems.length &&
          parsedQuery.stems.every((stem, idx) => nameField.stems[idx] === stem))
      ) {
        baseScore = 700;
      } else if (nameField.normalized.startsWith(parsedQuery.normalized)) {
        baseScore = 620;
      }
    }

    // Tier 4: All-tokens-in-name fallbacks.
    if (baseScore === 0 && nameEval.allWholeWord) {
      // Adjacent later comma-segments cleanly match all query words
      // (e.g. "Beef, steak, sirloin, lean only eaten" for "sirloin steak").
      let hasAdjacentSegmentMatch = false;
      for (let i = 1; i < segments.length; i += 1) {
        if (
          coversAllQueryUnitsCleanly(segments.slice(i, i + 2), parsedQuery) ||
          coversAllQueryUnitsCleanly([segments[i]], parsedQuery)
        ) {
          hasAdjacentSegmentMatch = true;
          break;
        }
      }

      if (hasAdjacentSegmentMatch) {
        baseScore = 560;
      } else if (
        ` ${nameField.normalized} `.includes(` ${parsedQuery.normalized} `)
      ) {
        baseScore = 500;
      } else {
        baseScore = 460;
      }
    }

    if (baseScore === 0 && nameEval.allMatched) {
      // Prefix-only match on at least one token (e.g. live typing "chick bre"
      // or "Eggplant, cooked, boiled..." for "boiled egg").
      if (nameField.normalized.startsWith(parsedQuery.normalized)) {
        baseScore = 620;
      } else {
        baseScore = 340;
      }
    }

    if (baseScore === 0 && nameSingleSubstring) {
      baseScore = 250;
    }

    if (baseScore > 0) {
      const adjustment = computeNameAdjustments(
        rawLowerName,
        segments,
        parsedQuery
      );
      return Math.max(10, baseScore + adjustment);
    }
  }

  // Non-name / cross-field matches (brand, subcategory, category, tags).
  if (brandField.normalized) {
    const namePlusBrand = buildFieldIndex(
      `${rawName} ${String(food?.brand ?? '')}`
    );
    const nbEval = evaluateUnitsAgainstField(parsedQuery, namePlusBrand);
    if (nbEval.allMatched) {
      if (preferBrandMatches) {
        return nbEval.allWholeWord ? 620 : 480;
      }
      if (brandField.normalized === parsedQuery.normalized) {
        return 140;
      }
      if (brandField.normalized.includes(parsedQuery.normalized)) {
        return 100;
      }
      // Cross-field (some tokens in brand, some in name, e.g. "chobani greek").
      return nbEval.allWholeWord ? 180 : 140;
    }

    if (
      brandField.normalized === parsedQuery.normalized ||
      isSingleTokenSubstringMatch(parsedQuery, brandField.normalized)
    ) {
      if (brandField.normalized === parsedQuery.normalized) {
        return preferBrandMatches ? 820 : 140;
      }
      return preferBrandMatches ? 300 : 80;
    }
  }

  if (subcategoryField.normalized) {
    if (subcategoryField.normalized === parsedQuery.normalized) {
      return 60;
    }
    if (
      evaluateUnitsAgainstField(parsedQuery, subcategoryField).allMatched ||
      isSingleTokenSubstringMatch(parsedQuery, subcategoryField.normalized)
    ) {
      return 30;
    }
  }

  if (categoryField.normalized) {
    if (categoryField.normalized === parsedQuery.normalized) {
      return 40;
    }
    if (
      evaluateUnitsAgainstField(parsedQuery, categoryField).allMatched ||
      isSingleTokenSubstringMatch(parsedQuery, categoryField.normalized)
    ) {
      return 20;
    }
  }

  if (tagsField.normalized) {
    if (tagsField.tokenSet.has(parsedQuery.normalized)) {
      return 30;
    }
    if (
      evaluateUnitsAgainstField(parsedQuery, tagsField).allMatched ||
      isSingleTokenSubstringMatch(parsedQuery, tagsField.normalized)
    ) {
      return 15;
    }
  }

  // Multi-field fallback (e.g. query spans name + category/tag).
  if (matchesFoodSearchQuery(parsedQuery, food)) {
    return 120;
  }

  return 0;
};
