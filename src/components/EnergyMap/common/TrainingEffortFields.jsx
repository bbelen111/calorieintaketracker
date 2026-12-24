import React from 'react';
import { ChevronsUpDown, X } from 'lucide-react';
import {
  BODY_REGIONS,
  RPE_MAX,
  RPE_MIN,
  RPE_STEP,
  getRpeIntensity,
  normalizeRpe,
} from '../../../constants/activity/trainingEffort';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal';
import { NumericValuePickerModal } from '../modals/pickers/NumericValuePickerModal';

const DEFAULT_RPE = 7.5;

/**
 * Optional RPE under the intensity choice. A rating also sets the matching
 * intensity, which EPOC and the calendar read; picking an intensity directly
 * clears the rating (TrainingModal).
 */
export const RpeField = ({ session, onChange }) => {
  const picker = useAnimatedModal(false);
  const rpe = normalizeRpe(session?.rpe);

  const handleSave = (value) => {
    onChange({ ...session, rpe: value, intensity: getRpeIntensity(value) });
    picker.requestClose();
  };
  const handleClear = () => {
    const next = { ...session };
    delete next.rpe;
    onChange(next);
  };

  return (
    <div>
      <p className="text-foreground text-sm mb-2">RPE (optional)</p>
      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={picker.open}
          aria-label="Open RPE picker"
          className="min-w-0 flex-1 bg-surface-highlight text-foreground px-4 py-3 rounded-lg border border-border text-left focus-ring md:hover:border-muted/50 flex items-center justify-between gap-3 pressable-inline"
        >
          <span
            className={`font-medium text-base ${rpe == null ? 'text-muted' : ''}`}
          >
            {rpe == null ? 'Not set' : `RPE ${rpe}`}
          </span>
          <ChevronsUpDown size={16} className="text-muted shrink-0" />
        </button>
        {rpe != null && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear RPE"
            className="px-4 rounded-lg border border-border bg-surface-highlight text-muted focus-ring pressable-inline md:hover:text-foreground"
          >
            <X size={16} />
          </button>
        )}
      </div>
      <p className="text-xs text-muted mt-2">
        How hard the session felt, from {RPE_MIN} to {RPE_MAX}. It replaces the
        intensity above.
      </p>
      <NumericValuePickerModal
        isOpen={picker.isOpen}
        isClosing={picker.isClosing}
        title="RPE"
        unitLabel={`${RPE_MIN} = very easy · ${RPE_MAX} = all out`}
        value={rpe ?? DEFAULT_RPE}
        min={RPE_MIN}
        max={RPE_MAX}
        step={RPE_STEP}
        onCancel={picker.requestClose}
        onSave={handleSave}
      />
    </div>
  );
};

/** Single-choice body region; tapping the chosen one clears it. */
export const BodyRegionChips = ({ value, onChange }) => (
  <div>
    <p className="text-foreground text-sm mb-2">Body region (optional)</p>
    <div
      role="group"
      aria-label="Body region"
      className="grid grid-cols-2 gap-2"
    >
      {BODY_REGIONS.map(({ id, label }) => {
        const isActive = id === value;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(isActive ? null : id)}
            className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors press-feedback focus-ring ${
              isActive
                ? 'border-accent-blue bg-accent-blue text-primary-foreground'
                : 'border-border bg-surface-highlight text-foreground md:hover:border-muted/50'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  </div>
);
