# Energy Map Calorie Tracker - AI Coding Instructions

## Project Overview

React + Vite single-page app for fitness calorie tracking, wrapped by Capacitor for mobile deployment (iOS/Android). Local-first architecture with Zustand state management, Dexie-backed history persistence plus Capacitor Preferences for profile/settings, and Supabase-catalog-backed online food search + OpenFoodFacts barcode lookup.

**Distribution:** native iOS + Android only. There is **no public web app** — the only Vercel deployment is **API-only** (`/api/*`; every other path returns `404`). The browser target exists but is **dev-only** (`npm run dev`, `localhost:5173`); the web branches in `services/fileShare.js` / `utils/platform.js` are retained for development and are never deployed.

**Tech Stack:**
- React 18 + Vite 8 (dev server on `localhost:5173`, `strictPort: true`)
- Capacitor 8 (`appId: com.energymap.tracker`, `webDir: dist`)
- **Persistence:** Dexie (`IndexedDB`) for history + `@capacitor/preferences` for profile/settings
- **State:** `zustand` using `createWithEqualityFn` (`zustand/traditional`) with `subscribeWithSelector` middleware
- **Food Catalog Runtime:** `sql.js` (WASM SQLite reader in browser)
- Framer Motion (animations), Lucide React (icons)
- Tailwind 4.x (CSS-first: `@import 'tailwindcss'` + `@theme inline` in `src/index.css`, no `tailwind.config.js`; semantic CSS-variable tokens)
- **External APIs:** Supabase food catalog (`api/foods.js`; legacy `/api/usda` alias), OpenFoodFacts barcode (`api/openfoodfacts.js`), OpenRouter AI parsing (`api/openrouter.js`), anonymous remote push registration (`api/push/register.js`, `api/push/unregister.js`)

**Key Capacitor Plugins:** `@capacitor/preferences`, `@capacitor/app`, `@capacitor/status-bar`, `@capacitor/keyboard`, `@capacitor/splash-screen`, `@capacitor/barcode-scanner`, `@capgo/capacitor-health`, `@capgo/capacitor-navigation-bar`, `@capacitor/filesystem`, `@capacitor/share`. **Dynamically imported only:** `@capacitor-community/bluetooth-le`, `@capacitor-community/keep-awake`, `@capacitor/local-notifications`, `@capacitor/push-notifications`.

**Tests & Navigation:** Two automated CI-gated tiers — `node --test` for logic (`tests/**/*.test.js`) and Vitest/jsdom for UI (`src/**/*.spec.{js,jsx}`). `npm run lint:ci` downgrades the two pre-existing React-Compiler advisory rules to warnings. No router — single-page app with a 5-screen looping swipeable carousel (`PhaseDetailScreen` is a drill-down outside the carousel).

---

## Core Architecture & Store Invariants

- **Centralized orchestrator:** `src/components/EnergyMap/EnergyMapCalculator.jsx` owns top-level modal lifecycle state, temporary form drafts, and screen navigation. New top-level modals are instantiated there. Heavy fullscreen and high-traffic modals are `React.lazy(...)` loaded and gated with `isOpen || isClosing` inside `Suspense` boundaries.
- **Zustand subscriptions & mutations:** Always use selective selectors with `shallow` (or single-value selectors) — never spread the entire store. Route all mutations through `updateUserData(set, get, updater)` → `deriveState()` (preserving WeakMap hot-path caches and no-op short-circuits). Never duplicate derived calculations (`bmr`, `trainingCalories`, `totalCardioBurn`, sorted entries, resolved types).
- **Persistence split:** Profile/settings live in `@capacitor/preferences` (`energyMapData_profile`). Timeline history lives exclusively in Dexie (`IndexedDB`, sharded per field/date) — do not reintroduce Preferences history fallback or dual-write toggles. `setupEnergyMapStore()` subscribes with a **1-second debounce** (`SAVE_DEBOUNCE_MS = 1000`); never remove it, and keep async try/catch error handling. Both history and profile saves are identity-diffed (immutable replacement required; no in-place mutations).
- **Phases & snapshots:** `phaseLogV2` is canonical in the store; legacy `phases`/`activePhaseId` are derived projections only. While a phase is active, its goal type IS `selectedGoal` and goal changes are locked (`isGoalLockedByActivePhase`). Goal sizes have one source of truth: `constants/goals/goalDefinitions.js`. `userData.dailySnapshots` is a derived date-keyed cache — always mutate via `upsertDailySnapshot(dateKey, options?)`, never manually from UI/form state.
- **Boot-critical chunking (`vite.config.js`):** `build.rollupOptions.output.manualChunks` must stay a **function** (object-map breaks Vite 8 / Rolldown `dist/index.html` emission). Exclude `@capacitor/barcode-scanner`, `@capacitor-community/*`, `@capacitor/local-notifications`, and `@capacitor/push-notifications` from `chunk-capacitor`, and keep `html5-qrcode` in its own lazy chunk. Keep `services/foodCatalog.js` and `services/openrouter.js` dynamically imported (`openrouter.js` imports only `@capacitor/core` and `ragBudget.js`). When touching chunking, rebuild and inspect `dist/index.html`'s `modulepreload` list.

