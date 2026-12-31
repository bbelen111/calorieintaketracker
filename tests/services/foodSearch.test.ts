import test from 'node:test';
import assert from 'node:assert/strict';

import {
  dedupeExtractedFoodEntries,
  FOOD_SEARCH_SOURCE,
  recordAcceptedAiFoodLookup,
  resetAcceptedAiLookupReuseCache,
  resetAiLookupSessionCache,
  resolveAiGroundedBatch,
  resolveAiFoodEntry,
  resolveAiFoodLookup,
  searchFoodsLocal,
  searchFoodsOnline,
} from '../../src/services/foodSearch.ts';
import type { FoodItem, OnlineFood } from '../../src/types/food.ts';
import type {
  GroundedBatch,
  GroundedEstimate,
  MatchedFood,
} from '../../src/types/ai.ts';

import type { CatalogSearchOptions } from '../../src/services/foodCatalog.ts';
import type { FoodSearchDependencies } from '../../src/services/foodSearch.ts';

/** An upstream failure as the services throw it. */
type StatusError = Error & { status?: number; details?: { error: string } };

test.beforeEach(() => {
  resetAiLookupSessionCache();
  resetAcceptedAiLookupReuseCache();
});

test('searchFoodsLocal returns local results only', async () => {
  const calls: string[] = [];

  const result = await searchFoodsLocal({
    query: 'chicken',
    dependencies: {
      searchLocal: async () => {
        calls.push('local');
        return [{ id: 'local_1', name: 'Chicken Breast' }] as FoodItem[];
      },
      searchCloud: async () => {
        calls.push('cloud');
        return {
          foods: [{ id: 'usda_1', name: 'Chicken Product' }] as OnlineFood[],
        };
      },
    },
  });

  assert.deepEqual(calls, ['local']);
  assert.equal(result.source, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.results.length, 1);
});

test('searchFoodsLocal includes pinned foods not present in base local results', async () => {
  const result = await searchFoodsLocal({
    query: '',
    limit: 1,
    pinnedFoodIds: ['food_honey'],
    dependencies: {
      searchLocal: async () =>
        [{ id: 'food_almonds', name: 'Roasted Honey Almonds' }] as FoodItem[],
      getFoodsByIds: async (ids) => {
        assert.deepEqual(ids, ['food_honey']);
        return [{ id: 'food_honey', name: 'Honey' }] as FoodItem[];
      },
      searchCloud: async () => ({ foods: [] }),
    },
  });

  assert.equal(result.source, FOOD_SEARCH_SOURCE.LOCAL);
  assert.deepEqual(
    result.results.map((food) => food.id),
    ['food_honey', 'food_almonds']
  );
  assert.equal(result.localOffset, 0);
  assert.equal(result.nextOffset, 1);
  assert.equal(result.localRowsCount, 1);
  assert.equal(result.hasMoreLocal, true);
});

test('searchFoodsLocal supports offset pagination and skips pinned hydration on later pages', async () => {
  const calls: string[] = [];

  const result = await searchFoodsLocal({
    query: 'honey',
    limit: 2,
    offset: 2,
    pinnedFoodIds: ['food_honey'],
    dependencies: {
      searchLocal: async ({ offset }) => {
        calls.push(`local:${offset}`);
        return [{ id: 'food_3', name: 'Honey Oats' }] as FoodItem[];
      },
      getFoodsByIds: async () => {
        calls.push('pinned');
        return [{ id: 'food_honey', name: 'Honey' }] as FoodItem[];
      },
      searchCloud: async () => ({ foods: [] }),
    },
  });

  assert.deepEqual(calls, ['local:2']);
  assert.deepEqual(
    result.results.map((food) => food.id),
    ['food_3']
  );
  assert.equal(result.localOffset, 2);
  assert.equal(result.nextOffset, 3);
  assert.equal(result.localRowsCount, 1);
  assert.equal(result.hasMoreLocal, false);
});

test('searchFoodsOnline uses CLOUD results', async () => {
  const result = await searchFoodsOnline({
    query: 'rare snack',
    dependencies: {
      searchCloud: async () => ({
        foods: [{ id: 'usda_1', name: 'Rare Snack' }] as OnlineFood[],
      }),
    },
  });

  assert.equal(result.source, FOOD_SEARCH_SOURCE.CLOUD);
  assert.equal(result.fallbackUsed, false);
  assert.deepEqual(result.sourcesTried, ['cloud']);
  assert.equal(result.results[0].id, 'usda_1');
});

test('searchFoodsOnline returns empty for short queries', async () => {
  const result = await searchFoodsOnline({
    query: 'a',
    dependencies: {
      searchCloud: async () => ({ foods: [{ id: 'usda_1' }] as OnlineFood[] }),
    },
  });

  assert.equal(result.results.length, 0);
  assert.equal(result.source, FOOD_SEARCH_SOURCE.CLOUD);
  assert.deepEqual(result.sourcesTried, []);
});

test('searchFoodsOnline records source errors', async () => {
  const result = await searchFoodsOnline({
    query: 'cereal',
    dependencies: {
      searchCloud: async () => {
        throw new Error('cloud down');
      },
    },
  });

  assert.equal(result.results.length, 0);
  assert.deepEqual(result.sourcesTried, ['cloud']);
  assert.equal(result.errorsBySource[FOOD_SEARCH_SOURCE.CLOUD], 'cloud down');
});

