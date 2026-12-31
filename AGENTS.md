# Energy Map Calorie Tracker - AI Coding Instructions

## Project Overview

React 18 + Vite 8 single-page app for fitness calorie tracking, wrapped by Capacitor 8 (`com.energymap.tracker`, `webDir: dist`). Local-first: Zustand (`createWithEqualityFn` from `zustand/traditional` + `subscribeWithSelector`), Dexie (`IndexedDB`) for history, `@capacitor/preferences` for profile/settings, `sql.js` for the bundled SQLite food catalog, Framer Motion, Lucide React, and Tailwind 4.x CSS-first (`@import 'tailwindcss'` + `@theme inline` in `src/index.css`; no `tailwind.config.js`).

**Distribution:** Native iOS + Android only. Vercel is **API-only** (`/api/*`; other paths return `404`). Browser dev (`localhost:5173`, `strictPort: true`) is never deployed. External APIs: `api/foods.ts` (legacy `/api/usda`), `api/openfoodfacts.ts`, `api/openrouter.ts`, `api/push/register.ts`, `api/push/unregister.ts`.

**Capacitor plugins:** `@capacitor/preferences`, `@capacitor/app`, `@capacitor/status-bar`, `@capacitor/keyboard`, `@capacitor/splash-screen`, `@capacitor/barcode-scanner`, `@capgo/capacitor-health`, `@capgo/capacitor-navigation-bar`, `@capacitor/filesystem`, `@capacitor/share`. **Dynamically imported only:** `@capacitor-community/bluetooth-le`, `@capacitor-community/keep-awake`, `@capacitor/local-notifications`, `@capacitor/push-notifications`.

**Tests & nav:** Two CI-gated tiers — `node --test` (`tests/**/*.test.ts`) and Vitest/jsdom (`src/**/*.spec.{ts,tsx}`). `npm run lint:ci` gates CI. No router — 5-screen looping swipe carousel (`PhaseDetailScreen` sits outside it).

---

## Core Architecture & Store Invariants

- **Orchestrator:** `src/components/EnergyMap/EnergyMapCalculator.tsx` owns top-level modal state, drafts, and navigation. Heavy modals are `React.lazy(...)` gated by `isOpen || isClosing` inside `Suspense`.
- **Zustand:** Use selective selectors with `shallow` (or single-value selectors) — never spread the store. Mutate only through `updateUserData` → `deriveState()` (keep WeakMap hot-path caches and no-op short-circuits). Never duplicate derived math.
- **Persistence:** Profile/settings in `@capacitor/preferences` (`energyMapData_profile`); sharded timeline history in Dexie only (no Preferences fallback or dual-write toggles). Keep the 1s debounce (`SAVE_DEBOUNCE_MS = 1000`) and async try/catch in `setupEnergyMapStore()`. Both scopes are identity-diffed — replace immutably, never mutate in place.
- **Phases & snapshots:** `userData.phasePlans` is the only phase data. A running phase sets `selectedGoal` and `phaseGoalCalorieDelta` (calories, never macros) through `syncPhaseGoal` on every store write; never write them for a phase elsewhere. Goal sizes live only in `constants/goals/goalDefinitions.ts`. `userData.dailySnapshots` is derived cache — mutate only via `upsertDailySnapshot(dateKey, options?)`.
- **Chunking (`vite.config.ts`):** Keep `manualChunks` as a **function** (object-map breaks Vite 8/Rolldown `dist/index.html`). Keep `@capacitor/barcode-scanner`, `@capacitor-community/*`, `@capacitor/{local,push}-notifications` out of `chunk-capacitor`, and `html5-qrcode` in its own chunk. Dynamically import `services/foodCatalog.ts` and `services/openrouter.ts` (`openrouter.ts` imports only `@capacitor/core` and `ragBudget.ts`). Check `dist/index.html`'s `modulepreload` list after chunking edits.

---

## Always-On Coding Rules

