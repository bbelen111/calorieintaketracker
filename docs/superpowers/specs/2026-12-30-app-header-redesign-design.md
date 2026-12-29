# AppHeader Redesign — Variant D + Cross-Screen Companion

**Date:** 2026-12-30  
**Status:** Approved

## Intent & Why

The previous `AppHeader` led with a large generic greeting (`"Good morning"`), separated a small muted stat chip from five tiny dots across empty space, and repeated the exact headline sitting on the card directly underneath each screen.

This redesign replaces it with a compact, glass-matched instrument header (~78–80px tall vs ~106px) that matches the bottom floating `ScreenTabs` bar and turns the second row into a useful, non-redundant 1-tap shortcut.

## Locked Visual Shell (Variant D)

- **Row 1 — Uppercase Eyebrow + Fused `Bell|Settings` Capsule:**
  - Left: `18px` time-of-day glyph (`Sunrise` amber / `Sun` amber / `Moon` indigo) + `text-[14px]` uppercase tracked eyebrow (`MORNING · WED 30 DEC`) with the short day/month highlighted in `text-foreground`.
  - Right: `LiveHeartRatePill` (while recording), swapping between the one-time `Swipe between screens` coach mark and a **fused pill capsule** housing `NotificationBellButton` (`variant="capsule"`, `20px` bell, `44×40px` tap target) + `1px` `h-5` hairline divider + `Settings` gear (`20px`, `44×40px` tap target). No `overflow-hidden` on the capsule so the unread badge and expanding halo render unclipped.
- **Row 2 — 38px Tappable Glass Shortcut Pill + Gliding `SwipeBar`:**
  - Full-width `GLASS_PILL_CLASS` button (`min-h-[38px]`, `pl-3 pr-2.5`) with a subtle left semantic accent wash (`linear-gradient(90deg, rgb(var(--accent-*) / 0.16) 0%, transparent 46%)`).
  - Left unit tucked tight: **bare `15px` semantic icon** (no circular background badge), `gap-1.5`, `text-[11.5px]` semibold `tabular-nums` mode-first text, and a subtle trailing `›` (`-ml-0.5`).
  - Right end: px-only `SwipeBar` (`BAR_HEIGHT_PX = 5`, `BAR_THUMB_WIDTH_PX = 12`, `BAR_STEP_PX = 12`, width = `count * BAR_STEP_PX` = `60px` for 5 screens) driven imperatively by `--screen-drag-progress` and `--screen-drag-duration` through `useCarouselDragVarSink()`, with `RING_COPY_OFFSETS` loop copies carrying `.carousel-drag-sync`.

## Content Model — Direction 1 (`Cross-Screen Companion`)

Every screen surfaces information that is *not* already visible above the fold:

| Screen | Primary Copy | Honest Fallback | Tap Action |
| --- | --- | --- | --- |
| **Tracker (past day)** | `Mon Dec 28 · Jump to Today ›` | — | Resets `trackerSelectedDate` to today |
| **Tracker (today)** | `Burned · ≈10,028 kJ (−2,618 net) ›` *(appends `(+5%)` if custom TDEE mod ≠ 0)* | `Burned · ≈10,028 kJ today ›` (no intake) / `Burned · View breakdown ›` | Opens today's `CalorieBreakdownModal` |
| **Home** | `Yesterday · On target −1,180 kJ ›` / `Yesterday · −1,180 kJ ›` | `Daily Ledger · Browse history ›` | Opens Yesterday's `DayLedgerModal` (or Ledger Calendar) |
| **Activity** | `Budget · 1,376 kJ left today ›` / `Budget · On target today ›` / `Budget · 210 kJ over today ›` | `Target · 8,774 kJ today ›` (no intake) / `Calorie Map · View target ›` | Opens `CalorieMapModal` |
| **Logbook** | `7d avg · −1,120 kJ/d · Ledger ›` | `Daily Ledger · Browse history ›` | Opens Ledger `CalendarModal` |
| **Insights** | `7d balance · −8,240 kJ · AT −188 ›` *(omits AT when inactive)* | `Adaptive thermogenesis · −188 kJ/d ›` / `Rolling balance · View 7d history ›` | Opens `RollingEnergyBalanceModal` |

**Explicit non-hijack rule:** Only browsing a past day on **Tracker** replaces the pill copy with `Jump to Today`. Active NEAT overrides and custom TDEE modifiers never hijack all five screens; they simply flow into the underlying math (with Tracker quietly appending `(+X%)` when a custom TDEE modifier is active).

## Approaches Considered

- **Visual shells explored (mockups):** Chronograph Bezel (deck + vernier ruler), Sculpted Telemetry Capsule (DEC/30 tile + glass bridge), Swiss Editorial Horizon (zero-pill masthead + 1px rule), Kinetic Instrument Plate (docked HUD + equalizer), Split-Horizon Command Ribbon (dual-slot `CardStatSplit`). Chose the hybrid of **Chronograph Bezel's eyebrow/fused capsule** + **Sculpted Capsule's minimal glass pill** (Variant D), refined with a bare left-tucked icon and one-step-larger Row 1.
- **Content models explored (mockups):** Cross-Screen Companion (chosen), Smart Daily Pulse (global priority banner), Quick-Action Launcher (1-tap utility shortcuts), and Global Energy Equation (steady In/Out/Net anchor).

## Invariants Preserved

- Zero duplicated calculation logic: reuses `getNutritionTotalsForDate`, `buildDayLedgerCardSummary`, `calculateRollingEnergyBalance`, `computeAdaptiveThermogenesis`, `resolveAdaptiveThermogenesisMode`, `judgeIntakeAgainstTarget`, `formatSignedBalance`, `clampCustomTdeeModifierPercent`, `formatCustomTdeeModifierPercent`, and `useUnits()`.
- Display balance sign stays **surplus = `+`, deficit = `−`**; logged-food gating uses `hasLoggedFood()`.
- All dates use `utils/data/dateKeys.ts` / UTC-safe `formatDateLabel`.
- Drag-linked indicator stays px-only, sink-scoped (never `:root`), and exempt from `data-motion='off'` via `.carousel-drag-sync`.
- Hover styles gated with `md:hover:`; no hardcoded palette colors or unit literals.
