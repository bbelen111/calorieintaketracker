import {
  resolveEntryGrams,
  scaleMacrosFromPer100g,
} from '../utils/food/portionNormalization.ts';
import {
  checkEntryNutritionIntegrity,
  checkPer100gPlausibility,
  FOOD_SPELLING_ALIASES,
  normalizeFoodSpelling,
  stripQuantityForLookup,
} from '../utils/food/aiEntryNormalization.ts';
import { RAG_GROUNDING_BATCH_MAX_NAMES, RAG_TIMING } from './ragBudget.ts';
import { FOOD_LOOKUP_ERROR_REASON_CODES } from './foodLookupReasons.ts';
import { getRagSourcePreferenceWeightsForCategory } from './ragTelemetry.ts';
import { isRecord, cloneJson } from '../utils/data/typedObject.ts';
import type {
  AiFoodEntry,
  AiLookupMeta,
  ConfidenceComponents,
  FoodLookupResult,
  GroundedBatch,
  GroundedEstimate,
  LookupCandidateFood,
  LookupConfidence,
  LookupDecision,
  LookupPer100g,
  MatchedFood,
  SourceWeights,
} from '../types/ai.ts';
import type { FoodItem, NutrientKey, OnlineFood } from '../types/food.ts';
import type { Untrusted } from '../types/primitives.ts';
import type { CatalogSearchOptions } from './foodCatalog.ts';

type SearchLocal = (
  options: CatalogSearchOptions
) => Promise<FoodItem[] | null | undefined>;
type SearchCloud = (
  query: string,
  options: { page?: number; pageSize?: number }
) => Promise<{ foods?: OnlineFood[] } | null | undefined>;
type SearchGrounded = (
  query: string,
  signal: AbortSignal | undefined,
  timeoutMs: number
) => Promise<GroundedEstimate | null>;
type SearchGroundedBatch = (
  queries: string[],
  signal: AbortSignal | undefined,
  timeoutMs: number
) => Promise<GroundedBatch | null>;

/** The searches a lookup calls; tests pass their own. */
export interface FoodSearchDependencies {
  searchLocal?: SearchLocal;
  searchCloud?: SearchCloud;
  getFoodsByIds?: (ids: string[]) => Promise<FoodItem[]>;
  searchGrounded?: SearchGrounded;
  searchGroundedBatch?: SearchGroundedBatch;
}

interface FoodSearchPage<Food> {
  results: Food[];
  source: string;
  sourcesTried: string[];
  fallbackUsed: boolean;
  errorsBySource: Record<string, string>;
  errorReasonsBySource: Record<string, string>;
}

export interface LocalFoodPage extends FoodSearchPage<FoodItem> {
  localRowsCount: number;
  localOffset: number;
  nextOffset: number;
  hasMoreLocal: boolean;
}

export interface LocalSearchOptions extends CatalogSearchOptions {
  /** Foods to put on the first page whatever the query is. */
  pinnedFoodIds?: string[];
  dependencies?: FoodSearchDependencies;
}

export interface OnlineSearchOptions {
  query?: string;
  onlinePage?: number;
  onlinePageSize?: number;
  dependencies?: FoodSearchDependencies;
}

/** What identifies the food an entry is about. */
interface EntryQuery {
  entryName?: string;
  lookupTerms?: string[];
  entryCategory?: string | null;
  preferBrandMatches?: boolean;
  sourcePreferenceWeights?: SourceWeights | null;
}

interface LookupOptions extends Omit<EntryQuery, 'preferBrandMatches'> {
  isOnline?: boolean;
  allowGroundingFallback?: boolean;
  localLimit?: number;
  onlinePageSize?: number;
}

export interface AiFoodLookupOptions extends LookupOptions {
  dependencies?: FoodSearchDependencies;
}

/** One food compared with one search term. */
interface Candidate {
  source: string;
  queryUsed: string;
  food: LookupCandidateFood;
  score: number;
  confidence: LookupConfidence;
  weightedScore: number;
  confidenceComponents: ConfidenceComponents;
  dataQuality: string;
  hasUsableData: boolean;
}

/** A match the user accepted earlier in this session. */
interface AcceptedLookup {
  usedSource: string;
  queryUsed: string;
  matchScore: number;
  matchConfidence: LookupConfidence;
  matchedFood: MatchedFood;
  queryTokens: string[];
  recordedAt: number;
}

interface AcceptedHistoryMatch {
  cacheKey: string;
  record: AcceptedLookup | null;
  candidate: Candidate;
}

/** An entry that no food source could answer, queued for one web search. */
export interface GroundingRequest {
  entryKey: string;
  entryName: string;
  groundingQuery: string;
  sourcesTried: string[];
  errorsBySource: Record<string, string>;
  errorReasonsBySource: Record<string, string>;
  sourcePreferenceWeights: SourceWeights | null;
}

/** What a failed request may carry. */
type LookupError = {
  message?: unknown;
  status?: unknown;
  details?: unknown;
  name?: unknown;
};

const readLookupError = (error: unknown): LookupError =>
  isRecord(error) ? error : {};

export const FOOD_SEARCH_SOURCE = Object.freeze({
  LOCAL: 'local',
  CLOUD: 'cloud',
  AI_WEB_SEARCH: 'ai_web_search',
});

export const FOOD_SEARCH_SOURCE_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    [FOOD_SEARCH_SOURCE.LOCAL]: 'Local',
    [FOOD_SEARCH_SOURCE.CLOUD]: 'Online database',
    [FOOD_SEARCH_SOURCE.AI_WEB_SEARCH]: 'Web',
  });

export const getFoodSearchSourceLabel = (source: string): string => {
  return FOOD_SEARCH_SOURCE_LABELS[source] || 'Unknown';
};

const ONLINE_QUERY_MIN_LENGTH = 2;
const AI_LOCAL_LIMIT = 25;
const AI_ONLINE_PAGE_SIZE = 20;
const AI_GROUNDED_LOOKUP_TIMEOUT_MS = RAG_TIMING.groundingLookupMs;
const AI_GROUNDED_BATCH_TIMEOUT_MS = RAG_TIMING.groundingBatchMs;
const AI_ENABLE_GROUNDING_FALLBACK = true;

const AI_SCORE_THRESHOLD = Object.freeze({
  high: 0.88,
  medium: 0.72,
  low: 0.55,
});

/**
 * Raw match score assigned to a grounded web estimate by its categorical
 * confidence. Shared by the single grounded lookup and the deferred batch so
 * the two paths cannot drift (the batch used to flat-score every estimate at
 * the low threshold regardless of the model's stated confidence).
 */
const GROUNDED_CONFIDENCE_SCORE_MAP: Readonly<Record<string, number>> =
  Object.freeze({
    high: 0.78,
    medium: 0.64,
    low: AI_SCORE_THRESHOLD.low,
  });

const resolveGroundedScoreFromConfidence = (confidence: unknown) => {
  const key = String(confidence || '').toLowerCase();
  return GROUNDED_CONFIDENCE_SCORE_MAP[key] || AI_SCORE_THRESHOLD.low;
};

const DEDUPE_NAME_ALIAS_MAP: Readonly<Record<string, string>> = Object.freeze({
  kanin: 'rice',
  sinangag: 'rice',
  'garlic fried rice': 'rice',
  'fried rice': 'rice',
});

/**
 * Light plural stemmer for token-overlap matching.
 *
 * Food names routinely differ only in plurality ("2 eggs" vs "Egg, whole",
 * "bananas" vs "Banana, raw"), and the match scorer gates the entire
 * local-accept/cloud-escalation decision on exact token equality. The rules
 * collapse the common English plural suffixes so both sides normalize to the
 * same token; anything unusual is left untouched (both sides normalize
 * identically, so unmatched words never regress).
 */
const stemPluralToken = (token: string) => {
  if (token.length <= 3) {
    return token;
  }

  if (/ies$/.test(token) && token.length > 4) {
    return `${token.slice(0, -3)}y`;
  }

  if (/oes$/.test(token) && token.length > 4) {
    return `${token.slice(0, -3)}o`;
  }

  if (/(ches|shes|sses|xes|zes)$/.test(token) && token.length > 5) {
    return token.slice(0, -2);
  }

  // Plain trailing "s", guarded against "ss"/"us"/"is" endings
  // (bass, asparagus, analysis keep their final s).
  if (/[^sui]s$/.test(token)) {
    return token.slice(0, -1);
  }

  return token;
};

const BRAND_INTENT_KEYWORDS = new Set(['brand', 'branded', 'official']);

// Hints are matched against stemmed tokens ("lays chips" tokenizes to
// "lay chip"), so the hint set is stored pre-stemmed to stay comparable.
const BRAND_INTENT_TOKEN_HINTS = new Set(
  [
    'coca',
    'cola',
    'pepsi',
    'heinz',
    'nestle',
    'oreo',
    'kellogg',
    'lays',
    'doritos',
    'pringles',
    'mcdonalds',
    'kfc',
    'starbucks',
    'monster',
    'redbull',
    'gatorade',
    'powerade',
    'snickers',
    'hershey',
  ].map(stemPluralToken)
);

const SOURCE_TRUST_MULTIPLIER: Readonly<Record<string, number>> = Object.freeze(
  {
    [FOOD_SEARCH_SOURCE.LOCAL]: 1,
    [FOOD_SEARCH_SOURCE.CLOUD]: 0.98,
    [FOOD_SEARCH_SOURCE.AI_WEB_SEARCH]: 0.75,
    estimate: 0.55,
  }
);

// Single canonical definition — foodLookupContext.ts imports this instead of
// keeping a drifting copy.
export const resolveSourceTrustMultiplier = (source: string): number => {
  return SOURCE_TRUST_MULTIPLIER[source] || SOURCE_TRUST_MULTIPLIER.estimate;
};

const SOURCE_ERROR_REASON = Object.freeze({
  LOCAL_SEARCH_FAILED: FOOD_LOOKUP_ERROR_REASON_CODES.local_search_failed,
  CLOUD_SEARCH_FAILED: FOOD_LOOKUP_ERROR_REASON_CODES.cloud_search_failed,
  CLOUD_SEARCH_ABORTED: FOOD_LOOKUP_ERROR_REASON_CODES.cloud_search_aborted,
  GROUNDING_NETWORK_ERROR:
    FOOD_LOOKUP_ERROR_REASON_CODES.grounding_network_error,
  GROUNDING_RATE_LIMIT: FOOD_LOOKUP_ERROR_REASON_CODES.grounding_rate_limit,
  GROUNDING_QUOTA_EXHAUSTED:
    FOOD_LOOKUP_ERROR_REASON_CODES.grounding_quota_exhausted,
  GROUNDING_SAFETY_BLOCKED:
    FOOD_LOOKUP_ERROR_REASON_CODES.grounding_safety_blocked,
  GROUNDING_INVALID_RESPONSE:
    FOOD_LOOKUP_ERROR_REASON_CODES.grounding_invalid_response,
  GROUNDING_TIMEOUT: FOOD_LOOKUP_ERROR_REASON_CODES.grounding_timeout,
  GROUNDING_UNKNOWN: FOOD_LOOKUP_ERROR_REASON_CODES.grounding_unknown_error,
});

let aiLookupSessionCache: Map<string, FoodLookupResult | null> = new Map();
const AI_LOOKUP_SESSION_CACHE_MAX_ENTRIES = 200;
let acceptedAiLookupReuseCache: Map<string, AcceptedLookup> = new Map();
const ACCEPTED_AI_LOOKUP_REUSE_CACHE_MAX_ENTRIES = 300;

const LOOKUP_DECISION = Object.freeze({
  ACCEPT_LOCAL: 'accept_local',
  TRY_CLOUD: 'try_cloud',
  TRY_GROUNDING: 'try_grounding',
  NO_MATCH: 'no_match',
});

