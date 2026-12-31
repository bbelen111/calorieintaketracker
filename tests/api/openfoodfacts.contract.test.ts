import test from 'node:test';
import assert from 'node:assert/strict';

import handler from '../../api/openfoodfacts.ts';

interface OpenFoodFactsPayload {
  error?: string;
  details?: unknown;
  message?: string;
  status?: number;
  product?: Record<string, unknown>;
}

interface ResponseDouble {
  statusCode: number;
  headers: Record<string, string>;
  jsonPayload: OpenFoodFactsPayload;
  setHeader(name: string, value: string): void;
  status(code: number): ResponseDouble;
  json(payload: OpenFoodFactsPayload): ResponseDouble;
  end(): ResponseDouble;
}

const createResponse = () =>
  ({
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.jsonPayload = payload;
      return this;
    },
    end() {
      return this;
    },
  }) as ResponseDouble;

const withAsyncEnv = async <T>(
  env: Record<string, string | undefined>,
  fn: () => Promise<T>
) => {
  const originals: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(env)) {
    originals[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
};

const createJsonResponse = (status: number, payload: unknown = {}) =>
  new Response(JSON.stringify(payload), { status });

test('404 barcode not found omits raw details outside development and preserves them in development', async () => {
  const originalFetch = globalThis.fetch;
  const upstreamPayload = {
    status: 0,
    status_verbose: 'product not found',
    debug_trace: 'internal-off-node-42',
  };
  globalThis.fetch = async () => createJsonResponse(200, upstreamPayload);

  try {
    for (const nodeEnv of ['production', undefined] as const) {
      const response = createResponse();
      await withAsyncEnv({ NODE_ENV: nodeEnv }, () =>
        handler(
          {
            method: 'GET',
            query: { action: 'barcode', barcode: '0123456789012' },
            headers: {},
          },
          response
        )
      );

      assert.equal(response.statusCode, 404);
      assert.equal(
        response.jsonPayload.error,
        'Barcode not found in OpenFoodFacts database'
      );
      assert.equal('details' in response.jsonPayload, false);
    }

    const devResponse = createResponse();
    await withAsyncEnv({ NODE_ENV: 'development' }, () =>
      handler(
        {
          method: 'GET',
          query: { action: 'barcode', barcode: '0123456789012' },
          headers: {},
        },
        devResponse
      )
    );

    assert.equal(devResponse.statusCode, 404);
    assert.equal(
      devResponse.jsonPayload.error,
      'Barcode not found in OpenFoodFacts database'
    );
    assert.deepEqual(devResponse.jsonPayload.details, upstreamPayload);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('502 upstream error redacts error message and omits raw details outside development', async () => {
  const originalFetch = globalThis.fetch;
  const upstreamPayload = {
    status_verbose: 'upstream nginx 502 secret trace',
    backend: 'off-internal-03',
  };
  globalThis.fetch = async () => createJsonResponse(502, upstreamPayload);

  try {
    const prodResponse = createResponse();
    await withAsyncEnv({ NODE_ENV: 'production' }, () =>
      handler(
        {
          method: 'GET',
          query: { action: 'barcode', barcode: '0123456789012' },
          headers: {},
        },
        prodResponse
      )
    );

    assert.equal(prodResponse.statusCode, 502);
    assert.equal(prodResponse.jsonPayload.error, 'Upstream service error');
    assert.equal('details' in prodResponse.jsonPayload, false);

    const devResponse = createResponse();
    await withAsyncEnv({ NODE_ENV: 'development' }, () =>
      handler(
        {
          method: 'GET',
          query: { action: 'barcode', barcode: '0123456789012' },
          headers: {},
        },
        devResponse
      )
    );

    assert.equal(devResponse.statusCode, 502);
    assert.equal(
      devResponse.jsonPayload.error,
      'upstream nginx 502 secret trace'
    );
    assert.deepEqual(devResponse.jsonPayload.details, upstreamPayload);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('429 upstream error keeps status_verbose and omits raw details outside development', async () => {
  const originalFetch = globalThis.fetch;
  const upstreamPayload = {
    status_verbose: 'rate limit exceeded',
    internal_node: 'off-edge-01',
  };
  globalThis.fetch = async () => createJsonResponse(429, upstreamPayload);

  try {
    const prodResponse = createResponse();
    await withAsyncEnv({ NODE_ENV: 'production' }, () =>
      handler(
        {
          method: 'GET',
          query: { action: 'barcode', barcode: '0123456789012' },
          headers: {},
        },
        prodResponse
      )
    );

    assert.equal(prodResponse.statusCode, 429);
    assert.equal(prodResponse.jsonPayload.error, 'rate limit exceeded');
    assert.equal('details' in prodResponse.jsonPayload, false);

    const devResponse = createResponse();
    await withAsyncEnv({ NODE_ENV: 'development' }, () =>
      handler(
        {
          method: 'GET',
          query: { action: 'barcode', barcode: '0123456789012' },
          headers: {},
        },
        devResponse
      )
    );

    assert.equal(devResponse.statusCode, 429);
    assert.equal(devResponse.jsonPayload.error, 'rate limit exceeded');
    assert.deepEqual(devResponse.jsonPayload.details, upstreamPayload);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
