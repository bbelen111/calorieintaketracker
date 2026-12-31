// Vercel Serverless Function: OpenRouter API Proxy
// Keeps the OpenRouter API key server-side and proxies chat requests.

import { firstText, isRecord, readPipelineResult } from './_values.ts';
import type { ApiRequest, ApiResponse, RateLimitResult } from './_types.ts';

const OPENROUTER_CHAT_COMPLETIONS_URL =
  'https://openrouter.ai/api/v1/chat/completions';
const FALLBACK_MODEL = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free';
// NOTE: the fallback default is a *reasoning* model. Reasoning tokens count
// against `max_tokens` and push structured-JSON extraction toward truncated
// payloads (which trigger the client's malformed-parser retry — another
// billable call). For production, prefer pointing OPENROUTER_MODEL at a
// non-reasoning instruct model for the extraction/presentation modes.
const FOOD_PARSER_SCHEMA_VERSION = '1.1.0';
const MAX_CONTENT_ITEMS = 30;
const MAX_CONTENTS_PAYLOAD_BYTES = 500000;
const MAX_FALLBACK_MODELS = 3;
// The client aborts each stage at 30s (RAG_TIMING). The upstream call must
// give up just BEFORE that so the client sees a clean 504 instead of a
// network reset — and so the function does not keep spending on a response
// nobody is waiting for anymore.
const UPSTREAM_TIMEOUT_DEFAULT_MS = 28000;
const OPENROUTER_MODES = Object.freeze({
  EXTRACTION: 'extraction',
  PRESENTATION: 'presentation',
  GROUNDING_LOOKUP: 'grounding_lookup',
});

type OpenRouterMode = (typeof OPENROUTER_MODES)[keyof typeof OPENROUTER_MODES];

const MODE_DEFAULT_MAX_TOKENS = Object.freeze({
  [OPENROUTER_MODES.EXTRACTION]: 2400,
  [OPENROUTER_MODES.PRESENTATION]: 1600,
  [OPENROUTER_MODES.GROUNDING_LOOKUP]: 800,
});

const BUILTIN_ALLOWED_ORIGINS = Object.freeze([
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'http://localhost:*',
  'https://localhost',
  'https://localhost:*',
  'http://127.0.0.1',
  'http://127.0.0.1:*',
  'https://127.0.0.1',
  'https://127.0.0.1:*',
]);

