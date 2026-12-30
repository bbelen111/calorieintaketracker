# Storage Architecture & Data Schemas

> **See also:** `docs/agents/architecture-and-store.md`, `docs/agents/daily-ledger-and-calendar.md`, `docs/agents/food-catalogs.md`

## Storage Architecture (`utils/data/storage.ts`, `utils/data/historyDatabase.ts`)

Record shapes are typed in `src/types/` (`UserData`, `DailySnapshot`, `CardioSession`, `PhaseLogV2`, …). When a schema below changes, update its type in the same change; `npm run typecheck` then lists the TypeScript code that still expects the old shape.

### Split Storage Keys

| Key | Contents | Why |
|-----|----------|-----|
| `energyMapData_profile` | Settings, user stats, preferences, small lists | Primary profile/settings source of truth |

Primary history store is now Dexie (`energyMapHistory` DB), with document rows keyed by history field name.

Split is determined by `HISTORY_FIELDS` array: `weightEntries`, `bodyFatEntries`, `stepEntries`, `nutritionData`, `phaseLogV2`, `cardioSessions`, `trainingSessions`, `cachedFoods`, `dailySnapshots`, `dailyNeatOverrides`, `heartRateEntries` (sharded `heartRateEntries:YYYY-MM-DD`; see `docs/agents/heart-rate.md`).

`dailySnapshots` is also history-scoped and sharded by date document key (`dailySnapshots:YYYY-MM-DD`).

`dailyNeatOverrides` is also history-scoped and sharded by date document key (`dailyNeatOverrides:YYYY-MM-DD`). Each date's record is `{ multiplier, presetKey, label, updatedAt }` and ships with a matching sharded-Dexie config so only changed days are written on save. `mergeWithDefaults()` normalizes the map on load (drops invalid date keys, clamps multipliers via `clampCustomActivityMultiplier()` to the 0.1–1.0 range, coerces `presetKey`/`label` to strings or `null`).

### Dexie History Store

`utils/data/historyDatabase.ts` manages:
- DB name: `energyMapHistory`
- `historyDocuments` table (`id` = history field key or sharded key, payload document)
- `sessionDetails` table (`id` = session id): see Session details below

Helper surface:
- `loadAllHistoryDocuments()`
- `saveHistoryToDexie(historyData)`
- `saveHistoryDocumentsToDexie(documents)`
- `deleteHistoryDocumentsFromDexie(documentIds)`

Return semantics are intentionally boolean-oriented for save helpers (`true`/`false`) so callers can handle non-throw failures.

### Incremental Persistence (identity diffing)

The save path is **O(changed), never O(entire history)** — this is what keeps the app responsive as the log grows. The old path `JSON.stringify`-ed every history field and rebuilt every shard on each debounced save, so a single logged food re-serialized the whole nutrition log and every snapshot.

- History fields are replaced **immutably** by the store, so `storage.ts` tracks a per-field value **reference** (`lastSavedHistoryRefByField`). An unchanged field is skipped entirely (no normalization, no shard build, no serialization).
- Sharded fields diff **per shard** via `SHARDED_HISTORY_FIELD_CONFIG[field].shardEntries(value)` → `{ key, source, sourceRef, order }`; a shard is rewritten only when `sourceRef`/`order` moved, then compared structurally (`areShardPayloadsEqual`) so a rebuilt-but-identical payload is not rewritten. Deletes are the previously-tracked shards that are now absent.
- **Profile change detection is reference-based too** (`collectChangedProfileFields`): the debounced save used to `JSON.stringify` the whole profile (favourites/pins lists included) on EVERY save just to compare against the last serialized payload; now an unchanged profile short-circuits to O(fields) reference comparisons (`lastSavedProfileFieldRefByField`) and the stringify only runs when a non-history top-level field's reference actually moved. Key removals are detected (baseline keys absent from the payload count as changes), and the baseline is rebuilt **wholesale** after a successful write so removed keys leave it. Same immutability contract as the history diff.
- `primePersistenceBaseline(userData)` (called by `loadEnergyMapData` after `mergeWithDefaults`) records the loaded state as already-persisted, so the first save after launch writes only user changes. This primes BOTH scopes (history field refs + shard identities, and the profile field refs — previously the profile always wrote once on the first save because its baseline started empty). `sanitizeHistoryForPersistence` is now **load-only**; `cachedFoods` normalization lives in its shard config. `resetPersistenceTracking()` clears the baselines between tests; an import goes through `replaceEnergyMapData`, which saves the current data first and lets the diff do the rest. `diffShardedHistoryField(...)` is the pure test seam and `getPersistenceFootprint()` reports tracked shard counts.
- **Never** reintroduce whole-field/per-shard `JSON.stringify` diffing (or whole-profile stringify-per-save) or mutate history/profile fields in place — the identity diffs depend on immutable replacement.

