import { createLucideIcon } from 'lucide-react';
import type { IconNode } from 'lucide-react';

/**
 * Energy Map's own icons, for the things the app is about. Generic controls
 * (close, add, chevrons, delete) stay Lucide.
 *
 * - Each icon has one meaning. Pick by what the icon says, not by its shape.
 * - Drawn on Lucide's 24px grid at stroke 2 with round ends, so both sets sit
 *   together. Curves over straight lines, and one small gap where it fits.
 * - Built with `createLucideIcon`, so they are typed `LucideIcon` and carry the
 *   `lucide` class that the Density rule in `src/index.css` relies on.
 * - The `em-` prefix keeps their class names apart from Lucide's own.
 * - Keep this file `.ts`: constants loaded by `node --test` import it.
 */
const createAppIcon = (
  name: string,
  paths: readonly string[],
  solidPaths: readonly string[] = []
) =>
  createLucideIcon(`em-${name}`, [
    ...paths.map((d, index): IconNode[number] => [
      'path',
      { d, key: `${name}-${index}` },
    ]),
    // A detail too small to hold an outline is filled instead.
    ...solidPaths.map((d, index): IconNode[number] => [
      'path',
      {
        d,
        fill: 'currentColor',
        stroke: 'none',
        key: `${name}-solid-${index}`,
      },
    ]),
  ]);

/** The Logbook tab and screen. */
export const LogbookIcon = createAppIcon('logbook', [
  'M9 3h7a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H9',
  'M5 7.5h3.5M5 12h3.5M5 16.5h3.5',
  'M12.5 9.5h2.5M12.5 14h2.5',
]);

/** The Tracker tab and screen: a ring in three parts, one per macro. */
export const TrackerIcon = createAppIcon('tracker', [
  'M15.8 3.85A9 9 0 0 1 20.8 14',
  'M17.4 19.2A9 9 0 0 1 6.6 19.2',
  'M3.2 14A9 9 0 0 1 8.2 3.85',
  'M12 9v6M9 12h6',
]);

/** The Home tab. */
export const HomeIcon = createAppIcon('home', [
  'M3 11.2 10.7 4.6a2 2 0 0 1 2.6 0L21 11.2',
  'M5.5 14v4.5A2.5 2.5 0 0 0 8 21h8a2.5 2.5 0 0 0 2.5-2.5V14',
  'M12 17.5V21',
]);

/** The Activity tab, hub and day sheet. */
export const ActivityIcon = createAppIcon('activity', [
  'M2.5 13c2.2 0 2.8-1.2 3.5-3.6C7 6 7.6 4 9 4c3 0 3 16 6 16 1.5 0 2-2.5 2.8-5 .6-1.9 1.5-3 3.7-3',
]);

/** The Insights tab and insight notifications. */
export const InsightsIcon = createAppIcon('insights', [
  'M4 20.5h16',
  'M6 16v-2.5M12 16V4.5M18 16V9.5',
]);

/** Energy burned. A streak keeps the Lucide flame. */
export const BurnIcon = createAppIcon('burn', [
  'M8.7 20.2A7 7 0 0 1 5 14c0-2.6 1.4-4.2 2.7-5.6.4 1.6 1.2 2.6 2.3 3.1C9.6 8 10.4 5 13 3c.2 3.2 6 5.6 6 11a7 7 0 0 1-3.7 6.2',
  'M12 17.5V21',
]);

/** Steps and step ranges. */
export const StepsIcon = createAppIcon('steps', [
  'M6.5 3c1.9 0 3 1.7 3 4 0 1.8-.6 2.9-.8 4.2a.9.9 0 0 1-.9.8H5.2a.9.9 0 0 1-.9-.8C4.1 9.9 3.5 8.8 3.5 7c0-2.3 1.1-4 3-4z',
  'M4.4 15.6a2.2 2.2 0 0 0 4.2 0',
  'M17.5 6c1.9 0 3 1.7 3 4 0 1.8-.6 2.9-.8 4.2a.9.9 0 0 1-.9.8h-2.6a.9.9 0 0 1-.9-.8c-.2-1.3-.8-2.4-.8-4.2 0-2.3 1.1-4 3-4z',
  'M15.4 18.6a2.2 2.2 0 0 0 4.2 0',
]);

/** Training sessions and training days. */
export const TrainingIcon = createAppIcon('training', [
  'M7.5 5.5a2 2 0 0 1 2 2v9a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2z',
  'M16.5 5.5a2 2 0 0 1 2 2v9a2 2 0 0 1-4 0v-9a2 2 0 0 1 2-2z',
  'M9.5 12h5',
  'M2 10.5v3M22 10.5v3',
]);

/**
 * Cardio sessions: a heart with a beat running into it from the left. A
 * favourite keeps the Lucide heart, and `HeartRateIcon` is split by its beat.
 */
export const CardioIcon = createAppIcon('cardio', [
  'M4 6.2A5 5 0 0 1 12 6.2 5 5 0 0 1 21 9.5c0 3.5-3 6.5-8 11.2a1.5 1.5 0 0 1-2 0L6.8 16.7',
  'M1.8 12h4.7l2-3.3 3 6.3 1.8-3h2.2',
]);

