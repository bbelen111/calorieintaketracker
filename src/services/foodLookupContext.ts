import {
  FOOD_SEARCH_SOURCE,
  resolveAiFoodLookup,
  resolveAiGroundedBatch,
  resolveSourceTrustMultiplier,
} from './foodSearch.ts';
import { getRagSourcePreferenceWeightsForCategory } from './ragTelemetry.ts';
import { mapWithConcurrencyLimit } from '../utils/concurrency.ts';
import {
  DEFAULT_ERROR_REASON_BY_SOURCE,
  FOOD_LOOKUP_ERROR_REASONS,
  getLookupErrorRecoveryHint as resolveCanonicalRecoveryHint,
  getLookupErrorReasonMessage as resolveCanonicalReasonMessage,
} from './foodLookupReasons.ts';
import { RAG_TIMING } from './ragBudget.ts';
import type {
  AiFoodEntry,
  AiLookupMeta,
  FoodLookupContext,
  FoodLookupResult,
  SourceWeights,
} from '../types/ai.ts';
import type { NutrientKey } from '../types/food.ts';
import type { AiFoodLookupOptions, GroundingRequest } from './foodSearch.ts';

type LookupMeta = FoodLookupResult & { entryName: string | null };
type ReasonCode = string | null | undefined;
/** A lookup error may say which source failed. */
type SourceError = Error & { failedSource?: string };

export interface LookupContextOptions {
  allowGroundingFallback?: boolean;
  enableDeferredGrounding?: boolean;
  localLimit?: number;
  onlinePageSize?: number;
  sourcePreferenceWeights?: SourceWeights | null;
}

interface ResolveContextOptions {
  messageId?: string | null;
  entries?: AiFoodEntry[] | null;
  isOnline?: boolean;
  lookupOptions?: LookupContextOptions | null;
  groundedBatchTimeoutMs?: number;
  resolveLookup?: (
    options: AiFoodLookupOptions
  ) => Promise<Partial<FoodLookupResult> | null>;
  resolveGroundedBatch?: (options: {
    requests: GroundingRequest[];
    timeoutMs: number;
  }) => Promise<Record<string, Partial<FoodLookupResult>> | null>;
}

const LOOKUP_CONCURRENCY_LIMIT = 10;

export const getLookupErrorReasonMessage = (
  reasonCode: ReasonCode
): string | null => resolveCanonicalReasonMessage(reasonCode);

export const getLookupErrorRecoveryHint = (
  reasonCode: ReasonCode
): string | null => resolveCanonicalRecoveryHint(reasonCode);

export const getLookupErrorReasonsRegistry = () =>
  Object.freeze({ ...FOOD_LOOKUP_ERROR_REASONS });

