import React from 'react';
import { Info, X } from 'lucide-react';
import {
  MAX_CUSTOM_TDEE_MODIFIER_PERCENT,
  MIN_CUSTOM_TDEE_MODIFIER_PERCENT,
} from '../../../../utils/calculations/customTdeeModifier';
import { ModalShell } from '../../common/ModalShell';
import type { ModalBaseProps } from '../../../../types/ui.ts';

export const CustomTdeeModifierInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => {
  return (
    <ModalShell
      isOpen={isOpen}
      isClosing={isClosing}
      contentClassName="p-6 max-w-lg w-full"
    >
      <div className="flex items-start justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <Info size={28} className="text-accent-blue" />
          <h3 className="text-foreground font-bold text-xl">
            Custom TDEE Modifier
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close custom TDEE modifier info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">
            Custom TDEE Modifier
          </span>{' '}
          applies a personal percentage adjustment (
          {MIN_CUSTOM_TDEE_MODIFIER_PERCENT}% to +
          {MAX_CUSTOM_TDEE_MODIFIER_PERCENT}%) to your estimated daily
          expenditure when your real-world maintenance runs consistently higher
          or lower than standard equations predict.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <Info size={18} className="text-accent-blue" />
            <span>How it works</span>
          </div>
          <p className="text-sm">
            When enabled, your selected percentage scales your baseline TDEE
            (BMR, NEAT, steps, exercise, EPOC, and Smart TEF combined). For
            example, +10% raises a 2,500-calorie baseline by 250 calories, while
            -3% lowers it by 75 calories.
          </p>
          <p className="text-sm">
            The modifier is applied{' '}
            <span className="text-foreground font-semibold">before</span>{' '}
            Adaptive Thermogenesis, so Smart mode compares your intake against
            your adjusted baseline instead of fighting your modifier.
          </p>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2">
          <p className="font-bold text-accent-blue">
            Today &amp; future days only
          </p>
          <p className="text-sm">
            Changing or toggling the modifier updates today and future days
            only. Past daily snapshots retain whichever modifier was active on
            that date so your historical energy-balance log never shifts
            retroactively.
          </p>
        </div>

        <div className="bg-surface-highlight/50 rounded-lg p-4 text-sm space-y-2">
          <p className="text-foreground font-bold">Practical tips</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>
              Start with small steps (such as -5% to +5%) and evaluate
              multi-week weight trends before adjusting further.
            </li>
            <li>
              Keep it at 0% (or switched off) if standard equations already
              track your maintenance closely.
            </li>
          </ul>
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