---

## Always-On Coding Rules

- **Color tokens:** Never hardcode palette utilities (`bg-slate-*`, `border-slate-*`, `text-blue-*`, etc.). Always use semantic tokens (`bg-background`, `bg-surface`, `bg-surface-highlight`, `bg-primary`, `text-foreground`, `text-muted`, `text-primary-foreground`, `border-border`) and `accent-*` tokens. *(Nuance: `text-white` is aliased to `--on-accent` in `@theme inline` inside `src/index.css` for icons/badges on solid accents, not raw white.)*
- **Touch-first & mobile-first:** Never use bare `hover:` — always gate with `md:hover:` / `md:group-hover:` to avoid sticky hover on touch devices. Use the `@utility` feedback classes in `src/index.css` (`press-feedback`, `pressable-card`, `pressable-inline`, `focus-ring`). Design for 360–390px mobile, respect `var(--sat)`/`var(--sab)` safe areas, and keep swipe-shell/tab-bar/dot geometry in **px** (root font is `13.5px` mobile / `17px` desktop).
- **Display scale & motion:** Scale text/layout through `--font-scale`/`--density` (`constants/appearance/uiScale.js`), never per-component hacks. Add any new `text-[Npx]` or `text-[Nrem]` class to the override block in `src/index.css` (guarded by `tests/constants/uiScale.test.js`). Read motion mode only via `prefersReducedMotion()` / `useReducedMotionPreference()` / `resolveScrollBehavior()` — never direct `matchMedia('(prefers-reduced-motion...)')` or framer's `useReducedMotion`.
- **Measurement units:** Stored data and all calculations stay metric (`kg`, `cm`, `km`, `g`, `kcal`). Format display values only via `useUnits()` / `utils/units/unitFormatter.js`; never hardcode unit literals in `src/components` or `src/utils` (guarded by `tests/utils/unitLiterals.test.js`).
- **Date keys & platform branching:** Always use `utils/data/dateKeys.js` (`getTodayDateKey`, `formatDateKeyLocal`, `formatDateKeyUtc`, `getWindowDateKeys`) — never ad-hoc `toISOString().split('T')[0]`. Gate platform branches through `utils/platform.js` — never raw `Capacitor.getPlatform()`.
- **Energy balance sign & `hasLoggedFood`:** Persisted snapshots (`deficit`), `goalTarget`, store `goalDailyBalanceTarget`, `rollingEnergyBalance.js`, and `dayLedgerPresentation.js` builders keep **positive = deficit**. All UI energy-balance surfaces render **surplus = `+`, deficit = `-`** at the display boundary. Gate every energy-balance, deficit, goal-verdict, Rolling Energy Balance, and Smart AT consumer on `hasLoggedFood(snapshot)` (`intake > 0`).
- **ESM & lint hygiene:** Keep explicit `.js` extensions on relative imports in test-executed modules. `npm run lint:ci` gates CI; `npm run lint` stays strict — do not add new `react-hooks/set-state-in-effect` or `react-hooks/preserve-manual-memoization` violations.

---

## Essential Commands

```powershell
npm install            # First time setup
npm run dev            # Vite dev server (localhost:5173, strictPort)
npm run build          # Production build → dist/
npx cap sync           # Sync dist/ to native projects
npx cap open android   # Open in Android Studio
npx cap open ios       # Open in Xcode (Mac only)
```

```powershell
npm run lint           # ESLint check (flat config, Babel parser, Prettier integration) — strict profile
npm run lint:fix       # Auto-fix lint issues
npm run lint:ci        # CI profile (eslint.ci.config.js): same rules, two pre-existing advisory rules as warnings
npm run format         # Prettier formatting
npm run test           # Node test runner (logic tier)
npm run test:watch     # Node test runner in watch mode
npm run test:coverage  # Node test runner + coverage report (see tests/README.md)
npm run test:ui        # Vitest (jsdom) UI tier — components + hooks (`src/**/*.spec.{js,jsx}`)
npm run test:ui:watch  # Vitest watch mode
npm run test:ui:coverage # UI-tier coverage (components + hooks + modalStack)
npm run version:bump -- <patch|minor|major|X.Y.Z> # Sync version across package/lock/Android/iOS/pushRegistration (--dry-run, --code)
```

---

## Top-Level Directory Map