const LOOKUP_DECISION_REASON = Object.freeze({
  ACCEPTED_HISTORY_MATCH: 'accepted_history_match',
  STRONG_LOCAL_MATCH: 'strong_local_match',
  DOMINANT_LOCAL_MATCH: 'dominant_local_match',
  LOCAL_RETAINED_AFTER_CLOUD: 'local_retained_after_cloud',
  CLOUD_RESOLVED_AMBIGUITY: 'cloud_resolved_ambiguity',
  CLOUD_COMPLETED_MISSING_MACROS: 'cloud_completed_missing_macros',
  CLOUD_BETTER_MATCH: 'cloud_better_match',
  LOCAL_AMBIGUOUS: 'local_ambiguous',
  MISSING_MACROS: 'missing_macros',
  BRAND_MISMATCH: 'brand_mismatch',
  WEAK_LOCAL_MATCH: 'weak_local_match',
  NO_CLOSE_MATCH: 'no_close_match',
  CLOUD_NO_BETTER_MATCH: 'cloud_no_better_match',
  CLOUD_NO_CLOSE_MATCH: 'cloud_no_close_match',
  GROUNDING_REQUIRED: 'grounding_required',
});

const LOOKUP_DATA_QUALITY = Object.freeze({
  COMPLETE: 'complete',
  MISSING_PER_100G: 'missing_per_100g',
  INCOMPLETE_PER_100G: 'incomplete_per_100g',
  MISSING: 'missing',
});

const LOCAL_ACCEPTANCE_POLICY = Object.freeze({
  strongScore: 0.88,
  dominantScore: 0.72,
  weakScore: 0.55,
  ambiguityGap: 0.035,
  strongAmbiguityGap: 0.02,
});

const SIGNIFICANT_QUERY_STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

const getAiLookupSessionCacheValue = (key: string) => {
  const value = aiLookupSessionCache.get(key);
  if (!value) {
    return null;
  }

  aiLookupSessionCache.delete(key);
  aiLookupSessionCache.set(key, value);
  return value;
};

const setAiLookupSessionCacheValue = (
  key: string,
  value: FoodLookupResult | null
) => {
  if (aiLookupSessionCache.has(key)) {
    aiLookupSessionCache.delete(key);
  }

  aiLookupSessionCache.set(key, value);

  if (aiLookupSessionCache.size > AI_LOOKUP_SESSION_CACHE_MAX_ENTRIES) {
    const oldestKey = aiLookupSessionCache.keys().next().value;
    if (oldestKey !== undefined) {
      aiLookupSessionCache.delete(oldestKey);
    }
  }
};

const getAcceptedAiLookupReuseValue = (key: string) => {
  const value = acceptedAiLookupReuseCache.get(key);
  if (!value) {
    return null;
  }

  acceptedAiLookupReuseCache.delete(key);
  acceptedAiLookupReuseCache.set(key, value);
  return value;
};

const setAcceptedAiLookupReuseValue = (key: string, value: AcceptedLookup) => {
  if (acceptedAiLookupReuseCache.has(key)) {
    acceptedAiLookupReuseCache.delete(key);
  }

  acceptedAiLookupReuseCache.set(key, value);

  if (
    acceptedAiLookupReuseCache.size > ACCEPTED_AI_LOOKUP_REUSE_CACHE_MAX_ENTRIES
  ) {
    const oldestKey = acceptedAiLookupReuseCache.keys().next().value;
    if (oldestKey !== undefined) {
      acceptedAiLookupReuseCache.delete(oldestKey);
    }
  }
};

const normalizeQuery = (query: unknown) => String(query ?? '').trim();

const normalizeTokenString = (value: unknown) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const tokenize = (value: unknown) => {
  const normalized = normalizeTokenString(value);
  if (!normalized) {
    return [];
  }
  // Stems BOTH sides of every comparison (query and food name) and collapses
  // unambiguous regional spellings ("omelette" -> "omelet"), so plurality and
  // US/UK variants never cost recall and cache keys stay consistent.
  return normalized.split(' ').map((token) => {
    const aliased = FOOD_SPELLING_ALIASES[token] || token;
    const stemmed = stemPluralToken(aliased);
    return FOOD_SPELLING_ALIASES[stemmed] || stemmed;
  });
};

const toSortedUniqueTokens = (value: unknown) =>
  [...new Set(tokenize(value))].sort((a, b) => a.localeCompare(b));

const toSignificantTokens = (value: unknown) =>
  toSortedUniqueTokens(value).filter(
    (token) => token.length > 2 && !SIGNIFICANT_QUERY_STOPWORDS.has(token)
  );

const dedupeTerms = (terms: string[]) => {
  const unique: string[] = [];
  const seen = new Set();

  terms.forEach((term) => {
    const normalized = normalizeTokenString(term);
    if (!normalized || seen.has(normalized)) {
      return;
    }
    seen.add(normalized);
    unique.push(term);
  });

  return unique;
};

const resolveConfidencePenalty = (confidence: unknown) => {
  const normalized = String(confidence || '')
    .trim()
    .toLowerCase();
  if (normalized === 'high') return 'medium';
  if (normalized === 'medium') return 'low';
  return 'low';
};

/** Numeric fallback score used when only a categorical confidence is available. */
const AI_CONFIDENCE_CATEGORY_SCORE: Readonly<Record<string, number>> =
  Object.freeze({
    high: 0.9,
    medium: 0.74,
    low: 0.58,
  });

const resolveConfidenceScore = (confidence: unknown) => {
  const normalized = String(confidence || '')
    .trim()
    .toLowerCase();
  const numeric = AI_CONFIDENCE_CATEGORY_SCORE[normalized];
  return Number.isFinite(numeric) ? numeric : AI_CONFIDENCE_CATEGORY_SCORE.low;
};

/**
 * Explicit multiplier applied to the numeric confidence score whenever
 * deterministic verification falls back to derived per-100g rescaling.
 * Kept as an explicit, named constant so the penalty is auditable and can be
 * tuned independently of the categorical demotion in resolveConfidencePenalty.
 */
const AI_CONFIDENCE_FALLBACK_PENALTY_MULTIPLIER = 0.7;

const resolveCanonicalFoodLabel = (value: unknown) => {
  const normalized = normalizeTokenString(value);
  if (!normalized) {
    return '';
  }

  if (DEDUPE_NAME_ALIAS_MAP[normalized]) {
    return DEDUPE_NAME_ALIAS_MAP[normalized];
  }

  for (const [alias, canonical] of Object.entries(DEDUPE_NAME_ALIAS_MAP)) {
    if (normalized.includes(alias)) {
      return canonical;
    }
  }

  return normalized;
};

export const dedupeExtractedFoodEntries = (
  entries: AiFoodEntry[] | null = []
): AiFoodEntry[] => {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const byCanonicalKey: Map<string, AiFoodEntry> = new Map();

  entries.forEach((entry) => {
    if (!entry || typeof entry !== 'object') {
      return;
    }

    const name = String(entry.name || '').trim();
    const lookupTerms = Array.isArray(entry.lookupTerms)
      ? entry.lookupTerms
      : Array.isArray(entry.lookup_queries)
        ? entry.lookup_queries
        : [];

    const canonicalName =
      resolveCanonicalFoodLabel(name) ||
      resolveCanonicalFoodLabel(lookupTerms[0]) ||
      'unknown_food';

    const existing = byCanonicalKey.get(canonicalName);
    if (!existing) {
      byCanonicalKey.set(canonicalName, {
        ...entry,
        lookupTerms: dedupeTerms(lookupTerms),
        assumptions: Array.isArray(entry.assumptions)
          ? [...new Set(entry.assumptions)]
          : [],
      });
      return;
    }

    const mergedLookupTerms = dedupeTerms([
      ...(Array.isArray(existing.lookupTerms) ? existing.lookupTerms : []),
      ...lookupTerms,
    ]);
    const mergedAssumptions = [
      ...new Set([
        ...(Array.isArray(existing.assumptions) ? existing.assumptions : []),
        ...(Array.isArray(entry.assumptions) ? entry.assumptions : []),
      ]),
    ];

    const mergedEntry = {
      ...existing,
      lookupTerms: mergedLookupTerms,
      assumptions: mergedAssumptions,
      rationale:
        [existing.rationale, entry.rationale].filter(Boolean).join(' | ') ||
        null,
      category: existing.category || entry.category,
    };

    byCanonicalKey.set(canonicalName, mergedEntry);
  });

  return Array.from(byCanonicalKey.values());
};

const cloneLookupResult = <T>(result: T): T => {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(result);
  }

  return cloneJson(result);
};

const resolveWeightedConfidence = ({
  score,
  source,
  sourcePreferenceWeights = null,
}: {
  score: number;
  source: string;
  sourcePreferenceWeights?: SourceWeights | null;
}) => {
  const rawScore = Number.isFinite(score) ? Math.max(0, Math.min(1, score)) : 0;
  const baseTrustMultiplier = resolveSourceTrustMultiplier(source);
  const preferenceMultiplier =
    sourcePreferenceWeights && Number.isFinite(sourcePreferenceWeights[source])
      ? sourcePreferenceWeights[source]
      : 1;
  const trustMultiplier = Number(
    Math.max(
      0.6,
      Math.min(1.5, baseTrustMultiplier * preferenceMultiplier)
    ).toFixed(4)
  );
  const weightedScore = Math.max(
    0,
    Math.min(1, Number((rawScore * trustMultiplier).toFixed(4)))
  );

  return {
    confidence: resolveAiConfidence(weightedScore),
    rawScore,
    trustMultiplier,
    weightedScore,
  };
};

const buildAiLookupCacheKey = ({
  entryName = '',
  lookupTerms = [],
  entryCategory = null,
  isOnline = true,
  allowGroundingFallback = true,
  localLimit = AI_LOCAL_LIMIT,
  onlinePageSize = AI_ONLINE_PAGE_SIZE,
  sourcePreferenceWeights = null,
  preferBrandMatches = false,
}: LookupOptions & { preferBrandMatches?: boolean } = {}) => {
  const normalizedEntry = normalizeTokenString(entryName);
  const normalizedTerms = dedupeTerms(
    (Array.isArray(lookupTerms) ? lookupTerms : []).map((term) =>
      normalizeTokenString(term)
    )
  );

  const normalizedCategory =
    String(entryCategory || '')
      .trim()
      .toLowerCase() || 'uncategorized';

  const normalizedWeightSignature =
    sourcePreferenceWeights && typeof sourcePreferenceWeights === 'object'
      ? [
          FOOD_SEARCH_SOURCE.LOCAL,
          FOOD_SEARCH_SOURCE.CLOUD,
          FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
          'estimate',
        ]
          .map((key) => {
            const raw = sourcePreferenceWeights[key];
            const rounded = Number.isFinite(Number(raw))
              ? Number(Number(raw).toFixed(3))
              : 1;
            return `${key}:${rounded}`;
          })
          .join('|')
      : 'default';

  return [
    'v2',
    normalizedEntry,
    normalizedTerms.join(','),
    normalizedCategory,
    isOnline ? 'online' : 'offline',
    allowGroundingFallback ? 'grounding:on' : 'grounding:off',
    preferBrandMatches ? 'brand:on' : 'brand:off',
    `local:${Number(localLimit) || AI_LOCAL_LIMIT}`,
    `online:${Number(onlinePageSize) || AI_ONLINE_PAGE_SIZE}`,
    `weights:${normalizedWeightSignature}`,
  ].join('::');
};

const buildAcceptedReuseCacheKey = ({
  entryName = '',
  entryCategory = null,
  preferBrandMatches = false,
}: EntryQuery = {}) => {
  const normalizedEntry = normalizeTokenString(entryName) || 'unknown_food';
  const normalizedCategory =
    String(entryCategory || '')
      .trim()
      .toLowerCase() || 'uncategorized';

  return [
    normalizedEntry,
    normalizedCategory,
    preferBrandMatches ? 'brand:on' : 'brand:off',
  ].join('::');
};

