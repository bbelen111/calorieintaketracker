# Daily Ledger Yesterday Section & Unlogged-Intake Truthfulness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign Logbook's `DayLedgerCard` into a two-section unified card with a docked Option B2 Yesterday footer (finalized TDEE, Eaten, Balance, verdict, mini TDEE burn bar, direct tap to `DayLedgerModal`) and enforce one canonical `intake > 0` truthfulness rule across the Daily Ledger, Ledger Calendar/Month summary, Rolling Energy Balance, and Smart Adaptive Thermogenesis.

**Architecture:** Introduce a single pure `hasLoggedFood(snapshot)` helper in `src/utils/calculations/dailySnapshots.js` (zero storage schema changes) and gate balance/deficit/verdict/adaptation math at the read boundary across `dayLedgerPresentation.js`, `rollingEnergyBalance.js`, `adaptiveThermogenesis.js`, and their UI consumers. Add `yesterdayKey` and `yesterdayPreview` additively to `buildDayLedgerCardSummary`, wire `handleOpenDayLedgerDetail` into `LogbookScreen`, and split `DayLedgerCard` with `border-t border-border/50` mirroring `InsightsScreen`'s `Body & Composition` card.

**Tech Stack:** React 18, Vite 8, Zustand 4, Tailwind CSS v4 (`@theme inline` semantic tokens), Lucide React, Node test runner (`node --test`), Vitest + React Testing Library (`vitest run`).

**Spec:** `docs/superpowers/specs/2026-12-15-daily-ledger-yesterday-and-unlogged-intake-design.md`

---

## Global Constraints

- Semantic CSS tokens only (`bg-surface`, `border-border`, `text-muted`, `text-accent-*`) so all 8 app themes work.
- Full `kcal` / `kJ` unit formatting via `useUnits()` / `createUnitFormatter()`.
- No `dailySnapshots` persistence schema migration; `buildDailySnapshot` continues storing `tdee`, `intake`, `deficit`.
- No Home screen changes, no Phase card or Logbook ordering changes, no explicit "fasting day" flag.
- Preserve `buildDayLedgerCardSummary(...).yesterday` backward compatibility (`GoalPlanCard`, `heroActionMetrics`, existing unit tests).
- Both test suites (`npm test`, `npm run test:ui`), `npm run lint:ci`, and `npm run build` must pass.

## Review Focus

1. `DAY_LEDGER_BALANCE_META[preview.balanceKind]` null dereference when `intake === 0` in `DayLedgerModal.jsx` and `calendarLedgerMode.jsx` → pinned in Tasks 3 and 4.
2. Brand-new user with launch-seeded `intake: 0` snapshots (`trackedDays === 0`): `LogbookScreen` must show `No days yet` with no Yesterday footer, `RollingEnergyBalance` must return `hasData: false`, and `LedgerMonthSummaryContent` must render `—` instead of `-2,500 avg` → pinned in Tasks 1, 2, 4, and 5.
3. `kJ` unit mode on `DayLedgerCard`'s docked Yesterday footer and `7-day` / `14-day` average split: values convert via `useUnits()` and 3rd-column label stays single-word (no `target ...` suffix) → pinned in Task 5.
4. `RollingEnergyBalanceModal.jsx` bar chart (`getBalanceForSnapshot`) disagreeing with `calculateRollingEnergyBalance` on `intake === 0` days → pinned in Task 2.
5. Existing user (`trackedDays > 0`) with no snapshot at all for yesterday (`yesterdayPreview === null`): `DayLedgerCard` must render a non-interactive muted `No snapshot recorded` row (no button, no chevron, no `0 kcal`) → pinned in Task 5.

---

### Task 1: Canonical `hasLoggedFood` helper and Daily Ledger presentation models

**Files:**
- Modify: `src/utils/calculations/dailySnapshots.js`
- Modify: `src/utils/calculations/dayLedgerPresentation.js`
- Test: `tests/utils/dailySnapshots.test.js`, `tests/utils/dayLedgerPresentation.test.js`

