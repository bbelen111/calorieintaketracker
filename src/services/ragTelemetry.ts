import {
  loadHistoryDocumentsByIds,
  saveHistoryDocumentsToDexie,
} from '../utils/data/historyDatabase.ts';
import { isRecord, cloneJson } from '../utils/data/typedObject.ts';
import type {
  AiFoodEntry,
  AiLookupMeta,
  LookupConfidence,
  SourceWeights,
} from '../types/ai.ts';
import type { Untrusted } from '../types/primitives.ts';

type EntrySource = 'local' | 'cloud' | 'ai_web_search' | 'estimate';
type ConfidenceLevel = 'high' | 'medium' | 'low';

interface LatencyBucket {
  count: number;
  totalMs: number;
  minMs: number | null;
  maxMs: number | null;
}

interface TokenUsageBucket {
  count: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface FeedbackCounts {
  accepted: number;
  rejected: number;
}

interface MessageFeedback extends FeedbackCounts {
  events: number;
  lastEventType: string | null;
  lastEntryKey: string | null;
}

export interface RagTelemetryMetrics {
  stageLatency: Record<string, LatencyBucket>;
  /** `nonFoodEntriesRate` is added when a snapshot is read. */
  extractionOutcomes: Record<
    'food_entries' | 'clarification' | 'error' | 'no_entries',
    number
  > & { nonFoodEntriesRate?: number };
  retrievalSourceHits: Record<EntrySource, number>;
  groundedFallbackCount: number;
  lookupDecisionCounts: Record<
    'accept_local' | 'try_cloud' | 'try_grounding' | 'no_match',
    number
  >;
  escalationReasonCounts: Record<string, number>;
  shortCircuitCounts: {
    acceptedLocal: number;
    acceptedHistoryReuse: number;
    ambiguityTriggeredCloud: number;
    avoidedOnlineStrongLocal: number;
  };
  confidenceBySource: Record<EntrySource, Record<ConfidenceLevel, number>>;
  /** `rate` is added when a snapshot is read. */
  presentationNameDrift: { compared: number; drifted: number; rate?: number };
  tokenUsage: Record<string, TokenUsageBucket>;
  presentationIssues: {
    lengthMismatch: number;
    sparseEntries: number;
    suppressedRewrites: number;
    integrityIssues: number;
    presentationFailures: number;
    presentationSkipped: number;
  };
  implicitFeedback: {
    events: Record<string, number>;
    confidenceCorrections: Record<ConfidenceLevel, FeedbackCounts>;
    feedbackByMessageId: Record<string, MessageFeedback>;
    sourceValidationByCategory: Record<
      string,
      Record<EntrySource, FeedbackCounts>
    >;
  };
  schemaVersionCounts: Record<string, number>;
}

export interface RagTelemetrySession {
  sessionId: string;
  startedAt: number;
  updatedAt: number;
  metrics: RagTelemetryMetrics;
}

interface Versioned {
  schemaVersion?: string | null;
}

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

interface TokenUsageEvent extends TokenUsage {
  stage?: string;
}

interface PresentationIssues {
  lengthMismatch?: boolean;
  sparseEntryCount?: number;
  suppressedRewriteCount?: number;
  integrityIssueCount?: number;
  presentationFailed?: boolean;
  presentationSkipped?: boolean;
}

interface ImplicitFeedback {
  eventType?: string;
  messageId?: string | null;
  entryKey?: string | null;
  source?: string | null;
  confidence?: LookupConfidence | null;
  category?: string | null;
}

type LookupContextInput = Record<string, AiLookupMeta | null> | null;
type NamedEntries = Untrusted<AiFoodEntry>[] | null;

const RAG_TELEMETRY_AGGREGATE_DOC_ID = 'ragTelemetryAggregate';
const RAG_TELEMETRY_SESSIONS_DOC_ID = 'ragTelemetrySessions';
const MAX_PERSISTED_SESSION_SUMMARIES = 120;

const createLatencyBucket = (): LatencyBucket => ({
  count: 0,
  totalMs: 0,
  minMs: null,
  maxMs: null,
});

const createTokenUsageBucket = (): TokenUsageBucket => ({
  count: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
});

const createEmptySnapshot = (): RagTelemetryMetrics => ({
  stageLatency: {
    extraction: createLatencyBucket(),
    retrieval: createLatencyBucket(),
    presentation: createLatencyBucket(),
    verification: createLatencyBucket(),
    endToEnd: createLatencyBucket(),
  },
  extractionOutcomes: {
    food_entries: 0,
    clarification: 0,
    error: 0,
    no_entries: 0,
  },
  retrievalSourceHits: {
    local: 0,
    cloud: 0,
    ai_web_search: 0,
    estimate: 0,
  },
  groundedFallbackCount: 0,
  lookupDecisionCounts: {
    accept_local: 0,
    try_cloud: 0,
    try_grounding: 0,
    no_match: 0,
  },
  escalationReasonCounts: {
    accepted_history_match: 0,
    strong_local_match: 0,
    dominant_local_match: 0,
    local_retained_after_cloud: 0,
    cloud_resolved_ambiguity: 0,
    cloud_completed_missing_macros: 0,
    cloud_better_match: 0,
    local_ambiguous: 0,
    missing_macros: 0,
    brand_mismatch: 0,
    weak_local_match: 0,
    no_close_match: 0,
    cloud_no_better_match: 0,
    cloud_no_close_match: 0,
    grounding_required: 0,
  },
  shortCircuitCounts: {
    acceptedLocal: 0,
    acceptedHistoryReuse: 0,
    ambiguityTriggeredCloud: 0,
    avoidedOnlineStrongLocal: 0,
  },
  confidenceBySource: {
    local: { high: 0, medium: 0, low: 0 },
    cloud: { high: 0, medium: 0, low: 0 },
    ai_web_search: { high: 0, medium: 0, low: 0 },
    estimate: { high: 0, medium: 0, low: 0 },
  },
  presentationNameDrift: {
    compared: 0,
    drifted: 0,
  },
  tokenUsage: {
    extraction: createTokenUsageBucket(),
    presentation: createTokenUsageBucket(),
    processing: createTokenUsageBucket(),
    groundingLookup: createTokenUsageBucket(),
  },
  presentationIssues: {
    lengthMismatch: 0,
    sparseEntries: 0,
    suppressedRewrites: 0,
    integrityIssues: 0,
    presentationFailures: 0,
    presentationSkipped: 0,
  },
  implicitFeedback: {
    events: {
      log_accept: 0,
      log_exit_accept: 0,
      save_favourite_accept: 0,
      ignored_no_action: 0,
      query_again_reject: 0,
      partial_batch_reject: 0,
    },
    confidenceCorrections: {
      high: { accepted: 0, rejected: 0 },
      medium: { accepted: 0, rejected: 0 },
      low: { accepted: 0, rejected: 0 },
    },
    feedbackByMessageId: {},
    sourceValidationByCategory: {},
  },
  schemaVersionCounts: {},
});

// Session ids are correlation keys for persisted telemetry rows, so they are
// generated from the platform CSPRNG rather than `Math.random()` (which code
// scanning flags as insecure randomness: its output is predictable and
// colliding ids would silently merge two sessions). `crypto.randomUUID()` needs
// a secure context, so fall back to 16 CSPRNG bytes as hex; the counter is only
// reached by a runtime that ships no Web Crypto at all, and then uniqueness -
// now obviously monotonic - is all it can offer.
let telemetrySessionSequence = 0;

const getCryptoApi = () => globalThis.crypto ?? null;

const createTelemetrySessionId = () => {
  const cryptoApi = getCryptoApi();

  if (typeof cryptoApi?.randomUUID === 'function') {
    return `rag-${cryptoApi.randomUUID()}`;
  }

  if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
    return `rag-${hex.join('')}`;
  }

