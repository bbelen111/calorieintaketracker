import { useMemo, useState } from 'react';
import { getGoalMeta, goals } from '../../../../constants/goals/goals.ts';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { usePhaseData } from '../../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import { keysOf } from '../../../../utils/data/typedObject.ts';
import {
  addDays,
  buildPlan,
  defaultPhaseName,
} from '../../../../utils/phases/phasePlanning.ts';
import {
  countOf,
  formatPhaseDate,
} from '../../../../utils/phases/phasePresentation.ts';
import { resolvePhaseStage } from '../../../../utils/phases/phaseProgress.ts';
import {
  buildPhaseReview,
  canDiscard,
  closePhase,
  nextPhaseStart,
  suggestPacePercent,
} from '../../../../utils/phases/phaseReview.ts';
import { PhaseReviewTable } from '../../common/PhaseReviewTable.tsx';
import { SettingsReveal } from '../fullscreen/SettingsReveal.tsx';
import {
  DANGER_OUTLINE,
  OptionCard,
  PhaseSheet,
  SheetActions,
} from './PhaseSheet.tsx';
import { PhaseRemovalConfirm } from './PhaseRemovalConfirm.tsx';
import type { PhaseSheetState } from './PhaseSheet.tsx';
import type { PhasePlan } from '../../../../types/phasePlan.ts';
import type { GoalKey } from '../../../../types/phases.ts';

interface PhaseReviewModalProps extends PhaseSheetState {
  phase: PhasePlan;
  onPlanNext: () => void;
  onDeleted: () => void;
}

type NextStep = 'queued' | 'maintain' | 'plan' | 'none';

const MAINTAIN_DAYS = 28;