**Interfaces:**
- Produces (`src/utils/calculations/dailySnapshots.js`):
  - `hasLoggedFood(snapshot) => boolean` — returns `true` iff `snapshot` is a non-null plain object and `snapshot.intake` is a finite number `> 0` (`null`/`undefined`/`''`/`NaN`/`<= 0`/non-object return `false`).
- Produces (`src/utils/calculations/dayLedgerPresentation.js`):
  - `buildDaySnapshotPreview(snapshot)` adds `hasLoggedFood: boolean`; when `false`, returns `deficit: null`, `balanceKind: null`, `targetDeviation: null` while keeping `tdee`, `intake: 0`, `goalTarget`, `barSegments`, `rawRows`, steps, and burns intact.
  - `summarizeMonthSnapshots(...)` adds `foodLoggedDays: number`; aggregates `totalIntake`, `totalBalance`, `deficitDays`, `surplusDays`, `maintenanceDays`, `estimatedWeightChangeKg` over `foodLoggedDays` only; returns `avgIntake: null`, `avgBalance: null`, `totalBalance: null` when `foodLoggedDays === 0`, while `daysTracked`, `avgTdee`, `avgSteps` continue using all valid snapshots.
  - `buildDayLedgerCardSummary(...)` preserves all existing fields (including `yesterday: null` when yesterday has `intake === 0`) and adds `yesterdayKey: string | null` and `yesterdayPreview: ReturnType<typeof buildDaySnapshotPreview> | null` built from `source[yesterdayKey]` regardless of `intake`.

- [ ] **Step 1: Write failing tests in `tests/utils/dailySnapshots.test.js` and `tests/utils/dayLedgerPresentation.test.js`**

Add tests covering:
- `tests/utils/dailySnapshots.test.js`:
  - `hasLoggedFood` returns `true` for `{ intake: 1 }`, `{ intake: '1850' }` and `false` for `{ intake: 0 }`, `{ intake: -50 }`, `{ intake: null }`, `{ intake: undefined }`, `{ intake: '' }`, `{ intake: NaN }`, `null`, `undefined`, `'str'`, `[]`.
- `tests/utils/dayLedgerPresentation.test.js`:
  - `buildDaySnapshotPreview` with `{ intake: 0, tdee: 2062, deficit: 2062, bmr: 1600, stepCalories: 462, goalAtSnapshot: 'maintenance', goalTarget: 0 }` asserts `hasLoggedFood === false`, `deficit === null`, `balanceKind === null`, `targetDeviation === null`, `tdee === 2062`, `intake === 0`, and `barSegments.length > 0`.
  - `summarizeMonthSnapshots` with mixed logged + `intake: 0` days asserts `daysTracked` includes all valid days (driving `avgTdee`/`avgSteps`), while `foodLoggedDays`, `avgIntake`, `avgBalance`, `totalBalance`, `deficitDays`, `surplusDays`, `maintenanceDays`, and `estimatedWeightChangeKg` ignore `intake: 0` days.
  - `summarizeMonthSnapshots` for a month containing ONLY `intake: 0` snapshots (and update existing empty-month test) asserts `foodLoggedDays === 0`, `avgIntake === null`, `avgBalance === null`, `totalBalance === null`, `deficitDays === 0`, `estimatedWeightChangeKg === 0`, while `avgTdee` reflects the valid snapshots' TDEE (`0` when empty).
  - `buildDayLedgerCardSummary` when yesterday is `intake: 0` (both with earlier logged days and with empty history) exposes `yesterdayKey` and `yesterdayPreview` (`hasLoggedFood: false`, `tdee > 0`, `deficit: null`, `balanceKind: null`) while preserving `yesterday: null` and `trackedDays`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/utils/dailySnapshots.test.js tests/utils/dayLedgerPresentation.test.js`
Expected: FAIL (missing `hasLoggedFood` export / old `intake: 0` preview & month summary assertions).

- [ ] **Step 3: Implement `hasLoggedFood` and update `dayLedgerPresentation.js`**

- In `src/utils/calculations/dailySnapshots.js`, export `hasLoggedFood(snapshot)`.
- In `src/utils/calculations/dayLedgerPresentation.js`:
  - Import `hasLoggedFood` from `./dailySnapshots.js`.
  - Update `summarizeMonthSnapshots` to track `foodLoggedDays`, gate intake/balance/kind/weight-change aggregation on `hasLoggedFood(snapshot)`, and set `avgIntake`, `avgBalance`, `totalBalance` to `null` when `foodLoggedDays === 0`.
  - Update `buildDaySnapshotPreview` to include `hasLoggedFood: foodLogged` and return `deficit: null`, `balanceKind: null`, `targetDeviation: null` when `!foodLogged`.
  - Update `buildDayLedgerDetailModel` so any consumer of `preview` handles nullable `preview.deficit` / `preview.balanceKind` cleanly.
  - Update `buildDayLedgerCardSummary` to compute `yesterdayKey` and `yesterdayPreview = normalizedToday ? buildDaySnapshotPreview(source[yesterdayKey]) : null`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/utils/dailySnapshots.test.js tests/utils/dayLedgerPresentation.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/utils/calculations/dailySnapshots.js src/utils/calculations/dayLedgerPresentation.js tests/utils/dailySnapshots.test.js tests/utils/dayLedgerPresentation.test.js
git commit -m "feat: gate snapshot balance presentation on logged food intake"
```

