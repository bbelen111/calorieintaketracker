import { useMemo, useState } from 'react';
import {
  CHECK_IN_MIN_WEIGH_INS,
  DAYS_PER_CHECK_IN,
} from '../../../../constants/phases/phasePaces.ts';
import { usePhaseData } from '../../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  answerCheckIn,
  buildPhaseCheckIn,
} from '../../../../utils/phases/phaseCheckIn.ts';
import {
  describeCheckIn,
  describePlanWarning,
  describeVerdict,
  expectedEnd,
  formatDateRange,
  formatPhaseDate,
  PHASE_TONE_CLASSES,
} from '../../../../utils/phases/phasePresentation.ts';
import {
  ComparisonTable,
  OptionCard,
  PhaseSheet,
  PlanFigures,
  PlanNotices,
  SheetActions,
} from './PhaseSheet.tsx';
import type { PhaseSheetState } from './PhaseSheet.tsx';
import type {
  PhaseCheckInChoice,
  PhasePlan,
} from '../../../../types/phasePlan.ts';

interface PhaseCheckInModalProps extends PhaseSheetState {
  phase: PhasePlan;
  onEditPlan: () => void;
}

export const PhaseCheckInModal = ({
  isOpen,
  isClosing,
  onClose,
  phase,
  onEditPlan,
}: PhaseCheckInModalProps) => {
  const units = useUnits();
  const { data, today, tdee, bmr } = usePhaseData();
  const changePhase = useEnergyMapStore((state) => state.changePhase);
  const due = useMemo(
    () => buildPhaseCheckIn(phase, data, today, { tdee, bmr }),
    [phase, data, today, tdee, bmr]
  );
  // Answering it removes it, and the sheet still has to close with it on show.
  const [checkIn] = useState(due);
  const [choice, setChoice] = useState<PhaseCheckInChoice>(
    checkIn?.options[0]?.choice ?? 'keep'
  );
  if (!checkIn) {
    return null;
  }

  const { bodyWeight, energy } = units;
  const { progress, week, options } = checkIn;
  const { title, text } = describeCheckIn(phase, checkIn, units);
  const verdict = describeVerdict(phase, progress, today);
  // On plan or too early to judge, the title already says it.
  const isOffPlan = verdict.tone === 'warn' || verdict.tone === 'info';
  const change = (kg: number) => {
    const value = bodyWeight.toNumber(kg) ?? 0;
    return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
  };
  const chosen = options.find((option) => option.choice === choice);

  const answer = (next: PhaseCheckInChoice) => {
    changePhase(phase.id, (current, now) =>
      answerCheckIn(current, checkIn, next, now)
    );
    onClose();
  };

  return (
    <PhaseSheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      title="Check-in"
      subtitle={`Week ${checkIn.weekNumber} · ${formatDateRange(checkIn.weekStart, checkIn.weekEnd)}`}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <h4 className="text-lg font-bold leading-tight text-foreground">
            {title}
          </h4>
          {isOffPlan && (
            <span
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${PHASE_TONE_CLASSES[verdict.tone].pill}`}
            >
              {verdict.label}
            </span>
          )}
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{text}</p>
      </div>

      <ComparisonTable
        rows={[
          {
            label: `Avg intake, ${energy.unit}`,
            actual: energy.value(week.avgIntake),
            plan: energy.value(week.avgTarget),
          },
          {
            label: `Weight, ${bodyWeight.linearUnit}`,
            actual: change(checkIn.weightChange),
            plan: change(checkIn.plannedChange),
          },
          {
            label: 'Days on target',
            actual: String(week.onTargetDays),
            plan: String(DAYS_PER_CHECK_IN),
          },
          {
            label: 'Weigh-ins',
            actual: String(checkIn.weighIns),
            plan: `${CHECK_IN_MIN_WEIGH_INS}+`,
          },
        ]}
      />

      {options.length > 0 ? (
        <>
          <div
            role="radiogroup"
            aria-label="Change of plan"
            className="space-y-2.5"
          >
            {options.map((option) => {
              const isCalories = option.choice === 'calories';
              const lowers = option.averageTarget < checkIn.averageTarget;
              return (
                <OptionCard
                  key={option.choice}
                  title={
                    isCalories
                      ? `${lowers ? 'Lower' : 'Raise'} the target`
                      : 'Move the finish date'
                  }
                  description={
                    isCalories
                      ? `${energy.value(checkIn.averageTarget)} to ${energy.format(option.averageTarget)}/day`
                      : `Target stays at ${energy.format(checkIn.averageTarget)}/day`
                  }
                  aside={[formatPhaseDate(option.endDate, today), 'finish']}
                  selected={choice === option.choice}
                  onSelect={() => setChoice(option.choice)}
                />
              );
            })}
          </div>
          <PlanNotices
            notices={(chosen?.warnings ?? []).map((warning) => ({
              key: warning,
              text: describePlanWarning(
                warning,
                phase.direction,
                { averageTarget: chosen?.averageTarget ?? 0, bmr },
                units
              ),
            }))}
          >
            <SheetActions
              secondary={{
                label: 'Keep the plan',
                onClick: () => answer('keep'),
              }}
              primary={{ label: 'Apply', onClick: () => answer(choice) }}
            />
          </PlanNotices>
        </>
      ) : (
        <>
          <PlanFigures
            figures={[
              {
                label: 'Target',
                value: energy.value(checkIn.averageTarget),
                detail: `${energy.unit}/day`,
              },
              {
                label:
                  progress.forecast.kind === 'finish'
                    ? 'Forecast finish'
                    : 'Planned finish',
                value: formatPhaseDate(expectedEnd(progress), today),
              },
            ]}
          />
          <SheetActions
            secondary={{ label: 'Edit plan', onClick: onEditPlan }}
            primary={{ label: 'Keep going', onClick: () => answer('keep') }}
          />
        </>
      )}
    </PhaseSheet>
  );
};
