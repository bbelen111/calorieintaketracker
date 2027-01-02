# Phases

> **See also:** `docs/agents/architecture-and-store.md`, `docs/agents/screens-and-cards.md`, `docs/agents/calculations.md`, `docs/agents/storage-and-schemas.md`, `docs/agents/notifications.md`, `docs/agents/daily-ledger-and-calendar.md`

A **goal** is open-ended: a direction with a fixed calorie change, and nothing to finish. A **phase** is a plan with an end: from this weight, at this pace, until a target weight or a date. A phase always ends, and while it runs it sets the goal. No phase means the plain goal, exactly as before.

## Data (`src/types/phasePlan.ts`)

`userData.phasePlans: PhasePlan[]` is the only stored phase data (Dexie, one `phasePlans:<id>` document per phase).

- **`finishBy`** decides what is fixed. `weight`: the target weight is fixed and the date is a forecast. `date`: the date is fixed and the weight is a forecast. A maintain phase always ends on a date.
- **`revisions`** are the plan from a day on. Creating writes the first; an edit or an accepted check-in adds one (`withRevision`), so earlier days keep the plan they had. The last one is in force.
- **`dailyDelta`** is what a phase fixes: the gap to TDEE (`SurplusKcal`), not a calorie number. The day's target is that day's TDEE plus the gap. Eating over one day never lowers the target of a later day.
- **`startDate: null`** is a queued phase. It starts when the one before it has been reviewed.
- **Days belong to a phase by date.** A phase stores no days, weigh-ins or notes. Notes belong to the day (`userData.dayNotes`, `setDayNote`).

## Stages (`resolvePhaseStage`)

`queued` / `scheduled` → `active` ⇄ `break` → `review` → `closed`. A finished phase whose review is ignored for `REVIEW_GRACE_DAYS` (7) becomes `lapsed`: it keeps its plan for those days, then eats at TDEE until the review is answered.

## How a phase sets the calories (`phaseGoalSync.ts`)

`syncPhaseGoal` runs on **every** store write, on load and on import. It writes the running phase's gap to `phaseGoalCalorieDelta` and the matching goal to `selectedGoal` (`resolvePhaseGoalKey`). When a phase is deleted it puts the user's own goal back from `goalBeforePhase`. That is why a scheduled phase starts, a break ends and an ignored review lapses without a button.

- Never write `selectedGoal` or `phaseGoalCalorieDelta` for a phase from anywhere else.
- **A phase sets calories, never macros.** The user's macro split and pins divide whatever the phase sets. A phase protein target was tried and removed: it overwrote the user's pins on every write.
- `isGoalSetByPhase` is true while a phase owns the goal. `setSelectedGoal` refuses then; the UI does not show a lock, it opens `PhaseGoalModal` (edit the plan or end the phase).
- A phase closed today still covers today. Picking a goal on that day moves `closing.lastDay` to yesterday and takes over.

## Store actions

`startPhase(draft)`, `changePhase(id, (phase, now) => phase)`, `endPhase(id, { nextGoal, startNext })`, `removePhase(id)`. The edits themselves are pure functions in `phaseRecords.ts` (breaks), `phaseCheckIn.ts` (check-ins, revisions) and `phaseReview.ts` (closing, queue); returning the same phase changes nothing.

## The maths (`src/utils/phases/`, pure)

| File | Owns |
| --- | --- |
| `phasePlanning.ts` | Pace ↔ kcal, `buildPlan`, its problems and warnings, planned weight and end |
| `phaseTrend.ts` | Trend weight on a day, measured pace, the day the target was reached |
| `phaseProgress.ts` | Stage, days, weeks, forecast and verdict (`buildPhaseProgress`) |
| `phaseCheckIn.ts` | When a check-in is ready, what explains the pace, the options it offers |
| `phaseReview.ts` | End review, suggested next pace, closing, queue |
| `phaseChart.ts` | Points, scales and line labels of the forecast chart |
| `phaseComparison.ts` | A phase as the weight tracker and Insights read it: verdict, today's planned pace, planned weight on a day |
| `phasePresentation.ts` | All wording and tones |
| `phaseReminders.ts` | The three reminders |
| `phaseRecords.ts` | Loading (`normalizePhasePlans`), breaks, which phase covers a day |
| `constants/phases/phasePaces.ts` | Paces, limits, check-in and review lengths |

- **Pace** is percent of body weight a week. Cut 0.5 / 0.75 / 1.0, bulk 0.15 / 0.25 / 0.5, or a custom one. Above the fastest pace or below BMR warns. Only extremes are refused: over 1.5 % (cut) or 1 % (bulk), or an average target under 70 % of BMR.
- **Forecast** uses the measured pace of the last `PACE_WINDOW_DAYS` (28) active days once there are enough weigh-ins; before that it is the plan. Break days are not counted.
- **Phase charts are drawn like the trackers**, from the same parts (`common/ChartLine.tsx`; see "One Look for Every Line Graph" in `trends-and-charts.md`). The line runs through the weigh-ins (`phaseReadings`), breaks included; the verdict, pace and forecast still come from the trend. So the tag on the chart is the latest weigh-in, and the trend is always labelled "Trend".
- **The measured line takes the verdict's colour** (`PHASE_LINE_COLORS` in `phasePresentation.ts`: green, yellow, blue; blue while it is not judged). The plan is always grey dashes, the forecast dots in the line's colour.
- The scale spans at least 2 kg (`MIN_SPREAD_KG`), so a small change does not look like a cliff.
- **On track** means the forecast is within 3 days or 10 % of the days left, whichever is more. Maintain: within 1 % of the starting weight.
- **Check-in**: every 7 days, the first on day 15, and only with 4 logged days and 3 weigh-ins in the week. It is offered, never applied by itself. After a calorie change the next two weeks are not judged.
- **Break**: days at TDEE. The end of a `weight` phase moves back by the break; a `date` phase keeps its date.
- **Under a week** a phase can be discarded instead of ended; started today it can only be discarded.

