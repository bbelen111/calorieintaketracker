import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';

import { installWindowStorage } from '../helpers/capacitorShims.ts';

// historyDatabase checks for `window` and `indexedDB` when first imported.
installWindowStorage();

const { deleteHistoryDocumentsFromDexie, saveHistoryDocumentsToDexie } =
  await import('../../src/utils/data/historyDatabase.ts');
const {
  __resetRagTelemetryForTests,
  getRagSourcePreferenceWeightsForCategory,
  getRagTelemetryAggregateSnapshot,
  getRagTelemetrySessionSnapshot,
  recordRagExtractionOutcome,
  recordRagImplicitFeedback,
  recordRagLookupStats,
  recordRagPresentationIssues,
  recordRagPresentationNameDrift,
  recordRagStageLatency,
  recordRagTokenUsage,
} = await import('../../src/services/ragTelemetry.ts');

test.beforeEach(async () => {
  __resetRagTelemetryForTests();
  await deleteHistoryDocumentsFromDexie([
    'ragTelemetryAggregate',
    'ragTelemetrySessions',
  ]);
});

// Session ids are correlation keys for persisted telemetry rows, so they must
// come from the platform CSPRNG rather than `Math.random()` (code scanning's
// js/insecure-randomness rule). Uniqueness across sessions is the observable
// contract: a predictable-but-still-distinct id would pass this test, but a
// colliding one - the actual failure mode of a weak PRNG - cannot.
test('generates unique session ids from the platform CSPRNG', () => {
  const sessionIdPattern = /^rag-[0-9a-f-]+$/;
  const ids = new Set();

  for (let index = 0; index < 50; index += 1) {
    const { sessionId } = getRagTelemetrySessionSnapshot();
    assert.match(sessionId, sessionIdPattern);
    ids.add(sessionId);
    __resetRagTelemetryForTests();
  }

  assert.equal(ids.size, 50);
});

test('records stage latency and extraction outcomes with schema versions', async () => {
  await recordRagStageLatency({
    stage: 'extraction',
    durationMs: 120,
    schemaVersion: '1.0.0',
  });

  await recordRagExtractionOutcome({
    messageType: 'food_entries',
    entriesCount: 2,
    schemaVersion: '1.0.0',
  });

  await recordRagExtractionOutcome({
    messageType: 'clarification',
    entriesCount: 0,
    schemaVersion: '1.0.1',
  });

  const snapshot = getRagTelemetrySessionSnapshot();

  assert.equal(snapshot.metrics.stageLatency.extraction.count, 1);
  assert.equal(snapshot.metrics.stageLatency.extraction.totalMs, 120);
  assert.equal(snapshot.metrics.extractionOutcomes.food_entries, 1);
  assert.equal(snapshot.metrics.extractionOutcomes.clarification, 1);
  assert.equal(snapshot.metrics.schemaVersionCounts['1.0.0'], 2);
  assert.equal(snapshot.metrics.schemaVersionCounts['1.0.1'], 1);
  assert.ok(snapshot.metrics.extractionOutcomes.nonFoodEntriesRate! > 0);
});