test('resolveAiFoodLookup keeps strong local match without online fallback', async () => {
  const calls: string[] = [];

  const result = await resolveAiFoodLookup({
    entryName: 'chicken breast',
    isOnline: true,
    dependencies: {
      searchLocal: async () => {
        calls.push('local');
        return [
          {
            id: 'local_chicken',
            name: 'Chicken Breast',
            category: 'protein',
            per100g: { calories: 165, protein: 31, carbs: 0, fats: 3.6 },
          },
          {
            id: 'local_other',
            name: 'Rice',
            category: 'carbs',
            per100g: { calories: 130, protein: 2.7, carbs: 28, fats: 0.3 },
          },
        ] as FoodItem[];
      },
      searchCloud: async () => {
        calls.push('cloud');
        return {
          foods: [
            {
              id: 'usda_1',
              name: 'Chicken Product',
              per100g: { calories: 170, protein: 28, carbs: 1, fats: 5 },
            },
          ] as OnlineFood[],
        };
      },
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.matchConfidence, 'high');
  assert.equal(result!.decision, 'accept_local');
  assert.equal(result!.decisionReason, 'strong_local_match');
  assert.equal(result!.matchedFood?.name, 'Chicken Breast');
  assert.equal(result!.confidenceComponents?.trustMultiplier, 1);
  assert.ok(result!.weightedMatchScore >= result!.matchScore - 0.0001);
  assert.deepEqual(calls, ['local']);
});

test('resolveAiFoodLookup prioritizes branded result when query has explicit brand intent', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'heinz ketchup',
    lookupTerms: ['heinz tomato ketchup'],
    isOnline: false,
    dependencies: {
      searchLocal: async () =>
        [
          {
            id: 'local_generic',
            name: 'Tomato Ketchup',
            brand: null,
            per100g: { calories: 112, protein: 1.3, carbs: 26, fats: 0.2 },
          },
          {
            id: 'local_brand',
            name: 'Tomato Ketchup',
            brand: 'Heinz',
            per100g: { calories: 112, protein: 1.3, carbs: 26, fats: 0.2 },
          },
        ] as FoodItem[],
      searchCloud: async () => ({ foods: [] }),
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.matchedFood?.brand, 'Heinz');
});

test('resolveAiFoodLookup keeps generic result for non-branded query intent', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'ketchup',
    lookupTerms: ['tomato ketchup'],
    isOnline: false,
    dependencies: {
      searchLocal: async () =>
        [
          {
            id: 'local_generic',
            name: 'Ketchup',
            brand: null,
            per100g: { calories: 112, protein: 1.3, carbs: 26, fats: 0.2 },
          },
          {
            id: 'local_brand',
            name: 'Heinz Condiment',
            brand: 'Heinz',
            per100g: { calories: 112, protein: 1.3, carbs: 26, fats: 0.2 },
          },
        ] as FoodItem[],
      searchCloud: async () => ({ foods: [] }),
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.matchedFood?.name, 'Ketchup');
});

test('resolveAiFoodLookup forwards brand preference hint to local search dependency', async () => {
  const receivedPreferBrandMatches: (boolean | undefined)[] = [];

  await resolveAiFoodLookup({
    entryName: 'coca cola zero',
    isOnline: false,
    dependencies: {
      searchLocal: async ({ preferBrandMatches }) => {
        receivedPreferBrandMatches.push(preferBrandMatches);
        return [
          { id: 'local_1', name: 'Coca Cola Zero', brand: 'Coca Cola' },
        ] as FoodItem[];
      },
      searchCloud: async () => ({ foods: [] }),
    },
  });

  assert.equal(receivedPreferBrandMatches.length > 0, true);
  assert.equal(receivedPreferBrandMatches.every(Boolean), true);
});

test('resolveAiFoodLookup uses online fallback when local match is weak', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'tableya',
    lookupTerms: ['cacao tablet'],
    isOnline: true,
    dependencies: {
      searchLocal: async ({ query }: CatalogSearchOptions) => {
        if (query === 'tableya') {
          return [
            {
              id: 'local_wrong',
              name: 'Maple Syrup',
              category: 'carbs',
              per100g: { calories: 260, protein: 0, carbs: 67, fats: 0 },
            },
          ] as FoodItem[];
        }
        return [];
      },
      searchCloud: async () => ({
        foods: [
          {
            id: 'cloud_match',
            name: 'Cacao Tablet',
            category: 'fats',
            per100g: { calories: 400, protein: 12, carbs: 30, fats: 25 },
          },
        ] as OnlineFood[],
      }),
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.CLOUD);
  assert.equal(result!.matchedFood?.name, 'Cacao Tablet');
  assert.equal(result!.queryUsed, 'cacao tablet');
  assert.equal(result!.fallbackUsed, true);
  assert.equal(result!.escalationAttempted, true);
  assert.equal(result!.escalationReason, 'no_close_match');
  assert.equal(result!.confidenceComponents?.trustMultiplier, 0.98);
  assert.ok(result!.weightedMatchScore <= result!.matchScore);
});

