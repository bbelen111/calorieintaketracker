import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { isGoalKey } from './goalDefinitions.ts';
import type { LucideIcon } from 'lucide-react';
import type { GoalKey } from '../../types/phases.ts';

interface GoalAppearance {
  color: string;
  icon: LucideIcon;
  label: string;
  desc: string;
  warning?: string | null;
}

export const goals: Record<GoalKey, GoalAppearance> = {
  aggressive_bulk: {
    color: 'bg-accent-purple',
    icon: TrendingUp,
    label: 'Aggressive Bulk',
    desc: '+500 kcal surplus',
  },
  bulking: {
    color: 'bg-accent-green',
    icon: TrendingUp,
    label: 'Lean Bulk',
    desc: '+300 kcal surplus',
    warning: null,
  },
  maintenance: {
    color: 'bg-accent-blue',
    icon: Minus,
    label: 'Maintenance',
    desc: 'At TDEE',
    warning: null,
  },
  cutting: {
    color: 'bg-accent-yellow',
    icon: TrendingDown,
    label: 'Moderate Cut',
    desc: '-300 kcal deficit',
    warning: null,
  },
  aggressive_cut: {
    color: 'bg-accent-orange',
    icon: TrendingDown,
    label: 'Aggressive Cut',
    desc: '-500 kcal deficit',
  },
};

/** A goal's look, or `null` for a key no goal has (an old or missing one). */
export const getGoalMeta = (
  goalKey: unknown,
  table: Partial<Record<GoalKey, GoalAppearance>> = goals
): GoalAppearance | null =>
  isGoalKey(goalKey) ? (table[goalKey] ?? null) : null;
