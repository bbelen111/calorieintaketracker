// This file has its own manual chunk, which absorbs whatever it imports. Never
// import app modules the boot bundle also uses: the chunk would then load at
// launch. Callers pass in anything derived from app code (e.g. `unitsNote`).
import { Capacitor } from '@capacitor/core';
import { RAG_GROUNDING_BATCH_MAX_NAMES } from './ragBudget.ts';
import type {
  AiChatResult,
  AiFoodEntry,
  FoodParserPayload,
  GroundedBatch,
  GroundedEstimate,
  LookupConfidence,
} from '../types/ai.ts';
import type { NutrientKey } from '../types/food.ts';
import type { Untrusted } from '../types/primitives.ts';

// Only used where `btoa` is missing (Node).
declare const Buffer: {
  from(data: string, encoding: string): { toString(encoding: string): string };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

interface InlineData {
  mimeType: string;
  data: string;
}

type ContentPart =
  | { text: string; inlineData?: undefined }
  | { text?: undefined; inlineData: InlineData };

type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface OutgoingMessage {
  role: string;
  content: MessagePart[];
}

interface HistoryPart {
  text?: unknown;
  inlineData?: Partial<InlineData>;
  file?: unknown;
}

/** An earlier chat message; plain text, or parts with images. */
export interface ChatHistoryItem {
  role?: string;
  content?: unknown;
  text?: unknown;
  parts?: HistoryPart[];
  files?: File[];
}

/** The proxy's reply, unvalidated. */
interface ProviderResponse {
  choices?: { finish_reason?: unknown; message?: { content?: unknown } }[];
  candidates?: { content?: { parts?: { text?: unknown }[] } }[];
  error?: unknown;
  status?: unknown;
  code?: unknown;
}

interface RequestBody {
  messages: OutgoingMessage[];
  model?: string;
  mode: string;
  useGrounding: boolean;
}

type RawEntry = Untrusted<AiFoodEntry>;
type EntryNormalizer = (entry: RawEntry) => AiFoodEntry | null;

interface RequestOptions {
  message?: string | null;
  history?: ChatHistoryItem[];
  model?: string;
  signal?: AbortSignal | null;
  timeoutMs?: number;
}

export interface MessageOptions extends RequestOptions {
  files?: File[];
  mode?: string;
  expectFoodParser?: boolean;
  useGrounding?: boolean;
}

export interface ExtractionOptions extends RequestOptions {
  files?: File[];
  foodContextSummary?: string;
  unitsNote?: string;
}

export interface PresentationOptions extends RequestOptions {
  systemData?: unknown;
  unitsNote?: string;
}

export const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_COUNT = 3;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const FOOD_PARSER_SCHEMA_VERSION = '1.1.0';
const FOOD_PARSER_JSON_TAG = 'food_parser_json';
const FOOD_ENTRY_CONFIDENCE = new Set<LookupConfidence>([
  'high',
  'medium',
  'low',
]);
const FOOD_ENTRY_CATEGORIES = new Set([
  'protein',
  'carbs',
  'vegetables',
  'fats',
  'supplements',
  'custom',
  'manual',
]);
const FOOD_MESSAGE_TYPES = new Set([
  'food_entries',
  'clarification',
  'error',
  'extraction',
]);
export const OPENROUTER_REQUEST_MODE = Object.freeze({
  EXTRACTION: 'extraction',
  PRESENTATION: 'presentation',
  GROUNDING_LOOKUP: 'grounding_lookup',
});

// Default on so every build (local dev, iOS, Android) runs deterministic
// database verification unless explicitly opted out via VITE_AI_CHAT_RAG_ENABLED=false.
export const AI_CHAT_RAG_ENABLED =
  String(import.meta.env?.VITE_AI_CHAT_RAG_ENABLED ?? '')
    .trim()
    .toLowerCase() !== 'false';

const API_BASE = (
  (typeof import.meta.env?.VITE_OPENROUTER_API_BASE === 'string'
    ? import.meta.env.VITE_OPENROUTER_API_BASE
    : '') || 'https://calorieintaketracker.vercel.app/api/openrouter'
).trim();

const GROUNDING_MODEL_OVERRIDE =
  typeof import.meta.env?.VITE_OPENROUTER_GROUNDING_MODEL === 'string' &&
  import.meta.env.VITE_OPENROUTER_GROUNDING_MODEL.trim().length > 0
    ? import.meta.env.VITE_OPENROUTER_GROUNDING_MODEL.trim()
    : undefined;

const RATE_LIMIT_MAX_RETRIES = 2;
const RATE_LIMIT_BACKOFF_BASE_MS = 400;
const CLIENT_RATE_LIMIT_MAX_REQUESTS_PER_WINDOW = 15;
const CLIENT_RATE_LIMIT_WINDOW_MS = 60_000;
const CLIENT_RATE_LIMIT_MAX_WAIT_MS = 60_000;
const TRANSIENT_HTTP_MAX_RETRIES = 2;
const TRANSIENT_HTTP_BACKOFF_BASE_MS = 250;
const TRANSIENT_HTTP_RETRY_STATUSES = new Set([502, 503, 504]);
const NO_TEXT_MAX_RETRIES = 1;
const MALFORMED_PARSER_MAX_RETRIES = 1;
let rateLimitBackoffQueue: Promise<void> = Promise.resolve();
let requestSlotQueue: Promise<void> = Promise.resolve();
let requestTimestampsMs: number[] = [];
const foodParserRegistry: Map<string, EntryNormalizer> = new Map();

export class OpenRouterError extends Error {
  declare status: number;
  declare details: unknown;

  constructor(message: string, status = 0, details: unknown = null) {
    super(message);
    this.name = 'OpenRouterError';
    this.status = status;
    this.details = details;
  }
}

function extractOpenRouterText(data: ProviderResponse | null): string {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();

  if (Array.isArray(content)) {
    return content
      .map((part) =>
        isRecord(part) && part.type === 'text'
          ? asNonEmptyString(part.text)
          : null
      )
      .filter(Boolean)
      .join('\n\n');
  }

  const legacyCandidates = Array.isArray(data?.candidates)
    ? data.candidates
    : [];
  return legacyCandidates
    .flatMap((candidate) => candidate?.content?.parts || [])
    .map((part) => asNonEmptyString(part?.text))
    .filter(Boolean)
    .join('\n\n');
}

function clampNumber(
  value: unknown,
  {
    min = 0,
    max = Number.POSITIVE_INFINITY,
  }: { min?: number; max?: number } = {}
): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  return Math.min(Math.max(parsed, min), max);
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeSchemaVersion(value: unknown): string | null {
  const parsed = asNonEmptyString(value);
  if (!parsed) {
    return null;
  }

  if (!/^\d+\.\d+\.\d+$/.test(parsed)) {
    return null;
  }

  return parsed;
}

function normalizeHistoryRole(role: unknown) {
  return role === 'assistant' || role === 'model' ? 'model' : 'user';
}

function normalizeInlineHistoryPart(
  part: HistoryPart | null
): ContentPart | null {
  if (!part || typeof part !== 'object') {
    return null;
  }

  const text = asNonEmptyString(part.text);
  if (text) {
    return { text };
  }

  const mimeType = asNonEmptyString(part.inlineData?.mimeType);
  const data = asNonEmptyString(part.inlineData?.data);
  return mimeType && data ? { inlineData: { mimeType, data } } : null;
}

async function normalizeAsyncHistoryPart(
  part: HistoryPart | null
): Promise<ContentPart | null> {
  if (!part || typeof part !== 'object') {
    return null;
  }

  const inlinePart = normalizeInlineHistoryPart(part);
  if (inlinePart) {
    return inlinePart;
  }

  if (part.file instanceof File) {
    return { inlineData: await fileToInlineData(part.file) };
  }

  return null;
}

function normalizeFoodParserEntryV1(entry: RawEntry): AiFoodEntry | null {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const name = asNonEmptyString(entry.name);
  if (!name) {
    return null;
  }

  const calories = clampNumber(entry.calories, { min: 0, max: 10000 });
  const protein = clampNumber(entry.protein, { min: 0, max: 1000 });
  const carbs = clampNumber(entry.carbs, { min: 0, max: 1000 });
  const fats = clampNumber(entry.fats, { min: 0, max: 1000 });

  if (calories == null || protein == null || carbs == null || fats == null) {
    return null;
  }

  const grams = clampNumber(entry.grams, { min: 1, max: 2000 });
  const confidenceRaw = asNonEmptyString(entry.confidence)?.toLowerCase();
  const confidence = FOOD_ENTRY_CONFIDENCE.has(confidenceRaw)
    ? confidenceRaw
    : 'medium';

  const assumptions = Array.isArray(entry.assumptions)
    ? entry.assumptions
        .map((item) => asNonEmptyString(item))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const normalizedLookupTerms = Array.isArray(entry.lookupTerms)
    ? entry.lookupTerms
        .map((item) => asNonEmptyString(item))
        .filter(Boolean)
        .slice(0, 6)
    : Array.isArray(entry.lookup_queries)
      ? entry.lookup_queries
          .map((item) => asNonEmptyString(item))
          .filter(Boolean)
          .slice(0, 6)
      : [];

  const rawCategory = asNonEmptyString(entry.category)?.toLowerCase();
  const category = FOOD_ENTRY_CATEGORIES.has(rawCategory) ? rawCategory : null;

  return {
    name,
    grams,
    calories: Math.round(calories),
    protein: Math.round(protein * 10) / 10,
    carbs: Math.round(carbs * 10) / 10,
    fats: Math.round(fats * 10) / 10,
    confidence,
    rationale: asNonEmptyString(entry.rationale),
    assumptions,
    ...(normalizedLookupTerms.length > 0
      ? { lookupTerms: normalizedLookupTerms }
      : {}),
    ...(category ? { category } : {}),
  };
}

// Micro nutrient keys shared by the v1.1 normalizer. Bounds keep parity with
// the canonical nutrient module (grams 0-1000, sodium 0-10000 mg).
const MICRO_NUTRIENT_CLAMPS = {
  fiber: { min: 0, max: 1000 },
  sodium: { min: 0, max: 10000 },
  saturatedFats: { min: 0, max: 1000 },
  sugars: { min: 0, max: 1000 },
};
const MICRO_NUTRIENT_KEYS: NutrientKey[] = [
  'fiber',
  'sodium',
  'saturatedFats',
  'sugars',
];

const roundMicroValue = (value: number, key: string) => {
  const decimals = key === 'sodium' ? 0 : 1;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/**
 * v1.1.0 extended parser normalizer. Adds OPTIONAL fiber/sodium/
 * saturatedFats/sugars fields (omitted = untracked, never zero-invented).
 * Macros and the rest of the payload stay byte-for-byte compatible with v1.
 */
function normalizeFoodParserEntryV1Dot1(entry: RawEntry): AiFoodEntry | null {
  const base = normalizeFoodParserEntryV1(entry);
  if (!base) {
    return null;
  }

  const micros: Partial<Record<NutrientKey, number>> = {};
  MICRO_NUTRIENT_KEYS.forEach((key) => {
    const raw = entry?.[key];
    if (raw == null || raw === '') {
      return;
    }
    const numeric = clampNumber(raw, MICRO_NUTRIENT_CLAMPS[key]);
    if (numeric == null) {
      return;
    }
    micros[key] = roundMicroValue(numeric, key);
  });

  return {
    ...base,
    ...micros,
  };
}

export function registerFoodParserVersion(
  version: string,
  normalizer: EntryNormalizer
): boolean {
  const normalizedVersion = normalizeSchemaVersion(version);
  if (!normalizedVersion || typeof normalizer !== 'function') {
    return false;
  }

  foodParserRegistry.set(normalizedVersion, normalizer);
  return true;
}

function resolveFoodParserEntryNormalizer(version: unknown): EntryNormalizer {
  const normalizedVersion = normalizeSchemaVersion(version);
  return (
    (normalizedVersion && foodParserRegistry.get(normalizedVersion)) ||
    foodParserRegistry.get(FOOD_PARSER_SCHEMA_VERSION) ||
    normalizeFoodParserEntryV1
  );
}

registerFoodParserVersion(
  FOOD_PARSER_SCHEMA_VERSION,
  normalizeFoodParserEntryV1Dot1
);
// Legacy v1 payloads keep resolving through the original strict normalizer so
// old cached / in-flight extraction results never break.
registerFoodParserVersion('1.0.0', normalizeFoodParserEntryV1);

function stripFoodParserPayload(text: unknown): string {
  if (typeof text !== 'string' || !text.trim()) {
    return '';
  }

  const pattern = new RegExp(
    `<${FOOD_PARSER_JSON_TAG}>[\\s\\S]*?<\\/${FOOD_PARSER_JSON_TAG}>`,
    'gi'
  );

  const withoutCompleteBlocks = text.replace(pattern, '').trim();

  const startTag = `<${FOOD_PARSER_JSON_TAG}>`;
  const danglingStartIndex = withoutCompleteBlocks
    .toLowerCase()
    .indexOf(startTag.toLowerCase());

  if (danglingStartIndex === -1) {
    return withoutCompleteBlocks;
  }

  return withoutCompleteBlocks.slice(0, danglingStartIndex).trim();
}

export function parseFoodParserPayloadFromText(text: unknown): {
  displayText: string;
  payload: FoodParserPayload | null;
} {
  const fallback = {
    displayText: stripFoodParserPayload(text),
    payload: null,
  };

  if (typeof text !== 'string' || !text.trim()) {
    return fallback;
  }

  const pattern = new RegExp(
    `<${FOOD_PARSER_JSON_TAG}>([\\s\\S]*?)<\\/${FOOD_PARSER_JSON_TAG}>`,
    'i'
  );
  const match = text.match(pattern);

  if (!match || !match[1]) {
    return fallback;
  }

  try {
    const parsed = JSON.parse(match[1]);
    if (!isRecord(parsed)) {
      return fallback;
    }

    const messageTypeRaw =
      asNonEmptyString(parsed.messageType)?.toLowerCase() ?? null;
    const messageType = FOOD_MESSAGE_TYPES.has(messageTypeRaw)
      ? messageTypeRaw
      : null;
    if (!messageType) {
      return fallback;
    }

    const parsedVersion = normalizeSchemaVersion(parsed.version);
    const normalizeFoodParserEntry =
      resolveFoodParserEntryNormalizer(parsedVersion);
    const entries = Array.isArray(parsed.entries)
      ? parsed.entries
          .map((entry) =>
            normalizeFoodParserEntry(isRecord(entry) ? entry : null)
          )
          .filter(Boolean)
      : [];

    const assistantMessageFromPayload = asNonEmptyString(
      parsed.assistantMessage
    );
    const assistantMessage =
      assistantMessageFromPayload ?? stripFoodParserPayload(text);

    return {
      displayText: assistantMessage,
      payload: {
        version: parsedVersion,
        messageType,
        entries,
        followUpQuestion: asNonEmptyString(parsed.followUpQuestion),
        // Top-level lookup terms: emitted by extraction on clarification
        // payloads so the grounded fallback has a clean food query instead of
        // the raw user text. Absent on older schemas — normalized to [].
        lookupTerms: Array.isArray(parsed.lookupTerms)
          ? parsed.lookupTerms
              .map((item) => asNonEmptyString(item))
              .filter(Boolean)
              .slice(0, 6)
          : [],
      },
    };
  } catch {
    return fallback;
  }
}

function resolveNoTextReason(data: ProviderResponse | null) {
  const finishReason = String(data?.choices?.[0]?.finish_reason || '');
  if (finishReason.toLowerCase() === 'content_filter') {
    return 'Response blocked by safety filters. Try rephrasing your request or using a different image.';
  }

  if (finishReason === 'length') {
    return 'The assistant response was cut off. Please ask a shorter or more specific question.';
  }

  if (!Array.isArray(data?.choices) || data.choices.length === 0) {
    return 'No response was returned by OpenRouter. Please try again. If this keeps happening, check your OPENROUTER_MODEL setting in Vercel.';
  }

  return 'The assistant returned no readable text. Please try again with a clearer prompt or different image.';
}

function shouldRetryNoTextResponse(data: ProviderResponse | null) {
  const hasChoices = Array.isArray(data?.choices) && data.choices.length > 0;
  if (hasChoices) {
    return false;
  }
  return true;
}

function getFormatCorrectionHint(mode: string) {
  if (mode === OPENROUTER_REQUEST_MODE.PRESENTATION) {
    return 'FORMAT CORRECTION: Respond with concise text plus a valid <food_parser_json> block matching the presentation schema exactly.';
  }

  if (mode === OPENROUTER_REQUEST_MODE.GROUNDING_LOOKUP) {
    return 'FORMAT CORRECTION: Return strict grounded lookup parser JSON in <food_parser_json> tags with one 100g entry per requested food.';
  }

  return 'FORMAT CORRECTION: Respond with concise text plus valid <food_parser_json> matching the extraction schema exactly.';
}

function appendFormatCorrectionHint(
  requestBody: RequestBody,
  mode: string
): RequestBody {
  return {
    ...requestBody,
    messages: [
      ...(Array.isArray(requestBody?.messages) ? requestBody.messages : []),
      {
        role: 'user',
        content: [{ type: 'text', text: getFormatCorrectionHint(mode) }],
      },
    ],
  };
}

async function sleepWithSignal(ms: number, signal: AbortSignal | null) {
  if (!Number.isFinite(ms) || ms <= 0) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const timeoutId = setTimeout(resolve, ms);

    if (!signal) {
      return;
    }

    const onAbort = () => {
      clearTimeout(timeoutId);
      const abortError = new Error('aborted');
      abortError.name = 'AbortError';
      reject(abortError);
    };

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function queueRateLimitBackoff(
  delayMs: number,
  signal: AbortSignal | null
) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const previous = rateLimitBackoffQueue;
  rateLimitBackoffQueue = gate;

  await previous;
  try {
    await sleepWithSignal(delayMs, signal);
  } finally {
    release();
    if (rateLimitBackoffQueue === gate) {
      rateLimitBackoffQueue = Promise.resolve();
    }
  }
}

function pruneRequestTimestamps(nowMs = Date.now()) {
  const cutoffMs = nowMs - CLIENT_RATE_LIMIT_WINDOW_MS;
  requestTimestampsMs = requestTimestampsMs.filter(
    (timestamp) => timestamp > cutoffMs
  );
}

function resolveRetryAfterMs(response: Response): number | null {
  const retryAfterRaw = response?.headers?.get?.('retry-after');
  if (!retryAfterRaw) {
    return null;
  }

  const asSeconds = Number(retryAfterRaw);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.round(asSeconds * 1000);
  }

  const asDateMs = Date.parse(retryAfterRaw);
  if (Number.isFinite(asDateMs)) {
    return Math.max(0, asDateMs - Date.now());
  }

  return null;
}

async function waitForClientRateLimitSlot(signal: AbortSignal | null) {
  while (true) {
    const nowMs = Date.now();
    pruneRequestTimestamps(nowMs);

    if (
      requestTimestampsMs.length < CLIENT_RATE_LIMIT_MAX_REQUESTS_PER_WINDOW
    ) {
      requestTimestampsMs.push(nowMs);
      return;
    }

    const earliestTimestamp = requestTimestampsMs[0] || nowMs;
    const waitMs = Math.max(
      0,
      CLIENT_RATE_LIMIT_WINDOW_MS - (nowMs - earliestTimestamp)
    );

    if (waitMs > CLIENT_RATE_LIMIT_MAX_WAIT_MS) {
      throw new OpenRouterError(
        'AI request limit reached (15 requests/min). Please wait a moment and try again.',
        429,
        {
          reason: 'client_rate_limit_window',
          retryAfterMs: waitMs,
        }
      );
    }

    await sleepWithSignal(waitMs + 25, signal);
  }
}

async function acquireClientRateLimitSlot(signal: AbortSignal | null) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  const previous = requestSlotQueue;
  requestSlotQueue = gate;

  await previous;
  try {
    await waitForClientRateLimitSlot(signal);
  } finally {
    release();
    if (requestSlotQueue === gate) {
      requestSlotQueue = Promise.resolve();
    }
  }
}