export const normalizeAiLookupResult = (
  result: Partial<FoodLookupResult> | null | undefined,
  { entryName = '' }: { entryName?: string | null } = {}
): LookupMeta => {
  const normalizedSource = result?.usedSource || FOOD_SEARCH_SOURCE.LOCAL;

  return {
    status: result?.status || 'no_match',

    usedSource: normalizedSource,

    sourcesTried: Array.isArray(result?.sourcesTried)
      ? result.sourcesTried
      : [],

    fallbackUsed: Boolean(result?.fallbackUsed),

    queryUsed: typeof result?.queryUsed === 'string' ? result.queryUsed : null,

    matchConfidence: result?.matchConfidence || 'low',

    matchScore: Number.isFinite(result?.matchScore) ? result.matchScore : 0,

    weightedMatchScore: Number.isFinite(result?.weightedMatchScore)
      ? result.weightedMatchScore
      : 0,

    confidenceComponents:
      result?.confidenceComponents &&
      typeof result.confidenceComponents === 'object'
        ? {
            rawScore: Number(result.confidenceComponents.rawScore) || 0,

            trustMultiplier:
              Number(result.confidenceComponents.trustMultiplier) ||
              resolveSourceTrustMultiplier(normalizedSource),

            weightedScore:
              Number(result.confidenceComponents.weightedScore) || 0,
          }
        : {
            rawScore: Number.isFinite(result?.matchScore)
              ? result.matchScore
              : 0,

            trustMultiplier: resolveSourceTrustMultiplier(normalizedSource),

            weightedScore: Number.isFinite(result?.weightedMatchScore)
              ? result.weightedMatchScore
              : 0,
          },

    sourcePreferenceWeights:
      result?.sourcePreferenceWeights &&
      typeof result.sourcePreferenceWeights === 'object'
        ? { ...result.sourcePreferenceWeights }
        : null,

    decision:
      typeof result?.decision === 'string' ? result.decision : 'no_match',

    decisionReason:
      typeof result?.decisionReason === 'string' ? result.decisionReason : null,

    dataQuality:
      typeof result?.dataQuality === 'string' ? result.dataQuality : 'missing',

    acceptedFromHistory: Boolean(result?.acceptedFromHistory),

    escalationAttempted: Boolean(result?.escalationAttempted),

    escalationReason:
      typeof result?.escalationReason === 'string'
        ? result.escalationReason
        : null,

    matchedFood: result?.matchedFood
      ? {
          name: result.matchedFood.name,

          brand: result.matchedFood.brand || null,

          category: result.matchedFood.category || null,

          subcategory: result.matchedFood.subcategory || null,

          per100g:
            result.matchedFood.per100g &&
            typeof result.matchedFood.per100g === 'object'
              ? {
                  calories: Number(result.matchedFood.per100g.calories) || 0,

                  protein: Number(result.matchedFood.per100g.protein) || 0,

                  carbs: Number(result.matchedFood.per100g.carbs) || 0,

                  fats: Number(result.matchedFood.per100g.fats) || 0,

                  // Micro passthrough is null-preserving: a nutrient the
                  // lookup source did not provide stays absent, so
                  // verification keeps it untracked instead of zero-filling.
                  ...Object.fromEntries(
                    (
                      [
                        'fiber',
                        'sodium',
                        'saturatedFats',
                        'sugars',
                      ] as NutrientKey[]
                    )
                      .filter((key) => {
                        const raw = result.matchedFood!.per100g![
                          key
                        ] as unknown;
                        return (
                          raw != null &&
                          raw !== '' &&
                          Number.isFinite(Number(raw))
                        );
                      })
                      .map((key) => [
                        key,
                        Number(result.matchedFood!.per100g![key]),
                      ])
                  ),
                }
              : null,
        }
      : null,

    errorsBySource: result?.errorsBySource || {},

    errorReasonsBySource: result?.errorReasonsBySource || {},

    entryName: String(entryName || '').trim() || null,
  };
};

const buildLookupErrorMeta = (
  error: unknown,

  entryName = '',

  failedSource: string = FOOD_SEARCH_SOURCE.LOCAL
): LookupMeta => {
  const reasonCode =
    DEFAULT_ERROR_REASON_BY_SOURCE[failedSource] || 'local_search_failed';

  return {
    status: 'error',

    usedSource: failedSource,

    sourcesTried: [failedSource],

    fallbackUsed: false,

    queryUsed: String(entryName || '').trim() || null,

    matchConfidence: 'low',

    decision: 'no_match',

    decisionReason: reasonCode,

    dataQuality: 'missing',

    acceptedFromHistory: false,

    escalationAttempted: false,

    escalationReason: null,

    matchScore: 0,

    weightedMatchScore: 0,

    confidenceComponents: {
      rawScore: 0,

      trustMultiplier: resolveSourceTrustMultiplier(failedSource),

      weightedScore: 0,
    },

    matchedFood: null,

    errorsBySource: {
      [failedSource]: (error as Error | null)?.message || 'AI lookup failed.',
    },

    errorReasonsBySource: {
      [failedSource]: reasonCode,
    },

    entryName: String(entryName || '').trim() || null,
  };
};

const resolveEntryLookupTerms = (entry: AiFoodEntry | null) => {
  if (Array.isArray(entry?.lookupTerms)) {
    return entry.lookupTerms;
  }

  if (Array.isArray(entry?.lookup_queries)) {
    return entry.lookup_queries;
  }

  return [];
};

const STABLE_ENTRY_TOKEN_PATTERN = /:([a-z0-9]{4,16})$/;

/** Deterministic short token (6 hex chars) derived from an entry name. */
export const buildLookupContextStableToken = (
  value: unknown
): string | null => {
  const normalized = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 16);

  if (!normalized) {
    return null;
  }

  let hash = 0;
  for (let index = 0; index < normalized.length; index += 1) {
    hash = (hash << 5) - hash + normalized.charCodeAt(index);
    hash |= 0;
  }

  return (hash >>> 0).toString(36).slice(0, 6);
};

