# Food Search, Favourites & Recents

> **See also:** `docs/agents/food-catalogs.md`, `docs/agents/recipes.md`, `docs/agents/ai-parsing.md`, `docs/agents/modals.md`

### Food Search/Favourites UI Architecture

- `FoodSearchModal` is the **canonical** food favourites UI surface (`viewMode === 'favourites'`).
- `MealTypePickerModal` shows the Tracker's selected date as the shared `common/CalendarDateChip.tsx` pill beside its title when that date is not today (same calendar chip as `CalorieBreakdownModal` and the session forms), wired from `EnergyMapCalculator`'s `trackerSelectedDate`.
- `FoodFavouritesModal` was removed as redundant and should **not** be reintroduced.
- `FoodSearchModal` is now a **5-mode surface**: local search, online search, favourites, recents, and AI chat (`viewMode` + `searchMode` state machine).
- `FoodSearchModal` now composes focused panel components from `modals/fullscreen/panels/`:
  - `FoodSearchChatPanel.tsx`
  - `FoodSearchCameraViewfinder.tsx` (see `docs/agents/ai-parsing.md`)
  - `FoodSearchFilterControls.tsx`
  - `FoodSearchMealPreviewPanel.tsx`
  - `FoodSearchResultsPanel.tsx`
  - `FoodSearchFavouritesPanel.tsx`
  - `FoodSearchRecentsPanel.tsx` (see "Food Search Recents")
  - `FoodSearchEntryCard.tsx` — renders one finalized chat entry card (primary badge + disclosure chip labels) from `buildFinalizedEntryCardState()` in `utils/food/aiFinalizedEntryState.ts` The card's category tag comes from the shared `resolveAiEntryCategory(entry, lookupMeta)` in `utils/food/aiCategory.ts` - the same resolver the modal logs with (model food-type category -> matched food's category -> dominant macro; the model's `custom`/`manual` are ignored because they describe provenance, not the food). It returns `null` when nothing is known and the card then shows **no** category tag; never hard-code a `'custom'` fallback for the tag (an omelette used to be labelled "Custom"). Micronutrients render on the right of that tag row (`Fiber / Sodium / Sat. Fat / Sugars`, Tracker colours); the other Food Search item cards (results, favourites, meal preview) deliberately show none.
  Keep panel responsibilities isolated and avoid moving large inline JSX blocks back into `FoodSearchModal`.
- The **RAG chat request flow is decoupled from the modal**: `FoodSearchModal` calls `runRagChatPipeline(...)` in `services/ragChatPipeline.ts` (with injected OpenRouter `modules` + `telemetry`). The modal owns only the chat state machine, stage pill, abort controller, and assistant-bubble entry rendering. Do not re-inline extraction/retrieval/verification/presentation steps into the modal.
- **Food Portion modal (`modals/pickers/FoodPortionModal.tsx`):**
  - **Clone-based card flight:** the top card is the *shared element* of a hero transition. Tapping a Food Search **result** records that card's rect (`rememberPortionOrigin` in `utils/visuals/portionTransition.ts`, age-limited and read non-destructively so a stale rect can never leak into a modal opened another way) and `hooks/usePortionCardFlight.ts` flies a **clone** of the modal's card from there into its slot (and back on close, skipped for "Log & exit" because the list it would return to is closing too). A clone in a fixed layer — not the card — because the sheet is `overflow-y-auto` and would clip a card entering from outside it; only `transform` + `box-shadow` animate (Web Animations API, no React state), and layout effects hide the real card before first paint. The sheet opts into `modal-content-fade` (fade-only) so the card's resting rect is final when measured, and everything under the card rises in staggered via `.portion-enter`. The flight is **search results only** (local + online): the Favourites card is a different design and would visibly distort. Reduced motion, a missing Web Animations API, or no recorded origin (editing a logged entry) all simply show the card.
  - **Card anatomy, actions & chrome:** the top card deliberately matches the result card (`rounded-xl border bg-surface-highlight p-3`) and shows **no micronutrients**; they live in the "For Ng" card via the shared `common/MicroStat.tsx` (same component as the Tracker row, `null` = `-`). Actions follow the AI Chat card's hierarchy: one full-width primary (`Log entry` / `Save entry`), two tinted secondaries when logging (`Log & exit`, `Save & favourite`/`Favourited`), and **no close button on purpose** — the sheet closes by tapping outside it (plus Escape / Android back via `ModalShell`); do not add a Cancel row or an X back. Editing offers only the primary `Save entry` (no `Save & exit`, `Log & exit`, or favourite secondaries); the `Save & exit` action was removed as redundant. Keep the item card the sheet's **first child** (shared element + `.portion-enter` stagger). The scroll wheels are the **original design** (overlay fades + two blue lines) and were deliberately left unchanged.
  - **Weight units & TEF bar:** the unit list always offers Grams and Ounces beside the custom portions; `units.food` picks the default. The ounce wheel is whole + tenth (0.1–35.3 oz, the same 1000 g cap), a new ounce log opens at 4 oz, and an edit whose wheel was not moved keeps the exact stored grams. The `TEF Burn` bar lives inside the "For Ng" card, under the micronutrient row, and only renders when Smart TEF *and* "TEF burn in food modals" are on (Settings -> Metabolic Adjustments).
