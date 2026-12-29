# Unified Calorie Target Hub (Calorie Map) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Consolidate all calorie target selection and step-range management into `CalorieMapModal` as the single canonical Target Hub, default to Live Steps under the Option A ("planned target, real ledger") resolution model, remove `CalorieTargetModal`, `TrackerCalorieTargetDropdown`, and `injectCalorieTargetStepsToTdee`, and keep the codebase aligned with the Energy Map domain icon set (`src/constants/appearance/appIcons.ts`).

**Architecture:** Pure Option A step/target resolution and status-cue formatting live in `src/utils/calculations/steps.ts` and `src/utils/calculations/calorieTargetPresentation.ts`. A non-persisted runtime `healthSyncConnected: boolean | null` signal flows from `useHealthConnect` through `EnergyMapCalculator` into `useEnergyMapStore` so `resolveStepInputForDate` and `buildDailySnapshot` keep today `tracked` when status is unknown/connected and auto-inject `Est.` planned steps only when explicitly disconnected with zero tracked steps. `CalorieMapModal` becomes the single fullscreen Target Hub with immediate-select cards, inline pins, grouped average chips, and no divider above `StepEstimatorCard`; every other surface (`TrackerScreen`, `HomeScreen`, `CalorieBreakdownModal`, `SettingsModal`, `MacroPickerModal`) shows the active basis cue and delegates editing straight to `CalorieMapModal`.

**Tech Stack:** React 18, TypeScript (strict, real `.ts`/`.tsx` relative imports), Vite 8, Zustand (`zustand/traditional` + `shallow`), Tailwind 4.x semantic tokens, Framer Motion, Energy Map `appIcons.ts` + Lucide React, `node --test` (`tests/**/*.test.ts`), Vitest/jsdom (`src/**/*.spec.{ts,tsx}`).

**Spec:** [docs/superpowers/specs/2026-12-29-calorie-target-hub-design.md](../specs/2026-12-29-calorie-target-hub-design.md)

## Global Constraints

- **Colors & tokens:** Semantic (`bg-background`, `bg-surface`, `bg-surface-highlight`, `bg-primary`, `text-foreground`, `text-muted`, `text-primary-foreground`, `border-border`) and `accent-*` tokens only — no hardcoded palette utilities (`bg-slate-*`, `text-blue-*`, etc.).
- **Domain icons (commit `8a1827d`):** Import domain icons exclusively from `src/constants/appearance/appIcons.ts` (`GoalTargetIcon`, `StepsIcon`, `BurnIcon`, `CaloriesIcon`, `TrackerIcon`, etc.); generic controls (`Pin`, `Lock`, `Check`, `ChevronRight`, `Info`, `RotateCcw`, `SlidersHorizontal`, `BarChart3`, `ArrowUp`, `WifiOff`, `ListChecks`, `X`, `Plus`, `Minus`) stay `lucide-react`. Never re-import a replaced Lucide icon (`Flame` is strictly for streaks, `Heart` for favourites, `Scale` for portion units/balance, `Cookie` for the snack meal type) — enforced by `tests/constants/appIcons.test.ts`.
- **Touch & mobile:** Gate all hover states with `md:hover:` / `md:group-hover:`; reuse `press-feedback`, `pressable-card`, `pressable-inline`, `focus-ring`; target 360–390px viewports respecting `var(--sat)` / `var(--sab)`.
- **Scale & motion:** Respect `--font-scale` / `--density`; register any new `text-[Npx]` / `text-[Nrem]` classes in `src/index.css`; read motion only via `prefersReducedMotion()` / `useReducedMotionPreference()` / `resolveScrollBehavior()`.
- **Units, dates & platform:** Format energy/steps/distance only via `useUnits()` / `utils/units/unitFormatter.ts` (no hardcoded unit literals in `src/components` or `src/utils`); use `utils/data/dateKeys.ts` (never `toISOString().split('T')[0]`); gate platform checks via `utils/platform.ts`.
- **TypeScript & ESM:** Strict `.ts`/`.tsx` only, `import type` for types, no `any` / `@ts-*` / enums / namespaces, real `.ts`/`.tsx` extensions on all relative imports.
- **Chunking & lazy loading:** Keep `CalorieMapModal` lazy-loaded in `EnergyMapCalculator.tsx` gated by `isOpen || isClosing`; do not change `vite.config.ts` `manualChunks` from a function.
- **Docs:** Leave root `AGENTS.md` untouched and within its `15,360`-byte limit (`tests/scripts/agentsDocs.test.ts`); document behavior changes in `docs/agents/<topic>.md`.
- **No horizontal range sliders:** Keep `StepEstimatorCard` swipe-safe (±1k steppers + vertical `NumericValuePickerModal` + preset chips).

## Review Focus

1. **Cold boot / 0-step connected morning:** Before `useHealthConnect` resolves (`healthSyncConnected === null`) or on a connected morning at `0` steps (`healthSyncConnected === true`, `trackedSteps === 0`), today's snapshot must stay `stepSource: 'tracked'` (never prematurely stamped `calorie_target` / `Est.`). *(Pinned in Task 1 & Task 2 tests.)*
2. **Auto-bump target never drops when crossing `plannedSteps` before food is logged:** Crossing from `plannedSteps` to `plannedSteps + 1` with zero logged food must price via `quickEstimateTefContext` (target TEF, `stepMetrics: null`), never switching to `liveStepData`'s dynamic TEF (`0` kcal). *(Pinned in Task 3 tests.)*
3. **Disconnected `live_steps` fallback when `stepGoal` is unset/0:** Falls through cleanly `step_goal` → nearest `step_range` → first available `average_steps` window, and an implicit fallback to a step range must **not** lock that range from deletion in `StepRangesModal`. *(Pinned in Task 1, Task 3 & Task 4 tests.)*
4. **Legacy persisted profiles containing `injectCalorieTargetStepsToTdee`:** Loading a saved profile with `injectCalorieTargetStepsToTdee: true` (or `false`) must normalize cleanly without crashing, dropping the field and preserving an explicit `calorieTargetSelection` (only missing/invalid selections default to `live_steps`). *(Pinned in Task 2 tests.)*
5. **Stack safety & active-phase goal lock:** Opening `CalorieMapModal` from `CalorieBreakdownModal`'s **Change Target** button when `CalorieMapModal` is already underneath pops back instead of stacking a duplicate, and **Change Target** remains enabled even when `isGoalLockedByActivePhase` is `true` (phases lock goal type, not step basis). *(Pinned in Task 5 & Task 7 tests.)*

