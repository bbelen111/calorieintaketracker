import { ChartColumnBig, Info, X } from 'lucide-react';

import { useUnits } from '../../../../hooks/useUnits.ts';
import { MIN_STATS_DAYS } from '../../../../utils/calculations/calorieStats.ts';
import { ModalShell } from '../../common/ModalShell.tsx';
import type { ModalBaseProps } from '../../../../types/ui.ts';

interface CalorieStatsInfoModalProps extends ModalBaseProps {
  /** On-target band (kcal). */
  tolerance: number;
}

const BAR_COLORS: {
  label: string;
  swatch: string;
  describe: (tolerance: string) => string;
}[] = [
  {
    label: 'On target',
    swatch: 'bg-accent-green',
    describe: (tolerance) => `within ${tolerance} either side of the target.`,
  },
  {
    label: 'Above target',
    swatch: 'bg-accent-red',
    describe: () => 'over that range.',
  },
  {
    label: 'Below target',
    swatch: 'bg-accent-blue',
    describe: () => 'under that range.',
  },
  {
    label: 'No target',
    swatch: 'bg-muted/60',
    describe: () => 'none was recorded on that day.',
  },
];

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
          <h3 className="text-foreground font-bold text-xl">Calorie Stats</h3>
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

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">Calorie Stats</span> shows
          average intake over 7 days, 30 days or 12 months, compared with your
          targets, and the meals and foods it came from.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <ChartColumnBig size={18} className="text-accent-blue" />
            <span>How averages are calculated</span>
          </div>
          <p className="text-sm">
            Daily averages cover finished days with food logged. Today and days
            without food are excluded.
          </p>
          <div className="p-3 bg-background/50 rounded-sm font-mono text-xs md:text-sm">
            <p className="text-accent-blue">Deviation = intake - target</p>
          </div>
          <p className="text-xs">
            A plus sign means intake was above target. At least {MIN_STATS_DAYS}{' '}
            days are needed before a deviation is shown.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">Targets</p>
          <p>
            <span className="text-foreground font-semibold">Calories:</span>{' '}
            each day is compared with the target recorded on that day.
          </p>
          <p>
            <span className="text-foreground font-semibold">Macros:</span>{' '}
            targets are recorded daily. Days logged before this was added have
            none, so they are compared with your current targets.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 text-sm">
          <p className="font-bold text-accent-blue mb-2">Calorie bar colors</p>
          <ul className="space-y-1.5">
            {BAR_COLORS.map(({ label, swatch, describe }) => (
              <li key={label} className="flex items-baseline gap-2">
                <span
                  aria-hidden="true"
                  className={`h-2.5 w-2.5 shrink-0 rounded-xs ${swatch}`}
                />
                <span>
                  <span className="text-foreground font-semibold">
                    {label}:
                  </span>{' '}
                  {describe(energy.format(tolerance))}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
          <span className="text-foreground font-semibold">Note:</span> Not every
          food has micronutrient data, so actual intake may be higher than
          shown. Micronutrient averages cover the days with data.
        </div>
      </div>

      <div className="mt-6">
        <button
          onClick={onClose}
          type="button"
          className="w-full bg-primary text-primary-foreground px-6 py-3 rounded-xl transition-all press-feedback focus-ring font-medium md:hover:brightness-110"
        >
          Got it
        </button>
      </div>
    </ModalShell>
  );
};