/**
 * Builds the key used to attach lookup metadata to a chat entry.
 *
 * The optional `entryName` appends a deterministic stable token
 * (`msgId::index:token`) so metadata can still be correlated to the entry it
 * belongs to even if entry ordering shifts within the same assistant message.
 * Two-argument callers keep the historical positional key format unchanged.
 */
export const buildLookupContextEntryKey = (
  messageId: unknown,
  index: unknown,
  entryName: unknown = ''
): string => {
  const normalizedMessageId = String(messageId || '').trim();
  const normalizedIndex = Math.max(0, Math.floor(Number(index) || 0));

  const base = normalizedMessageId
    ? `${encodeURIComponent(normalizedMessageId)}::${normalizedIndex}`
    : `::${normalizedIndex}`;

  const token = buildLookupContextStableToken(entryName);
  return token ? `${base}:${token}` : base;
};

const stripLookupContextToken = (entryKey: unknown) =>
  String(entryKey || '')
    .trim()
    .replace(STABLE_ENTRY_TOKEN_PATTERN, '');

export const parseLookupContextEntryKeyMessageId = (
  entryKey: unknown
): string | null => {
  const normalizedKey = String(entryKey || '').trim();
  if (!normalizedKey) {
    return null;
  }

  const keyWithoutToken = stripLookupContextToken(normalizedKey);
  const separatorIndex = keyWithoutToken.lastIndexOf('::');
  if (separatorIndex <= 0) {
    return normalizedKey;
  }

  const encodedMessageId = keyWithoutToken.slice(0, separatorIndex).trim();
  if (!encodedMessageId) {
    return null;
  }

  try {
    return decodeURIComponent(encodedMessageId);
  } catch {
    return encodedMessageId;
  }
};

export const parseLookupContextEntryKeyIndex = (
  entryKey: unknown
): number | null => {
  const normalizedKey = String(entryKey || '').trim();
  if (!normalizedKey) {
    return null;
  }

  const keyWithoutToken = stripLookupContextToken(normalizedKey);
  const separatorIndex = keyWithoutToken.lastIndexOf('::');
  if (separatorIndex < 0) {
    return null;
  }

  const rawIndex = keyWithoutToken.slice(separatorIndex + 2).trim();
  const parsed = Number(rawIndex);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
};

export const parseLookupContextEntryKeyStableToken = (
  entryKey: unknown
): string | null => {
  const match = STABLE_ENTRY_TOKEN_PATTERN.exec(String(entryKey || '').trim());
  return match ? match[1] : null;
};

