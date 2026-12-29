# Energy Map Calorie Tracker

<p align="center">
  <img src="https://github.com/bbelen111/calorieintaketracker/actions/workflows/ci.yml/badge.svg" alt="CI status">
  <a href="https://github.com/bbelen111/calorieintaketracker/releases/latest"><img src="https://img.shields.io/github/v/release/bbelen111/calorieintaketracker?label=Android%20APK&color=brightgreen" alt="Latest Android APK release"></a>
  <img src="https://img.shields.io/badge/platform-iOS%20%7C%20Android-blue" alt="Platforms: iOS and Android">
  <img src="https://img.shields.io/badge/license-All%20Rights%20Reserved-red" alt="License: All Rights Reserved">
</p>

**Energy Map Calorie Tracker** is a local-first calorie and energy-balance tracker for iOS and Android that refuses to hand you a static number. Every day it rebuilds your true Total Daily Energy Expenditure — BMR, activity (NEAT), net steps, exercise, EPOC, TEF and adaptive thermogenesis — and applies your goal or phase on top, so the target you eat against reflects what your body actually burned. Log meals by search, barcode or AI chat against a bundled 13,000-food offline catalog, sync steps from Health Connect or Apple Health, and follow weight, body fat, macros and phases through date-keyed Daily Ledger and rolling energy-balance analytics.

It ships as a single **React + Vite** bundle wrapped by **Capacitor** into native apps, with on-device persistence (Dexie/IndexedDB + Capacitor Preferences), a `sql.js`-queried SQLite food catalog, and Supabase / OpenFoodFacts / OpenRouter behind the online features.

