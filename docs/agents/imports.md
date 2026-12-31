# Import Hub

> **See also:** `docs/agents/storage-and-schemas.md`, `docs/agents/heart-rate.md`, `docs/agents/settings-and-dev-tools.md`, `docs/agents/modals.md`

**Settings → Integrations → Import data** adds past data from another source to what the user already has. It is separate from two older flows, which stay as they are: **Restore a backup** (replaces everything, `importUserData`) and the session forms' **Import** button (one workout into a draft, `HealthWorkoutImportModal`).

Every source produces the same `ImportCandidates` (`src/types/imports.ts`), so planning, review, saving and undo exist once:

`source reader → ImportCandidates → planImport → review → resolveImportWrite → applyImportBatch → undo record`

A new source is a new reader. Do not add a second save path.

## Rules (`utils/imports/planImport.ts`, pure)

- **The user's entries win.** Each item is `new` (ticked), `same` (never written) or `clash` (off until switched).
- **Weight, body fat:** one reading per day, the first of the day, from the source with the most days. Values are checked against the accepted range **before** clamping; `clampWeight` would turn a 500 kg typo into 210 kg.
- **Food:** whole days, mine or imported, never both, so intake is not doubled. Two apps that logged the same day mostly hold the same meals twice, so a day takes **one app** (`FoodCandidate.app`): the one with the most days, switchable in the review for all days or a single one (`chooseFoodApp`, `ImportFoodApps`). A day that matches either app is `same`.
- **Workouts:** a known `healthWorkoutId` is `same`; overlapping at least half of the shorter workout is a `clash`.
- **Steps:** past days only, today belongs to the live sync. A synced day with fewer steps is a partial count and is replaced without asking; a synced day with more is `same`, because the store's total only leaves out overlapping sources.
- **Heart rate:** the sync's own field-level merge; a manual resting HR is never replaced. From a file (`isFromFile`), a different synced resting HR or VO2 max is a `clash` instead of being replaced.
- Anything unreadable becomes an `ImportProblem` the review lists. Never drop a record silently.

## Saving and undo

- `applyImportBatch(write)` and `undoImportBatch(id)` each make **one** store write and one snapshot rebuild. Never loop over `saveWeightEntry` / `addFoodEntry`: each call derives the whole store again.
- Both persist first and change memory only when that worked. `null` / `false` means nothing changed.
- **Past days are priced as the user was then** (`asOfUserData.ts`: nearest earlier weight and body fat, the goal of the phase covering the day or else maintenance, no custom TDEE modifier). Today's weight and goal would make an imported year look like a year-long cut.
- Only days that gain food or a workout get a new snapshot. Steps and heart rate refresh existing ones; a seeded day with intake 0 distorts Rolling Balance.
- The undo record is an `ImportBatch` in the Dexie table `importBatches` (the 10 newest, `importBatchesDatabase.ts`). Undo goes by value: a record is reverted only while it still holds what the import wrote, so later edits survive. Restoring a backup clears the table.

## Health store reader (`services/healthHistory.ts`)

- Kinds and range are chosen first; `readHealthHistory` then asks only for the ticked kinds. A refusal here changes nothing in the step or heart-rate sync.
- **Kinds are read one after another, newest data first,** in windows of up to 30 local days (`buildHistoryWindows`). Steps and heart rate use the store's day aggregates: one read per day, as the live sync does, would use up Health Connect's read quota. Day buckets are a fixed 24 h on Android, so the 23 and 25 hour days get a window of their own.
- **"All" looks up the first record** of a kind before it builds windows, instead of reading empty years.
- **A failed read keeps what was read so far** and is reported in `failed`. A workout whose heart rate could not be read is never offered as one without heart rate (`isStrict`): it would be saved at moderate effort for good.
- **Food** comes from the app's own plugin `HealthNutrition` (`HealthNutritionPlugin.java` / `.swift`, `services/nutritionHealth.ts`), because the health plugin returns only calories. The permission is still asked for through the health plugin (`dietaryEnergyConsumed` is Health Connect's one nutrition permission); on iOS the Swift plugin then asks for the other nutrients.
- HealthKit keeps each nutrient as its own sample. Foods an app tied together (food correlation) stay one entry; loose samples are grouped by app, start time and food name. **Never request access to the correlation type itself**: HealthKit stops the app. It has no meal field either, so any metadata text under a key containing "meal" is tried.
- A value another app left out stays out (`null`, calories are reported as missing), never 0. Records without calories and macros (water, caffeine, vitamins) are not food and are skipped. A record without a name is called after its meal, or its time when the meal is unknown.
- The manifest's `<queries>` only serve to show the food app's name instead of its package name.
- **Workouts:** at most `MAX_WORKOUTS_PER_IMPORT` new ones per run, because each needs several reads; the review says when there are more, and the next run skips the ones already in the app. Known `healthWorkoutId`s are listed without reading them again. Bulk reads pass `askForRoute: false`, since Health Connect asks for consent once per workout; a route the user already shared is still read.
- **Workout types:** an activity without an honest match has `type: null` and is left out until the user picks a type, once per activity (`listUntypedWorkouts`, `ImportWorkoutTypes`).
- Heart rate and workouts are hidden while heart-rate tracking is off, body fat while its tracking is off.
- Access granted here is the app's access: the step or heart-rate sync finds it on its next check and may connect.
- **Health Connect shares about 30 days** without `READ_HEALTH_DATA_HISTORY`. Longer ranges ask for it (`requestHealthHistory`); the result says `full`, `refused` or `unsupported` (Health Connect too old), and the review tells the user which.
- **iOS sends body fat as a 0-1 fraction** labelled "percent" (`HKUnit.percent()`), Android sends 0-100. `services/bodyMetricsHealth.ts` converts it.
- iOS never reports a refused read: an empty result may mean "no access", which is why the empty state mentions it.
- Permissions are declared only once a feature uses them, and must match the Play Console Health Connect declaration, `NSHealthShareUsageDescription`, `public/privacypolicy.html` and `SECURITY.md`.