---

### Task 2: Exclude unlogged-food (`intake <= 0`) snapshots from Rolling Energy Balance & Smart Adaptive Thermogenesis

**Files:**
- Modify: `src/utils/calculations/rollingEnergyBalance.js`
- Modify: `src/utils/calculations/adaptiveThermogenesis.js`
- Modify: `src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.jsx`
- Test: `tests/utils/rollingEnergyBalance.test.js`, `tests/utils/adaptiveThermogenesis.test.js`, `src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.spec.jsx`

**Interfaces:**
- Consumes: `hasLoggedFood(snapshot)` from `src/utils/calculations/dailySnapshots.js`.
- Produces:
  - `parseDailyEnergyBalance(snapshot)` returns `null` when `!hasLoggedFood(snapshot)`.
  - `getSmartWindowRecords(...)` in `adaptiveThermogenesis.js` excludes snapshots where `!hasLoggedFood(snapshot)`.
  - `getBalanceForSnapshot(snap)` in `RollingEnergyBalanceModal.jsx` returns `null` when `!hasLoggedFood(snap)`.

- [ ] **Step 1: Write failing tests**

- `tests/utils/rollingEnergyBalance.test.js`:
  - `parseDailyEnergyBalance({ date: '2026-03-10', tdee: 2500, intake: 0 })` returns `null`, and `{ date: '2026-03-10', tdee: 2500, intake: -10 }` returns `null`.
  - `calculateRollingEnergyBalance` with only `intake: 0` snapshots returns `{ hasData: false, trackedDays: 0, rollingBalance: 0, averageDailyBalance: null }`; mixed logged + `intake: 0` snapshots ignore the `intake: 0` days completely.
- `tests/utils/adaptiveThermogenesis.test.js`:
  - Smart AT excludes `intake: 0` snapshots from the 28-day regression window (13 logged days + 5 `intake: 0` days stays `insufficientData: true` for `minValidDays: 14`, and `intake: 0` days never inject `-tdee` balance).
