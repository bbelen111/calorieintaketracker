# Test Suite Guide

Two test tiers run side by side. They never see each other's files — keep it that way.

## Tiers & Commands

| Command | Runner | Location | Purpose |
| --- | --- | --- | --- |
| `npm test` | `node --test` | `tests/**/*.test.ts` | Pure logic: calculations, services, storage, store, API handler contracts |
| `npm run test:watch` | `node --test --watch` | `tests/**/*.test.ts` | Watch mode for the logic tier |
| `npm run test:coverage` | `node --test --experimental-test-coverage` | `tests/**/*.test.ts` | Line/branch/function coverage for `src/**` |
| `npm run test:ui` | Vitest (jsdom) | `src/**/*.spec.{ts,tsx}` | Components, hooks, plugin bridges **and** orchestrator/screen integration |
| `npm run test:ui:coverage` | Vitest + v8 coverage | `src/**/*.spec.{ts,tsx}` | Coverage + floors for the UI-owned surface (see `vitest.config.ts`) |

**Naming rule (hard requirement):** UI specs are `*.spec.tsx` / `*.spec.ts` under `src/`. Logic specs are
`*.test.ts` under `tests/`. `node --test` discovery matches `*.test.ts` only, so a UI spec can never be
picked up by the Node runner (and vice versa). Do not add `*.test.ts` under `src/`.

## Coverage Baseline

Measured on 2026-12-12 (`npm run test:coverage`, 910 tests):

| Metric | Value |
| --- | --- |
| Line | 84.97% |
| Branch | 78.95% |
| Functions | 86.07% |

**Read this number carefully.** Node's coverage is V8-based and only reports modules that were actually
loaded during the run. Files no test imports do **not** appear in the report — they are silently omitted
rather than shown at 0%. The repo now contains 272 non-spec `src/**/*.{js,jsx,ts}` modules, and the report
still omits all of:

- `src/components/**` (screens, 76 modal components + 6 sections + 8 panels, `common/` chrome)
- most of `src/hooks/**`
- `src/App.tsx`, `src/main.tsx`
- the UI-tier specs and harness themselves (`src/**/*.spec.{ts,tsx}`, `src/tests/**`) — this tier does not run them

So the reported 85% describes the pure-logic slice of the codebase. Treat "absent from the
coverage table" as 0%, not as covered.

## Coverage — UI Tier

`npm run test:ui:coverage` reports only what the UI tier owns (`src/components/**`, `src/hooks/**`,
`src/utils/visuals/modalStack.ts`, `src/services/barcodeScanner.ts`), because the logic-only modules are the
Node tier's job and would otherwise show as 0% and drown the headline number.

Measured on 2026-12-12: **lines 71.72% / branches 60.16% / functions 66.94%** across the UI-owned
surface (components, hooks, `modalStack`, `barcodeScanner`). The aggregate still moves with which surfaces
have a mount spec, so re-run `npm run test:ui:coverage` rather than treating this as a permanent target;
the enforced floors are 22 / 11 / 18.

Representative surfaces with behaviour specs today (not a per-file percentage snapshot):

