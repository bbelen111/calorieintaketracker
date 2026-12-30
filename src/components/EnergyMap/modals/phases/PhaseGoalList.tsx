import { goals } from '../../../../constants/goals/goals.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { entriesOf } from '../../../../utils/data/typedObject.ts';
import { describeGoal } from '../../../../utils/units/goalDescription.ts';
import type { GoalKey } from '../../../../types/phases.ts';

interface PhaseGoalListProps {
  value: GoalKey;
  onChange: (goal: GoalKey) => void;
}

/** The goal to go on with after a phase: what each one is and does. */
export const PhaseGoalList = ({ value, onChange }: PhaseGoalListProps) => {
  const units = useUnits();
  return (
    <div
      role="radiogroup"
      aria-label="Goal"
      className="space-y-1 rounded-xl bg-surface-highlight/40 p-1.5"
    >
      {entriesOf(goals).map(([key, goal]) => {
        const Icon = goal.icon;
        const isSelected = key === value;
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onChange(key)}
            className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left ring-1 ring-inset transition-colors press-feedback focus-ring ${
              isSelected
                ? 'bg-accent-blue/15 ring-accent-blue/60'
                : 'ring-transparent md:hover:bg-surface-highlight/70'
            }`}
          >
            <Icon
              size={20}
              aria-hidden="true"
              className={`shrink-0 ${goal.color.replace('bg-', 'text-')}`}
            />
            <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
              {goal.label}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-muted">
              {describeGoal(key, goal, units)}
            </span>
          </button>
        );
      })}
    </div>
  );
};
