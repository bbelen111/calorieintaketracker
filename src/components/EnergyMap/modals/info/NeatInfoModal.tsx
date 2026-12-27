import React from 'react';
import { Info, X } from 'lucide-react';
import {
  ACTIVITY_PRESET_OPTIONS,
  MIN_CUSTOM_ACTIVITY_PERCENT,
} from '../../../../constants/activity/activityPresets';
import { TEF_MULTIPLIER_OFFSET } from '../../../../utils/calculations/calculations';
import { ModalShell } from '../../common/ModalShell';
import type { ModalBaseProps } from '../../../../types/ui.ts';

const formatPercent = (value: number) => `${Math.round(value * 100)}%`;

export const NeatInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => {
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
          <h3 className="text-foreground font-bold text-xl">What is NEAT?</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close NEAT info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">
            NEAT (Non-Exercise Activity Thermogenesis)
          </span>{' '}
          is the energy you burn through everyday movement outside of structured
          workouts and walking — standing, posture, fidgeting, and chores. Steps
          and exercise sessions are counted separately so nothing is
          double-counted.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <Info size={18} className="text-accent-blue" />
            <span>How it is calculated</span>
          </div>
          <p className="text-sm">
            NEAT is scaled directly from your BMR using a percentage multiplier:
          </p>
          <div className="p-3 bg-background/50 rounded-sm font-mono text-xs md:text-sm">
            <p className="text-accent-blue">
              NEAT = BMR × effective NEAT multiplier
            </p>
          </div>
          <p className="text-xs">
            Presets are set separately for{' '}
            <span className="text-foreground font-semibold">Training</span> and{' '}
            <span className="text-foreground font-semibold">Rest</span> days, or
            you can enter a custom value from {MIN_CUSTOM_ACTIVITY_PERCENT}% to
            100%.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-3 text-sm">
          <p className="font-bold text-accent-blue">
            Training vs. Rest day presets
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="space-y-1">
              <p className="text-foreground font-semibold">Rest day</p>
              {ACTIVITY_PRESET_OPTIONS.rest.map((option) => (
                <p key={option.key}>
                  {option.label}:{' '}
                  <span className="text-foreground font-semibold">
                    {formatPercent(option.value)}
                  </span>
                </p>
              ))}
            </div>
            <div className="space-y-1">
              <p className="text-foreground font-semibold">Training day</p>
              {ACTIVITY_PRESET_OPTIONS.training.map((option) => (
                <p key={option.key}>
                  {option.label}:{' '}
                  <span className="text-foreground font-semibold">
                    {formatPercent(option.value)}
                  </span>
                </p>
              ))}
            </div>
          </div>
          <p className="text-xs pt-2 border-t border-accent-blue/20">
            Training-day defaults are slightly lower because most people move
            and fidget less outside the gym after a hard workout.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <p className="font-bold text-accent-blue">
            Daily overrides &amp; Smart TEF
          </p>
          <p>
            <span className="text-foreground font-semibold">
              Today-only override:
            </span>{' '}
            tap NEAT in Today&apos;s Activity Burn on Home to adjust today
            without changing your global presets. If heart-rate tracking sees an
            unusual day outside workouts, it may suggest a preset — it never
            changes NEAT automatically.
          </p>
          <p>
            <span className="text-foreground font-semibold">Smart TEF:</span>{' '}
            when enabled, a baseline {formatPercent(TEF_MULTIPLIER_OFFSET)} is
            subtracted from your selected NEAT multiplier and moved into the
            macro-based Smart TEF line item.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
          <span className="text-foreground font-semibold">Note:</span> NEAT
          varies widely between people and often drops subtly during long cuts.
          If your weight trend drifts from expectations over a few weeks,
          revisit your preset or custom percentage in Settings.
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
