# Heart Rate Subsystem

> **See also:** `docs/agents/calculations.md`, `docs/agents/steps-and-targets.md`, `docs/agents/trends-and-charts.md`, `docs/agents/testing-and-ci.md`

## Heart Rate

Heart rate is woven into the calorie system **conservatively**: it refines what already exists (session burns, EPOC intensity) and adds display-only context; it never invents an all-day burn. **BMR is never touched and NEAT is never changed automatically.** A user with no HR data gets byte-identical numbers to before — pinned by the golden regression (`tests/utils/heartRateGolden.test.ts`).

### Tracking switch (`userData.heartRateTrackingEnabled`)

The master **Heart rate** switch (Settings → Profile & Health, profile scope, default `true`; only an explicit `false` turns it off), the counterpart of `bodyFatTrackingEnabled`. Read it only through `isHeartRateTrackingEnabled(userData)` (`constants/health/heartRate.ts`).

- **It decides what is shown and whether the watch is read — never a calorie number.** Unlike body fat (which swaps the BMR formula), saved readings, custom max HR / VO2 max and logged HR sessions keep pricing exactly as before, so flipping it moves nothing. Do not add it to a formula, a burn cache key or a snapshot field.
- **Hidden while off:** the Insights Resting HR card; the Home hero `restingHr` metric (steps aside like Body Fat via `getHeroAvailability`; the stored pick is kept and the picker shows "Tracking off"); the Settings max HR / VO2 max / tracker controls (the switch and a one-line note remain), the Integrations "Heart rate & workouts" row and "Devices" group; the two heart-rate notification rules; the cardio / training **Effort Tracking** choice and `SessionHeartRatePanel` (Import stays and points to Settings); the zone + source glyph on Home / Day Ledger session rows; the Day Ledger "Resting HR" row; the Phase Detail resting-HR line; the AT "Physiology check"; the NEAT advice chip.
- **Still visible on purpose** (they describe data already logged): a session row's "145 bpm", favourite summaries, the Calorie Breakdown's calculation lines, and the full export. A session that already uses heart rate keeps its Effort Tracking choice while its form is open (`hooks/useShowHeartRateEffort.ts`), so editing it never hides the value being priced. The dormant live-recording pill and recovery prompt are not gated: they are the only way to finish a recording.
- **Sync pauses, the opt-in stays:** `useHeartRateSync({ isLoaded, enabled })` calls `suspendHeartRateSync()` (status only; `heartRateSyncEnabled` is untouched) and switching back on runs the launch path again. `initializeHeartRateSync` / `runHeartRateSync` re-check the switch (also after their awaits), and the native background workout check is sent `enabled: false`. Days spent off are not back-filled (a routine sync reads yesterday + today).

### Sources

| Source | Module | Yields |
|---|---|---|
| Watch sync (Health Connect / Apple Health, read-only) | `services/heartRateSync.ts` + `services/heartRateHealth.ts`, lifecycle `hooks/useHeartRateSync.ts` | Daily resting HR (device record, else **estimated** = lowest hourly average), daily avg/min/max, waking-hours HR, VO2 max readings |
| Manual morning resting HR | `RestingHeartRateEntryModal` → store `setManualRestingHeartRate` | `restingHrMethod: 'manual'` |
| Workout import (prefill only) | `common/ImportWorkoutButton` in the cardio/training form headers, `HealthWorkoutImportModal`, `services/workoutImport.ts`, native `WorkoutDetails` | Type, timing with pauses, average HR / peak / coverage / zone seconds, distance, climb, speed, power, steps, floors, laps, route, title and notes, for the user to review and save |
| Live BLE sensor (0x180D) — **built but dormant** | `services/heartRateSensor.ts`, `LiveHeartRateSessionModal`, `HeartRateSensorPairingModal` | Live bpm, recorded session summary. **No form offers it today**: live cardio/training sessions are a later addition, so the live view is only reachable from the header pill while a recording runs (which nothing starts yet) |

### Data

