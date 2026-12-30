import { useMemo, useState } from 'react';
import { PHASE_PACES } from '../../../../constants/phases/phasePaces.ts';
import { usePhaseData } from '../../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../../store/useEnergyMapStore.ts';
import {
  addDays,
  buildPlan,
  currentRevision,
  daysBetween,
  defaultPhaseName,
  plannedEnd,
} from '../../../../utils/phases/phasePlanning.ts';
import {
  describePlanProblem,
  describePlanWarning,
  expectedEnd,
  formatPace,
  formatPacePercent,
  formatPhaseDate,
  formatPhaseLength,
  PHASE_DIRECTION_META,
} from '../../../../utils/phases/phasePresentation.ts';
import { buildPhaseProgress } from '../../../../utils/phases/phaseProgress.ts';
import { suggestPacePercent } from '../../../../utils/phases/phaseReview.ts';
import {
  startingWeightOn,
  trendWeightOn,
} from '../../../../utils/phases/phaseTrend.ts';
import { keysOf } from '../../../../utils/data/typedObject.ts';
import { SegmentedToggle } from '../../common/SegmentedToggle.tsx';
import { SmoothHeight } from '../../common/SmoothHeight.tsx';
import {
  DateRow,
  FieldGroup,
  FieldRow,
  NameRow,
  Notice,
  NumberRow,
  OptionCard,
  PhaseSheet,
  PlanFigures,
  ProteinRow,
  SheetActions,
  WeightRow,
} from './PhaseSheet.tsx';
import type { PhaseSheetState } from './PhaseSheet.tsx';
import type {
  PhaseDirection,
  PhaseFinishBy,
} from '../../../../types/phasePlan.ts';
import type { DateKey } from '../../../../types/primitives.ts';

interface PhaseCreateModalProps extends PhaseSheetState {
  onCreated: (phaseId: string) => void;
}

const MAINTAIN_LENGTHS = [14, 28, 56] as const;
/** The first target suggested is ten weeks away at the chosen pace. */
const SUGGESTED_WEEKS = 10;
const MAX_BACKDATE_DAYS = 365;
const MAX_AHEAD_DAYS = 180;
const DEFAULT_PERCENT = { cut: 0.75, bulk: 0.25, maintain: 0 } as const;

const FINISH_OPTIONS = [
  { id: 'weight', label: 'Target weight' },
  { id: 'date', label: 'End date' },
] as const;

const suggestProtein = (direction: PhaseDirection, weight: number) =>
  Math.round((weight * (direction === 'cut' ? 2 : 1.8)) / 5) * 5;

