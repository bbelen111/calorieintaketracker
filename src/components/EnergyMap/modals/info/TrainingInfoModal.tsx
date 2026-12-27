import React from 'react';
import { Info, X } from 'lucide-react';
import {
  BODY_REGIONS,
  RPE_MAX,
  RPE_MIN,
  TRAINING_INTENSITY_MULTIPLIERS,
  TRAINING_REFERENCE_WEIGHT_KG,
  getRpeMultiplier,
} from '../../../../constants/activity/trainingEffort';
import { useUnits } from '../../../../hooks/useUnits';
import { ModalShell } from '../../common/ModalShell';
import type { ModalBaseProps } from '../../../../types/ui.ts';

const formatMultiplier = (value: number) => `${value.toFixed(2)}×`;

export const TrainingInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => {
  const { bodyWeight, energy } = useUnits();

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
            Training Sessions
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close training info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">Training sessions</span>{' '}
          track structured strength and resistance workouts such as lifting,
          hypertrophy, calisthenics, or circuit training. Logging a session also
          switches that day&apos;s NEAT baseline to your Training Day preset.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <Info size={18} className="text-accent-blue" />
            <span>How burn is calculated</span>
          </div>
          <p className="text-sm">
            Each training type has a base rate in {energy.unit}/hr (from the
            built-in library or your own custom types) for a{' '}
            {bodyWeight.format(TRAINING_REFERENCE_WEIGHT_KG)} person. It is
            scaled to your body size (lean mass when body-fat tracking is on),
            effort, and duration:
          </p>
          <div className="p-3 bg-background/50 rounded-sm font-mono text-xs md:text-sm">
            <p className="text-accent-blue">
              Burn = base {energy.unit}/hr × body size × effort × hours
            </p>
          </div>
          <p className="text-xs">
            This is the burn on top of your resting metabolism, which your BMR
            already covers for the whole day.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">Intensity multipliers</p>
          <div className="space-y-1">
            <p>
              <span className="text-foreground font-semibold">Light</span> (
              {formatMultiplier(TRAINING_INTENSITY_MULTIPLIERS.light)}): longer
              rest periods, technique work, or lower effort.
            </p>
            <p>
              <span className="text-foreground font-semibold">Moderate</span> (
              {formatMultiplier(TRAINING_INTENSITY_MULTIPLIERS.moderate)}):
              standard working sets at your usual pace.
            </p>
            <p>
              <span className="text-foreground font-semibold">Vigorous</span> (
              {formatMultiplier(TRAINING_INTENSITY_MULTIPLIERS.vigorous)}): high
              density, shorter rests, or hard all-out sets.
            </p>
          </div>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">RPE &amp; body region</p>
          <p>
            <span className="text-foreground font-semibold">RPE</span> rates how
            hard the session felt from {RPE_MIN} to {RPE_MAX}. It replaces the
            three intensity levels with a finer scale, from{' '}
            {formatMultiplier(getRpeMultiplier(RPE_MIN))} to{' '}
            {formatMultiplier(getRpeMultiplier(RPE_MAX))}.
          </p>
          <p>
            <span className="text-foreground font-semibold">Body region</span>{' '}
            adjusts for how much muscle was working:{' '}
            {BODY_REGIONS.map(
              ({ label, multiplier }) =>
                `${label} ${formatMultiplier(multiplier)}`
            ).join(', ')}
            .
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">
            Heart rate &amp; post-workout burn
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Heart-rate effort:
            </span>{' '}
            when heart-rate tracking is on, logging an average heart rate
            (typed, imported from your watch, or recorded live) sets a smooth
            effort multiplier from 0.65× to 1.35× on top of your training
            type&apos;s {energy.unit}/hr rate. Straining spikes heart rate
            without matching aerobic burn, so lifting is not priced from heart
            rate directly.
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Start time &amp; EPOC:
            </span>{' '}
            start time and duration place post-exercise afterburn (EPOC)
            accurately across midnight when EPOC is enabled in Settings.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
          <span className="text-foreground font-semibold">Note:</span>{' '}
          Resistance training burns fewer calories during the session than
          steady-state cardio of the same length — its biggest impact is
          preserving or building lean mass. Create a custom training type if
          none of the presets match your pace.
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