> **📦 Distribution:** iOS and Android only — download the latest signed Android APK from [GitHub Releases](https://github.com/bbelen111/calorieintaketracker/releases/latest). There is **no hosted web app** — the only Vercel deployment is **API-only** (`/api/*`; every other path returns `404`). The only way to run this in a desktop browser is the local dev server (`npm run dev` → `localhost:5173`), which is a development/QA convenience rather than a supported target. The web code branches (`services/fileShare.ts`, `utils/platform.ts`) are kept for development but are never deployed — see [Vercel Deployment (API-only)](#vercel-deployment-api-only).

## 📸 Screenshots

<!--
  Fluid 2-up table (HTML, no `border`): the table fills the available width
  and each image fills its 50% cell, so the gallery stays 2-up on phones but
  grows to use the full column on desktop instead of sitting at a fixed 200px.
  Each cell pairs a screenshot with a one-line caption.
-->
<table width="100%">
  <tr>
    <td align="center" width="50%">
      <img src=".github/assets/homescreen.png" alt="Home screen showing the day's energy map" width="100%">
      <br>
      <sub><b>Home</b> — today's energy map</sub>
    </td>
    <td align="center" width="50%">
      <img src=".github/assets/caloriebreakdown.png" alt="Calorie breakdown of BMR, NEAT, steps, exercise, EPOC, TEF and adaptive thermogenesis" width="100%">
      <br>
      <sub><b>Breakdown</b> — the full TDEE stack</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src=".github/assets/steptracker.png" alt="Step tracker chart with daily and weekly averages" width="100%">
      <br>
      <sub><b>Step tracker</b> — daily &amp; weekly averages</sub>
    </td>
    <td align="center" width="50%">
      <img src=".github/assets/dailyledgercalendar.png" alt="Daily Ledger calendar with energy-balance day previews" width="100%">
      <br>
      <sub><b>Daily Ledger</b> — calendar of energy balance</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src=".github/assets/foodsearchlistlocaldb.png" alt="Local food catalog search results" width="100%">
      <br>
      <sub><b>Food search</b> — offline catalog</sub>
    </td>
    <td align="center" width="50%">
      <img src=".github/assets/aifoodlogger.png" alt="AI food logger chat ready to parse a meal" width="100%">
      <br>
      <sub><b>AI logger</b> — meal parsing chat</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src=".github/assets/macrosplit.png" alt="Macro split picker" width="100%">
      <br>
      <sub><b>Macro split</b> — target picker</sub>
    </td>
    <td align="center" width="50%">
      <img src=".github/assets/phasecreation.png" alt="Phase creation with target-mode smart plan" width="100%">
      <br>
      <sub><b>Phase creation</b> — goal projection</sub>
    </td>
  </tr>
</table>

## 🎯 Features

- **Comprehensive Calorie Tracking** — Foods, steps, cardio, and training sessions
- **Smart TDEE Calculations** — BMR (Mifflin-St Jeor / Katch-McArdle), activity multipliers, EPOC, adaptive thermogenesis, Smart TEF
- **Phase Management** — Dual-mode phase creation (`goal` / `target`) with smart planning, always-visible goal prediction card, and daily logs/metrics
- **Phase-Based Analytics** — Weight trends, nutrition rollups, daily snapshots
- **Barcode Scanning** — Native barcode lookup via Capacitor
- **Step Sync** — Health Connect on Android, read-only HealthKit on iOS, through one hook (no step double-counting)
- **Calorie-Target Step Estimates** — Optionally use the active Calorie Target's estimated steps in today's TDEE when tracked steps are unavailable, always labelled `Est.` and frozen into that day's snapshot
- **Daily Ledger & Rolling Energy Balance** — Date-keyed snapshot analytics: a calendar ledger plus 3/7/14/28-day energy-balance rollups
- **One-Time Card Hints** — Card footer prompts collapse after the card's first tap and the chevron moves beside the count, title or value; reset from Settings → Home & Tips → Tips
- **Tracker Quick Date Picker** — Tap the month pill for an inline 6-week calendar with intake-progress rims, year jump and swipe month navigation; the full Calendar remains one tap away
- **Goal Comparison** — A **Compare Goals** tab in the calorie breakdown computes every goal's target and weekly rate from the same live calculator
- **Smart Local & Push Notifications** — On-device reminders that skip once logged (weigh-in, meals, steps, evening ledger, NEAT check-in), phase milestones, Smart AT unlock alert, weekly rolling-balance digest, EPOC refuel, unimported health workouts, live HR recording guard, quiet hours, plus optional anonymous remote announcements
- **Offline-First** — SQLite local food catalog (13k+ foods) queried in-browser via `sql.js`, IndexedDB history
- **AI-Powered Food Parsing** — OpenRouter-backed food entry assistance with Fast / Balanced / Precision quality modes
- **Bundle-Split Performance** — Heavy modals, the store and data/AI services are lazy-loaded/split to reduce startup cost
- **8 Theme Modes** — Auto, Dark, Light, Darker (AMOLED), Forest, Dawn, Dusk, Midnight
- **3 Screen Backdrops** — Spotlight (default), Gradient, or Plain, selectable under Settings → Appearance
- **Mobile-Optimized UI** — Touch-first design, no hardcoded colors, semantic tokens
- **Native Delivery** — One web bundle wrapped as an SPM-native iOS app and an Android app; full exports save to the Android Documents folder (or the OS share sheet) and use the share sheet on iOS

## 🧮 Theoretical Foundation (The TDEE Stack)

Energy Map Calorie Tracker abandons static daily targets in favor of a dynamically rebuilt Total Daily Energy Expenditure (TDEE) stack for each day. The calculation is mathematically rigorous and resolves layer-by-layer to ensure energy balance accuracy.

$$
\text{TDEE} = \text{BMR} \times \text{NEAT}_{\text{adj}} + \text{Steps}_{\text{net}} + \text{Exercise} + \text{EPOC} + \text{TEF} + \text{AT}_{\text{correction}}
$$

### 1. Basal Metabolic Rate (BMR)

By default, the system uses the **Mifflin-St Jeor** equation. If body fat tracking is enabled with valid entries, it automatically upgrades to the **Katch-McArdle** formula, utilizing Lean Body Mass (LBM) for superior accuracy.

**Mifflin-St Jeor** (where s = +5 for men, −161 for women):

$$
\text{BMR} = 10 \times \text{weight (kg)} + 6.25 \times \text{height (cm)} - 5 \times \text{age (y)} + s
$$

**Katch-McArdle:**

$$
\text{BMR} = 370 + (21.6 \times \text{LBM})
$$

### 2. Activity Multiplier (NEAT) & Smart TEF

Non-Exercise Activity Thermogenesis (NEAT) is calculated via user-defined activity multipliers. When **Smart TEF** (Thermic Effect of Food) is enabled, the system subtracts a 0.1 baseline from the raw multiplier (to decouple implicit TEF) and adds actual macro-calculated TEF back:

$$
\text{NEAT}_{\text{burn}} = \text{BMR} \times (\text{Multiplier}_{\text{raw}} - 0.1)
$$

$$
\text{TEF} = (\text{Protein}_g \times 4 \times 0.25) + (\text{Carbs}_g \times 4 \times 0.08) + (\text{Fat}_g \times 9 \times 0.02)
$$

### 3. Exercise

Sessions are priced **net** of resting burn, which the BMR term already covers for the whole day. Cardio uses the best signal it has, in this order: measured power, walking / running distance with a known climb, average heart rate (Keytel), distance assumed flat, then MET intensity:

$$
\text{Exercise}_{\text{MET}} = (\text{MET} - 1) \times \text{weight (kg)} \times \text{hours}
$$

Lifting scales the training type's hourly rate by body size, effort (heart rate, RPE or intensity) and body region.

### 4. Algorithmic Step Overlap Deduction

To prevent double-counting when users rely on both a pedometer and log ambulatory cardio sessions (e.g., running), the steps of each session are deducted: the count you enter, else the count recorded during an imported workout, else an estimate from cardio time and cadence:

$$
\text{Steps}_{\text{net}} = \text{Steps}_{\text{total}} - \sum \text{Steps}_{\text{session}}
$$

Net steps are then converted with a net walking model above BMR (0.48 Casual / 0.53 Normal / 0.62 Brisk kcal/kg/km), using OS-synced walking distance when it is plausible for your height, otherwise a custom step length or an auto stride derived from height, gender and pace. Synced flights climbed add net elevation work, and cardio overlap deductions are profile-aware (heart-rate/intensity sessions scale synced distance and flights proportionally).

### 5. Exercise EPOC & Date Carryover

Post-exercise oxygen consumption burn (EPOC) is modeled and distributed across an adjustable carryover window (default: 6 hours). If a late-night workout spills over midnight, the algorithm fragments the EPOC calories between Day 1 (today) and Day 2 (tomorrow as "carry-in" calories):

$$
\text{EPOC}_{\text{day}} = \text{EPOC}_{\text{total}} \times \left( \frac{\text{Minutes prior to midnight}}{\text{Window duration}} \right)
$$

### 6. Adaptive Thermogenesis (AT)

An algorithmic feedback loop with **Staged** and **Smart** modes. Staged mode accumulates signed balance pressure over up to 28 days of daily-goal history (cut days deepen it, surplus unwinds it quickly, maintenance decays it — so isolated goal switches never reset weeks of adaptation) and maps that pressure to −250…+150 kcal/day milestones. Smart mode derives a bounded correction from historical snapshot and weight-trend signals, with configurable EMA or SMA smoothing, and clamps the correction to ±300 kcal/day:

$$
\Delta_{\text{metabolic}} = \text{Expected Weight Change} - \text{Actual Weight Change}
$$

$$
\text{AT}_{\text{correction}} = \text{Clamp}(\Delta_{\text{energy}},\ -300,\ 300)
$$

**The Final Target:** Your specific physiological goal (e.g. −500 kcal for fat loss) is applied directly to this robustly calculated baseline:

$$
\text{Target Calories} = \text{TDEE} + \Delta_{\text{goal}}
$$

## 🛠 Tech Stack

| Layer | Technology | Version |
|-------|-----------|---------|
| **Frontend** | React | 18.3.1 |
| **Build & Dev** | Vite (Rolldown) | 8.x |
| **Types** | TypeScript, strict (app, tests, API and scripts) | 6.0.x |
| **Mobile Wrapper** | Capacitor | 8.x |
| **State Management** | Zustand | 4.5.x |
| **History Storage** | Dexie (IndexedDB) | 4.x |
| **Settings Storage** | @capacitor/preferences | — |
| **Food Catalog** | SQLite (sql.js WASM) | — |
| **Animations** | Framer Motion | 12.x |
| **Styling** | Tailwind CSS (CSS-first) | 4.3.x |
| **Icons** | Lucide React + own set (`appIcons.ts`) | 0.562.0 |
| **Testing** | Node test runner (logic) + Vitest/jsdom (UI) | — |
| **External APIs** | Supabase food catalog (seeded from USDA FDC), OpenFoodFacts, OpenRouter | — |

**Key Capacitor Plugins:**
- `@capacitor/preferences`, `@capacitor/app`, `@capacitor/status-bar`, `@capacitor/keyboard`, `@capacitor/barcode-scanner`, `@capgo/capacitor-health`, `@capgo/capacitor-navigation-bar`, `@capacitor/filesystem`, `@capacitor/share`, `@capacitor-community/bluetooth-le`, `@capacitor-community/keep-awake`, `@capacitor/local-notifications`, `@capacitor/push-notifications`

**Both native platforms are supported:** Android (Health Connect + nav-bar theming + hardware back button) and iOS (HealthKit + native share sheet). Platform-divergent behaviour is resolved centrally through `src/utils/platform.ts` — see [Platform Awareness](#-platform-awareness).

## 🏗 Architecture

### Store + Orchestrator Pattern

```
App.tsx (theme + backdrop management, store hydration gate)
  └─ EnergyMapCalculator.tsx (orchestrator)
      ├─ 5-screen carousel (`useSwipeableScreens`)
      │   ├─ LogbookScreen
      │   ├─ TrackerScreen
      │   ├─ HomeScreen (default)
      │   ├─ ActivityScreen (persistent top bar + in-tab Steps / Workout / Cardio hubs)
      │   └─ InsightsScreen
      ├─ PhaseDetailScreen (drill-down, not in the carousel)
      ├─ AppHeader + ScreenTabs (header zone + floating glass tab bar)
      └─ 62 top-level modals + 38 child-level modal instances (75 modal components + 6 sections + 3 calendar helper modules + 8 panels)

Performance loading strategy:
  - Fullscreen heavy modals (`CalorieMapModal`, trackers, `SettingsModal`, `FoodSearchModal`, etc.) are lazy-loaded (`React.lazy` + `Suspense`); the month calendar popover and Insights cards stay lazy/shared
  - Additional high-traffic modals (`CalorieBreakdown`, `Training`, `Cardio`, `PhaseCreation`, `DailyLog`) are also lazy-loaded
  - Lazy modal mounts are guarded by `isOpen || isClosing` to preserve exit animations
  - `foodCatalog` and `openrouter` services are loaded dynamically in heavy flows

Persistence:
  Profile (settings/stats)  → Capacitor Preferences
  History (data)           → Dexie (IndexedDB)
    ├─ weightEntries
    ├─ bodyFatEntries
    ├─ stepEntries
    ├─ nutritionData
    ├─ phaseLogV2
    ├─ cardioSessions
    ├─ trainingSessions
    ├─ cachedFoods
    ├─ heartRateEntries
    ├─ dailySnapshots
    └─ dailyNeatOverrides
```

`heartRateEntries`, `dailySnapshots` and `dailyNeatOverrides` are further **sharded by date** (`<field>:YYYY-MM-DD`) so only changed days are written.

### Data Flow

```
User Action
  → Store action (updateUserData)
  → deriveState() recalculates (with cached hot-path helpers)
  → Zustand re-renders subscribers
  → Debounced save (1s)
  → Profile save (Preferences, only if payload changed)
  → History save (Dexie, only changed documents)
```

### Derived State & Calculations

The store's canonical fields (computed via `deriveState`) are:
- `bmr`, `trainingCalories`, `totalCardioBurn`, `tdee`
- Sorted entry arrays, resolved type catalogs, phase projections
- Daily snapshots cache

**Never duplicate these calculations.** Always consume from the store.

## 📁 Project Structure

```
src/
├─ components/EnergyMap/
│   ├─ EnergyMapCalculator.tsx    # Main orchestrator
│   ├─ modals/                     # 75 modal components (6 subfolders) + 6 section modules + 3 calendar helper modules + 8 panel helpers
│   │   ├─ fullscreen/             # WeightTracker, BodyFatTracker, StepTracker, CalorieMap, CalorieStats, Settings,
│   │   │                          #   FoodSearch, Notifications, AdaptiveThermogenesis, RollingEnergyBalance, ...
│   │   │   └─ panels/             # FoodSearch sub-panels (chat, results, favourites, meal preview,
│   │   │                          #   filter controls, entry card)
│   │   ├─ pickers/                # Value selectors (Age, Duration, Macro, Numeric, etc.)
│   │   ├─ info/                   # Info/reference modals (BmiInfo, BmrInfo, TefInfo, DayLedger, CalorieBreakdown, ...)
│   │   ├─ forms/                  # Data entry (QuickCardioModal, GoalModal, PhaseCreationModal,
│   │   │                          #   DailyNeatOverrideModal, RestingHeartRateEntryModal, etc.)
│   │   ├─ lists/                  # Browseable lists (CalorieTarget, CardioFavourites, ...)
│   │   └─ common/                 # ConfirmActionModal, CalendarModal (shared Tracker + Ledger calendar)
│   ├─ common/                     # Shared chrome (ModalShell, AppHeader, ScreenTabs, LiveStepsCard,
│   │                              #   ActivityHubView, TrackerSelectionCard, CalendarMonthHeader,
│   │                              #   TrackerQuickDatePopover, TrackerCalorieTargetDropdown, NotchedCardSurface, CardStatSplit,
│   │                              #   FullscreenHeaderButtons, FoodTagBadges, DateInput)
│   └─ screens/                    # 5 carousel screens + PhaseDetailScreen + 3 Activity hubs (Steps/Workout/Cardio)
├─ store/
│   └─ useEnergyMapStore.ts        # Zustand store (state, actions, derived values, persistence)
├─ utils/
│   ├─ calculations/               # Core calorie formulas and related helpers
│   │   ├─ calculations.ts         # BMR, TDEE, cardio, training, TEF, AT, EPOC
│   │   ├─ calorieTargetPresentation.ts # Shared calorie-target grouping & formatting
│   │   ├─ adaptiveThermogenesis.ts
│   │   ├─ dailySnapshots.ts       # Derived snapshot builder, equality helpers + hasLoggedFood guard
│   │   ├─ dayLedgerPresentation.ts # Daily Ledger display models (read-only snapshot projections)
│   │   ├─ epoc.ts
│   │   ├─ goalAlignment.ts
│   │   ├─ phaseTargetPlanning.ts  # Target-mode planning + goal-mode projection helpers
│   │   ├─ macroRecommendations.ts
│   │   ├─ rollingEnergyBalance.ts # 3/7/14/28-day rolling energy-balance rollup
│   │   ├─ sessionCarryover.ts
│   │   └─ steps.ts
│   ├─ data/                       # Persistence, date keys, phase-log normalization
│   │   ├─ dateKeys.ts
│   │   ├─ historyDatabase.ts
│   │   ├─ phaseLogV2.ts
│   │   └─ storage.ts
│   ├─ measurements/               # Weight, body fat, and profile sanitization helpers
│   │   ├─ bodyFat.ts
│   │   ├─ profile.ts
│   │   └─ weight.ts
│   ├─ food/                       # Food presentation, tags, and AI merge/normalization helpers
│   │   ├─ aiEntryNormalization.ts # Title Case, portion recovery, spelling aliases, Atwater checks
│   │   ├─ aiFinalizedEntryState.ts # Finalized chat entry card badges/labels
│   │   ├─ aiPresentationMerge.ts  # Presentation → verified merge guardrails
│   │   ├─ foodPresentation.ts
│   │   ├─ foodTags.ts
│   │   └─ portionNormalization.ts # Portion → grams normalization + per-100g scaling
│   ├─ formatting/                 # Number/time formatting helpers
│   │   ├─ format.ts
│   │   └─ time.ts
│   ├─ phases/                     # Phase metrics helpers
│   │   └─ phases.ts
│   ├─ visuals/                    # Path, carousel, scroll, and tracker helpers
│   │   ├─ bezierPath.ts           # Bézier paths + gap-aware chart path runs
│   │   ├─ carouselLoop.ts         # Canonical swipe-shell loop math (offsets, settles, fades)
│   │   ├─ modalStack.ts           # Modal z-lane + backdrop opacity math
│   │   ├─ scroll.ts
│   │   └─ trackerHelpers.tsx
│   ├─ healthConnectWindow.ts      # Health read-window building + max-per-source step aggregation
│   ├─ platform.ts                 # Canonical platform resolution (getPlatform/isNative/isIOS/isAndroid)
│   ├─ theme.ts                    # Native theme application (per-platform appliers)
│   └─ export.ts                   # Full JSON data export
├─ services/
│   ├─ foodCatalog.ts              # SQLite local food search (sql.js)
│   ├─ foodCache.ts                # Cache dedupe/trim helpers
│   ├─ foodCloud.ts                # Supabase catalog online search
│   ├─ foodLookupContext.ts        # AI lookup context + diagnostics metadata
│   ├─ foodLookupReasons.ts        # Canonical lookup reason codes/labels
│   ├─ foodSearch.ts               # Local/online-catalog/grounded lookup orchestration
│   ├─ openFoodFacts.ts            # OpenFoodFacts barcode lookup
│   ├─ openrouter.ts               # AI food parsing client (extraction/presentation/grounding)
│   ├─ ragBudget.ts                # RAG stage timing/budget constants
│   ├─ ragChatPipeline.ts          # Extraction → retrieval → verification → presentation
│   ├─ ragTelemetry.ts             # RAG telemetry aggregation
│   ├─ barcodeScanner.ts           # Capacitor barcode-scanner wrapper
│   └─ fileShare.ts                # Export delivery (web download / native share sheet)
├─ hooks/
│   ├─ useAnimatedModal.ts         # Modal lifecycle (isOpen/isClosing/requestClose)
│   ├─ useHardwareBackButton.ts    # Android back handling (home-first + double-exit; no-op on iOS)
│   ├─ useSwipeableScreens.ts      # 5-screen looping carousel (edge peek, compositor settles)
│   ├─ useHealthConnect.ts         # Step sync (Health Connect on Android, read-only HealthKit on iOS)
│   ├─ useFirstFit.ts              # First child layout that fits its frame (GoalPlanCard, burn legend)
│   ├─ useContentRefresh.ts        # Subtle refresh cue for always-mounted dual panels
│   └─ useNetworkStatus.ts         # Online/offline detection
├─ constants/
│   ├─ appearance/                 # Backdrop styles + UI scale + motion + Home hero metric registry
│   ├─ activity/                   # Activity multipliers, presets, and Activity hero ordering (`activityHeroes.ts`)
│   ├─ cardio/                     # Cardio metadata and cadence/ambulatory flags
│   ├─ food/                       # Food category metadata + bundled foodDatabase.sqlite
│   ├─ goals/                      # Goal definitions
│   ├─ health/                     # Health-store vocabulary (status + source names)
│   ├─ meal/                       # Meal type ordering/helpers
│   ├─ nutrients/                  # Micro nutrient defs, clamps, source-scoped invariants
│   └─ phases/                     # Phase templates
└─ tests/                          # UI-tier harness only (Capacitor doubles + jsdom setup)
```

The **logic tier lives at the repo root** (`tests/**/*.test.ts`, run by `node --test`); UI specs live beside their
sources as `src/**/*.spec.{ts,tsx}` (Vitest). Offline catalog tooling sits in `scripts/food-db/`; release versioning sits in `scripts/release/bump-version.ts`.

## 🚀 Getting Started

> **Note:** the browser build (`npm run dev`) is for development and QA only. Production ships as iOS and Android apps, and the Vercel project is API-only — see [Vercel Deployment (API-only)](#vercel-deployment-api-only).

### Installation

```bash
npm install
```

### Development

```bash
npm run dev              # Vite dev server (localhost:5173, strictPort)
```

### Production Build

```bash
npm run build            # Build → dist/
npx cap sync             # Sync native projects (also updates the iOS SPM manifest)
npx cap copy android     # Web assets only, no Gradle (what CI uses)
npx cap open android     # Open in Android Studio
npx cap open ios         # Open in Xcode (macOS only)
```

### Android Releases & Versioning

- **Version bumping (`npm run version:bump`):** keeps all 5 version locations in sync in one step — `package.json`, `package-lock.json` (when present), `android/app/build.gradle` (`versionCode` + `versionName`), `ios/App/App.xcodeproj/project.pbxproj` (`CURRENT_PROJECT_VERSION` + `MARKETING_VERSION` for Debug and Release), and `APP_VERSION_LABEL` in `src/services/pushRegistration.ts` — using `versionCode = major * 10000 + minor * 100 + patch`. Accepts `patch`, `minor`, `major`, or an explicit `X.Y.Z` / `vX.Y.Z`, plus `--dry-run` and `--code <int>`.
- **Signed Release APK (`.github/workflows/android-release.yml`):** triggered automatically on `v*` tag pushes. Builds the release web bundle (asserting no dev-tools chunks or `"Dev runtime started"` leaked), derives `versionName`/`versionCode` from the tag, signs using 4 GitHub Actions repository secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`), wipes temporary signing files in an `if: always()` step, uploads a 90-day artifact, and publishes a GitHub Release with `energy-map-<tag>.apk` and categorized notes generated from Conventional Commit subjects between the previous tag and the new tag.
- **Release notes (`npm run release:notes -- <tag> [--from <tag>]`):** `scripts/release/generate-release-notes.ts` groups commits into Breaking Changes (`!`), New Features (`feat`), Fixes (`fix`), Improvements & Polish (`perf`/`style`/`revert`), Other Changes (non-conventional subjects), and a collapsed Under the Hood count for internal work (`refactor`/`docs`/`test`/`ci`/`build`/`chore`); it adds the Install line and Full Changelog compare link, and skips `chore(release)` bumps. Commit and squash-merge PR titles should stay Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `feat!:` for breaking changes).
- **Manual Dev APK (`.github/workflows/android-dev.yml`):** triggered manually (`workflow_dispatch`) from the Actions tab with an optional `publish_prerelease` toggle (default `true`). Builds with `VITE_DEV_TOOLS=true`, stamps a monotonic `versionCode` (`10000000 + run_number`) and `<version>+<short_sha>` `versionName` (rendered as `<version>+<short_sha>-debug` under `com.energymap.tracker.debug`, so it installs side-by-side with release), uploads a 30-day artifact, and optionally publishes a GitHub pre-release with auto-generated notes.

```bash
npm run version:bump -- minor   # or patch / major / 0.2.0 (add --dry-run to preview)
npm run release:notes -- v0.2.0 --from v0.1.0   # preview categorized release notes locally
git add package.json package-lock.json android/app/build.gradle ios/App/App.xcodeproj/project.pbxproj src/services/pushRegistration.ts
git commit -m "chore(release): bump version to v0.2.0"
git tag v0.2.0
git push origin main v0.2.0
```

### iOS

The `ios/` project is **Swift Package Manager native** (`ios.packageManager: "SPM"`) — every Capacitor plugin ships a `Package.swift`, so **CocoaPods is not required** and `pod install` is never run. Minimum deployment target is **iOS 16.4**, raised from iOS 15.0 when Tailwind CSS moved to v4 — v4 targets Safari 16.4+, so devices on iOS 15.0–16.3 are no longer supported (`@capacitor/barcode-scanner` itself only requires iOS 15.0).

The Android flow maps **one-to-one**; only the platform name changes:

```bash
# Android (yours)                        # iOS
npx vite build                           npm run build            # or: npx vite build
npx cap sync                             npm run ios:sync         # npm run build && npx cap sync ios
npx cap open android                     npm run ios:open         # npx cap open ios
```

Convenience scripts:

| Script | Does |
|---|---|
| `npm run ios:sync` | `vite build` + `cap sync ios` (web assets → `ios/App/App/public`, regenerates `CapApp-SPM/Package.swift`, resolves SPM deps) |
| `npm run ios:copy` | `vite build` + `cap copy ios` — web assets only, skips the plugin-manifest update. Use this for the tight JS-only loop |
| `npm run ios:open` | Opens `ios/App/App.xcodeproj` in Xcode (SPM → **no `.xcworkspace`**, that is expected) |
| `npm run ios:run` | Full headless loop: build → sync → `xcodebuild` → `simctl install` → `simctl launch` on a booted simulator |

Then press ▶ Run in Xcode, or go fully command-line:

```bash
npm run ios:run
# or by hand:
npm run build
npx cap copy ios                                            # web assets into ios/App/App/public
xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -sdk iphonesimulator -configuration Debug \
  -destination 'id=<booted simulator UDID>' build
xcrun simctl install <UDID> ios/DerivedData/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch <UDID> com.energymap.tracker
```

`ios/DerivedData` is gitignored, so nothing build-related lands in a commit. Simulator list: `xcrun simctl list devices booted`.

### Running & live-reloading on a real iPhone

Everything below needs **one** one-time setup step: an Apple ID signed into Xcode
(Xcode → Settings → Accounts) and a **Team** selected for the `App` target
(Signing & Capabilities → Automatically manage signing). The project ships with **no**
`DEVELOPMENT_TEAM`, so a device build fails until you pick one. A simulator build does
not need it.

```bash
npm run ios:device     # cap run ios — syncs, builds and installs on a selected device
npm run ios:live       # same, but the app loads the Vite dev server (live reload)
```

`ios:live` needs the dev server listening on your LAN in a second terminal:

```bash
npm run dev -- --host          # vite already has strictPort:true, so it stays on 5173
```

Then edit any JS/CSS and the iPhone reloads in place — no rebuild, no reinstall.

**Two Info.plist keys are involved in live reload over the LAN**, and this project
currently ships **neither** (the Capacitor template does not add them):

| Key | Why |
|---|---|
| `NSAppTransportSecurity` → `NSAllowsLocalNetworking` = `true` | Apple: *"controls whether App Transport Security (ATS) allows your app to connect to unqualified domains, `.local` domains, and IP addresses using IPv4 or IPv6."* Default is `NO`, so ATS blocks the plain-HTTP dev server at `http://192.168.x.x:5173`. Set it to `YES` for local development (it is the Apple-sanctioned key for exactly this; release builds talking only to `https://` endpoints can drop it again). |
| `NSLocalNetworkUsageDescription` | iOS 14+ gates local-network access behind a user prompt; this is its usage string, the same mechanism as the camera/Health descriptions already present. Add it if the device silently fails to reach the dev server. |

The alternative to the ATS key is serving the dev server over HTTPS (`npm run ios:live -- --https`), which needs a trusted certificate on the device — usually more work than one plist key.

The project deliberately keeps **production** `Info.plist` clean (nothing in the shipped app talks to a LAN host), so live reload needs this pasted into `ios/App/App/Info.plist` once, inside the top-level `<dict>`:

```xml
<key>NSAppTransportSecurity</key>
<dict>
  <key>NSAllowsLocalNetworking</key>
  <true/>
</dict>
<key>NSLocalNetworkUsageDescription</key>
<string>Energy Map connects to the local development server.</string>
```

It only relaxes ATS for **private/local** addresses — public hosts still require HTTPS — but remove it before an App Store upload unless the app genuinely uses the local network.

On the iPhone itself (first device build only):

- **Developer Mode** (iOS 16+) — Settings → Privacy & Security → Developer Mode → on → restart.
- **Trust the developer** — after the first install, Settings → General → VPN & Device Management → your Apple ID → Trust.
- Wireless deploys need the phone paired to the Mac in Finder with *"Show this iPhone when on Wi-Fi"* checked; then `npx cap run ios --list` sees it.

**HealthKit is the one capability that can be refused.** It is a paid-program capability, so a free *Personal Team* may be rejected at signing time (`Provisioning profile doesn't include the com.apple.developer.healthkit entitlement`, or Xcode naming the capability it will not enable). The app itself is fine either way — it degrades to step-sync unavailable instead of crashing — but the *build* stops. To do a free-team device build, drop the entitlement for that build only:

```bash
xcodebuild -project ios/App/App.xcodeproj -scheme App \
  -destination 'id=<device UDID>' \
  CODE_SIGN_ENTITLEMENTS=App/App/NoHealthKit.entitlements build
```

…where `NoHealthKit.entitlements` is an empty `<dict/>` plist, or simply comment out the
`CODE_SIGN_ENTITLEMENTS` line in `App.xcodeproj` (guard it with git so it is not committed).
With a paid Apple Developer Program membership, Xcode's automatic signing enables HealthKit
on the App ID for you and nothing needs removing.

Also note `com.energymap.tracker` must be **registerable by your team** — automatic signing
registers it on first use, but if that bundle ID is already taken globally, change it
(`PRODUCT_BUNDLE_IDENTIFIER`) to something personal, e.g. `com.<you>.energymap`.

For sharing a build with other testers rather than your own device, that is a different
path: archiving and uploading to **TestFlight** (needs the paid program + App Store
Connect), not `cap run`.

Notes that are easy to lose an afternoon to:

- **`npm run ios:run` needs no Xcode GUI and no Team** — a simulator build is signed ad-hoc, which is enough for the HealthKit entitlement to apply. Only *device*/App Store builds need a Team.

- **HealthKit needs a *signed* build.** The HealthKit capability is wired through `ios/App/App/App.entitlements`, which Xcode applies when signing. An unsigned build
  (`CODE_SIGNING_ALLOWED=NO`, as in the CI job) logs
  `Missing com.apple.developer.healthkit entitlement` at launch and the step-sync card
  stays hidden — by design, the hook degrades to `UNAVAILABLE` rather than crashing.
  HealthKit only needs signing; the iOS **simulator is fine** for testing it (a device
  and a paid team are not required locally).
- **Device/App Store builds** additionally need the HealthKit capability enabled for the
  App ID in the Apple Developer portal. Xcode's automatic signing does this once a team
  is selected.
- `Info.plist` carries `NSCameraUsageDescription` (barcode scanning, AI chat meal photos and
  the experimental camera pulse reading), `NSHealthShareUsageDescription` (read-only steps,
  walking distance, floors climbed, heart rate, resting heart rate, VO2 max and workouts), and
  `NSBluetoothAlwaysUsageDescription` (live HR sensors). The app never writes health data on
  iOS, so `NSHealthUpdateUsageDescription` is deliberately absent.
  iPhone orientation is locked to portrait (the UI is designed for phone portrait), iPad
  keeps all orientations.
- `ios.packageManager`, `contentInset`, `scrollEnabled`, the splash background and
  `Keyboard.autoBackdropColor` all live in `capacitor.config.json`. Two of those entries
  also affect **Android**: the root `backgroundColor` (`#0f172a`) and the `SplashScreen`
  block (dark background, `showSpinner: false`) replace the template's white, spinner-bearing
  splash. That is a deliberate, cross-platform launch-appearance change, not an iOS-only one.

### Linting & Testing

```bash
npm run lint             # ESLint check (strict — includes pre-existing advisory errors)
npm run lint:ci          # CI profile: the two advisory rules become warnings
npm run lint:fix         # Auto-fix lint issues
npm run typecheck        # tsc over src, tests, api and scripts (CI-gated)
npm run format           # Prettier formatting
npm run test             # Logic tier — node --test (tests/**)
npm run test:watch       # Logic tier (watch mode)
npm run test:coverage    # Logic tier + coverage floors
npm run test:ui          # UI tier — Vitest/jsdom (src/**/*.spec.{ts,tsx})
npm run test:ui:coverage # UI tier + coverage floors
```

## 🧭 Platform Awareness

Every platform-divergent branch resolves through **`src/utils/platform.ts`** (`getPlatform`, `isNative`, `isIOS`, `isAndroid`) instead of an inline `Capacitor.getPlatform()` comparison. The helpers read the bridge lazily — never at module scope, so a value can never be frozen before the native bridge boots — and `isIOS()`/`isAndroid()` are additionally native-gated, so a browser can never unlock a native-only plugin API.

What actually differs, and where each difference is owned:

| Concern | Android | iOS | Owner |
|---|---|---|---|
| Status bar | WebView **inset** below an opaque bar painted with the theme colour | WebView **overlays** the bar; the app's own vignette plus `env(safe-area-inset-*)` insets do the work | `utils/theme.ts` |
| Navigation-bar theming | transparent + theme colour | not applicable | `utils/theme.ts` |
| Keyboard style | not applicable | `Keyboard.setStyle` is an iOS-only API | `utils/theme.ts` |
| Keyboard resize/scroll | handled natively | `setResizeMode` / `setScroll` are iOS-only APIs | `main.tsx` |
| Context-menu suppression | suppresses the broken WebView menu | **not** applied — it would remove the long-press callout/copy-paste in inputs | `main.tsx` |
| Hardware back button | modal → Home → double-press to exit | the `backButton` event does not exist; nothing is registered | `hooks/useHardwareBackButton.ts` |
| Step sync | Health Connect (read; write scope only for the debug test helper) | HealthKit (read-only) | `hooks/useHealthConnect.ts` |
| File export | Full export → public Documents folder (or share sheet) | Share sheet only | `services/fileShare.ts` |

**Rule:** new platform branches must consume the helpers and only call APIs the platform actually owns. Gating beats `try`/`catch` here — an `await` that always rejects is a silent failure on every launch rather than a bug anybody notices.

## 🔄 Key Patterns

### Zustand Subscriptions

Always use selective subscriptions with `shallow` comparison:

```javascript
const { bmr, userData } = useEnergyMapStore(
  (state) => ({ bmr: state.bmr, userData: state.userData }),
  shallow
);
```

### Store Actions

All mutations go through `updateUserData()`:

```javascript
myAction: (param) => {
  updateUserData(set, get, (prev) => ({
    ...prev,
    myField: value,
  }));
},
```

### Modal Lifecycle

Use `useAnimatedModal()` hook:

```javascript
const myModal = useAnimatedModal();
<MyModal isOpen={myModal.isOpen} isClosing={myModal.isClosing} onClose={myModal.requestClose} />
```

### Calculations

Use centralized functions from `utils/calculations/calculations.ts`:

```javascript
const bmr = calculateBMR(userData);
const breakdown = calculateCalorieBreakdown({ userData, steps, isTrainingDay, tefContext });
const tdee = breakdown.total;
```

Phase creation planning/projection helpers live in `utils/calculations/phaseTargetPlanning.ts`:

```javascript
const targetPlan = estimateRequiredDailyEnergyDelta({...});
const dateBands = buildFeasibleDateBands({...});
const targetPayload = deriveTargetCreationModePayload({...});
const goalProjection = estimateGoalModeProjection({...});
```

Important contract notes:
- Canonical combined metric key is `weight_and_body_fat` (legacy `weight_and_bodyFat` is normalized for compatibility).
- `estimateGoalModeProjection(...)` exposes `predictedWeightDeltaPercent` (weight-relative % change, **not** body-fat-% change).
- `buildFeasibleDateBands(...)` is summary-first (`strictCount`, `lenientCount`, `feasibleMinDateKey`, `feasibleMaxDateKey`, day-span ranges). Per-day arrays are opt-in via `includeDateKeys` / `includeEvaluations`.
- Planning helpers support optional diagnostics sink: pass `diagnostics` object and read `diagnostics.errorCode` (`MISSING_DATE`, `INVALID_DATE_RANGE`, `NO_METRIC_INPUT`, `INVALID_DATE_WINDOW`).

### Theme System

Always use semantic tokens and accent colors:

```javascript
// ✅ CORRECT
className="bg-surface text-foreground"
className="bg-accent-blue/20 text-accent-red"

// ❌ WRONG
className="bg-slate-800 text-white"
className="text-blue-400"
```

### Touch-First Interactions

Always gate hover states to desktop:

```javascript
// ✅ CORRECT
className="md:hover:bg-blue-600 press-feedback focus-ring"

// ❌ WRONG
className="hover:bg-blue-600"
```

### Performance Budgets

The app ships native-only, so cold-start JS and per-frame render cost are the two budgets that matter. The rules below are enforced conventions (see `docs/agents/architecture-and-store.md`, `docs/agents/screens-and-cards.md`, `docs/agents/calculations.md`, `docs/agents/modals.md`, and `docs/agents/storage-and-schemas.md` for the full contracts):

- **Boot-critical bundle:** heavy modals are `React.lazy`-loaded behind `isOpen || isClosing` mount guards (including the shared `CalendarModal`, `FoodPortionModal` and `MacroPickerModal`), and the barcode scanner's web-only html5-qrcode engine stays in its own async chunk — never in the eagerly-loaded capacitor chunk. The entry is ~622 kB minified (~160 kB gzip), and the full `modulepreload` set (React, Framer Motion, store, Dexie, Capacitor, Lucide, ModalShell) is ~1.1 MB minified.
- **Screens are `React.memo`-wrapped with reference-stable props**, and screen-level math (Calorie Map per-range TDEE, Home hero TDEE/EPOC, Insights AT preview) lives behind `useMemo` keyed on real inputs — never inline in a render body.
- **TDEE breakdowns are O(today), not O(all history):** the EPOC carryover allocator pre-filters sessions by date distance (`MAX_EPOC_CARRYOVER_WINDOW_MINUTES`), and `deriveState` caches the date-scoped session burns per sessions/profile reference.
- **Step provenance is resolved once:** `resolveStepInputForDate` can inject today's Calorie Target estimate behind an opt-in, freezes a `calorie_target` day into its snapshot, and still exposes `trackedSteps` so estimates never masquerade as pedometer data.
- **Persistence is identity-diffed on both scopes:** history fields diff per reference + per shard, and the profile gates its `JSON.stringify` on per-field reference movement — an unchanged payload costs no serialization on the 1s debounced save.
- **High-frequency input never writes the store per frame:** the weight/body-fat entry wheels relay drafts on a settle debounce (Save passes the live value), and the Settings smoothing-window slider commits on release.
- **The food catalog warms up during idle time** (`hooks/useFoodCatalogWarmUp.ts`, dynamic import only), so the first Food Search open does not pay the sql.js WASM compile + SQLite parse.

## 💾 Storage Architecture

### Split Persistence

| Key | Storage | Contents |
|-----|---------|----------|
| `energyMapData_profile` | Preferences | Settings, user stats, preferences |
| Dexie `historyDocuments` | IndexedDB | Timeline data sharded by history field |
| `energyMapLastSelectedCardioType` | Preferences | Last selected cardio type (hydration optimization) |

### Dexie History Fields

- `weightEntries`, `bodyFatEntries`, `stepEntries`
- `nutritionData`, `phaseLogV2`, `cardioSessions`, `trainingSessions`
- `cachedFoods`, `heartRateEntries` (sharded by date: `heartRateEntries:YYYY-MM-DD`)
- `dailySnapshots` and `dailyNeatOverrides` (sharded by date: `dailySnapshots:YYYY-MM-DD`, `dailyNeatOverrides:YYYY-MM-DD`)

### Daily NEAT Overrides

Set a day-specific NEAT activity multiplier without touching global Settings. The override applies override-first in `calculateCalorieBreakdown` for the resolved date only (clamped 0.1–1.0 via `clampCustomActivityMultiplier()`). Writes go through the store action `setDailyNeatOverride(dateKey, overrideOrNull)`. Home entry point: in the hero's "Today's Activity Burn", tap the NEAT metric block (`onOpenDailyActivityOverride`) to open `DailyNeatOverrideModal`; the "~X% of daily TDEE" pill (`onOpenTodayBreakdown`) opens today's `CalorieBreakdownModal`.

### Daily Snapshots

Snapshot source-of-truth is **derived** (never manually authored). Auto-triggers on:
- Hydration (seed yesterday + today)
- Mutation (food, steps, cardio, training)
- Day rollover caught by app resume

Snapshots include denormalized `goalAtSnapshot` for historical analysis.

## 🔗 Integrations

### Online Catalog Search + OpenFoodFacts Barcode

Online text search queries the curated Supabase catalog (seeded from `calorieintaketracker-db-pipeline`) through the Vercel proxy — FoodData Central is never called at runtime anymore. Barcode lookup remains OpenFoodFacts-backed.

```javascript
import { searchFoods as searchOnlineFoods } from './services/foodCloud';
import { searchBarcode } from './services/openFoodFacts';

const results = await searchOnlineFoods('chicken breast');
const food = await searchBarcode('012345678901');
```

**Configuration:**
- `VITE_FOODS_API_BASE` (default: `https://calorieintaketracker.vercel.app/api/foods`); the legacy `VITE_USDA_API_BASE` is still honored, and `/api/usda` remains served as an alias for already-shipped builds
- `VITE_OPENFOODFACTS_API_BASE` (default: `https://calorieintaketracker.vercel.app/api/openfoodfacts`)
- Server-side (Vercel): `SUPABASE_URL` + `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) — required, **read-only**: RLS grants public SELECT on `public.foods` and the search RPCs are EXECUTE-granted to anon. The `SUPABASE_SERVICE_ROLE_KEY` is never used in this deploy — it belongs to the pipeline seeder only. Optional `OPENFOODFACTS_USER_AGENT` / `OPENFOODFACTS_API_BASE`. The `USDA_API_KEY` / `USDA_USER_AGENT` vars are obsolete.

### OpenRouter AI Parsing

OpenRouter food parsing via `api/openrouter.ts` (server-side key handling).


```javascript
import { sendOpenRouterExtraction } from './services/openrouter';
const parsed = await sendOpenRouterExtraction({
  message: '2 chicken breasts, cup of rice, tablespoon olive oil',
});
```

### Local Food Catalog (SQLite)

13k+ foods indexed in SQLite, queried at runtime via `sql.js` WASM.

```javascript
import { searchFoods, getFoodById } from './services/foodCatalog';
const results = await searchFoods({ query: 'chicken', category: 'Meat', limit: 50 });
```

### Step Sync (Android Health Connect + iOS HealthKit)

Native step data sync via `@capgo/capacitor-health` on **both** native platforms — Health Connect on Android, HealthKit on iOS.

```javascript
const health = useHealthConnect();
// Returns: { status, steps, lastSynced, isLoading, error, connect, refresh, disconnect, openSettings, writeTestData }
```

- Reads are **today-scoped** (local midnight → now) so previous-day steps never leak into today's live count; the plugin's rolling-24h default is only a degraded fallback.
- Samples are deduped **max-per-source** (iPhone + Apple Watch, or Samsung Health + Google Fit, both record the same walk — summing them would double count).
- iOS is **read-only**: no `NSHealthUpdateUsageDescription`, no write scope, and `writeTestData` / `openSettings` are Android-only.
- HealthKit is the one place the two APIs genuinely disagree: it never reveals whether **read** access was granted. The plugin maps `getRequestStatusForAuthorization`, so `checkAuthorization` answers *"has the user already been asked?"* — which is what `initialize()` needs to avoid re-prompting on every launch. A user who denied access still reads back as authorized and simply gets zero samples; that is a HealthKit limitation, not an app bug.
- Status vocabulary and the brand name live in `src/constants/health/healthSources.ts` (`HealthConnectStatus`, `getHealthSourceName()` → "Health Connect" / "Apple Health"), shared by the hook and the screen so the copy cannot drift.

### File Delivery (Export)

`utils/export.ts` builds the JSON payload and hands it to `services/fileShare.ts`, which picks the platform's mechanism:

```javascript
import { saveTextFile, saveTextFileToDevice } from './services/fileShare';
// Export: Android Documents, iOS share sheet, web download.
await saveTextFileToDevice({ fileName: 'energy-map.json', content: json, mimeType: 'application/json' });
// Share: share sheet on native, download on web.
await saveTextFile({ fileName: 'energy-map.json', content: json, mimeType: 'application/json' });
// → { success, method: 'download' | 'share' | 'saved' | 'none', fileName, uri?, canceled?, error? }
```

An anchor `download` click is a **silent no-op inside a native WebView** (neither WKWebView nor the Android WebView implements it), so on native the payload is written to the app's Cache directory and handed to the OS share sheet instead. On Android 11+, a full export is written straight into the public Documents folder and the status line reports it as saved; Android 10 and older fall back to the share sheet. The plugin modules are imported dynamically so the web bundle never ships native-only code.

### Notifications (Layer 1 Local + Layer 2 Remote Push)

- **Layer 1 (`@capacitor/local-notifications`):** All personal reminders, phase milestones, weekly rolling-balance digests, Smart AT unlock alerts, EPOC refuel prompts, unimported health-workout alerts, and live BLE HR recording guards are planned and scheduled **on-device** (`utils/notifications/notificationPlanner.ts` + `services/notifications.ts` + `hooks/useNotifications.ts`). Works 100% offline with quiet hours, smart suppression when already logged, and a 60-item cap under iOS's 64-notification limit. Android starts with inexact alarms and upgrades to exact scheduling only after the user grants **Alarms & reminders** (`SCHEDULE_EXACT_ALARM` is merged from the plugin, never requested by the app). Configured in **Settings → Notifications**.
- **Layer 2 (`@capacitor/push-notifications`):** Optional opt-in for anonymous app & food-catalog announcements. Registers only a random device `installation_id` UUID, platform (`ios`/`android`), push token, and topic list via Upstash-rate-limited `api/push/register.ts` / `api/push/unregister.ts`, which invoke narrow `SECURITY DEFINER` RPCs (`register_push_device` / `unregister_push_device`) using `SUPABASE_ANON_KEY` + server-only `PUSH_RPC_SECRET` (`scripts/push/push_devices.sql`). `SUPABASE_SERVICE_ROLE_KEY` stays off Vercel and is used only locally by `scripts/push/send-announcement.ts`.
  - **Android (FCM):** place `google-services.json` in `android/app/` (applied conditionally by `android/app/build.gradle`).
  - **iOS (APNs):** enable **+ Capability → Push Notifications** in Xcode on signed release builds (`AppDelegate.swift` forwards token callbacks to Capacitor).

## 📊 Calorie Calculation System

### Key Formulas

| Calculation | Function | Details |
|------------|----------|---------|
| BMR | `calculateBMR(userData)` | Mifflin-St Jeor; upgrades to Katch-McArdle with valid body fat |
| Step Calories | `getStepDetails(steps, userData, options)` | Net walking model (pace × distance) + synced flights, with a custom/auto stride and cardio overlap deduction |
| Step Input | `resolveStepInputForDate({...})` | Single source for TDEE/snapshot steps + `stepSource` provenance (tracked vs injected Calorie Target estimate) |
| Cardio | `calculateCardioCalories(session, userData, cardioTypes)` | MET-based or heart rate formula |
| Training EPOC | `resolveTrainingSessionEpoc({...})` | Post-exercise burn + carryover window |
| Cardio EPOC | `resolveCardioSessionEpoc({...})` | Post-exercise burn + carryover window |
| Breakdown | `calculateCalorieBreakdown({...})` | Full TDEE with all components & diagnostics |
| Smart TEF | `calculateTefFromMacros({...})` | Protein×25% + Carbs×8% + Fats×2% |
| Adaptive Thermogenesis | `computeAdaptiveThermogenesis({...})` | Bounded ±300 kcal/day correction |

All formulas are **centralized** in `utils/calculations/calculations.ts`. Never duplicate or inline calculations.

Target/goal phase planning helpers are centralized in `utils/calculations/phaseTargetPlanning.ts`, including:
- `estimateRequiredDailyEnergyDelta(...)`
- `buildFeasibleDateBands(...)`
- `deriveTargetCreationModePayload(...)`
- `estimateGoalModeProjection(...)`

## 🎨 Theme System

### 8 Theme Modes

- **Auto (default):** Follows system `prefers-color-scheme`, real-time updates
- **Dark:** Slate 900 background (default; uses `:root`, no class)
- **Light:** Slate 100 background, dark text
- **Darker (AMOLED):** Pure black (#000000)
- **Forest:** Deep evergreen surfaces with crisp botanical accents (dark)
- **Dawn:** Warm paper surfaces with earthy, high-contrast accents (light)
- **Dusk:** Plum shadows with ember highlights for a softer night mode (dark)
- **Midnight:** Near-black navy with clear arctic-blue instrumentation (dark)

Theme keys, CSS classes and native colors are defined together in `SettingsModal` (`THEME_OPTIONS`), `utils/theme.ts` (`THEME_CONFIG` / `NATIVE_THEME_RGB` / `getThemeClass`) and `index.css` (`.theme-*` blocks).

**Screen background** is a separate preference (`userData.backdropStyle`, Settings → Appearance → Background): **Spotlight** (default — a primary zenith halo over a dissolving dot matrix), **Gradient** (the original diagonal slate wash) or **Plain** (flat theme background). `App.tsx` publishes it as `data-backdrop` on `<html>`; all three variants resolve from the active theme's tokens, so adding a theme does not require new backdrop artwork.

### Semantic Tokens

| Token | Use | Light | Dark |
|-------|-----|-------|------|
| `bg-background` | Primary background | Slate 100 | Slate 900 |
| `bg-surface` | Secondary surface | White | Slate 800 |
| `bg-surface-highlight` | Elevated surface | Slate 200 | Slate 700 |
| `text-foreground` | Primary text | Slate 900 | White |
| `text-muted` | Secondary text | Slate 500 | Slate 400 |
| `border-border` | Dividers / borders | Slate 200 | Slate 700 |
| `bg-primary`, `text-primary-foreground` | Primary action | Blue | Blue |

The remaining themes override the same variables with their own palettes.

### Accent Colors (14 flavors)

`accent-blue`, `accent-red`, `accent-green`, `accent-yellow`, `accent-orange`, `accent-purple`, `accent-lime`, `accent-emerald`, `accent-amber`, `accent-slate`, `accent-indigo`, `accent-pink`, `accent-teal`, `accent-coral`

Each theme hardcodes its own accent values, so the shade differs per theme: dark / AMOLED use 500-level, light uses 600-level, forest and midnight use 400-level, dusk uses 300-level, and dawn uses 700-level. (`accent-teal` = carbs and EPOC; `accent-coral` = adaptive thermogenesis correction.)

## ⚠️ Common Pitfalls

1. **Never hardcode colors** — Use semantic tokens (`bg-surface`, `text-foreground`) and accent colors
2. **Subscriptions must use `shallow`** — Prevents unnecessary re-renders on store updates
3. **Async storage is always awaited** — `Preferences.get()`/`.set()` are async
4. **Do not duplicate calculations** — Always consume from store or `utils/calculations/calculations.ts`
5. **Save debounce is critical** — Removing 1-second debounce causes UI freezes on large JSON writes
6. **Modal close must use `requestClose()`** — `forceClose()` skips exit animations
7. **Always use the `dateKeys` helpers** — Avoid ad-hoc `toISOString().split('T')[0]` for date keys (see `utils/data/dateKeys.ts`)
8. **No bare `hover:` classes** — Always gate to desktop with `md:hover:`
9. **Preserve session timing fields** — `startTime`, `startedAt`, `endedAt` are used for carryover/boundary logic
10. **Daily snapshots are derived cache** — Never manually edit; always use `upsertDailySnapshot(...)`
11. **Ledger/tracker surfaces are read-only projections** — `DayLedger*`, the tracker charts and `TrackerSelectionCard` never mutate snapshots; missing days are unavailable rather than zero-filled, and snapshots with no logged food (`intake <= 0`) keep their TDEE/activity history without reporting a fake deficit or entering balance/Smart AT averages
12. **Platform branches go through `utils/platform.ts`** — Never hand-write `Capacitor.getPlatform()` comparisons, and only call the plugin APIs the platform actually owns
13. **Step estimates are labelled and frozen** — `resolveStepInputForDate` is the only step resolver; injected Calorie-Target steps must render with `Est.` provenance and be recorded as `stepSource: 'calorie_target'` in that day's snapshot
14. **Calendar cells show progress, not verdicts** — `HeroProgressOutline` rims only; the on-target verdict belongs in the Day Preview, and future dates are never selectable
15. **Backdrop and modal entrance are contracts** — `backdropStyle` is a `data-backdrop` preference over theme tokens, and `ModalShell`'s staged `prepare → entering → entered` lifecycle must not be bypassed

## 🔧 Configuration

### Environment Variables

```env
VITE_OPENFOODFACTS_API_BASE=https://your-vercel-url/api/openfoodfacts
VITE_FOODS_API_BASE=https://your-vercel-url/api/foods
VITE_OPENROUTER_API_BASE=https://your-vercel-url/api/openrouter
VITE_PUSH_API_BASE=https://your-vercel-url/api/push
# Enabled by default; set to false to opt out to the legacy single-call path
VITE_AI_CHAT_RAG_ENABLED=true
OPENROUTER_API_KEY=your_openrouter_key
OPENROUTER_MODEL=openai/gpt-4.1-mini
OPENROUTER_GROUNDING_MODEL=openai/gpt-4.1-mini
# Comma-separated automatic fallbacks for rate limits, outages, and refusals
OPENROUTER_FALLBACK_MODELS=provider/fallback-model
# Optional fallback override for grounding_lookup; defaults to OPENROUTER_FALLBACK_MODELS
OPENROUTER_GROUNDING_FALLBACK_MODELS=
# Optional client-side override for grounded lookup calls only
VITE_OPENROUTER_GROUNDING_MODEL=openai/gpt-4.1-mini

# OpenRouter proxy security controls (api/openrouter.ts)
# Comma-separated list of allowed browser origins
ALLOWED_ORIGINS=https://your-app.example

# Optional per-mode output token budgets
OPENROUTER_MAX_TOKENS_EXTRACTION=2400
OPENROUTER_MAX_TOKENS_PRESENTATION=1600
OPENROUTER_MAX_TOKENS_GROUNDING=800

# Per-IP rate limiting for api/openrouter.ts. REQUIRED in production: without
# BOTH Upstash values the limiter is skipped and the paid LLM endpoint is open.
UPSTASH_REDIS_REST_URL=https://your-db.upstash.io
UPSTASH_REDIS_REST_TOKEN=your_upstash_rest_token
# 15/min mirrors the client-side budget (CLIENT_RATE_LIMIT_MAX_REQUESTS_PER_WINDOW)
OPENROUTER_RATE_LIMIT_MAX_REQUESTS=15
OPENROUTER_RATE_LIMIT_WINDOW_SECONDS=60
# true = fail closed if limiter backend is unavailable
OPENROUTER_RATE_LIMIT_FAIL_CLOSED=true

# Optional Layer 2 remote push registration (api/push/register.ts & unregister.ts)
# Server-side only; verified inside private.push_config by SECURITY DEFINER RPCs.
# SUPABASE_SERVICE_ROLE_KEY NEVER lives on Vercel.
PUSH_RPC_SECRET=replace_with_strong_random_secret
PUSH_RATE_LIMIT_MAX_REQUESTS=20
PUSH_RATE_LIMIT_WINDOW_SECONDS=60
PUSH_RATE_LIMIT_FAIL_CLOSED=true

# Maintainer-only local dispatch script (scripts/push/send-announcement.ts — never deploy to Vercel)
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
FCM_SERVICE_ACCOUNT_JSON=
APNS_KEY_P8=
APNS_KEY_ID=
APNS_TEAM_ID=
APNS_BUNDLE_ID=com.energymap.tracker
APNS_USE_SANDBOX=false
```

### OpenRouter Proxy Security Notes

- `api/openrouter.ts` applies an origin allowlist when `ALLOWED_ORIGINS` is set.
- Request payloads are bounded (`messages` item count and serialized payload size).
- **Per-IP throttling is the only control that actually bounds spend.** It needs BOTH `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`; with either missing the limiter is skipped entirely, so an unconfigured deployment lets any caller spend your OpenRouter credits.
- The bucket key comes from `x-real-ip`, falling back to the **last** `x-forwarded-for` hop. `x-forwarded-for` is a client-appendable list, so its first entry can be forged: keying on it would let a caller mint a fresh bucket per request and bypass the limit.
- The origin allowlist is **not** a security boundary: any HTTP client can forge `Origin`, and the native app itself runs from `capacitor://localhost` / `https://localhost`. Both are always allowed, alongside `http://localhost:*` and `127.0.0.1` for local dev.
- Keep `OPENROUTER_RATE_LIMIT_FAIL_CLOSED=true` so an Upstash outage tightens rather than removes the limit.
- See [`SECURITY.md`](SECURITY.md) for the full threat model, scope, accepted limitations and the private vulnerability-reporting process.

### Vercel Deployment (API-only)

The Vercel project deploys **only** the serverless functions under `api/` - there is no web app. the 404s come from a `routes` block alone (`/api/(.*)` proxied to the function, `/(.*)` returning `status: 404`), and routing is evaluated **before** file serving, so every non-API path 404s regardless of what the build produced. Do **not** re-add `framework` / `buildCommand` / `outputDirectory` overrides to `vercel.json` - setting them (even to `null`) stopped the deployment from landing at all, and they are unnecessary because the router never serves the build output. The native app bundles `dist/` itself through `npx cap sync`, so it never depends on this deployment for anything except `/api/*`.

> **Do not rename, move or delete this project.** `https://calorieintaketracker.vercel.app` is the baked-in default base URL for `/api/foods`, `/api/openfoodfacts` and `/api/openrouter`, and `/api/usda` exists purely as a legacy alias for already-shipped builds. Changing the domain breaks online search, barcode lookup and AI chat in every installed app until users update.

```bash
vercel env pull   # pull the linked project env into .env.local
vercel dev        # run the api/ functions locally
vercel --prod     # deploy the API only
```

### Capacitor Config

```javascript
// capacitor.config.json
{
  "appId": "com.energymap.tracker",
  "webDir": "dist",
  "// ... more config"
}
```

### Vite Config

Vite 8 builds with **Rolldown**, which requires the **function** form of `manualChunks`. The old object-map form throws `manualChunks is not a function` and stops `dist/index.html` from being emitted, which silently breaks `npx cap sync`:

```javascript
// vite.config.ts
manualChunks(id) {
  if (id.includes('node_modules')) {
    if (id.includes('/react/') || id.includes('/react-dom/')) return 'chunk-react';
    if (id.includes('/framer-motion/')) return 'chunk-framer-motion';
    if (id.includes('/zustand/')) return 'chunk-zustand';
    // Web-only scanner engine: must stay its own async chunk.
    if (id.includes('/html5-qrcode/')) return 'chunk-html5-qrcode';
    // These plugins must stay lazy/dynamic: no shared capacitor chunk.
    if (id.includes('/@capacitor/barcode-scanner')) return undefined;
    if (id.includes('/@capacitor-community/')) return undefined;
    if (
      id.includes('/@capacitor/local-notifications') ||
      id.includes('/@capacitor/push-notifications')
    ) {
      return undefined;
    }
    if (
      id.includes('/@capacitor/') ||
      id.includes('/@capgo/capacitor-health') ||
      id.includes('/@capgo/capacitor-navigation-bar')
    ) {
      return 'chunk-capacitor';
    }
    if (id.includes('/lucide-react/')) return 'chunk-lucide';
    if (id.includes('/dexie/')) return 'chunk-dexie';
    if (id.includes('/sql.js/')) return 'chunk-sql-vendor';
  }

  if (id.includes('/src/services/foodCatalog.ts')) return 'chunk-food-catalog';
  if (id.includes('/src/services/openrouter.ts')) return 'chunk-openrouter';

  return undefined;
}
```

CI asserts that `dist/index.html` plus the expected `chunk-*` vendor bundles are actually emitted, which is what guards this regression.

### Bundle Notes

- Heavy surfaces are emitted as their own chunks (`FoodSearchModal` ~237 kB, `useEnergyMapStore` ~169 kB, `chunk-framer-motion` ~135 kB, `chunk-react` ~130 kB, `chunk-dexie` ~93 kB, `SettingsModal` ~94 kB, `WeightTrackerModal`/`BodyFatTrackerModal` ~38 kB each, `chunk-capacitor` ~24 kB, `heartRate` ~22 kB, …) next to the `chunk-*` vendor split.
- In current local runs the main `index` entry is ~622 kB pre-gzip (~160 kB gzip); the full boot `modulepreload` set is ~1.1 MB pre-gzip.
- The html5-qrcode engine is emitted as its own ~360 kB chunk and is only fetched for a web-platform scan.
- Large assets remain separate from JS chunks:
  - `foodDatabase.sqlite` (~2.2 MB)
  - `sql-wasm.wasm` (~660 kB)
- The SQLite database is fetched on first catalog use and then held in memory by `sql.js` for runtime queries.

## 📝 Testing

Two tiers run side by side and never see each other's files — see `tests/README.md` for the full guide.

**Logic tier — `node --test` over `tests/**/*.test.ts`** (1,090 tests in 114 files, ESM):

```bash
npm test                 # run once
npm run test:watch       # watch mode
npm run test:coverage    # + line/branch/function floors (75 / 63 / 75)
```

Covers the calorie stack (BMR, TDEE, cardio, training, TEF, AT, EPOC), storage (persistence split, Dexie sharding, store day turnover), API handler contracts, and the pure utilities (steps, weight/body fat averages, phases, snapshots, date keys, carousel loop math, chart gap tiering).

**UI tier — Vitest + jsdom over `src/**/*.spec.{ts,tsx}`** (103 spec files; 1,082 passing + 1 expected failure documenting a known defect):

```bash
npm run test:ui
npm run test:ui:coverage
```

Mounts the real orchestrator against the real store, plus the tracker modals, the shared `TrackerSelectionCard`, the header/tab-bar chrome, and the Capacitor plugin bridges (barcode scanner, back button, health sync, file share, theme/platform) against module-boundary doubles.

`npm run lint` is the strict profile and currently reports 41 problems (36 errors, 5 warnings); `npm run lint:ci` downgrades only the two React-Compiler-era advisory rules (27 `set-state-in-effect` + 9 `preserve-manual-memoization` errors) to warnings and is what CI gates on. CI (`.github/workflows/ci.yml`) runs a `verify` job (`npm ci` → lint → logic coverage → UI tests → build + bundle assertion → `cap copy android`) and an `ios` job that compiles the Xcode project with every Capacitor plugin linked through SPM.

## 📖 Additional Resources

- See `AGENTS.md` (and the topic guides under `docs/agents/`) for comprehensive architecture & implementation guidelines
- `utils/calculations/calculations.ts` — Comment-heavy calorie formula reference
- `constants/cardio/cardioTypes.ts` — Cardio metadata reference
- `store/useEnergyMapStore.ts` — Store structure & action patterns
- `tests/README.md` — Two-tier test guide (logic vs UI), coverage baselines and CI
- [`SECURITY.md`](SECURITY.md) — Vulnerability disclosure policy, implemented controls, accepted limitations and the deployment hardening checklist
- `tests/` — Working examples of utility usage & calculation validation
- `.github/assets/` — README screenshots (captured on Android / Galaxy S23 Ultra)

---

**Last Updated:** December 2026
