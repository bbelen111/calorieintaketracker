# Unified Calorie Target Hub (Calorie Map) — Design Spec

**Date:** 2026-12-29  
**Scope:** Project (cross-cutting redesign across store defaults, step/target resolution, `CalorieMapModal`, `TrackerScreen`, `HomeScreen`, `CalorieBreakdownModal`, `SettingsModal`, `MacroPickerModal`, removal of `CalorieTargetModal` & `TrackerCalorieTargetDropdown`, tests, and topic docs)

## Intent & Why

Today, selecting a calorie target really means selecting **which step assumption prices today's target** (Live Steps, Daily Step Goal, 7d/30d/12m Average Steps, or a custom Step Range) — because BMR, NEAT, workouts, cardio, EPOC, TEF, and goal/phase deltas are already fixed by the user's profile and logs.

Right now that control feels scattered and bolted on:
- There is no single home: it exists across `TrackerCalorieTargetDropdown`, `CalorieTargetModal`, `StepRangesModal`, `CalorieMapModal`, `MacroPickerModal`, and two separate Settings sections (`Food & Nutrition` for the active target, `Activity & Steps` for step ranges and the `injectCalorieTargetStepsToTdee` toggle).
- The default selection is a static `12k` step range (`DEFAULT_CALORIE_TARGET_SELECTION`), even though the user wants their target to reflect actual TDEE (**Live Steps**).
- Changing the target happens rarely (typically only when planning ahead for a day's steps or when Health sync isn't available), so a prominent dropdown box on `TrackerScreen` feels like an afterthought.
- `injectCalorieTargetStepsToTdee` forces users to manage a confusing toggle that can silently overwrite real end-of-day expenditure with a planned step estimate.

This redesign gives calorie target selection **one canonical home** (**Calorie Map**), defaults to **Live Steps**, adopts a **Planned target, real ledger** model that eliminates the inject toggle, and cleans up every surrounding surface.

## Goals

- Make **Calorie Map** (`CalorieMapModal`) the single, unmistakable home for selecting the active target basis and managing step ranges.
- Default `calorieTargetSelection` to **Live Steps** (`type: 'live_steps'`).
- Adopt **Option A ("Planned target, real ledger")**:
  - When Health sync is connected and a **planned** target is active (Step Goal, Average Steps, or Step Range), today's **eating target** prices off `max(liveSteps, plannedSteps)` so users can plan meals ahead without ever being capped below what they actually walked.
  - Today's **TDEE, Activity Burn, and Daily Ledger snapshot** always stay anchored to real synced steps when Health sync is connected.
  - When Health sync is **disconnected** (no live steps available), the active/fallback planned target automatically fills today's target **and** today's TDEE marked `Est.` — removing the need for `injectCalorieTargetStepsToTdee`.
- Keep all existing target modes (**Live Steps**, **Daily Step Goal**, **7d / 30d / 12m Average Steps**, and **Step Ranges** with pinning).
- Remove redundant UI chrome: `TrackerCalorieTargetDropdown`, `CalorieTargetModal`, and the `injectCalorieTargetStepsToTdee` user toggle.
- Replace Tracker's bolted-on `Active target` box with a quiet, inline tappable status cue beneath `of <min>–<max>` that opens Calorie Map directly (and stays read-only `Saved target` on past days with saved snapshots).
- Reuse the existing `CalorieBreakdownModal` everywhere — including from Calorie Map cards and Step Estimator — adding only an optional **Change Target** button that opens Calorie Map (or pops back if Calorie Map is already underneath).

## Non-Goals

- No change to underlying BMR, NEAT, TEF, EPOC, step burn, cardio overlap deduction, adaptive thermogenesis, or goal/phase delta formulas.
- No change to historical snapshot semantics: past days keep their frozen `stepSource`, `stepCount`, `stepSourceLabel`, and `targetCalories`.
- No removal or simplification of `StepRangesModal` builder capabilities (Exact / Range / Under / Over modes, ±1,000 steppers, presets, active-range lock protection).
- No manual typing of daily steps anywhere (steps continue to come strictly from Health Connect / Apple Health).
- No change to `GoalModal` or phase goal-lock behavior (`isGoalLockedByActivePhase`).

## Anti-Goals (Failure Modes to Avoid)