function isQuotaExhaustedSignal(
  status: unknown,
  data: ProviderResponse | null
) {
  if (Number(status) !== 429) {
    return false;
  }

  const providerError = isRecord(data?.error) ? data.error : {};
  const errorText = String(data?.error || '').toLowerCase();
  const statusText = String(data?.status || providerError.status || '')
    .toLowerCase()
    .trim();
  const codeText = String(data?.code || providerError.code || '')
    .toLowerCase()
    .trim();
  const detailsText =
    data && typeof data === 'object' ? JSON.stringify(data).toLowerCase() : '';
  const combined = `${errorText} ${statusText} ${codeText} ${detailsText}`;

  return (
    combined.includes('quota') ||
    combined.includes('resource_exhausted') ||
    combined.includes('daily limit') ||
    combined.includes('billing') ||
    combined.includes('exceeded your current quota')
  );
}

async function requestOpenRouter({
  body,
  signal,
}: {
  body: RequestBody;
  signal: AbortSignal;
}): Promise<{ response: Response; data: ProviderResponse }> {
  const resolvedBase = API_BASE || '/api/openrouter';

  if (Capacitor.isNativePlatform() && resolvedBase.startsWith('/')) {
    throw new OpenRouterError(
      'OpenRouter API base not configured for native. Set VITE_OPENROUTER_API_BASE to your deployed URL.',
      0
    );
  }

  const response = await fetch(resolvedBase, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    signal,
    body: JSON.stringify(body),
  });

  const payload = await response.json().catch(() => null);
  // Every value inside is `unknown`, so readers still have to check it.
  const data = (isRecord(payload) ? payload : {}) as ProviderResponse;

  return { response, data };
}

