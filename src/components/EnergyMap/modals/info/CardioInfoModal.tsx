import React from 'react';
import { Info, X } from 'lucide-react';
import { useUnits } from '../../../../hooks/useUnits';
import { ModalShell } from '../../common/ModalShell';
import type { ModalBaseProps } from '../../../../types/ui.ts';

export const CardioInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => {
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
          <h3 className="text-foreground font-bold text-xl">Cardio Sessions</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close cardio info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">Cardio sessions</span>{' '}
          track dedicated aerobic and conditioning workouts like running,
          cycling, swimming, rowing, or brisk walking. Each session is priced by
          the best information you give it: power, distance, heart rate, or
          effort level.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <Info size={18} className="text-accent-blue" />
            <span>How burn is calculated</span>
          </div>
          <p className="text-sm">
            In{' '}
            <span className="text-foreground font-semibold">
              Intensity mode
            </span>
            , each cardio type carries Light, Moderate, and Vigorous MET values
            that scale with your body weight and duration:
          </p>
          <div className="p-3 bg-background/50 rounded-sm font-mono text-xs md:text-sm">
            <p className="text-accent-blue">
              Burn = (MET − 1) × weight × hours
            </p>
          </div>
          <p className="text-xs">
            The 1 taken off is your resting burn, which your BMR already covers.
            Higher MET values reflect harder work, and results display in{' '}
            {energy.unit}. You can also create custom cardio types with your own
            Light, Moderate, and Vigorous MET values.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">Distance and power</p>
          <p>
            Under Optional details, a{' '}
            <span className="text-foreground font-semibold">distance</span> lets
            walks and runs be priced by speed and climb. Add the incline (0 for
            flat) and distance is used even when you have a heart rate.
          </p>
          <p>
            On bikes and rowing machines, measured{' '}
            <span className="text-foreground font-semibold">power</span> comes
            first, because it is the most direct measure of work done.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">Average heart rate mode</p>
          <p>
            When heart-rate tracking is enabled and you log an average heart
            rate (typed, imported from your watch, or recorded live), cardio
            burn is estimated with the{' '}
            <span className="text-foreground font-semibold">Keytel</span>{' '}
            equation using your heart rate, weight, age, and gender, minus your
            resting burn for that time.
          </p>
          <p>
            If a <span className="text-foreground font-semibold">VO2 max</span>{' '}
            is available (from your watch or Settings → Profile &amp; Health),
            Keytel&apos;s fitness-adjusted equation is used automatically for a
            tighter estimate.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">
            Step overlap &amp; post-workout burn
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Avoid step double count:
            </span>{' '}
            for step-based activities (running, walking, hiking, stairs), the
            session&apos;s steps are deducted from your daily step count before
            step calories are calculated. Auto uses the steps recorded with an
            imported workout, or an estimate; Manual uses the count you enter.
            Your full cardio burn is kept intact.
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Start time &amp; EPOC:
            </span>{' '}
            start time and duration allocate post-exercise afterburn (EPOC)
            across day boundaries when EPOC is enabled in Settings.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
          <span className="text-foreground font-semibold">Note:</span> Cardio
          estimates reflect average metabolic cost — terrain, incline, heat, and
          efficiency all shift real-world burn. Watch your multi-week weight
          trend to see how closely they match you.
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
