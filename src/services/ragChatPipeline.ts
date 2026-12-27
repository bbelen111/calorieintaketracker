/**
 * RAG food-AI chat pipeline (extraction → retrieval → verification →
 * presentation) as a standalone, testable service.
 *
 * Extracted from FoodSearchModal.tsx so the sequence can be unit-tested with
 * stubbed OpenRouter modules and reused without the modal's DOM/state weight.
 *
 * Design notes:
 * - `modules` are injected (the modal lazy-imports `services/openrouter.ts` to
 *   preserve bundle splitting; tests inject plain stubs).
 * - `telemetry` callbacks are injected with no-op defaults so the pipeline
 *   stays pure outside the app (Node tests never touch Dexie).
 * - Single-entry/simple responses skip the presentation LLM pass entirely
 *   (the merge is near-identity there) — see `shouldSkipPresentationPass`.
 * - Lookup-context keys are stable entry keys (`msgId::index:token`).
 */

import {
  dedupeExtractedFoodEntries,
  FOOD_SEARCH_SOURCE,
  resolveAiFoodEntry,
} from './foodSearch.ts';
import {
  buildLookupContextEntryKey,
  resolveFoodLookupContext,
} from './foodLookupContext.ts';
import { mergePresentationEntriesWithVerified } from '../utils/food/aiPresentationMerge.ts';
import {
  formatAiFoodEntryName,
  formatFoodTitleCase,
} from '../utils/food/aiEntryNormalization.ts';
import { scaleMacrosFromPer100g } from '../utils/food/portionNormalization.ts';
import {
  buildDisplayUnitsBlock,
  buildDisplayValues,
} from '../utils/units/aiDisplayUnits.ts';
import {
  RAG_GROUNDING_BATCH_MAX_NAMES,
  RAG_TIMING,
  RAG_MAX_DEFERRED_GROUNDING_ENTRIES,
  RAG_LOOKUP_CONCURRENCY_LIMIT,
  resolveRagStageTimeoutMs,
} from './ragBudget.ts';
import { isRecord } from '../utils/data/typedObject.ts';
import { getErrorMessage } from '../utils/formatting/errorMessage.ts';
import type {
  AiChatResult,
  AiFoodEntry,
  FoodLookupContext,
  FoodParserPayload,
  GroundedEstimate,
} from '../types/ai.ts';
import type { MacroKey } from '../types/food.ts';
import type { UnitPreferences } from '../types/userData.ts';
import type { LookupContextOptions } from './foodLookupContext.ts';
import type {
  ChatHistoryItem,
  ExtractionOptions,
  MessageOptions,
  PresentationOptions,
} from './openrouter.ts';
import type { TokenUsage } from './ragTelemetry.ts';

/** A message of the food chat, as the screen keeps it. */
export interface ChatMessage {
  id?: string;
  role?: string;
  status?: string;
  text?: unknown;
  attachments?: { file?: unknown }[];
  foodParser?: FoodParserPayload | null;
}

/** The functions of `openrouter.ts` the pipeline calls. */
interface PipelineModules {
  sendOpenRouterMessage?: (options: MessageOptions) => Promise<AiChatResult>;
  sendOpenRouterExtraction?: (
    options: ExtractionOptions
  ) => Promise<AiChatResult>;
  sendOpenRouterPresentation?: (
    options: PresentationOptions
  ) => Promise<AiChatResult>;
  fetchMacrosWithGrounding?: (
    foodName: string,
    signal: AbortSignal | null | undefined,
    timeoutMs: number
  ) => Promise<GroundedEstimate>;
  /** Passed by the chat, not read. */
  OpenRouterError?: unknown;
}

export type PipelineTelemetry = Partial<
  Pick<
    typeof import('./ragTelemetry.ts'),
    | 'recordRagStageLatency'
    | 'recordRagExtractionOutcome'
    | 'recordRagLookupStats'
    | 'recordRagPresentationNameDrift'
    | 'recordRagPresentationIssues'
    | 'recordRagTokenUsage'
  >
>;

type DisplayUnits = Partial<UnitPreferences> | null | undefined;

interface PipelineOptions {
  message?: string | null;
  files?: File[];
  history?: ChatHistoryItem[];
  chatMessages?: ChatMessage[];
  beforeMessageId?: string | null;
  assistantMessageId?: string | null;
  isOnline?: boolean;
  enableRag?: boolean;
  displayUnits?: DisplayUnits;
  signal?: AbortSignal | null;
  modules?: PipelineModules;
  lookupOptions?: LookupContextOptions | null;
  /** Overrides per stage; see `resolveRagStageTimeoutMs`. */
  timeoutMs?: Record<string, number>;
  onStageChange?: (stage: ChatPipelineStage) => void;
  telemetry?: PipelineTelemetry;
}

interface PipelineResult {
  result: AiChatResult;
  lookupContext: FoodLookupContext | null;
  schemaVersion: string | null;
  extractionSchemaVersion: string | null;
  presentationSkipped: boolean;
  mode: 'rag' | 'legacy';
}