/** Closes a phase: its results, and what comes after. */
export const PhaseReviewModal = ({
  isOpen,
  isClosing,
  onClose,
  phase: livePhase,
  onPlanNext,
  onDeleted,
}: PhaseReviewModalProps) => {
  const units = useUnits();
  const { data, today, tdee, bmr } = usePhaseData();
  const bodyFatEntries = useEnergyMapStore((state) => state.bodyFatEntries);
  const phases = useEnergyMapStore((state) => state.phasePlans);
  const { endPhase, startPhase, removePhase } = useEnergyMapStore.getState();
  // Ending the phase changes it while the sheet is still closing.
  const [phase] = useState(livePhase);

  const review = useMemo(
    () => buildPhaseReview(phase, { ...data, bodyFatEntries }, today),
    [phase, data, bodyFatEntries, today]
  );
  const stage = resolvePhaseStage(phase, data.weightEntries, today);
  const isFinished = stage === 'review' || stage === 'lapsed';
  const [waiting] = useState(
    () =>
      phases.find(
        (entry) => entry.startDate === null && entry.closing === null
      ) ?? null
  );
  const [next, setNext] = useState<NextStep>(
    waiting
      ? 'queued'
      : isFinished && phase.direction !== 'maintain'
        ? 'maintain'
        : 'none'
  );
  const confirmDiscard = useAnimatedModal();
  const [goal, setGoal] = useState<GoalKey>('maintenance');
  if (!review) {
    return null;
  }

  const { direction } = phase;
  const { bodyFat, daysLate } = review;
  const lastDay = formatPhaseDate(review.lastDay, today);
  const timing =
    daysLate === 0
      ? 'on the planned date'
      : `${countOf(Math.abs(daysLate), 'day')} ${daysLate > 0 ? 'after' : 'before'} the planned date`;
  const summary = !isFinished
    ? 'The phase is kept in the Logbook as ended early.'
    : phase.finishBy === 'weight'
      ? `Target reached on ${lastDay}, ${timing}.`
      : `Finished on ${lastDay}.`;
  const nextPercent =
    isFinished && direction !== 'maintain'
      ? suggestPacePercent(
          [closePhase(phase, data, today, 0)],
          direction,
          data,
          today
        )
      : null;
  const lessons = [
    ...(bodyFat
      ? [
          `Body fat went from ${bodyFat.start.toFixed(1)}% to ${bodyFat.end.toFixed(1)}%.`,
        ]
      : []),
    ...(nextPercent !== null
      ? [`Your next ${direction} will suggest ${nextPercent}% as a pace.`]
      : []),
  ].join(' ');

  // Nothing to keep when it ends on the day it began.
  const mustDiscard = !isFinished && phase.startDate === today;
  const offersDiscard = !isFinished && canDiscard(phase, today);

  const discard = () => {
    onClose();
    onDeleted();
    removePhase(phase.id);
  };

  const finish = () => {
    onClose();
    endPhase(phase.id, {
      startNext: next === 'queued',
      nextGoal: next === 'none' ? goal : 'maintenance',
    });
    if (next === 'maintain') {
      const from = nextPhaseStart(closePhase(phase, data, today, 0), today);
      startPhase({
        name: defaultPhaseName('maintain', from),
        direction: 'maintain',
        finishBy: 'date',
        startDate: from,
        revisions: [
          buildPlan({
            direction: 'maintain',
            from,
            weight: review.endWeight,
            pacePercent: 0,
            tdee,
            bmr,
            finish: { by: 'date', endDate: addDays(from, MAINTAIN_DAYS - 1) },
          }).revision,
        ],
      });
    }
    if (next === 'plan') {
      onPlanNext();
    }
  };

  return (
    <PhaseSheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      title={isFinished ? 'Phase complete' : 'End phase'}
      subtitle={phase.name}
    >
      <div>
        <p className="text-2xl font-extrabold tabular-nums text-foreground">
          {units.bodyWeight.format(review.startWeight, { fixed: 1 })}
          <span className="mx-2 text-base font-medium text-muted">to</span>
          {units.bodyWeight.format(review.endWeight, { fixed: 1 })}
        </p>
        <p className="mt-1.5 text-sm text-muted">
          {mustDiscard
            ? 'The phase started today, so there is nothing to keep.'
            : summary}
        </p>
      </div>

      {!mustDiscard && (
        <>
          <PhaseReviewTable review={review} />
          {lessons && (
            <p className="text-sm leading-relaxed text-muted">{lessons}</p>
          )}
        </>
      )}

      <div role="radiogroup" aria-label="Next" className="space-y-2.5">
        <p className="text-sm font-semibold text-foreground">Next</p>
        {waiting && (
          <OptionCard
            title={`Start ${waiting.name}`}
            description="The queued phase, planned again from your current weight"
            selected={next === 'queued'}
            onSelect={() => setNext('queued')}
          />
        )}
        {direction !== 'maintain' && (
          <OptionCard
            title="Maintain for 4 weeks"
            description="New phase at your TDEE"
            selected={next === 'maintain'}
            onSelect={() => setNext('maintain')}
          />
        )}
        <OptionCard
          title="Plan another phase"
          description="Cut, bulk or maintain"
          selected={next === 'plan'}
          onSelect={() => setNext('plan')}
        />
        <OptionCard
          title="No phase"
          description="A goal with no end date"
          selected={next === 'none'}
          onSelect={() => setNext('none')}
        />
        <SettingsReveal open={next === 'none'}>
          <div
            role="radiogroup"
            aria-label="Goal"
            className="flex flex-wrap gap-2 p-1"
          >
            {keysOf(goals).map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={goal === key}
                onClick={() => setGoal(key)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold press-feedback focus-ring ${
                  goal === key
                    ? 'border-accent-blue bg-accent-blue/15 text-accent-blue'
                    : 'border-border text-muted'
                }`}
              >
                {getGoalMeta(key)?.label ?? key}
              </button>
            ))}
          </div>
        </SettingsReveal>
      </div>

      <SheetActions
        secondary={{
          label: isFinished ? 'Not now' : 'Cancel',
          onClick: onClose,
        }}
        primary={
          isFinished
            ? { label: 'Continue', onClick: finish }
            : {
                label: mustDiscard ? 'Discard phase' : 'End phase',
                onClick: mustDiscard ? confirmDiscard.open : finish,
                tone: 'danger',
              }
        }
      />
      {offersDiscard && !mustDiscard && (
        <button
          type="button"
          onClick={confirmDiscard.open}
          className={`w-full px-3 py-3 font-medium ${DANGER_OUTLINE}`}
        >
          Discard instead of keeping it
        </button>
      )}
      {stage === 'review' && (
        <p className="text-xs leading-relaxed text-muted">
          Without a review, this plan runs until{' '}
          {formatPhaseDate(review.runsUntil, today)}, then switches to
          maintenance.
        </p>
      )}
      <PhaseRemovalConfirm
        modal={confirmDiscard}
        phaseName={phase.name}
        action="Discard"
        onConfirm={() => {
          // Without an "ended early" to keep, what comes next still applies.
          if (mustDiscard) {
            finish();
          }
          discard();
        }}
      />
    </PhaseSheet>
  );
};
