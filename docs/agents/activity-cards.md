# Workouts and Cardio Cards

The design of the two session cards on the Activity screen, why they look the way they do, and how to extend them. The user chose this design from several rounds of mockups (December 2026). Treat the decisions below as settled: change them only when the user asks.

> **See also:** `docs/agents/screens-and-cards.md` (the Activity screen, card hints), `docs/agents/theme-and-units.md` (tokens, display scale, motion), `docs/agents/imports.md` (where routes come from), `docs/agents/heart-rate.md`.

![Approved mockups](images/activity-cards-mockup.png)

The mockups show sessions with sets, weights and single muscles, which the app does not record yet. The street map behind the route is also mockup only: the app has no map data, so a route is drawn on the plain card.

## Decisions

- **Each card is its own scene.** A big number at the left, one line of facts under it, and a picture that runs off the right side. They must not look like the Steps card with other numbers, or like generic stat tiles.
- **All three cards are as tall as Steps,** at every text size and density. The Activity Calendar card stays full size, and the screen may scroll: the user can reorder the cards.
- **Workouts: the trained muscles light up** on an anatomical figure, cropped to what was trained. The figure follows the profile's gender.
- **Cardio with a recorded route:** the route, with the elevation along the bottom edge.
- **Cardio without a route: a running track.** One lane for each of the last four sessions, newest outermost and brightest. The longest of the four runs the full lap and the others their share of its minutes.
- **Show only what was recorded.** No region set means an unlit figure, and no route means the track. Never invent muscles, streets or a route.
- **Burn and EPOC stay in the Activity bar.** Do not repeat them on the cards.
- **The one-time hint footer stays** (see One-Time Card Hints in `screens-and-cards.md`).

## Where things are

| What                                     | File                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| Card layout, wording of the empty state  | `src/components/EnergyMap/common/ActivitySessionCard.tsx`                           |
| Pictures (`WorkoutScene`, `CardioScene`) | `src/components/EnergyMap/common/ActivityScenes.tsx`                                |
| Subtitle, number and facts               | `src/utils/sessions/sessionCardContent.ts`                                          |
| Which sessions count as latest           | `src/utils/sessions/recentSessions.ts`                                              |
| Route, elevation and track geometry      | `src/utils/visuals/cardioScene.ts`                                                  |
| Region → muscles, crops, brightness      | `src/constants/activity/bodyFigure/scenes.ts`                                       |
| Drawings and their license               | `src/constants/activity/bodyFigure/`                                                |
| Height, halo and entrance styles         | `src/index.css` (`.activity-hero-body`, `.activity-over-scene`, `.activity-scene*`) |

## Rules for changes

- **Height:** everything below the header goes inside one `.activity-hero-body`, which `LiveStepsCard` shares. If the Steps card needs more room, raise that class so all three grow. Only Steps' connect and install prompts may be taller.
- **Facts:** one line, most important first. A fact that does not fit wraps out of sight whole, so put optional ones last.
- **Size:** pictures are drawn in pixels for the 13.5px mobile root and set in `rem` (`toRem`), so they grow with the desktop root.
- **Colours:** tokens only. The lit colour is `accent-blue` for Workouts and `accent-red` for Cardio; everything unlit is `surface-highlight`. Check a light theme and a dark one.
- **Loading:** a drawing is 30-40 KB, so `loadFigure.ts` imports only the one shown. Never import a drawing statically. Route details are read from Dexie only when the latest session has `hasDetails`.
- **Motion:** pictures come in once, when first on screen (`useRevealOnce`), because all carousel screens mount together. With reduced or no motion they are simply there. Fades and moves use opacity and transform; the one exception is the line drawing itself (`stroke-dashoffset`), which runs once on a small SVG.

## The body figure

The drawings are from `react-native-body-highlighter` 3.2.0 (MIT, © 2022 ELABBASSI Hicham). Only the path data was copied; the package is not a dependency.

- Keep `LICENSE` beside the drawings. `scripts/licenses/generate-notices.ts` lists it under `VENDORED` and writes it to `THIRD_PARTY_NOTICES.md`.
- There are four views (male and female, front and back). Paths of one part are joined, so a joined path must start with an absolute `M`.
- Head and hair are in the data but never drawn.

## What comes next

The user plans full workout tracking (exercises, sets, reps, weight) and live cardio (GPS, elevation, heart rate). The cards are built to take them:

- **Sets and weight:** the number becomes the weight lifted (`8,090 kg lifted`), with sets and minutes as facts. Format weights with `useUnits()`.
- **Single muscles:** light each muscle by how much it was worked instead of one brightness per region. `FigureScene.muscles` becomes muscle → light.
- **Back view:** pull and glute days use the `torsoBack` and `legsBack` crops, which are already tuned and not used yet.
- **Live workout:** the subtitle becomes a red `Live` with the running time, the facts name the current exercise and set, the muscles in use light up, and `+` becomes pause.
- **Live run:** the same, with the route drawn so far, a marker at the current place, and pace, heart rate and zone as facts.

## Tests

- `tests/constants/bodyFigure.test.ts` fails if a view loses a part, a region lights a muscle its view does not have, or the license notice goes missing.
- `tests/utils/cardioScene.test.ts` and `tests/utils/sessionCardContent.test.ts` cover the geometry and the words.
- `ActivityScreen.spec.tsx` fails if the three cards stop sharing the parts that make them equally tall. `ActivityScenes.spec.tsx` covers the pictures.
