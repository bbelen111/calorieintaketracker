# Step Sync, Step Ranges & Calorie Target Linking

> **See also:** `docs/agents/calculations.md`, `docs/agents/screens-and-cards.md`, `docs/agents/trends-and-charts.md`, `docs/agents/heart-rate.md`, `docs/agents/architecture-and-store.md`

## Step Sync Integration (`hooks/useHealthConnect.js`)

Native step data sync via `@capgo/capacitor-health` on **both** native platforms: Health Connect on Android, HealthKit on iOS. The hook is gated by `isAndroid() || isIOS()` from `src/utils/platform.js` — never by an inline `Capacitor.getPlatform() === 'android'`.

**Status lifecycle:** `'unavailable'` → `'not_installed'` → `'disconnected'` → `'connecting'` → `'connected'` | `'error'`

Returns `{ status, steps, distanceMeters, flightsClimbed, hasDistanceAccess, hasFlightsAccess, lastSynced, isLoading, error, connect, refresh, disconnect, openSettings, writeTestData }`.

- Status vocabulary and the brand name are canonical in `src/constants/health/healthSources.js` (`HealthConnectStatus`, `getHealthSourceName()` → `'Apple Health'` on iOS, `'Health Connect'` elsewhere). Both the hook and `LiveStepsCard` (rendered by `ActivityScreen`) read them from there — the screen used to keep an inline copy that could drift. Do not re-declare either.
- `openSettings()` — Opens Health Connect settings on Android; on iOS it is an explicit no-op with an info log (the plugin documents the method as Android-only and Capacitor exposes no API for launching the Health app).
- `writeTestData()` — Android-only debug helper (writes 1000 test steps). iOS is read-only, so it returns `false` without touching the plugin.
- Step aggregation uses max-per-source strategy to prevent double counting from multiple health apps (on iOS this covers iPhone + Apple Watch).
- Auto-refreshes on app foreground via `App.addListener('appStateChange')` on both platforms.
- Read windows are built through `buildHealthConnectStepReadWindow()` in `src/utils/healthConnectWindow.js`; keep that helper the single source of truth for explicit `startDate`/`endDate` normalization and strict `end > start` validation.
- `fetchSteps()` must use the **today-scoped window** (`buildHealthConnectStepReadWindow()`, local midnight → now) as the primary read path. The plugin's native default range is a rolling 24 hours and would include previous-day steps in today's live count, so it must only be used as a degraded fallback when the explicit today window fails. If all reads fail, return `null` and degrade gracefully rather than throwing a connection error into the live card flow.
- Step aggregation is centralized in `aggregateStepsBySource()` in `src/utils/healthConnectWindow.js`; use it for all read paths (today-scoped, native default, and rolling fallback) to keep max-per-source dedup consistent.

**Platform differences that are load-bearing:**

- **Scope request:** `buildPermissionRequest()` asks for `{ read: ['steps', 'distance', 'flightsClimbed'], write: ['steps'] }` on Android and `{ read: ['steps', 'distance', 'flightsClimbed'] }` on iOS. `distance` and `flightsClimbed` are strictly optional enrichments: missing access never disconnects step sync, and reads prefer the winning step source (`resolveQuantityForPreferredSource`). iOS is deliberately **read-only** — no `NSHealthUpdateUsageDescription` in `Info.plist` and no HealthKit share entitlement — so a write scope would prompt for a capability the app cannot use. Omitting `write` is safe: the plugin's Swift side defaults a missing array to `[]` for both `requestAuthorization` and `checkAuthorization`.
- **Availability:** `NOT_INSTALLED` is Android-only (Health Connect is a separate Play Store app). On iOS `isAvailable() === false` means HealthKit does not exist on the device (iPad, or restricted) and must map to `UNAVAILABLE`, because there is nothing the user could install.
- **Authorization semantics (iOS):** HealthKit never reveals whether READ access was granted (deliberate Apple privacy design). The plugin maps `getRequestStatusForAuthorization` (`unnecessary` → authorized), so `checkAuthorization()` answers *"has the user already been asked?"* — exactly what `initialize()` needs to avoid re-prompting on every launch. A user who denied access still reads back as authorized and simply gets zero samples; that is a HealthKit limitation, not an app bug to paper over.
- **Entitlement:** HealthKit requires `ios/App/App/App.entitlements` (`com.apple.developer.healthkit`), wired through `CODE_SIGN_ENTITLEMENTS` in both App build configs. When it is absent (e.g. an unsigned build) the plugin fails with `Missing com.apple.developer.healthkit entitlement` and the hook degrades to `UNAVAILABLE` — this path must never crash the app.

Always returns `'unavailable'` on **web** (and on any native platform that owns no health store). Status constants live in `src/constants/health/healthSources.js`. Availability mapping (UNAVAILABLE vs NOT_INSTALLED) is shared with the heart-rate sync through `services/healthBridge.js` (`resolveHealthAvailability`).

---

### Step Ranges & Calorie Target Linking