- `src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.spec.jsx`:
  - A day with `intake: 0` and valid `tdee` is omitted from the rendered timeline bars and rolling balance summary stats.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/utils/rollingEnergyBalance.test.js tests/utils/adaptiveThermogenesis.test.js` and `npx vitest run src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.spec.jsx`
Expected: FAIL (`intake: 0` snapshots are still parsed as `-tdee` deficits).

- [ ] **Step 3: Implement `hasLoggedFood` guards**

- Import `hasLoggedFood` from `./dailySnapshots.js` in `src/utils/calculations/rollingEnergyBalance.js` and `src/utils/calculations/adaptiveThermogenesis.js`.
- Import `hasLoggedFood` from `../../../../utils/calculations/dailySnapshots` in `src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.jsx`.
- Guard `parseDailyEnergyBalance`, `getSmartWindowRecords`, and `getBalanceForSnapshot` with `if (!hasLoggedFood(snapshot)) return null` / `if (!hasLoggedFood(snapshot)) return records`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/utils/rollingEnergyBalance.test.js tests/utils/adaptiveThermogenesis.test.js` and `npx vitest run src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.spec.jsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/utils/calculations/rollingEnergyBalance.js src/utils/calculations/adaptiveThermogenesis.js src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.jsx tests/utils/rollingEnergyBalance.test.js tests/utils/adaptiveThermogenesis.test.js src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.spec.jsx
git commit -m "fix: exclude unlogged-food snapshots from rolling balance and smart AT"
```

---

### Task 3: Truthful `No food logged` state in `DayLedgerModal`

**Files:**
- Modify: `src/components/EnergyMap/modals/info/DayLedgerModal.jsx`
- Test: `src/components/EnergyMap/modals/info/DayLedgerModal.spec.jsx`

**Interfaces:**
- Consumes: `preview.hasLoggedFood`, `preview.balanceKind`, `preview.deficit` from `buildDayLedgerDetailModel` / `buildDaySnapshotPreview` (Task 1).

- [ ] **Step 1: Write failing test in `src/components/EnergyMap/modals/info/DayLedgerModal.spec.jsx`**

Add test rendering `DayLedgerModal` with an unlogged-food snapshot (`{ ...SNAPSHOT, intake: 0, deficit: 2540, goalTarget: 300 }`):
- Asserts `2,540` (`TDEE`), `Eaten 0 kcal`, `No food logged`, and `—` are rendered in the hero TDEE card.
- Asserts `Deficit` and `-2,540` are NOT rendered anywhere in the modal.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/EnergyMap/modals/info/DayLedgerModal.spec.jsx`
Expected: FAIL (crashes on `kindMeta.textClass` / `kindMeta.label` when `balanceKind` is `null`).

- [ ] **Step 3: Update `DayLedgerModal.jsx` hero TDEE card**

In `src/components/EnergyMap/modals/info/DayLedgerModal.jsx`:
- Keep `kindMeta = preview && preview.balanceKind ? (DAY_LEDGER_BALANCE_META[preview.balanceKind] ?? null) : null`.
- In the hero TDEE card right column: when `preview.hasLoggedFood && kindMeta`, render `kindMeta.label` and `formatSignedBalance(preview.deficit, units)` in `kindMeta.textClass`; otherwise render muted (`text-muted`) `No food logged` and `—`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/EnergyMap/modals/info/DayLedgerModal.spec.jsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/EnergyMap/modals/info/DayLedgerModal.jsx src/components/EnergyMap/modals/info/DayLedgerModal.spec.jsx
git commit -m "fix: show truthful no-food-logged state in DayLedgerModal"
```

---

### Task 4: Ledger Calendar dashed `No food` cell, legend, day preview, and null-safe month summary

**Files:**
- Modify: `src/components/EnergyMap/modals/common/calendarLedgerMode.jsx`
- Test: `src/components/EnergyMap/modals/common/CalendarModal.spec.jsx`

**Interfaces:**
- Consumes: `preview.hasLoggedFood`, `preview.balanceKind`, `preview.deficit` and `monthSummary.foodLoggedDays`, nullable `avgIntake` / `avgBalance` / `totalBalance` from Task 1.

- [ ] **Step 1: Write failing tests in `src/components/EnergyMap/modals/common/CalendarModal.spec.jsx`**

