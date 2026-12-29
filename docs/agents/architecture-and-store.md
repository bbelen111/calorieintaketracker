# Architecture & Zustand Store

> **See also:** `docs/agents/storage-and-schemas.md`, `docs/agents/calculations.md`, `docs/agents/screens-and-cards.md`, `docs/agents/modals.md`

## Architecture: Store + Orchestrator Pattern

### The Big Picture

```
main.tsx
  └─ App.tsx (theme + backdrop management, store hydration gate)
      └─ EnergyMapCalculator.tsx (THE orchestrator)
            ├─ 5-screen carousel (useSwipeableScreens)
            │   ├─ LogbookScreen
            │   ├─ TrackerScreen
            │   ├─ HomeScreen
            │   ├─ ActivityScreen (persistent top Activity bar + in-tab StepsHubScreen / WorkoutHubScreen / CardioHubScreen)
            │   └─ InsightsScreen
            ├─ PhaseDetailScreen (drill-down, not in carousel)
                └─ top-level `useAnimatedModal` instances → `modals/` (`fullscreen/`, `pickers/`, `info/`, `forms/`, `lists/`, `common/`, plus section modules, calendar helpers, and `fullscreen/panels/`)
                 └─ child-level modal instances inside modal/common/screen components
```

### TypeScript Boundary

Everything is strict TypeScript, including the specs, the endpoints in `api/`, the commands in `scripts/` and the Vite configs. Only `eslint.config.js`, `eslint.ci.config.js` and `postcss.config.js` stay JavaScript, because their tools load them that way. `tests/scripts/remainingJavaScript.test.ts` fails on any JavaScript file in `src`, `tests`, `api` or `scripts`.

- **Four projects, one base:** the root `tsconfig.json` covers `src`; `tests/`, `api/` and `scripts/` (which also covers the Vite configs) extend it with Node's types. `api` and `scripts` leave out the browser types, so `window` is an error there.
- **Vercel compiles `api/` with `api/tsconfig.json`.** Keep `rewriteRelativeImportExtensions` on: without it the deployed code still imports `./foodRows.ts`, which does not exist there, and `/api/foods`, `/api/usda` and both push endpoints crash on load while every local check passes. `tests/api/vercelCompile.test.ts` guards it.