### Session Details (`sessionDetails` table)

Laps, telemetry, pause intervals and the GPS route of an imported session. They are large and rarely read, so they live in their own table (Dexie version 2) instead of `historyDocuments`, which startup loads whole. The session record only carries `hasDetails: true`.

- `utils/data/sessionDetailsDatabase.ts` owns the reads and writes; `utils/sessions/sessionDetails.ts` owns the shape. `loadSessionDetails(id)` returns `null` for a missing row and never throws, so a session without details opens normally.
- Details are written **before** the session header and deleted with it. An edit that keeps the timing keeps `hasDetails`; a timing edit drops them, because laps and telemetry describe the old window.
- Telemetry is averaged into about 720 points per channel; no bucket spans a pause. Routes are Google Encoded Polylines, one string per unpaused segment, capped at 1,000 points (`utils/sessions/routePolyline.ts`).
- **Pruning is guarded:** orphan rows are removed once, at idle after load, and never when history failed to load. A failed read looks like "no sessions", and pruning against it would delete everything.
- **Backup format 2** adds `sessionDetails`; a version 1 file still imports and clears the existing rows. Backups therefore contain GPS routes.

### Import batches (`importBatches`)

Dexie version 3 adds the undo records of the import hub: one `ImportBatch` per finished import, the 10 newest (`utils/data/importBatchesDatabase.ts`). They are read only when the hub opens, are not part of an export, and are cleared when a backup is restored. See `docs/agents/imports.md`.

### Data Integrity Helpers

| Utility | Module | Purpose |
|---------|--------|---------|
| `normalizeDateKey(value)` | `utils/weight.ts` | Validates `YYYY-MM-DD` format, returns `null` on invalid |
| `clampWeight(value)` | `utils/weight.ts` | Clamps to 30-210 kg, rounds to **2 decimals** (so a weight entered in lb or st reads back unchanged); never use it for a weight *change* |
| `sortWeightEntries(entries)` | `utils/weight.ts` | Filters invalid entries, sorts by date ascending |
| `clampBodyFat(value)` | `utils/bodyFat.ts` | Validates body fat percentage |
| `sortBodyFatEntries(entries)` | `utils/bodyFat.ts` | Filters and sorts body fat entries |
| `parseStepRange(range)` | `utils/calculations/steps.ts` | Parses `<10k`, `>20k`, `10k-15k` formats → `{ min, max, operator }` |
| `mergeWithDefaults(data)` | `utils/data/storage.ts` | Deep-merges loaded data with defaults, normalizes nutrition entries |
| `sanitizeAge(value, fallback)` | `utils/profile.ts` | Clamps and rounds age to 1–100 range |
| `sanitizeHeight(value, fallback)` | `utils/profile.ts` | Clamps and rounds height to 120–220 cm range |
| `getWindowDateKeys(endDateKey, n)` | `utils/data/dateKeys.ts` | Exactly `n` consecutive UTC date keys ending at `endDateKey`; validates canonical round-trip; `[]` on invalid |
| `calculateTrapezoidalWindowAverage(sortedEntries, n, anchorKey, valueField)` | `utils/weight.ts` | Time-weighted (trapezoidal) average over an exact n-day UTC window; `null` on empty window |
| `calculateNDayWeightAverage(entries, n, endDateKey?)` / `calculateNDayBodyFatAverage(entries, n, endDateKey?)` | `utils/weight.ts` / `utils/bodyFat.ts` | Today-anchored trapezoidal N-day averages delegating to the shared window helper |

### Migration

Migration behavior is now intentionally minimal:
1. No `localStorage` or Preferences history backfill path is used.
2. Legacy Dexie `phases` documents are ignored (no compatibility import path).
3. Saves persist only `phaseLogV2` for phase history.
4. Sessions and favourites that still store `duration` (minutes) become `activeDurationSeconds` on load (`upgradeLegacySession`). Nothing else reads `duration`, and a source scan keeps it that way.

