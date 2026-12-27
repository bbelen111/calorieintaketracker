import React from 'react';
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
import type { BodyRegionId, SessionDraft } from '../../../types/sessions.ts';

interface RpeFieldProps {
  session: SessionDraft;
  onChange: (session: SessionDraft) => void;
}

interface BodyRegionChipsProps {
  value: BodyRegionId | null | undefined;
  onChange: (region: BodyRegionId | null) => void;
}

const DEFAULT_RPE = 7.5;

/**
 * Optional RPE under the intensity choice. A rating also sets the matching
 * intensity, which EPOC and the calendar read; picking an intensity directly
 * clears the rating (QuickTrainingModal).
 */
export const RpeField = ({ session, onChange }: RpeFieldProps) => {
  const picker = useAnimatedModal(false);
  const rpe = normalizeRpe(session?.rpe);

  const handleSave = (value: number) => {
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
      <SessionPickerField
        label="RPE (optional)"
        value={rpe == null ? 'Not set' : `RPE ${rpe}`}
        isEmpty={rpe == null}
        onClick={picker.open}
        ariaLabel="Open RPE picker"
        onClear={handleClear}
        clearLabel="Clear RPE"
        hint={`Rating of perceived exertion, ${RPE_MIN}–${RPE_MAX}. Overrides the intensity level.`}
      />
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
export const BodyRegionChips = ({ value, onChange }: BodyRegionChipsProps) => (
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
