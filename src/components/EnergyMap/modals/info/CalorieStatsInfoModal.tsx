import { Info, X } from 'lucide-react';

import { useUnits } from '../../../../hooks/useUnits.ts';
import { MIN_STATS_DAYS } from '../../../../utils/calculations/calorieStats.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import type { ModalBaseProps } from '../../../../types/ui.ts';

interface CalorieStatsInfoModalProps extends ModalBaseProps {
  /** On-target band (kcal). */
  tolerance: number;
}

/** How Calorie Stats counts days, targets and averages. */
export const CalorieStatsInfoModal = ({
  isOpen,
  isClosing,
  onClose,
  tolerance,
}: CalorieStatsInfoModalProps) => {
  const { energy } = useUnits();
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
          <h3 className="text-foreground font-bold text-xl">
            About Calorie Stats
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close calorie stats info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-sm text-muted">
        <div className="space-y-1">
          <p className="font-bold text-foreground">Averages</p>
          <p>
            Daily averages cover finished days with food logged. Today and days
            without food are excluded. At least {MIN_STATS_DAYS} days are needed
            before a deviation is shown.
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-bold text-foreground">Calorie target</p>
          <p>
            Each day is compared with the target recorded on that day. A day is
            on target within {energy.format(tolerance)} either side of it.
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-bold text-foreground">Macro targets</p>
          <p>
            Macro targets are recorded daily. Days logged before this was added
            have none, so they are compared with your current targets.
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-bold text-foreground">Micronutrients</p>
          <p>
            Not every food has micronutrient data, so actual intake may be
            higher than shown. Averages cover the days with data.
          </p>
        </div>
        <div className="space-y-1">
          <p className="font-bold text-foreground">Deviation</p>
          <p>
            The average difference between intake and target. A plus sign means
            intake was above target.
          </p>
        </div>
      </div>
    </ModalShell>
  );
};