- **Add Custom Food modal (`forms/AddCustomFoodModal.tsx`, the Search "Add" action).** It mirrors the Manual Entry form: every numeric value (calories, macros, micros and the optional custom-portion grams) is a picker **button** that opens `NumericValuePickerModal`, never a free-text numeric input. The field config + value helpers are canonical in `utils/food/nutrientPicker.ts` (`NUTRIENT_PICKER_FIELDS`, `PORTION_GRAMS_PICKER_FIELD`, `normalizePickerValue`, `formatPickerValueForState`, `formatPickerDisplayValue`) and are shared with the Manual Entry pickers in the orchestrator — do not fork per-form copies. Actions follow the same hierarchy as Manual Entry: primary **Save food** (save + close, returns to search), plus **Cancel** and **Save & log**. Save & log persists the food exactly like Save, then asks the orchestrator to open the portion picker for the new food (`handleAddCustomFood(customFood, { log: true })`), so logging always runs through the canonical portion flow (custom portions included) instead of inventing a gram default. A **`HelpCircle` button** at the top right of the header (both modes, create and edit) opens `info/AddCustomFoodInfoModal`, a read-only child sheet explaining Food, Recipe, portions and saving - keep its copy in step with the form's rules.
- **Ounce users** enter a custom food as **"Nutrition per [N oz]"** (default 1 oz; set it to the label serving) on tenth-step wheels; save converts to `per100g` (3 decimals), and a field the user did not touch keeps its original per-100g value. kJ users get `EnergyPickerModal` for energy.
- **Recipes (a food built from existing foods) — see `docs/agents/recipes.md`.** The same modal carries a **`Food | Recipe` segmented switch** under its title; Recipe mode swaps only the "Nutrition per 100g" block for `forms/RecipeIngredientsSection.tsx`. Name, category chips, custom portions and the Save / Cancel / Save & log footer are shared, and Food mode's DOM is unchanged (its spec pins "exactly two textboxes").