  telemetrySessionSequence += 1;
  return `rag-${Date.now()}-${telemetrySessionSequence}`;
};

const createEmptySession = (): RagTelemetrySession => ({
  sessionId: createTelemetrySessionId(),
  startedAt: Date.now(),
  updatedAt: Date.now(),
  metrics: createEmptySnapshot(),
});

let sessionState = createEmptySession();
let aggregateState = createEmptySnapshot();
let sessionsState: RagTelemetrySession[] = [];
let initialized = false;
let hydratePromise: Promise<void> | null = null;

const asNonNegativeNumber = (value: unknown) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return parsed;
};

const normalizeSource = (value: unknown): EntrySource | null => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'local' ||
    normalized === 'cloud' ||
    normalized === 'ai_web_search' ||
    normalized === 'estimate'
  ) {
    return normalized;
  }
  return null;
};

const normalizeConfidence = (value: unknown): ConfidenceLevel => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'high' ||
    normalized === 'medium' ||
    normalized === 'low'
  ) {
    return normalized;
  }
  return 'low';
};

const normalizeLookupDecision = (value: unknown) => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'accept_local' ||
    normalized === 'try_cloud' ||
    normalized === 'try_grounding' ||
    normalized === 'no_match'
  ) {
    return normalized;
  }
  return 'no_match';
};