export const PhaseCreateModal = ({
  isOpen,
  isClosing,
  onClose,
  onCreated,
}: PhaseCreateModalProps) => {
  const units = useUnits();
  const { data, today, tdee, bmr } = usePhaseData();
  const phases = useEnergyMapStore((state) => state.phasePlans);
  const profileWeight = useEnergyMapStore((state) => state.userData.weight);
  const startPhase = useEnergyMapStore((state) => state.startPhase);

  const [step, setStep] = useState(1);
  const [direction, setDirection] = useState<PhaseDirection>('cut');
  const [chosenPercent, setChosenPercent] = useState<number | null>(null);
  const [finishBy, setFinishBy] = useState<PhaseFinishBy>('weight');
  const [chosenTarget, setChosenTarget] = useState<number | null>(null);
  const [chosenEnd, setChosenEnd] = useState<DateKey | null>(null);
  const [lengthDays, setLengthDays] = useState<number>(28);
  const [chosenStart, setChosenStart] = useState<DateKey>(today);
  const [chosenProtein, setChosenProtein] = useState<number | null>();
  const [name, setName] = useState('');

  // One phase at a time: with one open, the new one queues behind the last.
  const before = useMemo(() => {
    const open = phases.filter(({ closing }) => closing === null);
    const last = open[open.length - 1];
    if (!last || open.every(({ startDate }) => startDate === null)) {
      return null;
    }
    const isRunning = last.startDate !== null && last.startDate <= today;
    return {
      name: last.name,
      end: isRunning
        ? expectedEnd(buildPhaseProgress(last, data, today))
        : plannedEnd(last),
      weight:
        currentRevision(last).targetWeight ??
        trendWeightOn(last, data.weightEntries, today),
    };
  }, [phases, data, today]);
  const earliestStart = useMemo(() => {
    const limit = addDays(today, -MAX_BACKDATE_DAYS);
    return phases.reduce((date, { closing }) => {
      const next = closing ? addDays(closing.lastDay, 1) : limit;
      return next > date ? next : date;
    }, limit);
  }, [phases, today]);

  const from = before
    ? addDays(before.end, 1)
    : chosenStart < earliestStart
      ? earliestStart
      : chosenStart;
  const weight =
    before?.weight ??
    startingWeightOn(data.weightEntries, from, Number(profileWeight));
  const isMaintain = direction === 'maintain';
  const lastPercent = useMemo(
    () =>
      isMaintain ? null : suggestPacePercent(phases, direction, data, today),
    [phases, direction, isMaintain, data, today]
  );
  const percent = chosenPercent ?? lastPercent ?? DEFAULT_PERCENT[direction];

  const planFor = (
    pacePercent: number,
    finish: Parameters<typeof buildPlan>[0]['finish']
  ) => buildPlan({ direction, from, weight, pacePercent, tdee, bmr, finish });
  const farDate = {
    by: 'date' as const,
    endDate: addDays(from, SUGGESTED_WEEKS * 7),
  };
  const pacePlan = planFor(percent, farDate);
  const target =
    chosenTarget ??
    Math.round((weight + pacePlan.kgPerWeek * SUGGESTED_WEEKS) * 2) / 2;
  const endDate = isMaintain
    ? addDays(from, lengthDays - 1)
    : (chosenEnd ?? farDate.endDate);
  const endsBy = isMaintain ? 'date' : finishBy;
  const plan = planFor(
    percent,
    endsBy === 'date'
      ? { by: 'date', endDate }
      : { by: 'weight', targetWeight: target }
  );
  // Step 2 has no finish yet, so only its own limits count there.
  const shown = step === 2 && !isMaintain ? pacePlan : plan;

  const protein =
    chosenProtein === undefined
      ? suggestProtein(direction, weight)
      : chosenProtein;
  const defaultName = defaultPhaseName(direction, from);
  const { label } = PHASE_DIRECTION_META[direction];
  const planDays = daysBetween(from, plan.endDate) + 1;
  const planTarget = plan.revision.targetWeight;

  const chooseDirection = (next: PhaseDirection) => {
    setDirection(next);
    setChosenPercent(null);
    setChosenTarget(null);
  };

  const save = () => {
    const id = startPhase({
      name: name.trim() || defaultName,
      direction,
      finishBy: endsBy,
      startDate: from,
      revisions: [plan.revision],
      proteinTarget: protein,
    });
    onClose();
    onCreated(id);
  };

  const averageTarget = {
    label: 'Avg target',
    value: units.energy.value(shown.averageTarget),
    detail: `${units.energy.unit}/day`,
  };
  const messages = (
    <>
      {shown.problem && (
        <Notice isError>{describePlanProblem(shown.problem, direction)}</Notice>
      )}
      {!shown.problem &&
        shown.warnings.map((warning) => (
          <Notice key={warning}>
            {describePlanWarning(
              warning,
              direction,
              { averageTarget: shown.averageTarget, bmr },
              units
            )}
          </Notice>
        ))}
    </>
  );

  const renderPace = () => {
    if (isMaintain) {
      return (
        <>
          <div role="radiogroup" aria-label="Length" className="space-y-2.5">
            {MAINTAIN_LENGTHS.map((days) => (
              <OptionCard
                key={days}
                title={formatPhaseLength(days)}
                description={`${before ? 'About ' : ''}until ${formatPhaseDate(addDays(from, days - 1), today)}`}
                selected={lengthDays === days}
                onSelect={() => setLengthDays(days)}
              />
            ))}
          </div>
          <FieldGroup>
            <NumberRow
              label="Custom length"
              value={Math.round(lengthDays / 7)}
              text={formatPhaseLength(lengthDays)}
              min={1}
              max={52}
              unitLabel="weeks"
              onChange={(weeks) => setLengthDays(weeks * 7)}
            />
          </FieldGroup>
        </>
      );
    }
    const { paces, blockedAbovePercent } = PHASE_PACES[direction];
    const isPreset = paces.some((pace) => pace.percent === percent);
    const options = [
      ...(lastPercent !== null &&
      !paces.some((pace) => pace.percent === lastPercent)
        ? [
            {
              label: `Your last ${label.toLowerCase()}`,
              percent: lastPercent,
            },
          ]
        : []),
      ...paces,
    ];
    return (
      <>
        <div role="radiogroup" aria-label="Pace" className="space-y-2.5">
          {options.map((pace) => {
            const { kgPerWeek, revision } = planFor(pace.percent, farDate);
            return (
              <OptionCard
                key={pace.label}
                title={pace.label}
                description={`${pace.percent}% of body weight a week`}
                aside={[
                  units.bodyWeight.formatRate(kgPerWeek),
                  `${units.energy.format(revision.dailyDelta, { signed: true })}/day`,
                ]}
                selected={percent === pace.percent}
                onSelect={() => setChosenPercent(pace.percent)}
              />
            );
          })}
        </div>
        <FieldGroup>
          <NumberRow
            label="Custom pace"
            value={percent}
            text={
              isPreset || percent === lastPercent
                ? 'Choose'
                : `${percent}%, ${units.bodyWeight.formatRate(pacePlan.kgPerWeek)}`
            }
            min={0.05}
            max={blockedAbovePercent}
            step={0.05}
            unitLabel="% a week"
            onChange={setChosenPercent}
          />
        </FieldGroup>
      </>
    );
  };

  const subtitle = [
    `Step ${step} of 3`,
    ...(step > 1 ? [label] : []),
    ...(step > 2 && !isMaintain
      ? [
          formatPacePercent(direction, percent).split(',')[0].toLowerCase() +
            ' pace',
        ]
      : []),
  ].join(' · ');

  return (
    <PhaseSheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      title="New phase"
      subtitle={subtitle}
    >
      <SmoothHeight swapKey={String(step)}>
        <div className="space-y-4">
          {step === 1 && (
            <>
              <div
                role="radiogroup"
                aria-label="Direction"
                className="space-y-2.5"
              >
                {keysOf(PHASE_DIRECTION_META).map((key) => (
                  <OptionCard
                    key={key}
                    title={PHASE_DIRECTION_META[key].label}
                    description={PHASE_DIRECTION_META[key].description}
                    dotClass={PHASE_DIRECTION_META[key].dot}
                    selected={direction === key}
                    onSelect={() => chooseDirection(key)}
                  />
                ))}
              </div>
              {before && (
                <Notice>
                  {before.name} is still open. The new phase starts when it has
                  been reviewed.
                </Notice>
              )}
              <PlanFigures
                figures={[
                  {
                    label: before ? 'Expected start weight' : 'Current weight',
                    value: units.bodyWeight.format(weight, { fixed: 1 }),
                  },
                  { label: 'Avg TDEE', value: units.energy.format(tdee) },
                ]}
              />
            </>
          )}

          {step === 2 && (
            <>
              {renderPace()}
              {messages}
              <PlanFigures
                figures={[
                  averageTarget,
                  isMaintain
                    ? {
                        label: 'Finish',
                        value: formatPhaseDate(plan.endDate, today),
                        detail: formatPhaseLength(planDays),
                      }
                    : { label: 'Finish', value: '—', detail: 'Set in step 3' },
                ]}
              />
            </>
          )}

          {step === 3 && (
            <>
              {!isMaintain && (
                <SegmentedToggle
                  ariaLabel="Finish line"
                  options={FINISH_OPTIONS}
                  value={finishBy}
                  onChange={setFinishBy}
                />
              )}
              <FieldGroup>
                {!isMaintain && finishBy === 'weight' && (
                  <WeightRow
                    label="Target weight"
                    value={target}
                    onChange={setChosenTarget}
                  />
                )}
                {!isMaintain && finishBy === 'date' && (
                  <DateRow
                    label="End date"
                    value={endDate}
                    text={formatPhaseDate(endDate, today)}
                    min={addDays(from, 1)}
                    onChange={setChosenEnd}
                  />
                )}
                {before ? (
                  <FieldRow label="Starts" value={`After ${before.name}`} />
                ) : (
                  <DateRow
                    label="Starts"
                    value={from}
                    text={
                      from === today ? 'Today' : formatPhaseDate(from, today)
                    }
                    min={earliestStart}
                    max={addDays(today, MAX_AHEAD_DAYS)}
                    onChange={setChosenStart}
                  />
                )}
                <ProteinRow value={protein} onChange={setChosenProtein} />
                <NameRow
                  value={name}
                  placeholder={defaultName}
                  onChange={setName}
                />
              </FieldGroup>
              {messages}
              <PlanFigures
                figures={[
                  endsBy === 'date' && planTarget !== null
                    ? {
                        label: 'Expected weight',
                        value: units.bodyWeight.format(planTarget, {
                          fixed: 1,
                        }),
                        detail: `${formatPhaseLength(planDays)} at ${formatPace(plan.kgPerWeek, units)}`,
                      }
                    : {
                        label: before ? 'Finish, estimated' : 'Finish',
                        value: formatPhaseDate(plan.endDate, today),
                        detail: formatPhaseLength(planDays),
                      },
                  averageTarget,
                ]}
              />
            </>
          )}
        </div>
      </SmoothHeight>

      <SheetActions
        secondary={
          step === 1
            ? { label: 'Cancel', onClick: onClose }
            : { label: 'Back', onClick: () => setStep(step - 1) }
        }
        primary={
          step < 3
            ? {
                label: 'Next',
                onClick: () => setStep(step + 1),
                disabled: step === 2 && shown.problem !== null,
              }
            : {
                label: before ? 'Add to queue' : 'Start phase',
                onClick: save,
                disabled: plan.problem !== null,
              }
        }
      />
    </PhaseSheet>
  );
};