test('records retrieval source/confidence distributions and grounded fallback frequency', async () => {
  await recordRagLookupStats({
    schemaVersion: '1.0.0',
    lookupContext: {
      'assistant-1-0': {
        usedSource: 'local',
        matchConfidence: 'high',
        fallbackUsed: false,
        decision: 'accept_local',
        decisionReason: 'strong_local_match',
        acceptedFromHistory: false,
        escalationAttempted: false,
      },
      'assistant-1-1': {
        usedSource: 'cloud',
        matchConfidence: 'medium',
        fallbackUsed: true,
        decision: 'try_cloud',
        decisionReason: 'cloud_resolved_ambiguity',
        acceptedFromHistory: false,
        escalationAttempted: true,
        escalationReason: 'local_ambiguous',
      },
      'assistant-1-2': {
        usedSource: 'ai_web_search',
        matchConfidence: 'low',
        fallbackUsed: true,
        decision: 'try_grounding',
        decisionReason: 'grounding_required',
        acceptedFromHistory: true,
        escalationAttempted: true,
        escalationReason: 'missing_macros',
      },
    },
  });

  const snapshot = getRagTelemetrySessionSnapshot();

  assert.equal(snapshot.metrics.retrievalSourceHits.local, 1);
  assert.equal(snapshot.metrics.retrievalSourceHits.cloud, 1);
  assert.equal(snapshot.metrics.retrievalSourceHits.ai_web_search, 1);
  assert.equal(snapshot.metrics.groundedFallbackCount, 2);
  assert.equal(snapshot.metrics.lookupDecisionCounts.accept_local, 1);
  assert.equal(snapshot.metrics.lookupDecisionCounts.try_cloud, 1);
  assert.equal(snapshot.metrics.lookupDecisionCounts.try_grounding, 1);
  assert.equal(snapshot.metrics.escalationReasonCounts.strong_local_match, 1);
  assert.equal(
    snapshot.metrics.escalationReasonCounts.cloud_resolved_ambiguity,
    1
  );
  assert.equal(snapshot.metrics.shortCircuitCounts.acceptedLocal, 1);
  assert.equal(snapshot.metrics.shortCircuitCounts.acceptedHistoryReuse, 1);
  assert.equal(snapshot.metrics.shortCircuitCounts.ambiguityTriggeredCloud, 1);
  assert.equal(snapshot.metrics.shortCircuitCounts.avoidedOnlineStrongLocal, 1);
  assert.equal(snapshot.metrics.confidenceBySource.local.high, 1);
  assert.equal(snapshot.metrics.confidenceBySource.cloud.medium, 1);
  assert.equal(snapshot.metrics.confidenceBySource.ai_web_search.low, 1);
});

test('records presentation name drift and aggregate snapshot', async () => {
  await recordRagPresentationNameDrift({
    schemaVersion: '1.0.0',
    verifiedEntries: [{ name: 'Sinangag' }, { name: 'Chicken Breast' }],
    presentationEntries: [
      { name: 'Garlic Fried Rice' },
      { name: 'Chicken Breast' },
    ],
  });

  const sessionSnapshot = getRagTelemetrySessionSnapshot();
  assert.equal(sessionSnapshot.metrics.presentationNameDrift.compared, 2);
  assert.equal(sessionSnapshot.metrics.presentationNameDrift.drifted, 1);
  assert.equal(sessionSnapshot.metrics.presentationNameDrift.rate, 0.5);

  const aggregateSnapshot = await getRagTelemetryAggregateSnapshot();
  assert.ok(aggregateSnapshot.metrics);
  assert.ok(Array.isArray(aggregateSnapshot.sessions));
});

test('records implicit feedback by confidence and message id', async () => {
  await recordRagImplicitFeedback({
    eventType: 'log_accept',
    messageId: 'assistant-123',
    entryKey: 'assistant-123-0',
    source: 'local',
    confidence: 'high',
    category: 'rice meals',
    schemaVersion: '1.0.0',
  });

  await recordRagImplicitFeedback({
    eventType: 'query_again_reject',
    messageId: 'assistant-123',
    entryKey: 'assistant-123-1',
    source: 'cloud',
    confidence: 'medium',
    category: 'rice meals',
    schemaVersion: '1.0.0',
  });

  const snapshot = getRagTelemetrySessionSnapshot();
  assert.equal(snapshot.metrics.implicitFeedback.events.log_accept, 1);
  assert.equal(snapshot.metrics.implicitFeedback.events.query_again_reject, 1);
  assert.equal(
    snapshot.metrics.implicitFeedback.confidenceCorrections.high.accepted,
    1
  );
  assert.equal(
    snapshot.metrics.implicitFeedback.confidenceCorrections.medium.rejected,
    1
  );
  assert.equal(
    snapshot.metrics.implicitFeedback.feedbackByMessageId['assistant-123']
      .events,
    2
  );
});

