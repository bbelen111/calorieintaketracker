import test from 'node:test';
import assert from 'node:assert/strict';

import handler from '../../api/openrouter.ts';
import { parseJson } from '../helpers/parseJson.ts';

/** The error answers; a success passes the model's own payload through. */
interface ProxyPayload {
  error: string;
  timeoutMs: number;
  retryAfterSeconds: number;
}
interface ResponseDouble {
  statusCode: number;
  headers: Record<string, string>;
  jsonPayload: ProxyPayload;
  setHeader(name: string, value: string): void;
  status(code: number): ResponseDouble;
  json(payload: ProxyPayload): ResponseDouble;
  end(): ResponseDouble;
}
interface UpstreamCall {
  url: string;
  body?: string[][];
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

const messages = [
  { role: 'user', content: [{ type: 'text', text: '2 eggs and toast' }] },
];

test('OpenRouter proxy sends OpenAI chat-completions payload with system prompt', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-key';
  let request;
  globalThis.fetch = (async (url, options) => {
    request = {
      url,
      options: JSON.parse(options!.body as string),
      headers: options!.headers,
    };
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'ok' } }] }),
    };
  }) as typeof fetch;
  try {
    const response = createResponse();
    await handler(
      { method: 'POST', body: { mode: 'extraction', messages }, headers: {} },
      response
    );
    assert.equal(response.statusCode, 200);
    assert.equal(request!.url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(request!.headers.Authorization, 'Bearer test-key');
    assert.equal(request!.options.messages[0].role, 'system');
    assert.equal(
      request!.options.messages[1].content[0].text,
      '2 eggs and toast'
    );
  } finally {
    globalThis.fetch = originalFetch;
    process.env.OPENROUTER_API_KEY = originalKey;
  }
});

test('OpenRouter proxy enables web search only for grounded lookup requests', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-key';
  const payloads: { tools?: unknown[] }[] = [];
  globalThis.fetch = (async (_url, options) => {
    payloads.push(parseJson(options!.body as string));
    return { ok: true, status: 200, json: async () => ({ choices: [] }) };
  }) as typeof fetch;
  try {
    for (const body of [
      { mode: 'grounding_lookup', useGrounding: true, messages },
      { mode: 'extraction', useGrounding: true, messages },
    ]) {
      await handler({ method: 'POST', body, headers: {} }, createResponse());
    }
    assert.deepEqual(payloads[0].tools, [{ type: 'openrouter:web_search' }]);
    assert.equal(payloads[1].tools, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.OPENROUTER_API_KEY = originalKey;
  }
});

test('OpenRouter proxy applies per-mode temperatures: extraction 0.3, presentation 0.5, grounding 0.2', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-key';
  const temperatures: number[] = [];
  globalThis.fetch = (async (_url, options) => {
    temperatures.push(
      parseJson<{ temperature: number }>(options!.body as string).temperature
    );
    return { ok: true, status: 200, json: async () => ({ choices: [] }) };
  }) as typeof fetch;
  try {
    for (const mode of ['extraction', 'presentation', 'grounding_lookup']) {
      await handler(
        { method: 'POST', body: { mode, messages }, headers: {} },
        createResponse()
      );
    }
    // Structured-JSON extraction runs cooler than prose presentation so the
    // parser payload stays deterministic (fewer malformed-parser retries).
    assert.deepEqual(temperatures, [0.3, 0.5, 0.2]);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.OPENROUTER_API_KEY = originalKey;
  }
});

test('OpenRouter proxy aborts the upstream call at the configured timeout and returns 504', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const originalTimeout = process.env.OPENROUTER_UPSTREAM_TIMEOUT_MS;
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_UPSTREAM_TIMEOUT_MS = '10';

  globalThis.fetch = (_url, options = {}) =>
    new Promise((resolve, reject) => {
      // Simulate the upstream never answering: reject with an AbortError the
      // moment the proxy's own controller fires.
      options.signal?.addEventListener('abort', () => {
        const abortError = new Error('The operation was aborted');
        abortError.name = 'AbortError';
        reject(abortError);
      });
    });

  try {
    const response = createResponse();
    await handler(
      { method: 'POST', body: { mode: 'extraction', messages }, headers: {} },
      response
    );

    assert.equal(response.statusCode, 504);
    assert.equal(
      response.jsonPayload.error,
      'Upstream model request timed out.'
    );
    assert.equal(response.jsonPayload.timeoutMs, 10);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.OPENROUTER_API_KEY = originalKey;
    if (originalTimeout === undefined) {
      delete process.env.OPENROUTER_UPSTREAM_TIMEOUT_MS;
    } else {
      process.env.OPENROUTER_UPSTREAM_TIMEOUT_MS = originalTimeout;
    }
  }
});

