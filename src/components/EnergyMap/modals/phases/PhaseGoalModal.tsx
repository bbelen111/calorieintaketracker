import { usePhaseData } from '../../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import {
  currentRevision,
  plannedEnd,
} from '../../../../utils/phases/phasePlanning.ts';
import { formatPhaseDate } from '../../../../utils/phases/phasePresentation.ts';
import { PhaseSheet, SheetActions } from './PhaseSheet.tsx';
import type { PhaseSheetState } from './PhaseSheet.tsx';
import type { PhasePlan } from '../../../../types/phasePlan.ts';

interface PhaseGoalModalProps extends PhaseSheetState {
  phase: PhasePlan;
  onEditPlan: () => void;
  onEndPhase: () => void;
}

/** What tapping the goal shows while a phase sets it. */
export const PhaseGoalModal = ({
  phase,
  onEditPlan,
  onEndPhase,
  ...sheet
}: PhaseGoalModalProps) => {
  const { energy } = useUnits();
  const { today } = usePhaseData();
  const { dailyDelta } = currentRevision(phase);
  const size =
    dailyDelta === 0
      ? 'at your TDEE'
      : `${energy.format(Math.abs(dailyDelta))}/day ${dailyDelta > 0 ? 'above' : 'below'} your TDEE`;
  return (
    <PhaseSheet {...sheet} title="Goal" subtitle={`Set by ${phase.name}`}>
      <p className="text-sm leading-relaxed text-muted">
        This phase keeps your target {size} until{' '}
        {formatPhaseDate(plannedEnd(phase), today)}. Edit its plan to change the
        target, or end it to choose a goal.
      </p>
      <SheetActions
        secondary={{ label: 'End phase', onClick: onEndPhase }}
        primary={{ label: 'Edit plan', onClick: onEditPlan }}
      />
    </PhaseSheet>
  );
};