test('records per-stage token usage from OpenRouter completion responses', async () => {
  await recordRagTokenUsage({
    stage: 'extraction',
    promptTokens: 120,
    completionTokens: 40,
    totalTokens: 160,
  });
  await recordRagTokenUsage({
    stage: 'extraction',
    promptTokens: 80,
    completionTokens: 20,
    totalTokens: 100,
  });
  await recordRagTokenUsage({
    stage: 'presentation',
    promptTokens: 300,
    completionTokens: 60,
    totalTokens: 360,
  });

  const snapshot = getRagTelemetrySessionSnapshot();

  assert.equal(snapshot.metrics.tokenUsage.extraction.count, 2);
  assert.equal(snapshot.metrics.tokenUsage.extraction.promptTokens, 200);
  assert.equal(snapshot.metrics.tokenUsage.extraction.completionTokens, 60);
  assert.equal(snapshot.metrics.tokenUsage.extraction.totalTokens, 260);
  assert.equal(snapshot.metrics.tokenUsage.presentation.count, 1);
  assert.equal(snapshot.metrics.tokenUsage.presentation.totalTokens, 360);
  // Out-of-range or unknown stages are ignored rather than corrupting totals.
  await recordRagTokenUsage({ stage: 'not_a_stage', totalTokens: 9999 });
  await recordRagTokenUsage({ stage: 'extraction', totalTokens: -5 });
  const afterInvalid = getRagTelemetrySessionSnapshot();
  assert.equal(afterInvalid.metrics.tokenUsage.extraction.totalTokens, 260);
});

test('source weights reflect implicit feedback trends', async () => {
  await recordRagImplicitFeedback({
    eventType: 'query_again_reject',
    messageId: 'assistant-a',
    entryKey: 'assistant-a-0',
    source: 'estimate',
    confidence: 'high',
    category: 'dessert',
  });
  await recordRagImplicitFeedback({
    eventType: 'query_again_reject',
    messageId: 'assistant-a',
    entryKey: 'assistant-a-1',
    source: 'estimate',
    confidence: 'high',
    category: 'dessert',
  });
  await recordRagImplicitFeedback({
    eventType: 'log_accept',
    messageId: 'assistant-a',
    entryKey: 'assistant-a-2',
    source: 'local',
    confidence: 'high',
    category: 'dessert',
  });

  const weights = await getRagSourcePreferenceWeightsForCategory('dessert');
  assert.ok(weights.local > weights.estimate);
});

test('hydrates legacy partial aggregate payloads without NaN or TypeError', async () => {
  await saveHistoryDocumentsToDexie([
    {
      id: 'ragTelemetryAggregate',
      payload: {
        updatedAt: 1,
        metrics: {
          presentationIssues: {
            lengthMismatch: 2,
          },
          implicitFeedback: {
            events: {
              log_accept: 3,
            },
          },
        },
      },
    },
  ]);

  await recordRagPresentationIssues({
    sparseEntryCount: 1,
    suppressedRewriteCount: 2,
    integrityIssueCount: 3,
    presentationFailed: true,
    presentationSkipped: true,
  });

  await recordRagImplicitFeedback({
    eventType: 'log_accept',
    messageId: 'legacy-msg',
    entryKey: 'legacy-msg-0',
    source: 'local',
    confidence: 'high',
    category: 'rice meals',
  });

  const aggregate = await getRagTelemetryAggregateSnapshot();
  assert.deepEqual(aggregate.metrics.presentationIssues, {
    lengthMismatch: 2,
    sparseEntries: 1,
    suppressedRewrites: 2,
    integrityIssues: 3,
    presentationFailures: 1,
    presentationSkipped: 1,
  });
  assert.equal(aggregate.metrics.implicitFeedback.events.log_accept, 4);
  assert.equal(aggregate.metrics.implicitFeedback.events.query_again_reject, 0);
  assert.equal(
    aggregate.metrics.implicitFeedback.confidenceCorrections.high.accepted,
    1
  );
  assert.equal(
    aggregate.metrics.implicitFeedback.sourceValidationByCategory['rice meals']
      .local.accepted,
    1
  );
  assert.equal(
    aggregate.metrics.implicitFeedback.feedbackByMessageId['legacy-msg'].events,
    1
  );

  const weights = await getRagSourcePreferenceWeightsForCategory('rice meals');
  assert.ok(weights.local > weights.cloud);
});