function createCombinedAbortSignal(
  externalSignal: AbortSignal | null | undefined,
  timeoutMs: number
) {
  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);

  if (!externalSignal) {
    return {
      signal: timeoutController.signal,
      cleanup: () => clearTimeout(timeoutId),
    };
  }

  const mergedController = new AbortController();

  const abortMerged = () => mergedController.abort();
  const abortExternal = () => mergedController.abort();

  timeoutController.signal.addEventListener('abort', abortMerged, {
    once: true,
  });
  externalSignal.addEventListener('abort', abortExternal, { once: true });

  return {
    signal: mergedController.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      timeoutController.signal.removeEventListener('abort', abortMerged);
      externalSignal.removeEventListener('abort', abortExternal);
    },
  };
}

export function validateAttachmentFile(file: unknown) {
  if (!(file instanceof File)) {
    throw new OpenRouterError('Invalid file attachment', 400);
  }

  if (!SUPPORTED_IMAGE_TYPES.includes(file.type)) {
    throw new OpenRouterError(
      'Only JPEG, PNG, or WebP images are supported',
      400
    );
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new OpenRouterError('Each image must be 5MB or smaller', 400);
  }

  return true;
}

export async function fileToInlineData(file: File): Promise<InlineData> {
  validateAttachmentFile(file);

  const buffer = await file.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }

  return {
    mimeType: file.type,
    data:
      typeof btoa === 'function'
        ? btoa(binary)
        : Buffer.from(binary, 'binary').toString('base64'),
  };
}