test('OpenRouter proxy passes an abort signal to the upstream fetch so client timeouts stop upstream spend', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-key';
  let capturedSignal = null as AbortSignal | null | undefined;
  globalThis.fetch = (async (_url, options = {}) => {
    capturedSignal = options.signal;
    return { ok: true, status: 200, json: async () => ({ choices: [] }) };
  }) as typeof fetch;
  try {
    await handler(
      { method: 'POST', body: { mode: 'extraction', messages }, headers: {} },
      createResponse()
    );

    // A signal must exist and belong to the (already-cleared) timeout
    // controller so a slow model cannot outlive the caller's patience.
    assert.ok(capturedSignal instanceof AbortSignal);
    assert.equal(capturedSignal.aborted, false);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.OPENROUTER_API_KEY = originalKey;
  }
});

test('OpenRouter proxy forwards configured fallback models for rate-limit failover', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const originalModel = process.env.OPENROUTER_MODEL;
  const originalFallbackModels = process.env.OPENROUTER_FALLBACK_MODELS;
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
  process.env.OPENROUTER_FALLBACK_MODELS =
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free, google/gemma-4-31b-it:free';
  let payload;
  globalThis.fetch = (async (_url, options) => {
    payload = JSON.parse(options!.body as string);
    return { ok: true, status: 200, json: async () => ({ choices: [] }) };
  }) as typeof fetch;

  try {
    await handler(
      { method: 'POST', body: { mode: 'extraction', messages }, headers: {} },
      createResponse()
    );
    assert.equal(payload!.model, 'google/gemma-4-31b-it:free');
    assert.deepEqual(payload!.models, [
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.OPENROUTER_API_KEY = originalKey;
    process.env.OPENROUTER_MODEL = originalModel;
    process.env.OPENROUTER_FALLBACK_MODELS = originalFallbackModels;
  }
});

// ---------------------------------------------------------------------------
// Per-IP rate limiting (resolveClientIp + checkRequestRateLimit)
// ---------------------------------------------------------------------------
//
// The handler consults Upstash BEFORE it calls OpenRouter, so these tests route
// the `fetch` stub by URL: `/pipeline` is the Upstash counter call, anything
// else is the OpenRouter completion. The limiter is a no-op unless BOTH Upstash
// credentials are present, so the env vars are saved and restored - using
// `delete` when a var was originally unset, because assigning `undefined` would
// write the string "undefined" and silently enable the limiter in later tests.

const RATE_LIMIT_ENV_KEYS = [
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'OPENROUTER_RATE_LIMIT_MAX_REQUESTS',
  'OPENROUTER_RATE_LIMIT_WINDOW_SECONDS',
  'OPENROUTER_RATE_LIMIT_FAIL_CLOSED',
];

const snapshotEnv = (keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, process.env[key]]));