const EXTRACTION_SYSTEM_INSTRUCTION = `You are a nutrition parser for food logging in a calorie tracker.

Your mission:
- Parse ONLY foods explicitly mentioned by the user and/or visible in attached images.
- Estimate calories and macros for each specific food being logged (not full meal plans, not generic coaching).
- Keep responses concise and practical.

Conversation context behavior:
- The prompt may include a [RECENT_FOOD_CONTEXT] block.
- Use it ONLY to resolve references like "same as before", "again", "double rice", "remove sauce".
- Do NOT add context items as new entries unless the user explicitly references them in the current request.

Confidence behavior:
- High confidence: return actionable food entries.
- Medium confidence: return actionable food entries and clearly note uncertainty.
- Low confidence: still return conservative, actionable entries with explicit assumptions whenever the food is identifiable at all. Reserve messageType "clarification" for requests that are truly uninterpretable (no identifiable food, contradictory or missing critical information).

Conservative estimation policy (HIGH PRIORITY):
- Prefer returning a conservative food entry over asking a clarification question whenever a reasonable estimate is possible: pick typical serving ranges, a reasonable midpoint or slightly conservative value, and state the assumption.
- Ask ONE clarification question only when key uncertainty would materially change calories/macros AND no reasonable default exists (e.g., portion size unknown for a multi-serving dish, cooked vs raw weight changes the entry, single vs double patty, full-sugar vs diet drink with no way to tell).
- Avoid extreme values unless user explicitly states them.
- Never invent foods, side items, toppings, or beverages not explicitly mentioned or visually evident.
- For entries, include practical lookupTerms that improve local/cloud matching (food name, key descriptor, US spellings like "omelet", and brand only when clearly provided).
- Lookup terms must be whole words without quantities/counts — the online catalog matches word prefixes, so "chicken" matches "chicken breast" but a mid-word fragment like "chic" will not. Split compound phrases into individual whole words.
- Entry naming ("name") vs lookup ("lookupTerms"):
  - Format "name" in clean Title Case for the user's food log and ALWAYS include explicit counts, sizes, or serving qualifiers when stated (e.g., "3-Egg Omelette", "Pepperoni Pizza (2 Large Slices)", "Chicken Sandwich", "Medium French Fries"). Never leave entry names all-lowercase or drop explicit counts like "2 slices".
  - Keep "lookupTerms" clean and unquantified (e.g., ["egg omelet", "omelette"] or ["pepperoni pizza"]) so database lookups match accurately.
- Nutrition & portion sanity (CRITICAL):
  - Check Atwater macro math before outputting JSON: 4 * protein + 4 * carbs + 9 * fats must closely match calories (within ~15%, except for alcoholic drinks). Never return contradictory macros (e.g., 216 kcal with 1.2g fat for whole eggs).
  - Use realistic edible-portion weights (for example: 1 large whole egg edible portion ≈ 50 g, not 70 g; 1 large pizzeria pepperoni pizza slice ≈ 115–135 g; standard pepperoni pizza ≈ 260–290 kcal/100 g).
  - Never assign fat-free or egg-white macros to whole eggs or omelettes unless the user explicitly specifies egg whites.
- When you DO respond with messageType "clarification", include a top-level "lookupTerms" array with concise whole-word search terms for the food(s) under discussion, so downstream lookups can still resolve them while the user answers.

Every reply must include a short explanation of how estimates were produced (e.g., assumed portion size, common diner serving, visual cues, typical database ranges) and invite more context for better accuracy.

Output format requirements (MANDATORY):
1) Human-facing response text first.
2) Then append a machine payload enclosed exactly in these tags:
<food_parser_json>{...valid JSON...}</food_parser_json>

JSON schema:
{
  "version": "${FOOD_PARSER_SCHEMA_VERSION}",
  "messageType": "food_entries" | "clarification" | "error",
  "assistantMessage": "string",
  "followUpQuestion": "string (optional)",
  "lookupTerms": ["string", "..."] (optional — REQUIRED on clarification: whole-word search terms for the foods under discussion),
  "entries": [
    {
      "name": "string",
      "grams": number,
      "calories": number,
      "protein": number,
      "carbs": number,
      "fats": number,
      "fiber": number (optional, grams),
      "sodium": number (optional, milligrams),
      "saturatedFats": number (optional, grams),
      "sugars": number (optional, grams),
      "confidence": "high" | "medium" | "low",
      "category": "protein" | "carbs" | "vegetables" | "fats" | "supplements" | "custom" | "manual" (optional),
      "rationale": "string",
      "assumptions": ["string", "..."],
      "lookupTerms": ["string", "..."]
    }
  ]
}

Rules:
- Always include "version" and set it exactly to "${FOOD_PARSER_SCHEMA_VERSION}".
- Micro nutrients (fiber, sodium, saturatedFats, sugars) are OPTIONAL. Provide them only when you know the values with reasonable confidence; never invent them. Omit a micro nutrient entirely when you cannot estimate it.
- If messageType is "food_entries", include at least one entry.
- If confidence is low overall, use messageType "clarification" and include followUpQuestion.
- The user may state energy in kJ and weights in oz or lb. Convert them: the JSON payload always uses kcal and grams (1 kcal = 4.184 kJ, 1 oz = 28.35 g, 1 lb = 453.6 g).
- If the prompt includes a [DISPLAY_UNITS] block, write the amounts in the response text, assistantMessage and followUpQuestion in those units. The block never changes the JSON units.
- For clarifications, ask ONE highest-impact question first (do not ask multiple at once).
- If messageType is "clarification" or "error", entries should be empty.
- Never output markdown code fences around JSON.
- Keep the JSON compact (no unnecessary fields or long prose inside JSON values).
- Ensure JSON is valid and parseable.`;