test('resolveAiFoodLookup ranking respects source preference weights', async () => {
  const dependencies: FoodSearchDependencies = {
    searchLocal: async () =>
      [
        {
          id: 'local_match',
          name: 'Coconut Water',
          per100g: { calories: 19, protein: 0.7, carbs: 3.7, fats: 0.2 },
        },
      ] as FoodItem[],
    searchCloud: async () => ({
      foods: [
        {
          id: 'cloud_match',
          name: 'Coconut Water Beverage',
          per100g: { calories: 20, protein: 0.6, carbs: 4, fats: 0.1 },
        },
      ] as OnlineFood[],
    }),
  };

  const result = await resolveAiFoodLookup({
    entryName: 'coconut water',
    lookupTerms: ['coconut water drink'],
    isOnline: true,
    sourcePreferenceWeights: {
      local: 0.85,
      cloud: 1.15,
      ai_web_search: 1,
      estimate: 1,
    },
    dependencies,
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.decisionReason, 'strong_local_match');
});

test('resolveAiFoodLookup hard-reuses previously accepted match and bypasses CLOUD', async () => {
  const cloudCalls: string[] = [];

  recordAcceptedAiFoodLookup({
    entry: {
      name: 'Chicken Breast',
      lookupTerms: ['grilled chicken breast'],
      category: 'protein',
    },
    lookupMeta: {
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      queryUsed: 'grilled chicken breast',
      matchScore: 0.94,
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
      } as MatchedFood,
    },
  });

  const result = await resolveAiFoodLookup({
    entryName: 'Chicken Breast',
    lookupTerms: ['grilled chicken breast'],
    entryCategory: 'protein',
    isOnline: true,
    dependencies: {
      searchLocal: async () => {
        throw new Error('local should not run when accepted history matches');
      },
      searchCloud: async () => {
        cloudCalls.push('cloud');
        return { foods: [] };
      },
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.acceptedFromHistory, true);
  assert.equal(result!.decisionReason, 'accepted_history_match');
  assert.deepEqual(cloudCalls, []);
});

test('resolveAiFoodLookup accepts a usable local match without CLOUD', async () => {
  const calls: string[] = [];

  const result = await resolveAiFoodLookup({
    entryName: 'plain yogurt greek style',
    isOnline: true,
    dependencies: {
      searchLocal: async () => {
        calls.push('local');
        return [
          {
            id: 'local_1',
            name: 'Plain Yogurt Greek Style',
            per100g: { calories: 59, protein: 10, carbs: 3.6, fats: 0.4 },
          },
          {
            id: 'local_2',
            name: 'Fruit Yogurt',
            per100g: { calories: 90, protein: 4, carbs: 15, fats: 1 },
          },
        ] as FoodItem[];
      },
      searchCloud: async () => {
        calls.push('cloud');
        return { foods: [] };
      },
    },
  });

  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.decision, 'accept_local');
  assert.deepEqual(calls, ['local']);
});

test('resolveAiFoodLookup escalates ambiguous local candidates to CLOUD', async () => {
  const calls: string[] = [];

  const result = await resolveAiFoodLookup({
    entryName: 'protein bar',
    isOnline: true,
    dependencies: {
      searchLocal: async () => {
        calls.push('local');
        return [
          {
            id: 'local_1',
            name: 'Protein Bar Chocolate',
            per100g: { calories: 380, protein: 30, carbs: 35, fats: 12 },
          },
          {
            id: 'local_2',
            name: 'Protein Bar Choco',
            per100g: { calories: 390, protein: 29, carbs: 34, fats: 13 },
          },
        ] as FoodItem[];
      },
      searchCloud: async () => {
        calls.push('cloud');
        return {
          foods: [
            {
              id: 'usda_1',
              name: 'Protein Bar',
              per100g: { calories: 385, protein: 30, carbs: 34, fats: 12 },
            },
          ] as OnlineFood[],
        };
      },
    },
  });

  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.CLOUD);
  assert.equal(result!.decisionReason, 'cloud_resolved_ambiguity');
  assert.equal(result!.escalationReason, 'local_ambiguous');
  assert.deepEqual(calls, ['local', 'cloud']);
});

test('resolveAiFoodLookup escalates strong local name match with missing per100g data', async () => {
  const calls: string[] = [];

  const result = await resolveAiFoodLookup({
    entryName: 'kimchi',
    isOnline: true,
    dependencies: {
      searchLocal: async () => {
        calls.push('local');
        return [
          { id: 'local_1', name: 'Kimchi', per100g: null },
        ] as unknown as FoodItem[];
      },
      searchCloud: async () => {
        calls.push('cloud');
        return {
          foods: [
            {
              id: 'usda_1',
              name: 'Kimchi',
              per100g: { calories: 15, protein: 1.1, carbs: 2.4, fats: 0.5 },
            },
          ] as OnlineFood[],
        };
      },
    },
  });

  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.CLOUD);
  assert.equal(result!.decisionReason, 'cloud_completed_missing_macros');
  assert.equal(result!.escalationReason, 'missing_macros');
  assert.deepEqual(calls, ['local', 'cloud']);
});

test('resolveAiFoodLookup falls back to grounded web lookup when local and CLOUD miss', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'rare local dessert',
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({ foods: [] }),
      searchGrounded: async () =>
        ({
          name: 'Rare Local Dessert',
          per100g: {
            calories: 320,
            protein: 4,
            carbs: 45,
            fats: 14,
          },
          confidence: 'low',
        }) as GroundedEstimate,
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
  assert.equal(result!.matchedFood?.name, 'Rare Local Dessert');
  assert.equal(result!.matchedFood?.per100g?.calories, 320);
  assert.equal(result!.fallbackUsed, true);
  assert.equal(result!.decision, 'try_grounding');
  assert.equal(result!.decisionReason, 'grounding_required');
  assert.equal(result!.confidenceComponents?.trustMultiplier, 0.75);
  assert.ok(result!.weightedMatchScore < result!.matchScore);
});

test('resolveAiFoodLookup can defer grounding when fallback is disabled', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'rare local dessert',
    isOnline: true,
    allowGroundingFallback: false,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({ foods: [] }),
      searchGrounded: async () =>
        ({
          name: 'Rare Local Dessert',
          per100g: {
            calories: 320,
            protein: 4,
            carbs: 45,
            fats: 14,
          },
          confidence: 'low',
        }) as GroundedEstimate,
    },
  });

  assert.equal(result!.status, 'needs_grounding');
  assert.equal(result!.matchedFood, null);
  assert.equal(result!.queryUsed, 'rare local dessert');
});