Add tests in `describe('CalendarModal (ledger mode) ...')`:
1. Unlogged-food day (`2026-03-04` with `intake: 0`) stays selectable, has dashed neutral cell styling (`border-dashed`, NOT `bg-accent-red/10`), and `LedgerCalendarLegend` renders `No food`.
2. Clicking day `4` (`2026-03-04`) shows `Burned` `2,500`, `Eaten` `0`, `—`, and `No food logged` in the Day Preview panel (and never `-2,500` or `Deficit`).
3. Rendering ledger mode for a month containing ONLY `intake: 0` snapshots renders `—` for `in`, `avg`, and `total` balance in `Month Summary` (never `-2,500 avg`) while still displaying `burn` (`2,500`) and `Avg Steps`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/EnergyMap/modals/common/CalendarModal.spec.jsx`
Expected: FAIL (red cell / `Null` property access / `units.energy.value(null)` or `getDailyBalanceKind(null)` mismatch).

- [ ] **Step 3: Update `calendarLedgerMode.jsx`**

- `getLedgerCellClass`: when `day.hasSnapshot && !isSelected` and `preview && !preview.hasLoggedFood`, return `bg-surface-highlight/40 border-dashed border-border${isFocused ? ' ring-2 ring-border' : ''} cursor-pointer`.
- `LedgerCalendarCell`: pass `dailySnapshots` preview check so an unselected `intake === 0` day renders its day number in `text-muted`.
- `LedgerCalendarLegend`: append a compact dashed neutral swatch labeled `No food`.
- `LedgerDayPreviewContent`: when `dayPanelPreview && !dayPanelPreview.hasLoggedFood`, render `Eaten` as `0`, center balance as `—` (`text-muted`) with sublabel `No food logged` (`text-muted`), keeping `Burned`, mini bar, and measurement tiles intact.
- `LedgerMonthSummaryContent`: guard `monthSummary.avgIntake`, `monthSummary.avgBalance`, and `monthSummary.totalBalance` against `null` — render `—` in `text-muted` when `null`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/EnergyMap/modals/common/CalendarModal.spec.jsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/EnergyMap/modals/common/calendarLedgerMode.jsx src/components/EnergyMap/modals/common/CalendarModal.spec.jsx
git commit -m "fix: render unlogged-food days honestly in Ledger Calendar and month summary"
```

---

### Task 5: Redesigned Logbook `DayLedgerCard` (Option B2) and `EnergyMapCalculator` wiring

**Files:**
- Modify: `src/components/EnergyMap/screens/LogbookScreen.jsx`
- Modify: `src/components/EnergyMap/EnergyMapCalculator.jsx`
- Test: `src/components/EnergyMap/screens/LogbookScreen.spec.jsx`

**Interfaces:**
- Consumes: `summary.yesterdayKey`, `summary.yesterdayPreview` from `buildDayLedgerCardSummary` (Task 1); `handleOpenDayLedgerDetail` from `EnergyMapCalculator.jsx`.
- Produces: `LogbookScreen` accepts `onOpenDayDetail(dateKey)` prop (optional, defaults cleanly if omitted), forwarding to `LogbookBody` → `DayLedgerCard`.

- [ ] **Step 1: Update and expand `src/components/EnergyMap/screens/LogbookScreen.spec.jsx`**

- Update existing `DayLedgerCard` assertions to match Option B2:
  - Upper `CardStatSplit` renders `7-day avg balance` and `14-day avg balance` via `CardStatMetric` (colored signed values + `kcal`/`kJ`).
  - Docked Yesterday button renders `Yesterday`, formatted short date (`Mon, Dec 14`), verdict (`On target` / `<signed> vs target` / `No target recorded` / `No food logged`), mini TDEE burn bar (when `barSegments.length > 0`), and 3-column equation (`TDEE` / `Eaten` / single-word `Deficit` | `Surplus` | `Maintenance` | `Balance` — verifying no `target -300` string appears inside the Yesterday button).