- `StepRangesModal` (`modals/forms/`) manages its own builder state internally (no draft state in `EnergyMapCalculator`) using the 4-mode `SegmentedToggle` (`Exact`, `Range`, `Under`, `Over`, using the default `bg-accent-blue` pill so it picks up the shared top-light gradient in `index.css`), ±1,000 stepper controls, and a child `NumericValuePickerModal` (with `formatOption` for comma-formatted 500-step increments). Rows animate in/out via Framer Motion `AnimatePresence` (`initial={false}`, `ROW_EASE`, reduced-motion safe) inside a stable `min-h` scroll frame (`min-h-[16.5rem] md:min-h-[19rem]`), showing resolved step estimates and unit-aware step burn from `utils/calculations/steps.ts`.
- **Presets & store cleanup:** `STEP_RANGE_PRESETS` (`Standard (2k)`, `Everyday`, `Banded`, `High Volume`) and `DEFAULT_STEP_RANGES` live in `utils/calculations/steps.ts`. Store actions `removeStepRange` and `setStepRanges` deduplicate/sort deterministically (`compareStepRanges` / `sortAndDedupeStepRanges`) and prune removed `step_range:*` entries from `userData.pinnedCalorieTargets` while keeping `live_steps` and valid pins intact.
- **Calorie Map hero:** `CalorieMapModal` always renders `StepEstimatorCard` in the hero slot — it never renders the `LiveStepsCard` ("Today's Steps") card or a duplicate companion estimator. `liveStepData` is only consumed for the summary card's step reference. Covered by `CalorieMapModal.spec.jsx`.
- **Bidirectional modal linking & Active goal protection:** `StepRangesModal` (header **Calorie Target** / **Target** button) and `CalorieTargetModal` (header **Ranges** button) link to each other from their headers without stack loops — if the destination modal is already open underneath, the orchestrator closes the top modal to reveal it. The currently selected step-range target (`activeStepRange`, when `selectedCalorieTargetType === 'step_range'`) wears an **Active goal** badge and a non-interactive lock icon instead of a delete button. When presets or range edits remove the active step range, `EnergyMapCalculator` and `StepRangesModal` remap it via `resolveClosestStepRange` (exact → semantically equivalent → containing bracket → nearest estimated step count) instead of snapping to index `0`. Both modals share `bg-surface-highlight/50 border-border/50` item surfaces and the icon-led info popover pattern (`CalorieTargetModal` also renders an actionable empty state linking to `StepRangesModal`). Covered by `StepRangesModal.spec.jsx`, `CalorieTargetModal.spec.jsx`, and `tests/utils/steps.test.js`.

### Steps inside cardio sessions

A step-based session's steps come out of the daily total before step calories are priced (`resolveSessionSteps`, `docs/agents/calculations.md`). `common/SessionStepsCard.jsx` in the cardio form shows which count applies and offers `Auto | Manual`. When a walk or run import recorded fewer than 30% of the estimated steps (`getSuspiciousStepCount`), usually an unfinished sync, it asks: **Use estimate** drops `recordedSteps`, **Enter manually** switches the mode. `metrics.recordedStepsSource` is kept for auditing only.

Every surface that shows a day's step burn or distance reads `resolveStepDetailsForDay` (TDEE, Step Tracker, the Activity steps card, Steps hub, the activity calendar), never the gross `calculateCaloriesFromSteps`, so the numbers agree. The step **count** stays gross. Where a day's burn sits next to its count, render `common/StepDeductionNote.jsx` with the resolver's result: it says how many steps a cardio session already covers and is closed when none were deducted. Keep it mounted across days: it opens and shuts through `CollapsibleSection`, which is also what animates the parent card's height.

## Invariants & Pitfalls

- **Step range parsing** is complex — always use `parseStepRange()` from `utils/calculations/steps.ts`. It handles `<10k`, `>20k`, `10k-15k`, `+` suffix formats.
- **Health Connect step reads must be today-scoped first:** `useHealthConnect.fetchSteps()` must use the explicit today window from `buildHealthConnectStepReadWindow()` (local midnight → now) as the primary read. The plugin's native default (`now - 1 day` / `now`) is a rolling 24 hours and would include previous-day steps in today's live count, so it must only be used as a degraded fallback when the explicit today window fails. Keep the rolling 24-hour fallback in the same helper module for recovery paths. If every read still fails on a real device, return `null` and keep the app usable instead of surfacing a connection error.
- **LiveStepsCard is a consumer, not the source of Health Connect failures:** `LiveStepsCard` (rendered inside `ActivityScreen`) should keep passing `{ steps, tefContext }` to the breakdown modal, but any time-window fix belongs in the Health Connect hook/helper layer.
- **Step provenance is one resolver, never a second calculation:** TDEE, snapshots, the breakdown, Home's legend and the header all consume `resolveStepInputForDate(...)` / its `stepSource` + `stepSourceLabel`. Only today may inject a non-live Calorie Target's steps behind `injectCalorieTargetStepsToTdee` (live pedometer targets are excluded), and an injected value must always be labelled (`Steps (Est.)`, `· Est.`, `Est.` chip) while `trackedSteps` remains available for surfaces that must show the real count. Never recompute the injection inline or mix `stepMetrics` into an estimate. See `docs/agents/architecture-and-store.md` (Daily Snapshot Lifecycle) and `docs/agents/calculations.md`.

## Related Modules

- `src/components/EnergyMap/common/LiveStepsCard.jsx` — Live steps card rendered by `ActivityScreen`
- `src/constants/health/healthSources.js` — Health-store vocabulary shared by the bridge hook and the UI (`HealthConnectStatus` + `getHealthSourceName` → `"Apple Health"` / `"Health Connect"`)
