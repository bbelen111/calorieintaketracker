# Modal System (Core Shell & Lifecycle)

> **See also:** `docs/agents/theme-and-units.md`, `docs/agents/screens-and-cards.md`, `docs/agents/architecture-and-store.md`, `docs/agents/food-search.md`

## Modal System

### Modal Inventory & Subfolders

- **Top-level `useAnimatedModal()` instances** live in `EnergyMapCalculator.jsx` (top-level orchestrator)
- **Child-level modal instances** live inside modal, common, and screen components (e.g., delete confirmations, sub-pickers including `StepRangesModal`'s wheel picker, the workout import list, the recipe ingredient picker + its portion sheet, and `MacroPickerModal`'s `MacroInfoModal`)
- **Modal components** are organised into 6 subfolders inside `src/components/EnergyMap/modals/`, plus section modules (`HomeLayoutSettingsSection`, `NavigationSettingsSection`, `NotificationsSettingsSection`, `UnitsSettingsSection`, `SettingsReveal`, `forms/RecipeIngredientsSection`), shared calendar helper modules (`CalendarSummaryTile`, `calendarTrackerMode`, `calendarLedgerMode`), `pickers/MacroPresetSelect`, and supporting panel components under `fullscreen/panels/`:
  - `fullscreen/` — WeightTrackerModal, BodyFatTrackerModal, StepTrackerModal, **CalorieMapModal**, **CalorieStatsTrackerModal**, SettingsModal, **NotificationsModal**, FoodSearchModal, AdaptiveThermogenesisModal, RollingEnergyBalanceModal, **HeartRateTrackerModal**, **LiveHeartRateSessionModal**, **RecipeIngredientPickerModal** (the recipe builder's "Add ingredient" page: a child of `AddCustomFoodModal`, lazy-loaded, same fullscreen chrome as Food Search)
  - heart-rate additions elsewhere: `forms/` **RestingHeartRateEntryModal**, `info/` **HeartRateZonesInfoModal**, `lists/` **HealthWorkoutImportModal** (child of the cardio/training forms) and **HeartRateSensorPairingModal**
  - `pickers/` — AgePickerModal, **CaloriesPerHourPickerModal**, DatePickerModal, **DualWheelModal**, DurationPickerModal, **EnergyPickerModal**, EpocWindowPickerModal, FoodPortionModal, HeartRatePickerModal, HeightPickerModal, **MacroPickerModal**, MealTypePickerModal, MetValuePickerModal, **NumericValuePickerModal**, StepGoalPickerModal, TemplatePickerModal, TimePickerModal
  - `info/` — AdaptiveThermogenesisInfoModal, **AddCustomFoodInfoModal** (child of `AddCustomFoodModal`), BmiInfoModal, BmrInfoModal, BodyFatTrendInfoModal, CalorieBreakdownModal, CaloriesPerHourGuideModal, **CardioInfoModal**, DayLedgerModal, EpocInfoModal, FfmiInfoModal, **GoalInfoModal**, HeartRateZonesInfoModal, **MacroInfoModal** (child of `MacroPickerModal`), **NeatInfoModal**, RollingEnergyBalanceInfoModal, **StepsInfoModal**, TefInfoModal, **TrainingInfoModal**, WeightTrendInfoModal (`NeatInfoModal`, `StepsInfoModal`, `TrainingInfoModal`, and `CardioInfoModal` open from `CalorieBreakdownModal` "Learn more" links plus their dedicated surfaces: Settings `Daily NEAT` header, `StepTrackerModal` top-right `(i)`, and `QuickTrainingModal`/`QuickCardioModal` header `(i)`; `GoalInfoModal` opens from Home's `GoalPlanCard` top-right `(i)` and Settings' `Goal` header `(i)`; covered by `EnergyInfoModals.spec.jsx`)
  - `forms/` — AddCustomFoodModal, BarcodeEntryModal, BodyFatEntryModal, QuickCardioModal, CustomCardioTypeModal, DailyActivityCustomModal, DailyActivityEditorModal, DailyLogModal, **DailyNeatOverrideModal**, FoodEntryModal, GoalModal, PhaseCreationModal, QuickTrainingModal, StepRangesModal, TrainingTypeEditorModal, WeightEntryModal, **RestingHeartRateEntryModal**
  - `lists/` — CardioFavouritesModal, CardioTypeListModal, CalorieTargetModal, **TrainingFavouritesModal**, **TrainingTypeListModal**
  - `common/` — ConfirmActionModal, CalendarModal (shared Tracker + Daily Ledger calendar over `CalendarSummaryTile`, `calendarTrackerMode`, `calendarLedgerMode`)
  - `forms/RecipeIngredientsSection.jsx` is a **section component, not a modal** (the Recipe half of `AddCustomFoodModal`); it owns one `NumericValuePickerModal`

### Modal Performance Loading Strategy

- Heavy fullscreen modals are lazy-loaded via `React.lazy(...)` in `EnergyMapCalculator`.
- Selected additional heavyweight modals are also lazy-loaded (`CalorieBreakdownModal`, `QuickTrainingModal`, `QuickCardioModal`, `PhaseCreationModal`, `DailyLogModal`), plus the shared `CalendarModal` (~40 kB built chunk) and heavyweight pickers (`FoodPortionModal`, `MacroPickerModal`) that stay out of the boot-critical bundle.
- Mounting uses `isOpen || isClosing` guards to preserve exit animations and prevent unmounting during close transitions.
- Keep `fallback={null}` unless introducing a deliberate loading affordance that does not break modal stack timing.
- **Tracker chart geometry is precomputed, not per-render:** the Weight/BodyFat tracker modals memoize their gap-aware run geometry (`buildChartRunsGeometry` → `chartRunsGeometry7d/30d/12m`) — `buildGapAwarePathRuns` + `buildBezierPaths` used to run inside the chart render helper on every render (each selection tap or store write while the modal was open rebuilt every path string). The shared render helper takes the memoized geometry as its last parameter; first/last-run edge extension is resolved against the FULL runs array inside the builder. Do not move path construction back into the render body.
- **Entry-modal wheel drafts relay on settle:** the Weight / Body Fat / Resting HR entry modals are thin wrappers over one shared shell, `common/TrackerEntryModal.jsx` (add/edit title, date locked while editing, confirmed delete, error line, Save/Cancel; the owner supplies the wheel via `Picker` + `pickerProps`, its copy, and data rules, and the orchestrator owns each draft's `mode`/`date`/`originalDate`/`error` and runs the date-conflict check: add mode asks "Overwrite?" via `ConfirmActionModal`, edit mode errors). Never re-copy the shell into a tracker; fix behaviour there. The shell stages wheel scroll changes locally (the picker keeps its own live selection state, so the display never lags) and relays `onValueChange` (`onWeightChange` / `onBodyFatChange` / `onBpmChange`) to the orchestrator's draft on a `SCROLL_SETTLE_DELAY` trailing debounce. Their Save buttons pass the live value (`onSave?.(pendingWeightRef.current ?? weight)`) so a save racing the trailing commit can never persist a stale draft; pending commits are dropped when the modal closes. Do not wire wheel scroll frames straight into orchestrator state — that re-rendered the whole tree at ~60fps during a flick.
- **The only continuous store-bound control in Settings commits on release:** the AT smoothing-window slider stages its drag value in local state and writes the store on pointer up / key up / blur. Every other Settings control still applies immediately through `onFieldChange`.

### `useAnimatedModal` Hook

```javascript
const myModal = useAnimatedModal(
  (initiallyOpen = false),
  (animationDuration = 180)
);
// Returns: { isOpen, isClosing, open, requestClose, forceClose }
```

- **`open()`** — Sets `isOpen = true`, clears any pending close timeout
- **`requestClose()`** — Sets `isClosing = true`, waits 180ms, then sets `isOpen = false`. **Always use this for closing.**
- **`forceClose()`** — Immediately unmounts. Only for edge cases (breaks exit animation).
- **`isClosing`** — CSS exit animations key off this flag

### Creating a New Modal

1. Choose the right subfolder based on the modal type:
   - `fullscreen/` — takes up the entire screen (`fixed inset-0 w-screen h-screen`)
   - `pickers/` — scroll-wheel value selectors (numbers, dates, durations)
   - `info/` — read-only reference/explanation sheets
   - `forms/` — data entry / editing dialogs
   - `lists/` — browseable/selectable lists of items
   - `common/` — shared utility modals reused across many features (e.g. confirm dialogs)

2. Create `modals/<subfolder>/MyNewModal.jsx` — note `ModalShell` is now two levels up:

```jsx
import { ModalShell } from '../../common/ModalShell';

export const MyNewModal = ({
  isOpen,
  isClosing,
  onClose,
  onSave /* data props */,
}) => (
  <ModalShell
    isOpen={isOpen}
    isClosing={isClosing}
    contentClassName="w-full md:max-w-2xl p-6"
  >
    <h3 className="text-foreground font-bold text-xl mb-4">Title</h3>
    {/* Content using semantic theme classes */}
    <div className="flex gap-2 mt-4">
      <button
        onClick={onClose}
        className="bg-surface text-muted press-feedback focus-ring"
      >
        Cancel
      </button>
      <button
        onClick={onSave}
        className="bg-primary text-primary-foreground press-feedback focus-ring"
      >
        Save
      </button>
    </div>
  </ModalShell>
);
```

3. In `EnergyMapCalculator.jsx`:

```jsx
import { MyNewModal } from './modals/<subfolder>/MyNewModal';
// ...
const myNewModal = useAnimatedModal();
// ...in JSX:
<MyNewModal
  isOpen={myNewModal.isOpen}
  isClosing={myNewModal.isClosing}
  onClose={myNewModal.requestClose}
  onSave={handleSave}
/>;
```

### ModalShell Architecture

`ModalShell` (`common/ModalShell.jsx`) uses **two singleton managers**:

- **`ModalStackManager`** — Assigns wrapper z-index in **2-step lanes** (`BASE_Z_INDEX=1000`, then `+2` per stacked modal), tracks `isClosing`, resolves topmost modal, and computes stack depth.
- **`BodyScrollLockManager`** — Reference-counted body scroll lock with scrollbar width compensation.

Darkening is **per-modal overlay wrapper**, not a shared overlay singleton. Each modal calculates cumulative target darkness by depth, then converts it to a per-layer opacity (`calculateStackTargetOpacity` + `calculateLayerOpacity`) so nested stacks darken progressively without over-darkening lower layers. Overlay fade timing is `OVERLAY_FADE_MS = 180` and content motion still uses `index.css` modal animations (`modalSlideUp`/`modalSlideDown`).

Additional implementation details to preserve:

- **Centered card surface:** non-fullscreen modals render `rounded-2xl border border-border/60 shadow-2xl` on the card (plus the `.rounded-2xl.bg-surface` top-light), so a dialog separates from the dimmed page and a child modal reads as sitting above its parent even though both are `bg-surface`. This is applied once in `ModalShell`, never per modal; fullscreen modals opt out through their own `rounded-none border-none` content classes.
- `overlayClassName` is sanitized to strip `bg-*` utilities so backdrop color remains controlled by inline opacity math.
- **Entrance is staged in three phases (`prepare → entering → entered`)**, exposed as `data-modal-phase` on `.modal-content` and keyed by CSS in `index.css` for centered, fullscreen, popover and fade variants. A two-frame `requestAnimationFrame` handshake plus a 320ms fallback timer lets the first frame finish mount/layout/texture upload invisibly before the entrance keyframe starts, which is what fixed the first-open sheet flicker; `will-change` is released once `entered` so mobile WebViews drop the composited backing texture (avoiding GPU tile-reallocation flicker on resize). Motion `off` skips the entrance and lands directly in `entered`; never bypass the phase machine or start the keyframe on the same frame as mount.
- Only the **topmost non-closing modal** handles Escape and overlay-click close; non-top layers disable content pointer events.
- Keyboard handling is platform + CSS owned: no inline overlay/content `height` writes and no viewport-delta heuristics. See "On-Screen Keyboard Contract" below.

### On-Screen Keyboard Contract (Android `adjustResize` + iOS `--keyboard-inset`)

The keyboard is handled by the platform and CSS — never by JS height writes:

- **Android resizes the window** (`android/app/src/main/AndroidManifest.xml` → `android:windowSoftInputMode="adjustResize"`, never `adjustPan`). The layout viewport therefore _is_ the visible band, so `fixed inset-0` overlays, `dvh`, `h-screen` and `ModalShell`'s `items-center p-4` centering all agree with the keyboard on their own. `adjustPan` slid the whole window up instead, which clipped a modal's header behind the status bar, exposed an undimmed band of the app between the modal and the keyboard and dragged the floating tab bar up into that band.
- **iOS deliberately does not resize** (`plugins.Keyboard.resize: "none"` with `autoBackdropColor: "dom"` and `ios.contentInset: "never"` in `capacitor.config.json`; the iOS-only `setResizeMode`/`setScroll` calls are gated behind `isIOS()` in `main.jsx`). The keyboard overlays a full-height WebView, so the covered height arrives as `--keyboard-inset` — the mechanism every keyboard-aware surface on iOS uses. Note `setScroll({ isDisabled: true })` also disables the WKWebView root scroll view (its delegate pins the content offset to zero), so nothing on iOS may depend on root scrolling.
- **`ModalShell` writes no inline `height`.** A previous effect locked the overlay/content to a measured `visualViewport` height behind a `120–420px` "keyboard delta" heuristic: a shorter keyboard left the overlay taller than the visible band (modal clipped behind the keyboard, action row unreachable) and a taller one was misread as a layout change and shrank the overlay, so the backdrop stopped covering the screen (app content showing through below the modal). `allowKeyboardViewportResize`, `KEYBOARD_RESIZE_MIN_DELTA` / `KEYBOARD_RESIZE_MAX_DELTA` and `VIEWPORT_WIDTH_LAYOUT_DELTA` are gone — do not reintroduce viewport-delta heuristics.
- **`hooks/useKeyboardVisible.js` is the single keyboard signal** (module-scoped singleton; `Keyboard.addListener('keyboardDidShow' | 'keyboardDidHide')` plus the `visualViewport` shrink, resolved by the pure `utils/visuals/keyboardInset.js`). It publishes `--keyboard-inset` (px) on `:root` and returns `{ isKeyboardVisible, keyboardInset }`; `App.jsx` mounts it once as the publisher, `ScreenTabs` consumes the flag, and `ModalShell` + `.keyboard-bottom-inset` consume the variable (a second consumer costs nothing).
- **The rule is ordering-proof:** a visual viewport that shrank below the layout viewport means the keyboard _overlays_ the page (the iOS shape) → that shrink is the inset; a reported keyboard while the visual viewport still fills the layout viewport means the platform already removed the keyboard area from the layout viewport (Android `adjustResize`) → inset `0`, because padding for the keyboard height again is the phantom gap above the keyboard. A zoomed visual viewport (`scale > MAX_UNZOOMED_SCALE`) is never read as a keyboard.
- **Centered modals shrink their band, never their `height`:** `ModalShell` applies `padding-bottom: max(1rem, var(--keyboard-inset, 0px))` to the centering wrapper and `max-height: min(90dvh, calc(100dvh - var(--keyboard-inset, 0px) - 2rem))` to the content, so where the keyboard overlays (iOS) the modal re-centers above it and scrolls internally instead of overflowing the band (which clipped its top and hid its action row). Both reduce to the resting `p-4` gutter / `90dvh` cap on Android, and the fullscreen modals opt out (they own their own `fixed inset-0 h-screen` layout).
- **Keyboard changes are animated, not re-engineered.** The layout contract above is unchanged (platform + CSS own it); the _consequence_ of a keyboard change is smoothed so a centred modal glides instead of snapping. **Android** (window resize): `hooks/useKeyboardGlide.js`, called from `ModalShell` for centred modals, FLIPs the sheet inside the `resize` event (before paint) from where it was to where it is - `translate: 0 <delta> -> 0 0` over `KEYBOARD_GLIDE_MS` (280ms) with `KEYBOARD_GLIDE_EASING`. It animates the individual `translate` property, **not** `transform`, because the sheet's entrance animation holds `transform` with a forwards fill; it measures with `offsetTop` (layout position, transform-proof); it only reacts to a keyboard-sized change (height >= 60px, width unchanged - a rotation is ignored); and a second resize mid-glide continues from the in-flight position. **iOS** (`--keyboard-inset`): `ModalShell` transitions the centring wrapper's `padding-bottom` and the sheet's `max-height` with the same duration/curve, and `.keyboard-bottom-inset` transitions `padding-bottom` for the fullscreen modals' bottom chrome. Both honour the Animations preference (reduced/off: no glide, no transitions). Do not move the keyboard handling into JS height writes to "animate" it, and keep the duration/curve in sync across the three places. **Known limit:** on Android a _fullscreen_ modal's content is `fixed inset-0` and re-lays out with the window in one frame; only centred modals glide there.
- **Bottom chrome clears the keyboard with `max()`, never a sum:** `.keyboard-bottom-inset` (`index.css`) = `padding-bottom: max(env(safe-area-inset-bottom, 0px), var(--keyboard-inset, 0px))`, because while the keyboard is up the home-indicator inset sits _inside_ the keyboard region. The fullscreen modals use that class instead of `pb-[env(safe-area-inset-bottom)]`.
- **`ScreenTabs` fades out while the keyboard is visible** — a floating bar riding on a keyboard is noise. On Android it is already behind the modal overlay (so this is mostly defensive); on iOS it would otherwise sit right on top of the keyboard.
- Covered by `hooks/useKeyboardVisible.spec.js` (both keyboard shapes, the plugin-event/window-resize ordering, the zoom guard, the published CSS variable, listener + handle teardown), `common/ModalShell.spec.jsx` (the centered sizing values, no `height` writes, the fullscreen opt-out) and `tests/utils/keyboardInset.test.js` (the pure rule), with `src/tests/helpers/keyboardViewport.js` driving the viewport halves.

### Temporary State Pattern

Temp state for modal forms lives in `EnergyMapCalculator`, **not** in the modal component:

```jsx
// In EnergyMapCalculator.jsx
const [tempDraft, setTempDraft] = useState(null);

// Reset temp state on close — delay matches animation duration
useEffect(() => {
  if (myModal.isClosing) {
    setTimeout(() => setTempDraft(null), MODAL_CLOSE_DELAY); // 180ms
  }
}, [myModal.isClosing]);
```

### Session Forms (`QuickCardioModal` / `QuickTrainingModal`)

Both forms are built from the same pieces, so change the shared piece and not one form:

- `common/SessionFormShell.jsx`: the frame. Pinned header (icon, title, `(i)`, Import | Favourites), one scrolling body, and a pinned footer with the live burn estimate above Cancel | Save; its numbers use `common/AnimatedNumber.jsx`. Without an estimate the footer shows a dash, never `~0`. It also exports `SessionFormSection` (titled group) and `SessionPickerField` (a field that opens a picker).
- `common/SessionEffortSection.jsx`: intensity level or average heart rate, with its own `HeartRatePickerModal`. Its `children` share the intensity mode (training puts RPE there). Picking a level clears `rpe`.
- **Hints:** the tiny line under a field (`SessionFieldHint`, or a picker field's `hint`) says what it changes. The words live in `utils/formatting/sessionHints.js` and take the pricing `tier`, so a field that does not set the burn never claims to. Keep them clinical: what the input measures and what it scales, no second person.
- **Optional numbers** (distance, incline, power) are `common/OptionalWheelField.jsx`: a two-wheel picker with an inline clear button. Saving it unchanged keeps an import's exact value. Only the manual step count is typed (`OptionalNumberField`).
- **Type lists** (`CardioTypeListModal` / `TrainingTypeListModal`): a tap only marks the type; **Save** applies it and Cancel drops it. Holding a type pins it, with a one-time `PinHintToast` (`useOneTimeHint`, `userData.hasSeenTypePinHint`, shared by both lists).

An empty list modal shows `common/ModalEmptyState.jsx` (icon tile, title, one line of help, optional action), used by both favourites lists and every Import state. Give the filled list `MODAL_LIST_MIN_HEIGHT_CLASS` so the modal keeps its size. Put the action that fills the list inside the empty state, not also in the header.

### Nested Modal Timing

For nested modal stacks, explicitly pass `MODAL_CLOSE_DELAY` for consistency with parent close timing:

```javascript
const childModal = useAnimatedModal(false, MODAL_CLOSE_DELAY); // keep close timing aligned
```

### Reusable Confirm Modal

For delete/destructive actions, use the existing `ConfirmActionModal` pattern:

```jsx
// Set state, then open:
setConfirmActionTitle('Delete Entry?');
setConfirmActionDescription('This cannot be undone.');
setConfirmActionLabel('Delete');
setConfirmActionTone('danger'); // 'danger' | 'success' | default blue
setConfirmActionCallback(() => () => performDelete());
confirmActionModal.open();
```

---

## Invariants & Pitfalls

- **Never call `forceClose()`** on modals unless absolutely necessary — it skips exit animations and can cause visual glitches.
- **Modal nesting:** Parent modals must delay state cleanup to prevent child modals from unmounting mid-animation. Use `MODAL_CLOSE_DELAY` (180ms) with `setTimeout`.
- **Modal darkening must remain per-layer + lane-based:** Keep wrapper z-index allocation in +2 steps (`ModalStackManager`) and preserve depth-based opacity math (`calculateStackTargetOpacity` + `calculateLayerOpacity`) in `ModalShell`. Do not reintroduce a shared-overlay singleton path or ad-hoc `bg-*` overlay classes; that breaks progressive nested darkening and can regress layering/interaction.
- **Framer Motion + Tailwind transform caveat for fixed hints/toasts:** Avoid combining Framer Motion transform animations with Tailwind translate centering utilities on the same element (e.g., `left-1/2 -translate-x-1/2`), because Motion overwrites `transform` and can shift the UI off-center. Prefer fixed full-width flex centering (`fixed inset-x-0 flex justify-center`).
- **Lazy modal mount guard is required:** for lazy-loaded modal components, gate render with `isOpen || isClosing`. Rendering only on `isOpen` can cut exit animations and regress close-stack UX.
- **Scroll pickers must not fight the user's gesture:** Embedded pickers that live-update a parent `value` prop on every scroll (e.g. `WeightPicker`/`BodyFatPicker` in the entry modals) must guard the `[value]` alignment effect with a user-driven flag (`isUserDrivenRef` + short auto-reset timeout). Without this, the effect re-runs on every scroll update and calls `alignScrollContainerToValue(...)` mid-gesture, causing choppy, fighting-the-finger scrolling. The settle-timeout in `createPickerScrollHandler` already snap-aligns after the gesture ends, so `handleWholeChange`/`handleDecimalChange` should not call `alignScrollContainerToValue` directly either. Keep initial open alignment, clamping, and max-value decimal reset behavior intact.
- **Keyboard layout is platform + CSS owned — never JS height writes or viewport-delta heuristics:** Android must stay on `android:windowSoftInputMode="adjustResize"` (never `adjustPan`), `ModalShell` must not write an inline `height` (no `allowKeyboardViewportResize`, no `KEYBOARD_RESIZE_*` delta bands), keyboard state comes only from `hooks/useKeyboardVisible.js` (Capacitor keyboard events + the `visualViewport` shrink resolved by `utils/visuals/keyboardInset.js`, published as `--keyboard-inset`), bottom chrome pads with `.keyboard-bottom-inset` = `max(env(safe-area-inset-bottom, 0px), var(--keyboard-inset, 0px))` (never the sum), centered modals shrink their centering band with the inset instead of their height, and `ScreenTabs` fades out while the keyboard is visible. iOS keeps `resize: "none"` on purpose (the overlay + tinted-backdrop design), which makes `--keyboard-inset` load-bearing there.
- **Entry-modal wheel drafts relay on settle, not per scroll frame:** `TrackerEntryModal` (shared by `WeightEntryModal` / `BodyFatEntryModal` / `RestingHeartRateEntryModal`) stages wheel changes locally and relays `onWeightChange`/`onBodyFatChange` to the orchestrator's draft on a `SCROLL_SETTLE_DELAY` debounce; their Save buttons pass the LIVE value (`onSave?.(pending ?? prop)`) so a save racing the trailing commit can never persist a stale draft, and pending commits are dropped when the modal closes. Wiring wheel scroll frames straight into orchestrator state re-rendered the whole tree at ~60fps during a flick. `findClosestScrollItem` caches the wheel's `[data-value]` element list per container (child-count stamped; positions still read live), and the only continuous store-bound control in Settings (the AT smoothing window slider) stages locally and commits on pointer/key/blur release.
- **Modal entrances are staged; do not start CSS entrance keyframes on the mount frame:** `ModalShell` runs `prepare → entering → entered` via `data-modal-phase`, settles on two rAFs with a 320ms fallback, and releases `will-change` at rest. Starting the keyframe immediately reintroduces the first-open sheet flicker on mobile WebViews; bypassing the phase machine also breaks the fade variants and reduced/off motion behaviour.

## Related Modules

- `src/components/EnergyMap/modals/` — subfolders: `fullscreen/`, `pickers/`, `info/`, `forms/` (`AddCustomFoodModal` = Food | Recipe; `RecipeIngredientsSection` = its Recipe body, not a modal), `lists/`, `common/` (`ConfirmActionModal`, `CalendarModal` + `CalendarSummaryTile` / `calendarTrackerMode` / `calendarLedgerMode`)
- `src/hooks/useAnimatedModal.js` — Modal lifecycle (`isOpen`/`isClosing`/`requestClose`)
- `src/utils/visuals/scroll.js` — Scroll utilities