## UI

- **Logbook** lists phases as cards (`common/PhaseCards.tsx`); tapping one opens `PhaseDetailScreen` through the existing Logbook drill-down (`TabDrillContainer`).
- **Sheets** (`modals/phases/`) share `PhaseSheet.tsx` and are opened by name through `usePhaseSheets().open(sheet, phaseId)`; `PhaseModalsLayer` mounts them lazily, each fresh on open. Sheets: create (3 steps), edit, break, check-in, review, all weeks, goal, info, delete.
- **Removing a phase** always asks first (`PhaseRemovalConfirm`). A running phase is ended, and under a week it can be discarded from the end sheet; its `Edit plan` sheet has no delete, by the user's choice. A phase to come is deleted from its screen, a past one from its edit sheet.
- **`PhaseInfoModal`** (`modals/info/`) explains the system from the `(i)` in the create sheet (`PhaseSheet`'s `onOpenInfo`) and on the phase screen (the `info` sheet). Its numbers come from `phasePaces.ts`; its sentences must be changed with the behaviour they describe.
- **A phase day opens the Daily Balance day sheet** (`DayLedgerModal`). There is no separate phase day modal.
- **Home** shows the running phase in the goal card; the only addition is the small `Check-in` / `Break` pill left of the chevron. Without a phase the goal card is untouched.
- **Comparing weight with a phase** has one switch, `userData.phaseCompareOffFor`, read through `usePhaseComparison()` (`compared` is `null` while it is off, `running` never is). It holds the id of the phase it was turned off for, so a new phase is compared by itself. It lives in the panel behind the trend label on Insights and also decides the weight tracker's 7 and 30 day views. The tracker's Phase tab always compares.
- **The phase chart is a button to the weight tracker** (`onOpenTracker`), which opens on its Phase tab for that phase; the tab's top row leads back through `onOpenPhase`. Not before the phase has started.
- Every screen reads a phase through `usePhaseData()` and `buildPhaseProgress`, so Home, the Logbook and the detail screen cannot disagree.

## Motion

Everything reuses the app's shared pieces (`docs/agents/theme-and-units.md`); nothing here animates by re-rendering.

- **Selection** in an `OptionCard` is its border and tint only; the user did not want a check mark.
- **Text that changes in place** goes through `common/RefreshText.tsx` (the `useContentRefresh` cue), numbers through `AnimatedNumber`. `PlanFigures` does both and reads the result out once, from one hidden live region.
- **Blocks that come and go** (`PlanNotices`, planned breaks, the check-in button) open and close with `SettingsReveal` / `RevealItem`. A closing one ignores taps. Weeks use `CollapsibleSection`, and a week's days mount on its first opening.
- **Creation**: only the step's own fields are swapped (`.phase-step-forward` / `.phase-step-back`, inside `SmoothHeight`). Results and buttons stay mounted below, in the same order on every step, so they change in place. Do not put `PlanNotices` inside that `SmoothHeight`: two heights would chase each other.
- **Chart**: the full chart draws once on mount by sliding a clipped frame against its content (`.phase-chart-frame` / `.phase-chart-lines`, transforms only). Do not animate `stroke-dashoffset`. Later changes use `useGraphRefresh`. The Logbook card's chart draws the way the Insights sparklines do (`.chart-reveal-*`, `useRevealOnce`): when first on screen, and once per phase while the app is open, since the card mounts anew on every Back.
- **Detail screen**: its cards enter with the Logbook drill-down. A block that joins later (results, after a stage change) is a `LateBlock`.
- New classes belong in the `data-motion` reduced/off list in `index.css`.

## Pitfalls

- **Wording is clinical**: figures and states, no encouragement and no instructions. It lives in `phasePresentation.ts`.
- **Say a state once per view.** `describeVerdict` repeats what a title or headline often already says: the check-in shows its pill only when the phase is off plan, the Logbook card only in its stat row.
- **A phase's week row looks like the Tracker's week strip.** Both draw `common/WeekDayCell.tsx`: the rim is intake as a share of the day's saved target, a green dot is on target, a red one above it. A day below target has only its rim. Here the solid cell is today (nothing is selected), and break days are tinted blue.
- **All weeks lists every week as a card**, so it is never nearly empty. Started weeks open (filled); weeks to come (fainter, no arrow, `buildPlannedWeeks`) show the plan and cannot be opened; weeks the pace needs past the plan share one card. The list scrolls, starts at the latest week, and Close stays put.
- **Body fat is a result, never a target.** The review shows it while body fat tracking is on (`usePhaseBodyFat`); no plan is built on it.
- **The old system is gone.** Its Dexie documents (`phaseLogV2:*`) are deleted on the first load and dropped from imported backups (`storage.ts`). Do not add a conversion.
- **Tests:** `tests/utils/phase*.test.ts` (fixtures in `tests/helpers/phasePlanFixtures.ts`), the store specs in `useEnergyMapStore.spec.ts`, and `EnergyMap/PhaseScreens.spec.tsx` for the screens and sheets.