export const CHAT_HISTORY_MESSAGE_LIMIT = 48;

/**
 * History actually sent to the model per request. The low-level client
 * (`buildOpenRouterContentsForRequest`) already slices to the last 12
 * messages, so the builder caps here too instead of assembling 48 and
 * discarding 36 — and the two constants can never drift silently.
 */
export const CHAT_REQUEST_HISTORY_MESSAGE_LIMIT = 12;

export const CHAT_PIPELINE_STAGE = Object.freeze({
  EXTRACTION: 'extraction',
  RETRIEVAL: 'retrieval',
  VERIFICATION: 'verification',
  PRESENTATION: 'presentation',
  PROCESSING: 'processing',
});
export type ChatPipelineStage =
  (typeof CHAT_PIPELINE_STAGE)[keyof typeof CHAT_PIPELINE_STAGE];

const getNowMs = () => {
  if (typeof window !== 'undefined' && window.performance?.now) {
    return window.performance.now();
  }
  return Date.now();
};

/**
 * Builds the OpenRouter-style structured history (user parts + assistant
 * content) from the app's chat message list, stopping at `beforeMessageId`.
 *
 * Historical images are NEVER replayed: a 5MB photo re-encoded per request
 * would both blow the proxy's 500KB payload cap (hard-failing every message
 * after an image message) and waste re-encode time. Past image messages carry
 * a text note instead; only the CURRENT message's files are sent (via the
 * pipeline's `files` argument).
 */
export const buildStructuredChatHistory = (
  messages: ChatMessage[] | null,
  options: { beforeMessageId?: string | null } = {}
): ChatHistoryItem[] => {
  const { beforeMessageId = null } = options;
  const history: ChatHistoryItem[] = [];

  for (const message of Array.isArray(messages) ? messages : []) {
    if (beforeMessageId && message.id === beforeMessageId) {
      break;
    }

    if (
      (message.role !== 'user' && message.role !== 'assistant') ||
      message.status !== 'sent'
    ) {
      continue;
    }

    if (message.role === 'user') {
      const parts: { text: string }[] = [];
      const text = typeof message.text === 'string' ? message.text.trim() : '';
      if (text) {
        parts.push({ text });
      }

      (Array.isArray(message.attachments) ? message.attachments : []).forEach(
        (attachment) => {
          if (
            attachment?.file &&
            typeof window !== 'undefined' &&
            attachment.file instanceof window.File
          ) {
            parts.push({ text: '[an image was attached]' });
          }
        }
      );

      if (parts.length > 0) {
        history.push({ role: 'user', parts });
      }
      continue;
    }

    const assistantText =
      typeof message.text === 'string' ? message.text.trim() : '';
    if (assistantText) {
      history.push({ role: 'assistant', content: assistantText });
    }
  }

  return history.slice(-CHAT_REQUEST_HISTORY_MESSAGE_LIMIT);
};
/**
 * Builds a compact rolling summary of previously logged food entries for the
 * extraction prompt (recent foods shown to the model as context).
 */
export const buildRollingFoodContextSummary = (
  messages: ChatMessage[] | null,
  options: { beforeMessageId?: string | null; maxEntries?: number } = {}
): string => {
  const { beforeMessageId = null, maxEntries = 8 } = options;
  const contextItems: string[] = [];

  for (const message of Array.isArray(messages) ? messages : []) {
    if (beforeMessageId && message.id === beforeMessageId) {
      break;
    }

    if (
      message?.role !== 'assistant' ||
      message?.status !== 'sent' ||
      message?.foodParser?.messageType !== 'food_entries' ||
      !Array.isArray(message?.foodParser?.entries)
    ) {
      continue;
    }

    message.foodParser.entries.forEach((entry) => {
      const name = String(entry?.name || '').trim();
      if (!name) {
        return;
      }

      const grams = Number(entry?.grams);
      const calories = Number(entry?.calories);
      const gramsLabel =
        Number.isFinite(grams) && grams > 0 ? `${Math.round(grams)}g` : null;
      const caloriesLabel =
        Number.isFinite(calories) && calories > 0
          ? `${Math.round(calories)} kcal`
          : null;

      contextItems.push(
        `${name}${gramsLabel ? ` (${gramsLabel}${caloriesLabel ? `, ${caloriesLabel}` : ''})` : caloriesLabel ? ` (${caloriesLabel})` : ''}`
      );
    });
  }

  const recentItems = contextItems.slice(-Math.max(1, maxEntries));
  if (recentItems.length === 0) {
    return '';
  }

  return recentItems.map((item, index) => `${index + 1}. ${item}`).join('\n');
};
/**
 * Attaches per-entry lookup metadata to assistant food entries for display.
 * Uses stable entry keys so metadata survives ordering shifts.
 */