```text
src/components/EnergyMap/  # EnergyMapCalculator.jsx orchestrator + common/, modals/, screens/
src/constants/             # Canonical domain lookup tables & bundled foodDatabase.sqlite
src/hooks/                 # Lifecycle, carousel, health sync, keyboard, units, food browse hooks
src/store/                 # useEnergyMapStore.js (Zustand store, derived state, persistence wiring)
src/utils/                 # Pure logic: calculations/, data/, measurements/, food/, units/, visuals/, theme.js, platform.js
src/services/              # Food catalog, online search, OpenFoodFacts, OpenRouter/RAG, HR/BLE, notifications, fileShare
src/dev/                   # Dev-only Settings -> Developer cockpit (pruned from normal release builds)
src/tests/                 # Vitest/jsdom harness + Capacitor plugin doubles ONLY (specs live beside src files)
api/                       # Vercel serverless API-only endpoints (foods, openfoodfacts, openrouter, push/*)
scripts/                   # Offline food-db pipeline + release/bump-version.js
tests/                     # Node test runner logic suite (`*.test.js`) + README.md + golden fixtures
android/ , ios/            # Capacitor native projects (iOS uses SPM)
docs/agents/               # Detailed topic guides (see routing table below)
```

---

## Topic Guides

> **Cross-cutting tasks:** Read all relevant topic guides (e.g., editing a modal's search behavior and styling touches `docs/agents/modals.md`, `docs/agents/food-search.md`, and `docs/agents/theme-and-units.md`).

| When working on... | Guide |
| --- | --- |
| Orchestrator, Zustand store, hot-path caches, phases, goal locks, daily snapshots, chunking | `docs/agents/architecture-and-store.md` |
| `ModalShell`, z-lanes, `useAnimatedModal`, lazy modals, keyboard contract, nesting, confirm modal | `docs/agents/modals.md` |
| 5-screen looping carousel, drag progress vars, `ScreenTabs`, `AppHeader`, screen order, back button | `docs/agents/carousel-and-navigation.md` |
| Screen `React.memo` contracts, Home Goal card, Activity heroes, Insights cards, Tracker header, Card Hints | `docs/agents/screens-and-cards.md` |
| 8 themes, tokens, elevation/sheen, display scale, motion mode, touch/mobile rules, measurement units | `docs/agents/theme-and-units.md` |
| Core BMR/TDEE/TEF/NEAT/EPOC/AT/cardio/training formulas & energy balance sign | `docs/agents/calculations.md` |
| Calorie Breakdown, AT, Rolling Energy Balance, and Daily NEAT Override UIs (incl. known NEAT defect) | `docs/agents/energy-analytics-ui.md` |
| Trapezoidal N-day averages, trends, chart gap tiering, `TrackerSelectionCard`, chart viewports/Y-axis | `docs/agents/trends-and-charts.md` |
| Step Sync (`useHealthConnect`), Android/iOS health permissions, Step Ranges & Calorie Target linking | `docs/agents/steps-and-targets.md` |
| Daily Ledger (Logbook) frontend & dual-mode `CalendarModal` (`tracker` / `ledger`) | `docs/agents/daily-ledger-and-calendar.md` |
| Food Search/Favourites UI, search data flow, Recents, logged entries, entry IDs, portion-card flight | `docs/agents/food-search.md` |
| Local SQLite catalog (`sql.js`), offline `food-db` pipeline, Supabase `/api/foods`, OpenFoodFacts barcode | `docs/agents/food-catalogs.md` |
| Recipes, `RecipeIngredientPickerModal`, `AddCustomFoodModal` Recipe tab, derivation rules | `docs/agents/recipes.md` |
| OpenRouter proxy & modes, RAG chat pipeline, AI chat inline camera & meal photos | `docs/agents/ai-parsing.md` |
| Heart-rate tracking switch, Health/BLE sync, Keytel/HRR engine, golden regression, HR surfaces | `docs/agents/heart-rate.md` |
| Preferences + Dexie sharding, incremental identity-diffed saves, `userData`/food/phase schemas, `dateKeys` | `docs/agents/storage-and-schemas.md` |
| Layer 1 local notifications, Layer 2 remote push, in-app notification center | `docs/agents/notifications.md` |
| `SettingsModal` navigation & dev-only Developer cockpit (`VITE_DEV_TOOLS`, `pruneDevToolsPlugin`) | `docs/agents/settings-and-dev-tools.md` |
| Test tiers, Capacitor doubles, orchestrator specs, CI (`ci.yml`), Android APK workflows, ESLint profiles | `docs/agents/testing-and-ci.md` |

**Companion root docs:** `DESIGN.md` (visual design system), `PRODUCT.md` (product scope & commitments), `SECURITY.md` (threat model & API hardening), `tests/README.md` (two-tier testing guide).

---

## Doc Maintenance Contract

- Keep root `AGENTS.md` **`<= 15,360` bytes (15 KB)** — enforced by `tests/scripts/agentsDocs.test.js` so Antigravity never truncates it past the 24 KB rule cap and OpenCode stays lean.
- Put new feature architecture, UI specs, and invariants/pitfalls in the owning `docs/agents/<topic>.md` file — never append feature write-ups or flat pitfall logs to root `AGENTS.md`.
- When adding a new topic guide, link it in the routing table above and add `See also:` links to its companion docs. Avoid fast-rotting raw counts (line totals, exact test counts, modal instance tallies).