test('deep-merge preserves valid values, falls back on mismatched/nullish types, and blocks unsafe keys', async () => {
  const maliciousMetrics = JSON.parse(
    JSON.stringify({
      groundedFallbackCount: 'not-a-number',
      stageLatency: {
        extraction: {
          count: 2,
          totalMs: 300,
          minMs: 100,
          maxMs: 200,
        },
        retrieval: {
          count: 1,
          totalMs: 50,
          minMs: 'bad',
          maxMs: null,
        },
      },
      shortCircuitCounts: null,
      lookupDecisionCounts: [],
      presentationIssues: {
        lengthMismatch: null,
        sparseEntries: 'corrupt',
        suppressedRewrites: 4,
      },
      schemaVersionCounts: {
        '0.9.0': 7,
      },
      implicitFeedback: {
        sourceValidationByCategory: {
          breakfast: {
            local: { accepted: 5, rejected: 1 },
            cloud: { accepted: 0, rejected: 0 },
            ai_web_search: { accepted: 0, rejected: 0 },
            estimate: { accepted: 0, rejected: 0 },
          },
        },
      },
    })
  ) as Record<string, unknown>;
  Object.defineProperty(maliciousMetrics, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(maliciousMetrics, 'constructor', {
    value: { polluted: true },
    enumerable: true,
    configurable: true,
  });
  Object.defineProperty(maliciousMetrics, 'prototype', {
    value: { polluted: true },
    enumerable: true,
    configurable: true,
  });

  await saveHistoryDocumentsToDexie([
    {
      id: 'ragTelemetryAggregate',
      payload: {
        updatedAt: 1,
        metrics: maliciousMetrics,
      },
    },
  ]);

  const aggregate = await getRagTelemetryAggregateSnapshot();
  assert.equal(aggregate.metrics.groundedFallbackCount, 0);
  assert.deepEqual(aggregate.metrics.stageLatency.extraction, {
    count: 2,
    totalMs: 300,
    minMs: 100,
    maxMs: 200,
  });
  assert.deepEqual(aggregate.metrics.stageLatency.retrieval, {
    count: 1,
    totalMs: 50,
    minMs: null,
    maxMs: null,
  });
  assert.deepEqual(aggregate.metrics.shortCircuitCounts, {
    acceptedLocal: 0,
    acceptedHistoryReuse: 0,
    ambiguityTriggeredCloud: 0,
    avoidedOnlineStrongLocal: 0,
  });
  assert.deepEqual(aggregate.metrics.lookupDecisionCounts, {
    accept_local: 0,
    try_cloud: 0,
    try_grounding: 0,
    no_match: 0,
  });
  assert.deepEqual(aggregate.metrics.presentationIssues, {
    lengthMismatch: 0,
    sparseEntries: 0,
    suppressedRewrites: 4,
    integrityIssues: 0,
    presentationFailures: 0,
    presentationSkipped: 0,
  });
  assert.equal(aggregate.metrics.schemaVersionCounts['0.9.0'], 7);
  assert.equal(
    aggregate.metrics.implicitFeedback.sourceValidationByCategory.breakfast
      .local.accepted,
    5
  );
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(
    (aggregate.metrics as unknown as Record<string, unknown>).polluted,
    undefined
  );
  assert.equal(Object.getPrototypeOf(aggregate.metrics), Object.prototype);
  assert.equal(
    Object.prototype.hasOwnProperty.call(aggregate.metrics, '__proto__'),
    false
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(aggregate.metrics, 'constructor'),
    false
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(aggregate.metrics, 'prototype'),
    false
  );
});

test('ignores non-object aggregate metrics payload', async () => {
  await saveHistoryDocumentsToDexie([
    {
      id: 'ragTelemetryAggregate',
      payload: {
        updatedAt: 1,
        metrics: ['invalid'],
      },
    },
  ]);

  await recordRagPresentationIssues({ sparseEntryCount: 2 });
  const aggregate = await getRagTelemetryAggregateSnapshot();
  assert.equal(aggregate.metrics.presentationIssues.sparseEntries, 2);
  assert.equal(
    Object.prototype.hasOwnProperty.call(aggregate.metrics, '0'),
    false
  );
});