---

## File Structure

- **Modify (Pure Logic & Types):**
  - `src/utils/calculations/steps.ts` — Default `live_steps`, fallback & eating-target resolvers, `healthSyncConnected` parameter on `resolveStepInputForDate`.
  - `src/utils/calculations/dailySnapshots.ts` — Pass `healthSyncConnected` into `resolveStepInputForDate`.
  - `src/utils/calculations/calorieTargetPresentation.ts` — Pure `describeActiveTargetCue(...)` helper shared across Tracker, Home, and Calorie Map.
  - `src/utils/calculations/goalPlanCard.ts` — Option A subtitle formatting for `buildGoalTileCalorieSummary`.
  - `src/types/userData.ts` & `src/types/store.ts` — Remove `injectCalorieTargetStepsToTdee`; add runtime `healthSyncConnected: boolean | null` and `setHealthSyncConnected`.
  - `src/utils/data/storage.ts` — Default `live_steps`; stop defaulting/writing `injectCalorieTargetStepsToTdee` (ignore legacy values).
- **Modify (Store & Hook):**
  - `src/store/useEnergyMapStore.ts` — Non-persisted `healthSyncConnected` + `setHealthSyncConnected`; replace `injectCalorieTargetStepsToTdee` guards with `healthSyncConnected === false`.
  - `src/hooks/useCalorieTargetAndBreakdown.ts` — Compute Option A eating target resolution, auto-bump TEF consistency, `isExplicitStepRangeSelected`, and `healthSyncConnected`.
- **Modify (UI Components):**
  - `src/components/EnergyMap/modals/fullscreen/CalorieMapModal.tsx` — Unified Target Hub (header `Edit Ranges`, context strip, conditional banner, Step-Based Targets with grouped Average card, Step Ranges grid, Step Estimator with no divider).
  - `src/components/EnergyMap/common/CalorieMapCompanionCards.tsx` — Inspect breakdown `stepSourceLabel: 'Estimate'`.
  - `src/components/EnergyMap/modals/forms/StepRangesModal.tsx` — Remove bidirectional `Target` header button; lock only explicit `step_range`.
  - `src/components/EnergyMap/modals/info/CalorieBreakdownModal.tsx` — Optional `onOpenCalorieMap` **Change Target** button in shared chrome (both tabs, enabled under phase lock).
  - `src/components/EnergyMap/screens/TrackerScreen.tsx` — Remove `TrackerCalorieTargetDropdown` & `Active target` box; add quiet inline tappable target cue (5 `[data-day-swap]` blocks).
  - `src/components/EnergyMap/screens/HomeScreen.tsx` & `src/components/EnergyMap/common/GoalPlanCard.tsx` — Option A hero subtitle, Activity Burn clarification note when target ≠ live steps, Calorie Map card basis cue.
  - `src/components/EnergyMap/modals/fullscreen/SettingsModal.tsx` — Food & Nutrition opens Calorie Map; Activity & Steps drops inject toggle & duplicate Step Ranges row.
  - `src/components/EnergyMap/modals/pickers/MacroPickerModal.tsx` — `Active target` button opens Calorie Map.
  - `src/components/EnergyMap/EnergyMapCalculator.tsx` — Sync `healthSyncConnected` into store, remove `CalorieTargetModal`, wire stack-safe `onOpenCalorieMap`.
  - `src/dev/panels/StatePanel.tsx` — Remove `injectCalorieTargetStepsToTdee` label entry.
- **Delete:**
  - `src/components/EnergyMap/modals/lists/CalorieTargetModal.tsx`
  - `src/components/EnergyMap/modals/lists/CalorieTargetModal.spec.tsx`
  - `src/components/EnergyMap/common/TrackerCalorieTargetDropdown.tsx`
  - `src/components/EnergyMap/common/TrackerCalorieTargetDropdown.spec.tsx`
- **Docs:**
  - `docs/agents/steps-and-targets.md`, `docs/agents/screens-and-cards.md`, `docs/agents/energy-analytics-ui.md`, `docs/agents/architecture-and-store.md`.

---

### Task 1: Option A Step & Target Resolution (Pure Logic)

**Files:**
- Modify: `src/utils/calculations/steps.ts`
- Modify: `src/utils/calculations/dailySnapshots.ts`
- Modify: `src/utils/calculations/calorieTargetPresentation.ts`
- Test: `tests/utils/steps.test.ts`
- Test: `tests/utils/dailySnapshots.test.ts`

