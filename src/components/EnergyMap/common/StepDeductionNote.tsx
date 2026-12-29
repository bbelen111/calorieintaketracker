import { useState } from 'react';
import { CardioIcon } from '../../../constants/appearance/appIcons.ts';
import { CollapsibleSection } from './CollapsibleSection.tsx';
import type { resolveStepDetailsForDay } from '../../../utils/calculations/steps.ts';

type StepDetails = Pick<
  ReturnType<typeof resolveStepDetailsForDay>,
  'deductedSteps' | 'remainingEstimatedSteps' | 'stepOverlapSessions'
>;

interface StepDeductionNoteProps {
  details: StepDetails | null | undefined;
  className?: string;
}

const NoteCard = ({
  details,
  className,
}: {
  details: StepDetails;
  className: string;
}) => {
  const deducted = details.deductedSteps;
  const counted = details.remainingEstimatedSteps;
  const sessions = details.stepOverlapSessions.filter(
    (session) => session.enabled && session.sessionSteps > 0
  );
  const source =
    sessions.length === 1
      ? sessions[0].label
      : `${sessions.length} cardio sessions`;
  const isEstimate = sessions.some(
    (session) => session.stepSource === 'estimate'
  );
  const amount =
    counted > 0
      ? `${isEstimate ? 'About ' : ''}${deducted.toLocaleString()}`
      : 'All';

  return (
    <div
      data-testid="step-deduction-note"
      className={`flex items-start gap-3 rounded-xl border border-accent-red/25 bg-accent-red/10 p-3 ${className}`.trim()}
    >
      <CardioIcon
        size={18}
        className="mt-px shrink-0 text-accent-red"
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground leading-tight tabular-nums">
          {amount} steps from {source}
        </p>
        <p className="mt-1 text-xs text-muted tabular-nums">
          {counted > 0
            ? `Already in your cardio burn, so step burn and distance only count the other ${counted.toLocaleString()}.`
            : 'Already in your cardio burn, so they add no extra step burn or distance on top.'}
        </p>
      </div>
    </div>
  );
};

/**
 * Says why a day's step burn covers fewer steps than its step count: steps
 * taken inside a step-based cardio session are already priced in cardio burn.
 * Takes a `resolveStepDetailsForDay` result.
 *
 * Keep it mounted and pass each day's details: it slides open and shut (the
 * parent card's height follows) and holds the last note while closing. Put
 * outer spacing in `className` so it collapses with the note.
 */
export const StepDeductionNote = ({
  details,
  className = '',
}: StepDeductionNoteProps) => {
  const isOpen = (details?.deductedSteps ?? 0) > 0;
  const [shownDetails, setShownDetails] = useState(isOpen ? details : null);
  if (isOpen && shownDetails !== details) {
    setShownDetails(details);
  }

  return (
    <CollapsibleSection expanded={isOpen}>
      {shownDetails && (
        <NoteCard details={shownDetails} className={className} />
      )}
    </CollapsibleSection>
  );
};