test('resolveAiGroundedBatch resolves multiple entries from one batched lookup call', async () => {
  let batchCalls = 0;

  const result = await resolveAiGroundedBatch({
    requests: [
      {
        entryKey: 'assistant-1-0',
        entryName: 'kulolo',
        groundingQuery: 'kulolo',
        sourcesTried: ['local', 'cloud'],
      },
      {
        entryKey: 'assistant-1-1',
        entryName: 'ube halaya',
        groundingQuery: 'ube halaya',
        sourcesTried: ['local', 'cloud'],
      },
    ],
    dependencies: {
      searchGroundedBatch: async (queries) => {
        batchCalls += 1;
        assert.deepEqual(queries, ['kulolo', 'ube halaya']);
        return {
          estimates: [
            {
              requestedFoodName: 'kulolo',
              estimate: {
                name: 'Kulolo',
                per100g: { calories: 250, protein: 1.2, carbs: 55, fats: 2.1 },
                confidence: 'low',
              },
            },
            {
              requestedFoodName: 'ube halaya',
              estimate: {
                name: 'Ube Halaya',
                per100g: { calories: 280, protein: 3.1, carbs: 48, fats: 8.5 },
                confidence: 'low',
              },
            },
          ],
        } as GroundedBatch;
      },
    },
  });

  assert.equal(batchCalls, 1);
  assert.equal(result['assistant-1-0'].status, 'resolved');
  assert.equal(
    result['assistant-1-0'].usedSource,
    FOOD_SEARCH_SOURCE.AI_WEB_SEARCH
  );
  assert.equal(result['assistant-1-0'].matchedFood?.name, 'Kulolo');
  assert.equal(result['assistant-1-1'].status, 'resolved');
  assert.equal(result['assistant-1-1'].matchedFood?.name, 'Ube Halaya');
});

test('resolveAiGroundedBatch forwards timeout from quality options to batch dependency', async () => {
  let capturedTimeout = null;

  await resolveAiGroundedBatch({
    timeoutMs: 12345,
    requests: [
      {
        entryKey: 'assistant-10-0',
        entryName: 'kulolo',
        groundingQuery: 'kulolo',
      },
    ],
    dependencies: {
      searchGroundedBatch: async (_queries, _signal, timeoutMs) => {
        capturedTimeout = timeoutMs;
        return {
          estimates: [
            {
              requestedFoodName: 'kulolo',
              estimate: {
                name: 'Kulolo',
                per100g: {
                  calories: 250,
                  protein: 1,
                  carbs: 55,
                  fats: 2,
                },
              },
            },
          ],
        } as GroundedBatch;
      },
    },
  });

  assert.equal(capturedTimeout, 12345);
});

test('resolveAiFoodLookup forces grounded fallback when CLOUD fails with rate limit', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'banana',
    isOnline: true,
    dependencies: {
      searchLocal: async () =>
        [
          {
            id: 'local_partial',
            name: 'Banana Chips',
            category: 'carbs',
          },
        ] as FoodItem[],
      searchCloud: async () => {
        const error = new Error('Too many requests') as StatusError;
        error.status = 429;
        throw error;
      },
      searchGrounded: async () =>
        ({
          name: 'Banana',
          per100g: {
            calories: 89,
            protein: 1.1,
            carbs: 22.8,
            fats: 0.3,
          },
          confidence: 'low',
        }) as GroundedEstimate,
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
  assert.equal(result!.matchedFood?.name, 'Banana');
  assert.equal(result!.matchedFood?.per100g?.calories, 89);
  assert.equal(result!.fallbackUsed, true);
});

test('resolveAiFoodLookup forces grounded fallback when CLOUD fails with transient 404', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'omelette',
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => {
        const error = new Error('CLOUD search error: 404') as StatusError;
        error.status = 404;
        throw error;
      },
      searchGrounded: async () =>
        ({
          name: 'Omelette',
          per100g: {
            calories: 154,
            protein: 11,
            carbs: 1,
            fats: 11,
          },
          confidence: 'medium',
        }) as GroundedEstimate,
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
  assert.equal(result!.matchedFood?.name, 'Omelette');
  assert.equal(result!.matchedFood?.per100g?.calories, 154);
  assert.equal(result!.fallbackUsed, true);
  assert.equal(result!.decision, 'try_grounding');
});

test('resolveAiFoodLookup forces grounded fallback for transient CLOUD 409 and 425', async () => {
  for (const status of [409, 425]) {
    const result = await resolveAiFoodLookup({
      entryName: 'fried rice',
      isOnline: true,
      dependencies: {
        searchLocal: async () => [],
        searchCloud: async () => {
          const error = new Error(
            `CLOUD search error: ${status}`
          ) as StatusError;
          error.status = status;
          throw error;
        },
        searchGrounded: async () =>
          ({
            name: 'Fried Rice',
            per100g: {
              calories: 163,
              protein: 5,
              carbs: 28,
              fats: 3.5,
            },
            confidence: 'low',
          }) as GroundedEstimate,
      },
    });

    assert.equal(result!.status, 'resolved');
    assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
    assert.equal(result!.matchedFood?.name, 'Fried Rice');
    assert.equal(result!.fallbackUsed, true);
  }
});

test('resolveAiFoodLookup classifies grounded safety failures with reason codes', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'rare local dessert',
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({ foods: [] }),
      searchGrounded: async () => {
        throw new Error('Response blocked by safety filters (SAFETY).');
      },
    },
  });

  assert.equal(result!.status, 'no_match');
  assert.equal(
    result!.errorReasonsBySource[FOOD_SEARCH_SOURCE.AI_WEB_SEARCH],
    'grounding_safety_blocked'
  );
  assert.equal(
    result!.errorsBySource[FOOD_SEARCH_SOURCE.AI_WEB_SEARCH],
    'Response blocked by safety filters (SAFETY).'
  );
});

