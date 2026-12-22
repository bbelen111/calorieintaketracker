# OpenRouter AI Parsing, RAG Pipeline & Inline Camera

> **See also:** `docs/agents/food-search.md`, `docs/agents/food-catalogs.md`, `docs/agents/theme-and-units.md`, `SECURITY.md`

## OpenRouter AI Parsing Integration

OpenRouter food parsing is proxied through `api/openrouter.js` (server-side key handling) and consumed by `src/services/openrouter.js`.

**Gateway modes + instruction sources:**
- `api/openrouter.js` supports `mode: 'extraction' | 'presentation' | 'grounding_lookup'`.
- Canonical prompt sources live in `api/openrouter.js`:
  - `EXTRACTION_SYSTEM_INSTRUCTION`
  - `PRESENTATION_SYSTEM_INSTRUCTION`
  - `GROUNDING_LOOKUP_SYSTEM_INSTRUCTION`
- Grounding tools are gated: only `mode='grounding_lookup'` with `useGrounding: true` injects `tools: [{ type: 'openrouter:web_search' }]`.

**Client helpers (`src/services/openrouter.js`):**
- `sendOpenRouterExtraction(...)`
- `sendOpenRouterPresentation(...)`
- `fetchMacrosWithGrounding(...)`
- `sendOpenRouterMessage(...)` includes bounded transient retry for upstream `502|503|504` and queued exponential backoff for `429`
- Feature flag: `AI_CHAT_RAG_ENABLED` from `VITE_AI_CHAT_RAG_ENABLED` — **enabled by default** (`!== 'false'`; set `VITE_AI_CHAT_RAG_ENABLED=false` to opt out to the legacy single-call path)
- Entry normalization & integrity helpers live in `src/utils/food/aiEntryNormalization.js` (`formatFoodTitleCase`, `formatAiFoodEntryName`, `stripQuantityForLookup`, `normalizeFoodSpelling`, `FOOD_SPELLING_ALIASES`, `checkPer100gPlausibility`, `checkEntryNutritionIntegrity`).

**RAG chat pipeline service (`src/services/ragChatPipeline.js`):**
- `runRagChatPipeline(...)` — decoupled orchestration of the whole chat request (extraction → retrieval → verification → presentation). OpenRouter clients are injected via `modules`, telemetry via `telemetry`, stage progress via `onStageChange` (`CHAT_PIPELINE_STAGE`: `extraction | retrieval | verification | presentation | processing`). Returns `{ result, lookupContext, schemaVersion, extractionSchemaVersion, presentationSkipped, mode }`.
- Read-only/pure helpers exported for tests and reuse: `buildStructuredChatHistory`, `buildRollingFoodContextSummary`, `mergeEntriesWithLookupContext`, `shouldSkipPresentationPass`.
- Single-entry/simple responses skip the presentation LLM pass (see `shouldSkipPresentationPass`) and reuse the internal `buildVerifiedResultFromEntries` (not exported) to shape the result.
- Because the pipeline is standalone, it can be unit-tested with stubbed OpenRouter modules (see `tests/services/ragChatPipeline.test.js`); `FoodSearchModal` remains a thin consumer.
- Stage timing/budget constants are the single source of truth in `services/ragBudget.js` (`RAG_TIMING`, `resolveRagStageTimeoutMs`, `RAG_MAX_DEFERRED_GROUNDING_ENTRIES`, `RAG_GROUNDING_BATCH_MAX_NAMES`, `RAG_LOOKUP_CONCURRENCY_LIMIT`, `assertRagTimingInvariants`) — do not hardcode per-stage timeout values in callers. The grounding batch budget invariant derives its worst case from the chunk waves (`ceil(maxDeferred / maxBatchNames)`), so both constants must move together.
- Reason codes (user-facing messages, recovery hints, chip labels) are centralized in `services/foodLookupReasons.js` and re-exported by `services/foodLookupContext.js`.

**Serverless security/env configuration (`api/openrouter.js`):**
- CORS allowlist is driven by `ALLOWED_ORIGINS` (or singular fallback `ALLOWED_ORIGIN`).
- Payload guards are enforced server-side (`messages` count + serialized payload size cap).
- Per-IP throttling via Upstash REST - the only control that bounds LLM spend, and a no-op unless BOTH credentials are set:
  - `UPSTASH_REDIS_REST_URL`
  - `UPSTASH_REDIS_REST_TOKEN`
  - `OPENROUTER_RATE_LIMIT_MAX_REQUESTS` (default `60`; production uses `15` to mirror the client budget)
  - `OPENROUTER_RATE_LIMIT_WINDOW_SECONDS` (default `60`)
  - `OPENROUTER_RATE_LIMIT_FAIL_CLOSED` (`true`/`false`, default fail-open; production sets `true`)
