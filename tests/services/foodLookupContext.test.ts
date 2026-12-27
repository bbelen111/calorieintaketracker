import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildLookupContextEntryKey,
  getLookupErrorReasonMessage,
  getLookupErrorRecoveryHint,
  normalizeAiLookupResult,
  parseLookupContextEntryKeyMessageId,
  resolveFoodLookupContext,
} from '../../src/services/foodLookupContext.ts';
import { FOOD_SEARCH_SOURCE } from '../../src/services/foodSearch.ts';
import type {
  AiFoodEntry,
  FoodLookupResult,
  MatchedFood,
} from '../../src/types/ai.ts';

test('normalizeAiLookupResult returns normalized safe shape', () => {
  const result = normalizeAiLookupResult(
    {
      status: 'resolved',
      usedSource: FOOD_SEARCH_SOURCE.CLOUD,
      sourcesTried: ['local', 'cloud'],
      fallbackUsed: true,
      queryUsed: 'cacao tablet',
      matchConfidence: 'high',
      matchScore: 0.91,
      weightedMatchScore: 0.89,
      confidenceComponents: {
        rawScore: 0.91,
        trustMultiplier: 0.98,
        weightedScore: 0.89,
      },
      decision: 'try_cloud',
      decisionReason: 'cloud_better_match',
      dataQuality: 'complete',
      acceptedFromHistory: false,
      escalationAttempted: true,
      escalationReason: 'weak_local_match',
      matchedFood: {
        name: 'Cacao Tablet',
        brand: 'Local Brand',
        category: 'fats',
        subcategory: 'cacao',
        per100g: {
          calories: 400,
          protein: 12,
          carbs: 30,
          fats: 25,
        },
      },
      errorsBySource: {},
      errorReasonsBySource: {
        [FOOD_SEARCH_SOURCE.CLOUD]: 'cloud_search_failed',
      },
    },
    { entryName: 'tableya' }
  );

  assert.equal(result.status, 'resolved');
  assert.equal(result.usedSource, FOOD_SEARCH_SOURCE.CLOUD);
  assert.equal(result.matchConfidence, 'high');
  assert.equal(result.weightedMatchScore, 0.89);
  assert.equal(result.decision, 'try_cloud');
  assert.equal(result.decisionReason, 'cloud_better_match');
  assert.equal(result.dataQuality, 'complete');
  assert.equal(result.escalationAttempted, true);
  assert.equal(result.confidenceComponents?.trustMultiplier, 0.98);
  assert.equal(result.matchedFood?.name, 'Cacao Tablet');
  assert.equal(
    result.errorReasonsBySource[FOOD_SEARCH_SOURCE.CLOUD],
    'cloud_search_failed'
  );
  assert.equal(result.entryName, 'tableya');
});

test('getLookupErrorReasonMessage returns user-facing labels for known reason codes', () => {
  assert.equal(
    getLookupErrorReasonMessage('grounding_safety_blocked'),
    'Web search was blocked by safety checks.'
  );
  assert.equal(
    getLookupErrorReasonMessage('grounding_network_error'),
    'Web search hit a connection problem.'
  );
  assert.equal(
    getLookupErrorReasonMessage('grounding_quota_exhausted'),
    "We've reached the current web lookup limit. Please try again later."
  );
  assert.equal(getLookupErrorReasonMessage('unknown_reason_code'), null);
});

test('getLookupErrorRecoveryHint returns actionable suggestions for known reason codes', () => {
  assert.equal(
    getLookupErrorRecoveryHint('grounding_network_error'),
    'Check your internet connection, then retry.'
  );
  assert.equal(
    getLookupErrorRecoveryHint('grounding_rate_limit'),
    'Wait a moment, then retry.'
  );
  assert.equal(
    getLookupErrorRecoveryHint('grounding_quota_exhausted'),
    'Try again later, or enter nutrition manually for now.'
  );
  assert.equal(
    getLookupErrorRecoveryHint('cloud_search_aborted'),
    'No action needed — we found a better match.'
  );
  assert.equal(getLookupErrorRecoveryHint('unknown_reason_code'), null);
});