- Leaving a second target picker anywhere (e.g. keeping `CalorieTargetModal` or a Tracker dropdown "just in case").
- Faking a user's real end-of-day Daily Ledger, Rolling Energy Balance, or Adaptive Thermogenesis with planned steps when Health sync is connected.
- Introducing a modal stack loop between `CalorieMapModal`, `CalorieBreakdownModal`, and `StepRangesModal`.
- Breaking `React.memo` stability on carousel screens or losing the remaining 5 `[data-day-swap]` blocks on `TrackerScreen` (removing the `Active target` box intentionally drops the count from 6 to 5).
- Re-introducing horizontal range sliders inside `StepEstimatorCard` (it intentionally uses tap-only ±1k steppers and a vertical wheel picker so it never fights horizontal screen swipes).

## Constraints

- **Colors & tokens:** Semantic and `accent-*` tokens only (no hardcoded palette utilities like `bg-slate-*` or `text-blue-*`).
- **Touch & mobile:** Gate hover states with `md:hover:` / `md:group-hover:`; reuse `press-feedback`, `pressable-card`, `pressable-inline`, `focus-ring`; target 360–390px viewports respecting `var(--sat)` / `var(--sab)`.
- **Scale & motion:** Respect `--font-scale` / `--density`; register any new `text-[Npx]` / `text-[Nrem]` classes in `src/index.css`; read motion only via `prefersReducedMotion()` / `useReducedMotionPreference()` / `resolveScrollBehavior()`.
- **Units & dates:** Format energy/steps/distance only via `useUnits()` / `unitFormatter.ts`; use `utils/data/dateKeys.ts` (never `toISOString().split('T')[0]`); gate platform checks via `utils/platform.ts`.
- **TypeScript & ESM:** Strict `.ts`/`.tsx` with `import type`, no `any`/`@ts-*`/enums/namespaces, real `.ts`/`.tsx` extensions on relative imports.
- **Chunking & lazy loading:** Keep `CalorieMapModal` lazy-loaded in `EnergyMapCalculator.tsx` gated by `isOpen || isClosing`.

## Approaches Considered

1. **Approach 1 — Unify into Calorie Map as the Target Hub *(Chosen)***
   - Turns `CalorieMapModal` into the single canonical home for target selection, step ranges, and the Step Estimator. Removes `CalorieTargetModal` and `TrackerCalorieTargetDropdown`. Every entry point (Tracker cue, Home Calorie Map card, `CalorieBreakdownModal`, `SettingsModal`, `MacroPickerModal`) routes here.
   - *Trade-off:* Switching targets opens a fullscreen view instead of a quick inline popover — acceptable because the user rarely changes it, and the app is literally named Energy Map.
2. **Approach 2 — Anchor on Home's Goal Card + Compact Target Sheet**
   - Adds a step-basis pill inside `GoalPlanCard` opening a redesigned picker sheet; leaves Calorie Map as read-only "what-if".
   - *Trade-off:* Faster inline switch, but crowds Home's already dense upper goal cap and splits Step Ranges across two places.
3. **Approach 3 — Settings-Owned Preference + Quiet Shortcut**
   - Moves target selection and Step Ranges strictly into Settings → Food & Nutrition, leaving only read-only badges with tap-through links on Home and Tracker.
   - *Trade-off:* Minimal chrome, but feels like a buried config option rather than a planning tool when someone wants to plan around a 10k-step day, and keeps Calorie Map disconnected from target selection.

## Design Details

### 1. Data Model & Resolution Rules (Option A)

- **Default selection (`src/utils/calculations/steps.ts`):**
  - Change `DEFAULT_CALORIE_TARGET_SELECTION` from `type: 'step_range', stepRange: '12k'` to `type: 'live_steps'` (retaining `stepRange: '12k'` and `averageWindow: '7d'` as stored fallback values only for when the user explicitly switches to those modes).
  - Existing persisted profiles that already have an explicit `calorieTargetSelection` keep their saved choice; only fresh/missing selections default to `live_steps`. *(No forced migration of users who intentionally picked a step range.)*
- **Removal of `injectCalorieTargetStepsToTdee`:**
  - Remove the user-facing toggle from `SettingsModal`, `CalorieTargetModal` (deleted), and `src/dev/panels/StatePanel.tsx`.
  - Keep profile normalization tolerant of legacy saved objects containing `injectCalorieTargetStepsToTdee` (simply ignore/drop it on load without crashing; update `UserData`, `storage.ts`, and `useEnergyMapStore.ts` to stop reading/writing it).