| Area | Covered surfaces |
| --- | --- |
| Hooks | `useAnimatedModal`, `useNetworkStatus`, `useHardwareBackButton`, `useHealthConnect`, `useKeyboardVisible`, `useSwipeableScreens`, `useElementSize`, `useDaySwapAnimation`, `useFoodBrowser`, `useFoodCatalogWarmUp`, `useContentRefresh`, `useDatedMetricEntry`, `useTrackerCrossfade`, `useCardioSessionController`, `useTrainingSessionController`, `useFoodNutrientPicker`, `useManualFoodEntry`, `useFoodLoggingFlow`, `usePhaseCreationController`, `usePhaseDailyLogController`, `useRestingHeartRateEntry`, `useLiveHeartRateFlow`, `useCalorieTargetAndBreakdown`, `useProfilePickersController` |
| Shared utilities / bridges | `modalStack`, `barcodeScanner`, `platform`, `theme`, `fileShare` |
| Shared chrome | `ScreenTabs`, `AppHeader`, `ModalShell`, `TrackerSelectionCard`, `CalendarMonthHeader` + `TrackerQuickDatePopover`, `FullscreenHeaderButtons`, `CardStatSplit`, `SegmentedToggle`, `HeroProgressOutline`, `NotchedCardSurface` |
| Modals | `ConfirmActionModal`, `GoalModal`, `DailyNeatOverrideModal`, `SettingsModal`, `DayLedgerListModal`, `CalendarPickerModal`, `FoodSearchModal` (incl. camera), `CalorieBreakdownModal`, tracker modals, `RecipeIngredientPickerModal` |
| Screens / integration | the real orchestrator plus `InsightsScreen`, `TrackerScreen`, `HomeScreen`, `LogbookScreen`, `ActivityScreen`, `StepsHubScreen` and the other carousel screens (mounted through the orchestrator) |

`hooks/useSwipeableScreens.ts` is driven through the tab bar; its DOM drag/settle wiring is still not
directly asserted, and its pure loop math belongs to `tests/utils/carouselLoop.test.ts`. `PhaseDetailScreen`
is the remaining screen with only light coverage — extend it with the next Phase-detail change.

**Platform specs live beside their sources, not in the Node tier.** `src/utils/platform.spec.ts`,
`src/utils/theme.spec.ts` and `src/services/fileShare.spec.ts` are UI-tier specs even though they cover
`src/utils/**` and `src/services/**`: driving them needs the Capacitor plugin doubles, which only exist in
this tier (`src/tests/mocks/capacitor.ts`). None of them is in the UI coverage include list, so the
headline number above stays a statement about components/hooks. Pure-logic `src/utils/**` modules
(everything that does not touch a plugin) still belong in `tests/**/*.test.ts`.

The remaining modals are mostly untouched, so the tier's aggregate is still carried by the surfaces that
have a mount spec — extend it per surface rather than chasing the number.

## Orchestrator Integration Tier

`src/components/EnergyMap/EnergyMapCalculator.spec.tsx` mounts the **real** orchestrator
against the **real** store (Capacitor doubles supply the web-shaped platform). It covers what no unit
spec can and is the reason the orchestrator/screens are no longer at 0%:

- the hydration gate (`Loading your data…` until `initialize()` lands — no flash of default data);
- all five carousel screens mounted exactly once (`.carousel-slide`) behind the floating tab bar;
- tab tap → chrome wiring (the header's per-screen stat line, scoped with `within(header)` because
  screens render their own summary copy);
