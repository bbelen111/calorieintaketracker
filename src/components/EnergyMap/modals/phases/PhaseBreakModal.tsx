import { useMemo, useState } from 'react';
import { usePhaseData } from '../../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  addDays,
  countBreakDays,
  currentRevision,
  daysBetween,
  plannedEnd,
} from '../../../../utils/phases/phasePlanning.ts';
import {
  canTakeBreak,
  countOf,
  expectedEnd,
  formatPace,
  formatPhaseDate,
} from '../../../../utils/phases/phasePresentation.ts';
import { buildPhaseProgress } from '../../../../utils/phases/phaseProgress.ts';
import { addBreak } from '../../../../utils/phases/phaseRecords.ts';
import {
  DateRow,
  FieldGroup,
  FieldRow,
  NumberRow,
  OptionCard,
  PhaseSheet,
  PlanNotices,
  SheetActions,
} from './PhaseSheet.tsx';
import type { PhaseSheetState } from './PhaseSheet.tsx';
import type { PhasePlan } from '../../../../types/phasePlan.ts';

interface PhaseBreakModalProps extends PhaseSheetState {
  phase: PhasePlan;
}

const PRESETS = [
  { days: 3, label: '3 days' },
  { days: 7, label: '1 week' },
  { days: 14, label: '2 weeks' },
] as const;
const MAX_BREAK_DAYS = 28;

export const PhaseBreakModal = ({
  isOpen,
  isClosing,
  onClose,
  phase,
}: PhaseBreakModalProps) => {
  const units = useUnits();
  const { data, today, tdee } = usePhaseData();
  const changePhase = useEnergyMapStore((state) => state.changePhase);
  const [days, setDays] = useState(7);
  const [start, setStart] = useState(today);

  const progress = useMemo(
    () => buildPhaseProgress(phase, data, today),
    [phase, data, today]
  );
  const revision = currentRevision(phase);
  const lastDay = addDays(start, days - 1);
  const resumes = formatPhaseDate(addDays(lastDay, 1), today);
  const day = (value: typeof today) => formatPhaseDate(value, today);
  const isDated = phase.finishBy === 'date';
  const end = isDated ? plannedEnd(phase) : expectedEnd(progress);
  const isMaintain = phase.direction === 'maintain';

  // A dated phase keeps its end, so the same change has to fit in fewer days.
  const daysLeft =
    daysBetween(today, end) - countBreakDays(phase.breaks, today, end) - days;
  const neededPerWeek =
    isDated && revision.targetWeight !== null && daysLeft > 0
      ? ((revision.targetWeight - progress.weight) / daysLeft) * 7
      : null;
  const isFree = Array.from({ length: days }, (_, index) =>
    addDays(start, index)
  ).every((date) => canTakeBreak(phase, date));
  const fits = !isDated || lastDay < end;

  const save = () => {
    changePhase(phase.id, (current, now) =>
      addBreak(current, start, days, now)
    );
    onClose();
  };

  return (
    <PhaseSheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      title="Take a break"
      subtitle="For a diet break, holiday or illness"
    >
      <div role="radiogroup" aria-label="Break length" className="space-y-2.5">
        {PRESETS.map((preset) => (
          <OptionCard
            key={preset.days}
            title={preset.label}
            description={`Resumes ${day(addDays(start, preset.days))}`}
            selected={days === preset.days}
            onSelect={() => setDays(preset.days)}
          />
        ))}
      </div>
      <FieldGroup>
        <NumberRow
          label="Custom length"
          value={days}
          text={countOf(days, 'day')}
          min={1}
          max={MAX_BREAK_DAYS}
          unitLabel="days"
          onChange={setDays}
        />
        <DateRow
          label="Starts"
          value={start}
          text={start === today ? 'Today' : day(start)}
          min={today}
          max={end}
          onChange={setStart}
        />
        {!isMaintain && (
          <FieldRow
            label="Avg target"
            before={units.energy.value(
              Math.round((tdee + revision.dailyDelta) / 10) * 10
            )}
            value={units.energy.format(Math.round(tdee / 10) * 10)}
          />
        )}
        {isDated ? (
          <FieldRow label="End date stays" value={day(end)} />
        ) : (
          <FieldRow
            label={
              progress.forecast.kind === 'finish'
                ? 'Forecast finish'
                : 'Planned finish'
            }
            before={day(end)}
            value={day(addDays(end, days))}
          />
        )}
        {neededPerWeek !== null && (
          <FieldRow
            label="Pace needed after"
            before={formatPace(progress.plannedKgPerWeek, units)}
            value={formatPace(neededPerWeek, units)}
          />
        )}
      </FieldGroup>
      <PlanNotices
        notices={
          !fits
            ? [
                {
                  key: 'end',
                  text: 'The break must end before the phase does.',
                  isError: true,
                },
              ]
            : !isFree
              ? [
                  {
                    key: 'overlap',
                    text: 'Some of these days are already part of a break.',
                    isError: true,
                  },
                ]
              : []
        }
      >
        <p className="text-xs leading-relaxed text-muted">
          You eat at your TDEE during the break. Progress is not judged, and the
          plan resumes by itself on {resumes}.
        </p>
      </PlanNotices>
      <SheetActions
        secondary={{ label: 'Cancel', onClick: onClose }}
        primary={{
          label: start === today ? 'Start break' : 'Plan break',
          onClick: save,
          disabled: !fits || !isFree,
        }}
      />
    </PhaseSheet>
  );
};
