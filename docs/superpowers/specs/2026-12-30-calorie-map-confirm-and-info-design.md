# Calorie Map Target-Switch Confirmation & Info Modal — Design

## Intent & Why

Give users clear, immediate context on what changing their Calorie Map target affects (and doesn't affect) before committing a switch, plus an on-demand reference sheet explaining how Calorie Map works.

## Goals

- Compact confirmation modal on target switches showing `current → new` energy + signed delta, a 2–3 line impact note tailored to Health sync state, and a **Don't show again** checkbox.
- Dedicated **Calorie Map Info** modal opened from an `(i)` button paired with **Edit Ranges** in the header pill.
- Dedicated **Settings → Home & Tips** toggle to turn target-switch confirmation back on (or off) anytime.
- Average Steps `7d / 30d / 12m` chips preview freely when Average Steps isn't active, and confirm when switching windows while Average Steps is active.

## Non-Goals & Anti-Goals

- No changes to calorie/TDEE math or `ConfirmActionModal`.
- No oversized multi-section dialog on 360px phones.
- No prompt when tapping the already-active target or casually previewing Average Steps windows.
- No hardcoded `kcal` (or other unit) strings.

## Constraints

- Mobile 360–390px layout, semantic theme tokens, `md:hover:` gated hover states, and `useUnits()` for all energy formatting.
- Built on `ModalShell` + `useAnimatedModal(false, MODAL_CLOSE_DELAY)` so nested stacking, Escape, and Android Back work cleanly.
- Keep both modals inside `CalorieMapModal`'s lazy chunk (no startup bundle overhead).

## Approaches

1. **Dedicated compact `CalorieTargetConfirmModal` + child `CalorieMapInfoModal` owned by `CalorieMapModal` (Picked):** Leaves `ConfirmActionModal` focused on destructive confirms and gives exact layout control for the compact `current → new` delta + checkbox layout with zero startup-bundle overhead.
2. **Extend shared `ConfirmActionModal` with optional body/checkbox slots:** Reusable for future non-destructive confirms, but adds layout branching to a simple shared delete modal.

*(Top-level `EnergyMapCalculator` ownership was ruled out because neither modal opens outside Calorie Map.)*

## Decided Behavior

- **Preference:** `userData.confirmCalorieTargetSwitch` (boolean, default `true`, profile-scoped in Preferences). Checking **Don't show again** only saves `false` when the user taps **Switch** (never on Cancel/Escape/backdrop).
- **Confirmation modal (`CalorieTargetConfirmModal`):**
  - Fires on switching to a different target when `confirmCalorieTargetSwitch !== false`; tapping the already-active target is a no-op.
  - Title names the new target (e.g. `Switch to 12k steps?`, `Switch to Daily Step Goal?`, `Switch to Live Steps?`, `Switch to 30d avg?`).
  - Compact comparison line (`3,019 → 3,074 kcal` with signed delta badge in the user's energy unit).
  - Single 2–3 line paragraph tailored to the mode:
    - *Connected + planned:* Updates today's calorie and macro targets on Home and Tracker; actual TDEE and Daily Ledger stay on live steps, and your target auto-bumps if live steps pass the plan. Past days aren't affected.
    - *Connected + live:* Updates today's calorie and macro targets to follow actual synced steps in real time, matching your Daily Ledger. Past days aren't affected.
    - *Offline (`Est.`):* Updates today's calorie and macro targets and, with Health sync offline, also estimates today's TDEE and Daily Ledger (`Est.`). Past days aren't affected.
  - **Don't show again** checkbox above **Cancel** / **Switch**. Existing success toast still fires after switching.
- **Average Steps chips (`7d / 30d / 12m`):** When Average Steps is not active, chip taps only update the card's previewed window (tapping the card opens confirmation). When Average Steps is already active, tapping another chip opens confirmation to switch windows.
- **Calorie Map Info modal (`CalorieMapInfoModal`):** Header pill becomes `[≡ Edit Ranges | ⓘ]`. Uses the same card grammar as `GoalInfoModal` / `StepsInfoModal`: overview, target types (Live Steps vs. planned floors), what switching affects (eating/macro targets, real TDEE & auto-bump when connected, `Est.` fallback when offline, past days & Goal untouched), and a quick tips note (hold a range to pin; Step Estimator previews without switching; confirmation toggle in Settings → Home & Tips).
- **Settings toggle:** Dedicated `BinarySwitch` row (*"Confirm calorie target switch"*) in **Settings → Home & Tips** (`HomeLayoutSettingsSection.tsx`).

## Left to the Builder

- Exact Tailwind spacing/classes, helper placement in `calorieTargetPresentation.ts`, unit + UI tests, and updating `docs/agents/steps-and-targets.md` & `docs/agents/modals.md`.
