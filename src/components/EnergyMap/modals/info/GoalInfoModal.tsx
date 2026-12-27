import React from 'react';
import { Info, X } from 'lucide-react';
import { GOAL_KEYS } from '../../../../constants/goals/goalDefinitions';
import { goals } from '../../../../constants/goals/goals';
import { useUnits } from '../../../../hooks/useUnits';
import { describeGoal } from '../../../../utils/units/goalDescription';
import { getGoalWeeklyTarget } from '../../../../utils/visuals/trackerHelpers';
import { ModalShell } from '../../common/ModalShell';
import type { ModalBaseProps } from '../../../../types/ui.ts';

export const GoalInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => {
  const units = useUnits();

  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      contentClassName="p-6 max-w-lg w-full"
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <Info size={28} className="shrink-0 text-accent-blue" />
          <h3 className="text-foreground font-bold text-xl">Goals</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close goal info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">Your goal</span> sets the
          daily energy offset applied to your TDEE and defines the weekly weight
          and body-fat pace your trends are judged against.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <Info size={18} className="text-accent-blue" />
            <span>How targets are calculated</span>
          </div>
          <div className="p-3 bg-background/50 rounded-sm font-mono text-xs md:text-sm">
            <p className="text-accent-blue">Goal Target = TDEE + goal offset</p>
          </div>
          <p className="text-xs">
            A surplus adds energy above TDEE to support weight gain, a deficit
            subtracts energy below TDEE for fat loss, and Maintenance targets
            TDEE directly.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">
            Goal levels &amp; weekly pace
          </p>
          <div className="space-y-2">
            {GOAL_KEYS.map((key) => {
              const goal = goals[key];
              if (!goal) {
                return null;
              }
              return (
                <div
                  key={key}
                  className="flex items-baseline justify-between gap-3"
                >
                  <div className="min-w-0">
                    <span className="text-foreground font-semibold">
                      {goal.label}
                    </span>
                    <span className="block text-xs">
                      {describeGoal(key, goal, units)}
                    </span>
                  </div>
                  <span className="shrink-0 text-foreground font-semibold tabular-nums text-xs md:text-sm">
                    {getGoalWeeklyTarget(key, 'weight', units)}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="text-xs pt-2 border-t border-accent-blue/20">
            Weight and body-fat trends are judged as on track, slower, or faster
            against your active goal&apos;s expected weekly band.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">
            Phases, lock &amp; adherence
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Active phases:
            </span>{' '}
            starting a phase in Logbook sets your goal automatically and locks
            switching until the phase ends. Target-mode phases calculate a
            custom daily offset to reach your target by the end date and assign
            the matching goal level.
          </p>
          <p>
            <span className="text-foreground font-semibold">
              On-target days:
            </span>{' '}
            the 7-day strip and Daily Ledger count a day as on target when its
            energy balance lands within your On-target range setting (Settings →
            Food &amp; Macros).
          </p>
          <p>
            <span className="text-foreground font-semibold">
              History preserved:
            </span>{' '}
            changing your goal updates today going forward without rewriting
            past daily snapshots.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
          <span className="text-foreground font-semibold">Note:</span> Goal
          history also drives Staged Adaptive Thermogenesis when enabled. Give a
          new goal 2–3 weeks of steady logging before adjusting based on scale
          trends.
        </div>
      </div>

      <div className="mt-6">
        <button
          onClick={onClose}
          type="button"
          className="w-full bg-primary text-primary-foreground px-6 py-3 rounded-lg transition-all press-feedback focus-ring font-medium md:hover:brightness-110"
        >
          Got it
        </button>
      </div>
    </ModalShell>
  );
};