function toOpenRouterContentPart(part: ContentPart): MessagePart {
  if (typeof part?.text === 'string') {
    return { type: 'text', text: part.text };
  }

  return {
    type: 'image_url',
    image_url: {
      url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
    },
  };
}

export async function buildUserContent({
  message,
  files = [],
}: {
  message?: string | null;
  files?: File[];
}): Promise<OutgoingMessage> {
  const text = typeof message === 'string' ? message.trim() : '';

  if (!text && files.length === 0) {
    throw new OpenRouterError(
      'Type a message or attach at least one image',
      400
    );
  }

  if (files.length > MAX_IMAGE_COUNT) {
    throw new OpenRouterError('You can attach up to 3 images per message', 400);
  }

  const inlineParts = await Promise.all(
    files.map(async (file) => ({ inlineData: await fileToInlineData(file) }))
  );

  const textPart = text ? [{ text }] : [];

  return {
    role: 'user',
    content: [...textPart, ...inlineParts].map(toOpenRouterContentPart),
  };
}

export function buildOpenRouterContents(
  history: ChatHistoryItem[] | null = [],
  latestUserContent: OutgoingMessage
): OutgoingMessage[] {
  const normalizedHistory = Array.isArray(history)
    ? history
        .map((item) => {
          if (!item || typeof item !== 'object') return null;

          const role = normalizeHistoryRole(item.role);
          const contentText = asNonEmptyString(item.content ?? item.text);
          const explicitParts = Array.isArray(item.parts)
            ? item.parts.map(normalizeInlineHistoryPart).filter(Boolean)
            : [];
          const parts =
            explicitParts.length > 0
              ? explicitParts
              : contentText
                ? [{ text: contentText }]
                : [];

          if (parts.length === 0) return null;

          return {
            role: role === 'model' ? 'assistant' : 'user',
            content: parts.map(toOpenRouterContentPart),
          };
        })
        .filter(Boolean)
        .slice(-12)
    : [];

  return [...normalizedHistory, latestUserContent];
}