- Add new tests:
  - Tapping the top overview button calls `onOpenDayLedger`; tapping the docked Yesterday button calls `onOpenDayDetail(yesterdayKey)`.
  - Existing user (`trackedDays > 0`) with `intake: 0` yesterday renders yesterday's finalized TDEE + mini burn bar + `No food logged` + `—` for Eaten and Balance, and tapping calls `onOpenDayDetail(yesterdayKey)`.
  - Brand-new user (`trackedDays === 0`, even with launch-seeded `intake: 0` yesterday) renders `No days yet` and NO docked Yesterday footer.
  - Existing user (`trackedDays > 0`) with NO snapshot for yesterday (`yesterdayPreview === null`) renders a non-interactive muted `No snapshot recorded` row (no Yesterday button, no `0 kcal`).
  - `kJ` unit mode (`energyUnit: 'kj'`): converts 7d/14d avg, TDEE, Eaten, Balance, and off-target deviation to `kJ` with single-word labels.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/EnergyMap/screens/LogbookScreen.spec.jsx`
Expected: FAIL (old layout still renders Yesterday inside `CardStatSplit` without TDEE or docked footer).

- [ ] **Step 3: Wire `onOpenDayDetail` and implement Option B2 `DayLedgerCard`**

- In `src/components/EnergyMap/EnergyMapCalculator.jsx`: pass `onOpenDayDetail={handleOpenDayLedgerDetail}` to `<LogbookScreen />`.
- In `src/components/EnergyMap/screens/LogbookScreen.jsx`:
  - Forward `onOpenDayDetail` through `LogbookScreen` → `LogbookBody` → `DayLedgerCard`.
  - Refactor `DayLedgerCard` into a single `bg-surface rounded-2xl border border-border shadow-lg overflow-hidden` container with two sections separated by `border-t border-border/50`:
    1. **Top overview button** (`p-5 md:p-6`, `onClick={onOpen}`): header, 14-day strip, symmetric `CardStatSplit` (`7-day avg balance` | `14-day avg balance` rendered with `CardStatMetric`), and `Tap to browse every day` / `Tap to open the ledger` cue.
    2. **Docked Yesterday footer** (`px-5 md:px-6 py-4 border-t border-border/50`, rendered only when `hasData`):
       - When `yesterdayPreview` exists: `<button type="button" onClick={() => onOpenDayDetail?.(yesterdayPreview.date)}>` with Row 1 (`Yesterday · <Weekday, Mon D>` + verdict + `ChevronRight`), Row 2 (mini TDEE burn bar when `barSegments.length > 0`), Row 3 (`grid-cols-3 gap-2 items-end` showing `TDEE` | `Eaten` | single-word `Balance` kind).
       - When `yesterdayPreview` is `null`: non-interactive muted `Yesterday · <Weekday, Mon D>` + `No snapshot recorded` row.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/EnergyMap/screens/LogbookScreen.spec.jsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/EnergyMap/screens/LogbookScreen.jsx src/components/EnergyMap/EnergyMapCalculator.jsx src/components/EnergyMap/screens/LogbookScreen.spec.jsx
git commit -m "feat: redesign Logbook Daily Ledger card with docked Yesterday TDEE section"
```

---

### Task 6: Full-suite verification & build check

**Files:**
- Verify only (no new edits expected unless a test/lint issue is caught)

- [ ] **Step 1: Run full Node logic test suite**

Run: `npm test`
Expected: All logic tests pass with 0 failures.

- [ ] **Step 2: Run full Vitest UI test suite**

Run: `npm run test:ui`
Expected: All UI tests pass with 0 failures.

- [ ] **Step 3: Run CI linter**

Run: `npm run lint:ci`
Expected: 0 ESLint errors.

- [ ] **Step 4: Run production Vite build**

Run: `npm run build`
Expected: Build completes cleanly and emits `dist/index.html`.