const normalizeDecisionReason = (value: unknown) => {
  const normalized = String(value || '')
    .trim()
    .toLowerCase();
  return normalized || null;
};

const normalizeSchemaVersion = (value: unknown) => {
  const normalized = String(value || '').trim();
  return normalized || 'unknown';
};

const normalizeCategory = (value: unknown) => {
  const normalized = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized || 'uncategorized';
};

const normalizeName = (value: unknown) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const isSignificantNameDrift = (
  verifiedName: unknown,
  presentedName: unknown
) => {
  const a = normalizeName(verifiedName);
  const b = normalizeName(presentedName);
  if (!a || !b) {
    return false;
  }

  if (a === b) {
    return false;
  }

  if (a.includes(b) || b.includes(a)) {
    const shorter = Math.min(a.length, b.length);
    const longer = Math.max(a.length, b.length);
    if (shorter / longer >= 0.72) {
      return false;
    }
  }

  const aTokens = new Set(a.split(' '));
  const bTokens = new Set(b.split(' '));
  let overlap = 0;
  aTokens.forEach((token) => {
    if (bTokens.has(token)) {
      overlap += 1;
    }
  });

  const tokenSimilarity = overlap / Math.max(aTokens.size, bTokens.size, 1);
  return tokenSimilarity < 0.5;
};

const applyStageLatency = (
  targetMetrics: RagTelemetryMetrics,
  stage: unknown,
  durationMs: unknown
) => {
  const normalizedStage = String(stage || '').trim();
  if (!targetMetrics.stageLatency[normalizedStage]) {
    return;
  }

  const duration = asNonNegativeNumber(durationMs);
  if (duration == null) {
    return;
  }

  const bucket = targetMetrics.stageLatency[normalizedStage];
  bucket.count += 1;
  bucket.totalMs += duration;
  bucket.minMs =
    bucket.minMs == null ? duration : Math.min(bucket.minMs, duration);
  bucket.maxMs =
    bucket.maxMs == null ? duration : Math.max(bucket.maxMs, duration);
};

const applySchemaVersionCount = (
  targetMetrics: RagTelemetryMetrics,
  schemaVersion: unknown
) => {
  const normalizedVersion = normalizeSchemaVersion(schemaVersion);
  targetMetrics.schemaVersionCounts[normalizedVersion] =
    (targetMetrics.schemaVersionCounts[normalizedVersion] || 0) + 1;
};

const applyExtractionOutcome = (
  targetMetrics: RagTelemetryMetrics,
  messageType: unknown,
  entriesCount: unknown
) => {
  const normalizedMessageType = String(messageType || '')
    .trim()
    .toLowerCase();
  if (
    normalizedMessageType === 'food_entries' ||
    normalizedMessageType === 'clarification' ||
    normalizedMessageType === 'error'
  ) {
    targetMetrics.extractionOutcomes[normalizedMessageType] += 1;
    if (normalizedMessageType === 'food_entries' && Number(entriesCount) <= 0) {
      targetMetrics.extractionOutcomes.no_entries += 1;
    }
    return;
  }

  targetMetrics.extractionOutcomes.no_entries += 1;
};

