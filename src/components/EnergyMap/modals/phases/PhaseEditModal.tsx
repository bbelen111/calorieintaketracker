import { useState } from 'react';
import { PHASE_PACES } from '../../../../constants/phases/phasePaces.ts';
import { useAnimatedModal } from '../../../../hooks/useAnimatedModal.ts';
import { usePhaseData } from '../../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  buildPhaseCheckIn,
  withRevision,
} from '../../../../utils/phases/phaseCheckIn.ts';
import {
  addDays,
  buildPlan,
  currentRevision,
  daysBetween,
  paceForDelta,
  plannedEnd,
  plannedEndOf,
} from '../../../../utils/phases/phasePlanning.ts';
import {
  describePlanProblem,
  describePlanWarning,
  formatPacePercent,
  formatPhaseDate,
  formatPhaseLength,
} from '../../../../utils/phases/phasePresentation.ts';
import { trendWeightOn } from '../../../../utils/phases/phaseTrend.ts';
import { ConfirmActionModal } from '../common/ConfirmActionModal.tsx';
import {
  DateRow,
  FieldGroup,
  NameRow,
  NumberRow,
  PhaseSheet,
  PlanFigures,
  PlanNotices,
  SheetActions,
  WeightRow,
} from './PhaseSheet.tsx';
import type { PhaseSheetState } from './PhaseSheet.tsx';
import type { PhasePlan } from '../../../../types/phasePlan.ts';

interface PhaseEditModalProps extends PhaseSheetState {
  phase: PhasePlan;
  onDeleted: () => void;
}

