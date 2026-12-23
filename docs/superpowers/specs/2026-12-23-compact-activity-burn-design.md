# Compact Activity Burn Redesign — Design Spec

**Date:** 2026-12-23  
**Scope:** Small change (`GoalPlanCard.jsx`, `HomeScreen.jsx`, specs, `docs/agents/screens-and-cards.md`, `docs/agents/energy-analytics-ui.md`)

## Intent & Why

On the Home screen, **Today's Activity Burn** is the last section in the Goal card that still uses the pre-redesign spacing and typography. The user wants it **more compact vertically** while staying **visually familiar** ("same-same") — preserving the header + total, proportional segmented bar, and single-row legend with its existing hierarchical `useFirstFit` shrink behavior.

## Goals

- Shrink the vertical footprint of the Activity Burn band by collapsing the two-line header into one compact instrument row and tightening vertical spacing/padding.
- Visually ground the band under the straddling `Weight` / `Body Fat %` tiles with a hairline divider (`border-t border-border/50`).
- Merge the TDEE percentage pill and custom TDEE modifier badge into **one** tappable pill when a custom TDEE modifier is active.
- Keep the existing `ActivityBurnSegments` `useFirstFit` hierarchy (`full` → `values` → `icons`), 13px icons, 11px chevrons, hub links, NEAT green override affordance, and `Steps (Est.)` label.
- Make the inline `accent-teal` EPOC readout adapt cleanly (`+83 EPOC` when room allows, shrinking to `+83` on narrower frames with full accessible label).
- Remove underlines from the legend links for a cleaner look.

## Non-Goals

- No change to energy burn, TDEE, EPOC, step, or custom modifier math.
- No change to modal openers (`CalorieBreakdownModal`, `DailyNeatOverrideModal`, Activity hubs).
- No new standalone card for Activity Burn (stays inside Card 1 under the straddling tiles).
- No change to the `useFirstFit` shrinking order (`full` → `values` → `icons`) or `testId` contracts (`activity-burn-total`, `activity-burn-segments`, `activity-burn-segments-row`).
- No new unregistered `text-[Npx]` classes.

## Constraints

- Semantic and accent tokens only (`border-border/50`, `text-accent-blue`, `text-accent-amber`, `text-accent-teal`, `text-accent-green`, `text-accent-purple`, `text-accent-red`, `text-foreground`, `text-muted`).
- Touch-first hover gating (`md:hover:*`), `pressable-inline`, `focus-ring`.
- Unit formatting strictly through `useUnits()` (`units.energy.value(...)`, `units.energy.unit`).
- Target viewport: 360–390px phones across text scales and densities; all arbitrary font sizes must already exist in `src/index.css`.

## Approaches Considered

1. **2×2 Split Matrix** — Extended `CardStatSplit` grammar with real thumb targets and `%` shares. Rejected: taller (~172px), diverges too far from the current layout.
2. **Audit Ledger Rows** — Stacked rows with micro-bars and per-category EPOC. Rejected: tallest (~216px), moves `Goal Progress` down.
3. **Chip Legend** — Single-line header with 4 icon+value micro-pills. Rejected: drops text labels (`Steps`, `Training`, `Cardio`, `NEAT`) on all widths.
4. **Compact Single-Line Header + Existing `useFirstFit` Legend (Chosen)** — Collapses header to one row, adds a hairline divider, merges TDEE mod into one pill, drops legend underlines, adapts EPOC label, and keeps the proven `full` → `values` → `icons` shrink system intact.

## Design Details

### 1. Card Seam & Band Padding (`GoalPlanCard.jsx`)
- `goal-plan-burn-band` **always** renders `border-t border-border/50`.
- When `straddlingTiles` is present: `mt-2.5` top spacing on the divider seam (wait: wrapper uses `border-t border-border/50 px-5 pt-2.5 pb-4 md:px-6 md:pt-3 md:pb-5` with outer spacing handled cleanly below the straddling tiles' `pb-2.5`).
- Without `straddlingTiles`: keeps `border-t border-border/50 px-5 pt-3 pb-4 md:px-6 md:pt-3.5 md:pb-5`.

### 2. Single-Line Adaptive Header (`HomeScreen.jsx`)
- Left side (`flex items-center gap-1.5 min-w-0`):
  - Title: `Activity Burn` (`text-[14px]` or `text-sm font-bold text-foreground leading-none truncate`)
  - Single merged TDEE pill button (`onClick={onOpenTodayBreakdown}`, `aria-label="Open today's calorie breakdown"`):
    - Normal (no mod): `~44% TDEE` + `ChevronRight` (11px) in `text-accent-blue border-accent-blue/20 bg-accent-blue/10`.
    - With custom TDEE modifier (e.g. `+5%` / `-10%`): same **one** blue-tinted pill showing `~44% TDEE` · `<span class="text-accent-amber font-semibold">+5%</span>` + `ChevronRight`.
    - When `burnPercent == null`: shows `—` (plus `· +5%` if modifier active).
- Right side (`flex items-baseline gap-1.5 shrink-0 tabular-nums`):
  - When `totalEpoc > 0`: `accent-teal` inline tag that uses `useFirstFit` (measured against available header slack or two compact header candidates: `full` shows `+83 EPOC`, `short` shows `+83`), with `aria-label="+83 kcal EPOC"` (using `units.energy.unit`).
  - Burn total (`data-testid="activity-burn-total"`): `text-lg md:text-xl font-bold text-foreground leading-none tabular-nums`, muted `units.energy.unit` (`text-[11px]`/`text-xs ml-0.5`).

### 3. Segmented Bar (`HomeScreen.jsx`)
- `mt-2 flex h-2 w-full gap-[2px] rounded-full overflow-hidden` (tightened from `mt-4`).
- Segments and empty fallback (`bg-surface-highlight`) unchanged.

### 4. Legend (`ActivityBurnSegments` in `HomeScreen.jsx`)
- Keep `useFirstFit` with `BURN_SEGMENT_MODES = ['full', 'values', 'icons']` and `BURN_SEGMENT_CANDIDATES = ['full', 'values']`.
- Tighter top margin: `mt-2` (from `mt-3`).
- Remove `underline decoration-1 underline-offset-2 ...` classes from segment text spans.
- Keep `13px` category icons, `11px` chevrons, `NEAT` green override tint, `Steps (Est.)` label, `pressable-inline`, `focus-ring`, and all `aria-label`s.

### 5. Docs & Tests to Update
- `GoalPlanCard.spec.jsx`: update `goal-plan-burn-band` assertions (`border-t`, `border-border/50`, tightened padding).
- `HomeScreen.spec.jsx`: keep all existing `activity-burn-total` / `activity-burn-segments` tests passing; add coverage for the merged TDEE + modifier pill and adaptive EPOC display (`full` vs `short` label).
- `docs/agents/screens-and-cards.md` and `docs/agents/energy-analytics-ui.md`: reflect the hairline divider, compact single-line header, merged TDEE pill, and underline-free legend.

## Left to the Builder

- Exact `useFirstFit` framing for the adaptive `+83 EPOC` vs `+83` header variant so the title, merged pill, EPOC tag, and total never wrap or collide at 360px or `Large`/`XLarge` text size.
- Subtle hover/press padding on the legend items without causing horizontal overflow.