**Interfaces:**
- Produces in `src/utils/calculations/steps.ts`:
  - `DEFAULT_CALORIE_TARGET_SELECTION: CalorieTargetSelection` with `type: 'live_steps'`, `stepRange: '12k'`, `averageWindow: '7d'`.
  - `resolveFallbackPlannedTargetSteps(userData?: UserDataInput, referenceDateKey?: DateKey): CalorieTargetSteps & { isImplicitRangeFallback: boolean }` — order when `type === 'live_steps'`: `step_goal` (> 0) → nearest `step_range` (`isImplicitRangeFallback: true`) → first available `average_steps` window. When selection is explicitly non-live (`step_goal`, `average_steps`, `step_range`), resolves that selection first (and falls back through the same order if unavailable).
  - `resolveEatingTargetSteps({ userData, referenceDateKey, liveSteps, healthSyncConnected }): EatingTargetResolution` where:
    ```ts
    export type EatingTargetMode = 'live' | 'planned' | 'auto_bumped' | 'est_fallback';
    export interface EatingTargetResolution {
      mode: EatingTargetMode;
      steps: number | null;
      plannedSteps: number | null;
      targetType: CalorieTargetType;
      sourceLabel: string | null;
      shortLabel: string;
      isImplicitRangeFallback: boolean;
    }
    ```
  - Updated `resolveStepInputForDate({ dateKey, todayKey, userData, existingSnapshot, healthSyncConnected })` where `healthSyncConnected?: boolean | null`:
    - Past days with `existingSnapshot`: unchanged.
    - Today when `healthSyncConnected === true` or `healthSyncConnected == null` or `trackedSteps > 0`: returns `stepSource: STEP_SOURCES.TRACKED` with `trackedSteps`.
    - Today when `healthSyncConnected === false` and `trackedSteps === 0`: calls `resolveFallbackPlannedTargetSteps(userData, normalizedDateKey)` and returns `stepSource: STEP_SOURCES.CALORIE_TARGET` (`stepMetrics: null`, `stepSourceLabel`, `trackedSteps: 0`).
- Produces in `src/utils/calculations/dailySnapshots.ts`:
  - `buildDailySnapshot(..., options)` forwards optional `healthSyncConnected?: boolean | null` to `resolveStepInputForDate`.
- Produces in `src/utils/calculations/calorieTargetPresentation.ts`:
  - `describeActiveTargetCue(resolution: { mode: EatingTargetMode; steps: number | null; plannedSteps?: number | null; shortLabel: string; sourceLabel?: string | null }): ActiveTargetCue` returning `{ mode, shortText, tone, isLiveDot, isAutoBumped, isEstimated, homeSubtitle }` with exact copy patterns:
    - `live`: `shortText: 'Live steps'`, `tone: 'live'`, `isLiveDot: true`, `homeSubtitle: 'at 6,420 live steps'`
    - `planned`: `shortText: 'Planned · 10k'`, `tone: 'planned'`, `homeSubtitle: 'planned for 10,000 steps'`
    - `auto_bumped`: `shortText: '↑ Live 13.2k'`, `tone: 'live'`, `isAutoBumped: true`, `homeSubtitle: '13,200 live steps · above 10k plan'`
    - `est_fallback`: `shortText: 'Est. · 10k'`, `tone: 'estimate'`, `isEstimated: true`, `homeSubtitle: 'est. at 10,000 steps'`

- [ ] **Step 1: Write failing tests in `tests/utils/steps.test.ts` and `tests/utils/dailySnapshots.test.ts`**

Add tests asserting:
- `DEFAULT_CALORIE_TARGET_SELECTION.type === 'live_steps'`.
- `resolveFallbackPlannedTargetSteps`:
  - `live_steps` with `stepGoal: 10000` and `stepRanges: ['12k']` → returns `targetType: 'step_goal', steps: 10000, isImplicitRangeFallback: false`.
  - `live_steps` with `stepGoal: 0`, `stepRanges: ['12k']` → returns `targetType: 'step_range', steps: 12000, isImplicitRangeFallback: true`.
  - `live_steps` with `stepGoal: 0`, `stepRanges: []`, 7d avg `9200` → returns `targetType: 'average_steps', steps: 9200, isImplicitRangeFallback: false`.
- `resolveEatingTargetSteps`:
  - connected + `live_steps` + `6420` → `mode: 'live', steps: 6420`.
  - connected + `step_goal` (10k) + `6420` → `mode: 'planned', steps: 10000, plannedSteps: 10000`.
  - connected + `step_goal` (10k) + `13200` → `mode: 'auto_bumped', steps: 13200, plannedSteps: 10000`.
  - disconnected + `live_steps` + `stepGoal: 10000` → `mode: 'est_fallback', steps: 10000, targetType: 'step_goal'`.
