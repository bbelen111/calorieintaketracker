const GOAL_BG_TO_COLOR_VAR: Record<string, string> = {
  'bg-accent-purple': '--accent-purple',
  'bg-accent-green': '--accent-green',
  'bg-accent-blue': '--accent-blue',
  'bg-accent-yellow': '--accent-yellow',
  'bg-accent-orange': '--accent-orange',
};

/** The theme variable behind a goal's fill class, for the glow on Home. */
export const resolveGoalColorVar = (goalBgClass: string): string =>
  GOAL_BG_TO_COLOR_VAR[goalBgClass] ?? '--accent-blue';