test('resolveAiFoodLookup classifies grounded network failures with reason codes', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'rare local dessert',
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({ foods: [] }),
      searchGrounded: async () => {
        throw new Error('Network error - check your connection');
      },
    },
  });

  assert.equal(result!.status, 'no_match');
  assert.equal(
    result!.errorReasonsBySource[FOOD_SEARCH_SOURCE.AI_WEB_SEARCH],
    'grounding_network_error'
  );
});

test('resolveAiFoodLookup classifies grounded quota exhaustion separately from transient rate limits', async () => {
  const quotaError = new Error(
    'RESOURCE_EXHAUSTED: exceeded your current quota'
  ) as StatusError;
  quotaError.status = 429;
  quotaError.details = {
    error: 'RESOURCE_EXHAUSTED: exceeded your current quota',
  };

  const result = await resolveAiFoodLookup({
    entryName: 'rare local dessert',
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({ foods: [] }),
      searchGrounded: async () => {
        throw quotaError;
      },
    },
  });

  assert.equal(result!.status, 'no_match');
  assert.equal(
    result!.errorReasonsBySource[FOOD_SEARCH_SOURCE.AI_WEB_SEARCH],
    'grounding_quota_exhausted'
  );
});

test('resolveAiFoodLookup uses session cache for repeated normalized queries', async () => {
  let localCalls = 0;
  let cloudCalls = 0;

  const sourcePreferenceWeights = {
    local: 1,
    cloud: 1,
    ai_web_search: 1,
    estimate: 1,
  };

  const dependencies: FoodSearchDependencies = {
    searchLocal: async () => {
      localCalls += 1;
      return [{ id: 'local_egg', name: 'Egg, whole, cooked' }] as FoodItem[];
    },
    searchCloud: async () => {
      cloudCalls += 1;
      return {
        foods: [{ id: 'cloud_egg', name: 'Egg Whole' }] as OnlineFood[],
      };
    },
  };

  const firstResult = await resolveAiFoodLookup({
    entryName: 'Egg whole',
    lookupTerms: ['whole egg'],
    isOnline: true,
    sourcePreferenceWeights,
    dependencies,
  });

  const localCallsAfterFirst = localCalls;
  const cloudCallsAfterFirst = cloudCalls;

  const secondResult = await resolveAiFoodLookup({
    entryName: 'Egg whole',
    lookupTerms: ['whole egg'],
    isOnline: true,
    sourcePreferenceWeights,
    dependencies,
  });

  assert.equal(localCalls, localCallsAfterFirst);
  assert.equal(cloudCalls, cloudCallsAfterFirst);
  assert.equal(firstResult!.usedSource, secondResult!.usedSource);
  assert.equal(firstResult!.matchConfidence, secondResult!.matchConfidence);
  assert.equal(
    firstResult!.weightedMatchScore,
    secondResult!.weightedMatchScore
  );
});

test('resolveAiFoodLookup session cache evicts oldest entries beyond max size', async () => {
  let localCalls = 0;

  const dependencies: FoodSearchDependencies = {
    searchLocal: async ({ query }: CatalogSearchOptions) => {
      localCalls += 1;
      return [{ id: `local_${query}`, name: String(query) }] as FoodItem[];
    },
    searchCloud: async () => ({ foods: [] }),
  };

  for (let index = 0; index < 201; index += 1) {
    await resolveAiFoodLookup({
      entryName: `food-${index}`,
      isOnline: false,
      dependencies,
    });
  }

  const callsAfterPriming = localCalls;

  await resolveAiFoodLookup({
    entryName: 'food-0',
    isOnline: false,
    dependencies,
  });

  assert.equal(localCalls, callsAfterPriming + 1);
});

test('resolveAiFoodLookup maps grounded confidence to differentiated score', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'rare local dessert',
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({ foods: [] }),
      searchGrounded: async () =>
        ({
          name: 'Rare Local Dessert',
          per100g: {
            calories: 320,
            protein: 4,
            carbs: 45,
            fats: 14,
          },
          confidence: 'high',
        }) as GroundedEstimate,
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
  assert.equal(result!.matchScore, 0.78);
});

test('resolveAiFoodLookup does not force grounding when later term has strong match', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'term one',
    lookupTerms: ['term two'],
    isOnline: true,
    dependencies: {
      searchLocal: async ({ query }) =>
        (query === 'term two'
          ? [
              {
                id: 'local_strong',
                name: 'Term Two',
                per100g: { calories: 100, protein: 1, carbs: 20, fats: 0 },
              },
            ]
          : [
              {
                id: 'local_weak',
                name: 'Syrup Mix',
                per100g: { calories: 300, protein: 0, carbs: 75, fats: 0 },
              },
            ]) as FoodItem[],
      searchCloud: async () => {
        const err = new Error('CLOUD transient failure') as StatusError;
        err.status = 503;
        throw err;
      },
      searchGrounded: async () =>
        ({
          name: 'Grounded fallback result',
          per100g: {
            calories: 100,
            protein: 1,
            carbs: 1,
            fats: 1,
          },
          confidence: 'low',
        }) as GroundedEstimate,
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.matchedFood?.name, 'Term Two');
});