## Files (`utils/imports/files/`, pure)

`readImportFile(file)` opens a file by its content, not its name (no dependency: `readZip.ts` uses `DecompressionStream` for zip and gz). It returns `tables` (CSV, `.xlsx`), `activities` (FIT, GPX, TCX, also inside a zip), or `backup` for an Energy Map export, which goes to the existing replace flow with its warning (`onRestoreBackup`).

- **Errors for the user are `ImportFileError`**; its message is shown as it is. Limits: 64 MB per unpacked entry (counted while unpacking, the zip's own sizes can lie), 100,000 rows, 50 lists.
- **Known apps get an adapter only on confirmed headers.** So far that is Cronometer (`cronometer.ts`, headers from the open-source `gocronometer`). MyFitnessPal, Strava and MacroFactor go through column matching until a real export confirms theirs. Never write an adapter on guessed headers.
- **Everything else is matched by the user** (`matchColumns.ts`, `ImportMatchPanel`). `suggestMatch` fills in what the headers make likely; `getMissing` lists what is open and blocks the review.
- **Never guess a unit or a date order.** A header, a cell or another row must prove it (`Weight (kg)`, `82.4 kg`, `25/04/2026`); otherwise the user answers. Whether a comma is a decimal mark is decided per column. Times without a zone count as the phone's own unless the user says UTC.
- Suggestions avoid the harmful mix-ups: weight lifted (a list with reps) is not body weight, a portion's `Weight (g)` neither, and calories in a workout list are not food.
- **Heart rate from a list is resting HR and VO2 max, one value per day** (either column is enough, hidden while tracking is off). A plain "Heart rate" column is never suggested, and a day with more than `MAX_RESTING_PER_DAY` readings is reported instead of guessing which one is resting.
- Food per meal becomes one entry ("Lunch (imported)", `grams: null`). Nutrients the file lacks are `null`, never 0; a plain "Snacks" goes to `other`.
- A file workout's key is made of its own line (`fileWorkout.ts`), so importing a file twice adds nothing.
- **Workout files** (`parseFit.ts`, `parseTrack.ts`) become a `FileActivity`, which `toActivityCandidate` feeds to the same `buildWorkoutImport` a watch workout goes through, so pauses, laps, route, telemetry and heart rate behave alike. `heartRateSource` is `file`. With heart-rate tracking off, none of the heart rate is stored.
- FIT numbers come from the public FIT profile. A FIT file that ends early still counts when its summary was written (Strava's own app states a wrong length). GPX has no total distance, so it is summed from the points; climb stays unknown there. GPX and TCX pauses are the gaps between tracks.
- A zip is read newest first (`readActivityFiles`), at most `MAX_FILE_WORKOUTS` new workouts per run; one unreadable file is listed as a problem and does not stop the rest. Lists in the same zip are left out, and the review says so.
- XML is read as text (`xmlText.ts`): `DOMParser` would build a tree of every GPS point, and the Node tests have none.
- The file input has no `accept`: Android greys out files whose type it does not know.

## UI

- `ImportHubModal` (fullscreen, lazy) with one panel per step under `modals/fullscreen/panels/Import*Panel.tsx`. All state is in `hooks/useImportHub.ts` and starts over on every opening.
- Back, Escape and the hardware button go one step back before closing. A running read is stopped with an `AbortController`; a save is never interrupted.
- `initialKind` is the tracker shortcut (weight, body fat, resting heart rate; `onImport`): the user still picks the source first, so a file works there too, and then only that kind is ticked, also in a matched file that has it.
- Names, icons and nouns of the kinds are in `constants/imports/importKinds.ts`, item wording in `utils/imports/describeImport.ts`. Lists add 30 rows at a time.

## Tests

`tests/utils/imports/*.test.ts` (rules, wording), `tests/store/importBatch.test.ts` (save, undo, as-of pricing, on `fake-indexeddb`), `tests/utils/healthHistoryWindows.test.ts` (windows, clock changes), `tests/utils/imports/files/*.test.ts` (zip, CSV, spreadsheet, values, matching, Cronometer, workouts; `zipFixture.ts` and `fitFixture.ts` build the files), `services/healthHistory.spec.ts`, `ImportHubModal.spec.tsx` (the flow end to end on `fake-indexeddb`). Fixtures hold no real personal data.