- **`userData.heartRateEntries`** (history, Dexie, sharded `heartRateEntries:YYYY-MM-DD`, date-sorted array): `{ date, restingHr, restingHrMethod: 'device'|'manual'|'estimated'|null, avgHr, minHr, maxHr, wakingAvgHr, vo2Max, updatedAt }`. Every value nullable (`null` = unknown, never zero-filled); an entry with no value is dropped. Normalizers/merge live in `utils/measurements/heartRate.ts` (`normalizeHeartRateEntry`, `sortHeartRateEntries`, `mergeSyncedHeartRateEntry`, `applyManualRestingHeartRate`, `getRestingHrSeries`, `resolveRestingHrTrendFamily`).
- **Profile fields:** `heartRateTrackingEnabled` (see Tracking switch), `maxHeartRateCustom` (120–230 or `null` = auto), `vo2MaxCustom` (15–90 or `null`), `heartRateSyncEnabled`, `heartRateSensor` (`{ deviceId, name }`). Invalid values set through `handleUserDataChange` clear to auto.
- **Session fields (optional):** `averageHeartRate` (canonical, priced), `maxHeartRate`, `heartRateSource` (`manual`|`healthConnect`|`ble`|`file`), `heartRateCoverage` (0–1), `heartRateZoneSeconds` ([z1..z5]), `healthWorkoutId` (dedupes imports). Helpers: `utils/calculations/sessionHeartRate.ts`.
- **Snapshot fields (flat):** `restingHr`, `restingHrMethod`, `avgHr`, `maxHr`, `vo2Max` (`buildSnapshotHeartRateFields`).
- **Bounds** for every HR value are canonical in `constants/health/heartRate.ts` (session 60–220, resting 30–120, max 120–230, daily 25–240, VO2 15–90); every normalizer **rejects** out-of-range values instead of clamping.

### Engine (`utils/calculations/heartRate.ts`, pure)

- `resolveHeartRateProfile(userData, dateKey)` → `{ maxHr, maxHrSource, legacyMaxHr, restingHr, restingHrFamily, hasPersonalZones, hrReserve, vo2Max, … }` **as of the date** (no later data leaks back). Max HR = custom ?? max(Tanaka `208 − 0.7·age`, observed session peaks — observed only RAISES, needs ≥3 sessions, spikes > Tanaka+20 ignored). Resting baseline = 7-day trapezoidal (fallback 14-day) over ONE method family. **Personal zones** need ≥3 resting readings in 14 days and a reserve ≥40 bpm. Memoized per `(heartRateEntries, cardioSessions, trainingSessions)` reference + date + scalars.
- `resolveHeartRateIntensity({ heartRate, profile })`: personal zones → %HRR with ACSM cutpoints (light <40 %, moderate 40–59 %, vigorous ≥60 %); otherwise the **exact legacy rule** (0.70 / 0.85 of `220 − age`, or of a custom max).
- `resolveHeartRateZones` (5-zone Karvonen, or %max without a baseline), `getHeartRateZone`, `describeHeartRateLoad`.
- `computeTimeWeightedHeartRate` (trapezoid; gaps >120 s excluded, never interpolated; sparse samplers fall back to a plain mean with `method: 'sparse'`), `selectPrimaryHeartRateSource` (one source, never a blend), `estimateRestingHrFromHourly`, `calculateRestingHrTrend` (single family, ≥7 readings), `computeWakingHeartRate`, `assessNeatFromHeartRate`, `assessAdaptiveThermogenesisPhysiology`, `parseHeartRateMeasurement` (BLE 0x2A37).

### How it reaches TDEE

| Component | Effect |
|---|---|
| BMR | none |
| NEAT | none automatically; `assessNeatFromHeartRate` feeds a **chip** in `DailyNeatOverrideModal` that only stages the next preset (waking HR outside logged sessions ≥8 bpm above its 28-day median and steps not above theirs → up; ≤−6 → down; needs ≥14 baseline days) |
| Cardio (HR) | Keytel **minus the BMR share**; with a VO2 max as of the session date (custom, or a watch reading ≤180 days old) the Keytel **VO2-max** equation. Power, and distance with a known climb, outrank it (`docs/agents/calculations.md`) |
| Training (HR) | HR only scales the type's kcal/hr by a 0.65–1.35 effort multiplier: %HRR with personal zones, else % of max. Never Keytel |
| EPOC | intensity from `resolveHeartRateIntensity` with the profile **as of the session's own date**; `details.heartRateIntensity` records `{ percent, model }` |
| Step overlap | Only when the cadence estimate is used: HR sets the cadence and the stale stored intensity is ignored |
| AT | none on the number; the Smart tab shows a display-only "Physiology check" (resting-HR drift vs correction, measured readings only) |