### Default Data

`getDefaultEnergyMapData()` in `utils/data/storage.ts` defines the full schema with defaults. Key defaults:
- `age: 21`, `weight: 74`, `height: 168`, `gender: 'male'`, `theme: 'auto'`, `backdropStyle: 'spotlight'` (normalized by `constants/appearance/backdrop.ts`), `fontScale: 'default'`, `uiDensity: 'default'`, `motionPreference: 'system'`, `onTargetToleranceKcal: 100`, `unitPreferences` all metric (`kg`, `cm`, `km`, `g`, `kcal`), `screenOrder` = `DEFAULT_SCREEN_ORDER`, `screenLoopEnabled: true`, `homePhasePromptEnabled: true`, `calorieTargetSelection: { type: 'live_steps', ... }`, `cardHintsSeen: {}` (normalized by `constants/onboarding/cardHints.ts`)
- `selectedGoal: 'maintenance'`, `goalChangedAt: Date.now()`
- `stepGoal: 10000`, `selectedTrainingType: 'trainingtype_1'`, `trainingDuration: 2`
- 6 preset training types in `trainingType` with calories/hour values (`trainingtype_1..6` → bodybuilding 220, powerlifting 180, strongman 280, crossfit 300, calisthenics 240, custom 220)
- `activityMultipliers: { training: 0.2, rest: 0.22 }` (canonical `DEFAULT_ACTIVITY_MULTIPLIERS` in `constants/activity/activityPresets.ts`)
- `activityPresets: { training: 'default', rest: 'default' }`
- `customActivityMultipliers: { training: 0.2, rest: 0.22 }`
- `smartTefEnabled: false`
- `adaptiveThermogenesisEnabled: false`
- `adaptiveThermogenesisSmartMode: false`
- `adaptiveThermogenesisSmoothingEnabled: false`
- `adaptiveThermogenesisSmoothingMethod: 'ema'`
- `adaptiveThermogenesisSmoothingWindowDays: 7`
- `epocEnabled: true`
- `epocCarryoverHours: 6`
- `heartRateEntries: []`, `heartRateTrackingEnabled: true`, `maxHeartRateCustom: null`, `vo2MaxCustom: null`, `heartRateSyncEnabled: false`, `heartRateSensor: null`

---

## Data Schemas

### `userData` (profile + Dexie history, merged in memory)

