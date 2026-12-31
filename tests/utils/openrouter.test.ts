import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  __resetOpenRouterRateLimitQueueForTests,
  composeExtractionMessage,
  fetchMacrosWithGrounding,
  FOOD_PARSER_SCHEMA_VERSION,
  OPENROUTER_REQUEST_MODE,
  parseFoodParserPayloadFromText,
  sendOpenRouterMessage,
  sendOpenRouterPresentation,
} from '../../src/services/openrouter.ts';
import { parseJson } from '../helpers/parseJson.ts';

test.beforeEach(() => {
  __resetOpenRouterRateLimitQueueForTests();
});

test('sendOpenRouterMessage sends messages and reads chat-completions output', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody;
  globalThis.fetch = (async (_url, options = {}) => {
    capturedBody = JSON.parse(options.body as string);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: 'Use a 120g serving.' } }],
      }),
    };
  }) as typeof fetch;

  try {
    const result = await sendOpenRouterMessage({
      message: 'How much chicken should I log?',
      mode: OPENROUTER_REQUEST_MODE.EXTRACTION,
    });
    assert.equal(result.text, 'Use a 120g serving.');
    assert.equal(capturedBody!.messages.at(-1).role, 'user');
    assert.equal(capturedBody!.messages.at(-1).content[0].type, 'text');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('sendOpenRouterMessage sends the chat history with its photos, newest last', async () => {
  const originalFetch = globalThis.fetch;
  let messages: { role: string; content: Record<string, unknown>[] }[] = [];
  globalThis.fetch = (async (_url, options = {}) => {
    messages = parseJson<{ messages: typeof messages }>(
      options.body as string
    ).messages;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'ok' } }] }),
    };
  }) as typeof fetch;

  try {
    await sendOpenRouterMessage({
      message: 'latest prompt',
      history: [
        { role: 'user', content: 'too old to send' },
        ...Array.from({ length: 9 }, () => ({ role: 'user', content: 'hi' })),
        { role: 'user', content: '   ' },
        { role: 'assistant', content: 'What did you eat?' },
        {
          role: 'user',
          parts: [
            { text: 'This meal' },
            { inlineData: { mimeType: 'image/jpeg', data: 'abc123' } },
          ],
        },
        {
          role: 'user',
          files: [new File(['photo'], 'meal.png', { type: 'image/png' })],
        },
      ],
    });

    // The last 12 usable messages, then the new one; the blank one is dropped.
    assert.equal(messages.length, 13);
    assert.deepEqual(messages[0].content, [{ type: 'text', text: 'hi' }]);
    assert.deepEqual(messages[9], {
      role: 'assistant',
      content: [{ type: 'text', text: 'What did you eat?' }],
    });
    assert.deepEqual(messages[10].content, [
      { type: 'text', text: 'This meal' },
      {
        type: 'image_url',
        image_url: { url: 'data:image/jpeg;base64,abc123' },
      },
    ]);
    assert.equal(messages[11].content[0].type, 'image_url');
    assert.deepEqual(messages[12].content[0], {
      type: 'text',
      text: 'latest prompt',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

type SentBody = { messages: { content: { text: string }[] }[] };

test('parser payload validation and correction retry use OpenRouter messages', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (_url, options = {}) => {
    calls += 1;
    const body = parseJson<SentBody>(options.body as string);
    if (calls === 2) {
      assert.ok(
        body.messages.at(-1)!.content[0].text.includes('FORMAT CORRECTION')
      );
    }
    const content =
      calls === 1
        ? 'Malformed <food_parser_json>{'
        : `Ready.\n<food_parser_json>{"version":"${FOOD_PARSER_SCHEMA_VERSION}","messageType":"food_entries","assistantMessage":"Ready.","entries":[{"name":"rice","grams":100,"calories":130,"protein":2.7,"carbs":28,"fats":0.3,"confidence":"medium"}]}</food_parser_json>`;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
    };
  }) as typeof fetch;

  try {
    const result = await sendOpenRouterMessage({
      message: 'rice',
      expectFoodParser: true,
    });
    assert.equal(calls, 2);
    assert.equal(result.foodParser!.entries[0].name, 'rice');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('grounding lookup format correction retry aligns with per-portion totals', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  let retryPrompt = '';
  globalThis.fetch = (async (_url, options = {}) => {
    calls += 1;
    const body = parseJson<SentBody>(options.body as string);
    if (calls === 2) {
      retryPrompt = body.messages.at(-1)!.content[0].text;
    }
    const content =
      calls === 1
        ? 'Malformed <food_parser_json>{'
        : `<food_parser_json>{"version":"${FOOD_PARSER_SCHEMA_VERSION}","messageType":"food_entries","assistantMessage":"ok","entries":[{"name":"White Rice","grams":320,"calories":416,"protein":8.6,"carbs":89,"fats":1,"confidence":"medium","source":"ai_web_search"}]}</food_parser_json>`;
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content } }] }),
    };
  }) as typeof fetch;

  try {
    const result = await sendOpenRouterMessage({
      message: '2 cups of white rice',
      mode: OPENROUTER_REQUEST_MODE.GROUNDING_LOOKUP,
      expectFoodParser: true,
    });
    assert.equal(calls, 2);
    assert.ok(retryPrompt.includes('FORMAT CORRECTION'));
    assert.ok(retryPrompt.includes('estimated "grams" portion'));
    assert.ok(retryPrompt.includes('100 g only when no portion is evident'));
    assert.equal(retryPrompt.includes('100g entry'), false);
    assert.equal(result.foodParser!.entries[0].grams, 320);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('parser v1.1 extracts optional micro nutrients and clamps them', () => {
  const { payload } = parseFoodParserPayloadFromText(
    `<food_parser_json>{"version":"1.1.0","messageType":"food_entries","assistantMessage":"ok","entries":[{"name":"Overnight Oats","grams":100,"calories":180,"protein":6,"carbs":30,"fats":4,"fiber":5.25,"sodium":42.8,"saturatedFats":0.75,"sugars":6,"confidence":"high"}]}</food_parser_json>`
  );

  const entry = payload!.entries[0];
  assert.equal(entry.fiber, 5.3);
  assert.equal(entry.sodium, 43);
  assert.equal(entry.saturatedFats, 0.8);
  assert.equal(entry.sugars, 6);
  assert.equal(payload!.version, '1.1.0');
});

test('parser v1.1 keeps omitted micros absent (never invents zeros)', () => {
  const { payload } = parseFoodParserPayloadFromText(
    `<food_parser_json>{"version":"1.1.0","messageType":"food_entries","assistantMessage":"ok","entries":[{"name":"Chicken","grams":150,"calories":250,"protein":40,"carbs":0,"fats":9,"confidence":"high"}]}</food_parser_json>`
  );

  const entry = payload!.entries[0];
  assert.equal('fiber' in entry, false);
  assert.equal('sodium' in entry, false);
  assert.equal('saturatedFats' in entry, false);
  assert.equal('sugars' in entry, false);
});

test('parser v1.1 clamps out-of-range micro nutrients to canonical bounds', () => {
  const { payload } = parseFoodParserPayloadFromText(
    `<food_parser_json>{"version":"1.1.0","messageType":"food_entries","assistantMessage":"ok","entries":[{"name":"Salt Bomb","grams":100,"calories":10,"protein":0,"carbs":2,"fats":0,"sodium":99999,"fiber":-5,"confidence":"high"}]}</food_parser_json>`
  );

  const entry = payload!.entries[0];
  assert.equal(entry.sodium, 10000);
  assert.equal(entry.fiber, 0);
});

test('legacy parser v1.0.0 payloads still parse without micro fields', () => {
  const { payload } = parseFoodParserPayloadFromText(
    `<food_parser_json>{"version":"1.0.0","messageType":"food_entries","assistantMessage":"ok","entries":[{"name":"Egg","grams":50,"calories":70,"protein":6,"carbs":0.5,"fats":5,"confidence":"medium"}]}</food_parser_json>`
  );

  assert.equal(payload!.version, '1.0.0');
  assert.equal(payload!.entries[0].name, 'Egg');
  assert.equal('fiber' in payload!.entries[0], false);
});

test('parses food parser payload and preserves food context prompts', () => {
  const parsed = parseFoodParserPayloadFromText(
    '<food_parser_json>{"messageType":"clarification","assistantMessage":"Which size?","followUpQuestion":"Which size?","entries":[]}</food_parser_json>'
  );
  assert.equal(parsed.payload!.messageType, 'clarification');
  assert.ok(
    composeExtractionMessage('same as before', '1. Rice').includes(
      '[RECENT_FOOD_CONTEXT]'
    )
  );
});

test('parser normalizes top-level lookupTerms on clarification payloads', () => {
  const { payload } = parseFoodParserPayloadFromText(
    '<food_parser_json>{"version":"1.1.0","messageType":"clarification","assistantMessage":"Which rice?","lookupTerms":[" white rice ", 42, "", "steamed rice","a","b","c","d","e","f","g"],"entries":[]}</food_parser_json>'
  );

  assert.deepEqual(payload!.lookupTerms, [
    'white rice',
    'steamed rice',
    'a',
    'b',
    'c',
    'd',
  ]);
});

test('parser keeps lookupTerms as an empty array when the model omits them', () => {
  const { payload } = parseFoodParserPayloadFromText(
    '<food_parser_json>{"version":"1.1.0","messageType":"food_entries","assistantMessage":"ok","entries":[{"name":"Egg","grams":50,"calories":70,"protein":6,"carbs":0.5,"fats":5,"confidence":"medium"}]}</food_parser_json>'
  );

  assert.deepEqual(payload!.lookupTerms, []);
});

test('fetchMacrosWithGrounding rescales portion-aware responses and passes micros through', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody;
  globalThis.fetch = (async (_url, options = {}) => {
    capturedBody = JSON.parse(options.body as string);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content:
                '<food_parser_json>{"version":"1.1.0","messageType":"food_entries","assistantMessage":"ok","entries":[{"name":"White Rice","grams":320,"calories":416,"protein":8.6,"carbs":89,"fats":1,"fiber":1.3,"sodium":2,"confidence":"medium","source":"ai_web_search"}]}</food_parser_json>',
            },
          },
        ],
      }),
    };
  }) as typeof fetch;

  try {
    const estimate = await fetchMacrosWithGrounding('2 cups of white rice');

    // The grounded prompt asks the model to estimate the described portion.
    assert.ok(capturedBody!.mode === 'grounding_lookup');

    // Portion-aware values are rescaled to the per-100g baseline...
    assert.equal(estimate.portionGrams, 320);
    assert.equal(estimate.per100g.calories, 130);
    assert.equal(estimate.per100g.protein, 2.7);
    assert.equal(estimate.per100g.carbs, 27.8);
    // ...and micro nutrients survive the rescale without being invented.
    assert.equal(estimate.per100g.fiber, 0.4);
    assert.equal(estimate.per100g.sodium, 0.6);
    assert.equal(estimate.per100g.sugars, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a units note follows the prompt, and metric requests carry none', async () => {
  const originalFetch = globalThis.fetch;
  const prompts: string[] = [];
  globalThis.fetch = (async (_url, options = {}) => {
    const body = parseJson<SentBody>(options.body as string);
    prompts.push(body.messages.at(-1)!.content[0].text);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: `Logged.\n<food_parser_json>${JSON.stringify({
                version: FOOD_PARSER_SCHEMA_VERSION,
                messageType: 'error',
                assistantMessage: 'Logged.',
                entries: [],
              })}</food_parser_json>`,
            },
          },
        ],
      }),
    };
  }) as typeof fetch;
  const systemData = { entries: [{ name: 'Rice', calories: 221 }] };
  const data = `[SYSTEM_DATA]: ${JSON.stringify(systemData)}`;

  try {
    await sendOpenRouterPresentation({ message: 'rice', systemData });
    await sendOpenRouterPresentation({
      message: 'rice',
      systemData,
      unitsNote: '[DISPLAY_UNITS]',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(prompts, [
    `rice\n\n${data}`,
    `rice\n\n[DISPLAY_UNITS]\n\n${data}`,
  ]);
  assert.equal(composeExtractionMessage('rice', '', ''), 'rice');
  assert.equal(
    composeExtractionMessage('rice', '1. Oats', '[DISPLAY_UNITS]'),
    'rice\n\n[RECENT_FOOD_CONTEXT]\n1. Oats\n\n[DISPLAY_UNITS]'
  );
});

// The client has its own manual chunk, which absorbs its imports: pulling in
// app code would make the chunk load at launch.
test('the OpenRouter client imports no app code the boot bundle uses', () => {
  const source = readFileSync(
    new URL('../../src/services/openrouter.ts', import.meta.url),
    'utf8'
  );
  // `import type` is erased, so only the other imports reach the bundle.
  const imports = [
    ...source.matchAll(
      /^(?:import|export)\b(?! type\b)[^;]*?\bfrom '([^']+)';/gm
    ),
  ];

  assert.deepEqual(
    imports.map((match) => match[1]),
    ['@capacitor/core', './ragBudget.ts']
  );
});
