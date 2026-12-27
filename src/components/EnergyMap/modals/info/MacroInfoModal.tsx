import React from 'react';
import { Info, Lock, ShieldCheck, X } from 'lucide-react';
import {
  CARB_SOFT_FLOOR_GRAMS,
  FAT_CEILING_PER_KG,
  FAT_FLOOR_PER_KG,
  PROTEIN_CEILING_PER_KG,
  PROTEIN_FLOOR_PER_KG,
} from '../../../../utils/calculations/macroRecommendations';
import { useUnits } from '../../../../hooks/useUnits';
import { KG_PER_LB } from '../../../../utils/units/unitFormatter';
import { ModalShell } from '../../common/ModalShell';
import type { ModalBaseProps } from '../../../../types/ui.ts';

/**
 * Explainer sheet for `MacroPickerModal`, covering safety bounds and how
 * gram pinning behaves across 0-, 1-, and 2-lock modes.
 */
export const MacroInfoModal = ({
  isOpen,
  isClosing,
  onClose,
}: ModalBaseProps) => {
  const { bodyWeight } = useUnits();
  const isMetricWeight = bodyWeight.linearUnit === 'kg';
  const kgPerWeightUnit = isMetricWeight ? 1 : KG_PER_LB;

  const formatRate = (valuePerKg: number) =>
    isMetricWeight
      ? valuePerKg.toFixed(1)
      : (valuePerKg * kgPerWeightUnit).toFixed(2);

  const formatRateRange = (minPerKg: number, maxPerKg: number) =>
    `${formatRate(minPerKg)}–${formatRate(maxPerKg)} g/${bodyWeight.linearUnit}`;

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
          <h3 className="text-foreground font-bold text-xl">Macro Split</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-muted md:hover:text-foreground transition-colors focus-ring"
          aria-label="Close macro split info"
        >
          <X size={20} />
        </button>
      </div>

      <div className="space-y-4 text-muted">
        <p>
          <span className="font-bold text-foreground">Your macro split</span>{' '}
          distributes your daily calorie target across protein, fats, and carbs.
          Pick a preset from the pill at the top, drag inside the triangle, or
          tap any macro card to dial in exact grams.
        </p>

        <div className="bg-surface-highlight/50 rounded-lg p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-foreground font-bold">
            <ShieldCheck size={18} className="text-accent-blue" />
            <span>Safety bounds</span>
          </div>
          <p className="text-xs">
            The triangle stays inside healthy minimums and ceilings for your
            body weight, which is why dragging to a corner stops short of 0% or
            100%:
          </p>
          <div className="space-y-1.5 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-foreground font-semibold">
                Protein{' '}
                <span className="text-xs font-normal text-muted">
                  (or lean mass if tracked)
                </span>
              </span>
              <span className="shrink-0 text-foreground font-semibold tabular-nums text-xs md:text-sm">
                {formatRateRange(PROTEIN_FLOOR_PER_KG, PROTEIN_CEILING_PER_KG)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-foreground font-semibold">Fats</span>
              <span className="shrink-0 text-foreground font-semibold tabular-nums text-xs md:text-sm">
                {formatRateRange(FAT_FLOOR_PER_KG, FAT_CEILING_PER_KG)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-foreground font-semibold">
                Carbs{' '}
                <span className="text-xs font-normal text-muted">
                  (soft floor)
                </span>
              </span>
              <span className="shrink-0 text-foreground font-semibold tabular-nums text-xs md:text-sm">
                ≥ {CARB_SOFT_FLOOR_GRAMS}g
              </span>
            </div>
          </div>
        </div>

        <div className="bg-accent-blue/10 border border-accent-blue/30 rounded-lg p-4 space-y-2 text-sm">
          <div className="flex items-center gap-2 font-bold text-accent-blue">
            <Lock size={16} />
            <span>Pinning grams</span>
          </div>
          <p>
            Because your daily calorie target moves with steps and logged
            workouts, pinning holds a macro&apos;s grams steady while the rest
            adapt:
          </p>
          <p>
            <span className="text-foreground font-semibold">0 pins:</span> drag
            anywhere inside the triangle to balance all three macros by ratio.
          </p>
          <p>
            <span className="text-foreground font-semibold">1 pin:</span> one
            macro stays fixed in grams while the horizontal slider balances the
            remaining two.
          </p>
          <p>
            <span className="text-foreground font-semibold">2 pins:</span> two
            macros stay fixed and the third absorbs daily calorie changes. The
            triangle stays visible as a read-only map.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface-highlight/40 px-3 py-2.5 text-xs">
          <span className="text-foreground font-semibold">Note:</span> Pinned
          macros act as soft anchors. If a very low calorie target cannot hold
          your pinned grams within safety bounds, they relax automatically with
          a notice.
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