- **Shared types live in `src/types/`**: `userData.ts` (`UserData`), `snapshots.ts`, `sessions.ts`, `phases.ts`, `food.ts`, `ai.ts` (AI chat replies, parsed food entries and food lookup results), `measurements.ts`, `store.ts` (the store's actions), `ui.ts` (modal controls, the confirm dialog) and `primitives.ts`. `sqljs.d.ts` declares the part of `sql.js` the app and `scripts/food-db` use, because the package ships no types.
- **Balance signs are types.** `DeficitKcal` is positive = deficit (snapshots, `goalTarget`, rolling balance); `SurplusKcal` is positive = surplus (`resolveGoalCalorieDelta`, `phaseGoalCalorieDelta`). Mixing them is a type error. Where the sign is actually decided or flipped, use `toDeficitKcal`, `toSurplusKcal` or `surplusToDeficit` (`utils/calculations/energySign.ts`).
- **`DateKey` is a type too.** Get one from `utils/data/dateKeys.ts` or a normalizer (`normalizeDateKey`, `isDateKey`); a raw string, including `toISOString().split('T')[0]`, is rejected.
- **Unvalidated input is `Untrusted<T>`** (`primitives.ts`): imported files, stored documents and form drafts. Sanitizers take it and return the clean type.
- **Check values, do not assert them.** ESLint rejects `!` outside tests. Before writing `as`, fix the type at its source or narrow it: `isRecord`, `keysOf`, `entriesOf`, `recordOf` and `cloneJson` (`utils/data/typedObject.ts`), `isGoalKey` / `getGoalMeta` for goals, `isEventInside` / `blurActiveElement` (`utils/visuals/domEvents.ts`) for events and focus. The casts that remain sit inside such helpers, or where stored or plugin data enters.
- **`types/globals.d.ts` tightens built-ins for `src` and the tests only:** `JSON.parse`, `response.json()` and a `.catch()` reason are `unknown`; `includes`, `Set.has`, `Object.hasOwn`, `Number.isFinite` and `filter(Boolean)` narrow. Read a caught error with `getErrorMessage` (`utils/formatting/errorMessage.ts`). `api/` and `scripts/` do not see that file; the endpoints share `api/_values.ts`.
- **Types must erase.** Node runs these files by stripping types, so no enums, namespaces or parameter properties (`erasableSyntaxOnly`), and types come in through `import type` (`verbatimModuleSyntax`).
- **`services/pushRegistration.ts` is edited by path** by `scripts/release/bump-version.ts`; update the script if you move it.

### Data Flow

```
User action → Store action (updateUserData) → deriveState() recalculates (with cached hot-path helpers)
  → Zustand re-renders subscribers → subscribeWithSelector detects userData change
  → Debounced save (1s) → saveEnergyMapData() splits into profile/history
  → Profile save: Capacitor Preferences.set(profile) only when profile payload changed
  → History save: Dexie write of changed history documents only
  → On Dexie history write failure, app warns and keeps profile save semantics intact
```

### Key Architectural Decisions

1. **Single orchestrator file (`EnergyMapCalculator.tsx`)** owns modal lifecycle/mounting, screen navigation, and composition of extracted domain hooks (`useDatedMetricEntry`, `useTrackerCrossfade`, `useCardioSessionController`, `useTrainingSessionController`, `useFoodNutrientPicker`, `useManualFoodEntry`, `useFoodLoggingFlow`, `usePhaseCreationController`, `usePhaseDailyLogController`, `useRestingHeartRateEntry`, `useLiveHeartRateFlow`, `useCalorieTargetAndBreakdown`, `useProfilePickersController`), high-cohesion modal layers (`modals/layers/InfoModalsLayer.tsx`, `modals/layers/PhaseModalsLayer.tsx`), and pure draft/sanitization helpers (`utils/sessions/`, `utils/phases/`, `utils/measurements/datedMetricEntry.ts`). New modals are instantiated here; keep the single-orchestrator architecture rather than splitting JSX/screens arbitrarily.

2. **Derived state pattern:** The Zustand store's `deriveState()` owns canonical fields (`bmr`, `trainingCalories`, `totalCardioBurn`, sorted entries, resolved types). Hot-path caching is intentional (resolved type maps, sorted arrays, normalized phase state, phase view projection) and `updateUserData` short-circuits no-op mutations. Never duplicate these calculations — consume them from the store.

  - **Vite 8 / Rolldown chunking:** `build.rollupOptions.output.manualChunks` must be a function. The older object-map form throws `manualChunks is not a function` and prevents `dist/index.html` from being emitted, which breaks Capacitor sync.
  - **`services/openrouter.ts` imports only `@capacitor/core` and `ragBudget.ts`.** Its manual chunk absorbs its imports, so one app import makes the whole chunk boot-critical (pinned by `tests/utils/openrouter.test.ts`).
  - **Boot-critical chunking rules (`vite.config.ts`):** `@capacitor/barcode-scanner`, `@capacitor-community/*`, `@capacitor/local-notifications`, and `@capacitor/push-notifications` are deliberately excluded from the shared `chunk-capacitor` chunk, and `html5-qrcode` gets its own manual chunk. The scanner's *web* fallback bundles html5-qrcode (~350 kB min) which never runs on native; lumping it into the capacitor chunk (eagerly loaded at launch via the static `@capacitor/keyboard` import in `main.tsx` and `modulepreload`ed from `dist/index.html`) used to cost ~28% of cold-start JS. Both the scanner's async `web.js` and the html5-qrcode engine must stay lazy (fetched only when a web-platform scan initialises), and the notification / BLE plugins must stay dynamically imported. Do not revert these rules; when touching chunking, verify the `modulepreload` list in `dist/index.html`.

3. **Store initialization is async.** `setupEnergyMapStore()` is called once from `EnergyMapCalculator`, which gates rendering on `isLoaded === true` to prevent flash of default data.

4. **`main.tsx` bootstraps** by preventing pinch-to-zoom gestures (gesturestart/change/end + Ctrl+wheel), configuring Capacitor keyboard settings, and rendering `<App />` — no providers, no router.

5. **Phase domain is `phaseLogV2`-native in the store.** Legacy `phases`/`activePhaseId` are derived projections for UI compatibility and are no longer persisted or mutated directly.

6. **Daily snapshots are derived and date-keyed.** `userData.dailySnapshots` is an auto-maintained history cache (`YYYY-MM-DD` keys), generated from canonical datasets (`nutritionData`, step/training/cardio sessions, and `calculateCalorieBreakdown`) via store action `upsertDailySnapshot(dateKey, options?)`.

7. **Goal state for duration-sensitive logic is profile-canonical.** `selectedGoal` and `goalChangedAt` live in persisted `userData` (profile scope), and any “days in goal” logic should derive from these values (e.g., `goalDurationDays` from the store). Do not rely on local component state or snapshots as the sole source of current goal status.

8. **Modal rendering is now intentionally lazy for heavy surfaces.** In `EnergyMapCalculator`, high-cost fullscreen and selected high-traffic modal components are loaded with `lazyModal(...)` and mounted conditionally (`isOpen || isClosing`) inside `Suspense` boundaries. This includes the shared `CalendarModal` (~40 kB built chunk, serving both Tracker and Daily Ledger modes), `FoodPortionModal` and `MacroPickerModal`, which stay out of the boot-critical bundle. Preserve this pattern for bundle health and animation-safe close behavior.

9. **Phase creation now supports dual modes with lock-aware goal behavior.** `PhaseCreationModal` supports `creationMode: 'goal' | 'target'`. In `target` mode, end date is required and at least one target metric (`targetWeight` or `targetBodyFat`) must be provided. The store derives a smart daily energy delta from `phaseTargetPlanning` and can temporarily lock goal changes while an active phase owns the phase delta (`isGoalLockedByActivePhase`). **While a phase is active its goal type IS `selectedGoal`** (`syncSelectedGoalToActivePhase` inside `normalizePhaseStateForUserData`, so every action, hydration and import enforces it; `goalChangedAt` restamps on a real change; ending the phase keeps its goal and lifts the lock). A target phase's goal is never a stored label: phase normalization re-derives it from its plan (`resolveGoalForDailyDelta(smartCaloriePlan.requiredDailyDeltaCalories)`), so a +692 kcal/day plan is an Aggressive Bulk. Before this, a bulk phase started from Maintenance read "Maintenance · +692 kcal surplus" on Home and recorded maintenance into snapshots and Staged AT, and a goal-mode phase never applied its goal at all.
9b. **Goal sizes have one definition: `constants/goals/goalDefinitions.ts`.**
   - Each goal's calorie change (±300 / ±500) and weekly weight-rate band (moderate 0.25–0.45 kg/wk, aggressive 0.45–1.0, maintenance ±0.1) live together, and an aggressive goal starts at its own delta (500 kcal/day ≈ 0.45 kg/wk at `KCAL_PER_KG_BODYWEIGHT` 7,700), so following a goal is always "On track" by its own verdict. `resolveGoalCalorieDelta`, `isGoalKey`, `calculateGoalAlignment` (weight), `getGoalAlignmentText` / `getGoalWeeklyTarget` (weight), and `resolveGoalForDailyDelta` (target phases, templates: <100 kcal maintenance, 100–499 moderate, ≥500 aggressive) all read it.
   - **Body-fat bands (%/wk; no calorie equivalent):** moderate 0.08–0.15, aggressive 0.15–0.3, maintenance ±0.1 — the bands the Body Fat trend sheet always documented. The verdict text and "Goal:" label used to reuse the weight numbers (0.25–0.5 %/wk, copied when the body-fat tracker was cloned from the weight one), so a body-fat trend's colour and its words disagreed. Read bands through `getGoalRateBand(goal, metricType)` and write them with `getGoalWeeklyTarget` (chips) / `getGoalRateRangeText` (Weight / Body Fat trend info sheets); a trend is "flat" only below `getGoalDirectionThreshold(metricType)` (weight 0.1 kg/wk, body fat 0.08 %/wk: the slowest band's floor), so a rate inside a goal's own band is never "the wrong way". Never re-declare a goal-key set, a calorie map, or a rate band elsewhere. `goals.ts` (labels, colours, icons, `desc`) is UI only.
   - **Trend label thresholds:** `Stable` / `Gradual` / `Moderate` / `Aggressive` / `Severe` … in `weight.ts` / `bodyFat.ts` (and the trend info sheets' "Trend Classifications") derive their edges from the same table through `getTrendLabelThresholds(metricType)`: Stable below the flat zone, Gradual through the moderate band, then 80 % / 120 % of the aggressive band's top, rounded to two decimals — weight 0.1 / 0.45 / 0.8 / 1.2 kg/wk (unchanged), body fat 0.08 / 0.15 / 0.24 / 0.36 %/wk (they used to reuse the weight numbers, so a Lean Bulk's +0.09 %/wk read "Stable").
   - **Covered by:** `tests/constants/goalDefinitions.test.ts` (incl. every target template's `goalType` matching its own plan, and the trend labels), `src/utils/visuals/trackerHelpers.spec.ts` (colour vs words for body fat), and `modals/info/TrendInfoModals.spec.tsx` (the sheets print the table's numbers).
10. **Goal-mode prediction UX is always visible.** In `PhaseCreationModal` goal mode, keep the bottom prediction card rendered even when insufficient inputs exist; show placeholder guidance until projection inputs are complete.
11. **Goal-mode percentage projection is weight-relative, not body-fat change.** `estimateGoalModeProjection(...)` returns `predictedWeightDeltaPercent` (bodyweight-relative delta) and keeps deprecated `predictedBodyFatDeltaPercent` as a compatibility alias only.
12. **The swipe shell is a coordinated, looping design system:** all five screens render exactly once and each is positioned by its own wrapped transform (canonical math in `utils/visuals/carouselLoop.ts`), so the carousel loops in both directions (by default; the user can turn the loop off and re-order the screens) with no cloned slides, ghost cells or normalization timers; a full-bleed carousel viewport + 16px edge peek with alpha-faded neighbour slides, a floating glass bottom tab bar (`ScreenTabs`), and a header zone (`AppHeader`) with greeting + per-screen glanceable stats + drag-linked swipe dots. The greeting is `text-2xl` and the gear/bell circles use `p-2.5` around 22px icons (enlarged December 2026); their geometry is still padding-derived, never a fixed square. **Motion ownership:** drag frames are imperative `translateX` writes (rAF-throttled, no React re-render), while settles are a CSS transition (`SLIDE_SETTLE_TRANSITION`) written onto the slides so they run on the compositor thread — never a JS/rAF settle, which is exposed to every main-thread stall and visibly stutters on high-refresh screens. The drag-linked markers (tab-bar circle, header dot) are **ring** affordances — `RING_COPY_OFFSETS` copies of one element, one track apart, all driven by the same live position — so a seam crossing glides one copy off the end of the track while the next re-enters the other end; and the peek fades are permanent per-slide masks whose *strength* the shell writes (a mask cannot be transitioned as a class, so toggling fades popped). All peek/peek-fade/bar/dot geometry constants are inline **px** (the app root font is rem-based: 13.5px mobile / 17px desktop) and have hard sync points — see `docs/agents/carousel-and-navigation.md`.

---

## Zustand Store (`store/useEnergyMapStore.ts`)

### Subscription Patterns ⚠️

```jsx
// ✅ CORRECT — selective subscription with shallow comparison (prevents unnecessary re-renders)
const { bmr, trainingCalories, userData } = useEnergyMapStore(
  (state) => ({ bmr: state.bmr, trainingCalories: state.trainingCalories, userData: state.userData }),
  shallow
);

// ✅ CORRECT — single value selector (no shallow needed)
const isLoaded = useEnergyMapStore((state) => state.isLoaded);

// ❌ AVOID — spreading entire state (re-renders on every store change)
const store = useEnergyMapStore((state) => ({ ...state }));
```

### Store Actions

All mutations go through `updateUserData(set, get, updater)` which:
1. Applies the updater function to `state.userData`
2. Calls `deriveState(nextUserData)` to recompute all derived values
3. Calls `set()` with both the new `userData` and derived fields

**`deriveState` hot-path caching:** the date-scoped session burns (`trainingCalories`, `totalCardioBurn`) are WeakMap-cached per `(sessionsRef, typesRef, dateKey|weight|age|height|gender)` via `getCachedDateBurn` — the sessions arrays are replaced immutably by `updateUserData` (the same contract the persistence diff relies on), so a profile-only write like a theme or fontScale toggle no longer re-scans/re-prices every session. Type resolution, entry sorting, phase normalization and the phase view keep their own WeakMap caches. Do not remove or bypass these caches; if you add a profile field the burn formulas read, extend `todayBurnProfileKey`.

**Adding a new store action:**
```javascript
myNewAction: (param) => {
  updateUserData(set, get, (prev) => ({
    ...prev,
    myField: transformedValue,
  }));
},
```

**Daily NEAT override action:** `setDailyNeatOverride(dateKey, overrideOrNull)` upserts one date's override (normalizes the date, clamps the multiplier with `clampCustomActivityMultiplier()` to 0.1–1.0, coerces `presetKey`/`label` to strings or `null`, stamps `updatedAt`), or deletes the date's record when `overrideOrNull == null`. After a change it calls `upsertDailySnapshot(normalizedDate)` so TDEE / snapshots / rolling balance update immediately. Uses `updateUserData` (short-circuits on no-op) exactly like other actions.

### Persistence Setup

`setupEnergyMapStore()` (called once) does two things:
1. Calls `initialize()` to load profile from Preferences + history from Dexie
2. Subscribes to `userData` changes with a 1-second debounced save (`SAVE_DEBOUNCE_MS = 1000`)

**Critical:** Do not remove the debounce — saving 2MB+ JSON on every keystroke freezes the UI.

**Also critical:** The debounced callback is async and must retain try/catch handling to avoid unhandled save failures.

**Startup note:** `loadEnergyMapData()` intentionally reads `energyMapData_profile` and `energyMapLastSelectedCardioType` in parallel via `Promise.all(...)` before merging Dexie history.

### Daily Snapshot Lifecycle

- Snapshot source-of-truth is **derived**, never authored manually.
- Store action: `upsertDailySnapshot(dateKey, options?)`.
- Snapshot includes denormalized goal metadata (`goalAtSnapshot`) for historical charts/debugging; this is analytic context, not canonical goal state.
- **`goalTarget` is the per-day target record** (`-resolveGoalCalorieDelta(goal, phaseDeltaOverride)`, same sign as `deficit`). The **deviation is never stored** - it is `deficit - goalTarget`, derived in `dayLedgerPresentation.ts`. **Past days keep their goal**: a rebuild of an existing snapshot for a date before today (an edited meal, a health backfill) carries `goalAtSnapshot` and `goalTarget` forward instead of restamping them with today's goal; today's snapshot follows the live goal. A legacy past snapshot keeps its goal and leaves `goalTarget` `null`. Readers go through `resolveSnapshotGoalTarget(snapshot)` -> `{ target, source: 'recorded' | 'nominal' }` (nominal = the goal's ±300/±500 delta, for legacy snapshots; phase overrides are not recoverable from history) or `null`. `createPhase` / `updatePhase` / `deletePhase` / `setActivePhase` refresh today's snapshot (like `setSelectedGoal`) so today's target tracks the phase lock. `normalizeDailySnapshots` coerces a stored `goalTarget` to a finite number or `null` on load. **Load-time history repair (hydration + import only, never per write):** `reconcileSnapshotGoalsWithPhases` relabels `goalAtSnapshot` on days a target phase's smart delta was recorded under a goal that does not explain it (inside the phase's dates, `goalTarget === -plannedDelta`, and the recorded goal's own nominal delta is not that target); nothing else changes, and today is rebuilt when loading moved the goal.
- **Macro targets follow the same rule:** `macroSplit` and `macroLocks` freeze with the day, while `macroTargets` (grams, `resolveMacroTargetGrams`) are worked out again from them, because a late step sync can still move a finished day's TDEE and so its calorie target. Days saved without them stay `null`; never restamp them with today's settings.
- Auto-triggers:
  - Hydration: seed yesterday + today if missing.
  - Mutation-driven updates: food, steps, cardio sessions, training sessions.
  - Day rollover: finalize previous day + seed current day.
  - Native app resume: catch up if midnight passed while backgrounded.
- **Step provenance is recorded, not inferred.** `buildDailySnapshot` resolves steps through `resolveStepInputForDate({ ..., healthSyncConnected })` (`utils/calculations/steps.ts`) and stores `stepSource` (`'tracked' | 'calorie_target'`) plus `stepSourceLabel` (e.g. `12k steps`). Runtime-only `healthSyncConnected: boolean | null` (non-persisted, initial `null`, synced from `useHealthConnect.status` via `setHealthSyncConnected`) replaces the removed `injectCalorieTargetStepsToTdee` toggle: today falls back to planned target steps only when explicitly disconnected (`healthSyncConnected === false`) and `trackedSteps === 0`; `stepMetrics` is then `null` so synced distance/flights never mix into an estimate. When connected (`true`) or unknown (`null`), today's snapshot stays anchored to real tracked steps. A finished day whose snapshot recorded `calorie_target` is rebuilt with those frozen steps and label; un-snapshotted past days always read tracked steps. `resolveStepInputForDate` also returns `trackedSteps`, so Step Tracker / Steps Hero / Activity headers never show an injected value as tracked. Legacy snapshots normalize to `stepSource: 'tracked'`, `stepSourceLabel: null`, and legacy `injectCalorieTargetStepsToTdee` is stripped on load in `storage.ts`.
- Equality checks ignore `createdAt` / `updatedAt` metadata so idempotent upserts do not churn writes.
- Snapshot equivalence is field-wise (metadata excluded) rather than JSON stringify-based; preserve that behavior for performance.

### Legacy: `useEnergyMapData` Hook

Removed from the codebase. **Do not reintroduce** full-store spread wrappers; use direct store selectors with `shallow` where appropriate.

---

## Invariants & Pitfalls

- **Training type resolution:** Never use raw `trainingTypes` constants. The store's `resolveTrainingTypes()` merges constants with persisted `userData.trainingType` entries. Consume resolved `trainingTypes` from the store.
- **Daily snapshots are cache, not truth:** Never edit `dailySnapshots` directly from UI/form state; always derive via `upsertDailySnapshot(...)`.
- **Snapshot TEF naming + mode are intentional:** the snapshot's `tef` is derived from `smartTefCalories` and `tefMode` records the user's **display** mode — `resolveUserTefDisplayMode(userData)`: `off` when Smart TEF is off, else `target`/`dynamic` from `smartTefQuickEstimatesTargetMode` (`target` is the non-logging-user mode). `buildDailySnapshot` uses `buildDisplayTefContext` + `calculateGoalSeededBreakdown` (goal-seeded like the store's `calculateTargetForGoal`) so the recorded TDEE matches the live target path and the ledger's recomputed breakdown exactly. Never re-derive the mode from current settings when reading history — use `resolveSnapshotBreakdownContexts(snapshot)`.
- **Goal duration logic depends on persisted timestamps:** If implementing coarse/crude staged adjustments (e.g., prolonged cut/bulk handling), base elapsed-day calculations on persisted `goalChangedAt` (and optional phase boundaries), not transient UI state.
- **Snapshots are not goal-state authority:** `goalAtSnapshot` is for historical inspection only. Current goal behavior must resolve from `userData.selectedGoal` (+ `goalChangedAt`).
- **Selector/destructure parity matters:** when selecting store fields in `useEnergyMapStore`, always destructure every referenced variable (`aiChatRolloutUserId`, `aiChatRagRolloutOverride`, `aiChatRagRolloutPercentage`) to avoid runtime `ReferenceError` crashes.
- **Bundle-splitting hygiene for dynamic services:** keep `foodCatalog` and `openrouter` usage dynamic in heavy UI/orchestrator flows (`FoodSearchModal`, `EnergyMapCalculator`) so static imports do not pull these paths back into the main chunk.
- **Phase creation mode drives validation constraints:** in `target` mode, require end date plus at least one target metric (`targetWeight` or `targetBodyFat`), and reject blocked aggressiveness bands from `phaseTargetPlanning`.
- **Goal lock is intentional while active phase delta is applied:** `setSelectedGoal` is guarded when `isGoalLockedByActivePhase` is true, and `HomeScreen` goal CTA reflects locked state. The lock only makes sense because the phase *sets* the goal: never let `selectedGoal` and the active phase's `goalType` diverge (the store re-syncs them on every write), and never classify a planned delta with anything but `resolveGoalForDailyDelta` (the old three-way classifier had no aggressive goals).
- **Goal prediction card should stay mounted in goal mode:** keep render gating on `creationMode === 'goal'` (not on projection availability) and use a placeholder message when start/end inputs cannot yet produce `estimateGoalModeProjection(...)` output.
- **Do not label weight-relative % as body-fat %.** Use `predictedWeightDeltaPercent` wording in UI copy; treat `predictedBodyFatDeltaPercent` as deprecated alias for compatibility only.
- **Feasible-date band API is opt-in for heavy arrays.** Prefer summary fields (`strictCount`, `lenientCount`, `feasibleMinDateKey`, `feasibleMaxDateKey`, day-span ranges) and only request date/evaluation arrays when the caller explicitly needs them.
- **Boot-critical chunking is load-bearing:** `@capacitor/barcode-scanner` must stay excluded from the shared `chunk-capacitor` manual chunk and html5-qrcode must keep its own `chunk-html5-qrcode` — the scanner's web fallback (~350 kB) never runs on native, and the capacitor chunk is `modulepreload`ed at launch (via the static `@capacitor/keyboard` import in `main.tsx`). Reverting either rule re-adds ~28% dead JS to every cold start. When touching `vite.config.ts` chunking, rebuild and check `dist/index.html`'s `modulepreload` list.
- **Unlogged-food snapshots (`hasLoggedFood`) and UTC date-label formatting:** a seeded/step-only snapshot with `intake <= 0` stays valid in storage for TDEE, steps, sessions, Staged AT, and Ledger Calendar inspection, but **every energy-balance, deficit, goal-verdict, Rolling Energy Balance, and Smart AT consumer must gate on `hasLoggedFood(snapshot)`** (`intake > 0`, `utils/calculations/dailySnapshots.ts`) at the read boundary — never surface `-tdee` as a deficit or regress it into Smart AT. Format `YYYY-MM-DD` display labels through `formatDateLabel` with `timeZone: 'UTC'` (`utils/measurements/weight.ts`) so negative UTC offsets never shift labels back a day.

## Related Modules

- `src/constants/phases/phaseTemplates.ts` — Phase creation templates
- `src/store/useEnergyMapStore.ts` — Zustand store: state, actions, derived values, persistence
  - `calculateBreakdown(steps, isTrainingDay, options?)` — `options.tefContext` + `options.adaptiveThermogenesisContext` forwarded to core calc
  - `calculateTargetForGoal(steps, isTrainingDay, goalKey, options?)` — 2-pass refinement for target TEF mode (shared `calculateGoalSeededBreakdown` helper)
  - `buildDailySnapshot` consumes `buildDisplayTefContext` + `calculateGoalSeededBreakdown` so the recorded TDEE matches the live target path
  - `goalDailyBalanceTarget` — derived phase-lock-aware goal daily balance target (positive = deficit)