test('resolveAiFoodLookup does not call CLOUD when local match is already strong', async () => {
  let cloudCalls = 0;

  const result = await resolveAiFoodLookup({
    entryName: 'banana',
    isOnline: true,
    dependencies: {
      searchLocal: async () =>
        [
          {
            id: 'local_banana',
            name: 'Banana',
            per100g: { calories: 89, protein: 1.1, carbs: 23, fats: 0.3 },
          },
        ] as FoodItem[],
      searchCloud: async () => {
        cloudCalls += 1;
        return { foods: [] };
      },
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(cloudCalls, 0);
});

test('resolveAiFoodEntry uses lookup per100g when resolved metadata is provided', async () => {
  const { verifiedEntry } = await resolveAiFoodEntry({
    entry: {
      name: 'Chicken Breast',
      grams: 150,
      calories: 300,
      protein: 20,
      carbs: 0,
      fats: 5,
      confidence: 'low',
    },
    lookupMeta: {
      status: 'resolved',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      matchConfidence: 'high',
      matchedFood: {
        per100g: {
          calories: 165,
          protein: 31,
          carbs: 0,
          fats: 3.6,
        },
      } as MatchedFood,
    },
  });

  assert.equal(verifiedEntry!.name, 'Chicken Breast');
  assert.equal(verifiedEntry!.calories, 248);
  assert.equal(verifiedEntry!.protein, 46.5);
  assert.equal(verifiedEntry!.source, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(verifiedEntry!.portionResolutionMethod, 'explicit_grams');
  assert.equal(verifiedEntry!.portionAssumed, false);
});

test('resolveAiFoodEntry falls back to entry estimate when lookup is unresolved', async () => {
  const { verifiedEntry } = await resolveAiFoodEntry({
    entry: {
      name: 'Mystery Stew',
      grams: 200,
      calories: 300,
      protein: 12,
      carbs: 30,
      fats: 10,
      confidence: 'medium',
    },
    lookupMeta: {
      status: 'no_match',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      matchConfidence: 'low',
      matchedFood: null,
    },
  });

  assert.equal(verifiedEntry!.calories, 300);
  assert.equal(verifiedEntry!.protein, 12);
  assert.equal(verifiedEntry!.carbs, 30);
  assert.equal(verifiedEntry!.fats, 10);
  assert.equal(verifiedEntry!.source, 'estimate');
  assert.equal(verifiedEntry!.confidence, 'low');
});
test('resolveAiFoodEntry scales lookup per100g micros into the verified entry', async () => {
  const { verifiedEntry } = await resolveAiFoodEntry({
    entry: {
      name: 'Branded Oats',
      grams: 100,
      calories: 200,
      protein: 8,
      carbs: 30,
      fats: 4,
      confidence: 'high',
    },
    isOnline: true,
    lookupMeta: {
      status: 'resolved',
      matchConfidence: 'high',
      usedSource: FOOD_SEARCH_SOURCE.CLOUD,
      weightedMatchScore: 0.95,
      matchedFood: {
        per100g: {
          calories: 200,
          protein: 8,
          carbs: 30,
          fats: 4,
          fiber: 3,
          sodium: 200,
          saturatedFats: 0.5,
          sugars: 2,
        },
      } as MatchedFood,
    },
  });

  assert.equal(verifiedEntry!.fiber, 3);
  assert.equal(verifiedEntry!.sodium, 200);
  assert.equal(verifiedEntry!.saturatedFats, 0.5);
  assert.equal(verifiedEntry!.sugars, 2);
  assert.equal(verifiedEntry!.microNutrientsSource, 'lookup_per100g');
});

test('resolveAiFoodEntry derives micros per100g when no lookup match exists', async () => {
  const { verifiedEntry } = await resolveAiFoodEntry({
    entry: {
      name: 'Salted Oats',
      grams: 50,
      calories: 90,
      protein: 3,
      carbs: 15,
      fats: 1.5,
      fiber: 2,
      sodium: 80,
      saturatedFats: 0.25,
      sugars: 1,
      confidence: 'medium',
    },
    isOnline: true,
    lookupMeta: { status: 'no_match' },
  });

  // Entry micros survive the per100g round-trip and keep their gram amounts.
  assert.equal(verifiedEntry!.fiber, 2);
  assert.equal(verifiedEntry!.sodium, 80);
  assert.equal(verifiedEntry!.saturatedFats, 0.3);
  assert.equal(verifiedEntry!.sugars, 1);
  assert.equal(
    verifiedEntry!.microNutrientsSource,
    'derived_from_entry_nutrients'
  );
});

test('resolveAiFoodEntry keeps micros untracked when neither lookup nor entry provides them', async () => {
  const { verifiedEntry } = await resolveAiFoodEntry({
    entry: {
      name: 'Plain Chicken',
      grams: 100,
      calories: 165,
      protein: 31,
      carbs: 0,
      fats: 3.6,
      confidence: 'high',
    },
    isOnline: true,
    lookupMeta: { status: 'no_match' },
  });

  assert.equal(verifiedEntry!.fiber, null);
  assert.equal(verifiedEntry!.sodium, null);
  assert.equal(verifiedEntry!.saturatedFats, null);
  assert.equal(verifiedEntry!.sugars, null);
});

test('resolveAiFoodEntry marks deterministic fallback penalty metadata in lookupMeta', async () => {
  const { lookupMeta } = await resolveAiFoodEntry({
    entry: {
      name: 'Street BBQ',
      grams: 180,
      calories: 320,
      protein: 22,
      carbs: 14,
      fats: 19,
      confidence: 'high',
    },
    lookupMeta: {
      status: 'no_match',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      matchConfidence: 'low',
      matchedFood: null,
    },
  });

  assert.equal(lookupMeta!.verificationFallbackUsed, true);
  assert.equal(lookupMeta!.confidencePenaltyApplied, true);
  assert.equal(
    lookupMeta!.confidencePenaltyReason,
    'deterministic_macro_fallback'
  );
  assert.equal(lookupMeta!.verificationMethod, 'derived_per100g_rescale');
  assert.equal(lookupMeta!.matchConfidence, 'medium');
  assert.equal(lookupMeta!.originalMatchConfidence, 'high');
  assert.equal(lookupMeta!.penalizedMatchConfidence, 'medium');
});

test('dedupeExtractedFoodEntries collapses near-duplicate rice aliases and merges lookup terms', () => {
  const deduped = dedupeExtractedFoodEntries([
    {
      name: 'rice',
      grams: 100,
      calories: 130,
      protein: 2.5,
      carbs: 28,
      fats: 0.3,
      lookupTerms: ['white rice'],
      assumptions: ['steamed'],
    },
    {
      name: 'kanin',
      grams: 100,
      calories: 130,
      protein: 2.5,
      carbs: 28,
      fats: 0.3,
      lookupTerms: ['kanin cooked rice'],
      assumptions: ['plain rice'],
    },
    {
      name: 'sinangag',
      grams: 100,
      calories: 170,
      protein: 3,
      carbs: 30,
      fats: 4,
      lookupTerms: ['garlic fried rice'],
      assumptions: ['oil used'],
    },
  ]);

  assert.equal(deduped.length, 1);
  assert.ok(Array.isArray(deduped[0].lookupTerms));
  assert.ok(deduped[0].lookupTerms.length >= 3);
  assert.ok(Array.isArray(deduped[0].assumptions));
  assert.ok(deduped[0].assumptions.length >= 3);
});

test('match scoring collapses plurals so "eggs" matches catalog "Egg"', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'eggs',
    isOnline: true,
    dependencies: {
      searchLocal: async () =>
        [
          {
            id: 'local_egg',
            name: 'Egg',
            per100g: { calories: 155, protein: 12.6, carbs: 1.1, fats: 10.6 },
          },
        ] as FoodItem[],
      searchCloud: async () => {
        throw new Error('cloud must not be consulted for a stemmable match');
      },
    },
  });

  // Without stemming the token sets {eggs} vs {egg} overlap zero and the
  // lookup escalates to CLOUD; with it the exact singular match accepts.
  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.decision, 'accept_local');
  assert.equal(result!.matchedFood?.name, 'Egg');
});