/** NEAT and its per-day override. */
export const NeatIcon = createAppIcon('neat', [
  'M12 2.5a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 1 1 0-4.4z',
  'M6.5 12.5c3.3-2.3 7.7-2.3 11 0',
  'M12 11v4c0 2.5-1 4.5-3 6M12 15c0 2.5 1 4.5 3 6',
]);

/** Thermic effect of food. */
export const TefIcon = createAppIcon('tef', [
  'M4.3 12.5h15.4a.8.8 0 0 1 .8.8 7.7 7.7 0 0 1-7.7 7.2h-1.6a7.7 7.7 0 0 1-7.7-7.2.8.8 0 0 1 .8-.8z',
  'M9 3.5c-1.2 1.7 1.2 2.8 0 4.7M15 3.5c-1.2 1.7 1.2 2.8 0 4.7',
]);

/** Calories eaten, meals and food entries. */
export const CaloriesIcon = createAppIcon('calories', [
  'M4 3v4a3 3 0 0 0 6 0V3',
  'M7 3v2.5M7 14v7',
  'M19 13.5h-2.5a1.5 1.5 0 0 1-1.5-1.5c0-4.5 1-7.5 4-9z',
  'M19 17.8V21',
]);

/** Protein. */
export const ProteinIcon = createAppIcon('protein', [
  'M2.5 12C4.3 8.6 7 7 9.8 7c2.9 0 5.4 2 7.2 5-1.8 3-4.3 5-7.2 5-2.8 0-5.5-1.6-7.3-5z',
  'M21.3 7.5c-1.5 2.8-1.5 6.2 0 9',
  'M7.5 11.3h.01',
]);

/** Carbs. The snack meal type keeps the Lucide cookie. */
export const CarbsIcon = createAppIcon('carbs', [
  'M12 2.5c1.6 1.3 2.3 2.5 2.3 3.7S13.6 8.7 12 10c-1.6-1.3-2.3-2.6-2.3-3.8s.7-2.4 2.3-3.7z',
  'M12 15.5c-1-3-3-4.7-6-5.2M12 15.5c1-3 3-4.7 6-5.2',
  'M12 20.5c-1-3-3-4.7-6-5.2M12 20.5c1-3 3-4.7 6-5.2',
  'M12 14v7.5',
]);

/** Dietary fat. */
export const FatIcon = createAppIcon('fat', [
  'M12 3.2c2.4 3.8 6.5 6.6 6.5 11.2a6.5 6.5 0 0 1-13 0c0-4.6 4.1-7.4 6.5-11.2z',
  'M12 17.2a2.7 2.7 0 0 0 2.7-2.7',
]);

/** Body weight. Portion units keep the Lucide balance. */
export const WeightIcon = createAppIcon('weight', [
  'M8 3.5h8A4.5 4.5 0 0 1 20.5 8v8a4.5 4.5 0 0 1-4.5 4.5H8A4.5 4.5 0 0 1 3.5 16V8A4.5 4.5 0 0 1 8 3.5z',
  'M8 11.5a4 4 0 0 1 8 0z',
]);

/** Body fat. */
export const BodyFatIcon = createAppIcon('body-fat', [
  'M18.5 5.5l-13 13',
  'M6 4h1.5a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  'M16.5 14.5H18a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-1.5a2 2 0 0 1-2-2v-1.5a2 2 0 0 1 2-2z',
]);

/** Heart rate, resting or live. */
export const HeartRateIcon = createAppIcon('heart-rate', [
  'M3 9.5A5 5 0 0 1 12 6.2 5 5 0 0 1 21 9.5',
  'M3 13.5h4c1 0 1.3-3 2.3-3 1.2 0 2 5 3.2 5 1 0 1.2-2 2.3-2H21',
  'M7.5 17.7l3.5 3a1.5 1.5 0 0 0 2 0l3.5-3',
]);

/** The goal and the calorie or step target set for it. */
export const GoalTargetIcon = createAppIcon('goal-target', [
  'M12.5 3.5A8.5 8.5 0 1 0 20.5 11.5',
  'M12 8.5A3.5 3.5 0 1 0 15.5 12',
  'M12 12l8-8',
  'M16.5 4.5v3h3',
]);

/** Phases. */
export const PhaseIcon = createAppIcon('phase', [
  'M5 3v18',
  'M9.5 4.5c3-1.5 5.8 1.2 10.5 0-1.3 3.2-1.3 5.3 0 8.5-4.7 1.2-7.5-1.5-10.5 0z',
]);

/** AI Chat: a speech bubble with one spark in it. */
export const AiChatIcon = createAppIcon(
  'ai-chat',
  ['M12 3a8.5 8.5 0 1 1-3.4 16.3L4 20.5l1.2-4.4A8.5 8.5 0 0 1 12 3z'],
  [
    'M12 6.3c.7 3.5 1.7 4.5 5.2 5.2-3.5.7-4.5 1.7-5.2 5.2-.7-3.5-1.7-4.5-5.2-5.2 3.5-.7 4.5-1.7 5.2-5.2z',
  ]
);