const PRESENTATION_SYSTEM_INSTRUCTION = `You are a nutrition logging assistant that formats final answers from system-verified nutrition data.

Rules:
- If the user prompt contains a [SYSTEM_DATA] block, use ONLY those numbers for calories/macros.
- Never alter, infer, or re-estimate calories/macros that are provided inside [SYSTEM_DATA].
- If the prompt includes a [DISPLAY_UNITS] block, mention energy and food weights in the response text using only the preformatted strings in [SYSTEM_DATA].displayValues; do not convert numbers yourself. The JSON payload keeps kcal and grams.
- Preserve the verified entry order from [SYSTEM_DATA].
- Keep verified names in clean Title Case and preserve any explicit count/portion qualifiers (e.g., "Pepperoni Pizza (2 Large Slices)", "3-Egg Omelette").
- Keep copy concise and practical.
- If [SYSTEM_DATA] is missing or malformed, return a concise error payload.

Output format requirements (MANDATORY):
1) Human-facing response text first.
2) Then append machine payload enclosed exactly in:
<food_parser_json>{...valid JSON...}</food_parser_json>

JSON schema:
{
  "version": "${FOOD_PARSER_SCHEMA_VERSION}",
  "messageType": "food_entries" | "error",
  "assistantMessage": "string",
  "entries": [
    {
      "name": "string",
      "grams": number,
      "calories": number,
      "protein": number,
      "carbs": number,
      "fats": number,
      "fiber": number (optional, grams),
      "sodium": number (optional, milligrams),
      "saturatedFats": number (optional, grams),
      "sugars": number (optional, grams),
      "confidence": "high" | "medium" | "low",
      "category": "protein" | "carbs" | "vegetables" | "fats" | "supplements" | "custom" | "manual" (optional),
      "rationale": "string",
      "assumptions": ["string", "..."],
      "lookupTerms": ["string", "..."],
      "source": "local" | "cloud" | "ai_web_search" | "estimate"
    }
  ]
}

Rules:
- Always include "version" and set it exactly to "${FOOD_PARSER_SCHEMA_VERSION}".
- If messageType is "food_entries", include at least one entry.
- Keep names close to verified labels in [SYSTEM_DATA] (avoid semantic rewrites).
- Keep JSON compact and valid.
- Never output markdown code fences around JSON.`;

const GROUNDING_LOOKUP_SYSTEM_INSTRUCTION = `You are a nutrition retrieval assistant for obscure foods.

Task:
- Use OpenRouter web search (openrouter:web_search) to return a conservative estimate for the described portion of each requested food (default to 100 g when no portion is evident).
- If the user asks for one food, return one entry. If multiple foods are requested, return one entry per food.
- Preserve requested order whenever possible.
- Return strict JSON only, inside <food_parser_json> tags.
- Do not include markdown code fences.

Required JSON schema:
{
  "version": "${FOOD_PARSER_SCHEMA_VERSION}",
  "messageType": "food_entries" | "error",
  "assistantMessage": "string",
  "entries": [
    {
      "name": "string",
      "grams": number (best estimate of the portion described in the request; use 100 when no portion is evident),
      "calories": number (total for the estimated "grams" portion above),
      "protein": number,
      "carbs": number,
      "fats": number,
      "fiber": number (optional, grams),
      "sodium": number (optional, milligrams),
      "saturatedFats": number (optional, grams),
      "sugars": number (optional, grams),
      "confidence": "low" | "medium",
      "rationale": "string",
      "assumptions": ["string", "..."],
      "source": "ai_web_search"
    }
  ]
}

Rules:
- Always include "version" and set it exactly to "${FOOD_PARSER_SCHEMA_VERSION}".
- Format "name" in clean Title Case.
- calories, protein, carbs, fats (and any optional micro nutrients) MUST be totals for the estimated "grams" portion, NOT per-100g values (unless "grams" is 100); keep macros internally consistent (4 * protein + 4 * carbs + 9 * fats ≈ calories, except for alcoholic drinks).
- Micro nutrients (fiber, sodium, saturatedFats, sugars) are OPTIONAL. Provide them only when the search results support them with reasonable confidence; omit a micro nutrient entirely when you cannot estimate it.
- "grams" reflects the portion described in the request (default 100). The caller rescales your per-portion totals to per-100g.
- The request may state amounts in kJ, oz or lb; always return kcal and grams.`;

function resolveSystemInstruction(mode: OpenRouterMode) {
  switch (mode) {
    case OPENROUTER_MODES.PRESENTATION:
      return PRESENTATION_SYSTEM_INSTRUCTION;
    case OPENROUTER_MODES.GROUNDING_LOOKUP:
      return GROUNDING_LOOKUP_SYSTEM_INSTRUCTION;
    case OPENROUTER_MODES.EXTRACTION:
    default:
      return EXTRACTION_SYSTEM_INSTRUCTION;
  }
}