test('resolveAiGroundedBatch chunks beyond the per-call name cap instead of dropping entries', async () => {
  const batchCalls: string[][] = [];
  const requests = Array.from({ length: 12 }, (_, index) => ({
    entryKey: `assistant-b-${index}`,
    entryName: `rare food ${index}`,
    groundingQuery: `rare food ${index}`,
    sourcesTried: ['local', 'cloud'],
  }));

  const result = await resolveAiGroundedBatch({
    requests,
    dependencies: {
      searchGroundedBatch: async (queries) => {
        batchCalls.push([...queries]);
        return {
          estimates: queries.map((query) => ({
            requestedFoodName: query,
            estimate: {
              name: query,
              per100g: { calories: 100, protein: 1, carbs: 10, fats: 1 },
              confidence: 'low',
            },
          })),
        } as GroundedBatch;
      },
    },
  });

  // 12 requests with a 10-name cap resolve via two waves (10 + 2) — the old
  // single call silently failed every name past the first ten.
  assert.equal(batchCalls.length, 2);
  assert.equal(batchCalls[0].length, 10);
  assert.equal(batchCalls[1].length, 2);
  assert.equal(result['assistant-b-0'].status, 'resolved');
  assert.equal(result['assistant-b-10'].status, 'resolved');
  assert.equal(result['assistant-b-11'].status, 'resolved');
  assert.equal(result['assistant-b-11'].matchedFood?.name, 'rare food 11');
});

test('resolveAiGroundedBatch scores grounded confidence and passes micros through', async () => {
  const result = await resolveAiGroundedBatch({
    requests: [
      {
        entryKey: 'assistant-c-0',
        entryName: 'kulolo',
        groundingQuery: 'kulolo',
        sourcesTried: ['local', 'cloud'],
      },
    ],
    dependencies: {
      searchGroundedBatch: async () =>
        ({
          estimates: [
            {
              requestedFoodName: 'kulolo',
              estimate: {
                name: 'Kulolo',
                per100g: {
                  calories: 250,
                  protein: 1.2,
                  carbs: 55,
                  fats: 2.1,
                  fiber: 1.4,
                  sodium: 30,
                },
                confidence: 'high',
              },
            },
          ],
        }) as GroundedBatch,
    },
  });

  const resolved = result['assistant-c-0'];
  assert.equal(resolved.status, 'resolved');
  // Confidence-based scoring keeps the batch path aligned with the single
  // grounded lookup (high -> 0.78) instead of the old flat 0.55.
  assert.equal(resolved.matchScore, 0.78);
  assert.equal(resolved.matchedFood?.per100g?.fiber, 1.4);
  assert.equal(resolved.matchedFood?.per100g?.sodium, 30);
  // Untracked micros stay absent, never zero.
  assert.equal(resolved.matchedFood?.per100g?.sugars, undefined);
  assert.equal(resolved.matchedFood?.per100g?.saturatedFats, undefined);
});

test('resolveAiFoodLookup preserves grounded micros in the matched food result', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'rare local dessert',
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({ foods: [] }),
      searchGrounded: async () =>
        ({
          name: 'Rare Local Dessert',
          per100g: {
            calories: 320,
            protein: 4,
            carbs: 45,
            fats: 14,
            fiber: 2.5,
          },
          confidence: 'low',
        }) as GroundedEstimate,
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.AI_WEB_SEARCH);
  assert.equal(result!.matchedFood?.per100g?.fiber, 2.5);
  assert.equal(result!.matchedFood?.per100g?.sodium, undefined);
});