- The bucket key comes from `resolveClientIp(...)`: `x-real-ip` first, then the **LAST** `x-forwarded-for` hop, then the socket address. `x-forwarded-for` is client-appendable, so its first entry is forgeable - keying on it lets a caller mint a fresh bucket per request and bypass the limit. Never move the XFF fallback back to index `0`.
- A CORS origin allowlist is not a security boundary on its own: any client can forge `Origin`, and the native app legitimately runs from `capacitor://localhost` / `https://localhost` (both always allowed, plus `http://localhost:*` and `127.0.0.1` for local dev).
- Optional per-mode output token overrides:
  - `OPENROUTER_MAX_TOKENS_EXTRACTION`
  - `OPENROUTER_MAX_TOKENS_PRESENTATION`
  - `OPENROUTER_MAX_TOKENS_GROUNDING`
- The upstream OpenRouter call is aborted server-side (`OPENROUTER_UPSTREAM_TIMEOUT_MS`, default `28000` — just under the client's 30s stage timeout) and returns `504` on timeout, so a slow model cannot keep burning spend after the caller has given up.
- Model/env controls remain:
  - `OPENROUTER_API_KEY` (required)
  - `OPENROUTER_MODEL` (default extraction/presentation model; prefer a **non-reasoning** instruct model — reasoning tokens count against `max_tokens` and push the structured parser toward truncated payloads, which trigger the client's malformed-parser retry, another billable call)
  - `OPENROUTER_GROUNDING_MODEL` (grounding mode default override)
  - `OPENROUTER_FALLBACK_MODELS` (optional comma-separated failover models)
  - `OPENROUTER_GROUNDING_FALLBACK_MODELS` (optional grounding-specific failover models)

**Mode behavior notes:**
- Per-mode temperatures: extraction `0.3` (structured JSON parsing stays deterministic), presentation `0.5` (prose), grounding `0.2` (retrieval). Do not raise extraction back to `0.5` without measuring the malformed-parser retry rate.
- Extraction instruction biases toward **conservative entries with explicit assumptions** over clarification whenever the food is identifiable — the constrained-prompt retry is the escape hatch for genuinely ambiguous messages, not the common path.
- Clarification payloads carry a top-level `lookupTerms` array (normalized by the client parser into `foodParser.lookupTerms`) so the grounded fallback gets a clean whole-word food query instead of the raw user text.
- Grounding entries are **portion-aware**: `grams` is the model's best estimate of the described portion (default 100) and the client rescales the returned values to the per-100g baseline + `portionGrams` (`buildGroundedEstimateFromEntry`). Grounding entries may also carry the optional micro nutrients (fiber/sodium/saturatedFats/sugars, omit-when-unknown), passed through null-preserving end-to-end.

**Policy requirements:**
- Use **conservative estimation** when uncertainty materially affects calories/macros.
- Prefer **conservative entries with explicit assumptions** whenever a reasonable estimate is possible; reserve the one highest-impact clarification question for requests where no reasonable default exists.
- Do not invent foods/add-ons not explicitly mentioned or clearly visible.
- Format entry `name` in Title Case and retain explicit portion counts/sizes (`"Pepperoni Pizza (2 Large Slices)"`, `"3-Egg Omelette"`) while keeping `lookupTerms` unquantified base food names (`["egg omelet", "egg"]`); keep estimated macros Atwater-consistent with calories (`4P + 4C + 9F`) using realistic edible weights (`1 large egg ≈ 50 g`, `1 large pepperoni slice ≈ 115–135 g`).
- Preserve machine payload contract exactly (`<food_parser_json>...</food_parser_json>` schema; the v1.1 additions — top-level `lookupTerms` on clarification, grounding portion/micros — were coordinated parser+test updates and must stay in sync with `normalizeFoodParserEntryV1Dot1` / `parseFoodParserPayloadFromText`).

If adjusting OpenRouter behavior, update the mode-specific instruction in `api/openrouter.js` first and verify parser/contract stability with `tests/utils/openrouter.test.js` and `tests/api/openrouter.contract.test.js`.

**Lookup diagnostics requirements (`src/services/foodLookupContext.js`):**
- Preserve structured `errorReasonsBySource` metadata (in addition to `errorsBySource` text).
- Use `getLookupErrorReasonMessage(...)` for user-facing reason labels.
- Use `getLookupErrorRecoveryHint(...)` for actionable trace guidance in chat UI.
- Keep fallback error meta populated with both message and reason code (`local_search_failed`) to avoid empty diagnostics.
- Reason-code definitions live in the canonical registry `src/services/foodLookupReasons.js` (`FOOD_LOOKUP_ERROR_REASONS`, `LOOKUP_STATUS_CHIP_LABELS`, `LOOKUP_DECISION_REASON_LABELS`, `DEFAULT_ERROR_REASON_BY_SOURCE`); `foodLookupContext.js`/`aiFinalizedEntryState.js`/chat UI must resolve labels through those helpers so the registries cannot drift.

---

### AI Chat Inline Camera & Meal Photos

- The composer's camera button (and the empty-state `'Parse text + image'` quick-start tile, without overwriting any draft text) opens a **live portrait viewfinder inside the composer** (`panels/FoodSearchCameraViewfinder.jsx`, container-bounded up to `58dvh`), not the OS camera app. The glass composer grows upward and squares off (`GLASS_SURFACE_CLASS` + `rounded-[28px]`) until the collapse finishes. Shutter, close, camera switch (2+ cameras) and flash (only when the track reports a torch). One shot attaches the photo and closes.
- Attached draft photos live inside the same `rounded-[28px]` glass composer card at `144px` tall and compact to `64px` while the viewfinder is open; sent user messages render an adaptive 1-photo hero / 2-photo 4:5 grid / 3-photo bento collage, and tapping any draft or sent photo opens a fullscreen `ModalShell` lightbox (mounted only while open).
- Layers: `utils/visuals/cameraFrame.js` (pure cover crop + scaling), `services/cameraCapture.js` (`getUserMedia`, error classes, `captureMealPhoto`), `hooks/useCameraStream.js` (stream lifetime = active presence via `useIsPresent()`, so the hardware stops immediately when exit begins rather than waiting for the collapse animation; status derived from the request object, so a late stream is released and nothing sets state synchronously in an effect).
- **The photo is what the preview shows**, JPEG, longest edge 1024 px, at most `CAMERA_CAPTURE_MAX_BYTES` (110 KiB): the proxy caps `messages` at 500,000 bytes and a message holds 3 base64 images. Gallery, paste and camera-app images are **not** downscaled yet.
- **The camera is released** on capture, close, Attach, Send, text-box focus (keyboard and viewfinder never share the screen), any header or action-row tap (the barcode scanner needs the camera), leaving the chat view, sending, a full set of photos, modal close and app backgrounding. `FoodSearchModal` owns `isCameraOpen`; Escape and Android back close the viewfinder first (`handleShellDismiss`).
- The hidden `capture="environment"` input remains only as the fallback: no `getUserMedia`, or "Use camera app" after a preview error.
- Covered by `tests/utils/cameraFrame.test.js`, `services/cameraCapture.spec.js`, `panels/FoodSearchCameraViewfinder.spec.jsx`, `panels/FoodSearchChatPanel.camera.spec.jsx` and `FoodSearchModal.camera.spec.jsx` (camera double: `src/tests/helpers/fakeCamera.js`).

## Pitfalls (Verbatim Extract)

56. **OpenRouter instruction authority is server-side and mode-specific:** Keep behavioral prompt updates in `api/openrouter.js` (`EXTRACTION_SYSTEM_INSTRUCTION`, `PRESENTATION_SYSTEM_INSTRUCTION`, `GROUNDING_LOOKUP_SYSTEM_INSTRUCTION`) and preserve the existing `food_parser_json` schema unless a coordinated parser/test update is intentional.
60. **RAG chat orchestration lives in `services/ragChatPipeline.js`:** when `VITE_AI_CHAT_RAG_ENABLED` is true, `runRagChatPipeline(...)` owns the extraction → deterministic resolution (`resolveFoodLookupContext` + `resolveAiFoodEntry`) → presentation sequence and returns `{ result, lookupContext, schemaVersion, extractionSchemaVersion, presentationSkipped, mode }`; `FoodSearchModal` consumes that return value and must not re-implement the stage sequencing inline. Keep the fail-closed legacy single-call path (`sendOpenRouterMessage`, `mode: 'processing'`) and the single-entry presentation skip (`shouldSkipPresentationPass`) intact.
61. **Grounding must stay gated:** only grounded lookup requests should set `useGrounding: true`; do not enable web grounding for extraction/presentation modes.
62. **Deterministic macro math belongs in services/utilities, not JSX:** keep grams normalization and per100g scaling in `utils/food/portionNormalization.js` and `services/foodSearch.js` (`resolveAiFoodEntry`), not ad-hoc in modal components.
63. **Presentation merge logic is centralized:** use `utils/food/aiPresentationMerge.js` for presentation→verified merge behavior. Do not re-implement sparse-entry guards or nutrition integrity checks inline in JSX.
64. **RAG merge safety is correctness-critical:** sparse/misaligned presentation arrays must degrade to verified entries; never trust presentation indices blindly.
65. **Name rewrite suppression is intentional:** significant token-divergence rewrites are blocked and surfaced as metadata/badges for traceability.
66. **Nutrition guardrail is intentional:** when presentation macros imply calories outside tolerance, keep verified deterministic nutrition and annotate `nutritionIntegrityIssue`.
69. **OpenRouter transient retry parity is intentional:** `sendOpenRouterMessage` retries transient upstream `502/503/504` with bounded backoff; do not remove unless replacing with equivalent resilience.
70. **Rate-limit queueing is intentional:** `429` handling uses serialized backoff queue semantics; preserve this when adjusting retry logic.
83. **OpenRouter proxy hardening is config-sensitive:** keep `ALLOWED_ORIGINS` and the Upstash rate-limit env vars configured in deployment (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, `OPENROUTER_RATE_LIMIT_MAX_REQUESTS=15`, `OPENROUTER_RATE_LIMIT_FAIL_CLOSED=true`); mismatched env config silently alters CORS/throttling behavior across environments, and missing Upstash credentials disable the limiter outright, leaving the paid LLM endpoint open.
107. **One category resolver for AI entries:** the chat card's tag and the category an entry is logged under both come from `resolveAiEntryCategory` (`utils/food/aiCategory.js`, covered by `tests/utils/aiCategory.test.js`). Do not re-implement it inline or fall back to `'custom'` for display - unknown means no tag. `custom`/`manual` are provenance categories and are only honoured when they come from a matched database food, never from the model.
116. **RAG pipeline latency contracts — telemetry, history, and grounding batches:** (a) every pipeline `record.*` telemetry call is fire-and-forget (`fireAndForgetTelemetry` in `services/ragChatPipeline.js`) — awaiting one put a Dexie write between pipeline stages; (b) `services/ragTelemetry.js` hydrates via `loadHistoryDocumentsByIds` (two docs) and persists on a 1.5s trailing debounce — never revert to `loadAllHistoryDocuments` (full-DB read) or a write per telemetry event; (c) `buildStructuredChatHistory` caps at `CHAT_REQUEST_HISTORY_MESSAGE_LIMIT` (12, matching the client's `slice(-12)`) and replaces historical image attachments with a text note — re-encoded images blow the proxy's 500KB payload cap on every follow-up; (d) `resolveAiGroundedBatch` chunks requests into waves of `RAG_GROUNDING_BATCH_MAX_NAMES` — the batch LLM call drops names past its cap, so unchunked batches silently fail every entry beyond the first ten. Covered by `tests/services/ragChatPipeline.test.js`, `tests/services/foodSearch.test.js` and `tests/utils/concurrency.test.js`.
134. **The AI chat camera runs inside the composer and stops on exit:** `FoodSearchCameraViewfinder` binds `useCameraStream(useIsPresent())`, so the camera sensor releases as soon as dismissal starts (preventing contention with the barcode scanner or quick re-opens) while the paused frame collapses smoothly. Keep `captureMealPhoto` within `CAMERA_CAPTURE_MAX_BYTES` (110 KiB, so 3 base64 photos fit the 500 KB `api/openrouter.js` payload cap), keep Escape / Android back closing the viewfinder before the modal (`handleShellDismiss`), and keep the hidden `capture="environment"` file input as the no-`getUserMedia` / error fallback. See "AI Chat Inline Camera".