- store → screen propagation (a logged food appears in the Tracker's rendered totals);
- a lazy `SettingsModal` open/close round trip through the shared modal stack (Suspense included);
- Settings hub-to-subpage navigation and immediate change callbacks (`SettingsModal.spec.tsx`), plus Android back returning from a Settings subpage and child-picker-first closing (`EnergyMapCalculator.spec.tsx`).

**Two lessons to keep:**

1. **Scope text queries to the region under test.** A document-wide `findByText('No data yet')` matches
   both `AppHeader` and the Insights trend card — the ambiguity hides which one you actually asserted.
2. **The Preferences double is module-scoped for the whole file, and the store saves on a 1s debounce.**
   A previous test's pending save can land mid-run and be reloaded by the next `initialize()`, which made
   the coach-mark/gear assertions pass fast and fail under coverage instrumentation. Tests that depend on
   a persisted flag now pin it explicitly (`setSwipeHintSeen(...)`), and `beforeEach` clears the double.

**Deliberately deferred: full-browser E2E (Playwright).** Not run today, because it would require adding
selectors across the orchestrator and the 90 component files under `modals/` (newer surfaces carry
`data-testid`/`aria-label`, but older screens and modals still lack stable test hooks), a ~150 MB Chromium
download, and it fights the swipe shell's rAF/compositor settles. Entry
criteria — reach for it when a defect escapes that only a real browser would catch. What this tier
cannot replace, and Playwright would add: real layout/paint (carousel + tab-bar/dot geometry),
IndexedDB persistence across a reload, and visual regression.

## Plugin Boundary Tier

Capacitor plugins are mocked at the module boundary in `src/tests/mocks/capacitor.ts` (registered by
`src/tests/setup.ts`), so these specs drive the real callbacks and options the app hands to the plugins.
Mock surfaces mirror only the API the app actually calls, so an uncovered plugin call fails loudly rather
than silently returning `undefined`.

| Plugin | Spec | Invariants pinned |
| --- | --- | --- |
| `@capacitor/barcode-scanner` | `services/barcodeScanner.spec.ts` | Off-platform throws `UNSUPPORTED` **without invoking the plugin**; digits are normalised; empty result → `NO_RESULT`, cancel → `CANCELLED`, permission → `PERMISSION_DENIED`, else `SCAN_FAILED`; already-mapped errors pass through; the exact scanner option payload is asserted |
| `@capacitor/app` (back button) | `hooks/useHardwareBackButton.spec.ts` | Nothing is registered off-platform; topmost modal wins; otherwise navigate home; from Home a second press inside the confirm window exits, outside it re-shows the hint; hint auto-hides; leaving Home resets the pending exit; listener removed on unmount |
| `@capacitor/app` + `@capgo/capacitor-health` | `hooks/useHealthConnect.spec.ts` | Platform/availability gating; **today-scoped read window is primary** (asserted to start at local midnight, i.e. not the plugin's rolling 24h default); plugin default is the degraded fallback and omits the window; exact-midnight error retries a rolling window; total failure degrades to `null` instead of throwing; samples are deduped **max-per-source, never summed**; refresh only while connected; foreground refreshes only when `isActive` |

`hooks/useSwipeableScreens.ts` is now reached indirectly (47% lines) through the orchestrator's tab bar,
but its DOM drag/settle wiring is still not directly asserted — its pure loop math remains the Node
tier's job (`tests/utils/carouselLoop.test.ts`).

## Known Defect Documented By A Test

`DailyNeatOverrideModal.spec.tsx` contains an `it.fails` case (**"clears the override when the 'Use my
settings (default)' card is applied"**). The clear card is staged under the key `'default'`, which
collides with the `'default'` preset inside `ACTIVITY_PRESET_OPTIONS`, so `handleApply` finds a preset
and calls `onApply` instead of `onClear`. For a user whose global NEAT multiplier is customised (e.g.
0.25), tapping "Use my settings (default)" therefore writes a `0.22` override instead of clearing it.

The test asserts the **desired** behaviour and is marked `it.fails`, so the suite stays green and it will
be reported as an unexpected pass the moment the defect is fixed — then delete `.fails` and keep it as a
normal regression test.

## Continuous Integration

`.github/workflows/ci.yml` runs on pushes to `main`, on pull requests, and manually (`workflow_dispatch`).
Two jobs.

**`verify` (ubuntu)** — in this order; every step was run locally to confirm it passes:

| Step | Command | Why |
| --- | --- | --- |
| Install | `npm ci` | Also proves `package-lock.json` is in sync with `package.json` (npm errors if not) |
| Lint | `npm run lint:ci` | Blocking — see the profile note below |
| Typecheck | `npm run typecheck` | Blocking — `tsc` over `src`, `tests`, `api` and `scripts`, each with its own `tsconfig.json`; no test runner checks types |
| Logic tier | `npm run test:coverage` | The 910 tests **and** the coverage floors |
| UI tier | `npm run test:ui` | Vitest + jsdom (`test:ui` runs the specs; the UI floors apply to `test:ui:coverage`) |
| Build | `npm run build` | Must emit `dist/index.html` |
| Build assertion | inline bash | Guards the Rolldown `manualChunks` regression and the expected `chunk-*` bundles |
| Android copy | `npx cap copy android` | Proves the built web bundle lands in the native project |

**`ios` (macOS)** — `npm ci` → `npm run build` → `npx cap copy ios` → `xcodebuild -scheme App -sdk
iphonesimulator -destination 'generic/platform=iOS Simulator'` with signing disabled. It proves the web
bundle lands in `ios/App/App/public` **and** that the Xcode project still compiles with every Capacitor
plugin linked through SPM (the manifest references plugins by relative path into `node_modules`, so it also
catches "plugin added to `package.json` but the iOS project was never re-synced"). Entitlements are
deliberately not applied in that job, so HealthKit runtime access is out of its scope — that needs a signed
build.

### Lint profiles

- `npm run lint` — the strict profile (`eslint.config.js`). Two React-Compiler-era advisory rules that
  `eslint-plugin-react-hooks` v7's recommended preset enables are **errors** here, so this command
  currently reports **41 problems (36 errors, 5 warnings)** in pre-existing code.
- `npm run lint:ci` — identical except those two rules are **warnings** (`eslint.ci.config.js`). This is
  what CI gates on, so a red build on day one cannot hide genuine regressions in every other rule.

The debt is real, not a false positive: `react-hooks/set-state-in-effect` (27 instances) and
`react-hooks/preserve-manual-memoization` (9 instances) sit in the orchestrator plus
modal/screen files that sync state on prop change and use manual memoization; the 5 warnings are
`react-hooks/exhaustive-deps`. Refactoring them belongs in its own change with UI verification.
**Do not add new instances** — they appear as warnings in CI and as errors in `npm run lint`.

### Coverage floors

Both tiers enforce line/branch/function floors so a real collapse fails the build. The enforced numbers
deliberately trail the measured ones by a margin: the logic tier moves slowly, while the UI tier's aggregate
tracks *which* surfaces have a mount spec, so its floor is set well below the current number rather than a
few points under it. Raise the floors as coverage improves.

| Tier | Measured (lines / branch / funcs) | Enforced floor |
| --- | --- | --- |
| Logic — `npm run test:coverage` flags | 84.97 / 78.95 / 86.07 (Dec 12, 2026) | 75 / 63 / 75 |
| UI — `vitest.config.ts` `coverage.thresholds` | 71.72 / 60.16 / 66.94 (Dec 12, 2026) | 22 / 11 / 18 |

A failure names the metric and the shortfall (e.g. `84.52% line coverage does not meet threshold of 99%`),
and the gate was verified by running it with an impossible floor.

### Why `cap copy` instead of `cap sync`

`cap sync` also runs the Gradle update step, which needs the Android SDK on the runner — minutes of setup
for no extra signal here. `cap copy` is exactly what validates "the built web bundle lands in the native
project", and every file it writes (`android/app/src/main/assets/public`, the generated
`capacitor.config.json` / `capacitor.plugins.json`) is gitignored, so nothing native is written back into
the repo.

## Conventions

- ESM with explicit `.js` file extensions on relative imports (test-executed modules are resolved by Node directly).
- Node-environment shims for Capacitor plugins live in `tests/helpers/capacitorShims.ts` — import them,
  do not re-declare `window.localStorage` shims per file.
- Tests must not call external services (Supabase catalog, OpenFoodFacts, OpenRouter). Stub at the module
  boundary; live contracts are asserted in `tests/services/**` and `tests/api/**` with injected stubs.
- Store specs rely on the 1s save debounce settling; keep the suppression window in
  `tests/store/dayTurnover.test.ts` intact when adding store tests.
- Do not duplicate math already covered elsewhere: carousel loop geometry lives in
  `tests/utils/carouselLoop.test.ts`, chart gap tiering in `tests/utils/bezierPath.test.ts`, measurement
  averages in `tests/utils/trendAverages.test.ts`.