async function buildOpenRouterContentsForRequest(
  history: ChatHistoryItem[] | null = [],
  latestUserContent: OutgoingMessage
): Promise<OutgoingMessage[]> {
  const normalizedHistory = Array.isArray(history)
    ? (
        await Promise.all(
          history.map(async (item) => {
            if (!item || typeof item !== 'object') {
              return null;
            }

            const role = normalizeHistoryRole(item.role);
            const contentText = asNonEmptyString(item.content ?? item.text);
            const explicitParts = Array.isArray(item.parts)
              ? (
                  await Promise.all(
                    item.parts.map((part) => normalizeAsyncHistoryPart(part))
                  )
                ).filter(Boolean)
              : [];
            const fileParts = Array.isArray(item.files)
              ? (
                  await Promise.all(
                    item.files.map(async (file) => ({
                      inlineData: await fileToInlineData(file),
                    }))
                  )
                ).filter(Boolean)
              : [];
            const parts = [];

            if (explicitParts.length > 0) {
              parts.push(...explicitParts);
            } else {
              if (contentText) {
                parts.push({ text: contentText });
              }
              if (fileParts.length > 0) {
                parts.push(...fileParts);
              }
            }

            if (parts.length === 0) {
              return null;
            }

            return {
              role: role === 'model' ? 'assistant' : 'user',
              content: parts.map(toOpenRouterContentPart),
            };
          })
        )
      )
        .filter(Boolean)
        .slice(-12)
    : [];

  return [...normalizedHistory, latestUserContent];
}