- **Target vs. Ledger step resolution (`useCalorieTargetAndBreakdown.ts`, `steps.ts`, `dailySnapshots.ts`, `useEnergyMapStore.ts`):**
  - Introduce a clear distinction between:
    1. **Eating target steps** (used for Home's big goal number, Tracker's target/progress/remaining, Header's Tracker chip, and `MacroPickerModal`):
       - **Health sync connected + `live_steps` selected:** `liveSteps` (badge: `Live`, cue: `Live steps`).
       - **Health sync connected + planned basis selected (`step_goal`, `average_steps`, or `step_range`):**
         - If `liveSteps <= plannedSteps`: `plannedSteps` (cue: `Planned · <short>`).
         - If `liveSteps > plannedSteps`: **auto-bump to `liveSteps`** (cue: `↑ Live <short>`, contextual status noting that live steps passed the planned basis).
         - *(Builder-check call)* Price the auto-bumped eating target with `quickEstimateTefContext` (target TEF, `stepMetrics: null`) rather than `liveStepData`'s dynamic TEF so crossing `plannedSteps` before food is logged can never cause the eating target to **drop** and stays consistent with `HomeScreen` / `dailySnapshots`.
       - **Health sync disconnected (no live steps available):** resolves to the user's last valid planned selection. When `calorieTargetSelection.type === 'live_steps'`, fallback order is **`step_goal` (10,000 default) → nearest `step_range` → first available `average_steps` window**. *(User-confirmed.)* Cue: `Est. · <short>`. When falling back implicitly from `live_steps` to a step range (because `stepGoal` is unset/0), `StepRangesModal` does **not** lock that fallback range as an active goal — only an explicit `type: 'step_range'` selection locks deletion.
    2. **Actual TDEE / Activity Burn / Daily Ledger steps** (`resolveStepInputForDate` & `buildDailySnapshot`):
       - For **past days with an existing snapshot:** unchanged (frozen recorded `stepSource`, `stepCount`, `stepSourceLabel`).
       - *(Builder-check call)* Thread an optional `healthSyncConnected?: boolean | null` signal into `useEnergyMapStore` (non-persisted runtime field), `resolveStepInputForDate`, `buildDailySnapshot`, and `HomeScreen`:
         - `null` / omitted (cold boot, `connecting`, or pre-auth day turnover): keep today `tracked` rather than eagerly freezing an `Est.` snapshot before Health status is known.
         - `true` (connected — even on a 0-step morning before any persisted step entry exists): **always use `trackedSteps`** (`stepSource: 'tracked'`). Planned targets never overwrite real synced expenditure.
         - `false` (explicitly `unavailable`, `not_installed`, `disconnected`, or `error`) **and** `trackedSteps === 0`: automatically inject the resolved fallback planned target steps (`stepSource: 'calorie_target'`, labelled `Est.` with `stepSourceLabel`) so TDEE does not pretend the user took zero steps.
       - Whenever `healthSyncConnected` transitions or resolves (or `calorieTargetSelection` / `stepGoal` / `stepRanges` / `stepEntries` change while disconnected), re-run the existing today-snapshot refresh path (replacing the old `injectCalorieTargetStepsToTdee === true` guard).
- **Shared presentation helper (`src/utils/calculations/calorieTargetPresentation.ts`):**
  - Add a pure helper (e.g. `describeActiveTargetCue(...)`) so Tracker, Home's Calorie Map card, and `CalorieMapModal` share identical wording and tone (`live`, `planned`, `auto_bumped`, `est_fallback`).

### 2. Calorie Map — Unified Target Hub (`CalorieMapModal.tsx`)

Keep `CalorieMapModal` fullscreen, lazy-loaded, and stack-safe.

- **Sticky Header:**
  - Left: `FullscreenBackButton` + `Calorie Map` title.
  - Right: **Single** `Edit Ranges` action button (opens `StepRangesModal`; removes the old dual `Target | Ranges` header pill).
- **Goal & Day Context Strip:**
  - Compact summary showing active goal label/delta, day type (`Training Day` / `Rest Day`), and custom TDEE modifier pill when active (same semantic styling as today).
- **Contextual Status Banner (conditional):**
  - Shown **only** in two states:
    - **Auto-bumped:** Live steps passed the active planned basis, so today's target is tracking live steps.
    - **Health sync disconnected:** Live steps are unavailable; the active planned basis is filling both the eating target and today's TDEE marked `Est.`.
- **Vertical Layout Order (exact order confirmed with user):**
  1. **Step-Based Targets** (with divider label):
     - **Live Steps** card (default): pulsing green dot + `Live` badge when connected, step count, target kcal, `(min–max)` range, TDEE. When disconnected, renders an honest dashed unavailable card with a non-faked status prompt.
     - **Daily Step Goal** card: `stepGoal` count, target kcal, `(min–max)` range, TDEE, pin toggle button.
     - **Average Steps** **grouped card** (one card instead of three stacked rows): shows the currently selected window's target/range/TDEE plus inline selectable chips for available windows (`7d | 30d | 12m`), with pin toggle for the active window key (`average_steps:<window>`).
     - Each step-based card is **tap card = select immediately** (persisting immediately via `setCalorieTargetSelection`, no Save/Cancel staging), with a small dedicated **Breakdown** button (`stopPropagation`) that opens the existing `CalorieBreakdownModal` for that option.
  2. **Step Ranges** (with divider label):
     - Adaptive layout preserved for 0/1/many ranges (empty state offers **Restore defaults** + **Edit Ranges**), sorting pinned ranges (`userData.pinnedCalorieTargets`) first.
     - Each range card: **tap card = select immediately**, inline **Pin** toggle button (`stopPropagation`), and small **Breakdown** button (`stopPropagation`) opening `CalorieBreakdownModal`.
     - Existing `activeStepRange` lock protection inside `StepRangesModal` remains intact.
  3. **Step Estimator** (**no section divider** above it):
     - Positioned directly below Step Ranges with clean spacing (`StepEstimatorCard`, preserving its swipe-safe ±1k steppers, vertical wheel picker `NumericValuePickerModal`, quick preset chips, and `+ Add to ranges`).
     - Its **Inspect** action opens the existing `CalorieBreakdownModal` labelled **`Estimate`** (never `"What-If"`).

### 3. Tracker Screen (`TrackerScreen.tsx`)

- **Remove** the bolted-on `Active target` dropdown box and `TrackerCalorieTargetDropdown` component completely.
- Inside the `Total Calories` card right-aligned block (keeping the remaining 5 `[data-day-swap]` blocks intact — *(Builder-check call)* removing the `Active target` box reduces the count from 6 to 5, and `TrackerScreen.spec.tsx` updates to match):
  - Line 1: `<intake> kcal`
  - Line 2: `of <min>–<max>`
  - Line 3 (quiet inline status cue):
    - **Today (editable):** tappable pill/button showing the shared cue (`● Live steps ›`, `Planned · 10k ›`, `↑ Live 13.2k ›`, or `Est. · 10k ›`) that calls `onOpenCalorieMap`.
    - **Past day with saved target (`isSavedTarget`):** quiet non-interactive lock line (`Saved target`), matching the existing read-only historical contract.

### 4. Home Screen (`HomeScreen.tsx` & `GoalPlanCard.tsx`)

- **Goal Card (`GoalTodayCard`):**
  - Keeps its existing hero target readout and `Tap for breakdown` one-time card hint (`homeGoal`).
  - Subtitle reflects the exact Option A basis (e.g. `at 6,420 live steps`, `planned for 10,000 steps`, `13,200 live steps · above 10k plan`, or `est. at 10,000 steps`).
- **Activity Burn band:**
  - Always reflects `resolveStepInputForDate` for today (real synced steps when connected, automatic `Est.` steps when disconnected).
  - When connected and the eating target differs from real synced steps (planned mode), show a calm one-line clarification or provenance cue so the user immediately sees why the top target and Activity Burn differ.
- **Calorie Map card:**
  - Shows the active target basis cue (from the shared presentation helper) and opens `CalorieMapModal`.

### 5. Reusing `CalorieBreakdownModal`

- Reuse `src/components/EnergyMap/modals/info/CalorieBreakdownModal.tsx` as-is for every **Breakdown** / **Inspect** button (Home Goal tile, Live Steps, Daily Step Goal, Average Steps, Step Ranges, and Step Estimator).
- For `StepEstimatorCard`'s Inspect button, pass `stepSource: 'estimate'` and `stepSourceLabel: 'Estimate'` (rendering **`Estimate`**, not `"What-If"`).
- Add one optional prop: `onOpenCalorieMap?: () => void`.
  - *(Builder-check call)* When provided (and not viewing a historical locked snapshot), render a **Change Target** button in the shared modal chrome (visible on **both** `Breakdown` and `Compare Goals` tabs) and keep it **enabled** even when `isGoalLockedByActivePhase` is `true` — phases lock *goal type*, never step basis.
  - Stack-safe wiring in `EnergyMapCalculator.tsx`: if `CalorieMapModal` is already open underneath `CalorieBreakdownModal`, close the breakdown modal to reveal it instead of stacking a second copy.

### 6. Consolidating Other Entry Points

- **`SettingsModal.tsx`:**
  - **Food & Nutrition → Calorie target** button opens `CalorieMapModal` (replacing `onOpenCalorieTargetPicker`).
  - **Activity & Steps:** remove the `Use target steps for today's TDEE` toggle (`injectCalorieTargetStepsToTdee`) and remove the duplicate `Step ranges` picker row (or replace with a quiet link to Calorie Map — left to builder, defaulting to removing the duplicate so target & range editing live in one place).
- **`MacroPickerModal.tsx`:**
  - Its `Active target` button opens `CalorieMapModal` instead of `CalorieTargetModal`.
- **`StepRangesModal.tsx`:**
  - Since it is now opened from `CalorieMapModal`'s header (`Edit Ranges`), remove the redundant bidirectional **Target** / **Calorie Target** header button that existed to jump back to `CalorieTargetModal`. Closing `StepRangesModal` returns naturally to `CalorieMapModal`.

### 7. Files to Remove

- `src/components/EnergyMap/modals/lists/CalorieTargetModal.tsx`
- `src/components/EnergyMap/modals/lists/CalorieTargetModal.spec.tsx`
- `src/components/EnergyMap/common/TrackerCalorieTargetDropdown.tsx`
- `src/components/EnergyMap/common/TrackerCalorieTargetDropdown.spec.tsx`

### 8. Tests & Documentation to Update

- **Logic tests (`tests/`):**
  - `tests/utils/steps.test.ts`: default `live_steps`, Option A auto-bump (`max(liveSteps, plannedSteps)`), disconnected `Est.` fallback, `resolveStepInputForDate` no longer gated by `injectCalorieTargetStepsToTdee`.
  - `tests/utils/dailySnapshots.test.ts`: today's snapshot stays `tracked` when synced even with a planned target selected; auto-injects `calorie_target` when no tracked/synced steps exist.
  - `tests/utils/storage.test.ts`: default `calorieTargetSelection` is `live_steps`; legacy `injectCalorieTargetStepsToTdee` ignored cleanly on load.
- **UI & store specs (`src/`):**
  - `src/store/useEnergyMapStore.spec.ts`
  - `src/components/EnergyMap/modals/fullscreen/CalorieMapModal.spec.tsx` (unified hub cards, immediate selection, grouped average chips, pinning, no Step Estimator divider, `Estimate` label, `Edit Ranges` header)
  - `src/components/EnergyMap/screens/TrackerScreen.spec.tsx` (no dropdown box, inline status cue opens Calorie Map, saved past day read-only)
  - `src/components/EnergyMap/screens/HomeScreen.spec.tsx` (Option A target vs. Activity Burn divergence, `Est.` fallback, Calorie Map card cue)
  - `src/components/EnergyMap/modals/info/CalorieBreakdownModal.spec.tsx` (optional `Change Target` button + `Estimate` label)
  - `src/components/EnergyMap/modals/forms/StepRangesModal.spec.tsx`
  - `src/components/EnergyMap/modals/fullscreen/SettingsModal.spec.tsx`
- **Topic docs (keep root `AGENTS.md` unchanged and within its byte limit):**
  - Update `docs/agents/steps-and-targets.md`, `docs/agents/screens-and-cards.md`, `docs/agents/energy-analytics-ui.md`, and `docs/agents/architecture-and-store.md` to reflect the unified hub, removal of `CalorieTargetModal` / `TrackerCalorieTargetDropdown` / `injectCalorieTargetStepsToTdee`, and Option A step resolution.

## What's Left to the Builder

- Exact visual layout of the Step Ranges grid inside `CalorieMapModal` (2-column cards on phone vs. compact rows for long labels like `10k-12k`) so text never truncates awkwardly at 360px or `Large`/`XLarge` text size.
- Exact microcopy and visual placement of the quiet **Change Target** button inside `CalorieBreakdownModal` alongside `Change Goal` (must stay crisp on 360px).
- Whether `SettingsModal → Activity & Steps` omits the `Step ranges` row entirely or keeps a one-line link to Calorie Map (either is fine; do not reopen `StepRangesModal` directly as a competing entry point if it creates confusion).
- Whether `StepEstimatorCard` keeps its existing `variant="card"` spacing or gains minor padding polish so sitting directly below Step Ranges with no divider reads intentionally.
- Minor helper naming inside `calorieTargetPresentation.ts` and `useCalorieTargetAndBreakdown.ts`.
- Any cleanup of unused CSS rules in `src/index.css` referencing `CalorieTargetModal` or `TrackerCalorieTargetDropdown`.