```javascript
{
  // Profile
  age, weight, height, gender,
  theme: 'auto',                    // 'auto' | 'dark' | 'light' | 'amoled_dark' | 'forest' | 'dawn' | 'dusk' | 'midnight'
  backdropStyle: 'spotlight',       // 'spotlight' | 'gradient' | 'plain' - screen backdrop (Settings -> Appearance -> Background)
  fontScale: 'default',              // 'small' | 'default' | 'large' | 'xlarge' - scales text only (see docs/agents/theme-and-units.md)
  uiDensity: 'default',             // 'compact' | 'default' | 'comfortable' - scales the spacing unit (see docs/agents/theme-and-units.md)
  motionPreference: 'system',       // 'system' | 'full' | 'reduced' | 'off' - animations (see docs/agents/theme-and-units.md)
  screenOrder: ['logbook', 'tracker', 'home', 'activity', 'insights'], // main screens in tab-bar order (see docs/agents/carousel-and-navigation.md)
  activityHeroOrder: ['steps', 'workout', 'cardio'], // hero card order on ActivityScreen (Settings -> Activity & Steps)
  homeSectionOrder: ['progress', 'quickStart', 'calorieMap'], // lower card order on HomeScreen below Today's Goal (Settings -> Home & Tips)
  screenLoopEnabled: true,          // swiping past either end wraps around
  homePhasePromptEnabled: true,     // Home goal card "Start a phase" footer (Settings -> Home & Tips)
  dismissedGoalNudge: null,         // hidden goal-state nudge kind ('staleWeighIn' | 'longCut' | 'gainingFast'); cleared when the nudge clears/changes or the goal changes
  cardHintsSeen: {},                // { [cardHintKey]: true } once that card has been activated (see docs/agents/screens-and-cards.md; profile scope, exportable)
  unitPreferences: { bodyWeight, height, distance, foodWeight, energy }, // display/input units only (see docs/agents/theme-and-units.md)
  selectedGoal: 'maintenance',      // Canonical current goal key
  goalChangedAt: 1700000000000,     // Epoch ms when selectedGoal last changed (persisted)
  phaseGoalCalorieDelta: null,      // Active phase smart delta override (kcal/day), if any
  phaseGoalCalorieDeltaSourcePhaseId: null, // Active phase id that owns the delta override
  selectedTrainingType, trainingDuration,
  stepRanges: ['<10k', '10k', ...],
  activityMultipliers: { training: 0.2, rest: 0.22 },
  activityPresets: { training: 'default', rest: 'default' },
  customActivityMultipliers: { training: 0.2, rest: 0.22 },
  trainingType: { trainingtype_1: { label, caloriesPerHour }, ... },
  pinnedFoods: ['food_id1', ...],
  foodFavourites: [],
  recipes: [],                      // User-built foods: ingredients (per100g snapshots) + servings + optional cooked weight; per100g / "1 serving" are derived (see docs/agents/recipes.md)
  cardioFavourites: [],
  customCardioTypes: {},
  stepGoal: 10000,
  stepPace: 'normal',               // 'casual' | 'normal' | 'brisk' (net walking cost + auto step length)
  customStepLengthCm: null,         // cm (40-120) or null = auto from height/gender/pace
  bodyFatTrackingEnabled: true,
  smartTefEnabled: false,          // Explicit macro-based TEF replaces implicit 10% in NEAT
  smartTefFoodTefBurnEnabled: true,
  smartTefQuickEstimatesTargetMode: true,
  smartTefLiveCardTargetMode: false,
  adaptiveThermogenesisEnabled: false,
  adaptiveThermogenesisSmartMode: false,
  adaptiveThermogenesisSmoothingEnabled: false,
  adaptiveThermogenesisSmoothingMethod: 'ema',
  adaptiveThermogenesisSmoothingWindowDays: 7,
  epocEnabled: true,
  epocCarryoverHours: 6,
  macroRecommendationSplit: { protein: 0.3, carbs: 0.4, fats: 0.3 }, // Ratio split (sums to 1)
  macroLocks: { protein: null, carbs: null, fats: null },            // Gram anchors (null = unlocked; max 2)

  // History (Dexie)
  heartRateTrackingEnabled: true,   // false hides every heart-rate surface and pauses watch sync; numbers unchanged
  // HR sessions may also carry maxHeartRate, heartRateSource, heartRateCoverage,
  // heartRateZoneSeconds, healthWorkoutId (see docs/agents/heart-rate.md). Both types may carry pausedSeconds,
  // title, notes, importMeta and hasDetails. Unknown optional fields are absent, never null.
  cardioSessions: [{ id, date, startTime, startedAt, endedAt, type, activeDurationSeconds, elapsedDurationSeconds, intensity, effortType, averageHeartRate?, metrics?, stepOverlapEnabled?, stepOverlapMode?, manualSteps? }], // metrics: utils/sessions/sessionFields.ts
  trainingSessions: [{ id, date, startTime, startedAt, endedAt, type, activeDurationSeconds, elapsedDurationSeconds, intensity, effortType, averageHeartRate?, rpe?, bodyRegion? }],
  heartRateEntries: [{ date, restingHr, restingHrMethod, avgHr, minHr, maxHr, wakingAvgHr, vo2Max, updatedAt }],
  weightEntries: [{ date: 'YYYY-MM-DD', weight }],
  bodyFatEntries: [{ date: 'YYYY-MM-DD', bodyFat }],
  stepEntries: [{ date: 'YYYY-MM-DD', steps, source: 'healthConnect'|'manual' }],
  nutritionData: { 'YYYY-MM-DD': { mealType: [foodEntry, ...] } },   // entries may carry fiber/sodium/saturatedFats/sugars (null = untracked)
  cachedFoods: [],                  // Cached foods from online/barcode lookups (history-scoped; deduped + capped on persistence)
  dailyNeatOverrides: {
    'YYYY-MM-DD': {
      multiplier,                    // Clamped 0.1–1.0 via clampCustomActivityMultiplier()
      presetKey: 'active' | null,    // Curated preset key, or null for a custom/legacy value
      label: 'Highly Active' | null, // Optional display label
      updatedAt,                     // Epoch ms of last write
    }
  },
  dailySnapshots: {
    'YYYY-MM-DD': {
      date,
      tdee,
      intake,
      deficit,                      // positive = deficit, negative = surplus
      goalAtSnapshot,               // Denormalized copy of selectedGoal for history/analytics
      goalTarget,                   // Daily balance target this day was judged against (kcal, positive = deficit; includes an active phase's smart delta); null on legacy snapshots
      macroSplit, macroLocks,       // Macro settings the day was eaten under; null on days saved before these existed
      macroTargets,                 // Grams those settings give for `tdee - goalTarget`; null as above
      stepCount,
      stepSource: 'tracked' | 'calorie_target', // provenance of the recorded step input
      stepSourceLabel: '12k steps' | null,      // display label for an injected target
      isTrainingDay,
      bmr,
      stepCalories,
      trainingBurn,
      cardioBurn,
      tef,
      tefMode,
      epoc,
      epocTraining,
      epocCardio,
      epocFromTodaySessions,
      epocCarryInCalories,
      micros,                        // { fiber, sodium, saturatedFats, sugars } sums of known values; null = none tracked
      microsCoverage,                // { fiber, sodium, saturatedFats, sugars } boolean hasUntracked per nutrient (partial day sums)
      baselineTdee,
      adaptiveThermogenesisCorrection,
      adaptiveThermogenesisMode,
      restingHr, restingHrMethod, avgHr, maxHr, vo2Max, // flat; null = no reading
      createdAt,
      updatedAt,
    }
  },
  phaseLogV2: { version, phasesById, phaseOrder, activePhaseId, logsById, logIdsByPhaseId, logIdByPhaseDate },
}
```