const applyLookupContext = (
  targetMetrics: RagTelemetryMetrics,
  lookupContext: LookupContextInput = {}
) => {
  Object.values(lookupContext || {}).forEach((meta) => {
    const source = normalizeSource(meta?.usedSource) || 'estimate';
    const confidence = normalizeConfidence(meta?.matchConfidence);
    const decision = normalizeLookupDecision(meta?.decision);
    const decisionReason =
      normalizeDecisionReason(meta?.decisionReason) ||
      normalizeDecisionReason(meta?.escalationReason);

    targetMetrics.retrievalSourceHits[source] += 1;
    targetMetrics.confidenceBySource[source][confidence] += 1;
    targetMetrics.lookupDecisionCounts[decision] += 1;

    if (
      decisionReason &&
      Object.prototype.hasOwnProperty.call(
        targetMetrics.escalationReasonCounts,
        decisionReason
      )
    ) {
      targetMetrics.escalationReasonCounts[decisionReason] += 1;
    }

    if (decision === 'accept_local') {
      targetMetrics.shortCircuitCounts.acceptedLocal += 1;
    }
    if (meta?.acceptedFromHistory) {
      targetMetrics.shortCircuitCounts.acceptedHistoryReuse += 1;
    }
    if (
      meta?.escalationAttempted &&
      normalizeDecisionReason(meta?.escalationReason) === 'local_ambiguous'
    ) {
      targetMetrics.shortCircuitCounts.ambiguityTriggeredCloud += 1;
    }
    if (
      decision === 'accept_local' &&
      (decisionReason === 'strong_local_match' ||
        decisionReason === 'accepted_history_match')
    ) {
      targetMetrics.shortCircuitCounts.avoidedOnlineStrongLocal += 1;
    }

    if (meta?.fallbackUsed || source === 'ai_web_search') {
      targetMetrics.groundedFallbackCount += 1;
    }
  });
};

const asNonNegativeTokenCount = (value: unknown) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return Math.round(parsed);
};

const TOKEN_USAGE_STAGES = new Set([
  'extraction',
  'presentation',
  'processing',
  'groundingLookup',
]);

const applyTokenUsage = (
  targetMetrics: RagTelemetryMetrics,
  { stage, promptTokens, completionTokens, totalTokens }: TokenUsageEvent = {}
) => {
  const normalizedStage = String(stage || '').trim();
  if (!TOKEN_USAGE_STAGES.has(normalizedStage)) {
    return;
  }

  const bucket = targetMetrics.tokenUsage[normalizedStage];
  bucket.count += 1;
  bucket.promptTokens += asNonNegativeTokenCount(promptTokens);
  bucket.completionTokens += asNonNegativeTokenCount(completionTokens);
  bucket.totalTokens += asNonNegativeTokenCount(totalTokens);
};

const applyNameDrift = (
  targetMetrics: RagTelemetryMetrics,
  verifiedEntries: NamedEntries = [],
  presentationEntries: NamedEntries = []
) => {
  const maxLength = Math.max(
    Array.isArray(verifiedEntries) ? verifiedEntries.length : 0,
    Array.isArray(presentationEntries) ? presentationEntries.length : 0
  );

  for (let index = 0; index < maxLength; index += 1) {
    const verifiedName = verifiedEntries?.[index]?.name;
    const presentedName = presentationEntries?.[index]?.name;

    if (!verifiedName || !presentedName) {
      continue;
    }

    targetMetrics.presentationNameDrift.compared += 1;
    if (isSignificantNameDrift(verifiedName, presentedName)) {
      targetMetrics.presentationNameDrift.drifted += 1;
    }
  }
};