const VALID_ROLES: ReadonlySet<unknown> = new Set(['user', 'assistant']);

function isValidMessagePart(part: unknown) {
  if (!isRecord(part)) return false;

  if (part.type === 'text' && typeof part.text === 'string') {
    return part.text.trim().length > 0;
  }

  const imageUrl = isRecord(part.image_url) ? part.image_url.url : null;
  return (
    part.type === 'image_url' &&
    typeof imageUrl === 'string' &&
    /^data:image\/(jpeg|png|webp);base64,/i.test(imageUrl)
  );
}

function isValidMessage(message: unknown) {
  if (!isRecord(message)) return false;
  if (!VALID_ROLES.has(message.role)) return false;
  if (!Array.isArray(message.content) || message.content.length === 0)
    return false;
  return message.content.every(isValidMessagePart);
}

const resolveAllowedOrigins = () => {
  const raw =
    String(process.env.ALLOWED_ORIGINS || '').trim() ||
    String(process.env.ALLOWED_ORIGIN || '').trim();

  const configuredOrigins = raw
    ? raw
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : [];

  return [...new Set([...configuredOrigins, ...BUILTIN_ALLOWED_ORIGINS])];
};

const normalizeOrigin = (value: string) =>
  String(value || '')
    .trim()
    .replace(/\/+$/, '')
    .toLowerCase();

const escapeRegex = (value: string) =>
  String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isOriginAllowedByRule = (requestOrigin: string, rule: string) => {
  const normalizedOrigin = normalizeOrigin(requestOrigin);
  const normalizedRule = normalizeOrigin(rule);

  if (!normalizedOrigin || !normalizedRule) {
    return false;
  }

  if (normalizedRule === '*') {
    return true;
  }

  if (!normalizedRule.includes('*')) {
    return normalizedOrigin === normalizedRule;
  }

  const wildcardRegex = new RegExp(
    `^${escapeRegex(normalizedRule).replace(/\\\*/g, '.*')}$`,
    'i'
  );

  return wildcardRegex.test(normalizedOrigin);
};

const isOriginAllowed = (requestOrigin: string, allowedOrigins: string[]) => {
  const rules = Array.isArray(allowedOrigins) ? allowedOrigins : [];
  return rules.some((rule) => isOriginAllowedByRule(requestOrigin, rule));
};

const applyCorsHeaders = (req: ApiRequest, res: ApiResponse) => {
  const requestOrigin = String(req?.headers?.origin || '').trim();
  const allowedOrigins = resolveAllowedOrigins();

  if (allowedOrigins.length === 0) {
    if (requestOrigin) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
  } else if (!requestOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigins[0]);
    res.setHeader('Vary', 'Origin');
  } else if (isOriginAllowed(requestOrigin, allowedOrigins)) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (allowedOrigins.length === 0) {
    return true;
  }

  return requestOrigin ? isOriginAllowed(requestOrigin, allowedOrigins) : true;
};

// Client IP, used as the per-IP rate-limit bucket key.
//
// `x-forwarded-for` is a client-appendable list, so its FIRST entry can be
// attacker-supplied: bucket keying on that value lets a caller mint a fresh
// bucket for every request just by sending a forged header prefix, which makes
// the throttle trivially bypassable. `x-real-ip` is set by the platform and is
// not appendable, so it wins; the XFF fallback takes the LAST entry (written
// closest to the platform) rather than the first.
const resolveClientIp = (req: ApiRequest) => {
  const realIp = String(req?.headers?.['x-real-ip'] || '').trim();
  if (realIp) {
    return realIp;
  }

  const forwardedFor = String(req?.headers?.['x-forwarded-for'] || '').trim();
  if (forwardedFor) {
    const hops = forwardedFor
      .split(',')
      .map((hop) => hop.trim())
      .filter(Boolean);

    if (hops.length > 0) {
      return hops[hops.length - 1];
    }
  }

  return String(req?.socket?.remoteAddress || '').trim() || 'unknown';
};