export const resolveFoodLookupContext = async ({
  messageId,

  entries = [],

  isOnline = true,

  lookupOptions = {},

  groundedBatchTimeoutMs,

  resolveLookup = resolveAiFoodLookup,

  resolveGroundedBatch = resolveAiGroundedBatch,
}: ResolveContextOptions = {}): Promise<FoodLookupContext> => {
  const normalizedMessageId = String(messageId || '').trim();

  if (!normalizedMessageId || !Array.isArray(entries) || entries.length === 0) {
    return {};
  }

  const normalizedLookupOptions =
    lookupOptions && typeof lookupOptions === 'object' ? lookupOptions : {};

  const shouldAllowGroundingFallback =
    typeof normalizedLookupOptions.allowGroundingFallback === 'boolean'
      ? normalizedLookupOptions.allowGroundingFallback
      : false;

  const shouldEnableDeferredGrounding =
    typeof normalizedLookupOptions.enableDeferredGrounding === 'boolean'
      ? normalizedLookupOptions.enableDeferredGrounding
      : true;

  // Hoisted per-category source-preference weights: the lookup service used
  // to re-read the telemetry aggregate once per entry; one read per unique
  // category is enough (the resolver accepts the same `sourcePreferenceWeights`
  // argument either way). Caller-provided weights short-circuit the hoist.
  const callerSourcePreferenceWeights =
    normalizedLookupOptions.sourcePreferenceWeights &&
    typeof normalizedLookupOptions.sourcePreferenceWeights === 'object'
      ? normalizedLookupOptions.sourcePreferenceWeights
      : null;
  // Keyed by category, holding the in-flight PROMISE: entries run under a
  // concurrency limit, so caching the resolved value would let two workers
  // for the same category each start their own read.
  const weightsByCategory: Map<string, Promise<SourceWeights>> = new Map();

  const resolveSourcePreferenceWeightsForCategory = async (
    category: unknown
  ) => {
    if (callerSourcePreferenceWeights) {
      return callerSourcePreferenceWeights;
    }

    const categoryKey = String(category || '')
      .trim()
      .toLowerCase();

    if (!weightsByCategory.has(categoryKey)) {
      weightsByCategory.set(
        categoryKey,
        getRagSourcePreferenceWeightsForCategory(categoryKey)
      );
    }

    return weightsByCategory.get(categoryKey);
  };

  const pairs = await mapWithConcurrencyLimit(
    entries,

    LOOKUP_CONCURRENCY_LIMIT,

    async (entry, index): Promise<[string, AiLookupMeta]> => {
      const entryKey = buildLookupContextEntryKey(
        normalizedMessageId,
        index,
        entry?.name
      );

      const entryName = String(entry?.name || '').trim();

      if (!entryName) {
        return [
          entryKey,

          buildLookupErrorMeta(null, entryName, FOOD_SEARCH_SOURCE.LOCAL),
        ];
      }

      try {
        const result = await resolveLookup({
          entryName,

          lookupTerms: resolveEntryLookupTerms(entry),

          entryCategory: entry?.category || null,

          isOnline,

          allowGroundingFallback: shouldAllowGroundingFallback,

          localLimit: normalizedLookupOptions.localLimit,

          onlinePageSize: normalizedLookupOptions.onlinePageSize,

          sourcePreferenceWeights:
            await resolveSourcePreferenceWeightsForCategory(entry?.category),
        });

        return [entryKey, normalizeAiLookupResult(result, { entryName })];
      } catch (error) {
        const failedSource =
          (error as SourceError)?.failedSource &&
          (Object.values(FOOD_SEARCH_SOURCE) as string[]).includes(
            (error as SourceError).failedSource!
          )
            ? (error as SourceError).failedSource!
            : FOOD_SEARCH_SOURCE.LOCAL;

        return [entryKey, buildLookupErrorMeta(error, entryName, failedSource)];
      }
    }
  );

  const contextByKey: FoodLookupContext = Object.fromEntries(pairs);

  if (
    !isOnline ||
    !shouldEnableDeferredGrounding ||
    typeof resolveGroundedBatch !== 'function'
  ) {
    return contextByKey;
  }

  const deferredGroundingRequests = Object.entries(contextByKey)

    .filter(([, meta]) => meta?.status === 'needs_grounding')

    .map(([entryKey, meta]) => ({
      entryKey,

      entryName: meta.entryName || '',

      groundingQuery: meta.queryUsed || meta.entryName || '',

      sourcesTried: Array.isArray(meta.sourcesTried) ? meta.sourcesTried : [],

      errorsBySource:
        meta.errorsBySource && typeof meta.errorsBySource === 'object'
          ? meta.errorsBySource
          : {},

      errorReasonsBySource:
        meta.errorReasonsBySource &&
        typeof meta.errorReasonsBySource === 'object'
          ? meta.errorReasonsBySource
          : {},

      sourcePreferenceWeights:
        meta.sourcePreferenceWeights &&
        typeof meta.sourcePreferenceWeights === 'object'
          ? meta.sourcePreferenceWeights
          : null,
    }));

  if (deferredGroundingRequests.length === 0) {
    return contextByKey;
  }

  const groundedResultsByKey = await resolveGroundedBatch({
    requests: deferredGroundingRequests,

    timeoutMs: Number.isFinite(Number(groundedBatchTimeoutMs))
      ? Math.max(1000, Math.round(Number(groundedBatchTimeoutMs)))
      : RAG_TIMING.groundingBatchMs,
  });

  Object.entries(groundedResultsByKey || {}).forEach(([entryKey, result]) => {
    if (!Object.prototype.hasOwnProperty.call(contextByKey, entryKey)) {
      return;
    }

    const merged = normalizeAiLookupResult(result, {
      entryName: contextByKey[entryKey]?.entryName || '',
    });

    contextByKey[entryKey] = merged;
  });

  return contextByKey;
};