test('resolveFoodLookupContext returns keyed lookup metadata for entries', async () => {
  const context = await resolveFoodLookupContext({
    messageId: 'assistant-1',
    isOnline: true,
    entries: [
      { name: 'Chicken breast', lookupTerms: ['grilled chicken breast'] },
      { name: 'White rice' },
    ] as AiFoodEntry[],
    resolveLookup: async ({ entryName }) => {
      if (entryName!.toLowerCase().includes('chicken')) {
        return {
          status: 'resolved',
          usedSource: FOOD_SEARCH_SOURCE.LOCAL,
          sourcesTried: ['local'],
          fallbackUsed: false,
          queryUsed: 'grilled chicken breast',
          matchConfidence: 'high',
          matchScore: 0.92,
          matchedFood: {
            name: 'Chicken Breast',
            category: 'protein',
            subcategory: 'poultry',
            per100g: {
              calories: 165,
              protein: 31,
              carbs: 0,
              fats: 3.6,
            },
          },
          errorsBySource: {},
        } as Partial<FoodLookupResult>;
      }

      return {
        status: 'no_match',
        usedSource: FOOD_SEARCH_SOURCE.LOCAL,
        sourcesTried: ['local'],
        fallbackUsed: false,
        queryUsed: entryName,
        matchConfidence: 'low',
        matchScore: 0.24,
        matchedFood: null,
        errorsBySource: {},
      } as Partial<FoodLookupResult>;
    },
  });

  const chickenKey = buildLookupContextEntryKey(
    'assistant-1',
    0,
    'Chicken breast'
  );
  const riceKey = buildLookupContextEntryKey('assistant-1', 1, 'White rice');
  assert.deepEqual(Object.keys(context), [chickenKey, riceKey]);
  assert.equal(context[chickenKey].status, 'resolved');
  assert.equal(context[chickenKey].matchConfidence, 'high');
  assert.equal(context[riceKey].status, 'no_match');
});

test('resolveFoodLookupContext returns empty object for invalid input', async () => {
  const context = await resolveFoodLookupContext({
    messageId: '',
    entries: [{ name: 'Eggs' }] as AiFoodEntry[],
    resolveLookup: async () => {
      throw new Error('should not execute');
    },
  });

  assert.deepEqual(context, {});
});

test('resolveFoodLookupContext preserves successful siblings when one entry lookup fails', async () => {
  const context = await resolveFoodLookupContext({
    messageId: 'assistant-2',
    isOnline: true,
    entries: [
      { name: 'Chicken breast' },
      { name: 'Unknown snack' },
    ] as AiFoodEntry[],
    resolveLookup: async ({ entryName }) => {
      if (entryName === 'Unknown snack') {
        throw new Error('lookup timeout');
      }

      return {
        status: 'resolved',
        usedSource: FOOD_SEARCH_SOURCE.LOCAL,
        sourcesTried: ['local'],
        fallbackUsed: false,
        queryUsed: entryName,
        matchConfidence: 'high',
        matchScore: 0.9,
        weightedMatchScore: 0.9,
        decision: 'accept_local',
        decisionReason: 'strong_local_match',
        dataQuality: 'complete',
        acceptedFromHistory: false,
        escalationAttempted: false,
        escalationReason: null,
        confidenceComponents: {
          rawScore: 0.9,
          trustMultiplier: 1,
          weightedScore: 0.9,
        },
        matchedFood: {
          name: 'Chicken Breast',
          category: 'protein',
          subcategory: 'poultry',
          per100g: {
            calories: 165,
            protein: 31,
            carbs: 0,
            fats: 3.6,
          },
        },
        errorsBySource: {},
      } as Partial<FoodLookupResult>;
    },
  });

  const chickenKey = buildLookupContextEntryKey(
    'assistant-2',
    0,
    'Chicken breast'
  );
  const snackKey = buildLookupContextEntryKey(
    'assistant-2',
    1,
    'Unknown snack'
  );
  assert.equal(context[chickenKey].status, 'resolved');
  assert.equal(context[chickenKey].matchConfidence, 'high');
  assert.equal(context[chickenKey].decision, 'accept_local');
  assert.equal(context[chickenKey].decisionReason, 'strong_local_match');
  assert.equal(context[snackKey].status, 'error');
  assert.equal(
    context[snackKey].errorsBySource![FOOD_SEARCH_SOURCE.LOCAL],
    'lookup timeout'
  );
  assert.equal(
    context[snackKey].errorReasonsBySource![FOOD_SEARCH_SOURCE.LOCAL],
    'local_search_failed'
  );
});