export const PhaseEditModal = ({
  isOpen,
  isClosing,
  onClose,
  phase,
  onDeleted,
}: PhaseEditModalProps) => {
  const units = useUnits();
  const { data, today, tdee, bmr } = usePhaseData();
  const changePhase = useEnergyMapStore((state) => state.changePhase);
  const removePhase = useEnergyMapStore((state) => state.removePhase);
  const confirmDelete = useAnimatedModal();

  const { direction, finishBy, startDate } = phase;
  const revision = currentRevision(phase);
  const isClosed = phase.closing !== null;
  const hasStarted = startDate !== null && startDate <= today;
  // A running phase is planned again from today; one to come, from its start.
  const weight = hasStarted
    ? trendWeightOn(phase, data.weightEntries, today)
    : revision.weight;
  const oldPercent = paceForDelta(weight, revision.dailyDelta);
  const oldEnd = plannedEnd(phase);

  const [target, setTarget] = useState(revision.targetWeight ?? 0);
  const [endDate, setEndDate] = useState(oldEnd);
  const [percent, setPercent] = useState(oldPercent);
  const [start, setStart] = useState(startDate);
  const [name, setName] = useState(phase.name);

  const from = hasStarted ? today : (start ?? revision.from);
  const movedBy = daysBetween(revision.from, from);
  // Moving the start of a dated phase keeps its length.
  const end =
    !hasStarted && endDate === oldEnd ? addDays(oldEnd, movedBy) : endDate;
  const planChanged =
    !isClosed &&
    (target !== (revision.targetWeight ?? 0) ||
      endDate !== oldEnd ||
      percent !== oldPercent ||
      start !== startDate);
  const plan = buildPlan({
    direction,
    from,
    weight,
    pacePercent: percent,
    tdee,
    bmr,
    finish:
      finishBy === 'date'
        ? { by: 'date', endDate: end }
        : { by: 'weight', targetWeight: target },
  });
  const newEnd = planChanged ? plannedEndOf(phase, plan.revision) : oldEnd;
  const averageTarget = planChanged
    ? plan.averageTarget
    : Math.round((tdee + revision.dailyDelta) / 10) * 10;
  const problem = planChanged ? plan.problem : null;
  const canSave =
    problem === null &&
    (planChanged || (name.trim() !== '' && name.trim() !== phase.name));

  const save = () => {
    changePhase(phase.id, (current, now) => {
      // Changing the plan answers a check-in that was waiting.
      const due = planChanged
        ? buildPhaseCheckIn(current, data, today, { tdee, bmr })
        : null;
      return {
        ...current,
        name: name.trim() || current.name,
        startDate: start,
        revisions: !planChanged
          ? current.revisions
          : hasStarted
            ? withRevision(current.revisions, plan.revision)
            : [plan.revision],
        checkIns: due
          ? [...current.checkIns, { date: due.date, choice: 'keep' }]
          : current.checkIns,
        updatedAt: now,
      };
    });
    onClose();
  };

  return (
    <PhaseSheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      title={isClosed ? 'Edit phase' : 'Edit plan'}
      subtitle={phase.name}
    >
      <FieldGroup>
        {!isClosed && finishBy === 'weight' && (
          <WeightRow
            label="Target weight"
            value={target}
            before={
              target === revision.targetWeight
                ? null
                : units.bodyWeight.format(revision.targetWeight, { fixed: 1 })
            }
            onChange={setTarget}
          />
        )}
        {!isClosed && finishBy === 'date' && (
          <DateRow
            label="End date"
            value={end}
            text={formatPhaseDate(end, today)}
            before={end === oldEnd ? null : formatPhaseDate(oldEnd, today)}
            min={addDays(from, 1)}
            onChange={setEndDate}
          />
        )}
        {!isClosed && direction !== 'maintain' && (
          <NumberRow
            label="Pace"
            value={percent}
            text={formatPacePercent(direction, percent)}
            min={0.05}
            max={PHASE_PACES[direction].blockedAbovePercent}
            step={0.05}
            unitLabel="% a week"
            onChange={(next) =>
              // The wheel rounds; saving it untouched is not a change.
              setPercent(
                Math.abs(next - oldPercent) < 0.025 ? oldPercent : next
              )
            }
          />
        )}
        {!isClosed && !hasStarted && start !== null && (
          <DateRow
            label="Starts"
            value={start}
            text={formatPhaseDate(start, today)}
            min={today}
            onChange={setStart}
          />
        )}
        <NameRow value={name} placeholder={phase.name} onChange={setName} />
      </FieldGroup>

      {!isClosed && (
        <>
          <PlanNotices
            notices={
              problem
                ? [
                    {
                      key: 'problem',
                      text: describePlanProblem(problem, direction),
                      isError: true,
                    },
                  ]
                : planChanged
                  ? plan.warnings.map((warning) => ({
                      key: warning,
                      text: describePlanWarning(
                        warning,
                        direction,
                        { averageTarget: plan.averageTarget, bmr },
                        units
                      ),
                    }))
                  : []
            }
          >
            <PlanFigures
              figures={[
                finishBy === 'date' && plan.revision.targetWeight !== null
                  ? {
                      label: 'Expected weight',
                      value:
                        (planChanged
                          ? plan.revision.targetWeight
                          : revision.targetWeight) ??
                        plan.revision.targetWeight,
                      format: (kg: number) =>
                        units.bodyWeight.format(kg, { fixed: 1 }),
                      detail: `on ${formatPhaseDate(newEnd, today)}`,
                    }
                  : {
                      label: 'Finish',
                      value: formatPhaseDate(newEnd, today),
                      detail:
                        newEnd === oldEnd
                          ? formatPhaseLength(
                              daysBetween(startDate ?? from, newEnd) + 1
                            )
                          : `was ${formatPhaseDate(oldEnd, today)}`,
                    },
                {
                  label: 'Avg target',
                  value: averageTarget,
                  format: (kcal) => units.energy.value(Math.round(kcal)),
                  detail: `${units.energy.unit}/day`,
                },
              ]}
            />
          </PlanNotices>
          {hasStarted && (
            <p className="text-xs text-muted">
              Past days keep the targets they had.
            </p>
          )}
        </>
      )}

      <SheetActions
        secondary={{ label: 'Cancel', onClick: onClose }}
        primary={{ label: 'Save changes', onClick: save, disabled: !canSave }}
      />
      <button
        type="button"
        onClick={confirmDelete.open}
        className="w-full rounded-xl py-2 text-sm font-medium text-accent-red press-feedback focus-ring"
      >
        Delete phase
      </button>
      <ConfirmActionModal
        isOpen={confirmDelete.isOpen}
        isClosing={confirmDelete.isClosing}
        title="Delete phase"
        description={`"${phase.name}" and its check-ins will be removed. Your food, weight and daily records stay.`}
        confirmLabel="Delete"
        onCancel={confirmDelete.requestClose}
        onConfirm={() => {
          confirmDelete.requestClose();
          onClose();
          onDeleted();
          removePhase(phase.id);
        }}
      />
    </PhaseSheet>
  );
};
