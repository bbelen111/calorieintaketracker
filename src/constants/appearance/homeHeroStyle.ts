// Home hero card appearance preference (Settings -> Appearance -> Home card).
//
// Controls how the colored goal cap meets the card body on Home (and in the
// Settings -> Home & Tips live preview):
//
//   - 'dissolve': solid goal cap with a tight fade into the surface
//   - 'arch': solid goal cap ending in a subtle concave SVG curve
//   - 'wash' (default): strong atmospheric radial glow over the native card surface

export const HOME_HERO_STYLE_OPTIONS = [
  { key: 'dissolve', label: 'Dissolve' },
  { key: 'arch', label: 'Arch' },
  { key: 'wash', label: 'Wash' },
];

export const DEFAULT_HOME_HERO_STYLE_KEY = 'wash';

export const normalizeHomeHeroStyleKey = (value: unknown): string => {
  const key = String(value ?? '')
    .trim()
    .toLowerCase();
  return HOME_HERO_STYLE_OPTIONS.some((option) => option.key === key)
    ? key
    : DEFAULT_HOME_HERO_STYLE_KEY;
};

/**
 * Whether a Home hero style paints directly on `bg-surface` using normal
 * foreground/muted text tokens instead of a solid goal fill with contrast ink.
 */
export const isSurfaceNativeHomeHeroStyle = (value: unknown): boolean =>
  normalizeHomeHeroStyleKey(value) === 'wash';

const GOAL_BG_TO_COLOR_VAR: Record<string, string> = {
  'bg-accent-purple': '--accent-purple',
  'bg-accent-green': '--accent-green',
  'bg-accent-blue': '--accent-blue',
  'bg-accent-yellow': '--accent-yellow',
  'bg-accent-orange': '--accent-orange',
};

const GOAL_BG_TO_INK_VAR: Record<string, string> = {
  'bg-accent-purple': '--on-goal-purple',
  'bg-accent-green': '--on-goal-green',
  'bg-accent-blue': '--on-goal-blue',
  'bg-accent-yellow': '--on-goal-yellow',
  'bg-accent-orange': '--on-goal-orange',
};

/** Resolve CSS custom properties for a goal cap fill and its contrast ink. */
export const resolveGoalCapTokenVars = (goalBgClass: string) => ({
  colorVar: GOAL_BG_TO_COLOR_VAR[goalBgClass] ?? '--accent-blue',
  inkVar: GOAL_BG_TO_INK_VAR[goalBgClass] ?? '--on-accent',
});
