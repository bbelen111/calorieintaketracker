import React from 'react';
import { Info, X } from 'lucide-react';
import {
  STEP_LENGTH_MAX_CM,
  STEP_LENGTH_MIN_CM,
  STEP_PACE_PRESETS,
} from '../../../../constants/activity/stepBurn';
import { useUnits } from '../../../../hooks/useUnits';
import { KG_PER_LB } from '../../../../utils/units/unitFormatter';
import { ModalShell } from '../../common/ModalShell';
import type { ModalBaseProps } from '../../../../types/ui.ts';

export const StepsInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => {
  const { energy, bodyWeight, distance, stepLength } = useUnits();
  const kgPerWeightUnit = bodyWeight.linearUnit === 'kg' ? 1 : KG_PER_LB;
  const formatNetRate = (netKcalPerKgKm: number) => {
    const convertedKcal = netKcalPerKgKm * kgPerWeightUnit * distance.kmPerUnit;
    return `${energy.decimal(convertedKcal, 2)} ${energy.unit}/${bodyWeight.linearUnit}/${distance.unit}`;
  };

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
          <h3 className="text-foreground font-bold text-xl">Step Calories</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close step calories info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">Step calories</span>{' '}
          estimate the{' '}
          <span className="text-foreground font-semibold">net</span> energy you
          burn from walking above resting metabolism (BMR). Because full 24-hour
          BMR is already counted separately, using net cost avoids
          double-counting resting burn during your walk.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <Info size={18} className="text-accent-blue" />
            <span>How it is calculated</span>
          </div>
          <div className="p-3 bg-background/50 rounded-sm font-mono text-xs md:text-sm space-y-1">
            <p className="text-muted">Distance = steps × step length</p>
            <p className="text-accent-blue">
              Burn = distance × weight × net pace rate
            </p>
          </div>
          <p className="text-xs">
            If your health app syncs floors climbed, each flight adds a small
            net vertical-climb burn on top of your flat walking calories.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">Walking paces</p>
          <div className="space-y-1.5">
            {STEP_PACE_PRESETS.map((preset) => (
              <div
                key={preset.id}
                className="flex items-baseline justify-between gap-3"
              >
                <span>
                  <span className="text-foreground font-semibold">
                    {preset.label}
                  </span>{' '}
                  <span className="text-xs">
                    ({distance.formatSpeed(preset.speedKmh)})
                  </span>
                </span>
                <span className="text-foreground font-semibold tabular-nums text-xs md:text-sm">
                  {formatNetRate(preset.netKcalPerKgKm)}
                </span>
              </div>
            ))}
          </div>
          <p className="text-xs pt-2 border-t border-accent-blue/20">
            Faster paces lengthen your step and raise the net energy cost per{' '}
            {distance.unit}. Change your pace anytime in Settings → Activity
            &amp; Steps.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">
            Distance, step length &amp; overlap
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Synced distance:
            </span>{' '}
            used automatically when your health app supplies a walking distance
            that looks realistic for your height and step count.
          </p>
          <p>
            <span className="text-foreground font-semibold">Step length:</span>{' '}
            estimated from your height, gender, and walking pace when no
            distance is synced, or set your own (
            {stepLength.format(STEP_LENGTH_MIN_CM)}–
            {stepLength.format(STEP_LENGTH_MAX_CM)}) in Settings.
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Cardio overlap:
            </span>{' '}
            step-based cardio sessions (running, walking, hiking) deduct their
            estimated steps — and scale synced distance and floors
            proportionally — so you aren&apos;t credited twice.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
          <span className="text-foreground font-semibold">Note:</span> Step
          ranges in the Energy Map model hypothetical days from your pace and
          step length, without borrowing today&apos;s synced distance or floors.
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