const cloneAcceptedReuseRecord = (record: AcceptedLookup | null) => {
  if (!record || typeof record !== 'object') {
    return null;
  }

  return cloneLookupResult(record);
};

const detectBrandIntent = ({
  entryName = '',
  lookupTerms = [],
}: EntryQuery = {}) => {
  const normalizedEntryName = normalizeTokenString(entryName);
  const normalizedTerms = (Array.isArray(lookupTerms) ? lookupTerms : [])
    .map((term) => normalizeTokenString(term))
    .filter(Boolean);
  const combinedText = [normalizedEntryName, ...normalizedTerms]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!combinedText) {
    return false;
  }

  const combinedTokens = tokenize(combinedText);
  if (combinedTokens.length === 0) {
    return false;
  }

  const hasBrandKeyword =
    BRAND_INTENT_KEYWORDS.has(combinedTokens[0]) ||
    combinedTokens.some((token, index) => {
      if (!BRAND_INTENT_KEYWORDS.has(token)) {
        return false;
      }

      const previousToken = combinedTokens[index - 1] || '';
      return previousToken === 'by' || previousToken === 'from';
    });

  if (hasBrandKeyword) {
    return true;
  }

  return combinedTokens.some((token) => BRAND_INTENT_TOKEN_HINTS.has(token));
};

const hasUsablePer100g = (per100g: Untrusted<LookupPer100g>, foodName = '') =>
  checkPer100gPlausibility(per100g, foodName).valid;

const resolveDataQuality = (food: LookupCandidateFood | null) => {
  if (!food || typeof food !== 'object') {
    return LOOKUP_DATA_QUALITY.MISSING;
  }

  const per100g = food?.per100g;
  if (!per100g || typeof per100g !== 'object') {
    return LOOKUP_DATA_QUALITY.MISSING_PER_100G;
  }

  return hasUsablePer100g(per100g, food?.name)
    ? LOOKUP_DATA_QUALITY.COMPLETE
    : LOOKUP_DATA_QUALITY.INCOMPLETE_PER_100G;
};

const isDataQualityUsable = (dataQuality: string) =>
  dataQuality === LOOKUP_DATA_QUALITY.COMPLETE;

const hasMaterialNewTokens = ({
  currentTokens = [],
  acceptedTokens = [],
}: { currentTokens?: string[]; acceptedTokens?: string[] } = {}) => {
  const acceptedTokenSet = new Set(acceptedTokens);
  return currentTokens.some((token) => !acceptedTokenSet.has(token));
};

const buildLookupDecisionMeta = ({
  decision = LOOKUP_DECISION.NO_MATCH,
  decisionReason = LOOKUP_DECISION_REASON.NO_CLOSE_MATCH,
  dataQuality = LOOKUP_DATA_QUALITY.MISSING,
  acceptedFromHistory = false,
  escalationAttempted = false,
  escalationReason = null,
}: Partial<LookupDecision> = {}): LookupDecision => ({
  decision,
  decisionReason,
  dataQuality,
  acceptedFromHistory,
  escalationAttempted,
  escalationReason,
});

// Null-preserving micro passthrough for matched foods: the four macros are
// always present; micro nutrients only appear when the source actually
// provided one (grounded estimates with micro support). Untracked stays
// absent, never zero.
const MATCHED_FOOD_MICRO_KEYS: NutrientKey[] = [
  'fiber',
  'sodium',
  'saturatedFats',
  'sugars',
];

const buildMatchedFoodPer100g = (
  per100g: LookupPer100g | null | undefined
): LookupPer100g | null => {
  if (!per100g || typeof per100g !== 'object') {
    return null;
  }

  const normalized: LookupPer100g = {
    calories: Number(per100g.calories) || 0,
    protein: Number(per100g.protein) || 0,
    carbs: Number(per100g.carbs) || 0,
    fats: Number(per100g.fats) || 0,
  };

  MATCHED_FOOD_MICRO_KEYS.forEach((key) => {
    const raw = per100g[key];
    if (raw == null || (raw as unknown) === '') {
      return;
    }
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return;
    }
    normalized[key] = numeric;
  });

  return normalized;
};

const buildCandidate = ({
  source,
  queryUsed,
  food,
  score,
  sourcePreferenceWeights = null,
}: {
  source: string;
  queryUsed: string;
  food: LookupCandidateFood | null;
  score: number;
  sourcePreferenceWeights?: SourceWeights | null;
}): Candidate | null => {
  if (!food) {
    return null;
  }

  const weightedConfidence = resolveWeightedConfidence({
    score,
    source,
    sourcePreferenceWeights,
  });
  const dataQuality = resolveDataQuality(food);

  return {
    source,
    queryUsed,
    food,
    score,
    confidence: weightedConfidence.confidence,
    weightedScore: weightedConfidence.weightedScore,
    confidenceComponents: {
      rawScore: weightedConfidence.rawScore,
      trustMultiplier: weightedConfidence.trustMultiplier,
      weightedScore: weightedConfidence.weightedScore,
    },
    dataQuality,
    hasUsableData: isDataQualityUsable(dataQuality),
  };
};

// Neutral USDA preparation/state descriptors that routinely appear in generic
// catalog names ("Egg, whole, cooked, omelet") without changing the identity
// of the dish. Discounting them only when 100% of query tokens match keeps
// curated USDA entries ahead of branded packaged goods.
const GENERIC_USDA_QUALIFIERS = new Set([
  'whole',
  'cooked',
  'raw',
  'fresh',
  'plain',
  'regular',
  'prepared',
  'unprepared',
  'ns',
  'nfs',
]);

const CONFECTIONERY_BRAND_PATTERN =
  /\b(chocolate|candy|confection|reese|hershey|mars|cadbury|lindt|kinder|haribo|skittles|cocktail mix)\b/i;

const CONFECTIONERY_QUERY_PATTERN =
  /\b(chocolate|candy|sweet|easter|peanut butter cup|reese|hershey|mars|cocktail|bar|truffle|fudge|caramel|marshmallow)\b/i;

const isGenericBrandPlaceholder = (brand: unknown) => {
  const normalized = normalizeTokenString(brand);
  return !normalized || normalized === 'not a branded item';
};

const collectTopCandidates = ({
  query,
  primaryQuery = '',
  foods = [],
  source,
  preferBrandMatches = false,
  sourcePreferenceWeights = null,
}: {
  query: string;
  primaryQuery?: string;
  foods?: LookupCandidateFood[] | null;
  source: string;
  preferBrandMatches?: boolean;
  sourcePreferenceWeights?: SourceWeights | null;
}): Candidate[] => {
  const queryTokens = [...new Set(tokenize(query))];
  const primaryTokens = new Set(tokenize(primaryQuery));
  // A secondary lookupTerm that drops core tokens from the primary dish (e.g.
  // "egg" when looking up "3 egg omelette") is a broadened fallback, not a
  // synonym. Blend its score with the primary dish score so a bare "Egg" row
  // cannot outrank an actual omelette match.
  const isBroadenedFallback =
    primaryTokens.size > 1 &&
    queryTokens.length > 0 &&
    queryTokens.length < primaryTokens.size &&
    queryTokens.every((token) => primaryTokens.has(token));

  return (Array.isArray(foods) ? foods : [])
    .map((food) => {
      const termScore = buildNameMatchScore(query, food, {
        preferBrandMatches,
      });
      const score = isBroadenedFallback
        ? Number(
            (
              termScore * 0.4 +
              buildNameMatchScore(primaryQuery, food, {
                preferBrandMatches,
              }) *
                0.6
            ).toFixed(4)
          )
        : termScore;

      return buildCandidate({
        source,
        queryUsed: query,
        food,
        score,
        sourcePreferenceWeights,
      });
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }

      return b.weightedScore - a.weightedScore;
    });
};

const pickTopCandidateAcrossTerms = (candidateGroups: Candidate[][] = []) => {
  const ranked = candidateGroups
    .flat()
    .filter(Boolean)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }

      return b.weightedScore - a.weightedScore;
    });

  // Dedupe identical foods found across multiple lookup terms so a strong
  // match retrieved by two queries is never treated as ambiguous with itself.
  const uniqueRanked: Candidate[] = [];
  const seenFoodKeys = new Set();
  ranked.forEach((candidate) => {
    const foodKey = candidate.food?.id
      ? `id:${candidate.food.id}`
      : `name:${normalizeTokenString(candidate.food?.name)}::${normalizeTokenString(candidate.food?.brand)}`;
    if (seenFoodKeys.has(foodKey)) {
      return;
    }
    seenFoodKeys.add(foodKey);
    uniqueRanked.push(candidate);
  });

  return {
    best: uniqueRanked[0] || null,
    second: uniqueRanked[1] || null,
    ranked: uniqueRanked,
  };
};

const resolveLocalDecision = ({
  bestLocal = null,
  secondLocal = null,
  preferBrandMatches = false,
  acceptedHistoryMatch = null,
}: {
  bestLocal?: Candidate | null;
  secondLocal?: Candidate | null;
  preferBrandMatches?: boolean;
  acceptedHistoryMatch?: AcceptedHistoryMatch | null;
} = {}) => {
  if (acceptedHistoryMatch?.candidate?.hasUsableData) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.ACCEPT_LOCAL,
      decisionReason: LOOKUP_DECISION_REASON.ACCEPTED_HISTORY_MATCH,
      dataQuality: acceptedHistoryMatch.candidate.dataQuality,
      acceptedFromHistory: true,
    });
  }

  if (!bestLocal) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.TRY_CLOUD,
      decisionReason: LOOKUP_DECISION_REASON.NO_CLOSE_MATCH,
      escalationReason: LOOKUP_DECISION_REASON.NO_CLOSE_MATCH,
    });
  }

  if (!bestLocal.hasUsableData) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.TRY_CLOUD,
      decisionReason: LOOKUP_DECISION_REASON.MISSING_MACROS,
      dataQuality: bestLocal.dataQuality,
      escalationReason: LOOKUP_DECISION_REASON.MISSING_MACROS,
    });
  }

  const scoreGap = bestLocal.score - Number(secondLocal?.score || 0);
  const ambiguityGap =
    bestLocal.score >= LOCAL_ACCEPTANCE_POLICY.strongScore
      ? LOCAL_ACCEPTANCE_POLICY.strongAmbiguityGap
      : LOCAL_ACCEPTANCE_POLICY.ambiguityGap;
  const ambiguous =
    secondLocal &&
    secondLocal.hasUsableData &&
    bestLocal.score >= LOCAL_ACCEPTANCE_POLICY.dominantScore &&
    scoreGap < ambiguityGap;

  if (
    preferBrandMatches &&
    !bestLocal.food?.brand &&
    bestLocal.score < LOCAL_ACCEPTANCE_POLICY.strongScore
  ) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.TRY_CLOUD,
      decisionReason: LOOKUP_DECISION_REASON.BRAND_MISMATCH,
      dataQuality: bestLocal.dataQuality,
      escalationReason: LOOKUP_DECISION_REASON.BRAND_MISMATCH,
    });
  }

  if (ambiguous) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.TRY_CLOUD,
      decisionReason: LOOKUP_DECISION_REASON.LOCAL_AMBIGUOUS,
      dataQuality: bestLocal.dataQuality,
      escalationReason: LOOKUP_DECISION_REASON.LOCAL_AMBIGUOUS,
    });
  }

  if (bestLocal.score >= LOCAL_ACCEPTANCE_POLICY.strongScore) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.ACCEPT_LOCAL,
      decisionReason: LOOKUP_DECISION_REASON.STRONG_LOCAL_MATCH,
      dataQuality: bestLocal.dataQuality,
    });
  }

  if (
    bestLocal.score >= LOCAL_ACCEPTANCE_POLICY.dominantScore &&
    (!secondLocal || scoreGap >= LOCAL_ACCEPTANCE_POLICY.ambiguityGap)
  ) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.ACCEPT_LOCAL,
      decisionReason: LOOKUP_DECISION_REASON.DOMINANT_LOCAL_MATCH,
      dataQuality: bestLocal.dataQuality,
    });
  }

  if (bestLocal.score >= LOCAL_ACCEPTANCE_POLICY.weakScore) {
    return buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.TRY_CLOUD,
      decisionReason: LOOKUP_DECISION_REASON.WEAK_LOCAL_MATCH,
      dataQuality: bestLocal.dataQuality,
      escalationReason: LOOKUP_DECISION_REASON.WEAK_LOCAL_MATCH,
    });
  }

  return buildLookupDecisionMeta({
    decision: LOOKUP_DECISION.TRY_CLOUD,
    decisionReason: LOOKUP_DECISION_REASON.NO_CLOSE_MATCH,
    dataQuality: bestLocal.dataQuality,
    escalationReason: LOOKUP_DECISION_REASON.NO_CLOSE_MATCH,
  });
};