- **Colors:** Never hardcode palette utilities (`bg-slate-*`, `border-slate-*`, `text-blue-*`). Use semantic (`bg-background`, `bg-surface`, `bg-surface-highlight`, `bg-primary`, `text-foreground`, `text-muted`, `text-primary-foreground`, `border-border`) and `accent-*` tokens. *(Exception: `text-white` aliases `--on-accent` in `@theme inline` for icons/badges on solid accents.)*
- **Touch & mobile:** Never use bare `hover:` — gate with `md:hover:` / `md:group-hover:`. Reuse `@utility` classes (`press-feedback`, `pressable-card`, `pressable-inline`, `focus-ring`). Target 360–390px, respect `var(--sat)`/`var(--sab)`, keep carousel/tab-bar/dot geometry in **px** (root font `13.5px` mobile / `17px` desktop).
- **Scale & motion:** Drive scale via `--font-scale`/`--density` (`constants/appearance/uiScale.ts`); register new `text-[Npx]`/`text-[Nrem]` classes in `src/index.css`'s override block (`tests/constants/uiScale.test.ts`). Read motion only via `prefersReducedMotion()` / `useReducedMotionPreference()` / `resolveScrollBehavior()` (never direct `matchMedia` or framer's `useReducedMotion`).
- **Units:** Store/compute metric (`kg`, `cm`, `km`, `g`, `kcal`). Format only via `useUnits()` / `utils/units/unitFormatter.ts`; no hardcoded unit literals in `src/components` or `src/utils` (`tests/utils/unitLiterals.test.ts`).
- **Dates & platform:** Use `utils/data/dateKeys.ts` (`getTodayDateKey`, `formatDateKeyLocal`, `formatDateKeyUtc`, `getWindowDateKeys`) — never `toISOString().split('T')[0]`. Gate platform checks via `utils/platform.ts` — never raw `Capacitor.getPlatform()`.
- **TypeScript:** Everything is strict `.ts`/`.tsx` except the ESLint and PostCSS configs; `tests/scripts/remainingJavaScript.test.ts` fails on any other JavaScript. No `any`, no `@ts-*` suppressions, no enums/namespaces; `import type` for types. See `docs/agents/architecture-and-store.md`.
- **Energy balance & `hasLoggedFood`:** Persisted snapshots (`deficit`), `goalTarget`, `goalDailyBalanceTarget`, `rollingEnergyBalance.ts`, and `dayLedgerPresentation.ts` keep **positive = deficit**. UI renders **surplus = `+`, deficit = `-`** at the display boundary. Gate balance/verdict/Rolling/Smart-AT consumers on `hasLoggedFood(snapshot)` (`intake > 0`).
- **ESM & lint:** Relative imports carry the file's real extension, `.ts` or `.tsx` (Node adds none). Do not add new `react-hooks/set-state-in-effect` or `react-hooks/preserve-manual-memoization` violations.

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
npm run lint           # ESLint strict profile (flat config, Prettier)
npm run lint:fix       # Auto-fix lint issues
npm run lint:ci        # CI profile (eslint.ci.config.js)
npm run typecheck      # tsc over src, tests, api and scripts (CI-gated; builds and tests never check types)
npm run format         # Prettier formatting
npm run test           # Logic tier (node --test)
npm run test:watch     # Logic tier watch
npm run test:coverage  # Logic tier + coverage floors
npm run test:ui        # UI tier (Vitest/jsdom, src/**/*.spec.{ts,tsx})
npm run test:ui:watch  # UI tier watch
npm run test:ui:coverage # UI tier + coverage floors
npm run version:bump -- <patch|minor|major|X.Y.Z> # Sync app version (--dry-run, --code)
```

---

## Top-Level Directory Map

```text
src/components/EnergyMap/  # EnergyMapCalculator.tsx + common/, modals/, screens/
src/constants/             # Canonical domain tables & foodDatabase.sqlite
src/hooks/                 # Lifecycle, carousel, health sync, keyboard, units, food browse
src/types/                 # Shared TypeScript types (UserData, snapshots, sessions, DateKey, DeficitKcal)
src/store/                 # useEnergyMapStore.ts (state, derived cache, persistence)
src/utils/                 # Pure logic: calculations/, data/, measurements/, food/, units/, visuals/, theme.ts, platform.ts
src/services/              # Food catalog, cloud search, OFF, OpenRouter/RAG, HR/BLE, notifications, fileShare
src/dev/                   # Dev-only Settings -> Developer cockpit (pruned in release)
src/tests/                 # Vitest harness & Capacitor doubles (specs live beside src files)
api/                       # Vercel API-only endpoints (foods, openfoodfacts, openrouter, push/*)
scripts/                   # Offline food-db pipeline & release/bump-version.ts
tests/                     # node --test logic suite (*.test.ts), README.md, golden fixtures
android/ , ios/            # Capacitor native projects (iOS SPM)
docs/agents/               # Topic guides (see below)
```

---

## Topic Guides

> **Cross-cutting tasks:** Read all relevant topic guides (e.g., modal search + styling touches `docs/agents/modals.md`, `docs/agents/food-search.md`, and `docs/agents/theme-and-units.md`).

| Area | Guide |
| --- | --- |
| Orchestrator, store, caches, snapshots, chunking | `docs/agents/architecture-and-store.md` |
| Phases: plans, stages, forecast, check-ins, breaks, review, phase UI | `docs/agents/phases.md` |
| `ModalShell`, z-lanes, `useAnimatedModal`, lazy loading, keyboard, confirm modal | `docs/agents/modals.md` |
| Looping 5-screen carousel, drag vars, `ScreenTabs`, `AppHeader`, back button | `docs/agents/carousel-and-navigation.md` |
| `React.memo` contracts, Home Goal card, Activity heroes, Insights, Tracker header, Card Hints | `docs/agents/screens-and-cards.md` |
| Steps, Workouts and Cardio cards: approved design, body figure, route, running track, future states | `docs/agents/activity-cards.md` |
| 8 themes, tokens, elevation, display scale, motion, touch/mobile, units | `docs/agents/theme-and-units.md` |
| Core BMR/TDEE/TEF/NEAT/EPOC/AT/cardio/training formulas & balance sign | `docs/agents/calculations.md` |
| Calorie Breakdown, AT, Rolling Balance, Daily NEAT UIs (incl. known NEAT defect) | `docs/agents/energy-analytics-ui.md` |
| Trapezoidal averages, trends, chart gaps, `TrackerSelectionCard`, viewports/Y-axis | `docs/agents/trends-and-charts.md` |
| Step Sync (`useHealthConnect`), permissions, Step Ranges & Calorie Target linking | `docs/agents/steps-and-targets.md` |
| Daily Ledger (Logbook), Activity calendar, their day sheets & `CalendarModal` modes | `docs/agents/daily-ledger-and-calendar.md` |
| Food Search/Favourites, data flow, Recents, logged entries, entry IDs, card flight | `docs/agents/food-search.md` |
| Local SQLite (`sql.js`), `food-db` pipeline, `/api/foods`, OpenFoodFacts barcode | `docs/agents/food-catalogs.md` |
| Recipes, `RecipeIngredientPickerModal`, Recipe tab, derivation rules | `docs/agents/recipes.md` |
| OpenRouter proxy & modes, RAG pipeline, inline camera & meal photos | `docs/agents/ai-parsing.md` |
| Heart-rate switch, Health/BLE sync, Keytel/HRR engine, golden regression, HR UI | `docs/agents/heart-rate.md` |
| Import data hub: sources, clash rules, batch save, undo, history permission | `docs/agents/imports.md` |
| Preferences + Dexie sharding, identity-diffed saves, schemas, `dateKeys` | `docs/agents/storage-and-schemas.md` |
| Local notifications, remote push, in-app notification center | `docs/agents/notifications.md` |
| `SettingsModal` navigation & dev-only Developer cockpit (`pruneDevToolsPlugin`) | `docs/agents/settings-and-dev-tools.md` |
| Test tiers, Capacitor doubles, CI (`ci.yml`), Android APKs, ESLint profiles | `docs/agents/testing-and-ci.md` |

**Companion docs:** `DESIGN.md`, `PRODUCT.md`, `SECURITY.md`, `tests/README.md`.

---

## Doc Maintenance Contract

- Keep root `AGENTS.md` **`<= 15,360` bytes** (`tests/scripts/agentsDocs.test.ts` enforces size + routing-table sync).
- Add new feature docs and pitfalls to the owning `docs/agents/<topic>.md` — never grow root `AGENTS.md`.
- Register any new guide in the table above with `See also:` links; avoid fast-rotting raw counts.