const applyPresentationIssues = (
  targetMetrics: RagTelemetryMetrics,
  {
    lengthMismatch = false,
    sparseEntryCount = 0,
    suppressedRewriteCount = 0,
    integrityIssueCount = 0,
    presentationFailed = false,
    presentationSkipped = false,
  }: PresentationIssues = {}
) => {
  const issues = targetMetrics.presentationIssues;

  if (lengthMismatch) {
    issues.lengthMismatch += 1;
  }
  issues.sparseEntries += Math.max(0, Number(sparseEntryCount) || 0);
  issues.suppressedRewrites += Math.max(0, Number(suppressedRewriteCount) || 0);
  issues.integrityIssues += Math.max(0, Number(integrityIssueCount) || 0);
  if (presentationFailed) {
    issues.presentationFailures += 1;
  }
  if (presentationSkipped) {
    issues.presentationSkipped += 1;
  }
};

const isAcceptedFeedbackEvent = (eventType: string) => {
  return (
    eventType === 'log_accept' ||
    eventType === 'log_exit_accept' ||
    eventType === 'save_favourite_accept'
  );
};

const isRejectedFeedbackEvent = (eventType: string) => {
  return (
    eventType === 'ignored_no_action' ||
    eventType === 'query_again_reject' ||
    eventType === 'partial_batch_reject'
  );
};

const getCategorySourceBucket = (
  targetMetrics: RagTelemetryMetrics,
  category: unknown,
  source: unknown
) => {
  const normalizedCategory = normalizeCategory(category);
  const normalizedSource = normalizeSource(source) || 'estimate';

  if (
    !targetMetrics.implicitFeedback.sourceValidationByCategory[
      normalizedCategory
    ]
  ) {
    targetMetrics.implicitFeedback.sourceValidationByCategory[
      normalizedCategory
    ] = {
      local: { accepted: 0, rejected: 0 },
      cloud: { accepted: 0, rejected: 0 },
      ai_web_search: { accepted: 0, rejected: 0 },
      estimate: { accepted: 0, rejected: 0 },
    };
  }

  return targetMetrics.implicitFeedback.sourceValidationByCategory[
    normalizedCategory
  ][normalizedSource];
};

const applyImplicitFeedback = (
  targetMetrics: RagTelemetryMetrics,
  {
    eventType,
    messageId,
    entryKey,
    source,
    confidence,
    category,
  }: ImplicitFeedback = {}
) => {
  const normalizedEventType = String(eventType || '')
    .trim()
    .toLowerCase();
  if (
    !Object.prototype.hasOwnProperty.call(
      targetMetrics.implicitFeedback.events,
      normalizedEventType
    )
  ) {
    return;
  }

  targetMetrics.implicitFeedback.events[normalizedEventType] += 1;

  const normalizedConfidence = normalizeConfidence(confidence);
  const confidenceBucket =
    targetMetrics.implicitFeedback.confidenceCorrections[normalizedConfidence];

  if (isAcceptedFeedbackEvent(normalizedEventType)) {
    confidenceBucket.accepted += 1;
  } else if (isRejectedFeedbackEvent(normalizedEventType)) {
    confidenceBucket.rejected += 1;
  }

  const categorySourceBucket = getCategorySourceBucket(
    targetMetrics,
    category,
    source
  );

  if (isAcceptedFeedbackEvent(normalizedEventType)) {
    categorySourceBucket.accepted += 1;
  } else if (isRejectedFeedbackEvent(normalizedEventType)) {
    categorySourceBucket.rejected += 1;
  }

  const normalizedMessageId = String(messageId || '')
    .trim()
    .slice(0, 80);
  if (normalizedMessageId) {
    if (
      !targetMetrics.implicitFeedback.feedbackByMessageId[normalizedMessageId]
    ) {
      targetMetrics.implicitFeedback.feedbackByMessageId[normalizedMessageId] =
        {
          accepted: 0,
          rejected: 0,
          events: 0,
          lastEventType: null,
          lastEntryKey: null,
        };
    }

    const bucket =
      targetMetrics.implicitFeedback.feedbackByMessageId[normalizedMessageId];
    bucket.events += 1;
    bucket.lastEventType = normalizedEventType;
    bucket.lastEntryKey = String(entryKey || '').trim() || null;

    if (isAcceptedFeedbackEvent(normalizedEventType)) {
      bucket.accepted += 1;
    } else if (isRejectedFeedbackEvent(normalizedEventType)) {
      bucket.rejected += 1;
    }
  }
};