const buildResolvedLookupResult = ({
  candidate = null,
  sourcesTried = [],
  errorsBySource = {},
  errorReasonsBySource = {},
  fallbackUsed = false,
  sourcePreferenceWeights = null,
  decisionMeta = {},
  status = 'resolved',
}: {
  candidate?: Candidate | null;
  sourcesTried?: string[];
  errorsBySource?: Record<string, string>;
  errorReasonsBySource?: Record<string, string>;
  fallbackUsed?: boolean;
  sourcePreferenceWeights?: SourceWeights | null;
  decisionMeta?: Partial<LookupDecision>;
  status?: string;
} = {}): FoodLookupResult | null => {
  if (!candidate?.food) {
    return null;
  }

  return {
    status,
    usedSource: candidate.source,
    queryUsed: candidate.queryUsed,
    sourcesTried,
    fallbackUsed,
    matchedFood: {
      name: candidate.food.name,
      brand: candidate.food.brand || null,
      category: candidate.food.category || null,
      subcategory: candidate.food.subcategory || null,
      per100g: buildMatchedFoodPer100g(candidate.food?.per100g),
    },
    errorsBySource,
    errorReasonsBySource,
    matchConfidence: candidate.confidence,
    matchScore: Number(candidate.score) || 0,
    weightedMatchScore: Number(candidate.weightedScore) || 0,
    confidenceComponents: {
      rawScore: Number(candidate.confidenceComponents?.rawScore) || 0,
      trustMultiplier:
        Number(candidate.confidenceComponents?.trustMultiplier) ||
        resolveSourceTrustMultiplier(candidate.source),
      weightedScore: Number(candidate.confidenceComponents?.weightedScore) || 0,
    },
    sourcePreferenceWeights,
    ...buildLookupDecisionMeta({
      dataQuality: candidate.dataQuality,
      ...decisionMeta,
    }),
  };
};

export const resetAiLookupSessionCache = () => {
  aiLookupSessionCache = new Map();
};

export const resetAcceptedAiLookupReuseCache = () => {
  acceptedAiLookupReuseCache = new Map();
};

export const recordAcceptedAiFoodLookup = ({
  entry = null,
  lookupMeta = null,
}: {
  entry?: Partial<AiFoodEntry> | null;
  lookupMeta?: AiLookupMeta | null;
} = {}): boolean => {
  const entryName = String(entry?.name || lookupMeta?.entryName || '').trim();
  if (!entryName) {
    return false;
  }

  const normalizedLookupMeta =
    lookupMeta && typeof lookupMeta === 'object' ? lookupMeta : {};
  const matchedFood =
    normalizedLookupMeta?.matchedFood &&
    typeof normalizedLookupMeta.matchedFood === 'object'
      ? normalizedLookupMeta.matchedFood
      : null;

  if (!matchedFood || !hasUsablePer100g(matchedFood.per100g)) {
    return false;
  }

  const lookupTerms = Array.isArray(entry?.lookupTerms)
    ? entry.lookupTerms
    : [];
  const preferBrandMatches = detectBrandIntent({
    entryName,
    lookupTerms,
  });
  const reuseKey = buildAcceptedReuseCacheKey({
    entryName,
    entryCategory: entry?.category || matchedFood.category || null,
    preferBrandMatches,
  });

  const queryTokens = toSignificantTokens(
    [entryName, ...lookupTerms].filter(Boolean).join(' ')
  );

  setAcceptedAiLookupReuseValue(reuseKey, {
    usedSource: normalizedLookupMeta.usedSource || FOOD_SEARCH_SOURCE.LOCAL,
    queryUsed: normalizedLookupMeta.queryUsed || entryName,
    matchScore: Number(normalizedLookupMeta.matchScore) || 0.9,
    matchConfidence: normalizedLookupMeta.matchConfidence || 'high',
    matchedFood: {
      name: matchedFood.name || entryName,
      brand: matchedFood.brand || null,
      category: matchedFood.category || entry?.category || null,
      subcategory: matchedFood.subcategory || null,
      per100g: {
        calories: Number(matchedFood?.per100g?.calories) || 0,
        protein: Number(matchedFood?.per100g?.protein) || 0,
        carbs: Number(matchedFood?.per100g?.carbs) || 0,
        fats: Number(matchedFood?.per100g?.fats) || 0,
      },
    },
    queryTokens,
    recordedAt: Date.now(),
  });

  return true;
};

const toErrorMessage = (error: unknown, fallbackMessage: string) => {
  const message = String(readLookupError(error).message ?? '').trim();
  return message || fallbackMessage;
};

const shouldForceGroundingFallbackFromCloudError = (error: unknown) => {
  const { status, message: rawMessage } = readLookupError(error);
  const statusCode = Number(status);
  const message = String(rawMessage || '')
    .toLowerCase()
    .trim();

  // FoodData Central edge/WAF throttling intermittently surfaces as HTTP 404
  // (probed "egg+omelette" → 404 while "eggs" → 200 seconds later). Treat
  // 404/409/425 like 408/429/5xx so transient upstream failures force the
  // grounded web fallback instead of silently degrading RAG lookups.
  if (
    statusCode === 404 ||
    statusCode === 408 ||
    statusCode === 409 ||
    statusCode === 425 ||
    statusCode === 429
  ) {
    return true;
  }

  if (statusCode >= 500 && statusCode <= 599) {
    return true;
  }

  return (
    message.includes('timed out') ||
    message.includes('timeout') ||
    message.includes('network') ||
    message.includes('failed to fetch') ||
    message.includes('connection') ||
    message.includes('quota') ||
    message.includes('resource_exhausted')
  );
};

const resolveGroundingFailureReason = (failure: unknown): string => {
  const error = readLookupError(failure);
  const statusCode = Number(error.status);
  const message = String(error.message || '')
    .toLowerCase()
    .trim();
  const details =
    error.details && typeof error.details === 'object'
      ? JSON.stringify(error.details).toLowerCase()
      : String(error.details || '').toLowerCase();
  const errorText = `${message} ${details}`.trim();

  const hasQuotaSignal =
    errorText.includes('quota') ||
    errorText.includes('resource_exhausted') ||
    errorText.includes('daily limit') ||
    errorText.includes('billing') ||
    errorText.includes('exceeded your current quota');

  if ((statusCode === 429 || statusCode === 403) && hasQuotaSignal) {
    return SOURCE_ERROR_REASON.GROUNDING_QUOTA_EXHAUSTED;
  }

  if (statusCode === 429) {
    return SOURCE_ERROR_REASON.GROUNDING_RATE_LIMIT;
  }

  if (statusCode === 408 || error.name === 'AbortError') {
    return SOURCE_ERROR_REASON.GROUNDING_TIMEOUT;
  }

  if (!message) {
    return SOURCE_ERROR_REASON.GROUNDING_UNKNOWN;
  }

  if (
    message.includes('safety') ||
    message.includes('blocked by safety') ||
    message.includes('promptfeedback')
  ) {
    return SOURCE_ERROR_REASON.GROUNDING_SAFETY_BLOCKED;
  }

  if (
    message.includes('invalid parser format') ||
    message.includes('no usable nutrition data') ||
    message.includes('no readable text') ||
    message.includes('malformed')
  ) {
    return SOURCE_ERROR_REASON.GROUNDING_INVALID_RESPONSE;
  }

  if (
    message.includes('network error') ||
    message.includes('failed to fetch') ||
    message.includes('connection')
  ) {
    return SOURCE_ERROR_REASON.GROUNDING_NETWORK_ERROR;
  }

  return SOURCE_ERROR_REASON.GROUNDING_UNKNOWN;
};

const buildDefaultResult = () => ({
  results: [],
  source: FOOD_SEARCH_SOURCE.LOCAL,
  sourcesTried: [],
  fallbackUsed: false,
  errorsBySource: {},
  errorReasonsBySource: {},
});

const loadSearchLocal = async () =>
  (await import('./foodCatalog.ts')).searchFoods;
const loadGetFoodsByIds = async () =>
  (await import('./foodCatalog.ts')).getFoodsByIds;
const loadSearchCloud = async () =>
  (await import('./foodCloud.ts')).searchFoods;
const loadGroundedMacroLookup = async () =>
  (await import('./openrouter.ts')).fetchMacrosWithGrounding;
const loadGroundedMacroLookupBatch = async () =>
  (await import('./openrouter.ts')).fetchMacrosWithGroundingBatch;

const resolveAiConfidence = (score: number): LookupConfidence => {
  if (!Number.isFinite(score) || score <= 0) {
    return 'low';
  }
  if (score >= AI_SCORE_THRESHOLD.high) {
    return 'high';
  }
  if (score >= AI_SCORE_THRESHOLD.medium) {
    return 'medium';
  }
  return 'low';
};

