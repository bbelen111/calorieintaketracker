import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  mapCatalogFoodToFood,
  resetFoodsClientRetry,
  searchFoods,
  FOODS_CLIENT_RETRY,
  FOODS_SEARCH_CACHE_TTL_MS,
  FoodsApiError,
  clearFoodsSearchCache,
  getFoodsSearchCacheSize,
} from '../../src/services/foodCloud.ts';
import type { OnlineFood } from '../../src/types/food.ts';

// The in-memory query-result cache is a session-level concern; every test
// starts with an empty cache so tests keep their fetch-isolation contract.
beforeEach(() => {
  clearFoodsSearchCache();
});

const createJsonResponse = ({
  ok,
  status,
  payload = {},
}: {
  ok: boolean;
  status: number;
  payload?: unknown;
}) => ({
  ok,
  status,
  json: async () => payload,
});

const CHICKEN_ROW = {
  id: 'usda_171077',
  name: 'Chicken breast, raw',
  brand: null,
  category: 'protein',
  subcategory: 'poultry',
  calories: 120,
  protein: 22.5,
  carbs: 0,
  fats: 2.62,
  fiber: 0,
  sodium: 45,
  saturated_fats: 0.56,
  sugars: 0,
  portions:
    '[{"id":"p_100g","label":"100g","grams":100},{"id":"portion_1","label":"1 serving (113g)","grams":113}]',
};