- **Open-time loading is a single skeleton, never a partial list.** On open, `hasLocalSearchCompleted` is `false` until the first local search of that open finishes; while it is false the results panel receives an **empty list + the skeleton** (`showLocalSkeleton` / `isFirstLocalLoad`), and the header reads "Searching local foods...". Rendering the merged cached/custom foods first, then covering them with a skeleton, then swapping in the database page - while the old rows were still playing their `AnimatePresence` exit - was the open-time flicker (and the list re-sorted under the user's eyes). The first search is deferred `FIRST_LOCAL_SEARCH_DELAY_MS` (220ms) so the sheet's slide-in is not competing with the list's heavy first mount and the synchronous sql.js query; every later search starts **synchronously** (deferring it even one macrotask flashes "No foods found"). After the first load (in **both** local and online modes) a re-search keeps showing the current rows subtly dimmed with the slim `.search-progress-bar` (`isRefreshingResults`), falling back to the full shimmer skeleton only when there is nothing to show (`showLocalSkeleton` / `showOnlineSkeleton`). Skeleton rows use the GPU-composited `.skeleton-shimmer` sweep (disabled cleanly under `data-motion='reduced'|'off'`) with varied widths, tag pills, and 4 macro column placeholders mirroring real cards at every Text size and Density; `SkeletonResultRows` is exported for inline bottom load-more skeletons. Browse-tab switches (`Local` / `Online` / `Favorites`) reset state synchronously in `switchBrowseTab` and use enter-only CSS transitions (`.food-browse-enter-left` / `.food-browse-enter-right` / `.food-state-fade`, never nested `AnimatePresence mode="wait"` or per-card `transition-all` fighting Motion transforms) so rapid switching never leaves blank gaps or double-fades; `content-visibility: auto` (`RESULT_CARD_STYLE`) applies only below the first 12 visible rows so the visible screen paints immediately mid-slide. The flag lives in state *and* a ref (the ref lets the search effect read it without re-running - and re-searching - when it flips) and is reset in the `isClosing` cleanup.
- Local and online result rendering in `FoodSearchModal` use **progressive batches + automatic infinite scroll** (`useInfiniteScrollSentinel` in `src/hooks/useInfiniteScrollSentinel.ts`, `IntersectionObserver` with a passive scroll fallback so older WebViews and unstubbed jsdom tests work safely):
  - Local batch size: `120` (reveals in-memory rows before fetching the next `LOCAL_DB_QUERY_PAGE_SIZE = 500` SQLite page).
  - Online batch size: `80` (pages server-side at `ONLINE_SEARCH_PAGE_SIZE = 50`, the RPC cap, without clamping `visibleResultCount` down to the pre-fetch length so newly appended page rows appear immediately).
  - While loading the next page, 3 inline `SkeletonResultRows` render at the bottom; append failures populate `loadMoreError` (separate from the top-of-list search error banner) and pause auto-triggering behind a compact inline `Retry` row.
  - `RecipeIngredientPickerModal` shares `FoodSearchResultsPanel` (so it inherits the shimmer skeleton) while keeping its `useFoodBrowser` `Show more` button.
- **Online mode** stays debounced (`DEBOUNCE_DELAY = 500ms`), enforces a minimum query length (`2` chars), and guards responses with `onlineSearchRequestIdRef` so stale results never overwrite newer ones; the paging cursor resets on query/mode changes.
- Filter/result header intentionally shows **current loaded count only** in search mode (e.g. `240 foods found`) and updates as more rows are loaded.
- Online mode remains debounced (`DEBOUNCE_DELAY = 500ms`) and enforces a minimum query length (`2` chars).
- Long-press pinning is owned by `FoodSearchModal` UI interaction (`LONG_PRESS_DURATION = 650ms`) and persists through store `togglePinnedFood`. A **one-time pin helper** ("Hold a food to pin it to the top") toasts over the bottom of the results the first time real rows are on screen in search view (`canShowPinHint`: not the open-time skeleton, not favourites/chat), gated by the persisted `userData.hasSeenPinHint` flag (`markPinHintSeen()`). Same contract as the Tracker macro helper: local render-phase latch (`hasPinHintShown`), flag written as soon as it shows, faded after `PIN_HINT_DURATION_MS` (5 s) or by the first successful long-press pin, pointer-transparent.
- Local search pin hydration is data-layer-backed: pinned IDs are fetched by ID even when they fall outside the top limited query window.
- Food tag rendering is now centralized via `components/EnergyMap/common/FoodTagBadges.tsx`.
- Food source/type resolution is centralized in `utils/foodTags.ts`.
- Food display naming is centralized in `utils/foodPresentation.ts` (`formatFoodDisplayName`).
- Brand presentation rule: display brand in name as **`Brand - Food name`**; avoid separate brand tag chips in food list cards.

### Food Search Recents

- Entry point: the **Recents** button in the action row, right after the Search pill (`viewMode === 'recents'`). It is deliberately **not** a segment of the Local | Online | Favorites switch, and that switch is hidden inside the view (Search returns). It can also be the default view (`foodSearchDefaultEntry: 'recents'`; the value is listed in `FOOD_SEARCH_DEFAULT_ENTRY_OPTIONS`, `FoodSearchModal` and `storage.ts`).
- **Derived, nothing persisted** (`utils/food/recentFoods.ts`, covered by `tests/utils/recentFoods.test.ts`): `buildRecentFoods(nutritionData)` walks every logged entry (local, online, barcode, AI, custom, recipe, manual) into one row per food, newest first by the entry's `timestamp` (falling back to its date key, so a backfilled meal sorts by when it was logged and is labelled with the day eaten). Same food = same `foodId`, except per-log ids (`ai_…`, `manual_…`) and missing ids, which match on brand + name. The search box matches every word against brand + name across **all** recent foods; at most `RECENT_FOODS_LIMIT` (50) rows show. The list is computed only while `FoodSearchRecentsPanel` is mounted.
- Rows show the **logged** numbers and last log (`170g · Lunch · Today`). Entries don't record every source flag, so `toRecentDisplayFood` recovers it from the food id for `FoodTagBadges`.
- **Tapping never logs.** The orchestrator's `handleSelectRecentFood` opens the portion modal on the last grams using `resolveFoodForRelog` (`utils/food/loggedEntry.ts`): live recipe → saved custom food → local catalog → `cachedFoods` → rebuilt from the entry. A rebuilt food carries `entryMetadata` (source, subcategory, AI lookup fields) that the add path spreads under the new entry, so an AI food keeps its tag. An entry **without grams** opens Manual Entry in add mode, prefilled; it keeps `foodId` / brand / category / source only while its name is unchanged (`pickManualRelogIdentity`).
- Editing a logged entry does **not** use this resolver (`handleEditFoodEntry` is unchanged).
- Known limit: the gram wheel stops at 1000 g, so a larger past entry opens clamped.

### FoodSearchModal Search Data Flow

```
Local mode:
FoodSearchModal
  -> searchFoodsLocal(...) in services/foodSearch.ts
    -> searchFoods(..., limit, offset) in services/foodCatalog.ts (SQLite/sql.js)
    -> getFoodsByIds(...) for first-page pinned hydration
  -> merge local rows + cached rows + custom foods
  -> client-side category/subcategory/sort filters
  -> pinned-first ordering + progressive rendering
  -> load-more can request additional SQLite pages via offset

Online mode:
FoodSearchModal
  -> debounced searchFoodsOnline(...) in services/foodSearch.ts
    -> services/foodCloud.ts
  -> preview rows + cache-on-select flow

AI chat mode (RAG enabled by default; opt-out via VITE_AI_CHAT_RAG_ENABLED=false):
FoodSearchModal (chat state machine, stage pill, abort controller, entry rendering)
  -> runRagChatPipeline(...) in services/ragChatPipeline.ts   # decoupled orchestration; unit-testable with stubbed OpenRouter modules
    stage: extraction     -> sendOpenRouterExtraction(...) in services/openrouter.ts (mode='extraction')
                              -> normalize extracted entry names via formatAiFoodEntryName(...) in utils/food/aiEntryNormalization.ts
                                 (Title Case + recovery of dropped count/size qualifiers from userMessage/assumptions, before lookup-key generation)
                              -> retry short-circuit with constrained prompt when extraction idles (clarification/error/no entries)
                              -> grounded single-entry fallback via fetchMacrosWithGrounding (mode='grounding_lookup') for low-confidence extraction:
                                 the query prefers the clarification payload's top-level lookupTerms (whole-word food terms) over the raw user text,
                                 and the entry preserves the grounding model's inferred portion (portionGrams, default 100g) instead of pinning 100g
                              -> fail-closed: legacy single-call path (sendOpenRouterMessage, mode='processing') when disabled or extraction is unavailable
                                 (also normalizes names, runs resolveAiFoodEntry against lookupContext, and resyncs single-entry prose if verification changes macros)
    stage: retrieval      -> resolveFoodLookupContext(...) in services/foodLookupContext.ts
                              -> local lookup (foodCatalog), online catalog lookup (services/foodCloud.ts), deferred grounding batch (fetchMacrosWithGrounding, mode='grounding_lookup')
                              -> lookup terms strip leading/parenthetical quantities and expand regional spelling variants (omelette -> omelet, etc.) via utils/food/aiEntryNormalization.ts
                              -> scoring deduplicates cross-term hits, penalizes real branded / confectionery rows on generic queries, relieves neutral USDA qualifiers, blends broadened fallback terms, and rejects physically impossible per-100g rows (checkPer100gPlausibility)
                              -> per-term local + cloud searches run in PARALLEL (terms capped at 6) — never reintroduce a serial per-term await loop
                              -> deferred grounding requests are CHUNKED into waves of RAG_GROUNDING_BATCH_MAX_NAMES (10) batch calls — the batch LLM call
                                 caps at 10 names, so more than 10 deferred entries would otherwise silently fail past the first wave
                              -> source-preference weights are hoisted once per unique entry category (promise-cached Map), not read per entry
    stage: verification   -> resolveAiFoodEntry(...) per entry in services/foodSearch.ts (deterministic verified entries + checkEntryNutritionIntegrity Atwater check)
    stage: presentation   -> skipped for single-entry/simple results (shouldSkipPresentationPass -> buildVerifiedResultFromEntries;
                               resyncs prose via buildVerifiedSummaryText whenever DB verification materially changes calories/macros)
                              -> sendOpenRouterPresentation(...) in services/openrouter.ts (mode='presentation', [SYSTEM_DATA])
                              -> mergePresentationEntriesWithVerified(...) in utils/food/aiPresentationMerge.ts
                                -> Title Case + preservation of verified parenthetical portion qualifiers
                                -> sparse/misaligned guardrails
                                -> significant name rewrite suppression
                                -> macro-calorie integrity validation + verified fallback on mismatch
  -> pipeline returns { result, lookupContext, schemaVersion, extractionSchemaVersion, presentationSkipped, mode }
  -> final lookup-context reconciliation for any branch that produced entries without pre-resolved context
  -> assistant entries hydrated via mergeEntriesWithLookupContext(messagesId-keyed stable keys)
  -> entry cards finalized via buildFinalizedEntryCardState(...) in utils/food/aiFinalizedEntryState.ts, rendered by FoodSearchEntryCard.tsx
     (verificationFallbackUsed resolves to AI estimate, never Verified match)
  -> provenance-first rendering in FoodSearchChatPanel (Verified Database / Reused / Web Estimate / AI Estimate)
  -> reason-coded trace diagnostics + recovery hints (canonical registry services/foodLookupReasons.ts; re-exported by services/foodLookupContext.ts)
  -> telemetry: services/ragTelemetry.ts (stage latency, extraction outcome, lookup stats, presentation name drift, presentation issues,
     per-stage token usage from raw.usage) — hydration loads ONLY the two telemetry docs via loadHistoryDocumentsByIds (never
     loadAllHistoryDocuments, which deserializes the whole history DB), and persistence is debounced (one trailing Dexie flush per
     1.5s window), not a write per event. All pipeline record.* calls are fire-and-forget (fireAndForgetTelemetry) — never re-await
     one between stages. Chat history is capped at CHAT_REQUEST_HISTORY_MESSAGE_LIMIT (12, matching what the low-level client
     actually sends) and NEVER replays historical image attachments (a re-encoded 5MB photo would blow the proxy's 500KB payload
     cap on every follow-up message).
```

## Invariants & Pitfalls

- **A favourite's portion text comes from `formatFavouritePortion()`** (`utils/food/foodPresentation.ts`): the saved `portionInfo.portionName`, else the label found by `portionId` in the favourite's own `portions` (favourites saved before December 2026 have no name), else grams. A `FoodPortion` has a `label`, never a `name`.
- **A favourite may have no weight** (manual foods, AI estimates without grams): it has no `per100g`, so its card logs the saved values after a confirm instead of opening the portion wheel, which would scale it to zero. A saved favourite keeps all four micro nutrients (`null` = untracked).
- **Food favourites surface is unified:** Use `FoodSearchModal` favourites mode for favourites UX. Do not recreate a standalone `FoodFavouritesModal` surface.
- **Food tags are centralized:** Reuse `FoodTagBadges` + `foodTags` helpers; do not add per-modal ad-hoc tag/source logic.
- **Brand display in food cards is name-first:** Use `formatFoodDisplayName` and avoid rendering brand as a separate chip in food list cards.
- **Pinned local foods must remain hydratable outside top-N result windows:** local search currently fetches pinned IDs via `getFoodsByIds(...)` on the first local page and merges them before UI filtering; do not regress to top-limited-only result sources.
- **Local search ranking is relevance-aware for name sorting:** exact/prefix/word-boundary name matches should outrank generic contains matches (e.g., plain `honey` should not be buried under unrelated composites).
- **Large food lists are progressively rendered in `FoodSearchModal`:** preserve `visibleResultCount` batching plus offset-based local pagination, and keep the count copy in "loaded count" style (`x foods found`) to avoid heavy first paint on large catalog datasets (9,644 rows in the bundled SQLite catalog, no `brand` column).
- **Lookup diagnostics require reason codes:** keep `errorReasonsBySource` populated for all lookup/error paths so chat trace can show stable reason labels and suggested fixes.
- **Keep lookup reason/hint helpers canonical:** use `getLookupErrorReasonMessage(...)` and `getLookupErrorRecoveryHint(...)` from `services/foodLookupContext.ts`; avoid ad-hoc per-component strings.
- **Chat-mode cache lifecycle is scoped:** `FoodSearchModal` resets AI lookup session cache when leaving chat view and on modal close/unmount. Keep this behavior to prevent stale cross-conversation carryover.
- **Avoid callback TDZ regressions in orchestrator components:** in `FoodSearchModal`, callbacks referenced by other hooks/callbacks (e.g., `updateMessageById`) must be declared before first usage to avoid runtime `Cannot access ... before initialization` errors.
- **The portion-card flight is clone-based and opt-in:** keep it on `usePortionCardFlight` + `utils/visuals/portionTransition.ts`; do not animate the real card (the sheet's `overflow` clips it), do not add state to it, and do not extend it to cards whose design differs from the modal's top card (Favourites). A modal that measures a child's resting position must use `modal-content-fade` — the default entrance translates/scales the whole sheet while it plays.
- **Lookup matching stems plurals on both sides:** `tokenize` in `services/foodSearch.ts` applies `stemPluralToken` to query AND food tokens ("eggs" matches catalog "Egg"), and `BRAND_INTENT_TOKEN_HINTS` is stored pre-stemmed. Any new token-based comparison or cache key must go through `tokenize` — raw token equality on unstemmed strings regresses recall at the exact decision point that gates local-accept vs cloud/grounding escalation.
- **A logged entry is what the user saw — tags and numbers survive log and edit:** an AI chat entry is logged with exactly the card's numbers (`buildAiEntryNutrition`, `utils/food/loggedEntry.ts`); database substitution happens once, in `resolveAiFoodEntry`, never again at log time (a second pass logged different macros than the card in the legacy / grounded-fallback paths). Editing an entry whose food can't be looked up goes through `buildFallbackFoodFromEntry`, which keeps the entry's own `category` / `foodId` / `brand` and never invents a category (it used to hard-code `supplements`). Logging paths carry `category` onto the entry, and saving an edit spreads the previous entry first so metadata is not dropped. Covered by `tests/utils/loggedEntry.test.ts`.
- **Food entry ids are settled by the store, never trusted from the caller:** delete and edit match by id, and the logging surfaces number entries from counters that restart on every mount (that once gave a whole meal `id: 1`, so deleting one food removed them all). Every new entry goes through `addFoodEntry`, which resolves the id against the whole day; any other writer of `nutritionData` must do the same (`utils/food/entryIds.ts`). Keep the load repair deterministic. Covered by `tests/utils/entryIds.test.ts`, the id block in `useEnergyMapStore.spec.ts` and `tests/utils/storage.test.ts`.
- **Recents is a view of the log, not a list of its own:** do not persist it, do not log from a row tap, and re-log through `resolveFoodForRelog` so live portions and an entry's own metadata both survive.

## Related Modules

- `src/components/EnergyMap/common/MicroStat.tsx` — One micronutrient readout (`Fiber: 5.3g`; `null` = untracked) shared by Tracker + Food Portion modal
- `src/constants/meal/mealTypes.ts` — `MEAL_TYPE_ORDER` + meal type helpers
- `src/constants/nutrients/nutrients.ts` — Canonical micro nutrients (`fiber`/`sodium`/`saturatedFats`/`sugars`): units, clamps, source-scoped soft invariants, OFF sodium conversion, totals/coverage helpers