const buildNameMatchScore = (
  query: string,
  food: LookupCandidateFood | null,
  options: { preferBrandMatches?: boolean } = {}
) => {
  const normalizedQuery = normalizeTokenString(query);
  if (!normalizedQuery) {
    return 0;
  }

  const preferBrandMatches = options?.preferBrandMatches === true;

  const foodName = normalizeTokenString(food?.name);
  const foodBrand = normalizeTokenString(food?.brand);
  const hasRealBrand = !isGenericBrandPlaceholder(foodBrand);
  const foodCombined = normalizeTokenString(
    [foodName, hasRealBrand ? foodBrand : ''].join(' ')
  );

  if (!foodCombined) {
    return 0;
  }

  const confectioneryMismatch =
    !preferBrandMatches &&
    hasRealBrand &&
    CONFECTIONERY_BRAND_PATTERN.test(foodBrand) &&
    !CONFECTIONERY_QUERY_PATTERN.test(normalizedQuery);

  if (foodName === normalizedQuery || foodCombined === normalizedQuery) {
    if (confectioneryMismatch) {
      return 0.4;
    }
    if (!preferBrandMatches && hasRealBrand) {
      return 0.86;
    }
    return 1;
  }

  const queryTokens = tokenize(normalizedQuery);
  const foodTokens = tokenize(foodCombined);

  if (queryTokens.length === 0 || foodTokens.length === 0) {
    return 0;
  }

  const querySet = new Set(queryTokens);
  const foodSet = new Set(foodTokens);

  let overlapCount = 0;
  querySet.forEach((token) => {
    if (foodSet.has(token)) {
      overlapCount += 1;
    }
  });

  const recall = overlapCount / querySet.size;
  let effectiveFoodSize = foodSet.size;
  let genericFullRecallBonus = 0;

  // Curated generic USDA rows append neutral state qualifiers ("Egg, whole,
  // cooked, omelet"). When 100% of query tokens match an unbranded row, keep
  // those benign descriptors from drowning out precision.
  if (!hasRealBrand && recall === 1 && foodSet.size > querySet.size) {
    let extraNonQualifiers = 0;
    let extraQualifiers = 0;
    foodSet.forEach((token) => {
      if (querySet.has(token)) {
        return;
      }
      if (GENERIC_USDA_QUALIFIERS.has(token)) {
        extraQualifiers += 1;
      } else {
        extraNonQualifiers += 1;
      }
    });

    if (extraQualifiers > 0) {
      effectiveFoodSize =
        overlapCount + extraNonQualifiers + extraQualifiers * 0.15;
      if (extraNonQualifiers === 0) {
        genericFullRecallBonus = 0.06;
      }
    }
  }

  const precision = overlapCount / Math.max(effectiveFoodSize, 1);
  const jaccard =
    overlapCount /
    Math.max(querySet.size + effectiveFoodSize - overlapCount, 1);
  const beta = 1.35;
  const betaSq = beta * beta;
  const fBetaDenominator = betaSq * precision + recall;
  const fBeta =
    fBetaDenominator > 0
      ? ((1 + betaSq) * precision * recall) / fBetaDenominator
      : 0;
  const containsBonus = foodCombined.includes(normalizedQuery)
    ? 0.16
    : foodName.length > 5 && normalizedQuery.includes(foodName)
      ? 0.08
      : 0;
  const startsWithBonus = foodName.startsWith(normalizedQuery) ? 0.08 : 0;

  let brandBonus = 0;
  if (preferBrandMatches) {
    const brandTokens = tokenize(foodBrand);
    const brandTokenSet = new Set(brandTokens);
    const matchingBrandTokens = queryTokens.filter((token) =>
      brandTokenSet.has(token)
    );

    if (matchingBrandTokens.length > 0) {
      const overlapRatio = matchingBrandTokens.length / queryTokens.length;
      brandBonus = 0.08 + overlapRatio * 0.16;

      if (foodBrand && normalizedQuery.includes(foodBrand)) {
        brandBonus += 0.06;
      }
    } else if (!hasRealBrand) {
      brandBonus = -0.03;
    }
  } else if (confectioneryMismatch) {
    brandBonus = -0.45;
  } else if (hasRealBrand) {
    brandBonus = -0.08;
  }

  const score =
    fBeta * 0.75 +
    jaccard * 0.15 +
    containsBonus +
    startsWithBonus +
    genericFullRecallBonus +
    brandBonus;

  return Math.max(0, Math.min(1, score));
};

const searchOnlineHierarchy = async ({
  query,
  page,
  pageSize,
  dependencies,
}: {
  query: string;
  page: number;
  pageSize: number;
  dependencies: { searchCloud: SearchCloud };
}): Promise<Omit<FoodSearchPage<OnlineFood>, 'fallbackUsed'>> => {
  const sourcesTried: string[] = [];
  const errorsBySource: Record<string, string> = {};
  const errorReasonsBySource: Record<string, string> = {};

  sourcesTried.push(FOOD_SEARCH_SOURCE.CLOUD);
  try {
    const cloudResult = await dependencies.searchCloud(query, {
      page,
      pageSize,
    });
    const cloudFoods = Array.isArray(cloudResult?.foods)
      ? cloudResult.foods
      : [];

    if (cloudFoods.length > 0) {
      return {
        results: cloudFoods,
        source: FOOD_SEARCH_SOURCE.CLOUD,
        sourcesTried,
        errorsBySource,
        errorReasonsBySource,
      };
    }
  } catch (error) {
    errorsBySource[FOOD_SEARCH_SOURCE.CLOUD] = toErrorMessage(
      error,
      'Online database search failed.'
    );
    errorReasonsBySource[FOOD_SEARCH_SOURCE.CLOUD] =
      SOURCE_ERROR_REASON.CLOUD_SEARCH_FAILED;
  }

  return {
    results: [],
    source: FOOD_SEARCH_SOURCE.CLOUD,
    sourcesTried,
    errorsBySource,
    errorReasonsBySource,
  };
};

const loadDependencies = async ({
  includeLocal = true,
  includeGetFoodsByIds = false,
  includeGrounding = false,
  includeGroundingBatch = false,
  dependencies = {},
}: {
  includeLocal?: boolean;
  includeGetFoodsByIds?: boolean;
  includeGrounding?: boolean;
  includeGroundingBatch?: boolean;
  dependencies?: FoodSearchDependencies;
} = {}) => {
  const resolvedSearchLocal = includeLocal
    ? dependencies.searchLocal || (await loadSearchLocal())
    : dependencies.searchLocal;
  const resolvedSearchCloud =
    dependencies.searchCloud || (await loadSearchCloud());
  const resolvedGetFoodsByIds =
    includeLocal && includeGetFoodsByIds
      ? dependencies.getFoodsByIds || (await loadGetFoodsByIds())
      : dependencies.getFoodsByIds;
  const resolvedGroundedLookup = includeGrounding
    ? dependencies.searchGrounded || (await loadGroundedMacroLookup())
    : dependencies.searchGrounded;
  const resolvedGroundedLookupBatch = includeGroundingBatch
    ? dependencies.searchGroundedBatch || (await loadGroundedMacroLookupBatch())
    : dependencies.searchGroundedBatch;

  return {
    searchLocal: resolvedSearchLocal,
    searchCloud: resolvedSearchCloud,
    getFoodsByIds: resolvedGetFoodsByIds,
    searchGrounded: resolvedGroundedLookup,
    searchGroundedBatch: resolvedGroundedLookupBatch,
  };
};

export const searchFoodsLocal = async ({
  query = '',
  category = null,
  subcategory = null,
  sortBy = 'name',
  sortOrder = 'asc',
  preferBrandMatches = false,
  limit = 500,
  offset = 0,
  pinnedFoodIds = [],
  dependencies = {},
}: LocalSearchOptions = {}): Promise<LocalFoodPage> => {
  const normalizedQuery = normalizeQuery(query);
  const normalizedOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const normalizedLimit = Math.max(1, Math.floor(Number(limit) || 500));
  const normalizedPinnedFoodIds = Array.from(
    new Set(
      (Array.isArray(pinnedFoodIds) ? pinnedFoodIds : [])
        .map((id) => String(id ?? '').trim())
        .filter(Boolean)
    )
  );
  const resolvedDependencies = await loadDependencies({
    includeLocal: true,
    includeGetFoodsByIds:
      normalizedPinnedFoodIds.length > 0 && normalizedOffset === 0,
    dependencies,
  });

  const searchLocal =
    resolvedDependencies.searchLocal ?? (await loadSearchLocal());
  const localResults = await searchLocal({
    query: normalizedQuery,
    category,
    subcategory,
    sortBy,
    sortOrder,
    preferBrandMatches,
    limit: normalizedLimit,
    offset: normalizedOffset,
  });

  const pinnedRows =
    normalizedOffset === 0 &&
    normalizedPinnedFoodIds.length > 0 &&
    typeof resolvedDependencies.getFoodsByIds === 'function'
      ? await resolvedDependencies.getFoodsByIds(normalizedPinnedFoodIds)
      : [];

  const safeLocalResults = Array.isArray(localResults) ? localResults : [];

  const mergedById: Map<string, FoodItem> = new Map();
  (Array.isArray(pinnedRows) ? pinnedRows : []).forEach((food) => {
    if (!food?.id) return;
    mergedById.set(food.id, food);
  });
  safeLocalResults.forEach((food) => {
    if (!food?.id || mergedById.has(food.id)) return;
    mergedById.set(food.id, food);
  });

  const localRowsCount = safeLocalResults.length;
  const hasMoreLocal = localRowsCount >= normalizedLimit;

  return {
    results: Array.from(mergedById.values()),
    localRowsCount,
    localOffset: normalizedOffset,
    nextOffset: normalizedOffset + localRowsCount,
    hasMoreLocal,
    source: FOOD_SEARCH_SOURCE.LOCAL,
    sourcesTried: [FOOD_SEARCH_SOURCE.LOCAL],
    fallbackUsed: false,
    errorsBySource: {},
    errorReasonsBySource: {},
  };
};

export const searchFoodsOnline = async ({
  query = '',
  onlinePage = 1,
  onlinePageSize = 20,
  dependencies = {},
}: OnlineSearchOptions = {}): Promise<FoodSearchPage<OnlineFood>> => {
  const normalizedQuery = normalizeQuery(query);
  const resolvedDependencies = await loadDependencies({
    includeLocal: false,
    dependencies,
  });

  if (!normalizedQuery || normalizedQuery.length < ONLINE_QUERY_MIN_LENGTH) {
    return {
      ...buildDefaultResult(),
      source: FOOD_SEARCH_SOURCE.CLOUD,
    };
  }

  const onlineResult = await searchOnlineHierarchy({
    query: normalizedQuery,
    page: onlinePage,
    pageSize: onlinePageSize,
    dependencies: resolvedDependencies,
  });

  return {
    results: onlineResult.results,
    source: onlineResult.source,
    sourcesTried: onlineResult.sourcesTried,
    fallbackUsed: false,
    errorsBySource: onlineResult.errorsBySource,
    errorReasonsBySource: onlineResult.errorReasonsBySource || {},
  };
};

const resolveAcceptedHistoryMatch = ({
  entryName = '',
  lookupTerms = [],
  entryCategory = null,
  preferBrandMatches = false,
  sourcePreferenceWeights = null,
}: EntryQuery = {}): AcceptedHistoryMatch | null => {
  const reuseKey = buildAcceptedReuseCacheKey({
    entryName,
    entryCategory,
    preferBrandMatches,
  });
  const record = getAcceptedAiLookupReuseValue(reuseKey);

  if (!record?.matchedFood) {
    return null;
  }

  const currentTokens = toSignificantTokens(
    [entryName, ...(Array.isArray(lookupTerms) ? lookupTerms : [])]
      .filter(Boolean)
      .join(' ')
  );
  if (
    hasMaterialNewTokens({
      currentTokens,
      acceptedTokens: Array.isArray(record.queryTokens)
        ? record.queryTokens
        : [],
    })
  ) {
    return null;
  }

  const candidate = buildCandidate({
    source: record.usedSource || FOOD_SEARCH_SOURCE.LOCAL,
    queryUsed: record.queryUsed || entryName,
    food: record.matchedFood,
    score: Number(record.matchScore) || LOCAL_ACCEPTANCE_POLICY.strongScore,
    sourcePreferenceWeights,
  });

  if (!candidate?.hasUsableData) {
    return null;
  }

  return {
    cacheKey: reuseKey,
    record: cloneAcceptedReuseRecord(record),
    candidate,
  };
};

