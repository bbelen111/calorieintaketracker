import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection';
import { OptionalNumberField } from './OptionalNumberField';
import { SegmentedToggle } from './SegmentedToggle';
import { SmoothHeight } from './SmoothHeight';
import {
  getSuspiciousStepCount,
  resolveSessionSteps,
} from '../../../utils/calculations/steps';
import {
  clearManualSteps,
  dropRecordedSteps,
  setManualSteps,
} from '../../../utils/sessions/sessionEdits';
import type {
  CardioTypeCatalog,
  SessionDraft,
} from '../../../types/sessions.ts';
import type { UserDataInput } from '../../../types/userData.ts';

interface StepCountPromptProps {
  count: NonNullable<ReturnType<typeof getSuspiciousStepCount>>;
  onUseEstimate: () => void;
  onEnterManually: () => void;
}

interface StepSourceProps {
  session: SessionDraft;
  onChange: (session: SessionDraft) => void;
  cardioTypes?: CardioTypeCatalog;
  userData: UserDataInput;
}

interface SessionStepsCardProps extends StepSourceProps {
  allowManual: boolean;
}

const MODE_OPTIONS = [
  { id: 'auto', label: 'Auto' },
  { id: 'manual', label: 'Manual' },
];

const PROMPT_BUTTON_CLASS =
  'flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-foreground press-feedback focus-ring';

const formatSteps = (steps: number) =>
  `${steps.toLocaleString()} ${steps === 1 ? 'step' : 'steps'}`;

/** Asks about an imported count that looks like an unfinished sync. */
const StepCountPrompt = ({
  count,
  onUseEstimate,
  onEnterManually,
}: StepCountPromptProps) => (
  <div role="status" className="rounded-lg border border-accent-amber/60 p-3">
    <p className="flex items-start gap-2 text-xs text-foreground">
      <AlertTriangle
        size={14}
        aria-hidden="true"
        className="mt-0.5 shrink-0 text-accent-amber"
      />
      <span>
        {formatSteps(count.recordedSteps)} found in this window, but about{' '}
        {count.estimatedSteps.toLocaleString()} would be usual. Your steps may
        not have finished syncing.
      </span>
    </p>
    <div className="mt-3 flex gap-2">
      <button
        type="button"
        onClick={onUseEstimate}
        className={PROMPT_BUTTON_CLASS}
      >
        Use estimate
      </button>
      <button
        type="button"
        onClick={onEnterManually}
        className={PROMPT_BUTTON_CLASS}
      >
        Enter manually
      </button>
    </div>
  </div>
);

const StepSource = ({
  session,
  onChange,
  cardioTypes,
  userData,
}: StepSourceProps) => {
  const mode = session.stepOverlapMode === 'manual' ? 'manual' : 'auto';
  const automatic = resolveSessionSteps(
    clearManualSteps(session),
    cardioTypes,
    userData
  );
  const suspicious = getSuspiciousStepCount(session, cardioTypes, userData);

  return (
    <div className="mt-3 space-y-3">
      <SegmentedToggle
        ariaLabel="Session steps"
        options={MODE_OPTIONS}
        value={mode}
        onChange={(next) =>
          next !== mode &&
          onChange(
            next === 'manual'
              ? setManualSteps(session, automatic.steps)
              : clearManualSteps(session)
          )
        }
      />
      <SmoothHeight swapKey={mode}>
        {mode === 'manual' ? (
          <OptionalNumberField
            label="Steps in this session"
            unit="steps"
            max={200000}
            value={session.manualSteps}
            onChange={(steps) => onChange(setManualSteps(session, steps))}
            placeholder={String(automatic.steps)}
            hint="Leave empty to use the automatic count."
          />
        ) : suspicious ? (
          <StepCountPrompt
            count={suspicious}
            onUseEstimate={() => onChange(dropRecordedSteps(session))}
            onEnterManually={() => onChange(setManualSteps(session, null))}
          />
        ) : (
          <p className="text-xs text-muted">
            {automatic.source === 'recorded'
              ? `${formatSteps(automatic.steps)} recorded during this workout.`
              : `About ${formatSteps(automatic.steps)}, estimated from time and effort.`}
          </p>
        )}
      </SmoothHeight>
    </div>
  );
};

/**
 * Whether, and how many of, this session's steps come out of the daily step
 * total. `allowManual` is off for favourites: a count belongs to one workout.
 */
export const SessionStepsCard = ({
  session,
  onChange,
  cardioTypes,
  userData,
  allowManual,
}: SessionStepsCardProps) => {
  const enabled = session.stepOverlapEnabled ?? true;

  return (
    <div className="rounded-lg border border-border bg-surface-highlight/40 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            Avoid step double count
          </p>
          <p className="text-xs text-muted mt-1">
            Take this session&apos;s steps out of your daily steps before step
            calories are calculated.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={() => onChange({ ...session, stepOverlapEnabled: !enabled })}
          aria-label="Toggle avoid step double count"
          className="inline-flex items-center rounded-full focus-ring pressable-inline"
        >
          <span
            className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-all ${
              enabled
                ? 'bg-accent-green border-accent-green/70'
                : 'bg-surface-highlight border-border'
            }`}
          >
            <span
              className={`h-4 w-4 rounded-full bg-primary-foreground shadow-xs transition-transform duration-200 ${enabled ? 'translate-x-6' : 'translate-x-1'}`}
            />
          </span>
        </button>
      </div>
      {allowManual && (
        <CollapsibleSection expanded={enabled}>
          <StepSource
            session={session}
            onChange={onChange}
            cardioTypes={cardioTypes}
            userData={userData}
          />
        </CollapsibleSection>
      )}
    </div>
  );
};