/**
 * Telemetry persistence is debounced, not per-event.
 *
 * A single chat message fires ~8 telemetry events; persisting each one used to
 * deep-clone the aggregate plus every session summary and write two Dexie
 * documents per event, all while the pipeline waited between stages. Mutations
 * still land in memory synchronously (awaited by the record* callers); only
 * the write is coalesced into one trailing flush per debounce window.
 */
const PERSIST_DEBOUNCE_MS = 1500;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

const clearPersistTimer = () => {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
};

const schedulePersistTelemetry = () => {
  if (!initialized || persistTimer) {
    return;
  }

  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistTelemetry();
  }, PERSIST_DEBOUNCE_MS);

  // Never keep a Node test process (or a backgrounded worker) alive just for
  // a telemetry flush; the next mutation re-arms the timer anyway.
  const timer: unknown = persistTimer;
  if (isRecord(timer) && typeof timer.unref === 'function') {
    timer.unref();
  }
};

const persistTelemetry = async () => {
  if (!initialized) {
    return;
  }

  const sessionSummary = {
    sessionId: sessionState.sessionId,
    startedAt: sessionState.startedAt,
    updatedAt: sessionState.updatedAt,
    metrics: cloneJson(sessionState.metrics),
  };

  sessionsState = [
    sessionSummary,
    ...sessionsState.filter(
      (item) => item?.sessionId !== sessionSummary.sessionId
    ),
  ].slice(0, MAX_PERSISTED_SESSION_SUMMARIES);

  await saveHistoryDocumentsToDexie([
    {
      id: RAG_TELEMETRY_AGGREGATE_DOC_ID,
      payload: {
        updatedAt: Date.now(),
        metrics: cloneJson(aggregateState),
      },
    },
    {
      id: RAG_TELEMETRY_SESSIONS_DOC_ID,
      payload: {
        updatedAt: Date.now(),
        sessions: cloneJson(sessionsState),
      },
    },
  ]);
};

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isSafeKey = (key: string) => !UNSAFE_OBJECT_KEYS.has(key);

const clonePlainValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((item) => clonePlainValue(item));
  }
  if (isRecord(value)) {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (isSafeKey(key)) {
        copy[key] = clonePlainValue(value[key]);
      }
    }
    return copy;
  }
  return value;
};

const mergeSnapshotDefaults = (
  defaults: Record<string, unknown>,
  incoming: unknown
): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  const source = isRecord(incoming) ? incoming : null;

  for (const key of Object.keys(defaults)) {
    if (!isSafeKey(key)) {
      continue;
    }

    const defaultValue = defaults[key];
    const hasIncoming =
      source !== null && Object.prototype.hasOwnProperty.call(source, key);
    const incomingValue = hasIncoming ? source[key] : undefined;

    if (isRecord(defaultValue)) {
      result[key] = mergeSnapshotDefaults(defaultValue, incomingValue);
    } else if (Array.isArray(defaultValue)) {
      result[key] = Array.isArray(incomingValue)
        ? clonePlainValue(incomingValue)
        : clonePlainValue(defaultValue);
    } else if (incomingValue === undefined || incomingValue === null) {
      result[key] = defaultValue;
    } else if (defaultValue === null) {
      // Every null default in createEmptySnapshot() is `number | null` (minMs/maxMs).
      result[key] =
        typeof incomingValue === 'number' && Number.isFinite(incomingValue)
          ? incomingValue
          : defaultValue;
    } else if (typeof incomingValue === typeof defaultValue) {
      result[key] =
        typeof incomingValue === 'number' && !Number.isFinite(incomingValue)
          ? defaultValue
          : incomingValue;
    } else {
      result[key] = defaultValue;
    }
  }

  if (source !== null) {
    for (const key of Object.keys(source)) {
      if (
        !isSafeKey(key) ||
        Object.prototype.hasOwnProperty.call(defaults, key)
      ) {
        continue;
      }
      const incomingValue = source[key];
      if (incomingValue !== undefined) {
        result[key] = clonePlainValue(incomingValue);
      }
    }
  }

  return result;
};