`phases` and `activePhaseId` still exist as derived store fields for UI compatibility, but they are projections from `phaseLogV2` (not persisted source-of-truth).

### Food Entry Shape

```javascript
{ id: 1699876543210, foodId: 'chicken_breast', name: 'Chicken Breast',
  grams: 174, calories: 287, protein: 54, carbs: 0, fats: 6.3,
  fiber: 0, sodium: 65, saturatedFats: 1.4, sugars: 0,   // optional micros
  timestamp: 1699876543210 }                             // ISO string or epoch ms
```

**`id` is unique within its day, and the store guarantees it** (`utils/food/entryIds.ts`): `addFoodEntry` keeps a requested id only if no entry that day has it (`resolveEntryId`), and `normalizeNutritionData` renumbers repeats left by older builds on load (`repairDayEntryIds` - deterministic, because the repair is only written back when that day next changes).

**Micro nutrients (fiber, sodium, saturatedFats, sugars) are optional and NULL
semantic.** `null`/absent = untracked (rendered as —); `0` = measured zero. The
canonical defs + normalizers/invariant clamps live in
`src/constants/nutrients/nutrients.ts`. Units: fiber/saturatedFats/sugars in
grams (1 decimal), sodium in **milligrams** (whole integer). Soft source-scoped
invariants clamp invalid data (`saturatedFats <= fats`, `sugars <= carbs`,
and for US/USDA "carb by difference" sources only, `sugars + fiber <= carbs`);
OpenFoodFacts/EU net-carb entries never clamp fiber against carbs.

Meal types are ordered by `MEAL_TYPE_ORDER`: `breakfast`, `morning_snack`, `lunch`, `afternoon_snack`, `dinner`, `evening_snack`, `other`.

### Phase Structure (Reference-Based)

Daily logs store reference keys (`weightRef`, `bodyFatRef`, `nutritionRef`) pointing to existing datasets — **not** embedded copies. This keeps single-source-of-truth behavior for trackers and phase analytics.

```javascript
{
  id: Date.now(),
  name: 'Bulking Phase',
  creationMode: 'goal' | 'target',
  startDate: 'YYYY-MM-DD',
  endDate: 'YYYY-MM-DD',       // required for `target` mode, nullable for `goal` mode
  goalType: 'bulk',
  targetMetric: 'weight' | 'bodyFat' | 'weight_and_body_fat' | null,
  targetBodyFat: 14.5,
  targetDateRequired: false,
  targetAggressivenessBand: 'strict' | 'lenient' | 'blocked' | null,
  smartCaloriePlan: {
    requiredDailyDeltaCalories,
    totalDeltaCalories,
    daySpan,
    aggressivenessBand,
    startDate,
    endDate,
    components: { weightDeltaKcal, bodyFatDeltaKcal },
  },
  startingWeight: 74,
  status: 'active',             // 'active' | 'completed'
  dailyLogs: {
    'YYYY-MM-DD': {
      weightRef: 'YYYY-MM-DD',
      bodyFatRef: 'YYYY-MM-DD',
      nutritionRef: 'YYYY-MM-DD',
      notes: 'Optional',
      completed: false // derived from the links, never set by hand
    }
  }
}
```