### Sync rules (`services/heartRateSync.ts`)

- Module singleton status (`useHeartRateSyncState`), lifecycle in `useHeartRateSync({ isLoaded, enabled })` (mounted once in the orchestrator): init after hydration, refresh on native foreground, nothing while the tracking switch is off. Pull-based, never polls.
- Read types: `['heartRate', 'restingHeartRate', 'vo2Max', 'workouts']`, read-only on both platforms; HR denied → not connected; RHR denied → estimated method; iOS reads every type it asked for (HealthKit cannot report read grants).
- Daily data is read **one local day per call** (`buildLocalDayReadWindow`, DST-safe: a day is 23/25 h when it must be) — never a multi-day `bucket: 'day'` aggregate. Routine sync = yesterday + today; first sync back-fills 30 days (Android, Health Connect's cap) / 90 (iOS).
- `saveHeartRateEntries` merges field-by-field (a **manual resting HR is never overwritten**) and refreshes only **existing** snapshots from the earliest changed date to today via `upsertDailySnapshots(dateKeys, { onlyIfExisting: true })` — a synced day the user never tracked must never get a snapshot (it would carry intake 0).

### Surfaces

- **Insights:** `common/RestingHeartRateCard.tsx` (after Body Composition, before the AT card) uses the **same card grammar as `AdaptiveCorrectionCard` / `RollingBalancePreviewCard`**: `p-5 md:p-6` card, 30px `accent-blue` icon + bold title + muted subtitle ("7-day average · today 61 (manual)" — it may wrap to two lines so the measurement method is never truncated), the baseline as the headline on the right (the shared `common/InsightHeadline` — a large 25.3px bold value with a small muted unit, so "kcal/day" never crowds a title; the Adaptive Thermogenesis card uses it for a real correction, and its title wraps to two lines at 390px only in the widest "-250 kcal/day" state; a state with no number — "Off" / "No data" / "Inactive" — is shown as a small `InsightStatus` chip, never in the headline type), a divided `CardStatSplit` (Max HR, Zone 2) and a one-time `accent-blue/80` hint footer with a chevron ("Trend after 7 readings" / the uncoloured 28-day change, then "— tap for details") that collapses after the first tap while the chevron moves beside the `x bpm` headline (empty state: header right slot; `insightsRestingHr`). No sparkline: the chart lives in the tracker. The empty state keeps the header and offers a manual reading / connect. Keep new Insights cards on this grammar.
- **`HeartRateTrackerModal`** (fullscreen, lazy): 30d / 90d / 12m, gap-aware runs, the shared `TrackerSelectionCard` (vs prev / vs 7d avg via the generic weight.ts helpers on a **pre-filtered single-family series**), re-tap to edit, zones card, sync row.
- **Cardio / Training forms are manual.** Sessions are entered by hand: there is **no "Use watch data" and no "Record live"** in the forms (do not re-add them without the live-session feature). `common/SessionHeartRatePanel.tsx` is display-only under the HR button (zone chip, provenance, peak/coverage, time-in-zone bar). The only watch affordance is `common/ImportWorkoutButton.tsx`: an **Import** button in the form header row, **beside Favourites** in every state except favourite-template mode. While HR sync is not connected, `HealthWorkoutImportModal` offers **Connect** (or says why it cannot: tracking off, no health store, not installed) and reads nothing. Picking a workout reads it in full and shows `common/WorkoutImportReview`; only **Use workout** prefills the draft (the watch's own kcal is shown for reference only and kept as `importMeta.sourceCalories`, never priced). See Workout import below. Estimates price with the full `userData` so they match the breakdown.
- **Live recording (dormant — no entry point from the forms):** `LiveHeartRateSessionModal` + `LiveHeartRatePill` in `AppHeader` (subscribes to the sensor singleton itself, so a beat never re-renders the orchestrator). "Finish" fills the form via `applyLiveRecordingToDraft`; an app-kill checkpoint (Preferences, every 30 s) is offered back through `ConfirmActionModal` on the next launch.
- **Also:** Home / Day Ledger session rows (`· Z3` + source glyph), Day Ledger "Resting HR" row, `CalorieBreakdownModal` per-session lines (intensity model, VO2), Phase Detail (`restingHrStart/End/Change`), Settings → Profile & Health "Heart rate".

### Workout import

Many past workouts at once go through the import hub (`docs/agents/imports.md`), which uses the same reads and the same `applyWorkoutImport`.

`ImportWorkoutButton` → `readWorkoutImport(workout, { zoneModel })` (`services/workoutImport.ts`, the reads) → `buildWorkoutImport` (`utils/sessions/workoutImport.ts`, pure) → review → `applyWorkoutImport(draft, imported, { kind, cardioTypes })`.

- **Order matters:** `readWorkoutDetails` (`services/workoutDetails.ts`) runs first, because its pauses go into `computeTimeWeightedHeartRate(..., { excludeIntervals })`. The average is priced over active time, so resting beats in a pause must not lower it.
- **Unknown is absent, never 0.** `elevationGainMeters` is cumulative ascent from the health store only: 0 means "recorded as flat", a missing field means "nobody recorded it", and it is never computed from route altitude or net change.
- **Recorded steps come from the source the daily total uses** (the one with the most steps that day), clipped to the workout window; another source's steps are not in the total, so they cannot be taken out of it.
- **`pendingDetails`** carries laps, telemetry, pauses and route on the draft until save, when the store writes them to `sessionDetails` (`docs/agents/storage-and-schemas.md`). The sanitizers never let it reach the session record.
- **Native plugin `WorkoutDetails`** (`WorkoutDetailsPlugin.java` / `.swift`, one method `readWorkout({ workoutId, askForRoute })`; the import hub passes `askForRoute: false`) exists because the health plugin exposes no pauses, speed, power, elevation or routes. Android asks for its extra permissions once and uses Health Connect's per-workout consent for a route. iOS requests exactly the types it queries. It leaves out heart rate, steps and flights: the health plugin reads those, and asking here could make step sync look connected. Every missing or refused part is simply empty; an import never fails because of it.
- **Many Android apps write no pause segments.** Their whole window then counts as active time.
- **Re-checking stays in place:** `HealthWorkoutImportModal` keeps the current empty/error state mounted while reading again — only the action button shows a pending spinner (`Checking…` / `Trying…`, disabled so a second read cannot start) — and its `SmoothHeight` key follows the rendered state. A re-check that still finds nothing never flashes the full loading sheet; one that finds workouts (or errors) fades the new content in.

### Platform

- **Android** (`android/app/src/main/AndroidManifest.xml`): exactly READ_STEPS / WRITE_STEPS / READ_DISTANCE / READ_FLOORS_CLIMBED / READ_HEART_RATE / READ_RESTING_HEART_RATE / READ_VO2_MAX / READ_EXERCISE / READ_HEALTH_DATA_IN_BACKGROUND, plus READ_ELEVATION_GAINED / READ_SPEED / READ_POWER / READ_EXERCISE_ROUTES for the `WorkoutDetails` plugin and READ_WEIGHT / READ_BODY_FAT / READ_HEALTH_DATA_HISTORY for the import hub (`docs/agents/imports.md`); every other plugin-merged health permission is `tools:node="remove"`d (keep the Play Console Health Connect declaration in sync). Privacy policy = the plugin's `PermissionsRationaleActivity` + alias loading `public/privacypolicy.html` — never re-declare those intent filters elsewhere. BLE: `BLUETOOTH_SCAN` (`neverForLocation`) + `BLUETOOTH_CONNECT`; location only ≤ API 30. Camera declared for the barcode scanner and AI chat meal photos.
- **iOS** (`Info.plist`): `NSHealthShareUsageDescription` names steps, walking distance, floors climbed, heart rate, resting HR, VO2 max and workouts, and the distance, speed, power, elevation and route of an imported workout (still no update description: read-only); `NSBluetoothAlwaysUsageDescription`; camera string covers barcodes and AI chat meal photos. No background modes: live recording is foreground + keep-awake, gaps are excluded and shown as coverage.
- **Bundle:** both community plugins are dynamically imported by `services/heartRateSensor.ts`; `vite.config.ts` keeps `@capacitor-community/*` out of `chunk-capacitor`.

## Invariants & Pitfalls

- **Session heart rate has one set of bounds:** `normalizeSessionHeartRate` in `constants/health/heartRate.ts` (whole bpm, 60–220, `null` otherwise — out-of-range values are rejected, never clamped) is the only validator. The form Save gates, the draft sanitizers (`src/utils/sessions/cardioSessionDraft.ts` `sanitizeCardioDraft` / `src/utils/sessions/trainingSessionDraft.ts` `sanitizeTrainingSession`), the Keytel kcal formula, EPOC's HR→intensity rule (an invalid HR falls back to the stored `intensity`), the step-overlap cadence multiplier (an invalid HR is neutral) and `HeartRatePickerModal` all consume it. Do not reintroduce a per-layer `> 0` or `60/220` check. Two related contracts: a heart-rate session's stored `intensity` is stale (left over from before the user switched to HR), so step-overlap cadence ignores it and HR alone sets the cadence; and the HR picker opens an unset value at `DEFAULT_SESSION_HEART_RATE_BPM` (120) via `resolveInitialHeartRate`, because `Number('') === 0` used to clamp every fresh form to 60.
- **Heart-rate data never moves an HR-less user's numbers, and never reaches back in time:** every HR formula has the legacy branch (no resting baseline → the exact `220 − age` 0.70/0.85 EPOC rule; lifting without personal zones → the %-of-max effort curve; no VO2 max → plain Keytel), and every HR profile is resolved **as of the session's / day's date** (`resolveHeartRateProfile(userData, dateKey)`). Keep the golden regression green; never resolve a past session with today's profile.
- **Burn caches key on every pricing input:** `todayBurnProfileKey` carries the BMR inputs (including `bodyFatTrackingEnabled` and a `bodyFatEntries` token, because sessions are priced net of BMR), `maxHeartRateCustom`, `vo2MaxCustom` and reference tokens for `heartRateEntries` and BOTH session arrays (observed max HR reads across them); HomeScreen's hero breakdown memo depends on the store's memoized `heartRateProfile`. A new input the burns read must join both.
- **Synced HR never seeds snapshots and never overwrites a manual resting HR:** `saveHeartRateEntries` merges field-by-field and refreshes only existing snapshots (`upsertDailySnapshots(..., { onlyIfExisting: true })`); a seeded untracked day would carry intake 0 into Rolling Energy Balance / smart AT.
- **Measured and estimated resting HR never share a trend:** trends, baselines, deltas and phase start/end resolve one family (`resolveRestingHrTrendFamily`); always pre-filter with `getRestingHrSeries` before the generic weight.ts helpers (`getPreviousEntryDelta` compares with the immediately previous array entry).
- **HR reads are one local day per call:** use `buildLocalDayReadWindow(dateKey)`; never a multi-day `bucket: 'day'` aggregate (Android buckets are fixed 24 h and drift across DST). Session reads use `limit: 0` over the bounded window and ONE source (`selectPrimaryHeartRateSource`).
- **HR is display-only for AT and advisory-only for NEAT:** `assessAdaptiveThermogenesisPhysiology` must never feed the correction or its confidence, and `assessNeatFromHeartRate` only stages a preset in `DailyNeatOverrideModal`. BMR has no HR input.
- **Lifting heart rate scales the type's rate, never Keytel:** straining spikes heart rate without matching oxygen use. The old `hrBurnModel` marker is gone; `upgradeLegacySession` drops it on load.
- **The BLE / keep-awake plugins stay lazy and the recording lives in the service:** only `services/heartRateSensor.ts` imports them, dynamically; `vite.config.ts` keeps `@capacitor-community/*` out of `chunk-capacitor`. Recording state is the module singleton (closing the view must not stop it); read it with `useHeartRateSensorState` in leaf components (e.g. `LiveHeartRatePill`), never by lifting beats into orchestrator state.
- **The heart rate switch is visibility, not maths:** gate every new heart-rate surface (card, shortcut, metric, form control, notification rule, health read) on `isHeartRateTrackingEnabled(userData)`, and never read it inside a calculation. It must not delete data or clear `heartRateSyncEnabled`.

## Related Modules

- `src/constants/health/workoutTypeMap.ts` — Health workout type -> cardio type key (+ strength set)