export const resolveAiFoodLookup = async ({
  entryName = '',
  lookupTerms = [],
  entryCategory = null,
  isOnline = true,
  allowGroundingFallback,
  localLimit,
  onlinePageSize,
  sourcePreferenceWeights = null,
  dependencies = {},
}: AiFoodLookupOptions = {}): Promise<FoodLookupResult | null> => {
  const resolvedLocalLimit = Number.isFinite(Number(localLimit))
    ? Math.max(1, Math.round(Number(localLimit)))
    : AI_LOCAL_LIMIT;
  const resolvedOnlinePageSize = Number.isFinite(Number(onlinePageSize))
    ? Math.max(1, Math.round(Number(onlinePageSize)))
    : AI_ONLINE_PAGE_SIZE;
  const shouldAllowGroundingFallback =
    typeof allowGroundingFallback === 'boolean'
      ? allowGroundingFallback
      : AI_ENABLE_GROUNDING_FALLBACK;
  const preferBrandMatches = detectBrandIntent({
    entryName,
    lookupTerms,
  });

  const cacheKey = buildAiLookupCacheKey({
    entryName,
    lookupTerms,
    entryCategory,
    isOnline,
    allowGroundingFallback: shouldAllowGroundingFallback,
    localLimit: resolvedLocalLimit,
    onlinePageSize: resolvedOnlinePageSize,
    sourcePreferenceWeights,
    preferBrandMatches,
  });

  const cachedResult = getAiLookupSessionCacheValue(cacheKey);
  if (cachedResult) {
    return cloneLookupResult(cachedResult);
  }

  const primaryTerm = normalizeQuery(entryName);
  const strippedPrimaryTerm = normalizeQuery(
    stripQuantityForLookup(primaryTerm)
  );
  const spellingPrimaryTerm = normalizeQuery(
    normalizeFoodSpelling(strippedPrimaryTerm)
  );
  const cleanedLookupTerms = (Array.isArray(lookupTerms) ? lookupTerms : [])
    .flatMap((term) => {
      const stripped = normalizeQuery(stripQuantityForLookup(term));
      const normalizedSpelling = normalizeQuery(
        normalizeFoodSpelling(stripped)
      );
      return [stripped, normalizedSpelling];
    })
    .filter(Boolean);
  const primaryQueryForScoring =
    spellingPrimaryTerm || strippedPrimaryTerm || primaryTerm;
  const terms = dedupeTerms([
    strippedPrimaryTerm,
    spellingPrimaryTerm,
    primaryTerm,
    ...cleanedLookupTerms,
  ]).slice(0, 6);

  if (terms.length === 0) {
    const noQueryResult = {
      status: 'no_query',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      queryUsed: null,
      sourcesTried: [],
      fallbackUsed: false,
      matchedFood: null,
      errorsBySource: {},
      errorReasonsBySource: {},
      matchConfidence: 'low',
      matchScore: 0,
      weightedMatchScore: 0,
      confidenceComponents: {
        rawScore: 0,
        trustMultiplier: resolveSourceTrustMultiplier(FOOD_SEARCH_SOURCE.LOCAL),
        weightedScore: 0,
      },
      ...buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.NO_MATCH,
        decisionReason: LOOKUP_DECISION_REASON.NO_CLOSE_MATCH,
      }),
    };

    setAiLookupSessionCacheValue(cacheKey, noQueryResult);
    return cloneLookupResult(noQueryResult);
  }

  const resolvedDependencies = await loadDependencies({
    includeLocal: true,
    includeGrounding: true,
    dependencies,
  });

  const effectiveSourcePreferenceWeights =
    sourcePreferenceWeights ||
    (await getRagSourcePreferenceWeightsForCategory(
      entryCategory || 'uncategorized'
    ));

  const acceptedHistoryMatch = resolveAcceptedHistoryMatch({
    entryName,
    lookupTerms: terms,
    entryCategory,
    preferBrandMatches,
    sourcePreferenceWeights: effectiveSourcePreferenceWeights,
  });
  if (acceptedHistoryMatch?.candidate) {
    const historyResult = buildResolvedLookupResult({
      candidate: acceptedHistoryMatch.candidate,
      sourcesTried: [acceptedHistoryMatch.candidate.source],
      errorsBySource: {},
      errorReasonsBySource: {},
      fallbackUsed: false,
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
      decisionMeta: buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.ACCEPT_LOCAL,
        decisionReason: LOOKUP_DECISION_REASON.ACCEPTED_HISTORY_MATCH,
        dataQuality: acceptedHistoryMatch.candidate.dataQuality,
        acceptedFromHistory: true,
      }),
    });

    setAiLookupSessionCacheValue(cacheKey, historyResult);
    return cloneLookupResult(historyResult);
  }

  const sourcesTried: string[] = [];
  const errorsBySource: Record<string, string> = {};
  const errorReasonsBySource: Record<string, string> = {};
  let shouldForceGroundingFallback = false;

  const localCandidateGroups: Candidate[][] = [];
  if (!sourcesTried.includes(FOOD_SEARCH_SOURCE.LOCAL)) {
    sourcesTried.push(FOOD_SEARCH_SOURCE.LOCAL);
  }

  // Per-term lookups run in parallel (terms are capped at 6): the serial loop
  // used to cost one full round trip per term, which dominated retrieval
  // latency whenever a lookup escalated past local.
  const searchLocal =
    resolvedDependencies.searchLocal ?? (await loadSearchLocal());
  const localTermResults = await Promise.allSettled(
    terms.map((term) =>
      searchLocal({
        query: term,
        limit: resolvedLocalLimit,
        preferBrandMatches,
      })
    )
  );

  localTermResults.forEach((settled, termIndex) => {
    if (settled.status === 'fulfilled') {
      localCandidateGroups.push(
        collectTopCandidates({
          query: terms[termIndex],
          primaryQuery: primaryQueryForScoring,
          foods: settled.value,
          source: FOOD_SEARCH_SOURCE.LOCAL,
          preferBrandMatches,
          sourcePreferenceWeights: effectiveSourcePreferenceWeights,
        }).slice(0, 3)
      );
      return;
    }

    // First error wins so diagnostics stay deterministic under parallelism.
    if (!errorsBySource[FOOD_SEARCH_SOURCE.LOCAL]) {
      errorsBySource[FOOD_SEARCH_SOURCE.LOCAL] = toErrorMessage(
        settled.reason,
        'Local search failed.'
      );
      errorReasonsBySource[FOOD_SEARCH_SOURCE.LOCAL] =
        SOURCE_ERROR_REASON.LOCAL_SEARCH_FAILED;
    }
  });

  const { best: bestLocalCandidate, second: secondLocalCandidate } =
    pickTopCandidateAcrossTerms(localCandidateGroups);

  const localDecision = resolveLocalDecision({
    bestLocal: bestLocalCandidate,
    secondLocal: secondLocalCandidate,
    preferBrandMatches,
    acceptedHistoryMatch,
  });

  if (localDecision.decision === LOOKUP_DECISION.ACCEPT_LOCAL) {
    const localResult = buildResolvedLookupResult({
      candidate: bestLocalCandidate,
      sourcesTried,
      errorsBySource,
      errorReasonsBySource,
      fallbackUsed: false,
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
      decisionMeta: localDecision,
    });
    setAiLookupSessionCacheValue(cacheKey, localResult);
    return cloneLookupResult(localResult);
  }

  if (!isOnline) {
    const offlineReferenceCandidate = bestLocalCandidate;
    const offlineConfidence = resolveWeightedConfidence({
      score: Number(offlineReferenceCandidate?.score || 0),
      source: offlineReferenceCandidate?.source || FOOD_SEARCH_SOURCE.LOCAL,
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
    });
    const offlineResult = {
      status: offlineReferenceCandidate ? 'weak_match' : 'no_match',
      usedSource: offlineReferenceCandidate?.source || FOOD_SEARCH_SOURCE.LOCAL,
      queryUsed: offlineReferenceCandidate?.queryUsed || primaryTerm || null,
      sourcesTried,
      fallbackUsed: false,
      matchedFood: null,
      errorsBySource,
      errorReasonsBySource,
      matchConfidence: offlineConfidence.confidence,
      matchScore: Number(offlineReferenceCandidate?.score || 0),
      weightedMatchScore: offlineConfidence.weightedScore,
      confidenceComponents: {
        rawScore: offlineConfidence.rawScore,
        trustMultiplier: offlineConfidence.trustMultiplier,
        weightedScore: offlineConfidence.weightedScore,
      },
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
      ...buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.NO_MATCH,
        decisionReason: localDecision.decisionReason,
        dataQuality:
          offlineReferenceCandidate?.dataQuality || LOOKUP_DATA_QUALITY.MISSING,
      }),
    };

    setAiLookupSessionCacheValue(cacheKey, offlineResult);
    return cloneLookupResult(offlineResult);
  }

  const cloudCandidateGroups: Candidate[][] = [];
  if (!sourcesTried.includes(FOOD_SEARCH_SOURCE.CLOUD)) {
    sourcesTried.push(FOOD_SEARCH_SOURCE.CLOUD);
  }

  // Parallel per-term cloud searches — with up to 6 terms this replaces up to
  // 6 serial HTTP round trips per entry with one concurrent wave.
  const cloudTermResults = await Promise.allSettled(
    terms.map((term) =>
      resolvedDependencies.searchCloud(term, {
        page: 1,
        pageSize: resolvedOnlinePageSize,
      })
    )
  );

  cloudTermResults.forEach((settled, termIndex) => {
    if (settled.status === 'fulfilled') {
      const cloudFoods = Array.isArray(settled.value?.foods)
        ? settled.value.foods
        : [];
      cloudCandidateGroups.push(
        collectTopCandidates({
          query: terms[termIndex],
          primaryQuery: primaryQueryForScoring,
          foods: cloudFoods,
          source: FOOD_SEARCH_SOURCE.CLOUD,
          preferBrandMatches,
          sourcePreferenceWeights: effectiveSourcePreferenceWeights,
        }).slice(0, 3)
      );
      return;
    }

    if (shouldForceGroundingFallbackFromCloudError(settled.reason)) {
      shouldForceGroundingFallback = true;
    }
    if (!errorsBySource[FOOD_SEARCH_SOURCE.CLOUD]) {
      errorsBySource[FOOD_SEARCH_SOURCE.CLOUD] = toErrorMessage(
        settled.reason,
        'Online database search failed.'
      );
      errorReasonsBySource[FOOD_SEARCH_SOURCE.CLOUD] =
        SOURCE_ERROR_REASON.CLOUD_SEARCH_FAILED;
    }
  });

  const { best: bestCloudCandidate } =
    pickTopCandidateAcrossTerms(cloudCandidateGroups);

  const canAcceptCloud =
    bestCloudCandidate &&
    bestCloudCandidate.hasUsableData &&
    bestCloudCandidate.score >= LOCAL_ACCEPTANCE_POLICY.weakScore;
  const canRetainLocalAfterCloud =
    bestLocalCandidate &&
    bestLocalCandidate.hasUsableData &&
    bestLocalCandidate.score >= LOCAL_ACCEPTANCE_POLICY.dominantScore &&
    (!bestCloudCandidate ||
      bestLocalCandidate.score >= bestCloudCandidate.score);

  if (canRetainLocalAfterCloud) {
    const retainedLocalResult = buildResolvedLookupResult({
      candidate: bestLocalCandidate,
      sourcesTried,
      errorsBySource,
      errorReasonsBySource,
      fallbackUsed: false,
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
      decisionMeta: buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.ACCEPT_LOCAL,
        decisionReason: LOOKUP_DECISION_REASON.LOCAL_RETAINED_AFTER_CLOUD,
        dataQuality: bestLocalCandidate.dataQuality,
        escalationAttempted: true,
        escalationReason:
          localDecision.escalationReason || localDecision.decisionReason,
      }),
    });
    setAiLookupSessionCacheValue(cacheKey, retainedLocalResult);
    return cloneLookupResult(retainedLocalResult);
  }

  if (canAcceptCloud) {
    const cloudDecisionReason =
      localDecision.decisionReason === LOOKUP_DECISION_REASON.LOCAL_AMBIGUOUS
        ? LOOKUP_DECISION_REASON.CLOUD_RESOLVED_AMBIGUITY
        : localDecision.decisionReason === LOOKUP_DECISION_REASON.MISSING_MACROS
          ? LOOKUP_DECISION_REASON.CLOUD_COMPLETED_MISSING_MACROS
          : LOOKUP_DECISION_REASON.CLOUD_BETTER_MATCH;

    const cloudResult = buildResolvedLookupResult({
      candidate: bestCloudCandidate,
      sourcesTried,
      errorsBySource,
      errorReasonsBySource,
      fallbackUsed: true,
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
      decisionMeta: buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.TRY_CLOUD,
        decisionReason: cloudDecisionReason,
        dataQuality: bestCloudCandidate.dataQuality,
        escalationAttempted: true,
        escalationReason:
          localDecision.escalationReason || localDecision.decisionReason,
      }),
    });
    setAiLookupSessionCacheValue(cacheKey, cloudResult);
    return cloneLookupResult(cloudResult);
  }

  const shouldUseGrounding =
    shouldForceGroundingFallback ||
    !bestCloudCandidate ||
    !bestCloudCandidate.hasUsableData ||
    bestCloudCandidate.score < LOCAL_ACCEPTANCE_POLICY.weakScore;

  if (
    shouldUseGrounding &&
    shouldAllowGroundingFallback &&
    typeof resolvedDependencies.searchGrounded === 'function'
  ) {
    if (!sourcesTried.includes(FOOD_SEARCH_SOURCE.AI_WEB_SEARCH)) {
      sourcesTried.push(FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
    }

    const groundedQuery = terms[0] || primaryTerm;

    try {
      const groundedEstimate = await resolvedDependencies.searchGrounded(
        groundedQuery,
        undefined,
        AI_GROUNDED_LOOKUP_TIMEOUT_MS
      );

      if (groundedEstimate && hasUsablePer100g(groundedEstimate.per100g)) {
        const groundedScore = resolveGroundedScoreFromConfidence(
          groundedEstimate?.confidence
        );
        const groundedCandidate = buildCandidate({
          source: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
          queryUsed: groundedQuery,
          food: {
            name: groundedEstimate?.name || primaryTerm || groundedQuery,
            brand: null,
            category: null,
            subcategory: 'grounded_estimate',
            per100g: groundedEstimate.per100g,
          },
          score: groundedScore,
          sourcePreferenceWeights: effectiveSourcePreferenceWeights,
        });

        const groundedResult = buildResolvedLookupResult({
          candidate: groundedCandidate,
          sourcesTried,
          errorsBySource,
          errorReasonsBySource,
          fallbackUsed: true,
          sourcePreferenceWeights: effectiveSourcePreferenceWeights,
          decisionMeta: buildLookupDecisionMeta({
            decision: LOOKUP_DECISION.TRY_GROUNDING,
            decisionReason: LOOKUP_DECISION_REASON.GROUNDING_REQUIRED,
            dataQuality:
              groundedCandidate?.dataQuality ?? LOOKUP_DATA_QUALITY.MISSING,
            escalationAttempted: true,
            escalationReason:
              localDecision.escalationReason || localDecision.decisionReason,
          }),
        });

        setAiLookupSessionCacheValue(cacheKey, groundedResult);
        return cloneLookupResult(groundedResult);
      }
    } catch (error) {
      errorsBySource[FOOD_SEARCH_SOURCE.AI_WEB_SEARCH] = toErrorMessage(
        error,
        'Grounded web lookup failed.'
      );
      errorReasonsBySource[FOOD_SEARCH_SOURCE.AI_WEB_SEARCH] =
        resolveGroundingFailureReason(error);
    }
  }

  if (shouldUseGrounding && !shouldAllowGroundingFallback) {
    const groundingReferenceCandidate =
      bestCloudCandidate || bestLocalCandidate || null;
    const needsGroundingConfidence = resolveWeightedConfidence({
      score: Number(
        groundingReferenceCandidate?.score || LOCAL_ACCEPTANCE_POLICY.weakScore
      ),
      source: groundingReferenceCandidate?.source || FOOD_SEARCH_SOURCE.LOCAL,
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
    });

    const deferredGroundingResult = {
      status: 'needs_grounding',
      usedSource:
        groundingReferenceCandidate?.source || FOOD_SEARCH_SOURCE.LOCAL,
      queryUsed:
        groundingReferenceCandidate?.queryUsed ||
        terms[0] ||
        primaryTerm ||
        null,
      groundingQuery: terms[0] || primaryTerm || null,
      sourcesTried,
      fallbackUsed: sourcesTried.length > 1,
      matchedFood: null,
      errorsBySource,
      errorReasonsBySource,
      matchConfidence: needsGroundingConfidence.confidence,
      matchScore: Number(groundingReferenceCandidate?.score || 0),
      weightedMatchScore: needsGroundingConfidence.weightedScore,
      confidenceComponents: {
        rawScore: needsGroundingConfidence.rawScore,
        trustMultiplier: needsGroundingConfidence.trustMultiplier,
        weightedScore: needsGroundingConfidence.weightedScore,
      },
      sourcePreferenceWeights: effectiveSourcePreferenceWeights,
      ...buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.TRY_GROUNDING,
        decisionReason: LOOKUP_DECISION_REASON.GROUNDING_REQUIRED,
        dataQuality:
          groundingReferenceCandidate?.dataQuality ||
          LOOKUP_DATA_QUALITY.MISSING,
        escalationAttempted: true,
        escalationReason:
          localDecision.escalationReason || localDecision.decisionReason,
      }),
    };

    setAiLookupSessionCacheValue(cacheKey, deferredGroundingResult);
    return cloneLookupResult(deferredGroundingResult);
  }

  const noMatchReferenceCandidate = bestCloudCandidate || bestLocalCandidate;
  const lowConfidence = resolveWeightedConfidence({
    score: Number(noMatchReferenceCandidate?.score || 0),
    source: noMatchReferenceCandidate?.source || FOOD_SEARCH_SOURCE.LOCAL,
    sourcePreferenceWeights: effectiveSourcePreferenceWeights,
  });

  const noMatchResult = {
    status: noMatchReferenceCandidate ? 'weak_match' : 'no_match',
    usedSource: noMatchReferenceCandidate?.source || FOOD_SEARCH_SOURCE.LOCAL,
    queryUsed: noMatchReferenceCandidate?.queryUsed || null,
    sourcesTried,
    fallbackUsed: sourcesTried.length > 1,
    matchedFood: null,
    errorsBySource,
    errorReasonsBySource,
    matchConfidence: lowConfidence.confidence,
    matchScore: Number(noMatchReferenceCandidate?.score || 0),
    weightedMatchScore: lowConfidence.weightedScore,
    confidenceComponents: {
      rawScore: lowConfidence.rawScore,
      trustMultiplier: lowConfidence.trustMultiplier,
      weightedScore: lowConfidence.weightedScore,
    },
    sourcePreferenceWeights: effectiveSourcePreferenceWeights,
    ...buildLookupDecisionMeta({
      decision: LOOKUP_DECISION.NO_MATCH,
      decisionReason: shouldUseGrounding
        ? LOOKUP_DECISION_REASON.CLOUD_NO_CLOSE_MATCH
        : LOOKUP_DECISION_REASON.CLOUD_NO_BETTER_MATCH,
      dataQuality:
        noMatchReferenceCandidate?.dataQuality || LOOKUP_DATA_QUALITY.MISSING,
      escalationAttempted: true,
      escalationReason:
        localDecision.escalationReason || localDecision.decisionReason,
    }),
  };

  setAiLookupSessionCacheValue(cacheKey, noMatchResult);
  return cloneLookupResult(noMatchResult);
};

