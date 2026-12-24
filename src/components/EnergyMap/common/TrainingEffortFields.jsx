import React from 'react';
import { X } from 'lucide-react';
import {
  BODY_REGIONS,
  RPE_MAX,
  RPE_MIN,
  RPE_STEP,
  getRpeIntensity,
  normalizeRpe,
} from '../../../constants/activity/trainingEffort';
import { useAnimatedModal } from '../../../hooks/useAnimatedModal';
import { SessionPickerField } from './SessionFormShell';
import { NumericValuePickerModal } from '../modals/pickers/NumericValuePickerModal';

const DEFAULT_RPE = 7.5;

/**
 * Optional RPE under the intensity choice. A rating also sets the matching
 * intensity, which EPOC and the calendar read; picking an intensity directly
 * clears the rating (QuickTrainingModal).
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
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <SessionPickerField
            label="RPE (optional)"
            value={rpe == null ? 'Not set' : `RPE ${rpe}`}
            isEmpty={rpe == null}
            onClick={picker.open}
            ariaLabel="Open RPE picker"
          />
        </div>
        {rpe != null && (
          <button
            type="button"
            onClick={handleClear}
            aria-label="Clear RPE"
            className="self-stretch mt-5 rounded-lg border border-border bg-surface-highlight px-4 text-muted focus-ring pressable-inline md:hover:text-foreground"
          >
            <X size={16} />
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">
        How hard the session felt, from {RPE_MIN} to {RPE_MAX}. It replaces the
        level above.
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
  <div role="group" aria-label="Body region" className="flex flex-wrap gap-2">
    {BODY_REGIONS.map(({ id, label }) => {
      const isActive = id === value;
      return (
        <button
          key={id}
          type="button"
          aria-pressed={isActive}
          onClick={() => onChange(isActive ? null : id)}
          className={`rounded-lg border px-3 py-2 text-sm font-semibold transition-colors press-feedback focus-ring ${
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
);