export async function sendOpenRouterMessage({
  message,
  files = [],
  history = [],
  model,
  mode = OPENROUTER_REQUEST_MODE.EXTRACTION,
  expectFoodParser = false,
  useGrounding = false,
  signal,
  timeoutMs = 30000,
}: MessageOptions): Promise<AiChatResult> {
  const latestUserContent = await buildUserContent({ message, files });
  const messages = await buildOpenRouterContentsForRequest(
    history,
    latestUserContent
  );

  const { signal: requestSignal, cleanup } = createCombinedAbortSignal(
    signal,
    timeoutMs
  );

  try {
    let requestBody: RequestBody = {
      messages,
      model,
      mode,
      useGrounding: useGrounding === true,
    };
    let noTextRetries = 0;
    let malformedParserRetries = 0;
    let rateLimitRetries = 0;
    let transientHttpRetries = 0;

    while (true) {
      await acquireClientRateLimitSlot(requestSignal);

      const { response, data } = await requestOpenRouter({
        body: requestBody,
        signal: requestSignal,
      });

      if (!response.ok) {
        if (
          response.status === 429 &&
          rateLimitRetries < RATE_LIMIT_MAX_RETRIES
        ) {
          const retryAfterMs = resolveRetryAfterMs(response);
          const baseDelayMs =
            RATE_LIMIT_BACKOFF_BASE_MS * Math.pow(2, rateLimitRetries);
          const delayMs = retryAfterMs
            ? Math.max(retryAfterMs, baseDelayMs)
            : baseDelayMs;
          rateLimitRetries += 1;
          await queueRateLimitBackoff(delayMs, requestSignal);
          continue;
        }

        if (
          TRANSIENT_HTTP_RETRY_STATUSES.has(response.status) &&
          transientHttpRetries < TRANSIENT_HTTP_MAX_RETRIES
        ) {
          const delayMs =
            TRANSIENT_HTTP_BACKOFF_BASE_MS * Math.pow(2, transientHttpRetries);
          transientHttpRetries += 1;
          await sleepWithSignal(delayMs, requestSignal);
          continue;
        }

        if (response.status === 429) {
          if (isQuotaExhaustedSignal(response.status, data)) {
            throw new OpenRouterError(
              'The AI provider quota is currently exhausted. Please try again later or use manual search.',
              429,
              data
            );
          }

          throw new OpenRouterError(
            'The AI is processing too many requests. Please wait a moment or use the manual search.',
            429,
            data
          );
        }

        throw new OpenRouterError(
          asNonEmptyString(data?.error) ||
            `OpenRouter request failed (${response.status})`,
          response.status,
          data
        );
      }

      const resolvedText = extractOpenRouterText(data);

      if (!resolvedText && shouldRetryNoTextResponse(data)) {
        if (noTextRetries < NO_TEXT_MAX_RETRIES) {
          noTextRetries += 1;
          continue;
        }
      }

      if (!resolvedText) {
        throw new OpenRouterError(resolveNoTextReason(data), 502, data);
      }

      const parsedPayload = parseFoodParserPayloadFromText(resolvedText);

      if (
        expectFoodParser &&
        !parsedPayload.payload &&
        malformedParserRetries < MALFORMED_PARSER_MAX_RETRIES
      ) {
        malformedParserRetries += 1;
        requestBody = appendFormatCorrectionHint(requestBody, mode);
        continue;
      }

      if (expectFoodParser && !parsedPayload.payload) {
        throw new OpenRouterError(
          'The AI returned an invalid parser format. Please try again.',
          502,
          data
        );
      }

      return {
        text: parsedPayload.displayText,
        raw: data,
        foodParser: parsedPayload.payload,
      };
    }
  } catch (error) {
    if (error instanceof OpenRouterError) {
      throw error;
    }

    if (isRecord(error) && error.name === 'AbortError') {
      throw new OpenRouterError('Request timed out. Please try again.', 408);
    }

    throw new OpenRouterError(
      'Network error - check your connection',
      0,
      isRecord(error) ? asNonEmptyString(error.message) : null
    );
  } finally {
    cleanup();
  }
}