export const mergeEntriesWithLookupContext = ({
  entries = [],
  messageId = '',
  lookupContext = null,
}: {
  entries?: AiFoodEntry[] | null;
  messageId?: string | null;
  lookupContext?: FoodLookupContext | null;
}): AiFoodEntry[] => {
  const safeEntries = Array.isArray(entries) ? entries : [];
  const safeMessageId = String(messageId || '').trim();
  const safeLookupContext =
    lookupContext && typeof lookupContext === 'object' ? lookupContext : null;

  if (!safeMessageId || !safeLookupContext || safeEntries.length === 0) {
    return safeEntries;
  }

  return safeEntries.map((entry, index) => {
    const entryKey = buildLookupContextEntryKey(
      safeMessageId,
      index,
      entry?.name
    );
    const entryLookupMeta = safeLookupContext[entryKey];

    if (!entryLookupMeta || typeof entryLookupMeta !== 'object') {
      return entry;
    }

    return {
      ...entry,
      lookupMeta: entryLookupMeta,
    };
  });
};

/**
 * Decides whether the presentation LLM pass can be safely skipped.
 *
 * With a single verified entry the presentation→verification merge is nearly
 * an identity operation, so skipping saves one billable LLM call plus its
 * latency (~30% end-to-end on the common single-food message).
 */
export const shouldSkipPresentationPass = ({
  verifiedEntries = [],
}: { verifiedEntries?: AiFoodEntry[] } = {}): boolean =>
  Array.isArray(verifiedEntries) && verifiedEntries.length <= 1;

const telemetryNoop = async () => {};

/**
 * Telemetry is fire-and-forget: every `record.*` call used to be awaited
 * inline between pipeline stages, putting a telemetry write on the critical
 * path of every message. Stage timings are still captured synchronously —
 * only the recording stops blocking the next stage. A rejected telemetry
 * promise must never surface as an unhandled rejection in the chat flow.
 */
const fireAndForgetTelemetry = (promise: Promise<void>) => {
  Promise.resolve(promise).catch(() => {});
};

/**
 * Extracts OpenRouter usage stats from a raw completion response so token
 * spend per stage is visible in telemetry (`raw.usage` is otherwise
 * discarded). Returns null when the response carries no usage block.
 */
const extractUsageStats = (raw: unknown): TokenUsage | null => {
  const usage = isRecord(raw) ? raw.usage : null;
  if (!isRecord(usage)) {
    return null;
  }

  const stats: TokenUsage = {};
  const promptTokens = Number(usage.prompt_tokens ?? usage.promptTokens);
  const completionTokens = Number(
    usage.completion_tokens ?? usage.completionTokens
  );
  const totalTokens = Number(usage.total_tokens ?? usage.totalTokens);

  if (Number.isFinite(promptTokens) && promptTokens >= 0) {
    stats.promptTokens = promptTokens;
  }
  if (Number.isFinite(completionTokens) && completionTokens >= 0) {
    stats.completionTokens = completionTokens;
  }
  if (Number.isFinite(totalTokens) && totalTokens >= 0) {
    stats.totalTokens = totalTokens;
  }

  return Object.keys(stats).length > 0 ? stats : null;
};

const normalizeExtractedEntryNames = (
  entries: AiFoodEntry[] = [],
  userMessage = ''
) => {
  const safeEntries = Array.isArray(entries) ? entries : [];
  return safeEntries.map((entry) => {
    if (!entry || typeof entry !== 'object') {
      return entry;
    }

    const formattedName = formatAiFoodEntryName(entry.name, {
      userMessage,
      assumptions: entry.assumptions,
      entryCount: safeEntries.length,
    });
    return formattedName ? { ...entry, name: formattedName } : entry;
  });
};