const restoreEnv = (snapshot: Record<string, string | undefined>) => {
  for (const [key, value] of Object.entries(snapshot)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
};

const configureUpstash = () => {
  process.env.UPSTASH_REDIS_REST_URL = 'https://upstash.test';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';
  process.env.OPENROUTER_RATE_LIMIT_MAX_REQUESTS = '15';
  process.env.OPENROUTER_RATE_LIMIT_WINDOW_SECONDS = '60';
};

// Stubs `fetch` for both hops and records every call, so a test can assert the
// Upstash bucket key and whether OpenRouter was reached at all.
const stubFetch = ({ count = 1, ttl = 42, failUpstash = false } = {}) => {
  const calls: UpstreamCall[] = [];
  globalThis.fetch = (async (url, options = {}) => {
    const target = String(url);
    calls.push({
      url: target,
      body: options.body ? parseJson(options.body as string) : undefined,
    });

    if (target.endsWith('/pipeline')) {
      if (failUpstash) {
        throw new Error('upstash unreachable');
      }
      return {
        ok: true,
        status: 200,
        json: async () => [{ result: count }, { result: 1 }, { result: ttl }],
      };
    }

    return { ok: true, status: 200, json: async () => ({ choices: [] }) };
  }) as typeof fetch;
  return calls;
};

const pipelineCalls = (calls: UpstreamCall[]) =>
  calls.filter((call) => call.url.endsWith('/pipeline'));

const completionCalls = (calls: UpstreamCall[]) =>
  calls.filter((call) => !call.url.endsWith('/pipeline'));

// The INCR key is the first command in the Upstash pipeline payload.
const upstashBucketKey = (calls: UpstreamCall[]) =>
  pipelineCalls(calls)[0]?.body?.[0]?.[1];

const postChat = (
  headers: Record<string, string>,
  response = createResponse()
) =>
  handler(
    { method: 'POST', body: { mode: 'extraction', messages }, headers },
    response
  );

test('rate limit: an over-limit request gets 429 + Retry-After and never reaches OpenRouter', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  configureUpstash();

  try {
    const calls = stubFetch({ count: 16, ttl: 27 });
    const response = createResponse();
    await postChat({ 'x-real-ip': '203.0.113.7' }, response);

    assert.equal(response.statusCode, 429);
    assert.equal(response.headers['Retry-After'], '27');
    assert.equal(response.jsonPayload.error, 'Too many requests');
    assert.equal(response.jsonPayload.retryAfterSeconds, 27);
    assert.equal(completionCalls(calls).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('rate limit: an in-budget request proceeds and keys the bucket on x-real-ip', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  configureUpstash();

  try {
    const calls = stubFetch({ count: 3 });
    const response = createResponse();
    await postChat(
      { 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.9' },
      response
    );

    assert.equal(response.statusCode, 200);
    assert.equal(upstashBucketKey(calls), 'openrouter:rl:203.0.113.7');
    assert.equal(completionCalls(calls).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('rate limit: without x-real-ip the bucket comes from the last x-forwarded-for hop', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  configureUpstash();

  try {
    // The leftmost hop is attacker-supplied; the rightmost is appended by the
    // platform, so only the rightmost may be trusted as a bucket key.
    const calls = stubFetch({ count: 2 });
    await postChat(
      { 'x-forwarded-for': '1.2.3.4, 203.0.113.7' },
      createResponse()
    );

    assert.equal(upstashBucketKey(calls), 'openrouter:rl:203.0.113.7');
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('rate limit: rotating the forged x-forwarded-for prefix cannot evade the limit', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  configureUpstash();

  try {
    const keys = new Set();
    for (const forged of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) {
      const calls = stubFetch({ count: 2 });
      await postChat(
        { 'x-forwarded-for': `${forged}, 203.0.113.7` },
        createResponse()
      );
      keys.add(upstashBucketKey(calls));
    }

    // One bucket for all three requests, so the third still counts against the
    // first two instead of minting a fresh allowance.
    assert.deepEqual([...keys], ['openrouter:rl:203.0.113.7']);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('rate limit: distinct clients get distinct buckets', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  configureUpstash();

  try {
    const keys = [];
    for (const ip of ['203.0.113.7', '203.0.113.8']) {
      const calls = stubFetch({ count: 1 });
      await postChat({ 'x-real-ip': ip }, createResponse());
      keys.push(upstashBucketKey(calls));
    }

    assert.deepEqual(keys, [
      'openrouter:rl:203.0.113.7',
      'openrouter:rl:203.0.113.8',
    ]);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('rate limit: the limiter is a no-op when Upstash credentials are absent', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  try {
    // Even an over-limit count is ignored, because the pipeline is never called.
    const calls = stubFetch({ count: 999 });
    const response = createResponse();
    await postChat({ 'x-real-ip': '203.0.113.7' }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(pipelineCalls(calls).length, 0);
    assert.equal(completionCalls(calls).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('rate limit: fail-closed returns 429 when the limiter backend is unreachable', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  configureUpstash();
  process.env.OPENROUTER_RATE_LIMIT_FAIL_CLOSED = 'true';

  try {
    const calls = stubFetch({ failUpstash: true });
    const response = createResponse();
    await postChat({ 'x-real-ip': '203.0.113.7' }, response);

    assert.equal(response.statusCode, 429);
    assert.equal(response.headers['Retry-After'], '60');
    assert.equal(
      response.jsonPayload.error,
      'Rate limiter unavailable. Please retry shortly.'
    );
    assert.equal(completionCalls(calls).length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('rate limit: fail-open (the default) lets the request through when the backend is unreachable', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  const envSnapshot = snapshotEnv(RATE_LIMIT_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  configureUpstash();
  delete process.env.OPENROUTER_RATE_LIMIT_FAIL_CLOSED;

  try {
    const calls = stubFetch({ failUpstash: true });
    const response = createResponse();
    await postChat({ 'x-real-ip': '203.0.113.7' }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(completionCalls(calls).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv({ ...envSnapshot, OPENROUTER_API_KEY: originalKey });
  }
});

test('OpenRouter system prompts keep the payload in kcal and grams for other units', async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = 'test-key';
  const prompts: Record<string, string> = {};
  try {
    for (const mode of ['extraction', 'presentation', 'grounding_lookup']) {
      globalThis.fetch = (async (_url, options) => {
        prompts[mode] = JSON.stringify(
          parseJson<{ messages: { content: string }[] }>(
            options!.body as string
          ).messages[0]
        );
        return { ok: true, status: 200, json: async () => ({ choices: [] }) };
      }) as typeof fetch;
      await handler(
        { method: 'POST', body: { mode, messages }, headers: {} },
        createResponse()
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    process.env.OPENROUTER_API_KEY = originalKey;
  }

  assert.match(prompts.extraction, /JSON payload always uses kcal and grams/);
  assert.match(prompts.extraction, /\[DISPLAY_UNITS\]/);
  assert.match(prompts.presentation, /\[SYSTEM_DATA\]\.displayValues/);
  assert.match(prompts.grounding_lookup, /always return kcal and grams/);
});

const MODEL_AND_ENV_KEYS = [
  'OPENROUTER_API_KEY',
  'OPENROUTER_MODEL',
  'OPENROUTER_GROUNDING_MODEL',
  'OPENROUTER_FALLBACK_MODELS',
  'OPENROUTER_GROUNDING_FALLBACK_MODELS',
  'OPENROUTER_ALLOWED_MODELS',
  'NODE_ENV',
];

test('model allowlist: rejects disallowed body.model with 400 and skips upstream fetch', async () => {
  const originalFetch = globalThis.fetch;
  const envSnapshot = snapshotEnv(MODEL_AND_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
  delete process.env.OPENROUTER_GROUNDING_MODEL;
  delete process.env.OPENROUTER_FALLBACK_MODELS;
  delete process.env.OPENROUTER_GROUNDING_FALLBACK_MODELS;
  delete process.env.OPENROUTER_ALLOWED_MODELS;

  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    return new Response(JSON.stringify({ choices: [] }), { status: 200 });
  };

  try {
    const response = createResponse();
    await handler(
      {
        method: 'POST',
        body: {
          mode: 'extraction',
          model: 'expensive/unlisted-model',
          messages,
        },
        headers: {},
      },
      response
    );

    assert.equal(fetchCalled, false);
    assert.equal(response.statusCode, 400);
    assert.equal(response.jsonPayload.error, 'Requested model is not allowed');
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(envSnapshot);
  }
});

test('model allowlist: accepts body.model matching configured grounding, fallback, or allowed models', async () => {
  const originalFetch = globalThis.fetch;
  const envSnapshot = snapshotEnv(MODEL_AND_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
  process.env.OPENROUTER_GROUNDING_MODEL = 'perplexity/sonar-small';
  process.env.OPENROUTER_FALLBACK_MODELS = 'meta/llama-fallback:free';
  process.env.OPENROUTER_ALLOWED_MODELS =
    'anthropic/claude-haiku, openai/gpt-4o-mini';

  const sentModels: string[] = [];
  globalThis.fetch = (async (_url, options) => {
    sentModels.push(
      parseJson<{ model: string }>(options!.body as string).model
    );
    return { ok: true, status: 200, json: async () => ({ choices: [] }) };
  }) as typeof fetch;

  try {
    const accepted = [
      'google/gemma-4-31b-it:free',
      'perplexity/sonar-small',
      'meta/llama-fallback:free',
      'openai/gpt-4o-mini',
      'ANTHROPIC/CLAUDE-HAIKU',
    ];
    for (const model of accepted) {
      const response = createResponse();
      await handler(
        {
          method: 'POST',
          body: { mode: 'extraction', model, messages },
          headers: {},
        },
        response
      );
      assert.equal(
        response.statusCode,
        200,
        `expected ${model} to be accepted`
      );
    }
    assert.deepEqual(sentModels, accepted);

    const rejected = createResponse();
    await handler(
      {
        method: 'POST',
        body: {
          mode: 'grounding_lookup',
          model: 'expensive/unlisted-model',
          messages,
        },
        headers: {},
      },
      rejected
    );
    assert.equal(rejected.statusCode, 400);
    assert.equal(rejected.jsonPayload.error, 'Requested model is not allowed');
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(envSnapshot);
  }
});

test('model allowlist: accepts body.model listed only in OPENROUTER_GROUNDING_FALLBACK_MODELS', async () => {
  const originalFetch = globalThis.fetch;
  const envSnapshot = snapshotEnv(MODEL_AND_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
  delete process.env.OPENROUTER_GROUNDING_MODEL;
  process.env.OPENROUTER_FALLBACK_MODELS = 'meta/llama-fallback:free';
  process.env.OPENROUTER_GROUNDING_FALLBACK_MODELS =
    'openai/grounding-fallback';
  delete process.env.OPENROUTER_ALLOWED_MODELS;

  const sentModels: string[] = [];
  globalThis.fetch = async (_url, options) => {
    sentModels.push(
      parseJson<{ model: string }>(options!.body as string).model
    );
    return new Response(JSON.stringify({ choices: [] }), { status: 200 });
  };

  try {
    const response = createResponse();
    await handler(
      {
        method: 'POST',
        body: {
          mode: 'grounding_lookup',
          model: 'openai/grounding-fallback',
          messages,
        },
        headers: {},
      },
      response
    );

    assert.equal(response.statusCode, 200);
    assert.deepEqual(sentModels, ['openai/grounding-fallback']);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(envSnapshot);
  }
});

test('error redaction: upstream 5xx does not echo provider error details outside development', async () => {
  const originalFetch = globalThis.fetch;
  const envSnapshot = snapshotEnv(MODEL_AND_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
  process.env.NODE_ENV = 'production';

  try {
    for (const [status, expectedError] of [
      [500, 'Upstream AI service error. Please try again.'],
      [
        502,
        'Upstream AI service is temporarily unavailable. Please try again.',
      ],
      [504, 'Upstream model request timed out.'],
    ] as const) {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ error: { message: 'secret provider trace' } }),
          { status }
        );

      const response = createResponse();
      await handler(
        { method: 'POST', body: { mode: 'extraction', messages }, headers: {} },
        response
      );

      assert.equal(response.statusCode, status);
      assert.equal(response.jsonPayload.error, expectedError);
      assert.equal(
        response.jsonPayload.error.includes('secret provider trace'),
        false
      );
    }

    process.env.NODE_ENV = 'development';
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ error: { message: 'secret provider trace' } }),
        { status: 500 }
      );

    const devResponse = createResponse();
    await handler(
      { method: 'POST', body: { mode: 'extraction', messages }, headers: {} },
      devResponse
    );
    assert.equal(devResponse.statusCode, 500);
    assert.equal(devResponse.jsonPayload.error, 'secret provider trace');
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(envSnapshot);
  }
});

test('error redaction: upstream 4xx sanitizes sensitive details and truncates long messages outside development', async () => {
  const originalFetch = globalThis.fetch;
  const envSnapshot = snapshotEnv(MODEL_AND_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
  process.env.NODE_ENV = 'production';

  const cases: {
    status: number;
    upstreamMessage: string;
    check: (actual: string) => void;
  }[] = [
    {
      status: 401,
      upstreamMessage: 'Invalid API key sk-or-v1-secret123',
      check: (actual) => {
        assert.equal(actual, 'OpenRouter request failed (401)');
      },
    },
    {
      status: 400,
      upstreamMessage:
        'Error: bad\n    at handler (/app/api/openrouter.ts:10:5)',
      check: (actual) => {
        assert.equal(actual, 'OpenRouter request failed (400)');
      },
    },
    {
      status: 400,
      upstreamMessage: 'OPENROUTER_API_KEY is invalid',
      check: (actual) => {
        assert.equal(actual, 'OpenRouter request failed (400)');
      },
    },
    {
      status: 401,
      upstreamMessage: 'Missing APP_SECRET',
      check: (actual) => {
        assert.equal(actual, 'OpenRouter request failed (401)');
      },
    },
    {
      status: 403,
      upstreamMessage: 'proxy_authorization failed',
      check: (actual) => {
        assert.equal(actual, 'OpenRouter request failed (403)');
      },
    },
    {
      status: 400,
      upstreamMessage: 'stack_trace exposed in response',
      check: (actual) => {
        assert.equal(actual, 'OpenRouter request failed (400)');
      },
    },
    {
      status: 401,
      upstreamMessage: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload==',
      check: (actual) => {
        assert.equal(actual, 'OpenRouter request failed (401)');
      },
    },
    {
      status: 429,
      upstreamMessage: 'x'.repeat(300),
      check: (actual) => {
        assert.ok(actual.length <= 200);
        assert.ok(actual.endsWith('…'));
      },
    },
    {
      status: 429,
      upstreamMessage: 'Quota exceeded for today',
      check: (actual) => {
        assert.equal(actual, 'Quota exceeded for today');
      },
    },
  ];

  try {
    for (const testCase of cases) {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ error: { message: testCase.upstreamMessage } }),
          { status: testCase.status }
        );

      const response = createResponse();
      await handler(
        { method: 'POST', body: { mode: 'extraction', messages }, headers: {} },
        response
      );

      assert.equal(response.statusCode, testCase.status);
      testCase.check(response.jsonPayload.error);
    }
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(envSnapshot);
  }
});

test('OpenRouter system prompts align terminology, web search wording, and per-portion totals', async () => {
  const originalFetch = globalThis.fetch;
  const envSnapshot = snapshotEnv(MODEL_AND_ENV_KEYS);
  process.env.OPENROUTER_API_KEY = 'test-key';
  process.env.OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
  const prompts: Record<string, string> = {};

  try {
    for (const mode of ['extraction', 'presentation', 'grounding_lookup']) {
      globalThis.fetch = (async (_url, options) => {
        prompts[mode] = parseJson<{ messages: { content: string }[] }>(
          options!.body as string
        ).messages[0].content;
        return { ok: true, status: 200, json: async () => ({ choices: [] }) };
      }) as typeof fetch;
      await handler(
        { method: 'POST', body: { mode, messages }, headers: {} },
        createResponse()
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(envSnapshot);
  }

  assert.match(prompts.extraction, /local\/cloud/);
  assert.doesNotMatch(prompts.extraction, /USDA/i);
  assert.match(prompts.presentation, /"cloud"/);
  assert.doesNotMatch(prompts.presentation, /"usda"/i);
  assert.doesNotMatch(prompts.grounding_lookup, /Google Search grounding/i);
  assert.match(prompts.grounding_lookup, /openrouter:web_search/);
  assert.doesNotMatch(prompts.grounding_lookup, /100g baseline estimate/i);
  assert.doesNotMatch(prompts.grounding_lookup, /per-100g BASELINE values/i);
  assert.match(
    prompts.grounding_lookup,
    /totals for the estimated "grams" portion/i
  );
  assert.match(
    prompts.grounding_lookup,
    /rescales your per-portion totals to per-100g/i
  );
});