test('searchFoods returns empty payload for short query', async () => {
  const originalFetch = globalThis.fetch;
  let called = false;

  globalThis.fetch = async () => {
    called = true;
    throw new Error('Should not be called');
  };

  try {
    const result = await searchFoods('a');
    assert.equal(called, false);
    assert.deepEqual(result, { foods: [], totalResults: 0, page: 1 });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods maps catalog rows to app food schema', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () =>
    createJsonResponse({
      ok: true,
      status: 200,
      payload: { totalHits: 1, page: 1, catalogFoods: [CHICKEN_ROW] },
    })) as unknown as typeof fetch;

  try {
    const result = await searchFoods('chicken breast');

    assert.equal(result.totalResults, 1);
    assert.equal(result.foods.length, 1);

    const [food] = result.foods;

    assert.equal(food.id, 'usda_171077');
    assert.equal(food.name, 'Chicken breast, raw');
    assert.equal(food.brand, null);
    assert.equal(food.category, 'protein');
    assert.equal(food.subcategory, 'poultry');
    assert.equal(food.source, 'cloud');
    assert.equal(food.type, 'Generic');

    assert.equal(food.per100g.calories, 120);
    assert.equal(food.per100g.protein, 22.5);
    assert.equal(food.per100g.carbs, 0);
    assert.equal(food.per100g.fats, 2.62);
    assert.equal(food.per100g.fiber, 0);
    assert.equal(food.per100g.sodium, 45);
    assert.equal(food.per100g.saturatedFats, 0.56);
    assert.equal(food.per100g.sugars, 0);

    assert.equal(food.portions.length, 2);
    assert.equal(food.portions[0].id, 'p_100g');
    assert.equal(food.portions[1].label, '1 serving (113g)');
    assert.equal(food.portions[1].grams, 113);

    assert.equal(food.previewMacros!.calories, 120);
    assert.equal(food.previewMacros!.servingInfo, '1 serving (113g)');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods maps branded catalog rows to Brand type', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () =>
    createJsonResponse({
      ok: true,
      status: 200,
      payload: {
        totalHits: 1,
        catalogFoods: [
          {
            id: 'usda_999',
            name: 'Hershey Bar',
            brand: 'Hershey',
            category: 'uncategorized',
            subcategory: null,
            calories: 530,
            protein: 7.7,
            carbs: 60,
            fats: 29,
            fiber: null,
            sodium: null,
            saturated_fats: null,
            sugars: null,
            portions: '[{"id":"p_100g","label":"100g","grams":100}]',
          },
        ],
      },
    })) as unknown as typeof fetch;

  try {
    const result = await searchFoods('hershey');

    assert.equal(result.foods.length, 1);
    const [food] = result.foods;
    assert.equal(food.id, 'usda_999');
    assert.equal(food.brand, 'Hershey');
    assert.equal(food.type, 'Brand');
    assert.equal(food.category, 'uncategorized');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods preserves NULL micro semantics from catalog rows', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () =>
    createJsonResponse({
      ok: true,
      status: 200,
      payload: {
        totalHits: 1,
        catalogFoods: [
          {
            ...CHICKEN_ROW,
            id: 'usda_111',
            fiber: null,
            sodium: null,
            saturated_fats: null,
            sugars: null,
            portions: '[{"id":"p_100g","label":"100g","grams":100}]',
          },
        ],
      },
    })) as unknown as typeof fetch;

  try {
    const result = await searchFoods('chicken');
    const [food] = result.foods;
    assert.equal(food.per100g.fiber, null);
    assert.equal(food.per100g.sodium, null);
    assert.equal(food.per100g.saturatedFats, null);
    assert.equal(food.per100g.sugars, null);
    assert.equal(food.previewMacros!.servingInfo, 'per serving');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods returns empty foods when catalogFoods is absent', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () =>
    createJsonResponse({
      ok: true,
      status: 200,
      payload: { totalHits: 3, foods: [{ fdcId: 1 }] },
    })) as unknown as typeof fetch;

  try {
    const result = await searchFoods('chicken');
    assert.deepEqual(result.foods, []);
    assert.equal(result.totalResults, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mapCatalogFoodToFood accepts portions already parsed as an array', () => {
  const food = mapCatalogFoodToFood({
    ...CHICKEN_ROW,
    portions: [
      { id: 'p_100g', label: '100g', grams: 100 },
      { id: 'portion_1', label: '1 serving (113g)', grams: 113 },
    ],
  });

  assert.equal(food.portions.length, 2);
  assert.equal(food.portions[1].grams, 113);
  assert.equal(food.previewMacros!.servingInfo, '1 serving (113g)');
});

test('searchFoods retries transient CLOUD 404 and succeeds on a later attempt', async () => {
  const originalFetch = globalThis.fetch;
  const responses = [
    createJsonResponse({ ok: false, status: 404, payload: {} }),
    createJsonResponse({ ok: false, status: 404, payload: {} }),
    createJsonResponse({
      ok: true,
      status: 200,
      payload: {
        totalHits: 1,
        page: 1,
        catalogFoods: [
          {
            ...CHICKEN_ROW,
            id: 'usda_40401',
            name: 'Egg Omelette',
            calories: 154,
          },
        ],
      },
    }),
  ];
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    const response = responses[Math.min(fetchCalls, responses.length - 1)];
    fetchCalls += 1;
    return response;
  }) as unknown as typeof fetch;

  try {
    const result = await searchFoods('egg omelette', {
      retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterMs: 0 },
    });

    assert.equal(fetchCalls, 3);
    assert.equal(result.foods.length, 1);
    assert.equal(result.foods[0].name, 'Egg Omelette');
    assert.equal(result.foods[0].previewMacros!.calories, 154);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods retries network errors before giving up', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    if (fetchCalls <= 2) {
      throw new TypeError('Failed to fetch');
    }
    return createJsonResponse({
      ok: true,
      status: 200,
      payload: { totalHits: 0, catalogFoods: [] },
    });
  }) as unknown as typeof fetch;

  try {
    const result = await searchFoods('chicken', {
      retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterMs: 0 },
    });

    assert.equal(fetchCalls, 3);
    assert.deepEqual(result.foods, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods does not retry non-transient CLOUD statuses', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return createJsonResponse({
      ok: false,
      status: 403,
      payload: { error: 'Forbidden' },
    });
  }) as unknown as typeof fetch;

  try {
    await assert.rejects(
      searchFoods('hand sanitizer', {
        retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterMs: 0 },
      }),
      (error) => {
        assert.ok(error instanceof FoodsApiError);
        assert.equal(error.status, 403);
        assert.equal(error.message, 'Forbidden');
        return true;
      }
    );
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods never retries when the caller aborts the request', async () => {
  const originalFetch = globalThis.fetch;
  const controller = new globalThis.AbortController();
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    controller.abort();
    const abortError = new Error('The operation was aborted.');
    abortError.name = 'AbortError';
    throw abortError;
  };

  try {
    await assert.rejects(
      searchFoods('omelette', {
        signal: controller.signal,
        retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0, jitterMs: 0 },
      }),
      (error) => {
        assert.ok(error instanceof FoodsApiError);
        assert.equal(error.status, 0);
        assert.equal(error.message, 'Request aborted');
        return true;
      }
    );
    assert.equal(fetchCalls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods retries internal timeouts with a fresh budget per attempt', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async (_url, options) => {
    fetchCalls += 1;
    return new Promise((_resolve, reject) => {
      options!.signal!.addEventListener('abort', () => {
        const abortError = new Error('The operation was aborted.');
        abortError.name = 'AbortError';
        reject(abortError);
      });
    });
  };

  try {
    await assert.rejects(
      searchFoods('slow egg', {
        retry: {
          maxAttempts: 3,
          baseDelayMs: 0,
          maxDelayMs: 0,
          jitterMs: 0,
          timeoutMs: 10,
        },
      }),
      (error) => {
        assert.ok(error instanceof FoodsApiError);
        assert.equal(error.status, 408);
        assert.equal(error.message, 'Request timed out');
        return true;
      }
    );
    assert.equal(fetchCalls, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods respects the mutable FOODS_CLIENT_RETRY config', async () => {
  const originalFetch = globalThis.fetch;
  FOODS_CLIENT_RETRY.maxAttempts = 2 as 3;
  FOODS_CLIENT_RETRY.baseDelayMs = 0 as 400;
  FOODS_CLIENT_RETRY.maxDelayMs = 0 as 2000;
  FOODS_CLIENT_RETRY.jitterMs = 0;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return createJsonResponse({ ok: false, status: 404, payload: {} });
  }) as unknown as typeof fetch;

  try {
    await assert.rejects(searchFoods('egg'), (error) => {
      assert.ok(error instanceof FoodsApiError);
      assert.equal(error.status, 404);
      return true;
    });
    assert.equal(fetchCalls, 2);
  } finally {
    resetFoodsClientRetry();
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods caches successful results per query/page and returns fresh copies', async () => {
  clearFoodsSearchCache();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return createJsonResponse({
      ok: true,
      status: 200,
      payload: { catalogFoods: [CHICKEN_ROW], page: 1 },
    });
  }) as unknown as typeof fetch;

  try {
    const first = await searchFoods('chicken breast');
    assert.equal(first.foods.length, 1);
    assert.equal(first.page, 1);
    assert.equal(fetchCalls, 1);

    // Same query+page+pageSize hits the in-memory cache.
    const second = await searchFoods('chicken breast');
    assert.equal(second.foods.length, 1);
    assert.equal(fetchCalls, 1);
    assert.equal(getFoodsSearchCacheSize(), 1);

    // Mutating a returned copy must never poison the shared cache entry.
    second.foods.push({ id: 'injected' } as OnlineFood);
    const third = await searchFoods('chicken breast');
    assert.equal(third.foods.length, 1);

    // A different page is a different cache key.
    await searchFoods('chicken breast', { page: 2 });
    assert.equal(fetchCalls, 2);

    // A different query is a different cache key.
    await searchFoods('pasta');
    assert.equal(fetchCalls, 3);
  } finally {
    clearFoodsSearchCache();
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods cache respects its TTL and clears on demand', async () => {
  clearFoodsSearchCache();
  const originalNow = Date.now;
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return createJsonResponse({
      ok: true,
      status: 200,
      payload: { catalogFoods: [CHICKEN_ROW], page: 1 },
    });
  }) as unknown as typeof fetch;

  try {
    let now = 1_700_000_000_000;
    Date.now = () => now;

    await searchFoods('ttl egg');
    assert.equal(fetchCalls, 1);

    // Still fresh just before the TTL boundary.
    now += FOODS_SEARCH_CACHE_TTL_MS - 1;
    await searchFoods('ttl egg');
    assert.equal(fetchCalls, 1);

    // Past the TTL: the next read refetches.
    now += 1_500;
    await searchFoods('ttl egg');
    assert.equal(fetchCalls, 2);

    clearFoodsSearchCache();
    assert.equal(getFoodsSearchCacheSize(), 0);
    await searchFoods('ttl egg');
    assert.equal(fetchCalls, 3);
  } finally {
    Date.now = originalNow;
    clearFoodsSearchCache();
    globalThis.fetch = originalFetch;
  }
});

test('searchFoods does not cache aborted or failed requests', async () => {
  clearFoodsSearchCache();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  const controller = new globalThis.AbortController();
  globalThis.fetch = async () => {
    fetchCalls += 1;
    controller.abort();
    const abortError = new Error('The operation was aborted.');
    abortError.name = 'AbortError';
    throw abortError;
  };

  try {
    await assert.rejects(
      searchFoods('aborted egg', {
        signal: controller.signal,
      }),
      (error) => {
        assert.ok(error instanceof FoodsApiError);
        assert.equal(error.status, 0);
        assert.equal(error.message, 'Request aborted');
        return true;
      }
    );
    assert.equal(fetchCalls, 1);
    assert.equal(getFoodsSearchCacheSize(), 0);
  } finally {
    clearFoodsSearchCache();
    globalThis.fetch = originalFetch;
  }
});