export async function sendOpenRouterExtraction({
  message,
  files = [],
  history = [],
  foodContextSummary = '',
  unitsNote = '',
  model,
  signal,
  timeoutMs = 30000,
}: ExtractionOptions): Promise<AiChatResult> {
  const composedMessage = composeExtractionMessage(
    message,
    foodContextSummary,
    unitsNote
  );

  return sendOpenRouterMessage({
    message: composedMessage,
    files,
    history,
    model,
    mode: OPENROUTER_REQUEST_MODE.EXTRACTION,
    expectFoodParser: true,
    useGrounding: false,
    signal,
    timeoutMs,
  });
}

export function composeExtractionMessage(
  message: unknown,
  foodContextSummary = '',
  unitsNote = ''
): string {
  const baseMessage = String(message ?? '').trim();
  const normalizedContext = String(foodContextSummary ?? '').trim();

  return [
    baseMessage,
    normalizedContext ? `[RECENT_FOOD_CONTEXT]\n${normalizedContext}` : '',
    unitsNote,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function sendOpenRouterPresentation({
  message,
  systemData,
  history = [],
  unitsNote = '',
  model,
  signal,
  timeoutMs = 30000,
}: PresentationOptions): Promise<AiChatResult> {
  const systemDataBlock =
    systemData && typeof systemData === 'object'
      ? `\n\n[SYSTEM_DATA]: ${JSON.stringify(systemData)}`
      : '';
  const baseMessage = [String(message ?? '').trim(), unitsNote]
    .filter(Boolean)
    .join('\n\n');

  return sendOpenRouterMessage({
    message: `${baseMessage}${systemDataBlock}`.trim(),
    files: [],
    history,
    model,
    mode: OPENROUTER_REQUEST_MODE.PRESENTATION,
    expectFoodParser: true,
    useGrounding: false,
    signal,
    timeoutMs,
  });
}

export async function fetchMacrosWithGrounding(
  foodName: unknown,
  signal?: AbortSignal | null,
  timeoutMs = 20000,
  model: string | undefined = GROUNDING_MODEL_OVERRIDE
): Promise<GroundedEstimate> {
  const normalizedFoodName = String(foodName ?? '').trim();
  if (!normalizedFoodName) {
    throw new OpenRouterError(
      'A food name is required for grounded lookup.',
      400
    );
  }

  const prompt = [
    `Estimate the nutrition for: ${normalizedFoodName}.`,
    'If a portion is described, estimate its grams (otherwise use 100) and report calories/macros for that portion.',
    'Return parser JSON only.',
  ].join(' ');

  const result = await sendOpenRouterMessage({
    message: prompt,
    files: [],
    history: [],
    model,
    mode: OPENROUTER_REQUEST_MODE.GROUNDING_LOOKUP,
    expectFoodParser: true,
    useGrounding: true,
    signal,
    timeoutMs,
  });

  const firstEntry = result?.foodParser?.entries?.[0];
  if (!firstEntry) {
    throw new OpenRouterError(
      'Grounded lookup returned no usable nutrition data.',
      502,
      result?.raw || null
    );
  }

  return buildGroundedEstimateFromEntry(firstEntry, normalizedFoodName);
}

const normalizeFoodLabel = (value: unknown) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Grounded entries report portion-aware values: `grams` is the model's best
// estimate of the described portion (default 100) and the macro values are
// totals for that portion. Everything is rescaled here to the canonical
// per-100g baseline plus a `portionGrams` hint, so callers can rebuild either
// representation. Older responses that hard-coded grams=100 scale by 1.
const GROUNDED_PORTION_MIN_GRAMS = 1;
const GROUNDED_PORTION_MAX_GRAMS = 2000;

const buildGroundedEstimateFromEntry = (
  entry: AiFoodEntry | undefined,
  fallbackName: string
): GroundedEstimate => {
  const portionGrams = Math.min(
    GROUNDED_PORTION_MAX_GRAMS,
    Math.max(
      GROUNDED_PORTION_MIN_GRAMS,
      Math.round(Number(entry?.grams) || 100)
    )
  );
  const per100gFactor = 100 / portionGrams;

  const scalePer100g = (value: unknown) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return 0;
    }
    return Math.round(numeric * per100gFactor * 10) / 10;
  };

  // Micro nutrients are null-preserving: omitted/non-finite stays undefined
  // (untracked), never coerced to zero.
  const passthroughMicroPer100g = (value: unknown) => {
    if (value == null || value === '') {
      return undefined;
    }
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return undefined;
    }
    return Math.round(numeric * per100gFactor * 10) / 10;
  };

  return {
    name:
      String(entry?.name || fallbackName).trim() || String(fallbackName || ''),
    per100g: {
      calories: scalePer100g(entry?.calories),
      protein: scalePer100g(entry?.protein),
      carbs: scalePer100g(entry?.carbs),
      fats: scalePer100g(entry?.fats),
      fiber: passthroughMicroPer100g(entry?.fiber),
      sodium: passthroughMicroPer100g(entry?.sodium),
      saturatedFats: passthroughMicroPer100g(entry?.saturatedFats),
      sugars: passthroughMicroPer100g(entry?.sugars),
    },
    portionGrams,
    confidence: entry?.confidence || 'low',
    rationale: entry?.rationale || null,
    assumptions: Array.isArray(entry?.assumptions) ? entry.assumptions : [],
    source: 'ai_web_search',
  };
};