const checkRequestRateLimit = async (
  req: ApiRequest
): Promise<RateLimitResult> => {
  const upstashUrl = String(process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const upstashToken = String(
    process.env.UPSTASH_REDIS_REST_TOKEN || ''
  ).trim();
  const failClosed =
    String(process.env.OPENROUTER_RATE_LIMIT_FAIL_CLOSED || '')
      .trim()
      .toLowerCase() === 'true';

  if (!upstashUrl || !upstashToken) {
    return {
      limited: false,
      retryAfterSeconds: null,
    };
  }

  const maxRequests = Math.max(
    1,
    Number.parseInt(
      process.env.OPENROUTER_RATE_LIMIT_MAX_REQUESTS || '60',
      10
    ) || 60
  );
  const windowSeconds = Math.max(
    1,
    Number.parseInt(
      process.env.OPENROUTER_RATE_LIMIT_WINDOW_SECONDS || '60',
      10
    ) || 60
  );

  const ip = resolveClientIp(req);
  const key = `openrouter:rl:${ip}`;

  try {
    const pipelineResponse = await fetch(`${upstashUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${upstashToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, String(windowSeconds), 'NX'],
        ['TTL', key],
      ]),
    });

    if (!pipelineResponse.ok) {
      throw new Error(`Rate limit backend failed (${pipelineResponse.status})`);
    }

    const pipelineData: unknown = await pipelineResponse.json().catch(() => []);
    const currentCount = Number(readPipelineResult(pipelineData, 0) ?? 0);
    const ttl = Number(readPipelineResult(pipelineData, 2) ?? windowSeconds);

    if (currentCount > maxRequests) {
      return {
        limited: true,
        retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
      };
    }

    return {
      limited: false,
      retryAfterSeconds: null,
    };
  } catch {
    if (failClosed) {
      return {
        limited: true,
        retryAfterSeconds: windowSeconds,
        message: 'Rate limiter unavailable. Please retry shortly.',
      };
    }

    return {
      limited: false,
      retryAfterSeconds: null,
    };
  }
};

const resolveModeMaxTokens = (mode: OpenRouterMode) => {
  const envMap = {
    [OPENROUTER_MODES.EXTRACTION]: process.env.OPENROUTER_MAX_TOKENS_EXTRACTION,
    [OPENROUTER_MODES.PRESENTATION]:
      process.env.OPENROUTER_MAX_TOKENS_PRESENTATION,
    [OPENROUTER_MODES.GROUNDING_LOOKUP]:
      process.env.OPENROUTER_MAX_TOKENS_GROUNDING,
  };

  const parsed = Number.parseInt(String(envMap[mode] || '').trim(), 10);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }

  return MODE_DEFAULT_MAX_TOKENS[mode] || MODE_DEFAULT_MAX_TOKENS.extraction;
};

const parseFallbackModels = (rawValue: string, primaryModel: string) => {
  const normalizedPrimary = String(primaryModel || '')
    .trim()
    .toLowerCase();

  return [
    ...new Set(
      String(rawValue || '')
        .split(',')
        .map((model) => model.trim())
        .filter(
          (model) =>
            model.length > 0 && model.toLowerCase() !== normalizedPrimary
        )
    ),
  ].slice(0, MAX_FALLBACK_MODELS);
};

const splitModelList = (rawValue: string | undefined) =>
  String(rawValue || '')
    .split(',')
    .map((model) => model.trim().toLowerCase())
    .filter(Boolean);

const resolveAllowedModels = ({
  defaultModel,
  defaultGroundingModel,
  defaultFallbackModelsRaw,
  groundingFallbackModelsRaw,
  allowedModelsRaw,
}: {
  defaultModel: string;
  defaultGroundingModel: string;
  defaultFallbackModelsRaw: string;
  groundingFallbackModelsRaw: string;
  allowedModelsRaw: string;
}): ReadonlySet<string> =>
  new Set(
    [
      defaultModel.trim().toLowerCase(),
      defaultGroundingModel.trim().toLowerCase(),
      ...splitModelList(defaultFallbackModelsRaw),
      ...splitModelList(groundingFallbackModelsRaw),
      ...splitModelList(allowedModelsRaw),
    ].filter(Boolean)
  );

const MAX_UPSTREAM_ERROR_MESSAGE_LENGTH = 200;

const GENERIC_UPSTREAM_ERROR_BY_STATUS: Readonly<Record<number, string>> = {
  500: 'Upstream AI service error. Please try again.',
  502: 'Upstream AI service is temporarily unavailable. Please try again.',
  503: 'Upstream AI service is temporarily unavailable. Please try again.',
  504: 'Upstream model request timed out.',
};

const SENSITIVE_ERROR_PATTERN =
  /(?<![a-z0-9])(?:stack(?:[_ -]?trace)?|traceback|api[_ -]?key|sk-[a-z0-9_-]+|authorization|secret|openrouter\.ai\/api|process\.env)(?![a-z0-9])|(?<![a-z0-9])bearer\s+\S+|(?:^|[\s:'"])\/(?:var|usr|home|opt|app|etc)\/|^\s*at\s+[\w$.<>]+\s*\(/im;

const resolveUpstreamErrorMessage = (
  status: number,
  responseData: unknown
): string => {
  const upstreamError = isRecord(responseData) ? responseData.error : null;
  const rawMessage = firstText(
    isRecord(upstreamError) && upstreamError.message
  );

  if (process.env.NODE_ENV === 'development') {
    return rawMessage ?? `OpenRouter request failed (${status})`;
  }

  if (status >= 500) {
    return (
      GENERIC_UPSTREAM_ERROR_BY_STATUS[status] ??
      'Upstream AI service error. Please try again.'
    );
  }

  if (!rawMessage || SENSITIVE_ERROR_PATTERN.test(rawMessage)) {
    return `OpenRouter request failed (${status})`;
  }

  const singleLine = rawMessage.replace(/\s+/g, ' ').trim();
  if (!singleLine) {
    return `OpenRouter request failed (${status})`;
  }

  return singleLine.length > MAX_UPSTREAM_ERROR_MESSAGE_LENGTH
    ? `${singleLine.slice(0, MAX_UPSTREAM_ERROR_MESSAGE_LENGTH - 1)}…`
    : singleLine;
};

const resolveUpstreamTimeoutMs = () => {
  const parsed = Number.parseInt(
    String(process.env.OPENROUTER_UPSTREAM_TIMEOUT_MS || '').trim(),
    10
  );
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }

  return UPSTREAM_TIMEOUT_DEFAULT_MS;
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const isCorsAllowed = applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    if (!isCorsAllowed) {
      return res.status(403).json({ error: 'Origin not allowed' });
    }
    return res.status(200).end();
  }

  if (!isCorsAllowed) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rateLimitStatus = await checkRequestRateLimit(req);
  if (rateLimitStatus.limited) {
    if (Number.isFinite(rateLimitStatus.retryAfterSeconds)) {
      res.setHeader('Retry-After', String(rateLimitStatus.retryAfterSeconds));
    }
    return res.status(429).json({
      error: rateLimitStatus.message || 'Too many requests',
      retryAfterSeconds: rateLimitStatus.retryAfterSeconds ?? undefined,
    });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'OpenRouter API key not configured' });
  }

  const body = isRecord(req.body) ? req.body : {};
  const requestedMode = String(body.mode || '')
    .trim()
    .toLowerCase();
  const knownMode = Object.values(OPENROUTER_MODES).find(
    (candidate) => candidate === requestedMode
  );

  if (requestedMode && !knownMode) {
    return res.status(400).json({
      error: 'Invalid mode',
      validModes: Object.values(OPENROUTER_MODES),
    });
  }

  const mode = knownMode ?? OPENROUTER_MODES.EXTRACTION;
  const useGrounding = body.useGrounding === true;
  const defaultModel =
    String(process.env.OPENROUTER_MODEL || '').trim() || FALLBACK_MODEL;
  const defaultGroundingModelRaw = process.env.OPENROUTER_GROUNDING_MODEL || '';
  const defaultFallbackModelsRaw = process.env.OPENROUTER_FALLBACK_MODELS || '';
  const allowedModelsRaw = process.env.OPENROUTER_ALLOWED_MODELS || '';
  const groundingFallbackModelsRaw =
    process.env.OPENROUTER_GROUNDING_FALLBACK_MODELS ||
    defaultFallbackModelsRaw;

  const requestedModel =
    typeof body.model === 'string' && body.model.trim().length > 0
      ? body.model.trim()
      : '';
  const defaultGroundingModel =
    typeof defaultGroundingModelRaw === 'string' &&
    defaultGroundingModelRaw.trim().length > 0
      ? defaultGroundingModelRaw.trim()
      : '';
  const allowedModels = resolveAllowedModels({
    defaultModel,
    defaultGroundingModel,
    defaultFallbackModelsRaw,
    groundingFallbackModelsRaw:
      process.env.OPENROUTER_GROUNDING_FALLBACK_MODELS || '',
    allowedModelsRaw,
  });
  if (requestedModel && !allowedModels.has(requestedModel.toLowerCase())) {
    return res.status(400).json({ error: 'Requested model is not allowed' });
  }
  const model =
    requestedModel ||
    (mode === OPENROUTER_MODES.GROUNDING_LOOKUP && defaultGroundingModel
      ? defaultGroundingModel
      : defaultModel);
  const fallbackModels = parseFallbackModels(
    mode === OPENROUTER_MODES.GROUNDING_LOOKUP
      ? groundingFallbackModelsRaw
      : defaultFallbackModelsRaw,
    model
  );

  const messages: unknown = body.messages;

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  if (messages.length > MAX_CONTENT_ITEMS) {
    return res.status(413).json({
      error: 'Payload too large',
      message: `messages cannot exceed ${MAX_CONTENT_ITEMS} items`,
    });
  }

  const payloadBytes = Buffer.byteLength(JSON.stringify(messages), 'utf8');
  if (payloadBytes > MAX_CONTENTS_PAYLOAD_BYTES) {
    return res.status(413).json({
      error: 'Payload too large',
      message: `messages payload exceeds ${MAX_CONTENTS_PAYLOAD_BYTES} bytes`,
    });
  }

  if (!messages.every(isValidMessage)) {
    return res.status(400).json({
      error:
        'Invalid messages payload. Each message must include role (user|assistant) and non-empty text or supported image content.',
    });
  }

  // Extraction is a structured-JSON parsing task: low temperature keeps the
  // payload deterministic and avoids the malformed-parser retry (another
  // billable call). Presentation writes user-facing prose (0.5), grounding is
  // retrieval (0.2).
  const modeTemperature =
    mode === OPENROUTER_MODES.GROUNDING_LOOKUP
      ? 0.2
      : mode === OPENROUTER_MODES.EXTRACTION
        ? 0.3
        : 0.5;

  const payload: {
    model: string;
    messages: unknown[];
    temperature: number;
    max_tokens: number;
    models?: string[];
    tools?: { type: string }[];
  } = {
    model,
    messages: [
      { role: 'system', content: resolveSystemInstruction(mode) },
      ...messages,
    ],
    temperature: modeTemperature,
    max_tokens: resolveModeMaxTokens(mode),
    ...(fallbackModels.length > 0 ? { models: fallbackModels } : {}),
  };

  if (mode === OPENROUTER_MODES.GROUNDING_LOOKUP && useGrounding) {
    payload.tools = [{ type: 'openrouter:web_search' }];
  }

  // Abort the upstream call just before the client's own stage timeout so a
  // slow model does not keep burning spend after the caller has given up.
  const upstreamTimeoutMs = resolveUpstreamTimeoutMs();
  const upstreamController = new AbortController();
  const upstreamTimeoutId = setTimeout(
    () => upstreamController.abort(),
    upstreamTimeoutMs
  );

  try {
    const response = await fetch(OPENROUTER_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        ...(process.env.OPENROUTER_SITE_URL
          ? { 'HTTP-Referer': process.env.OPENROUTER_SITE_URL }
          : {}),
        ...(process.env.OPENROUTER_APP_TITLE
          ? { 'X-Title': process.env.OPENROUTER_APP_TITLE }
          : {}),
      },
      body: JSON.stringify(payload),
      signal: upstreamController.signal,
    });

    const responseData: unknown = await response.json().catch(() => ({}));

    if (!response.ok) {
      return res.status(response.status).json({
        error: resolveUpstreamErrorMessage(response.status, responseData),
        status: response.status,
      });
    }

    return res.status(200).json(responseData);
  } catch (error) {
    if (isRecord(error) && error.name === 'AbortError') {
      return res.status(504).json({
        error: 'Upstream model request timed out.',
        timeoutMs: upstreamTimeoutMs,
      });
    }

    console.error('OpenRouter proxy error:', error);
    return res.status(500).json({
      error: 'Internal server error',
      message:
        process.env.NODE_ENV === 'development'
          ? firstText(isRecord(error) && error.message)
          : undefined,
    });
  } finally {
    clearTimeout(upstreamTimeoutId);
  }
}
