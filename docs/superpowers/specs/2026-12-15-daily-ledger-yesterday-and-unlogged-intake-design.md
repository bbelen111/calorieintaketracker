# Daily Ledger Yesterday Section & Unlogged-Intake Truthfulness Design

- **Date:** 2026-12-15
- **Status:** Draft (pending builder check & user approval)
- **Interactive Mockup Reference:** `daily-ledger-yesterday-mockups.html` (Option B2 with mini TDEE burn bar)

---

## 1. Intent & Why

The user wants quick, glanceable visibility into **yesterday's finalized TDEE**—since today's TDEE on Home is always mid-day and incomplete—with one-tap navigation directly into yesterday's `DayLedgerModal`.

Exploring this against the current codebase uncovered two connected gaps:

1. **Crowded Yesterday summary & indirect navigation on Logbook:** `DayLedgerCard` in `src/components/EnergyMap/screens/LogbookScreen.jsx` currently squeezes `Yesterday` into half of a two-column `CardStatSplit` alongside `Average balance`. That slot shows only net balance (no TDEE, no intake), and tapping anywhere on the card opens the monthly Ledger Calendar instead of yesterday's `DayLedgerModal`.
2. **Split-brain handling of `intake === 0` snapshots:** While `buildDayLedgerCardSummary`, goal-target deviation, and Home's `Today's balance` metric already treat `intake <= 0` as "no food logged", five other surfaces treat a `0`-intake snapshot (such as a launch-seeded day, an unlogged food day, or today before breakfast) as a full negative deficit (`tdee - 0`, e.g., `-2,800 Deficit`):
   - `DayLedgerModal` (`src/components/EnergyMap/modals/info/DayLedgerModal.jsx`)
   - Ledger Calendar cells, day preview, and monthly summary (`src/components/EnergyMap/modals/common/calendarLedgerMode.jsx` and `summarizeMonthSnapshots` in `src/utils/calculations/dayLedgerPresentation.js`)
   - Rolling Energy Balance calculations (`src/utils/calculations/rollingEnergyBalance.js`)
   - Rolling Energy Balance chart modal (`src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.jsx`)
   - Smart Adaptive Thermogenesis regression (`src/utils/calculations/adaptiveThermogenesis.js`)

This design solves both together: redesigning Logbook's `DayLedgerCard` with an independently tappable docked Yesterday section (modeled on `InsightsScreen`'s `Body & Composition` card), and enforcing one canonical `intake > 0` truthfulness rule across all balance, verdict, and metabolic adaptation paths.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Redesign `DayLedgerCard` in `LogbookScreen.jsx` into a two-section unified card with a docked **Yesterday** footer (Option B2) showing finalized **TDEE**, **Eaten**, **Balance**, goal verdict, and a **mini TDEE burn composition bar**, tapping straight into yesterday's `DayLedgerModal`.
- Free the card's upper `CardStatSplit` to pair **7-day avg balance** and **14-day avg balance** symmetrically while keeping the upper section tappable to open the monthly Ledger Calendar.
- Establish one canonical `hasLoggedFood(snapshot)` (`intake > 0`) truthfulness rule across all Daily Ledger UI, Calendar/Month summaries, Rolling Energy Balance (logic + modal), and Smart Adaptive Thermogenesis.
- Preserve real finalized TDEE, step counts, training/cardio burns, and measurements on `intake === 0` days so users can inspect yesterday's TDEE even when no food was logged.

### Non-Goals
- No new Home screen card or Home Hero slot metric changes.
- No changes to Logbook's Phase cards (`Active Phases` / `Completed Phases`) or card ordering (the phase system is out of scope for a separate future redo).
- No `dailySnapshots` persistence schema migration (existing stored snapshots remain compatible as-is).
- No explicit "intentional 24h fasting day" toggle or flag.

### Anti-Goals (Failure Conditions)
- Displaying a fake `-2,800 Deficit` (or any non-null balance, surplus/deficit kind, or goal verdict) anywhere in the app when `intake <= 0`.
- Truncating column labels in the docked Yesterday footer on a 375px mobile viewport or in `kJ` unit mode.
- Breaking the brand-new-user empty state (`trackedDays === 0` with launch-seeded `intake: 0` snapshots must continue showing `No days yet` and must hide the Yesterday footer).
- Allowing `RollingEnergyBalanceModal`'s bar chart to disagree with `calculateRollingEnergyBalance` summary stats on `intake === 0` days.

---

## 3. Constraints

- **Stack & Styling:** React 18 + Vite 8 + Zustand + Tailwind v4 (`@theme inline` semantic tokens in `src/index.css`). All surfaces, borders, text, and accents must use existing semantic classes (`bg-surface`, `border-border`, `text-muted`, `text-accent-*`, etc.) so all 8 app themes render cleanly.
- **Units:** Full `kcal` and `kJ` support via `useUnits()` / `createUnitFormatter()`.
- **Compatibility:** Preserve `buildDayLedgerCardSummary(...).yesterday` and existing contracts consumed by `GoalPlanCard`, `heroActionMetrics`, and `dayLedgerPresentation.test.js` where `intake === 0` is not counted as a food-logged day.
- **Verification:** Both automated test tiers (`npm test` / `node --test` and `npm run test:ui` / Vitest+jsdom) and `npm run lint:ci` must pass.

---

## 4. Approaches Considered & Decisions

1. **Where Yesterday's TDEE lives:**
   - *Considered:* (a) 5th slim card on Home, (b) docked footer inside Home's Hero card, (c) configurable Home Hero metric slot, (d) redesigning Logbook's existing `DayLedgerCard` using `InsightsScreen`'s `Body & Composition` multi-section card grammar.
   - *Picked:* **(d) Logbook `DayLedgerCard`** — avoids adding scroll height to Home, upgrades the existing cramped Yesterday column, and follows an established UI pattern (`Body & Composition`).
2. **Docked Yesterday layout on `DayLedgerCard`:**
   - *Considered:* Option A (Yesterday section on top, 14-day overview below), Option B1 (overview on top, 2-line Yesterday receipt docked at bottom), Option B2 (overview on top, compact 3-column mini-ledger `TDEE | Eaten | Balance` docked at bottom with mini TDEE burn bar), Option C (Option A + burn bar).
   - *Picked:* **Option B2 with mini TDEE burn bar ON** — keeps the card compact like `Body & Composition`'s footer while preventing wrapping/truncation in `kcal` and `kJ` modes. Dropping `target -300` from the narrow 3rd column ensures every column label stays single-word (`TDEE`, `Eaten`, `Deficit`/`Surplus`/`Maintenance`/`Balance`).
3. **Breadth of `intake === 0` truthfulness fix:**
   - *Considered:* Ledger-only (card + modal + calendar/month summary) vs. Full breadth (Ledger + Rolling Energy Balance + Smart Adaptive Thermogenesis).
   - *Picked:* **Full breadth** — eliminates split-brain across every analytics and UI surface under one shared `intake > 0` rule.

---

## 5. Detailed Specification — Part 1: Canonical "No Food Logged" Truthfulness Contract

### 5.1 Canonical Helper (`src/utils/calculations/dailySnapshots.js`)
Export a pure helper:
- `hasLoggedFood(snapshot)`: returns `true` if and only if `snapshot` is a non-null plain object and `snapshot.intake !== null && snapshot.intake !== undefined && snapshot.intake !== ''` with `Number.isFinite(Number(snapshot.intake)) && Number(snapshot.intake) > 0`. All missing, `null`, `NaN`, or `<= 0` values return `false`.

Placing `hasLoggedFood` in `dailySnapshots.js` avoids circular module dependencies: `dayLedgerPresentation.js` and `rollingEnergyBalance.js` already import from `dailySnapshots.js`, and `adaptiveThermogenesis.js` currently imports only `measurements/weight.js`.

### 5.2 Snapshot Storage Unchanged
`buildDailySnapshot` continues writing `tdee`, `intake` (`0` when no meals are logged), `deficit: tdee - intake`, `stepCount`, `trainingBurn`, `cardioBurn`, etc. All truthfulness gating happens at the read, presentation, and analytics boundaries so historical stored snapshots immediately behave truthfully with zero migration.

### 5.3 `buildDaySnapshotPreview` (`src/utils/calculations/dayLedgerPresentation.js`)
- Compute `const foodLogged = hasLoggedFood(snapshot);` and include `hasLoggedFood: foodLogged` on the returned preview object.
- When `foodLogged === true`: behavior is unchanged (`deficit`, `balanceKind`, `targetDeviation` computed normally).
- When `foodLogged === false`:
  - `deficit`: `null` (not `tdee`)
  - `balanceKind`: `null` (not `'deficit'`)
  - `targetDeviation`: `null` (already `null` inside `buildSnapshotTargetFields`)
  - `tdee`, `intake` (`0`), `goalTarget`, `stepCount`, `stepSource`, `stepSourceLabel`, `cardioBurn`, `trainingBurn`, `epocCarryInCalories`, `tefMode`, `adaptiveThermogenesisMode`, `barSegments`, and `rawRows` remain populated from the snapshot.
- Update `buildDayLedgerDetailModel` and all UI callers (`DayLedgerModal.jsx`, `calendarLedgerMode.jsx`, and existing `dayLedgerPresentation.test.js` assertions) to handle `balanceKind === null` and `deficit === null` safely without indexing `DAY_LEDGER_BALANCE_META[null]`.

### 5.4 `DayLedgerModal` (`src/components/EnergyMap/modals/info/DayLedgerModal.jsx`)
- Inside the Hero TDEE card:
  - Left column continues displaying `TDEE` (`units.energy.value(preview.tdee)` + `units.energy.unit`), `Eaten {units.energy.value(preview.intake)} {units.energy.unit}` (`Eaten 0 kcal`), and `Target ...` (without verdict when `targetDeviation === null`).
  - Right-hand balance column:
    - When `preview.hasLoggedFood` (and `kindMeta` exists): renders `kindMeta.label` and `formatSignedBalance(preview.deficit, units)` in `kindMeta.textClass` as today.
    - When `!preview.hasLoggedFood`: renders muted (`text-muted`) `No food logged` in place of `kindMeta.label` and muted (`text-muted`) `—` in place of the signed balance. Never renders red `Deficit` or `-2,800`.

### 5.5 Ledger Calendar & Month Summary (`calendarLedgerMode.jsx` & `summarizeMonthSnapshots`)
- **Calendar cells (`enrichLedgerCalendarCells`):** Any non-ghost, non-future day with `isValidDaySnapshot(dailySnapshots[cell.date])` remains `hasSnapshot: true` and `isSelectable: true`, even when `intake === 0`, so the user can inspect that day's finalized TDEE, burn segments, steps, sessions, and measurements.
- **Cell styling (`getLedgerCellClass`):** When `day.hasSnapshot && !isSelected` and `preview && !preview.hasLoggedFood`, render a neutral dashed-border cell (`bg-surface-highlight/40 border-dashed border-border`, plus `ring-2 ring-border` when focused) instead of `DAY_LEDGER_BALANCE_META.deficit.cellClass`. In `LedgerCalendarCell`, render the day number in `text-muted` when `!isSelected` and `!preview.hasLoggedFood` (matching unlogged/ghost muted readability while remaining clearly tappable).
- **Calendar legend (`LedgerCalendarLegend`):** Add a compact dashed swatch labeled `No food` alongside Deficit / Surplus / Maintenance / Selected.
- **Day preview (`LedgerDayPreviewContent`):**
  - When `dayPanelPreview && !dayPanelPreview.hasLoggedFood`:
    - Left (`Eaten`): renders `0` (matching `DayLedgerModal`'s `Eaten 0 kcal`).
    - Center (balance): renders muted `—` (`text-muted`) with sublabel `No food logged` (`text-muted`).
    - Right (`Burned`): renders `units.energy.value(dayPanelPreview.tdee)`, along with the mini composition bar and measurement/session tiles as usual.
- **Month summary (`summarizeMonthSnapshots` in `dayLedgerPresentation.js` & `LedgerMonthSummaryContent` in `calendarLedgerMode.jsx`):**
  - Keep `daysTracked` counting all valid snapshots `<= todayKey` in that month (used for `avgTdee` and `avgSteps`, and the `X/Y days` badge).
  - Add `foodLoggedDays` counting only snapshots in that month with `hasLoggedFood(snapshot)`.
  - Accumulate `totalIntake`, `totalBalance`, `deficitDays`, `surplusDays`, `maintenanceDays`, and `estimatedWeightChangeKg` **only over `foodLoggedDays`**.
  - When `foodLoggedDays > 0`: `avgIntake = Math.round(totalIntake / foodLoggedDays)`, `avgBalance = Math.round(totalBalance / foodLoggedDays)`, `estimatedWeightChangeKg = Math.round((totalBalance / ESTIMATED_ENERGY_PER_KG) * 100) / 100`.
  - When `foodLoggedDays === 0`: set `avgIntake: null`, `avgBalance: null`, `totalBalance: null` (keeping `totalIntake: 0`, `deficitDays: 0`, `surplusDays: 0`, `maintenanceDays: 0`, `estimatedWeightChangeKg: 0`), while `avgTdee` and `avgSteps` remain averaged over `daysTracked` (or `0` when `daysTracked === 0`).
  - In `LedgerMonthSummaryContent`, guard `monthSummary.avgIntake`, `monthSummary.avgBalance`, and `monthSummary.totalBalance` against `null`: render `—` in `text-muted` (and omit `avg` / `total` color classes when `null`).

### 5.6 Rolling Energy Balance (`rollingEnergyBalance.js` & `RollingEnergyBalanceModal.jsx`)
- **Core calculator (`src/utils/calculations/rollingEnergyBalance.js`):**
  - Update `parseDailyEnergyBalance(snapshot)` to require `hasLoggedFood(snapshot)` (`intake > 0`). If `intake <= 0`, return `null`.
  - This automatically excludes unlogged-food days (including today before any meal is logged) from `selectRollingBalanceDays`, `calculateRollingEnergyBalance`, `InsightsScreen`'s Rolling Energy Balance preview, and Home Hero's `7-day balance` metric.
- **Modal timeline (`src/components/EnergyMap/modals/fullscreen/RollingEnergyBalanceModal.jsx`):**
  - Update `getBalanceForSnapshot(snap)` to require `hasLoggedFood(snap)` (`intake > 0`), returning `null` otherwise. Unlogged-food days then render as empty calendar slots in the timeline bar chart, matching the summary metrics and the modal's own help text (*"Days with no log aren't counted as zero-intake days"*).

### 5.7 Smart Adaptive Thermogenesis (`src/utils/calculations/adaptiveThermogenesis.js`)
- In `getSmartWindowRecords`, replace `intake < 0` with `!hasLoggedFood(snapshot)` (`intake <= 0`) so unlogged-food days never enter the 28-day regression as a `-tdee` energy balance. (Crude AT is goal-driven and does not read intake.)

---

## 6. Detailed Specification — Part 2: Redesigned Logbook `DayLedgerCard` (Option B2)

### 6.1 Data Model (`buildDayLedgerCardSummary` in `dayLedgerPresentation.js`)
- Preserve all existing fields on `buildDayLedgerCardSummary`'s return value (`trackedDays`, `firstLoggedDate`, `windowDays`, `days`, `loggedDays`, `judgedDays`, `onTargetDays`, `avgBalance7`, `avgBalance14`, `yesterday`, `streak`, `streakGoal`, `tolerance`) so `GoalPlanCard`, `heroActionMetrics`, and existing tests keep working untouched.
- Add two additive fields:
  - `yesterdayKey`: the `YYYY-MM-DD` key for yesterday (`null` when `todayKey` is invalid).
  - `yesterdayPreview`: `buildDaySnapshotPreview(source[yesterdayKey])` (or `null` if no valid snapshot exists for yesterday). Unlike `yesterday` (which requires `intake > 0` for streak/on-target semantics), `yesterdayPreview` is populated whenever a valid snapshot exists for yesterday—including `intake === 0` days so Yesterday's finalized TDEE is still shown.

### 6.2 Wiring (`EnergyMapCalculator.jsx` → `LogbookScreen.jsx`)
- `EnergyMapCalculator.jsx` already defines `handleOpenDayLedgerDetail(dateKey)` (line 1087) which opens `DayLedgerModal` directly on `dateKey`.
- Pass `onOpenDayDetail={handleOpenDayLedgerDetail}` into `<LogbookScreen />`, forward it to `<LogbookBody />` and `<DayLedgerCard />`.

### 6.3 Card Structure & Visual Grammar (`DayLedgerCard` in `LogbookScreen.jsx`)
Mirror `InsightsScreen`'s `Body & Composition` card: one outer `bg-surface rounded-2xl border border-border shadow-lg overflow-hidden` container divided into two independently tappable regions by `border-t border-border/50`:

1. **Top Section — Ledger Overview (`p-5 md:p-6`, `<button type="button" onClick={onOpen} ...>`):**
   - **Header row (unchanged):** `CalendarRange` (`size={30}`, `text-accent-blue`), `Daily Ledger` heading, `Tracking since <date>` or `Browse your day-by-day energy history` subtitle, and right-side `LedgerHeadline` (`X days logged`) or `InsightStatus` (`No days yet`).
   - **When `hasData` (`trackedDays > 0`):**
     - **14-day strip:** On-target count, optional streak pill, `DayBalanceStrip` (`day-ledger-strip`), and `Dec 1` / `Yesterday` date anchors (unchanged).
     - **Freed `CardStatSplit` (`mt-3.5 pt-3.5 border-t border-border/50`):**
       - Left column: `CardStatMetric` for **`7-day avg balance`**, showing `formatSignedBalance(avgBalance7, units)` + `units.energy.unit` (when `avgBalance7 !== null`, colored via `DAY_LEDGER_BALANCE_META[getDailyBalanceKind(avgBalance7)].textClass`; when `null`, muted `—` with no unit).
       - Right column: `CardStatMetric` for **`14-day avg balance`**, using the same `CardStatMetric` grammar and color mapping.
   - **When `!hasData` (`trackedDays === 0`):**
     - Existing empty-state description paragraph; no `CardStatSplit`, no Yesterday footer.
   - **Action cue row:** `Tap to browse every day` (or `Tap to open the ledger`) + `ChevronRight`.

2. **Bottom Docked Section — Yesterday (`px-5 md:px-6 py-4 border-t border-border/50`, Option B2):**
   - Rendered **only when `hasData` (`trackedDays > 0`)**. Brand-new users (`trackedDays === 0`, even with launch-seeded `intake: 0` snapshots) see only the clean top empty state.
   - **Case A — `yesterdayPreview` is present (valid snapshot exists for yesterday):**
     - Entire section is a `<button type="button" onClick={() => onOpenDayDetail?.(yesterdayPreview.date)} ...>` opening `DayLedgerModal` directly on yesterday.
     - **Row 1 (Header + Verdict):**
       - Left: `Yesterday` (`font-semibold text-foreground`) + ` · <Weekday, Mon D>` (`font-normal text-muted`, formatted via `formatDateLabel(yesterdayPreview.date, { weekday: 'short', month: 'short', day: 'numeric' })`, e.g., `Mon, Dec 14`).
       - Right: Verdict + `ChevronRight`:
         - If `!yesterdayPreview.hasLoggedFood`: `No food logged` (`text-muted font-medium`)
         - Else if `yesterdayPreview.targetDeviation === null`: `No target recorded` (`text-muted`)
         - Else if `isDayOnTarget(yesterdayPreview.targetDeviation, tolerance)`: `On target` (`text-accent-green font-semibold`)
         - Else: `{formatSignedBalance(yesterdayPreview.targetDeviation, units)} vs target` (`text-accent-orange font-semibold`)
     - **Row 2 (Mini TDEE Burn Bar):**
       - Rendered when `yesterdayPreview.barSegments.length > 0` (`mt-2.5 flex h-1.5 w-full gap-[2px] rounded-full overflow-hidden`, using each segment's `colorClass` and proportional width `(segment.value / total) * 100` with `minWidth: '2px'`).
     - **Row 3 (3-Column Mini-Ledger, `mt-2.5 grid grid-cols-3 gap-2 items-end`):**
       - **Column 1 (Left — TDEE):**
         - Value: `units.energy.value(yesterdayPreview.tdee)` (`text-lg font-extrabold tabular-nums leading-none text-foreground`) + muted `units.energy.unit` (`text-[10px] font-normal text-muted ml-1`).
         - Label: `TDEE` (`text-[11px] text-muted mt-1`).
       - **Column 2 (Center — Eaten):**
         - Value: `yesterdayPreview.hasLoggedFood ? units.energy.value(yesterdayPreview.intake) : '—'` (`text-lg font-extrabold tabular-nums leading-none`, `text-foreground` when logged else `text-muted/70`) + muted `units.energy.unit` when logged.
         - Label: `Eaten` (`text-[11px] text-muted mt-1`).
       - **Column 3 (Right, `text-right` — Balance):**
         - Value: `yesterdayPreview.hasLoggedFood ? formatSignedBalance(yesterdayPreview.deficit, units) : '—'` (`text-lg font-extrabold tabular-nums leading-none`, colored via `DAY_LEDGER_BALANCE_META[yesterdayPreview.balanceKind].textClass` when logged else `text-muted/70`).
         - Label: `yesterdayPreview.hasLoggedFood ? DAY_LEDGER_BALANCE_META[yesterdayPreview.balanceKind].label : 'Balance'` (`text-[11px] text-muted mt-1`). Single-word label only—no `· target -300`—so zero truncation occurs at 375px or in `kJ` mode.
   - **Case B — `hasData` is true, but `yesterdayPreview` is `null` (no snapshot exists for yesterday):**
     - Render a non-interactive muted row (`flex items-center justify-between gap-2`): `Yesterday · <Weekday, Mon D>` on the left (`yesterdayKey` formatted) and `No snapshot recorded` (`text-[11px] text-muted`) on the right—no chevron, no clickable action, no fake `0 kcal`.

---

## 7. Ownership of Decisions & What Is Left to the Builder

### Decided by the User
- Placement on Logbook's `DayLedgerCard` (Home screen and Phase cards untouched).
- Option B2 docked footer layout with the mini TDEE burn bar ON.
- Full-breadth `intake > 0` truthfulness fix across Daily Ledger UI, Calendar/Month summary, Rolling Energy Balance, and Smart Adaptive Thermogenesis.
- Neutral dashed-border Calendar cell for valid snapshots with `intake === 0` (still tappable to view TDEE).
- Single-word bottom-right label in B2 (omit `target ...`) to prevent truncation.

### Design Calls Proposed & Agreed
- Place `hasLoggedFood(snapshot)` in `src/utils/calculations/dailySnapshots.js` without changing stored snapshot persistence.
- Keep `buildDayLedgerCardSummary(...).yesterday` intact and add `yesterdayPreview` + `yesterdayKey`.
- Hide Yesterday footer for brand-new users (`trackedDays === 0`); show Yesterday's finalized TDEE + `No food logged` for existing users (`trackedDays > 0`) when yesterday's snapshot has `intake === 0`.
- Render `Eaten` as `0` in `LedgerDayPreviewContent` when `intake === 0` (matching `DayLedgerModal`'s `Eaten 0 kcal`).
- Keep `daysTracked` (all valid snapshots) separate from `foodLoggedDays` in `summarizeMonthSnapshots`, returning `null` for `avgIntake`/`avgBalance`/`totalBalance` when `foodLoggedDays === 0`.
- Add a `No food` dashed swatch to `LedgerCalendarLegend`.

### Left to the Builder
- Internal component decomposition and helper naming inside `LogbookScreen.jsx`.
- Exact `aria-label` strings and `data-testid` attributes on the new Yesterday button and average stat split.
- Exact Tailwind opacity/border utility details on the dashed calendar cell and legend swatch.
- Exact updates and additions across `tests/utils/*.test.js` and `src/**/*.spec.jsx` (including `LogbookScreen.spec.jsx`, `DayLedgerModal.spec.jsx`, `CalendarModal` / `calendarLedgerMode` specs, `dayLedgerPresentation.test.js`, `rollingEnergyBalance.test.js`, and `adaptiveThermogenesis.test.js`).