test('resolveFoodLookupContext resolves deferred grounding entries in one batched call', async () => {
  let groundedBatchCalls = 0;
  const kuloloKey = buildLookupContextEntryKey('assistant-3', 0, 'Kulolo');
  const ubeKey = buildLookupContextEntryKey('assistant-3', 1, 'Ube Halaya');

  const context = await resolveFoodLookupContext({
    messageId: 'assistant-3',
    isOnline: true,
    entries: [{ name: 'Kulolo' }, { name: 'Ube Halaya' }] as AiFoodEntry[],
    resolveLookup: async ({ entryName }) => ({
      status: 'needs_grounding',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      sourcesTried: [FOOD_SEARCH_SOURCE.LOCAL, FOOD_SEARCH_SOURCE.CLOUD],
      fallbackUsed: false,
      queryUsed: entryName,
      matchConfidence: 'low',
      matchScore: 0,
      weightedMatchScore: 0,
      decision: 'try_grounding',
      decisionReason: 'grounding_required',
      dataQuality: 'missing',
      acceptedFromHistory: false,
      escalationAttempted: true,
      escalationReason: 'no_close_match',
      matchedFood: null,
      errorsBySource: {},
      errorReasonsBySource: {},
    }),
    resolveGroundedBatch: async ({ requests }) => {
      groundedBatchCalls += 1;
      assert.equal(requests.length, 2);

      return {
        [kuloloKey]: {
          status: 'resolved',
          usedSource: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
          sourcesTried: [
            FOOD_SEARCH_SOURCE.LOCAL,
            FOOD_SEARCH_SOURCE.CLOUD,
            FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
          ],
          fallbackUsed: true,
          queryUsed: 'Kulolo',
          matchConfidence: 'low',
          matchScore: 0.55,
          weightedMatchScore: 0.41,
          decision: 'try_grounding',
          decisionReason: 'grounding_required',
          dataQuality: 'complete',
          acceptedFromHistory: false,
          escalationAttempted: true,
          escalationReason: 'no_close_match',
          confidenceComponents: {
            rawScore: 0.55,
            trustMultiplier: 0.75,
            weightedScore: 0.41,
          },
          matchedFood: {
            name: 'Kulolo',
            per100g: {
              calories: 250,
              protein: 1,
              carbs: 55,
              fats: 2,
            },
          },
          errorsBySource: {},
          errorReasonsBySource: {},
        },
        [ubeKey]: {
          status: 'resolved',
          usedSource: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
          sourcesTried: [
            FOOD_SEARCH_SOURCE.LOCAL,
            FOOD_SEARCH_SOURCE.CLOUD,
            FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
          ],
          fallbackUsed: true,
          queryUsed: 'Ube Halaya',
          matchConfidence: 'low',
          matchScore: 0.55,
          weightedMatchScore: 0.41,
          confidenceComponents: {
            rawScore: 0.55,
            trustMultiplier: 0.75,
            weightedScore: 0.41,
          },
          matchedFood: {
            name: 'Ube Halaya',
            per100g: {
              calories: 280,
              protein: 3,
              carbs: 48,
              fats: 9,
            },
          },
          errorsBySource: {},
          errorReasonsBySource: {},
        },
      } as Record<string, Partial<FoodLookupResult>>;
    },
  });

  assert.equal(groundedBatchCalls, 1);
  assert.equal(context[kuloloKey].status, 'resolved');
  assert.equal(context[kuloloKey].usedSource, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
  assert.equal(context[ubeKey].status, 'resolved');
  assert.equal(context[ubeKey].matchedFood?.name, 'Ube Halaya');
});

test('resolveFoodLookupContext fast mode can skip deferred grounding batch', async () => {
  let groundedBatchCalls = 0;

  const context = await resolveFoodLookupContext({
    messageId: 'assistant-fast',
    isOnline: true,
    lookupOptions: {
      enableDeferredGrounding: false,
      allowGroundingFallback: false,
    },
    entries: [{ name: 'Kulolo' }] as AiFoodEntry[],
    resolveLookup: async () => ({
      status: 'needs_grounding',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      sourcesTried: [FOOD_SEARCH_SOURCE.LOCAL, FOOD_SEARCH_SOURCE.CLOUD],
      fallbackUsed: false,
      queryUsed: 'Kulolo',
      matchConfidence: 'low',
      matchScore: 0,
      weightedMatchScore: 0,
      matchedFood: null,
      errorsBySource: {},
      errorReasonsBySource: {},
    }),
    resolveGroundedBatch: async () => {
      groundedBatchCalls += 1;
      return {};
    },
  });

  assert.equal(groundedBatchCalls, 0);
  const kuloloKey = buildLookupContextEntryKey('assistant-fast', 0, 'Kulolo');
  assert.equal(context[kuloloKey].status, 'needs_grounding');
});

test('normalizeAiLookupResult preserves provided micro nutrients and drops untracked ones', () => {
  const result = normalizeAiLookupResult(
    {
      status: 'resolved',
      usedSource: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
      matchConfidence: 'low',
      matchedFood: {
        name: 'Kulolo',
        per100g: {
          calories: 250,
          protein: 1,
          carbs: 55,
          fats: 2,
          fiber: 1.4,
          sodium: 30,
        },
      } as MatchedFood,
    },
    { entryName: 'kulolo' }
  );

  assert.equal(result.matchedFood?.per100g?.fiber, 1.4);
  assert.equal(result.matchedFood?.per100g?.sodium, 30);
  // Untracked micros stay absent so verification keeps them untracked.
  assert.equal(result.matchedFood?.per100g?.sugars, undefined);
  assert.equal(result.matchedFood?.per100g?.saturatedFats, undefined);
});

test('resolveFoodLookupContext hoists source-preference weights per unique category', async () => {
  const receivedWeights: {
    entryName?: string;
    sourcePreferenceWeights?: unknown;
  }[] = [];
  const seenCategoryWeights = [];

  await resolveFoodLookupContext({
    messageId: 'assistant-weights',
    isOnline: true,
    entries: [
      { name: 'Chicken breast', category: 'protein' },
      { name: 'White rice', category: 'protein' },
      { name: 'Kulolo', category: 'fats' },
    ] as AiFoodEntry[],
    resolveLookup: async ({ entryName, sourcePreferenceWeights }) => {
      receivedWeights.push({ entryName, sourcePreferenceWeights });
      return {
        status: 'resolved',
        usedSource: FOOD_SEARCH_SOURCE.LOCAL,
        sourcesTried: ['local'],
        queryUsed: entryName,
        matchConfidence: 'high',
        matchScore: 0.9,
        matchedFood: null,
        errorsBySource: {},
      };
    },
  });

  // Same category -> the exact same weights object (one telemetry read);
  // different category -> its own resolution.
  const proteinWeightsA = receivedWeights.find(
    (item) => item.entryName === 'Chicken breast'
  )?.sourcePreferenceWeights;
  const proteinWeightsB = receivedWeights.find(
    (item) => item.entryName === 'White rice'
  )?.sourcePreferenceWeights;
  const fatsWeights = receivedWeights.find(
    (item) => item.entryName === 'Kulolo'
  )?.sourcePreferenceWeights;

  assert.ok(proteinWeightsA && typeof proteinWeightsA === 'object');
  assert.equal(proteinWeightsA, proteinWeightsB);
  assert.ok(fatsWeights && fatsWeights !== proteinWeightsA);
  assert.equal(seenCategoryWeights.length, 0);
});

test('resolveFoodLookupContext uses collision-safe key format for hyphenated ids', async () => {
  const context = await resolveFoodLookupContext({
    messageId: 'msg-1-0',
    entries: [{ name: 'Eggs' }] as AiFoodEntry[],
    resolveLookup: async () => ({
      status: 'no_match',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      sourcesTried: [FOOD_SEARCH_SOURCE.LOCAL],
      fallbackUsed: false,
      queryUsed: 'Eggs',
      matchConfidence: 'low',
      matchScore: 0,
      weightedMatchScore: 0,
      matchedFood: null,
      errorsBySource: {},
      errorReasonsBySource: {},
    }),
  });

  const eggsKey = buildLookupContextEntryKey('msg-1-0', 0, 'Eggs');
  assert.ok(Object.prototype.hasOwnProperty.call(context, eggsKey));
});

test('lookup context key helpers round-trip encoded message ids safely', () => {
  const entryKey = buildLookupContextEntryKey('assistant msg:1/alpha', 7);

  assert.equal(entryKey, 'assistant%20msg%3A1%2Falpha::7');
  assert.equal(
    parseLookupContextEntryKeyMessageId(entryKey),
    'assistant msg:1/alpha'
  );
});