- `resolveStepInputForDate` & `buildDailySnapshot`:
  - `healthSyncConnected: null` (cold boot) with `trackedSteps: 0` → `stepSource: 'tracked', steps: 0` (Review Focus #1).
  - `healthSyncConnected: true` with `trackedSteps: 0` (0-step morning) → `stepSource: 'tracked', steps: 0` (Review Focus #1).
  - `healthSyncConnected: true` with `trackedSteps: 6420` and planned `step_goal: 10000` → `stepSource: 'tracked', steps: 6420`.
  - `healthSyncConnected: false` with `trackedSteps: 0` and `stepGoal: 10000` → `stepSource: 'calorie_target', steps: 10000, stepMetrics: null`.
  - Legacy `injectCalorieTargetStepsToTdee: true` on `userData` while connected no longer overrides tracked steps.

- [ ] **Step 2: Run logic tests to verify failures**

Run: `node --test tests/utils/steps.test.ts tests/utils/dailySnapshots.test.ts`
Expected: FAIL (missing exports / default still `'step_range'`).

- [ ] **Step 3: Implement changes in `src/utils/calculations/steps.ts`, `src/utils/calculations/dailySnapshots.ts`, and `src/utils/calculations/calorieTargetPresentation.ts`**

Implement the exact signatures listed above. Keep `parseStepRange`, `resolveClosestStepRange`, `calculateStepAverages`, and `formatIntakeRange` untouched. Reuse `formatCompactSteps` helper for `10k` / `13.2k` labels inside `calorieTargetPresentation.ts`.

- [ ] **Step 4: Run logic tests to verify pass**

Run: `node --test tests/utils/steps.test.ts tests/utils/dailySnapshots.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/utils/calculations/steps.ts src/utils/calculations/dailySnapshots.ts src/utils/calculations/calorieTargetPresentation.ts tests/utils/steps.test.ts tests/utils/dailySnapshots.test.ts
git commit -m "feat(targets): default to live steps and implement Option A resolvers"
```

---

### Task 2: Store, Profile Schema & Runtime `healthSyncConnected` Signal

**Files:**
- Modify: `src/types/userData.ts`
- Modify: `src/types/store.ts`
- Modify: `src/utils/data/storage.ts`
- Modify: `src/store/useEnergyMapStore.ts`
- Modify: `src/dev/panels/StatePanel.tsx`
- Test: `tests/utils/storage.test.ts`
- Test: `src/store/useEnergyMapStore.spec.ts`

**Interfaces:**
- Consumes: `resolveStepInputForDate` & `DEFAULT_CALORIE_TARGET_SELECTION` from Task 1.
- Produces:
  - `UserData` without `injectCalorieTargetStepsToTdee`.
  - Store state `healthSyncConnected: boolean | null` (non-persisted, initial `null`).
  - Store action `setHealthSyncConnected: (connected: boolean | null) => void` — no-op if unchanged; otherwise updates state and calls `get().upsertDailySnapshot(getTodayDateKey())` so today's snapshot refreshes cleanly when Health auth settles.
  - All store `upsertDailySnapshot` callers that previously gated on `injectCalorieTargetStepsToTdee === true` now gate on `get().healthSyncConnected === false` (for `calorieTargetSelection`, `stepGoal`, `stepRanges`, `removeStepRange`, `setStepRanges`, `setCalorieTargetSelection`).

- [ ] **Step 1: Write failing tests in `tests/utils/storage.test.ts` and `src/store/useEnergyMapStore.spec.ts`**

Add assertions:
- Fresh `mergeWithDefaults({})` sets `calorieTargetSelection.type === 'live_steps'` and omits `injectCalorieTargetStepsToTdee`.
- Legacy profile `{ injectCalorieTargetStepsToTdee: true, calorieTargetSelection: { type: 'step_range', stepRange: '14k', averageWindow: '7d' } }` loads cleanly, preserves `step_range: '14k'`, and drops `injectCalorieTargetStepsToTdee` (Review Focus #4).
- Store `healthSyncConnected` defaults to `null`.
- Calling `setHealthSyncConnected(false)` when today has 0 tracked steps updates today's snapshot to `stepSource: 'calorie_target'` using `stepGoal`; calling `setHealthSyncConnected(true)` switches today's snapshot back to `stepSource: 'tracked'`; calling `setHealthSyncConnected(true)` again is a no-op.
- Updating `stepGoal` or `calorieTargetSelection` while `healthSyncConnected === false` refreshes today's snapshot; while `healthSyncConnected === true`, today's snapshot stays `stepSource: 'tracked'`.

- [ ] **Step 2: Run tests to verify failures**

Run: `node --test tests/utils/storage.test.ts && npx vitest run src/store/useEnergyMapStore.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement schema, store, and dev-panel updates**

Remove `injectCalorieTargetStepsToTdee` from `src/types/userData.ts`, `src/utils/data/storage.ts` (keep `normalizeUserData` tolerant of extra legacy keys without copying `injectCalorieTargetStepsToTdee`), `src/store/useEnergyMapStore.ts`, and `src/dev/panels/StatePanel.tsx`. Add `healthSyncConnected` and `setHealthSyncConnected` to `src/types/store.ts` and `src/store/useEnergyMapStore.ts` (outside the persisted profile scope). Pass `healthSyncConnected: get().healthSyncConnected` into `buildDailySnapshot` inside `upsertDailySnapshot` and `resolveStepInputForDate` inside `deriveState`.

- [ ] **Step 4: Run tests to verify pass**

Run: `node --test tests/utils/storage.test.ts && npx vitest run src/store/useEnergyMapStore.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/types/userData.ts src/types/store.ts src/utils/data/storage.ts src/store/useEnergyMapStore.ts src/dev/panels/StatePanel.tsx tests/utils/storage.test.ts src/store/useEnergyMapStore.spec.ts
git commit -m "feat(store): replace inject toggle with runtime healthSyncConnected signal"
```

---

### Task 3: `useCalorieTargetAndBreakdown` Hook & Health Sync Bridge

**Files:**
- Modify: `src/hooks/useCalorieTargetAndBreakdown.ts`
- Modify: `src/components/EnergyMap/EnergyMapCalculator.tsx` (sync `healthSyncConnected` effect only; full modal rewiring happens in Task 7)
- Test: `src/hooks/useCalorieTargetAndBreakdown.spec.ts`

**Interfaces:**
- Consumes: `resolveEatingTargetSteps`, `resolveFallbackPlannedTargetSteps` (Task 1), `describeActiveTargetCue` (Task 1), `setHealthSyncConnected` (Task 2).
- Produces from `useCalorieTargetAndBreakdown(...)`:
  - `healthSyncConnected: boolean | null` (`null` while `status === CONNECTING` or undefined; `true` for `CONNECTED`; `false` for `UNAVAILABLE` / `NOT_INSTALLED` / `DISCONNECTED` / `ERROR`).
  - `activeTargetResolution: EatingTargetResolution`.
  - `activeTargetCue: ActiveTargetCue`.
  - `isExplicitStepRangeSelected: boolean` (`calorieTargetSelection.type === 'step_range'`).
  - `selectedCalorieTargetData` priced with `quickEstimateTefContext` (`stepMetrics: null`) for `planned`, `auto_bumped`, and `est_fallback` modes — never dropping below the planned target when food isn't logged yet (Review Focus #2). For `mode === 'live'`, preserves existing `liveStepData` display.

- [ ] **Step 1: Write failing tests in `src/hooks/useCalorieTargetAndBreakdown.spec.ts`**

Add assertions:
- Auto-bumped state (`selectedType: 'step_goal'` 10k, connected, `liveSteps: 10001`, 0 logged food, `smartTefQuickEstimatesTargetMode: true`, `smartTefLiveCardTargetMode: false`): `activeTargetResolution.mode === 'auto_bumped'` and `selectedCalorieTargetData.targetCalories >= targetAt10k` (Review Focus #2).
- Disconnected `live_steps` with `stepGoal: 10000` → `activeTargetResolution.mode === 'est_fallback'`, `effectiveCalorieTargetType === 'step_goal'`, `isExplicitStepRangeSelected === false`.
- Disconnected `live_steps` with `stepGoal: 0`, `stepRanges: ['12k']` → `isExplicitStepRangeSelected === false` (Review Focus #3).
- Explicit `step_range` selection → `isExplicitStepRangeSelected === true`.
- `healthSyncConnected` maps `CONNECTING → null`, `CONNECTED → true`, `DISCONNECTED / UNAVAILABLE / NOT_INSTALLED / ERROR → false`.

- [ ] **Step 2: Run hook tests to verify failures**

Run: `npx vitest run src/hooks/useCalorieTargetAndBreakdown.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Option A resolution in `src/hooks/useCalorieTargetAndBreakdown.ts` and sync `healthSyncConnected` in `EnergyMapCalculator.tsx`**

In `EnergyMapCalculator.tsx`, add a minimal `useEffect` calling `setHealthSyncConnected(healthSyncConnected)` whenever it changes. Update `useCalorieTargetAndBreakdown` to expose `healthSyncConnected`, `activeTargetResolution`, `activeTargetCue`, and `isExplicitStepRangeSelected`, pricing `auto_bumped` targets via `getRangeDetails(liveSteps)` (`quickEstimateTefContext`, `stepMetrics: null`) with `Math.max(plannedDetails.targetCalories, liveRangeDetails.targetCalories)`.

- [ ] **Step 4: Run hook tests to verify pass**

Run: `npx vitest run src/hooks/useCalorieTargetAndBreakdown.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/hooks/useCalorieTargetAndBreakdown.ts src/components/EnergyMap/EnergyMapCalculator.tsx src/hooks/useCalorieTargetAndBreakdown.spec.ts
git commit -m "feat(targets): resolve Option A eating targets and sync health status"
```

---

### Task 4: `CalorieMapModal` Unified Target Hub, `StepEstimatorCard`, & `StepRangesModal`

**Files:**
- Modify: `src/components/EnergyMap/modals/fullscreen/CalorieMapModal.tsx`
- Modify: `src/components/EnergyMap/common/CalorieMapCompanionCards.tsx`
- Modify: `src/components/EnergyMap/modals/forms/StepRangesModal.tsx`
- Test: `src/components/EnergyMap/modals/fullscreen/CalorieMapModal.spec.tsx`
- Test: `src/components/EnergyMap/modals/forms/StepRangesModal.spec.tsx`

**Interfaces:**
- Consumes: `CalorieTargetOption`, `activeTargetResolution`, `activeTargetCue`, `isExplicitStepRangeSelected`, `liveStepData`, `stepRangeDetailsBySteps` (Task 3).
- `CalorieMapModal` props change:
  - Remove `onOpenCalorieTargetModal`.
  - Add: `calorieTargetOptions?: CalorieTargetOption[]`, `selectedCalorieTargetKey?: string | null`, `activeTargetResolution?: EatingTargetResolution`, `activeTargetCue?: ActiveTargetCue`, `healthSyncConnected?: boolean | null`, `onSelectCalorieTarget?: (option: CalorieTargetOption) => void`, `pinnedCalorieTargets?: string[]`, `onTogglePinnedCalorieTarget?: (targetId: string) => void`.
- `StepRangesModal` props change:
  - Remove `onOpenCalorieTargetModal` (and its header `Target` / `Calorie Target` button).
  - Lock an active step range row **only** when `isExplicitStepRangeSelected` is true (falling back from `activeStepRange` prop only when explicit).
- **Icons (commit `8a1827d`):** Use `GoalTargetIcon` and `StepsIcon` from `src/constants/appearance/appIcons.ts`; generic controls (`Pin`, `Lock`, `Check`, `RotateCcw`, `SlidersHorizontal`, `BarChart3`, `ChevronRight`, `Info`, `WifiOff`, `ArrowUp`) from `lucide-react`. Never import `Flame`.

- [ ] **Step 1: Write failing tests in `CalorieMapModal.spec.tsx` and `StepRangesModal.spec.tsx`**

Assert in `CalorieMapModal.spec.tsx`:
- Header has a single **Edit Ranges** button (no **Target** button in header).
- Vertical order renders **Step-Based Targets** (Live Steps card, Daily Step Goal card, single grouped **Average Steps** card with window chips) → **Step Ranges** (pinned first, adaptive 0/1/many) → `StepEstimatorCard` with **no** section divider heading above it.
- Tapping Live Steps, Daily Step Goal, an Average chip (`7d`/`30d`/`12m`), or a Step Range card calls `onSelectCalorieTarget` immediately with that option.
- Tapping the inline **Pin** button toggles pinning without calling `onSelectCalorieTarget`.
- Tapping the inline **Breakdown** button opens `onOpenBreakdown` with that option's steps and does not call `onSelectCalorieTarget`.
- Disconnected state renders the honest offline Live Steps card and the `Est.` status banner; `auto_bumped` renders the above-plan status banner; normal `live`/`planned` renders no banner.
- Step Estimator Inspect button calls `onOpenBreakdown` with `stepSourceLabel: 'Estimate'` (never `'Step Estimator'` or `'What-If'`).

Assert in `StepRangesModal.spec.tsx`:
- Header no longer renders the `Target` / `Calorie Target` jump button.
- When `activeStepRange` is `null` (implicit disconnected fallback from `live_steps`), no range row shows `Active goal` or a lock icon (all ranges deletable — Review Focus #3).

- [ ] **Step 2: Run UI specs to verify failures**

Run: `npx vitest run src/components/EnergyMap/modals/fullscreen/CalorieMapModal.spec.tsx src/components/EnergyMap/modals/forms/StepRangesModal.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `CalorieMapModal.tsx`, `CalorieMapCompanionCards.tsx`, and `StepRangesModal.tsx`**

Keep `CalorieMapModal` using semantic/accent tokens, `md:hover:`, `pressable-card` / `pressable-inline`, `focus-ring`, `useUnits()`, `useReducedMotionPreference()`, and `appIcons.ts`. Extract a clean helper/subcomponent inside `CalorieMapModal.tsx` (or a small sibling file if cleaner) for the Step-Based Target cards and Average Steps grouped card. In `CalorieMapCompanionCards.tsx`, change `stepSourceLabel: 'Step Estimator'` to `stepSourceLabel: 'Estimate'` on line 356. Preserve `StepEstimatorCard`'s swipe-safe ±1k steppers, wheel picker, and preset chips.

- [ ] **Step 4: Run UI specs to verify pass**

Run: `npx vitest run src/components/EnergyMap/modals/fullscreen/CalorieMapModal.spec.tsx src/components/EnergyMap/modals/forms/StepRangesModal.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/EnergyMap/modals/fullscreen/CalorieMapModal.tsx src/components/EnergyMap/common/CalorieMapCompanionCards.tsx src/components/EnergyMap/modals/forms/StepRangesModal.tsx src/components/EnergyMap/modals/fullscreen/CalorieMapModal.spec.tsx src/components/EnergyMap/modals/forms/StepRangesModal.spec.tsx
git commit -m "feat(calorie-map): redesign as unified target hub and update estimator label"
```

---

### Task 5: `CalorieBreakdownModal` Shared `Change Target` Action

**Files:**
- Modify: `src/components/EnergyMap/modals/info/CalorieBreakdownModal.tsx`
- Test: `src/components/EnergyMap/modals/info/CalorieBreakdownModal.spec.tsx`

**Interfaces:**
- Produces optional prop `onOpenCalorieMap?: () => void` on `CalorieBreakdownModalProps`.
- Renders a **Change Target** button in shared modal chrome (visible on **both** `Breakdown` and `Compare Goals` tabs) when `onOpenCalorieMap` is provided and `!dateKey` (not viewing a historical locked snapshot).
- Stays **enabled** even when `store.isGoalLockedByActivePhase` is `true` (Review Focus #5).
- Uses `StepsIcon` from `src/constants/appearance/appIcons.ts` so it stays visually distinct from `GoalTargetIcon` on **Change Goal**.

- [ ] **Step 1: Write failing tests in `CalorieBreakdownModal.spec.tsx`**

Assert:
- **Change Target** button renders on both `Breakdown` and `Compare Goals` tabs when `onOpenCalorieMap` is provided and calls `onOpenCalorieMap` on click.
- When `isGoalLockedByActivePhase` is `true`, **Change Goal** stays locked/hidden while **Change Target** remains rendered and clickable (Review Focus #5).
- When `dateKey` is set (historical ledger breakdown), **Change Target** is hidden.
- When `stepSourceLabel` is `'Estimate'`, the breakdown subtitle/provenance displays `Estimate`.

- [ ] **Step 2: Run spec to verify failures**

Run: `npx vitest run src/components/EnergyMap/modals/info/CalorieBreakdownModal.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `onOpenCalorieMap` in `CalorieBreakdownModal.tsx`**

Add the prop and render a crisp, compact `Change Target` button in the shared modal chrome (e.g., right below the `Goal Target` card or footer outside the `effectiveTab` swap so it never flashes between tabs), using `StepsIcon`, `ArrowRight`, `focus-ring`, `press-feedback`, and semantic tokens.

- [ ] **Step 4: Run spec to verify pass**

Run: `npx vitest run src/components/EnergyMap/modals/info/CalorieBreakdownModal.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/EnergyMap/modals/info/CalorieBreakdownModal.tsx src/components/EnergyMap/modals/info/CalorieBreakdownModal.spec.tsx
git commit -m "feat(breakdown): add shared Change Target button linking to Calorie Map"
```

---

### Task 6: `TrackerScreen`, `HomeScreen` & `GoalPlanCard` Updates

**Files:**
- Modify: `src/components/EnergyMap/screens/TrackerScreen.tsx`
- Modify: `src/components/EnergyMap/screens/HomeScreen.tsx`
- Modify: `src/components/EnergyMap/common/GoalPlanCard.tsx`
- Modify: `src/utils/calculations/goalPlanCard.ts`
- Test: `src/components/EnergyMap/screens/TrackerScreen.spec.tsx`
- Test: `src/components/EnergyMap/screens/HomeScreen.spec.tsx`
- Test: `src/components/EnergyMap/common/GoalPlanCard.spec.tsx`

**Interfaces:**
- Consumes: `activeTargetCue` (`ActiveTargetCue`), `activeTargetResolution` (`EatingTargetResolution`), `healthSyncConnected` (`boolean | null`), and `onOpenCalorieMap?: () => void`.
- `TrackerScreen`: remove `TrackerCalorieTargetDropdown` import/state/render, remove `onOpenCalorieTargetModal` prop, remove `Active target` dropdown box (reducing `[data-day-swap]` blocks from `6` to `5`). Right-aligned `Total Calories` header block renders `<intake> kcal`, `of <min>–<max>`, and Line 3: tappable `activeTargetCue.shortText` pill calling `onOpenCalorieMap` on today (or non-interactive `Lock` + `Saved target` on `isSavedTarget`).
- `HomeScreen` & `GoalPlanCard`: pass `activeTargetCue.homeSubtitle` (when available) to `buildGoalTileCalorieSummary` so the hero displays Option A wording (`at 6,420 live steps`, `planned for 10,000 steps`, `13,200 live steps · above 10k plan`, `est. at 10,000 steps`). Keep Activity Burn reading `resolveStepInputForDate({ ..., healthSyncConnected })`. When `activeTargetResolution.mode === 'planned'` (connected and target steps ≠ tracked steps), render a calm one-line clarification below the burn legend. On Home's Calorie Map card (`data-testid="home-calorie-map"`), show the active target cue (`activeTargetCue.shortText`).
- Preserve `React.memo` prop stability on both screens (no inline objects/functions).

- [ ] **Step 1: Write failing tests in `TrackerScreen.spec.tsx`, `HomeScreen.spec.tsx`, and `GoalPlanCard.spec.tsx`**

Assert:
- `TrackerScreen.spec.tsx`:
  - `view.container.querySelectorAll('[data-day-swap]')` has length `5`.
  - No `tracker-calorie-target` dropdown box exists.
  - Clicking the inline status cue (`Live steps`, `Planned · 10k`, etc.) calls `onOpenCalorieMap`.
  - On a saved past day, shows `Saved target` (non-interactive, no cue button).
- `HomeScreen.spec.tsx`:
  - In `planned` mode (connected, 6,420 live steps, 10k step goal), Activity Burn stays anchored to real live steps (not 10k) and displays the calm clarification note.
  - In `est_fallback` mode (disconnected), Activity Burn shows `Steps (Est.)`.
  - Home Calorie Map card shows the active basis cue.
- `GoalPlanCard.spec.tsx`:
  - Renders custom Option A `homeSubtitle` when supplied.

- [ ] **Step 2: Run screen specs to verify failures**

Run: `npx vitest run src/components/EnergyMap/screens/TrackerScreen.spec.tsx src/components/EnergyMap/screens/HomeScreen.spec.tsx src/components/EnergyMap/common/GoalPlanCard.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `TrackerScreen.tsx`, `HomeScreen.tsx`, `GoalPlanCard.tsx`, and `goalPlanCard.ts`**

Follow existing `appIcons.ts` imports (`CaloriesIcon`, `TrackerIcon`, `BurnIcon`, `StepsIcon`, etc.) and semantic tokens. Keep all `data-testid`s intact except the intentionally removed `tracker-calorie-target` dropdown (use `tracker-target-cue` for the new inline cue button).

- [ ] **Step 4: Run screen specs to verify pass**

Run: `npx vitest run src/components/EnergyMap/screens/TrackerScreen.spec.tsx src/components/EnergyMap/screens/HomeScreen.spec.tsx src/components/EnergyMap/common/GoalPlanCard.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/EnergyMap/screens/TrackerScreen.tsx src/components/EnergyMap/screens/HomeScreen.tsx src/components/EnergyMap/common/GoalPlanCard.tsx src/utils/calculations/goalPlanCard.ts src/components/EnergyMap/screens/TrackerScreen.spec.tsx src/components/EnergyMap/screens/HomeScreen.spec.tsx src/components/EnergyMap/common/GoalPlanCard.spec.tsx
git commit -m "feat(screens): replace Tracker dropdown with inline cue and show Option A status on Home"
```

---

### Task 7: Orchestrator Wiring, Settings/MacroPicker Consolidation & Dead-File Removal

**Files:**
- Modify: `src/components/EnergyMap/EnergyMapCalculator.tsx`
- Modify: `src/components/EnergyMap/modals/fullscreen/SettingsModal.tsx`
- Modify: `src/components/EnergyMap/modals/pickers/MacroPickerModal.tsx`
- Delete: `src/components/EnergyMap/modals/lists/CalorieTargetModal.tsx`
- Delete: `src/components/EnergyMap/modals/lists/CalorieTargetModal.spec.tsx`
- Delete: `src/components/EnergyMap/common/TrackerCalorieTargetDropdown.tsx`
- Delete: `src/components/EnergyMap/common/TrackerCalorieTargetDropdown.spec.tsx`
- Test: `src/components/EnergyMap/modals/fullscreen/SettingsModal.spec.tsx`
- Test: `src/components/EnergyMap/EnergyMapCalculator.spec.tsx`

**Interfaces:**
- `EnergyMapCalculator.tsx`:
  - Remove `CalorieTargetModal` import, animated modal hook, `openCalorieTargetPicker`, and `handleOpenCalorieTargetFromStepRanges`.
  - Add stack-safe `handleOpenCalorieMapFromBreakdown`: if `calorieMapModal.isOpen && !calorieMapModal.isClosing`, call `closeCalorieBreakdown()`; else call `showCalorieMapModal()`. (Review Focus #5.)
  - Pass `onOpenCalorieMap={showCalorieMapModal}` to `TrackerScreen`, `HomeScreen`, `SettingsModal`, and `MacroPickerModal`.
  - Pass `onOpenCalorieMap={handleOpenCalorieMapFromBreakdown}` to `CalorieBreakdownModal`.
  - Pass full unified-hub props (`calorieTargetOptions`, `selectedCalorieTargetKey`, `activeTargetResolution`, `activeTargetCue`, `healthSyncConnected`, `onSelectCalorieTarget`, `pinnedCalorieTargets`, `onTogglePinnedCalorieTarget`) to lazy `CalorieMapModal`.
  - Pass `isExplicitStepRangeSelected` to `StepRangesModal`.
- `SettingsModal.tsx`:
  - **Food & Nutrition → Calorie target** calls `onOpenCalorieMap` (replacing `onOpenCalorieTargetPicker`).
  - **Activity & Steps:** remove `Use target steps for today's TDEE` toggle (`injectCalorieTargetStepsToTdee`) and remove duplicate `Step ranges` picker row.
- `MacroPickerModal.tsx`:
  - Rename/rewire `onOpenCalorieTargetModal` → `onOpenCalorieMap` on the `Active target` button.

- [ ] **Step 1: Update `SettingsModal.spec.tsx` and `EnergyMapCalculator.spec.tsx` for the new unified flow**

Assert:
- `SettingsModal.spec.tsx`: Activity & Steps no longer renders `Use target steps for today's TDEE` or the duplicate `Step ranges` row; Food & Nutrition **Calorie target** invokes `onOpenCalorieMap`.
- `EnergyMapCalculator.spec.tsx`: opening `CalorieMapModal` → `Breakdown` → `Change Target` closes the breakdown to reveal the existing `CalorieMapModal` instead of stacking a second one (Review Focus #5).

- [ ] **Step 2: Run specs to verify failures**

Run: `npx vitest run src/components/EnergyMap/modals/fullscreen/SettingsModal.spec.tsx src/components/EnergyMap/EnergyMapCalculator.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Wire orchestrator, update `SettingsModal` and `MacroPickerModal`, and delete the 4 obsolete files**

Delete `CalorieTargetModal.tsx`, `CalorieTargetModal.spec.tsx`, `TrackerCalorieTargetDropdown.tsx`, and `TrackerCalorieTargetDropdown.spec.tsx`. Confirm zero remaining references across `src/` and `tests/` with `rg`.

- [ ] **Step 4: Run specs and grep check**

Run: `npx vitest run src/components/EnergyMap/modals/fullscreen/SettingsModal.spec.tsx src/components/EnergyMap/EnergyMapCalculator.spec.tsx && ! rg -n "CalorieTargetModal|TrackerCalorieTargetDropdown" src/ tests/ && ! rg -n "injectCalorieTargetStepsToTdee" src/`
Expected: PASS and zero matches.

- [ ] **Step 5: Commit**

```bash
git add -A src/components/EnergyMap/EnergyMapCalculator.tsx src/components/EnergyMap/modals/fullscreen/SettingsModal.tsx src/components/EnergyMap/modals/pickers/MacroPickerModal.tsx src/components/EnergyMap/modals/fullscreen/SettingsModal.spec.tsx src/components/EnergyMap/EnergyMapCalculator.spec.tsx src/components/EnergyMap/modals/lists/ src/components/EnergyMap/common/TrackerCalorieTargetDropdown.tsx src/components/EnergyMap/common/TrackerCalorieTargetDropdown.spec.tsx
git commit -m "refactor(targets): consolidate all entry points into CalorieMapModal and remove old pickers"
```

---

### Task 8: Topic Docs & Full Verification

**Files:**
- Modify: `docs/agents/steps-and-targets.md`
- Modify: `docs/agents/screens-and-cards.md`
- Modify: `docs/agents/energy-analytics-ui.md`
- Modify: `docs/agents/architecture-and-store.md`

- [ ] **Step 1: Update the 4 topic docs**

Reflect:
- `CalorieMapModal` as the single Target Hub (replacing `CalorieTargetModal` and `TrackerCalorieTargetDropdown`).
- Option A resolution model, `DEFAULT_CALORIE_TARGET_SELECTION.type = 'live_steps'`, disconnected `step_goal` fallback, and runtime `healthSyncConnected: boolean | null` replacing `injectCalorieTargetStepsToTdee`.
- `TrackerScreen`'s inline status cue and updated 5-block `[data-day-swap]` contract.
- `CalorieBreakdownModal`'s shared `Change Target` button and `StepEstimatorCard`'s `Estimate` label.
- Do **not** modify root `AGENTS.md`.

- [ ] **Step 2: Run full CI verification suite**

Run: `npm run typecheck && npm run lint:ci && npm run test && npm run test:ui && npm run build`
Expected: All checks PASS, including `tests/constants/appIcons.test.ts`, `tests/scripts/agentsDocs.test.ts`, `tests/scripts/remainingJavaScript.test.ts`, `tests/utils/unitLiterals.test.ts`, and clean Vite chunking (`dist/index.html` keeps `CalorieMapModal` lazy-loaded).

- [ ] **Step 3: Commit docs**

```bash
git add docs/agents/steps-and-targets.md docs/agents/screens-and-cards.md docs/agents/energy-analytics-ui.md docs/agents/architecture-and-store.md
git commit -m "docs(agents): document unified Calorie Map target hub and Option A resolution"
```