Use `calculatePhaseMetrics()` from `utils/phases.ts` for weight change, weekly rate, completion stats, and nutrition rollups (`avgCalories`, `avgProtein`, `avgCarbs`, `avgFats`, `nutritionDays`).

### Phase/Logbook v2 Model (`utils/phaseLogV2.ts`)

The app now uses a **v2-native model**:

- Store actions mutate `phaseLogV2` directly.
- UI compatibility views (`phases`, `activePhaseId`) are derived via `convertPhaseLogV2ToLegacyPhases(...)`.
- Single-active-phase constraints are enforced in normalization (`active` uniqueness).

When editing phase logic:

1. Treat `phaseLogV2` as the only source-of-truth.
2. Keep `convertPhaseLogV2ToLegacyPhases(...)` stable for UI compatibility until screens are fully v2-native.
3. Ensure deletions clear dangling references (weight/body-fat/nutrition refs).

---

## Invariants & Pitfalls

- **Async storage:** `Preferences.get()`/`.set()` are async. Always `await` or use the store (which handles it internally).
- **Dexie is the only history persistence path:** Do not reintroduce Preferences history fallback/backfill logic.
- **Save failure semantics:** If Dexie history write fails, persistence risk warning is expected and should remain explicit.
- **Warnings should indicate real risk only:** Avoid noisy warnings unless a write was rejected or explicitly failed.
- **Legacy phase migration path is removed:** Do not add runtime conversion/import logic for legacy `phases` payloads.
- **Avoid full rewrite assumptions:** `saveEnergyMapData` writes changed profile/history segments only; avoid changes that force unconditional large writes.
- **Food cache retention is intentional:** `cachedFoods` is history-scoped and persisted with dedupe + max cap (currently 500). Keep retention logic if changing cache schema.
- **No dual-write toggle exists anymore:** Do not add `VITE_ENABLE_HISTORY_DUAL_WRITE`-style rollback flags back into normal save flow.
- **Snapshot persistence is sharded by date:** Keep `dailySnapshots` in Dexie sharded documents (`dailySnapshots:<date>`), not in profile payload and not as one monolithic history blob.
- **Date keys must use shared helpers:** Avoid ad-hoc `toISOString().split('T')[0]` for app logic. Use `utils/data/dateKeys.ts` (`getTodayDateKey`, `formatDateKeyLocal`, `formatDateKeyUtc`) to prevent mixed local/UTC behavior. A date key parsed as UTC midnight (`...T00:00:00Z`) must be formatted with `timeZone: 'UTC'`, or it names the previous day in time zones behind UTC; read and step it with the `getUTC*`/`setUTC*` methods for the same reason. "Today" is always the local `getTodayDateKey()`, and day counts come from `getDateKeyDayDifference`, never from `new Date()` minus a parsed key. `tests/utils/dateTimeZones.test.ts` and `src/tests/dateTimeZones.spec.tsx` run these rules in several time zones.
- **Startup profile reads are parallelized:** Keep profile and last selected cardio-type `Preferences.get(...)` calls parallelized during hydration.
- **History persistence is incremental (identity-diffed) — keep it O(changed):** `saveEnergyMapData` gates each history field on its **object reference** (`lastSavedHistoryRefByField`) and each shard on `(sourceRef, order)`, so an unchanged field costs O(1) and a single-day edit writes exactly one shard (e.g. `nutritionData:<day>`). Do **not** reintroduce whole-field/per-shard `JSON.stringify` diffing, do not mutate history arrays/objects in place (the diff relies on immutable replacement — the store's `updateUserData` spread is what makes it correct), and replace the data wholesale only through `replaceEnergyMapData`. `sanitizeHistoryForPersistence` is now load-only, and `primePersistenceBaseline()` runs after `mergeWithDefaults` on load so the first save writes only what the user changes.

## Related Modules

- `src/utils/measurements/profile.ts` — Age/height sanitization helpers (`sanitizeAge`, `sanitizeHeight`, `AGE`/`HEIGHT` min/max constants)
- `src/services/foodCache.ts` — Cached food dedupe/trim helpers