const ensureHydrated = async () => {
  if (initialized) {
    return;
  }

  if (hydratePromise) {
    await hydratePromise;
    return;
  }

  hydratePromise = (async () => {
    const loaded = await loadHistoryDocumentsByIds([
      RAG_TELEMETRY_AGGREGATE_DOC_ID,
      RAG_TELEMETRY_SESSIONS_DOC_ID,
    ]);
    const docsById = new Map(
      (loaded?.documents || []).map((doc) => [
        doc.id,
        // Written by `persistTelemetry` above; nothing else uses these ids.
        doc.payload as {
          metrics?: Partial<RagTelemetryMetrics>;
          sessions?: RagTelemetrySession[];
        } | null,
      ])
    );

    const aggregatePayload = docsById.get(RAG_TELEMETRY_AGGREGATE_DOC_ID);
    if (isRecord(aggregatePayload?.metrics)) {
      aggregateState = mergeSnapshotDefaults(
        createEmptySnapshot() as unknown as Record<string, unknown>,
        aggregatePayload.metrics
      ) as unknown as RagTelemetryMetrics;
    }

    const sessionsPayload = docsById.get(RAG_TELEMETRY_SESSIONS_DOC_ID);
    if (Array.isArray(sessionsPayload?.sessions)) {
      sessionsState = sessionsPayload.sessions.slice(
        0,
        MAX_PERSISTED_SESSION_SUMMARIES
      );
    }

    initialized = true;
  })();

  try {
    await hydratePromise;
  } finally {
    hydratePromise = null;
  }
};

const applyMutation = async (
  mutator: (metrics: RagTelemetryMetrics) => void
) => {
  await ensureHydrated();
  mutator(sessionState.metrics);
  mutator(aggregateState);
  sessionState.updatedAt = Date.now();
  schedulePersistTelemetry();
};

export const recordRagStageLatency = async ({
  stage,
  durationMs,
  schemaVersion = null,
}: Versioned & { stage?: string; durationMs?: number } = {}) => {
  await applyMutation((metrics) => {
    applyStageLatency(metrics, stage, durationMs);
    if (schemaVersion) {
      applySchemaVersionCount(metrics, schemaVersion);
    }
  });
};

export const recordRagExtractionOutcome = async ({
  messageType,
  entriesCount,
  schemaVersion = null,
}: Versioned & { messageType?: string; entriesCount?: number } = {}) => {
  await applyMutation((metrics) => {
    applyExtractionOutcome(metrics, messageType, entriesCount);
    applySchemaVersionCount(metrics, schemaVersion);
  });
};

export const recordRagLookupStats = async ({
  lookupContext,
  schemaVersion = null,
}: Versioned & { lookupContext?: LookupContextInput } = {}) => {
  await applyMutation((metrics) => {
    applyLookupContext(metrics, lookupContext);
    if (schemaVersion) {
      applySchemaVersionCount(metrics, schemaVersion);
    }
  });
};

export const recordRagPresentationNameDrift = async ({
  verifiedEntries,
  presentationEntries,
  schemaVersion = null,
}: Versioned & {
  verifiedEntries?: NamedEntries;
  presentationEntries?: NamedEntries;
} = {}) => {
  await applyMutation((metrics) => {
    applyNameDrift(metrics, verifiedEntries, presentationEntries);
    if (schemaVersion) {
      applySchemaVersionCount(metrics, schemaVersion);
    }
  });
};

