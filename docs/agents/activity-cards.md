# Steps, Workouts and Cardio Cards

The design of the three cards on the Activity screen, why they look the way they do, and how to extend them. The user chose this design from several rounds of mockups (December 2026). Treat the decisions below as settled: change them only when the user asks.

> **See also:** `docs/agents/screens-and-cards.md` (the Activity screen, card hints), `docs/agents/theme-and-units.md` (tokens, display scale, motion), `docs/agents/imports.md` (where routes come from), `docs/agents/heart-rate.md`.

![Approved mockups](images/activity-cards-mockup.png)

The mockups show sessions with sets, weights and single muscles, which the app does not record yet. The street map behind the route is also mockup only: the app has no map data, so a route is drawn on the plain card.

## Decisions

- **Each card is its own scene.** Words at the left, and a picture that runs off the right side. They must not look like one card with different numbers, or like generic stat tiles.
- **All three cards are equally tall,** at every text size and density. The Activity Calendar card stays full size, and the screen may scroll: the user can reorder the cards.
- **Steps: the week as columns** that run off the bottom, today at full strength, green at the goal and blue below it, with the goal as a dashed line. The columns are large on purpose and may pass behind the button: a small chart tucked under it was rejected. The progress bar under the number stays, at the user's request.
- **Workouts and Cardio: what, how long, details,** each smaller than the last. The session's name (or its type) is the biggest text on the card, then the minutes, then one line of facts, distance first. The line under the card's title holds the session's calories and its day. The user asked for this order; a big number with the type in the subtitle was tried first and rejected.
- **Steps: today's count is the big number,** with its progress bar and one line of facts under it.
- **Workouts: the trained muscles light up** on an anatomical figure, cropped to what was trained. The figure follows the profile's gender.
- **Cardio with a recorded route:** the route, with the elevation along the bottom edge.
- **Cardio without a route: a running track.** One lane for each of the last four sessions, newest outermost and brightest. The longest of the four runs the full lap and the others their share of its minutes.
- **Show only what was recorded.** No region set means an unlit figure, and no route means the track. Never invent muscles, streets or a route.
- **The day's burn and the EPOC stay in the Activity bar.** A card shows only its own session's calories, without EPOC, priced by the same functions as the hub.
- **The one-time hint footer stays** (see One-Time Card Hints in `screens-and-cards.md`).

## Where things are

| What                                                   | File                                                                                |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Shared frame: header, body, hint footer                | `src/components/EnergyMap/common/ActivityHeroCard.tsx`                              |
| Steps card                                             | `src/components/EnergyMap/common/ActivityStepsCard.tsx`                             |
| Workouts and Cardio card, empty states                 | `src/components/EnergyMap/common/ActivitySessionCard.tsx`                           |
| Pictures (`StepsScene`, `WorkoutScene`, `CardioScene`) | `src/components/EnergyMap/common/ActivityScenes.tsx`                                |
| Session name, minutes, facts                           | `src/utils/sessions/sessionCardContent.ts`                                          |
| Which sessions count as latest                         | `src/utils/sessions/recentSessions.ts`                                              |
| Route, elevation and track geometry                    | `src/utils/visuals/cardioScene.ts`                                                  |
| Region → muscles, crops, brightness                    | `src/constants/activity/bodyFigure/scenes.ts`                                       |
| Drawings and their license                             | `src/constants/activity/bodyFigure/`                                                |
| Height, halo and entrance styles                       | `src/index.css` (`.activity-hero-body`, `.activity-over-scene`, `.activity-scene*`) |

## Rules for changes

- **Height:** all three use `ActivityHeroCard`, whose `.activity-hero-body` sets the room below the header. If a card needs more, raise `--activity-hero-body` so all three grow. Keep subtitles on one line. Only Steps' connect and install prompts may be taller.
- **Facts:** one line, most important first. A fact that does not fit wraps out of sight whole, so put optional ones last.
- **Size:** pictures are drawn in pixels for the 13.5px mobile root and set in `rem` (`toRem`), so they grow with the desktop root.
- **Halo:** words and the header button may overlap the picture. Both sit in `.activity-over-scene`, which gives them a soft edge in the card's own colour; keep new content inside it.
- **Colours:** tokens only. The lit colour is `accent-green` / `accent-blue` for Steps, `accent-blue` for Workouts and `accent-red` for Cardio; everything unlit is `surface-highlight`. Check a light theme and a dark one.
- **Loading:** a drawing is 30-40 KB, so `loadFigure.ts` imports only the one shown. Never import a drawing statically. Route details are read from Dexie only when the latest session has `hasDetails`.
- **Motion:** pictures come in once per launch, when first on screen (`useRevealOnce` with a `playedKey` per card), because all carousel screens mount together and closing a hub mounts the cards again. With reduced or no motion they are simply there. Each picture moves as **one piece**, 60ms after the one above it (`--scene-turn`): the week of steps and the elevation grow out of the card's floor (`.activity-scene-grows`), the others rise a little past their place and back. Do not let anything grow past full size, as that redraws it mid-swipe, and never start a picture outside the card: it would not count as on screen and never come in. Do not animate its parts (bars, muscles, markers) or `stroke-dashoffset`: that took a layer per part and a redraw on every frame, and the first swipe to Activity flickered on a phone.
- **Pictures fade at the card's top and bottom edge** (`EDGE_FADE`). The fade is on `SceneWindow` and not on the picture, as each crop places the figure differently, and shares the one mask that fades the left side. The steps fade only at the floor (`.activity-steps-week`): they never reach the top. The elevation strip does not fade, as it is too low.

## The body figure

The drawings are from `react-native-body-highlighter` 3.2.0 (MIT, © 2022 ELABBASSI Hicham). Only the path data was copied; the package is not a dependency.

- Keep `LICENSE` beside the drawings. `scripts/licenses/generate-notices.ts` lists it under `VENDORED` and writes it to `THIRD_PARTY_NOTICES.md`.
- There are four views (male and female, front and back). Paths of one part are joined, so a joined path must start with an absolute `M`.
- Head and hair are in the data but never drawn.

## What comes next

The user plans full workout tracking (exercises, sets, reps, weight) and live cardio (GPS, elevation, heart rate). The cards are built to take them:

- **Sets and weight:** the weight lifted (`8,090 kg`) and the sets lead the facts. Format weights with `useUnits()`.
- **Single muscles:** light each muscle by how much it was worked instead of one brightness per region. `FigureScene.muscles` becomes muscle → light.
- **Back view:** pull and glute days use the `torsoBack` and `legsBack` crops, which are already tuned and not used yet.
- **Live workout:** the subtitle becomes a red `Live`, the minutes become the running time, the facts name the current exercise and set, the muscles in use light up, and `+` becomes pause.
- **Live run:** the same, with the route drawn so far, a marker at the current place, and pace, heart rate and zone as facts.

## Tests

- `tests/constants/bodyFigure.test.ts` fails if a view loses a part, a region lights a muscle its view does not have, or the license notice goes missing.
- `tests/utils/cardioScene.test.ts` and `tests/utils/sessionCardContent.test.ts` cover the geometry and the words.
- `ActivityScreen.spec.tsx` fails if the three cards stop sharing the parts that make them equally tall. `ActivityScenes.spec.tsx` covers the pictures.