test('resolveAiFoodLookup matches British "3 Egg Omelette" to local USDA omelet and rejects Mars Chocolate Egg', async () => {
  const cloudCalls: string[] = [];

  const result = await resolveAiFoodLookup({
    entryName: '3 Egg Omelette',
    lookupTerms: ['omelette', 'egg'],
    isOnline: true,
    dependencies: {
      searchLocal: async ({ query }: CatalogSearchOptions) => {
        if (
          query!.toLowerCase().includes('omelet') &&
          !query!.toLowerCase().includes('omelette')
        ) {
          return [
            {
              id: 'usda_172185',
              name: 'Egg, whole, cooked, omelet',
              brand: null,
              category: 'protein',
              per100g: {
                calories: 154,
                protein: 10.57,
                carbs: 0.64,
                fats: 11.66,
              },
            },
            {
              id: 'usda_2707289',
              name: 'Egg white omelet, scrambled, or fried, no added fat',
              brand: null,
              category: 'protein',
              per100g: {
                calories: 52,
                protein: 10.67,
                carbs: 2.35,
                fats: 0,
              },
            },
          ] as FoodItem[];
        }
        return [];
      },
      searchCloud: async () => {
        cloudCalls.push('cloud');
        return {
          foods: [
            {
              id: 'usda_544674',
              name: 'Egg',
              brand: 'Mars Chocolate North America LLC',
              category: 'protein',
              per100g: { calories: 513, protein: 6.4, carbs: 57.7, fats: 28.9 },
            },
          ] as OnlineFood[],
        };
      },
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.LOCAL);
  assert.equal(result!.matchedFood?.name, 'Egg, whole, cooked, omelet');
  assert.equal(result!.matchedFood?.per100g?.fats, 11.66);
  assert.deepEqual(cloudCalls, []);
});

test('resolveAiFoodLookup penalizes confectionery brands and broadened fallback terms on generic queries', async () => {
  const result = await resolveAiFoodLookup({
    entryName: 'Egg Omelette',
    lookupTerms: ['egg'],
    isOnline: true,
    dependencies: {
      searchLocal: async () => [],
      searchCloud: async () => ({
        foods: [
          {
            id: 'candy_egg',
            name: 'Egg',
            brand: 'Mars Chocolate North America LLC',
            per100g: { calories: 513, protein: 6.4, carbs: 57.7, fats: 28.9 },
          },
          {
            id: 'real_omelet',
            name: 'Omelet',
            brand: null,
            per100g: { calories: 154, protein: 10.6, carbs: 0.6, fats: 11.7 },
          },
        ] as OnlineFood[],
      }),
    },
  });

  assert.equal(result!.status, 'resolved');
  assert.equal(result!.matchedFood?.name, 'Omelet');
});

test('resolveAiFoodEntry flags nutritionIntegrityIssue when fallback macros contradict calories', async () => {
  const { verifiedEntry } = await resolveAiFoodEntry({
    entry: {
      name: '3 Egg Omelette',
      grams: 210,
      calories: 216,
      protein: 18,
      carbs: 1.8,
      fats: 1.2,
      confidence: 'medium',
      assumptions: ['large egg ~70 g'],
    },
    lookupMeta: {
      status: 'no_match',
      usedSource: FOOD_SEARCH_SOURCE.LOCAL,
      matchConfidence: 'low',
      matchedFood: null,
    },
  });

  assert.equal(verifiedEntry!.nutritionIntegrityIssue, true);
  assert.equal(
    verifiedEntry!.nutritionIntegrityReason,
    'macro_calorie_mismatch'
  );
  assert.ok(
    verifiedEntry!.assumptions!.some((item) =>
      item.includes('Calories and macros did not align closely')
    )
  );
});

test('resolveAiFoodLookup escalates generic brand placeholders as brand_mismatch when brand intent is set', async () => {
  for (const brand of ['Not a branded item', '   ']) {
    resetAiLookupSessionCache();
    const calls: string[] = [];

    const result = await resolveAiFoodLookup({
      entryName: 'heinz tomato ketchup sauce',
      isOnline: true,
      dependencies: {
        searchLocal: async () => {
          calls.push('local');
          return [
            {
              id: 'local_placeholder',
              name: 'Tomato Ketchup Sauce',
              brand,
              per100g: { calories: 112, protein: 1.3, carbs: 26, fats: 0.2 },
            },
          ] as FoodItem[];
        },
        searchCloud: async () => {
          calls.push('cloud');
          return {
            foods: [
              {
                id: 'cloud_heinz',
                name: 'Tomato Ketchup Sauce',
                brand: 'Heinz',
                per100g: { calories: 112, protein: 1.3, carbs: 26, fats: 0.2 },
              },
            ] as OnlineFood[],
          };
        },
      },
    });

    assert.equal(result!.usedSource, FOOD_SEARCH_SOURCE.CLOUD);
    assert.equal(result!.decision, 'try_cloud');
    assert.equal(result!.decisionReason, 'cloud_better_match');
    assert.equal(result!.escalationAttempted, true);
    assert.equal(result!.escalationReason, 'brand_mismatch');
    assert.deepEqual(calls, ['local', 'cloud']);

    resetAiLookupSessionCache();
    const offlineResult = await resolveAiFoodLookup({
      entryName: 'heinz tomato ketchup sauce',
      isOnline: false,
      dependencies: {
        searchLocal: async () =>
          [
            {
              id: 'local_placeholder',
              name: 'Tomato Ketchup Sauce',
              brand,
              per100g: { calories: 112, protein: 1.3, carbs: 26, fats: 0.2 },
            },
          ] as FoodItem[],
        searchCloud: async () => ({ foods: [] }),
      },
    });

    assert.equal(offlineResult!.decision, 'no_match');
    assert.equal(offlineResult!.decisionReason, 'brand_mismatch');
    assert.ok(
      offlineResult!.matchScore >= 0.72 && offlineResult!.matchScore < 0.88
    );
  }
});