export const resolveAiGroundedBatch = async ({
  requests = [],
  timeoutMs,
  dependencies = {},
}: {
  requests?: Partial<GroundingRequest>[] | null;
  timeoutMs?: number;
  dependencies?: FoodSearchDependencies;
} = {}): Promise<Record<string, FoodLookupResult>> => {
  const resolvedTimeoutMs = Number.isFinite(Number(timeoutMs))
    ? Math.max(1000, Math.round(Number(timeoutMs)))
    : AI_GROUNDED_BATCH_TIMEOUT_MS;

  const normalizedRequests = Array.isArray(requests)
    ? requests
        .map((request) => ({
          entryKey: String(request?.entryKey || '').trim(),
          entryName: String(request?.entryName || '').trim(),
          groundingQuery: String(
            request?.groundingQuery || request?.entryName || ''
          ).trim(),
          sourcesTried: Array.isArray(request?.sourcesTried)
            ? [...request.sourcesTried]
            : [],
          errorsBySource:
            request?.errorsBySource &&
            typeof request.errorsBySource === 'object'
              ? { ...request.errorsBySource }
              : {},
          errorReasonsBySource:
            request?.errorReasonsBySource &&
            typeof request.errorReasonsBySource === 'object'
              ? { ...request.errorReasonsBySource }
              : {},
          sourcePreferenceWeights:
            request?.sourcePreferenceWeights &&
            typeof request.sourcePreferenceWeights === 'object'
              ? request.sourcePreferenceWeights
              : null,
        }))
        .filter((request) => request.entryKey && request.groundingQuery)
    : [];

  if (normalizedRequests.length === 0) {
    return {};
  }

  const resolvedDependencies = await loadDependencies({
    includeLocal: false,
    includeGrounding: true,
    includeGroundingBatch: true,
    dependencies,
  });

  const withGroundingSource = normalizedRequests.map((request) => ({
    ...request,
    sourcesTried: request.sourcesTried.includes(
      FOOD_SEARCH_SOURCE.AI_WEB_SEARCH
    )
      ? request.sourcesTried
      : [...request.sourcesTried, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH],
  }));

  const resolveSuccess = (
    request: GroundingRequest,
    estimate: GroundedEstimate
  ): FoodLookupResult => {
    const groundedScore = resolveGroundedScoreFromConfidence(
      estimate?.confidence
    );
    const weightedConfidence = resolveWeightedConfidence({
      score: groundedScore,
      source: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
      sourcePreferenceWeights: request.sourcePreferenceWeights,
    });

    return {
      status: 'resolved',
      usedSource: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
      queryUsed: request.groundingQuery,
      sourcesTried: request.sourcesTried,
      fallbackUsed: true,
      matchedFood: {
        name: estimate?.name || request.entryName || request.groundingQuery,
        brand: null,
        category: null,
        subcategory: 'grounded_estimate',
        per100g: buildMatchedFoodPer100g(estimate?.per100g),
      },
      errorsBySource: request.errorsBySource,
      errorReasonsBySource: request.errorReasonsBySource,
      matchConfidence: estimate?.confidence || weightedConfidence.confidence,
      matchScore: groundedScore,
      weightedMatchScore: weightedConfidence.weightedScore,
      confidenceComponents: {
        rawScore: weightedConfidence.rawScore,
        trustMultiplier: weightedConfidence.trustMultiplier,
        weightedScore: weightedConfidence.weightedScore,
      },
      ...buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.TRY_GROUNDING,
        decisionReason: LOOKUP_DECISION_REASON.GROUNDING_REQUIRED,
        dataQuality: LOOKUP_DATA_QUALITY.COMPLETE,
        escalationAttempted: true,
        escalationReason: LOOKUP_DECISION_REASON.GROUNDING_REQUIRED,
      }),
    };
  };

  const resolveFailure = (
    request: GroundingRequest,
    errorOrMessage: unknown,
    reasonCode?: string
  ): FoodLookupResult => {
    const errorMessage =
      typeof errorOrMessage === 'string'
        ? errorOrMessage
        : toErrorMessage(errorOrMessage, 'Grounded web lookup failed.');
    const failureReason =
      reasonCode ||
      (typeof errorOrMessage === 'string'
        ? SOURCE_ERROR_REASON.GROUNDING_INVALID_RESPONSE
        : resolveGroundingFailureReason(errorOrMessage));

    const errorsBySource = {
      ...request.errorsBySource,
      [FOOD_SEARCH_SOURCE.AI_WEB_SEARCH]: errorMessage,
    };
    const errorReasonsBySource = {
      ...request.errorReasonsBySource,
      [FOOD_SEARCH_SOURCE.AI_WEB_SEARCH]: failureReason,
    };

    const lowConfidence = resolveWeightedConfidence({
      score: 0,
      source: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
      sourcePreferenceWeights: request.sourcePreferenceWeights,
    });

    return {
      status: 'no_match',
      usedSource: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
      queryUsed: request.groundingQuery,
      sourcesTried: request.sourcesTried,
      fallbackUsed: true,
      matchedFood: null,
      errorsBySource,
      errorReasonsBySource,
      matchConfidence: lowConfidence.confidence,
      matchScore: 0,
      weightedMatchScore: lowConfidence.weightedScore,
      confidenceComponents: {
        rawScore: lowConfidence.rawScore,
        trustMultiplier: lowConfidence.trustMultiplier,
        weightedScore: lowConfidence.weightedScore,
      },
      ...buildLookupDecisionMeta({
        decision: LOOKUP_DECISION.NO_MATCH,
        decisionReason: LOOKUP_DECISION_REASON.CLOUD_NO_CLOSE_MATCH,
        dataQuality: LOOKUP_DATA_QUALITY.MISSING,
        escalationAttempted: true,
        escalationReason: LOOKUP_DECISION_REASON.GROUNDING_REQUIRED,
      }),
    };
  };

  const { searchGrounded, searchGroundedBatch } = resolvedDependencies;

  try {
    if (typeof searchGroundedBatch === 'function') {
      // The batch LLM call carries at most RAG_GROUNDING_BATCH_MAX_NAMES
      // names. Requests beyond one batch are chunked into parallel waves so
      // a full RAG_MAX_DEFERRED_GROUNDING_ENTRIES batch resolves every entry
      // instead of silently failing everything past the first wave (the
      // timing invariant budgets for exactly these waves).
      const chunkSize = Math.max(
        1,
        Math.min(RAG_GROUNDING_BATCH_MAX_NAMES, withGroundingSource.length)
      );
      const chunks: GroundingRequest[][] = [];
      for (
        let offset = 0;
        offset < withGroundingSource.length;
        offset += chunkSize
      ) {
        chunks.push(withGroundingSource.slice(offset, offset + chunkSize));
      }

      const chunkSettled = await Promise.allSettled(
        chunks.map((chunk) =>
          searchGroundedBatch(
            chunk.map((request) => request.groundingQuery),
            undefined,
            resolvedTimeoutMs
          )
        )
      );

      const resultsByEntryKey: [string, FoodLookupResult][] = [];
      chunks.forEach((chunk, waveIndex) => {
        const settled = chunkSettled[waveIndex];

        chunk.forEach((request, indexInChunk) => {
          if (settled.status !== 'fulfilled') {
            resultsByEntryKey.push([
              request.entryKey,
              resolveFailure(request, settled.reason || null),
            ]);
            return;
          }

          const estimates = Array.isArray(settled.value?.estimates)
            ? settled.value.estimates
            : [];
          const estimate = estimates[indexInChunk]?.estimate || null;

          if (estimate?.per100g && typeof estimate.per100g === 'object') {
            resultsByEntryKey.push([
              request.entryKey,
              resolveSuccess(request, estimate),
            ]);
            return;
          }

          resultsByEntryKey.push([
            request.entryKey,
            resolveFailure(
              request,
              'Grounded lookup returned no usable nutrition data for this entry.',
              SOURCE_ERROR_REASON.GROUNDING_INVALID_RESPONSE
            ),
          ]);
        });
      });

      return Object.fromEntries(resultsByEntryKey);
    }

    if (typeof searchGrounded === 'function') {
      const settledResults = await Promise.allSettled(
        withGroundingSource.map((request) =>
          searchGrounded(request.groundingQuery, undefined, resolvedTimeoutMs)
        )
      );

      return Object.fromEntries(
        withGroundingSource.map((request, index) => {
          const settled = settledResults[index];
          if (
            settled?.status === 'fulfilled' &&
            settled.value?.per100g &&
            typeof settled.value.per100g === 'object'
          ) {
            return [request.entryKey, resolveSuccess(request, settled.value)];
          }

          return [
            request.entryKey,
            resolveFailure(
              request,
              settled?.status === 'rejected' ? settled.reason : null
            ),
          ];
        })
      );
    }

    return Object.fromEntries(
      withGroundingSource.map((request) => [
        request.entryKey,
        resolveFailure(
          request,
          'Grounded lookup is unavailable.',
          SOURCE_ERROR_REASON.GROUNDING_UNKNOWN
        ),
      ])
    );
  } catch (error) {
    return Object.fromEntries(
      withGroundingSource.map((request) => [
        request.entryKey,
        resolveFailure(request, error),
      ])
    );
  }
};