const formatMacroGramsForSummary = (value: unknown) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return '0g';
  }
  const rounded = Math.round(numeric * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}g`;
};

const MACRO_KEYS: MacroKey[] = ['protein', 'carbs', 'fats'];

const didVerificationMateriallyChangeEntries = (
  extractedEntries: AiFoodEntry[] = [],
  verifiedEntries: AiFoodEntry[] = []
) => {
  if (
    !Array.isArray(extractedEntries) ||
    !Array.isArray(verifiedEntries) ||
    extractedEntries.length === 0 ||
    extractedEntries.length !== verifiedEntries.length
  ) {
    return false;
  }

  return verifiedEntries.some((verified, index) => {
    const extracted = extractedEntries[index];
    if (!extracted || !verified) {
      return false;
    }

    const verifiedCal = Math.max(0, Number(verified.calories) || 0);
    const extractedCal = Math.max(0, Number(extracted.calories) || 0);
    if (
      Math.abs(verifiedCal - extractedCal) > Math.max(20, verifiedCal * 0.12)
    ) {
      return true;
    }

    return MACRO_KEYS.some((key) => {
      const verifiedVal = Math.max(0, Number(verified[key]) || 0);
      const extractedVal = Math.max(0, Number(extracted[key]) || 0);
      return (
        Math.abs(verifiedVal - extractedVal) > Math.max(3, verifiedVal * 0.25)
      );
    });
  });
};

const buildVerifiedSummaryText = (
  verifiedEntries: AiFoodEntry[] = [],
  displayUnits?: DisplayUnits
) => {
  const safeEntries = Array.isArray(verifiedEntries) ? verifiedEntries : [];
  if (safeEntries.length === 0) {
    return "Here's your parsed food entry.";
  }

  const displayValues = buildDisplayValues(safeEntries, displayUnits);
  const lines = safeEntries.map((entry, index) => {
    const formatted = displayValues[index] || {};
    const weight =
      formatted.weight ||
      (Number.isFinite(Number(entry?.grams))
        ? `${Math.round(Number(entry.grams))}g`
        : '');
    const energy =
      formatted.energy || `${Math.round(Number(entry?.calories) || 0)} kcal`;
    const protein = formatMacroGramsForSummary(entry?.protein);
    const carbs = formatMacroGramsForSummary(entry?.carbs);
    const fats = formatMacroGramsForSummary(entry?.fats);
    const label = weight ? `${entry.name} (${weight})` : entry.name;
    return `${label}: ${energy} — ${protein} protein, ${carbs} carbs, ${fats} fat.`;
  });

  return lines.join('\n');
};

const buildVerifiedResultFromEntries = ({
  extractionResult,
  extractedEntries = [],
  verifiedEntries,
  displayUnits,
  presentationSkipped = false,
}: {
  extractionResult: AiChatResult | null;
  extractedEntries?: AiFoodEntry[];
  verifiedEntries: AiFoodEntry[];
  displayUnits?: DisplayUnits;
  presentationSkipped?: boolean;
}): AiChatResult => {
  const proseDiverged = didVerificationMateriallyChangeEntries(
    extractedEntries,
    verifiedEntries
  );
  const text = proseDiverged
    ? buildVerifiedSummaryText(verifiedEntries, displayUnits)
    : extractionResult?.text ||
      (presentationSkipped
        ? "Here's your parsed food entry."
        : 'Here are your parsed food entries.');

  return {
    text,
    raw: presentationSkipped ? null : extractionResult?.raw || null,
    foodParser: {
      messageType: 'food_entries',
      entries: verifiedEntries,
      followUpQuestion: null,
    },
    ...(presentationSkipped ? { presentationSkipped: true } : {}),
  };
};
/**
 * Runs the full RAG chat request. Returns the final `result` object (same
 * shape the modal previously produced inline) plus lookup context and schema
 * bookkeeping for the caller.
 */
export const runRagChatPipeline = async ({
  message,
  files = [],
  history = [],
  chatMessages = [],
  beforeMessageId = null,
  assistantMessageId = null,
  isOnline = true,
  enableRag = false,
  displayUnits,
  signal,
  modules = {},
  lookupOptions = {},
  timeoutMs = {},
  onStageChange = () => {},
  telemetry = {},
}: PipelineOptions = {}): Promise<PipelineResult> => {
  const {
    sendOpenRouterMessage,
    sendOpenRouterExtraction,
    sendOpenRouterPresentation,
    fetchMacrosWithGrounding,
  } = modules;

  const trimmedText = String(message ?? '').trim();
  // Empty for kcal + grams users, whose requests carry nothing extra.
  const unitsNote = buildDisplayUnitsBlock(displayUnits);
  const safeFiles = Array.isArray(files) ? files : [];
  const resolvedAssistantMessageId =
    String(assistantMessageId || '').trim() || `assistant-${Date.now()}`;

  const record = {
    stageLatency: telemetry.recordRagStageLatency || telemetryNoop,
    extractionOutcome: telemetry.recordRagExtractionOutcome || telemetryNoop,
    lookupStats: telemetry.recordRagLookupStats || telemetryNoop,
    nameDrift: telemetry.recordRagPresentationNameDrift || telemetryNoop,
    presentationIssues: telemetry.recordRagPresentationIssues || telemetryNoop,
    tokenUsage: telemetry.recordRagTokenUsage || telemetryNoop,
  };

  const transitionStage = (nextStage: ChatPipelineStage) =>
    onStageChange(nextStage);

  const resolveStageTimeout = (stage: string) => {
    const override = timeoutMs[stage];
    return Number.isFinite(Number(override)) && Number(override) > 0
      ? Number(override)
      : resolveRagStageTimeoutMs(stage);
  };

  const historyForRequest =
    Array.isArray(history) && history.length > 0
      ? history
      : buildStructuredChatHistory(chatMessages, { beforeMessageId });
  const rollingFoodContextSummary = buildRollingFoodContextSummary(
    chatMessages,
    { beforeMessageId }
  );

  const normalizedLookupOptions =
    lookupOptions && typeof lookupOptions === 'object' ? lookupOptions : {};

  let result: AiChatResult | null = null;
  let preResolvedLookupContext: FoodLookupContext = {};
  let lookupContext: FoodLookupContext | null = null;
  let lookupStatsRecorded = false;
  let extractionSchemaVersion: string | null = null;
  let resultSchemaVersion: string | null = null;
  let presentationSkipped = false;

  /** Fail-closed guard: without a usable extraction module, fall back to the
   *  legacy single-call processing path instead of throwing mid-request. */
  const sendExtraction =
    enableRag && typeof sendOpenRouterExtraction === 'function'
      ? sendOpenRouterExtraction
      : null;
  enableRag = Boolean(sendExtraction);
  if (sendExtraction) {
    transitionStage(CHAT_PIPELINE_STAGE.EXTRACTION);
    const extractionStartedAt = getNowMs();

    const runExtractionAttempt = async (messageOverride = trimmedText) =>
      sendExtraction({
        message: messageOverride,
        foodContextSummary: rollingFoodContextSummary,
        unitsNote,
        files: safeFiles,
        history: historyForRequest,
        signal,
        timeoutMs: resolveStageTimeout('extraction'),
      });

    let extractionResult = await runExtractionAttempt(trimmedText);
    extractionSchemaVersion = extractionResult?.foodParser?.version || null;

    const extractionEntries = Array.isArray(
      extractionResult?.foodParser?.entries
    )
      ? extractionResult.foodParser.entries
      : [];
    const dedupedExtractionEntries =
      dedupeExtractedFoodEntries(extractionEntries);

    const shouldRetryShortCircuit =
      (extractionResult?.foodParser?.messageType === 'clarification' ||
        extractionResult?.foodParser?.messageType === 'error' ||
        dedupedExtractionEntries.length === 0) &&
      trimmedText.length > 0;

    let effectiveExtractionEntries = dedupedExtractionEntries;
    if (shouldRetryShortCircuit) {
      const constrainedPrompt = `${trimmedText}\n\nIf possible, return messageType=food_entries with conservative assumptions and at least one entry. Ask only one clarification question only if absolutely required.`;
      const retryResult = await runExtractionAttempt(constrainedPrompt);
      const retryEntries = Array.isArray(retryResult?.foodParser?.entries)
        ? retryResult.foodParser.entries
        : [];
      const retryDedupedEntries = dedupeExtractedFoodEntries(retryEntries);
      const retryMessageType = retryResult?.foodParser?.messageType || null;

      if (
        retryMessageType === 'food_entries' &&
        retryDedupedEntries.length > 0
      ) {
        extractionResult = retryResult;
        effectiveExtractionEntries = retryDedupedEntries;
        extractionSchemaVersion =
          extractionResult?.foodParser?.version || extractionSchemaVersion;
      }
    }

    // Read after the retry: an accepted retry replaces the first reply's type
    // too, or its entries would skip the lookup and verification below.
    const extractionMessageType =
      extractionResult?.foodParser?.messageType || null;

    // Stage latency covers the whole extraction stage, including the
    // constrained-prompt retry when it fires (the retry used to be invisible
    // to stage telemetry because latency was recorded before it ran).
    const extractionLatencyMs = getNowMs() - extractionStartedAt;
    extractionSchemaVersion =
      extractionResult?.foodParser?.version || extractionSchemaVersion;
    const extractionUsage = extractUsageStats(extractionResult?.raw);
    fireAndForgetTelemetry(
      record.stageLatency({
        stage: 'extraction',
        durationMs: extractionLatencyMs,
        schemaVersion: extractionSchemaVersion,
      })
    );
    fireAndForgetTelemetry(
      record.tokenUsage({
        stage: 'extraction',
        ...(extractionUsage || {}),
        schemaVersion: extractionSchemaVersion,
      })
    );

    fireAndForgetTelemetry(
      record.extractionOutcome({
        messageType:
          extractionMessageType ||
          (extractionEntries.length > 0 ? 'food_entries' : 'no_entries'),
        entriesCount: effectiveExtractionEntries.length,
        schemaVersion: extractionSchemaVersion,
      })
    );

    const shouldShortCircuit =
      extractionMessageType === 'clarification' ||
      extractionMessageType === 'error' ||
      effectiveExtractionEntries.length === 0;
    if (shouldShortCircuit) {
      const canAttemptGroundedExtractionFallback =
        isOnline &&
        safeFiles.length === 0 &&
        effectiveExtractionEntries.length === 0 &&
        trimmedText.length > 0;

      if (
        canAttemptGroundedExtractionFallback &&
        typeof fetchMacrosWithGrounding === 'function'
      ) {
        transitionStage(CHAT_PIPELINE_STAGE.RETRIEVAL);
        try {
          // Prefer the extraction's clarification lookupTerms (whole-word
          // food queries from the parser schema) over the raw user text —
          // "2 cups of rice with egg" used to become the literal food name
          // of the grounded entry.
          const clarificationLookupTerms = Array.isArray(
            extractionResult?.foodParser?.lookupTerms
          )
            ? extractionResult.foodParser.lookupTerms.filter(Boolean)
            : [];
          const groundedQuery = clarificationLookupTerms[0] || trimmedText;

          const groundedEstimate = await fetchMacrosWithGrounding(
            groundedQuery,
            signal,
            resolveStageTimeout('groundingLookup')
          );

          // Preserve the portion the grounding model inferred from the
          // request (default 100g) instead of pinning every fallback entry
          // to 100 grams.
          const groundedPortionGrams = Math.min(
            2000,
            Math.max(
              1,
              Math.round(Number(groundedEstimate?.portionGrams) || 100)
            )
          );
          const groundedPer100g =
            groundedEstimate?.per100g &&
            typeof groundedEstimate.per100g === 'object'
              ? groundedEstimate.per100g
              : {};
          const scaledGroundedMacros = scaleMacrosFromPer100g(
            groundedPer100g,
            groundedPortionGrams
          );

          const groundedEntry = {
            name:
              formatFoodTitleCase(groundedEstimate?.name || groundedQuery) ||
              groundedQuery,
            grams: groundedPortionGrams,
            calories: scaledGroundedMacros.calories,
            protein: scaledGroundedMacros.protein,
            carbs: scaledGroundedMacros.carbs,
            fats: scaledGroundedMacros.fats,
            fiber: scaledGroundedMacros.fiber ?? null,
            sodium: scaledGroundedMacros.sodium ?? null,
            saturatedFats: scaledGroundedMacros.saturatedFats ?? null,
            sugars: scaledGroundedMacros.sugars ?? null,
            confidence: groundedEstimate?.confidence || 'low',
            rationale:
              groundedEstimate?.rationale ||
              'Fallback grounded estimate due to low-confidence extraction.',
            assumptions: Array.isArray(groundedEstimate?.assumptions)
              ? groundedEstimate.assumptions
              : [],
            lookupTerms: [groundedQuery],
            source: FOOD_SEARCH_SOURCE.AI_WEB_SEARCH,
          };

          result = {
            text:
              extractionResult?.text ||
              'I used a grounded web estimate for this entry.',
            raw: extractionResult?.raw || null,
            foodParser: {
              version:
                extractionResult?.foodParser?.version ||
                extractionSchemaVersion,
              messageType: 'food_entries',
              entries: [groundedEntry],
              followUpQuestion: null,
            },
          };
          resultSchemaVersion = result?.foodParser?.version || null;
        } catch {
          result = extractionResult;
          resultSchemaVersion = extractionSchemaVersion;
        }
      } else {
        result = extractionResult;
        resultSchemaVersion = extractionSchemaVersion;
      }
    } else {
      effectiveExtractionEntries = normalizeExtractedEntryNames(
        effectiveExtractionEntries,
        trimmedText
      );

      transitionStage(CHAT_PIPELINE_STAGE.RETRIEVAL);
      const retrievalStartedAt = getNowMs();
      preResolvedLookupContext = await resolveFoodLookupContext({
        messageId: resolvedAssistantMessageId,
        entries: effectiveExtractionEntries,
        isOnline,
        lookupOptions: normalizedLookupOptions,
        groundedBatchTimeoutMs: resolveStageTimeout('groundingBatch'),
      });
      const retrievalLatencyMs = getNowMs() - retrievalStartedAt;
      fireAndForgetTelemetry(
        record.stageLatency({
          stage: 'retrieval',
          durationMs: retrievalLatencyMs,
          schemaVersion: extractionSchemaVersion,
        })
      );
      fireAndForgetTelemetry(
        record.lookupStats({
          lookupContext: preResolvedLookupContext,
          schemaVersion: extractionSchemaVersion,
        })
      );
      lookupStatsRecorded = true;

      transitionStage(CHAT_PIPELINE_STAGE.VERIFICATION);
      const verificationStartedAt = getNowMs();
      const verifiedEntryResults = await Promise.all(
        effectiveExtractionEntries.map((entry, index) => {
          const entryKey = buildLookupContextEntryKey(
            resolvedAssistantMessageId,
            index,
            entry?.name
          );
          return resolveAiFoodEntry({
            entry,
            isOnline,
            lookupMeta: preResolvedLookupContext[entryKey] || null,
          });
        })
      );
      const verificationLatencyMs = getNowMs() - verificationStartedAt;
      fireAndForgetTelemetry(
        record.stageLatency({
          stage: 'verification',
          durationMs: verificationLatencyMs,
          schemaVersion: extractionSchemaVersion,
        })
      );

      const verifiedEntries = verifiedEntryResults
        .map((item) => item?.verifiedEntry || null)
        .filter(Boolean);

      verifiedEntryResults.forEach((item, index) => {
        const entryKey = buildLookupContextEntryKey(
          resolvedAssistantMessageId,
          index,
          effectiveExtractionEntries[index]?.name
        );
        if (item?.lookupMeta) {
          preResolvedLookupContext[entryKey] = item.lookupMeta;
        }
      });

      transitionStage(CHAT_PIPELINE_STAGE.PRESENTATION);
      const presentationStartedAt = getNowMs();

      if (shouldSkipPresentationPass({ verifiedEntries })) {
        presentationSkipped = true;
        resultSchemaVersion = extractionSchemaVersion;
        const presentationLatencyMs = getNowMs() - presentationStartedAt;
        fireAndForgetTelemetry(
          record.stageLatency({
            stage: 'presentation',
            durationMs: presentationLatencyMs,
            schemaVersion: resultSchemaVersion,
          })
        );
        fireAndForgetTelemetry(
          record.presentationIssues({
            presentationSkipped: true,
            schemaVersion: resultSchemaVersion,
          })
        );
        result = buildVerifiedResultFromEntries({
          extractionResult,
          extractedEntries: effectiveExtractionEntries,
          verifiedEntries,
          displayUnits,
          presentationSkipped: true,
        });
      } else if (typeof sendOpenRouterPresentation === 'function') {
        try {
          const presentationResult = await sendOpenRouterPresentation({
            message: trimmedText,
            systemData: {
              entries: verifiedEntries,
              ...(unitsNote && {
                displayValues: buildDisplayValues(
                  verifiedEntries,
                  displayUnits
                ),
              }),
            },
            history: historyForRequest,
            unitsNote,
            signal,
            timeoutMs: resolveStageTimeout('presentation'),
          });
          resultSchemaVersion =
            presentationResult?.foodParser?.version || extractionSchemaVersion;
          const presentationLatencyMs = getNowMs() - presentationStartedAt;
          const presentationUsage = extractUsageStats(presentationResult?.raw);
          fireAndForgetTelemetry(
            record.stageLatency({
              stage: 'presentation',
              durationMs: presentationLatencyMs,
              schemaVersion: resultSchemaVersion,
            })
          );
          fireAndForgetTelemetry(
            record.tokenUsage({
              stage: 'presentation',
              ...(presentationUsage || {}),
              schemaVersion: resultSchemaVersion,
            })
          );

          const presentationEntries = Array.isArray(
            presentationResult?.foodParser?.entries
          )
            ? presentationResult.foodParser.entries
            : [];

          const {
            mergedEntries,
            hasPresentationLengthMismatch,
            hasSparsePresentationEntries,
          } = mergePresentationEntriesWithVerified({
            verifiedEntries,
            presentationEntries,
          });

          const suppressedRewriteCount = mergedEntries.filter(
            (entry) => entry?.nameRewriteSuppressed
          ).length;
          const integrityIssueCount = mergedEntries.filter(
            (entry) => entry?.nutritionIntegrityIssue
          ).length;
          const sparseEntryCount = presentationEntries.reduce(
            (count, presentedEntry) =>
              !presentedEntry || typeof presentedEntry !== 'object'
                ? count + 1
                : count,
            0
          );

          if (
            hasPresentationLengthMismatch ||
            hasSparsePresentationEntries ||
            suppressedRewriteCount > 0 ||
            integrityIssueCount > 0
          ) {
            if (
              typeof console !== 'undefined' &&
              typeof console.warn === 'function'
            ) {
              console.warn('Presentation entry alignment mismatch detected', {
                verifiedEntryCount: verifiedEntries.length,
                presentationEntryCount: presentationEntries.length,
                hasSparsePresentationEntries,
              });
            }
            fireAndForgetTelemetry(
              record.presentationIssues({
                lengthMismatch: hasPresentationLengthMismatch,
                sparseEntryCount,
                suppressedRewriteCount,
                integrityIssueCount,
                presentationFailed: false,
                schemaVersion: resultSchemaVersion,
              })
            );
          }

          fireAndForgetTelemetry(
            record.nameDrift({
              verifiedEntries,
              presentationEntries,
              schemaVersion: resultSchemaVersion,
            })
          );

          result = {
            ...presentationResult,
            text:
              presentationResult?.text ||
              extractionResult?.text ||
              'Here are your parsed food entries.',
            foodParser: {
              messageType: 'food_entries',
              entries: mergedEntries,
              followUpQuestion: null,
            },
          };
        } catch (presentationError) {
          if (
            typeof console !== 'undefined' &&
            typeof console.warn === 'function'
          ) {
            console.warn('Presentation fallback to verified entries', {
              message: getErrorMessage(presentationError, 'Unknown error'),
            });
          }

          resultSchemaVersion = extractionSchemaVersion;
          const presentationFailureLatencyMs =
            getNowMs() - presentationStartedAt;
          fireAndForgetTelemetry(
            record.stageLatency({
              stage: 'presentation',
              durationMs: presentationFailureLatencyMs,
              schemaVersion: resultSchemaVersion,
            })
          );
          fireAndForgetTelemetry(
            record.presentationIssues({
              presentationFailed: true,
              schemaVersion: resultSchemaVersion,
            })
          );
          result = buildVerifiedResultFromEntries({
            extractionResult,
            extractedEntries: effectiveExtractionEntries,
            verifiedEntries,
            displayUnits,
            presentationSkipped: false,
          });
        }
      } else {
        // No presentation module available — skip the pass defensively.
        presentationSkipped = true;
        resultSchemaVersion = extractionSchemaVersion;
        fireAndForgetTelemetry(
          record.presentationIssues({
            presentationSkipped: true,
            schemaVersion: resultSchemaVersion,
          })
        );
        result = buildVerifiedResultFromEntries({
          extractionResult,
          extractedEntries: effectiveExtractionEntries,
          verifiedEntries,
          displayUnits,
          presentationSkipped: true,
        });
      }
    }
  } else {
    transitionStage(CHAT_PIPELINE_STAGE.PROCESSING);
    if (typeof sendOpenRouterMessage !== 'function') {
      throw new Error('OpenRouter message module is unavailable.');
    }

    // This single-call path composes its own message, so it carries the units
    // note itself.
    result = await sendOpenRouterMessage({
      message: [trimmedText, unitsNote].filter(Boolean).join('\n\n'),
      files: safeFiles,
      history: historyForRequest,
      signal,
      timeoutMs: resolveStageTimeout('processing'),
    });
    resultSchemaVersion = result?.foodParser?.version || null;

    const processingUsage = extractUsageStats(result?.raw);
    if (processingUsage) {
      fireAndForgetTelemetry(
        record.tokenUsage({
          stage: 'processing',
          ...processingUsage,
          schemaVersion: resultSchemaVersion,
        })
      );
    }

    if (result?.foodParser?.messageType) {
      const fallbackEntries = Array.isArray(result?.foodParser?.entries)
        ? result.foodParser.entries
        : [];
      fireAndForgetTelemetry(
        record.extractionOutcome({
          messageType: result.foodParser.messageType,
          entriesCount: fallbackEntries.length,
          schemaVersion: resultSchemaVersion,
        })
      );
    }
  }
  // Final lookup-context reconciliation for any branch that produced food
  // entries without a pre-resolved context (grounded fallback, legacy path).
  if (
    result?.foodParser?.messageType === 'food_entries' &&
    Array.isArray(result?.foodParser?.entries) &&
    result.foodParser.entries.length > 0
  ) {
    const isUnverifiedLegacyResult =
      !enableRag && Object.keys(preResolvedLookupContext).length === 0;

    if (isUnverifiedLegacyResult) {
      const normalizedLegacyEntries = normalizeExtractedEntryNames(
        result.foodParser.entries,
        trimmedText
      );
      const legacyContext = await resolveFoodLookupContext({
        messageId: resolvedAssistantMessageId,
        entries: normalizedLegacyEntries,
        isOnline,
        lookupOptions: normalizedLookupOptions,
        groundedBatchTimeoutMs: resolveStageTimeout('groundingBatch'),
      });
      lookupContext = legacyContext;

      const verifiedLegacyResults = await Promise.all(
        normalizedLegacyEntries.map((entry, index) => {
          const entryKey = buildLookupContextEntryKey(
            resolvedAssistantMessageId,
            index,
            entry?.name
          );
          return resolveAiFoodEntry({
            entry,
            isOnline,
            lookupMeta: legacyContext[entryKey] || null,
          });
        })
      );

      const verifiedLegacyEntries = verifiedLegacyResults
        .map((item) => item?.verifiedEntry || null)
        .filter(Boolean);

      verifiedLegacyResults.forEach((item, index) => {
        const entryKey = buildLookupContextEntryKey(
          resolvedAssistantMessageId,
          index,
          normalizedLegacyEntries[index]?.name
        );
        if (item?.lookupMeta) {
          legacyContext[entryKey] = item.lookupMeta;
        }
      });

      if (verifiedLegacyEntries.length > 0) {
        const proseDiverged = didVerificationMateriallyChangeEntries(
          normalizedLegacyEntries,
          verifiedLegacyEntries
        );
        result = {
          ...result,
          text: proseDiverged
            ? buildVerifiedSummaryText(verifiedLegacyEntries, displayUnits)
            : result.text,
          foodParser: {
            ...result.foodParser,
            entries: verifiedLegacyEntries,
          },
        };
      }
    } else {
      lookupContext =
        Object.keys(preResolvedLookupContext).length > 0
          ? preResolvedLookupContext
          : await resolveFoodLookupContext({
              messageId: resolvedAssistantMessageId,
              entries: result.foodParser.entries,
              isOnline,
              lookupOptions: normalizedLookupOptions,
              groundedBatchTimeoutMs: resolveStageTimeout('groundingBatch'),
            });
    }

    if (!lookupStatsRecorded && Object.keys(lookupContext).length > 0) {
      fireAndForgetTelemetry(
        record.lookupStats({
          lookupContext,
          schemaVersion: resultSchemaVersion || extractionSchemaVersion,
        })
      );
      lookupStatsRecorded = true;
    }
  }

  return {
    result,
    lookupContext:
      lookupContext && Object.keys(lookupContext).length > 0
        ? lookupContext
        : null,
    schemaVersion: resultSchemaVersion,
    extractionSchemaVersion,
    presentationSkipped,
    mode: enableRag ? 'rag' : 'legacy',
  };
};

export const RAG_PIPELINE_LIMITS = Object.freeze({
  maxDeferredGroundingEntries: RAG_MAX_DEFERRED_GROUNDING_ENTRIES,
  groundingBatchMaxNames: RAG_GROUNDING_BATCH_MAX_NAMES,
  lookupConcurrency: RAG_LOOKUP_CONCURRENCY_LIMIT,
  timing: RAG_TIMING,
});
