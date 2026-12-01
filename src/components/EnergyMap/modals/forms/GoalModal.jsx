import React from 'react';
import { Save } from 'lucide-react';
import { ModalShell } from '../../common/ModalShell';
import { goals as baseGoals } from '../../../../constants/goals/goals';
import { useUnits } from '../../../../hooks/useUnits';
import { describeGoal } from '../../../../utils/units/goalDescription';

const GOAL_BORDER_CLASS_BY_BG = {
  'bg-accent-purple': 'border-accent-purple',
  'bg-accent-green': 'border-accent-green',
  'bg-accent-blue': 'border-accent-blue',
  'bg-accent-yellow': 'border-accent-yellow',
  'bg-accent-orange': 'border-accent-orange',
};

export const GoalModal = ({
  isOpen,
  isClosing,
  goals,
  tempSelectedGoal,
  onSelect,
  onCancel,
  onSave,
}) => {
  const resolvedGoals = goals ?? baseGoals;
  const units = useUnits();

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onCancel}
      contentClassName="w-full md:max-w-2xl p-6 md:p-6"
    >
      <h3 className="text-foreground font-bold text-xl md:text-2xl mb-4 md:mb-6">
        Select Goal
      </h3>

      <div className="grid grid-cols-1 gap-3">
        {Object.entries(resolvedGoals).map(([key, goal]) => {
          const Icon = goal.icon;
          const isActive = tempSelectedGoal === key;
          const goalBorderClass =
            GOAL_BORDER_CLASS_BY_BG[goal.color] ?? 'border-primary-foreground';
          return (
            <button
              key={key}
              onClick={() => onSelect(key)}
              className={`p-4 rounded-xl border-2 transition-all active:scale-[0.98] text-left focus-ring pressable ${
                isActive
                  ? `${goal.color} ${goalBorderClass} text-primary-foreground shadow-lg`
                  : 'bg-surface-highlight border-border text-muted md:hover:border-accent-blue'
              }`}
              type="button"
            >
              <div className="flex items-center gap-4">
                <Icon size={32} className="shrink-0" />
                <div className="flex-1">
                  <p className="font-bold text-lg">{goal.label}</p>
                  <p className="text-sm opacity-90 mt-1">
                    {describeGoal(key, goal, units)}
                  </p>
                  {goal.warning && (
                    <p className="text-xs opacity-75 mt-2 line-clamp-2">
                      {goal.warning}
                    </p>
                  )}
                </div>
                {isActive && (
                  <div className="shrink-0 w-6 h-6 rounded-full bg-primary-foreground/20 flex items-center justify-center">
                    <div className="w-3 h-3 rounded-full bg-primary-foreground" />
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex gap-2 md:gap-3 mt-4">
        <button
          onClick={onCancel}
          type="button"
          className="flex-1 bg-surface-highlight active:bg-surface-highlight/80 text-foreground px-4 md:px-6 py-3 md:py-2 rounded-lg transition-all active:scale-95 font-medium focus-ring press-feedback"
        >
          Cancel
        </button>
        <button
          onClick={onSave}
          type="button"
          className="flex-1 bg-primary active:brightness-90 text-primary-foreground px-4 md:px-6 py-3 md:py-2 rounded-lg flex items-center justify-center gap-2 transition-all active:scale-95 font-medium focus-ring press-feedback"
        >
          <Save size={20} />
          <span className="hidden sm:inline">Save &amp;</span> Close
        </button>
      </div>
    </ModalShell>
  );
};