export async function fetchMacrosWithGroundingBatch(
  foodNames: unknown[] | null,
  signal?: AbortSignal | null,
  timeoutMs = 25000,
  model: string | undefined = GROUNDING_MODEL_OVERRIDE
): Promise<GroundedBatch> {
  const normalizedFoodNames = Array.isArray(foodNames)
    ? foodNames
        .map((item) => String(item ?? '').trim())
        .filter(Boolean)
        .slice(0, RAG_GROUNDING_BATCH_MAX_NAMES)
    : [];

  if (normalizedFoodNames.length === 0) {
    throw new OpenRouterError(
      'At least one food name is required for grounded batch lookup.',
      400
    );
  }

  const promptLines = normalizedFoodNames
    .map((name, index) => `${index + 1}. ${name}`)
    .join('\n');

  const prompt = [
    'Find conservative nutrition estimates for each food below.',
    'If a portion is described, estimate its grams (otherwise use 100) and report calories/macros for that portion.',
    'Return parser JSON only.',
    'Keep entry order aligned to the list when possible.',
    '',
    promptLines,
  ].join('\n');

  const result = await sendOpenRouterMessage({
    message: prompt,
    files: [],
    history: [],
    model,
    mode: OPENROUTER_REQUEST_MODE.GROUNDING_LOOKUP,
    expectFoodParser: true,
    useGrounding: true,
    signal,
    timeoutMs,
  });

  const parsedEntries = Array.isArray(result?.foodParser?.entries)
    ? result.foodParser.entries
    : [];

  const usedEntryIndexes: Set<number> = new Set();
  const estimates = normalizedFoodNames.map((requestedName, index) => {
    const normalizedRequestedName = normalizeFoodLabel(requestedName);

    let matchedIndex = parsedEntries[index] ? index : -1;
    if (matchedIndex === -1) {
      matchedIndex = parsedEntries.findIndex((entry, candidateIndex) => {
        if (usedEntryIndexes.has(candidateIndex)) {
          return false;
        }

        const normalizedCandidateName = normalizeFoodLabel(entry?.name);
        if (!normalizedCandidateName || !normalizedRequestedName) {
          return false;
        }

        return (
          normalizedCandidateName === normalizedRequestedName ||
          normalizedCandidateName.includes(normalizedRequestedName) ||
          normalizedRequestedName.includes(normalizedCandidateName)
        );
      });
    }

    if (matchedIndex === -1) {
      return {
        requestedFoodName: requestedName,
        estimate: null,
      };
    }

    usedEntryIndexes.add(matchedIndex);
    return {
      requestedFoodName: requestedName,
      estimate: buildGroundedEstimateFromEntry(
        parsedEntries[matchedIndex],
        requestedName
      ),
    };
  });

  return {
    estimates,
  };
}

export const __resetOpenRouterRateLimitQueueForTests = () => {
  rateLimitBackoffQueue = Promise.resolve();
  requestSlotQueue = Promise.resolve();
  requestTimestampsMs = [];
};
