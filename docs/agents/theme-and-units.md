# Theme System, Touch/Mobile Rules & Measurement Units

> **See also:** `DESIGN.md`, `docs/agents/modals.md`, `docs/agents/screens-and-cards.md`, `docs/agents/settings-and-dev-tools.md`

## Theme System

### 8 Theme Modes

`'auto'` | `'dark'` | `'light'` | `'amoled_dark'` | `'forest'` | `'dawn'` | `'dusk'` | `'midnight'`

- **Auto (default):** Follows `prefers-color-scheme`, updates in real-time
- **Dark:** Slate 900 background (default; uses `:root`, no class)
- **Light:** Slate 100 background, dark text
- **Darker (AMOLED):** Pure black (#000000)
- **Forest:** Deep evergreen surfaces with crisp botanical accents (dark)
- **Dawn:** Warm paper surfaces with earthy, high-contrast accents (light)
- **Dusk:** Plum shadows with ember highlights for a softer night mode (dark)
- **Midnight:** Near-black navy with clear arctic-blue instrumentation (dark)

The theme keys, their `isDark` flag, native colors and CSS classes are defined together in `SettingsModal` `THEME_OPTIONS`, `utils/theme.ts` (`THEME_CONFIG` / `NATIVE_THEME_RGB` / `getThemeClass`) and `index.css`. Keep all three in sync when adding a theme, and give it a `swatchClass` in `THEME_OPTIONS` (plus a `--card-sheen` value in its `index.css` block) so it gets a preview swatch and card top-light. **Background is a separate preference** (`backdropStyle`, default `spotlight`), not a theme: `App.tsx` publishes it as the `data-backdrop` attribute and never bakes it into a theme class.

### Implementation Chain

1. **CSS Variables** in `index.css`: `:root` = dark, `.theme-light`, `.theme-amoled-dark`, `.theme-forest`, `.theme-dawn`, `.theme-dusk`, `.theme-midnight`
2. **Tailwind v4 `@theme inline`** in `src/index.css` maps variables to utilities: `bg-background`, `text-foreground`, etc.
3. **`App.tsx`** watches `userData.theme` + `userData.backdropStyle` + system preference, applies the body class + `data-backdrop` + `applyNativeTheme()`
   - **Theme changes cross-fade.** `App.tsx` swaps the theme class inside `document.startViewTransition(...)` (260ms root cross-fade, `::view-transition-*(root)` in `index.css`) only for a *change* - the first apply, the `auto` system-preference listener and reduced/off motion all do the plain instant swap, and engines without the API fall back to it too. The class swap itself must stay synchronous.
4. **`utils/theme.ts`** handles native Status Bar, Navigation Bar, Keyboard styling

### Color Rules (MANDATORY)

```jsx
// ❌ NEVER hardcode colors
className="bg-slate-800 text-slate-100 border-slate-700"
className="text-blue-400 bg-red-400"

// ✅ ALWAYS use semantic tokens
className="bg-surface text-foreground border-border"

// ✅ ALWAYS use accent tokens
className="text-accent-blue"
className="bg-accent-red/20 text-accent-red"
```

> **`text-white` nuance:** `text-white` is aliased to `--on-accent` in `@theme inline` inside `src/index.css` for icons/badges on solid accents (not raw white). Use semantic tokens (`text-foreground`, `text-primary-foreground`) for general text.

**Semantic tokens:** `bg-background`, `bg-surface`, `bg-surface-highlight`, `bg-primary`, `text-foreground`, `text-muted`, `text-primary-foreground`, `border-border`

**14 accent tokens:** `accent-blue`, `accent-green`, `accent-lime`, `accent-emerald`, `accent-yellow`, `accent-amber`, `accent-orange`, `accent-red`, `accent-purple`, `accent-slate`, `accent-indigo`, `accent-pink`, `accent-teal`, `accent-coral` *(plus the CSS variable `--accent-blue-light`, defined in all 7 theme blocks of `src/index.css` for contrast rims over solid primary fills such as `HeroProgressOutline`)*

Accent semantic use:
| Token | Semantic Use |
|-------|-------------|
| `accent-blue` | Primary accent, icons, headers |
| `accent-green` | On-target, positive |
| `accent-lime` | Goal alignment |
| `accent-emerald` | Brands, secondary positive |
| `accent-yellow` | Fats, caution |
| `accent-amber` | Calories |
| `accent-orange` | Warning level |
| `accent-red` | Protein, negative, delete, warnings |
| `accent-purple` | Supplements, aggressive bulk, cached foods |
| `accent-slate` | Neutral, fallback |
| `accent-indigo` | Barcode, manual entries |
| `accent-pink` | Secondary highlight, specialty emphasis |
| `accent-teal` | Carbs, EPOC / post-exercise burn |
| `accent-coral` | Adaptive thermogenesis correction |

Each theme hardcodes its own accent values in `index.css`, so the shade differs per theme rather than following one rule: dark / AMOLED use 500-level, light uses 600-level, forest and midnight use 400-level, dusk uses 300-level, and dawn uses 700-level.

**`--action-border` exception:** Not a Tailwind utility. Access via: `border-[rgb(var(--action-border))]`

### Elevation & Surface Depth (design language)

Depth is produced by a few **global rules in `src/index.css`**, not by per-component styling. Reuse them; never hand-roll shadows or gradients on individual cards.

- **The shadow scale is theme-owned.** `--shadow-xs/sm/md/lg/xl/2xl` are redefined in the `@theme inline` block as layered shadows (a tight contact shadow + a long, soft, negative-spread ambient shadow) tinted with `rgb(var(--overlay-base) / …)`, so every existing `shadow-*` utility - and its `shadow-background/40`-style colour modifier - picks the look up automatically. They must stay inside the `inline` block for the same reason as the colour tokens: `var(--overlay-base)` has to resolve on the element using it, not at `:root`. Pick a step from the scale; do not add one-off `shadow-[...]` values to cards.
- **Card top-light.** `.rounded-2xl.bg-surface` gets a faint top-edge highlight from `--card-sheen` (`255 255 255 / 0.03` on dark themes, transparent on `theme-light` and `theme-dawn`, where a white highlight on a white card is invisible). It is a `background-image` in `@layer components`, so a card that opts into its own gradient utility still wins. **A new theme must set `--card-sheen`** (copy the nearest dark/light sibling).
- **Solid action sheen + glow.** `button.bg-primary` and every solid `button.bg-accent-*` fill except `accent-slate` (neutral) get a top-light gradient and, while `:not(:disabled)`, a coloured under-glow; `div.bg-primary` with `rounded-lg|xl|2xl` gets the sheen, and when nested inside an enabled `<button>` (such as the Calorie Map Quick Estimates tiles) also picks up the inset top highlight and primary under-glow. The scope is deliberately `button` / rounded blocks so dots, progress fills and chips that reuse the same token are untouched. The box-shadow is in `@layer components`, so an explicit `shadow-*` / `ring-*` utility on the element still overrides it. The strengths (`0.10` sheen, `0.12` inset line, `0.5` glow) were dialled back on purpose - keep the effect subtle, it should read as depth, not as "glass".
- **The page backdrop is a user preference with three theme-owned variants** (`userData.backdropStyle`, normalized by `constants/appearance/backdrop.ts`, published as `data-backdrop` on `<html>` by `App.tsx`, consumed by `.app-backdrop`): **Spotlight** (default — a zenith primary halo over a dissolving 22px micro-dot matrix), **Gradient** (the original diagonal background → surface → background wash) and **Plain** (flat theme background, no pattern). All three are CSS-driven from the theme tokens; a new theme inherits them and must not add its own hard-coded glow. Do not reintroduce per-card radial accent glows or make the backdrop a fixed wash again.
- `h1`-`h3` use `letter-spacing: -0.01em`.
- **Fullscreen modal chrome.** Every fullscreen modal shares one skeleton - a `bg-background` header over a `bg-surface` body - and carries the shared `.fullscreen-header` / `.fullscreen-body` classes from `index.css` on those two elements (a new fullscreen modal must too). The header is lit from the top and lifted above the body with a soft shadow (it needs `position: relative` + a z-index so the shadow paints over the scrolling body, which the class sets); the body catches the card top-light. Both are `background-image`/`box-shadow` only, so the `bg-*` utilities still own the base colour. The segmented-control sliding pill (`div.bg-accent-blue.absolute.rounded-md|lg`) gets the same sheen as solid buttons. Use the shared **`common/FullscreenHeaderButtons.tsx`** (`FullscreenBackButton`, `FullscreenHeaderActionPill`, `FullscreenHeaderActionDivider`, `FullscreenHeaderActionButton`) instead of hand-copying header markup; the pill is `rounded-xl bg-primary` with grouped corner radii and labels hidden on mobile by default.
- **Scrolling rows fade with a mask, never with overlay strips.** A horizontally scrolling row (e.g. the Food Search action chips) uses `.fade-scroll-x` on the scroller; the owner writes `--fade-left` / `--fade-right` (0..1) from the scroll position straight onto the element (no state, no re-render) and a ResizeObserver re-evaluates it when the content width changes. Painting `from-surface` gradient overlays at the edges is what broke here: an overlay must match the background behind it exactly, and stopped doing so once `.fullscreen-body` gained its top-light gradient, leaving dark boxes at the edges. A mask fades the content itself, so it works on any background and any theme.
- **Chrome uses the same grammar.** The header gear is a soft glass circle (`border-border/50 bg-surface/60 shadow-sm`); the per-screen stat is a content-hugging chip (`rounded-full border-border/40 bg-surface/50`); the tab-bar pill has a `border-border/50` edge plus an `inset-shadow-[0_1px_0_rgb(255_255_255/0.07)]` top highlight, and its active circle carries a glassy gradient and a `0 0 14px rgb(var(--primary)/0.5)` glow that the rounded tracker clips, so it halos along the pill. The pill and accent-circle styles are shared constants in `common/glassStyles.ts` (`GLASS_PILL_CLASS`, `GLASS_ACCENT_STYLE`), also used by the **AI chat composer** and its send button. The composer floats over the message list so the glass has content to blur; `FoodSearchChatPanel` publishes the footer's live height as `--chat-footer-height` (ResizeObserver, no state) and the list pads its bottom by it.
- **Colour-rule note:** the sheen/highlight layers use literal white/black overlays at low alpha. That is theme-invariant *lighting*, not palette colour, and is the one sanctioned exception to "never hardcode colours" - anything that is a hue still uses semantic/accent tokens.

### Display Scale: Text Size & Density

Two persisted profile settings (`userData.fontScale`: `small | default | large | xlarge`, `userData.uiDensity`: `compact | default | comfortable`) under **Settings -> Appearance**. The stored value is the option **key**, never the multiplier; options, normalizers and `applyUiScale()` live in `constants/appearance/uiScale.ts` (shared by storage, `App.tsx` and the Settings UI). `mergeWithDefaults` sanitizes both, so a corrupt or pre-feature profile loads as `default`. `App.tsx` publishes `--font-scale` / `--density` on `<html>` from the store (primitives, no tree re-render); everything else is CSS in `index.css`:

- **Text size scales text only** — multipliers `small 0.85 / default 1 / large 1.15 / xlarge 1.25`. The `--text-*` tokens are `calc(<size> * var(--font-scale))`, and the line-height tokens are unitless ratios so they follow. The root font-size stays 13.5px / 17px, so layout does **not** grow with it. Text with **no** font-size utility inherits `body { font-size: calc(1rem * var(--font-scale)) }` (added because unstyled labels - e.g. the Settings hub rows, section headings and the Male/Female segment labels - silently ignored the setting when they inherited the fixed root size); at the default scale it resolves to the previous 13.5px / 17px. Fixed-px text (`text-[11px]` etc.) and the one rem-based arbitrary size (`text-[0.8125rem]`) are outside the token system, so each has an explicit `calc(<size> * var(--font-scale))` rule in the **last** `@layer utilities` block of `index.css`. **When you introduce a new `text-[Npx]` (or `text-[Nrem]`) size, add it there** - otherwise it silently ignores the setting. `tests/constants/uiScale.test.ts` guards this. Note `transition-all` on a container makes an inherited font-size change animate for the transition's duration, so computed-size checks taken immediately after a scale change can read a stale, interpolated value.
- **Density scales Tailwind v4's single `--spacing` unit** (`--spacing: calc(0.25rem * var(--density))`, multipliers `compact 0.85 / default 1 / comfortable 1.25`), which every numeric `p-/m-/gap-/space-/h-/w-/size-/inset-` utility derives from, so one declaration tightens or loosens the whole layout. It lives in a later cascade layer than Tailwind's theme, which is why it wins. It is a *layout* density, not a text change. For anything Tailwind's spacing scale cannot reach, use the same `--spacing` / `--density` variables in the value rather than a fixed `px`/`rem`: page gutters, `ModalShell`'s centered gutter + keyboard band, `ToastHost`, banner offsets, `CalendarListView`/`CalendarModal` two-column pill, `SegmentedToggle` and every segmented sliding pill (`calc((100% - var(--spacing) * N) / n)`), calendar panel `min-h` floors, chat composer row / skeleton, and `.goal-card-band`. **Attribute-sized Lucide icons follow Density through one CSS rule** (`svg.lucide:not([class*='w-']):not([class*='h-']):not([class*='size-'])` → `zoom: var(--density)`); utility-sized icons are excluded so they scale once via `--spacing`. Do not write a sliding-pill width/gap calculation in raw `px`/`rem` - it silently misaligns at any other root/density.
- **Deliberately unscaled:** fixed geometry measured in px — the swipe shell (`SCREEN_EDGE_PEEK_PX`, slide fades), `ScreenTabs` (scaling its 54px bar / 44px circle / 40px side gaps would overflow the 5-tab pitch on a 360px screen; only its icon scales), `SwipeDots`, safe-area math, chart/SVG geometry, photo tiles, CSS `rounded-*` radii, shadows, and iOS form inputs (pinned to 16px to stop focus-zoom). Pickers measure the DOM (`offsetTop`/`offsetHeight`), so they are density-safe; keep it that way - never hard-code a wheel row height in JS.
- **Trade-off to remember:** `Compact` (0.85) shrinks tap targets with everything else (`h-10` ~ 29px on a phone), so do not go below that without revisiting touch-target sizes.
- The Text size row draws each label at the size it stands for (absolute `rem`, so it does not move with the setting it describes) and pairs it with a `Type` glyph that grows with the size (`FONT_SCALE_ICON_PX`, absolute px); the Density row uses `Rows4`/`Rows3`/`Rows2` (more, tighter rows = more compact; `DENSITY_ICONS`). Both are stacked icon-over-label like the theme swatches, icons `aria-hidden`, and live in `SettingsModal` as presentation only - the option data stays in `constants/appearance/uiScale.ts`; the active setting applies live to the whole app, including the Settings page, so there is no separate preview to maintain.

### Motion Preference (Animations)

A persisted profile setting, `userData.motionPreference` (`system | full | reduced | off`, default `system`), under **Settings -> Appearance -> Animations**. The user picks a *preference*; the app runs on a resolved **mode** (`full | reduced | off`) - model, option list and `resolveMotionMode(preference, deviceRequestsReducedMotion)` in `constants/appearance/motion.ts`:

- **`system` (Auto, default)** resolves from the device's Reduce Motion setting *live* (App.tsx listens to the media query), so a user who never opens Settings gets exactly the pre-existing behaviour. **`full` deliberately overrides the device flag** - it is an explicit choice, not a default.
- **`reduced`**: decorative movement goes (slides, scales, staggers, the portion-card flight, the keyboard glide, smooth scrolling); crossfades and short colour/press transitions stay. **`off`**: nothing decorative animates - durations collapse to ~0, fades and transitions too. The 5-screen swipe carousel (`.carousel-slide` and its drag-linked chrome `.carousel-drag-sync`) stays smoothly settled across all modes so direct-manipulation swiping and tab switches never snap abruptly.

**One source of truth, three consumers.** `App.tsx` resolves the preference and publishes the mode via `setMotionMode(mode, document.documentElement)` (`utils/visuals/motionPreference.ts`); `main.tsx` publishes the device default *before* React renders so there is no un-reduced first frame. Consumers:

1. **CSS** keys on `<html data-motion="...">` (never on `@media (prefers-reduced-motion)`): one `:root:is([data-motion='reduced'], [data-motion='off']) :is(<animation classes>)` rule (`animation: none; transform: none`), the modal sheet falling back from slide/scale to `modalFadeIn/Out`, `.keyboard-bottom-inset` transitions off, and for `off` a universal `:where(*:not(.carousel-slide):not(.carousel-drag-sync)), ::before, ::after { animation-duration / transition-duration: 0.01ms !important }` reset (~0 rather than `none`, so `animationend`/`transitionend` still fire; `.animate-spin` / `.animate-spin-fast` and the 5-screen carousel elements `.carousel-slide` / `.carousel-drag-sync` are exempt - a frozen spinner looks hung and a 0ms carousel settle makes swiping snap abruptly). **A new animated class must be added to that `:is(...)` list.**
2. **JS (imperative)** calls `prefersReducedMotion()` / `resolveScrollBehavior('smooth')` from `utils/visuals/motionPreference.ts` (portion-card flight, keyboard glide, theme view-transition, picker `scrollTo`). Before a mode is published it falls back to reading the device flag live, which keeps unit tests that stub `matchMedia` working.
3. **React** uses `useMotionMode()` / `useReducedMotionPreference()` (`hooks/useMotionMode.ts`, `useSyncExternalStore`) - a drop-in for framer-motion's `useReducedMotion()`, which only knows the *device* setting. `App.tsx` also wraps the tree in `<MotionConfig reducedMotion={full ? 'never' : 'always'}>` and sets `MotionGlobalConfig.skipAnimations` for `off`, so framer components that never check anything still obey.

**Rules:** never call `matchMedia('(prefers-reduced-motion...)')` directly or import framer's `useReducedMotion` (both ignore the in-app preference); never write a smooth `scrollTo`/`scrollIntoView` without `resolveScrollBehavior`; keep new Settings rows' `role="group"` + `aria-label` (the theme row and the Animations row both contain an "Auto" button, so the group is what disambiguates them for assistive tech and tests). The preference is validated on load (`mergeWithDefaults`), so corrupt or pre-feature profiles read as `system`.

### Key Theme Functions (`utils/theme.ts`)

| Function | Purpose |
|----------|---------|
| `applyNativeTheme(theme)` | Updates status bar, nav bar, keyboard appearance |
| `resolveTheme(theme)` | Resolves `'auto'` → `'dark'` or `'light'` based on system |
| `getThemeClass(theme)` | Returns CSS class name for `<body>` |

---

## Touch-First Interactive Patterns (Critical)

### Hover Gating ⚠️

**NEVER** use bare `hover:` classes — they cause sticky hover states on touch devices:

```jsx
// ❌ WRONG
className="hover:bg-blue-600"
className="group-hover:text-white"

// ✅ CORRECT — gated to desktop (768px+)
className="md:hover:bg-blue-600"
className="md:group-hover:text-white"
```

### Press Feedback Classes

Defined in `src/index.css` (`@utility` / `@layer components` blocks):

| Class | Effect | Use For |
|-------|--------|---------|
| `press-feedback` | `scale(0.98)` + `brightness(110%)` | Primary action buttons |
| `pressable-card` | `scale(0.99)` | Cards, secondary buttons |
| `pressable-inline` | `scale(0.985)` | Icon buttons |
| `pressable` | `scale(0.985)` | Generic fallback |
| `surface-active` | `brightness(105%)` + `border-blue-400/80` + `shadow-inner` | Tappable surface areas |
| `focus-ring` | Blue outline on `:focus-visible` | **All** interactive elements |

**All buttons get `active:scale-[0.985]` by default** via the base layer reset — the classes above add extra feedback.

### Complete Button Pattern

```jsx
<button className="bg-primary text-primary-foreground md:hover:brightness-110 press-feedback focus-ring">
  Save
</button>

<button className="border border-border md:hover:border-muted/50 pressable-card focus-ring">
  Card
</button>

<button className="rounded-lg p-2 md:hover:bg-surface-highlight/50 pressable-inline focus-ring">
  <Icon size={20} />
</button>
```

---

## Mobile-First Design Rules

- **Viewport:** 360px-390px width target. Prefer `p-4` over `p-6`, `gap-2` over `gap-4`.
- **Font scaling:** 13.5px base on mobile, 17px on desktop (768px+) — set in `index.css` `html` rule.
- **Safe areas:** Use `var(--sat)`, `var(--sab)`, `var(--sal)`, `var(--sar)` for notch/home indicator padding.
- **Scrollbars:** Globally hidden via CSS (`*::-webkit-scrollbar { display: none }`) — scroll behavior preserved.
- **User selection:** Disabled globally (`user-select: none`). Re-enabled on `input`, `textarea`, `select`, `[contenteditable]`.
- **Touch highlight:** Disabled globally (`-webkit-tap-highlight-color: transparent`).
- **Icons:** 20px default size, 32px for section headers. Domain icons come from `constants/appearance/appIcons.ts`, generic controls from Lucide.
  - Pick an app icon by meaning (each export says what it stands for). Lucide `Flame` is only a streak, `Heart` only a favourite, `Scale` only portion units or a balance, and `Cookie` only the snack meal type.
  - Add one with `createAppIcon`: outline paths on the 24px grid, stroke 2, round ends. Its third argument takes solid paths, only for a detail too small to outline (the spark in `AiChatIcon`). It stays a `LucideIcon` with the `lucide` class, so the Density rule applies.
  - `tests/constants/appIcons.test.ts` fails if a fully replaced Lucide icon is imported again.

---

## Measurement Units

Users choose a unit per quantity under **Settings -> Units**. It changes display and input only: **stored data and every calculation stay kg, cm, km, g and kcal** (snapshots, JSON export/import and the AI JSON payload included).

| `userData.unitPreferences` key | Options (default first) | Shown as |
|---|---|---|
| `bodyWeight` | `kg`, `lb`, `st` | 74.5 kg / 164.2 lb / 11 st 10.2 lb (changes, rates and pickers use lb for `st`) |
| `height` | `cm`, `ft` | 168 cm / 5′6″ |
| `distance` | `km`, `mi` | 5.2 km / 3.2 mi |
| `foodWeight` | `g`, `oz` | 170 g / 6 oz; "per 100g" becomes "per oz" |
| `energy` | `kcal`, `kJ` | 2,100 kcal / 8,786 kJ |

- Options, presets (Metric, US, UK: they set the first four, **never energy**) and the per-key normalizer live in `constants/units/units.ts`; the preference is normalized by `mergeWithDefaults` and `handleUserDataChange`.
- **`utils/units/unitFormatter.ts` is the only converter and the only place unit text is written.** `createUnitFormatter(preferences)` returns a frozen `{ bodyWeight, height, distance, stepLength, food, energy }`, WeakMap-cached on the preference object, so replace that object immutably. Components use `useUnits()`; pure builders take a `units` argument (default `METRIC_UNITS`) or read `userData.unitPreferences`. A `useMemo` / `useCallback` that formats lists `units` in its dependencies.
- **Rules:** convert from the unrounded stored value and round last; formatters never clamp; metric output is byte-identical to the pre-units text (including no-space forms like `74.5kg`); **opening a picker and saving changes nothing** (every `fromPicker(picked, original)` returns the original when the picker still shows it); each value converts on its own, so kJ breakdown rows can differ from the total by a few kJ.
- **Never converted:** macros and micros, `g/kg`, `mL/kg/min`, bpm. Generic prose saying "calories" stays; field titles and sort labels read "Energy" in kJ mode (`units.energy.noun`).
- **Formulas:** linear lines (NEAT, steps, sessions, TEF, AT) convert whole; Mifflin, Katch, MET, BMI and FFMI stay in SI and append the converted result. Step math follows the **distance** unit. Charts keep kg geometry and convert labels only.
- **Pickers:** `common/DualWheel.tsx` (two wheels; its `config` from `utils/units/wheelConfigs.ts` must be referentially stable) and `pickers/DualWheelModal.tsx` serve body weight (kg or lb + tenth, stone + half pound), feet + inches, ounce weights and kJ. `EnergyPickerModal` (hundreds + units, 0-20,920 kJ) replaces the stepped energy wheel for kJ food energy; `CaloriesPerHourPickerModal` steps 20 kJ.
- **Wheel opening position:** wheels move to their `value` one frame after opening. Schedule that with `hooks/usePickerAlignment.ts` (`return alignNextFrame(...)` in the effect) and call `alignNow()` first in every row's tap handler; otherwise a very quick tap is overwritten by the opening value (`PickerEarlyTap.spec.tsx`).
- **Outside the UI:** notification bodies follow the units (the schedule signature includes the body, so a change reschedules); the JSON export stays canonical; a barcode product that only declares kJ is converted to kcal (`resolveEnergyKcal`); AI chat appends `[DISPLAY_UNITS]` (`utils/units/aiDisplayUnits.ts`) for kJ / oz users and sends preconverted `displayValues` to the presentation pass, and the server prompts keep the JSON in kcal and grams.
- **Guard:** `tests/utils/unitLiterals.test.ts` fails on a hard-coded unit in `src/components` or `src/utils`. Its allowlist is for SI equations and the few places a unit is fixed by definition; add to it only with such a reason.
- Covered by `tests/utils/units.test.ts` (round trips, carries, preservation, metric parity), `unitPersistence.test.ts`, `unitsEnergyBuilders.test.ts`, `tests/notifications/notificationUnits.test.ts`, and the `Units*.spec.tsx` / `UnitPickers.spec.tsx` / `exportUnits.spec.ts` UI specs.

---

## Invariants & Pitfalls

- **No hardcoded palette utilities:** Never use `bg-slate-*`, `border-slate-*`, `text-blue-400`, etc. Always use semantic tokens or accent tokens. (`text-white` is aliased to `--on-accent` in `@theme inline` inside `src/index.css` for icons/badges on solid accents, not raw white.)
- **Android navigation bar:** `NavigationBar.setNavigationBarColor({ color, darkButtons })` with the solid theme color. The plugin's `'transparent'` also makes the WebView draw under the bar. Android 15+ ignores the color and only takes the button style.
- **Native theming is centralized in `utils/theme.ts`.** Do not add legacy status/navigation bar wrapper modules.
- **Depth comes from the global tokens, not per-card styling:** use the `@theme inline` shadow scale (`shadow-md/lg/xl/2xl`), the `.rounded-2xl.bg-surface` card top-light (`--card-sheen`, which every new theme must define), and the `button.bg-primary|accent-*` sheen/glow rules in `index.css` instead of one-off shadows or gradients; keep the strengths subtle and do not add per-card radial backdrop glows (`.app-backdrop` is the user-selected Spotlight / Gradient / Plain variant).
- **Motion is one resolved mode, not scattered media queries:** read it with `prefersReducedMotion()` / `useReducedMotionPreference()` / `resolveScrollBehavior()` (never `matchMedia('(prefers-reduced-motion)')` or framer's `useReducedMotion`, which only know the device), key CSS on `<html data-motion>` and add any new animated class to the `:root:is([data-motion='reduced'], [data-motion='off'])` list in `index.css`. `full` intentionally overrides a device that asks for reduced motion.
- **Units are a view over metric data:** never store a converted value, never write "kg"/"kcal"/"km"/"oz" by hand (use `useUnits()` or a `units` argument), never `Math.round` before formatting, and keep the open-then-save rule when adding a picker (`fromPicker(picked, original)`). Weights are stored to 2 decimals so lb and st survive a round trip.

## Related Modules

- `src/hooks/useUnits.ts` — Unit formatter for the current preferences (see Measurement Units above)
- `src/utils/formatting/format.ts` — Number formatting (`formatOne`: 1 decimal place)
- `src/utils/formatting/time.ts` — Time/duration helpers (normalize, round, format, split)
- `src/utils/units/goalDescription.ts` — Goal energy change in the user's unit