// Per-100g derivation used when no verified lookup exists: micro nutrients from
// the AI extraction are rescaled to per-100g so the shared scaling helper can
// later convert them to the entry's actual gram amount. Null = untracked.
const derivePer100gNutrient = (value: unknown, grams: number) => {
  if (value == null || value === '') {
    return null;
  }
  if (grams > 0) {
    return ((Number(value) || 0) * 100) / grams;
  }
  return Number(value) || 0;
};

export const resolveAiFoodEntry = async ({
  entry,
  isOnline = true,
  lookupMeta = null,
  dependencies = {},
}: {
  entry?: AiFoodEntry | null;
  isOnline?: boolean;
  lookupMeta?: AiLookupMeta | null;
  dependencies?: FoodSearchDependencies;
} = {}): Promise<{
  verifiedEntry: AiFoodEntry | null;
  lookupMeta: AiLookupMeta | null;
}> => {
  if (!entry || typeof entry !== 'object') {
    return {
      verifiedEntry: null,
      lookupMeta: null,
    };
  }

  const resolvedLookupMeta =
    lookupMeta ||
    (await resolveAiFoodLookup({
      entryName: entry.name,
      lookupTerms: Array.isArray(entry.lookupTerms) ? entry.lookupTerms : [],
      isOnline,
      dependencies,
    }));

  const gramsResolution = resolveEntryGrams(entry, {
    fallbackGrams: 100,
  });
  const grams = gramsResolution.grams;

  const lookupPer100g =
    resolvedLookupMeta?.status === 'resolved' && grams > 0
      ? resolvedLookupMeta.matchedFood?.per100g
      : null;
  const hasLookupPer100g = Boolean(lookupPer100g);

  const fallbackVerificationUsed = !hasLookupPer100g;
  const originalConfidence = hasLookupPer100g
    ? resolvedLookupMeta?.matchConfidence || 'high'
    : entry?.confidence || 'medium';
  const fallbackPenaltyConfidence =
    resolveConfidencePenalty(originalConfidence);

  const baseConfidenceScore = hasLookupPer100g
    ? Number(resolvedLookupMeta?.weightedMatchScore) ||
      resolveConfidenceScore(resolvedLookupMeta?.matchConfidence || 'medium')
    : resolveConfidenceScore(originalConfidence);
  const confidencePenaltyMultiplier = fallbackVerificationUsed
    ? AI_CONFIDENCE_FALLBACK_PENALTY_MULTIPLIER
    : 1;
  const confidenceScore = Number(
    Math.max(
      0,
      Math.min(1, baseConfidenceScore * confidencePenaltyMultiplier)
    ).toFixed(4)
  );

  const basePer100g = lookupPer100g
    ? lookupPer100g
    : {
        calories:
          grams > 0
            ? ((Number(entry?.calories) || 0) * 100) / grams
            : Number(entry?.calories) || 0,
        protein:
          grams > 0
            ? ((Number(entry?.protein) || 0) * 100) / grams
            : Number(entry?.protein) || 0,
        carbs:
          grams > 0
            ? ((Number(entry?.carbs) || 0) * 100) / grams
            : Number(entry?.carbs) || 0,
        fats:
          grams > 0
            ? ((Number(entry?.fats) || 0) * 100) / grams
            : Number(entry?.fats) || 0,
        fiber: derivePer100gNutrient(entry?.fiber, grams),
        sodium: derivePer100gNutrient(entry?.sodium, grams),
        saturatedFats: derivePer100gNutrient(entry?.saturatedFats, grams),
        sugars: derivePer100gNutrient(entry?.sugars, grams),
      };

  const scaledMacros = scaleMacrosFromPer100g(basePer100g, grams);

  const baseAssumptions = Array.isArray(entry?.assumptions)
    ? entry.assumptions
    : [];
  const baseVerifiedEntry = {
    name: String(entry?.name || '').trim() || 'Food entry',
    grams,
    calories: scaledMacros.calories,
    protein: scaledMacros.protein,
    carbs: scaledMacros.carbs,
    fats: scaledMacros.fats,
    fiber: scaledMacros.fiber ?? null,
    sodium: scaledMacros.sodium ?? null,
    saturatedFats: scaledMacros.saturatedFats ?? null,
    sugars: scaledMacros.sugars ?? null,
    microNutrientsSource: hasLookupPer100g
      ? 'lookup_per100g'
      : 'derived_from_entry_nutrients',
    confidence: hasLookupPer100g
      ? resolvedLookupMeta?.matchConfidence || 'high'
      : fallbackPenaltyConfidence,
    confidenceScore,
    rationale: entry?.rationale || null,
    assumptions: baseAssumptions,
    lookupTerms: Array.isArray(entry?.lookupTerms) ? entry.lookupTerms : [],
    ...(entry?.category ? { category: entry.category } : {}),
    source: hasLookupPer100g
      ? resolvedLookupMeta?.usedSource || FOOD_SEARCH_SOURCE.LOCAL
      : 'estimate',
    portionResolutionMethod: gramsResolution.method,
    portionAssumed: gramsResolution.assumed,
  };

  const nutritionIntegrity = checkEntryNutritionIntegrity(baseVerifiedEntry);
  const verifiedEntry = nutritionIntegrity.valid
    ? baseVerifiedEntry
    : {
        ...baseVerifiedEntry,
        nutritionIntegrityIssue: true,
        nutritionIntegrityReason: nutritionIntegrity.reason,
        assumptions: [
          ...baseAssumptions,
          'Calories and macros did not align closely; review before logging.',
        ],
      };

  return {
    verifiedEntry,
    lookupMeta: {
      ...(resolvedLookupMeta && typeof resolvedLookupMeta === 'object'
        ? resolvedLookupMeta
        : {}),
      matchConfidence: hasLookupPer100g
        ? resolvedLookupMeta?.matchConfidence || 'high'
        : fallbackPenaltyConfidence,
      originalMatchConfidence: originalConfidence,
      penalizedMatchConfidence: fallbackVerificationUsed
        ? fallbackPenaltyConfidence
        : null,
      confidenceScore,
      confidencePenaltyMultiplier,
      confidencePenaltyApplied: fallbackVerificationUsed,
      confidencePenaltyReason: fallbackVerificationUsed
        ? 'deterministic_macro_fallback'
        : null,
      verificationFallbackUsed: fallbackVerificationUsed,
      verificationMethod: fallbackVerificationUsed
        ? 'derived_per100g_rescale'
        : 'lookup_per100g',
      fallbackDerivedPer100g: fallbackVerificationUsed,
    },
  };
};

export const searchFoodsHierarchically = async ({
  mode = 'local',
  query = '',
  category = null,
  subcategory = null,
  sortBy = 'name',
  sortOrder = 'asc',
  limit = 500,
  onlinePage = 1,
  onlinePageSize = 20,
  dependencies = {},
}: LocalSearchOptions & OnlineSearchOptions & { mode?: string } = {}) => {
  // Legacy wrapper kept for compatibility while call sites migrate.
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(
      '[deprecated] searchFoodsHierarchically is a legacy wrapper. Prefer searchFoodsLocal/searchFoodsOnline directly.'
    );
  }

  if (mode === 'online') {
    return searchFoodsOnline({
      query,
      onlinePage: onlinePage || 1,
      onlinePageSize,
      dependencies,
    });
  }

  return searchFoodsLocal({
    query,
    category,
    subcategory,
    sortBy,
    sortOrder,
    limit,
    dependencies,
  });
};
