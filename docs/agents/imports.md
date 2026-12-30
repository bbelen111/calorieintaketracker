# Import Hub

> **See also:** `docs/agents/storage-and-schemas.md`, `docs/agents/heart-rate.md`, `docs/agents/settings-and-dev-tools.md`, `docs/agents/modals.md`

**Settings → Integrations → Import data** adds past data from another source to what the user already has. It is separate from two older flows, which stay as they are: **Restore a backup** (replaces everything, `importUserData`) and the session forms' **Import** button (one workout into a draft, `HealthWorkoutImportModal`).

Every source produces the same `ImportCandidates` (`src/types/imports.ts`), so planning, review, saving and undo exist once:

`source reader → ImportCandidates → planImport → review → resolveImportWrite → applyImportBatch → undo record`

A new source is a new reader. Do not add a second save path.

## Rules (`utils/imports/planImport.ts`, pure)

- **The user's entries win.** Each item is `new` (ticked), `same` (never written) or `clash` (off until switched).
- **Weight, body fat:** one reading per day, the first of the day, from the source with the most days. Values are checked against the accepted range **before** clamping; `clampWeight` would turn a 500 kg typo into 210 kg.
- **Food:** whole days, mine or imported, never both, so intake is not doubled.
- **Workouts:** a known `healthWorkoutId` is `same`; overlapping at least half of the shorter workout is a `clash`.
- **Steps:** past days only, today belongs to the live sync. A synced day with fewer steps is a partial count and is replaced without asking.
- **Heart rate:** the sync's own field-level merge; a manual resting HR is never replaced.
- Anything unreadable becomes an `ImportProblem` the review lists. Never drop a record silently.

## Saving and undo

- `applyImportBatch(write)` and `undoImportBatch(id)` each make **one** store write and one snapshot rebuild. Never loop over `saveWeightEntry` / `addFoodEntry`: each call derives the whole store again.
- Both persist first and change memory only when that worked. `null` / `false` means nothing changed.
- **Past days are priced as the user was then** (`asOfUserData.ts`: nearest earlier weight and body fat, the goal of the phase covering the day or else maintenance, no custom TDEE modifier). Today's weight and goal would make an imported year look like a year-long cut.
- Only days that gain food or a workout get a new snapshot. Steps and heart rate refresh existing ones; a seeded day with intake 0 distorts Rolling Balance.
- The undo record is an `ImportBatch` in the Dexie table `importBatches` (the 10 newest, `importBatchesDatabase.ts`). Undo goes by value: a record is reverted only while it still holds what the import wrote, so later edits survive. Restoring a backup clears the table.

## Health store reader (`services/healthHistory.ts`)

- Kinds and range are chosen first; `readHealthHistory` then asks only for the ticked kinds. It never touches the step or heart-rate sync, so a refusal here changes nothing there.
- **Health Connect shares about 30 days** without `READ_HEALTH_DATA_HISTORY`. Longer ranges ask for it (`requestHealthHistory`); the result says `full`, `refused` or `unsupported` (Health Connect too old), and the review tells the user which.
- **iOS sends body fat as a 0-1 fraction** labelled "percent" (`HKUnit.percent()`), Android sends 0-100. `services/bodyMetricsHealth.ts` converts it.
- iOS never reports a refused read: an empty result may mean "no access", which is why the empty state mentions it.
- Permissions are declared only once a feature uses them, and must match the Play Console Health Connect declaration, `NSHealthShareUsageDescription`, `public/privacypolicy.html` and `SECURITY.md`.

## UI

- `ImportHubModal` (fullscreen, lazy) with one panel per step under `modals/fullscreen/panels/Import*Panel.tsx`. All state is in `hooks/useImportHub.ts` and starts over on every opening.
- Back, Escape and the hardware button go one step back before closing. A running read is cancelled by ignoring its result; a save is never interrupted.
- `initialKind` is the tracker shortcut: it opens on the options with that kind ticked, and back closes.
- Names, icons and nouns of the kinds are in `constants/imports/importKinds.ts`, item wording in `utils/imports/describeImport.ts`. Lists add 30 rows at a time.

## Tests

`tests/utils/imports/*.test.ts` (rules, wording), `tests/store/importBatch.test.ts` (save, undo, as-of pricing, on `fake-indexeddb`), `services/healthHistory.spec.ts`, `ImportHubModal.spec.tsx` (the flow end to end on `fake-indexeddb`). Fixtures hold no real personal data.