export const recordRagPresentationIssues = async ({
  lengthMismatch = false,
  sparseEntryCount = 0,
  suppressedRewriteCount = 0,
  integrityIssueCount = 0,
  presentationFailed = false,
  presentationSkipped = false,
  schemaVersion = null,
}: Versioned & PresentationIssues = {}) => {
  await applyMutation((metrics) => {
    applyPresentationIssues(metrics, {
      lengthMismatch,
      sparseEntryCount,
      suppressedRewriteCount,
      integrityIssueCount,
      presentationFailed,
      presentationSkipped,
    });
    if (schemaVersion) {
      applySchemaVersionCount(metrics, schemaVersion);
    }
  });
};

export const recordRagImplicitFeedback = async ({
  eventType,
  messageId,
  entryKey,
  source,
  confidence,
  category,
  schemaVersion = null,
}: Versioned & ImplicitFeedback = {}) => {
  await applyMutation((metrics) => {
    applyImplicitFeedback(metrics, {
      eventType,
      messageId,
      entryKey,
      source,
      confidence,
      category,
    });
    if (schemaVersion) {
      applySchemaVersionCount(metrics, schemaVersion);
    }
  });
};

export const recordRagTokenUsage = async ({
  stage,
  promptTokens,
  completionTokens,
  totalTokens,
  schemaVersion = null,
}: Versioned & TokenUsageEvent = {}) => {
  await applyMutation((metrics) => {
    applyTokenUsage(metrics, {
      stage,
      promptTokens,
      completionTokens,
      totalTokens,
    });
    if (schemaVersion) {
      applySchemaVersionCount(metrics, schemaVersion);
    }
  });
};

export const getRagSourcePreferenceWeightsForCategory = async (
  category: unknown = 'uncategorized'
): Promise<SourceWeights> => {
  await ensureHydrated();

  const normalizedCategory = normalizeCategory(category);
  const categoryBucket = aggregateState.implicitFeedback
    .sourceValidationByCategory[normalizedCategory] || {
    local: { accepted: 0, rejected: 0 },
    cloud: { accepted: 0, rejected: 0 },
    ai_web_search: { accepted: 0, rejected: 0 },
    estimate: { accepted: 0, rejected: 0 },
  };

  const resolveWeight = (bucket: FeedbackCounts) => {
    const accepted = Number(bucket?.accepted) || 0;
    const rejected = Number(bucket?.rejected) || 0;
    const smoothedAcceptanceRate = (accepted + 1) / (accepted + rejected + 2);
    const weight = 0.85 + smoothedAcceptanceRate * 0.3;
    return Number(Math.max(0.85, Math.min(1.15, weight)).toFixed(4));
  };

  return {
    local: resolveWeight(categoryBucket.local),
    cloud: resolveWeight(categoryBucket.cloud),
    ai_web_search: resolveWeight(categoryBucket.ai_web_search),
    estimate: resolveWeight(categoryBucket.estimate),
  };
};

export const getRagTelemetrySessionSnapshot = () => {
  const snapshot = cloneJson(sessionState);
  const compared = snapshot.metrics.presentationNameDrift.compared;
  const drifted = snapshot.metrics.presentationNameDrift.drifted;
  snapshot.metrics.presentationNameDrift.rate =
    compared > 0 ? drifted / compared : 0;

  const outcomes = snapshot.metrics.extractionOutcomes;
  const totalOutcomes =
    outcomes.food_entries +
    outcomes.clarification +
    outcomes.error +
    outcomes.no_entries;
  snapshot.metrics.extractionOutcomes.nonFoodEntriesRate =
    totalOutcomes > 0
      ? (outcomes.clarification + outcomes.error + outcomes.no_entries) /
        totalOutcomes
      : 0;

  snapshot.metrics.implicitFeedback =
    snapshot.metrics.implicitFeedback || createEmptySnapshot().implicitFeedback;

  return snapshot;
};

export const getRagTelemetryAggregateSnapshot = async () => {
  await ensureHydrated();
  return cloneJson({
    metrics: aggregateState,
    sessions: sessionsState,
  });
};

export const __resetRagTelemetryForTests = () => {
  clearPersistTimer();
  sessionState = createEmptySession();
  aggregateState = createEmptySnapshot();
  sessionsState = [];
  initialized = false;
  hydratePromise = null;
};
