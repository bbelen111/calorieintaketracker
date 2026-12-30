import { memo, useMemo } from 'react';
import { ChevronRight, Plus } from 'lucide-react';
import { PhaseIcon } from '../../../constants/appearance/appIcons.ts';
import { CARD_HINT_KEYS } from '../../../constants/onboarding/cardHints.ts';
import { useCardHint } from '../../../hooks/useCardHint.ts';
import { usePhaseData } from '../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { formatDateLabel } from '../../../utils/measurements/weight.ts';
import { buildPhaseCheckIn } from '../../../utils/phases/phaseCheckIn.ts';
import {
  countOf,
  describeHeadline,
  describePhaseDay,
  describeVerdict,
  expectedEnd,
  formatPace,
  formatPaceNumber,
  formatPhaseDate,
  formatPhaseLength,
  PHASE_TONE_CLASSES,
} from '../../../utils/phases/phasePresentation.ts';
import {
  addDays,
  daysBetween,
  plannedEnd,
} from '../../../utils/phases/phasePlanning.ts';
import { buildPhaseProgress } from '../../../utils/phases/phaseProgress.ts';
import { buildPhaseReview } from '../../../utils/phases/phaseReview.ts';
import { phaseStart } from '../../../utils/phases/phaseTrend.ts';
import { CardHintAnchor, CardHintFooter } from './CardHint.tsx';
import { CardStatMetric, CardStatSplit } from './CardStatSplit.tsx';
import { PhaseForecastChart } from './PhaseForecastChart.tsx';
import { StackedHeadline } from './StackedHeadline.tsx';
import type { PhaseContext } from '../../../hooks/usePhaseData.ts';
import type { PhasePlan } from '../../../types/phasePlan.ts';

interface PhaseCardsProps {
  onCreatePhase?: () => void;
  onOpenPhase: (phaseId: string) => void;
}

const CARD = 'bg-surface rounded-2xl border border-border shadow-lg';
const DOCKED_ROW =
  'flex w-full items-center justify-between gap-2 rounded-xl text-left group pressable-card focus-ring';

const RowChevron = () => (
  <ChevronRight
    size={16}
    aria-hidden="true"
    className="shrink-0 text-muted transition-colors md:group-hover:text-primary"
  />
);

const CurrentPhaseCard = ({
  phase,
  next,
  context,
  onOpenPhase,
}: {
  phase: PhasePlan;
  next: PhasePlan[];
  context: PhaseContext;
  onOpenPhase: (phaseId: string) => void;
}) => {
  const units = useUnits();
  const { data, today, tdee, bmr } = context;
  const progress = useMemo(
    () => buildPhaseProgress(phase, data, today),
    [phase, data, today]
  );
  const checkIn = useMemo(
    () => buildPhaseCheckIn(phase, data, today, { tdee, bmr }),
    [phase, data, today, tdee, bmr]
  );
  const { stage, targetWeight, startWeight, weight, kgPerWeek } = progress;
  const verdict = describeVerdict(phase, progress, today);
  const headline = describeHeadline(phase, progress, today, units);
  const isRunning = stage === 'active' || stage === 'break';
  const end = expectedEnd(progress);
  const daysToGo = Math.max(daysBetween(today, end), 0);
  const isReview = stage === 'review' || stage === 'lapsed';
  // Before the start the detail is the length, which the day line shows.
  const finishDetail =
    headline.detail && stage !== 'scheduled' ? `, ${headline.detail}` : '';
  const change = units.bodyWeight.toNumber(weight - startWeight) ?? 0;

  const { isSeen: hintSeen, markSeen: markHintSeen } = useCardHint(
    CARD_HINT_KEYS.LOGBOOK_PHASE
  );
  const open = () => onOpenPhase(phase.id);
  const handleCardTap = () => {
    markHintSeen();
    open();
  };
  const dayLine = describePhaseDay(progress);
  const paceLine =
    kgPerWeek === null
      ? `planned ${formatPace(progress.plannedKgPerWeek, units)}`
      : `${formatPace(kgPerWeek, units)}, planned ${formatPaceNumber(progress.plannedKgPerWeek, units)}`;

  return (
    <section className={`${CARD} overflow-hidden`} aria-label="Current phase">
      <button
        type="button"
        onClick={handleCardTap}
        aria-label={`${phase.name}, ${dayLine}, ${verdict.label}. Open`}
        className="block w-full p-5 text-left md:p-6 group pressable-card focus-ring"
      >
        <div className="flex items-center gap-3">
          <PhaseIcon className="shrink-0 text-accent-blue" size={30} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold text-foreground">
              {phase.name}
            </h2>
            <p className="truncate text-sm text-muted">{dayLine}</p>
          </div>
          <div className="flex shrink-0 items-center justify-end">
            {isRunning && (
              <StackedHeadline
                testId="phase-days-to-go"
                value={String(daysToGo)}
                lines={[daysToGo === 1 ? 'day' : 'days', 'to go']}
              />
            )}
            <CardHintAnchor
              show={hintSeen}
              hintKey={CARD_HINT_KEYS.LOGBOOK_PHASE}
            />
          </div>
        </div>
        <div className="mt-4">
          <PhaseForecastChart
            phase={phase}
            data={data}
            progress={progress}
            today={today}
            size="card"
          />
        </div>
        <CardStatSplit
          className="mt-4"
          left={
            <CardStatMetric
              isText
              value={verdict.label}
              label={
                phase.direction === 'maintain'
                  ? `Ends ${formatPhaseDate(end, today)}`
                  : `${headline.label.replace('Forecast finish', 'Finish')} ${headline.value}${finishDetail}`
              }
              valueClass={
                verdict.tone === 'neutral'
                  ? 'text-foreground'
                  : PHASE_TONE_CLASSES[verdict.tone].text
              }
            />
          }
          right={
            targetWeight === null ? (
              <CardStatMetric
                value={
                  units.bodyWeight.formatDelta(weight - startWeight) || '0'
                }
                label="from the start"
              />
            ) : (
              <CardStatMetric
                value={`${change > 0 ? '+' : ''}${change.toFixed(1)}`}
                unit={`of ${units.bodyWeight.formatAmount(targetWeight - startWeight)}`}
                label={paceLine}
              />
            )
          }
        />
        <CardHintFooter
          show={!hintSeen}
          hintKey={CARD_HINT_KEYS.LOGBOOK_PHASE}
          className="flex items-center justify-between pt-3"
        >
          <span className="text-xs text-accent-blue/80">Tap to open phase</span>
          <RowChevron />
        </CardHintFooter>
      </button>

      {(checkIn || isReview) && (
        <div className="border-t border-border/50 px-5 py-4 md:px-6">
          <button type="button" onClick={open} className={DOCKED_ROW}>
            <span className="text-xs font-semibold text-accent-blue">
              {isReview
                ? 'Review ready'
                : `Check-in ready · Week ${checkIn?.weekNumber}`}
            </span>
            <RowChevron />
          </button>
        </div>
      )}
      {next.map((entry) => (
        <div
          key={entry.id}
          className="border-t border-border/50 px-5 py-4 md:px-6"
        >
          <QueuedPhaseRow
            phase={entry}
            detail={
              entry === next[0]
                ? `starts ${formatPhaseDate(addDays(end, 1), today)}`
                : 'queued'
            }
            onOpenPhase={onOpenPhase}
          />
        </div>
      ))}
    </section>
  );
};

const QueuedPhaseRow = ({
  phase,
  detail,
  onOpenPhase,
}: {
  phase: PhasePlan;
  detail: string;
  onOpenPhase: (phaseId: string) => void;
}) => (
  <button
    type="button"
    onClick={() => onOpenPhase(phase.id)}
    className={DOCKED_ROW}
  >
    <span className="min-w-0 truncate text-xs font-semibold text-foreground">
      Next: {phase.name}
      <span className="font-normal text-muted">
        {' · '}
        {formatPhaseLength(
          daysBetween(phaseStart(phase), plannedEnd(phase)) + 1
        )}
        , {detail}
      </span>
    </span>
    <RowChevron />
  </button>
);

const PastPhaseRow = ({
  phase,
  context: { data, today },
  onOpenPhase,
}: {
  phase: PhasePlan;
  context: PhaseContext;
  onOpenPhase: (phaseId: string) => void;
}) => {
  const units = useUnits();
  const review = useMemo(
    () => buildPhaseReview(phase, { ...data, bodyFatEntries: [] }, today),
    [phase, data, today]
  );
  if (!review) {
    return null;
  }
  const { days, change, plannedChange, lengthDays, plannedDays } = review;
  const start = phaseStart(phase);
  const thisYear = review.lastDay.slice(0, 4) === today.slice(0, 4);
  const lastDay = formatDateLabel(review.lastDay, {
    month: 'short',
    day: 'numeric',
    ...(thisYear ? {} : { year: 'numeric' }),
  });
  const endedEarly = phase.closing?.reason === 'endedEarly';
  const weeks = Math.max(lengthDays / 7, 1);
  const plannedNumber =
    plannedChange === null ? null : units.bodyWeight.toNumber(plannedChange);
  const stats = [
    { value: formatPace(change / weeks, units), label: 'pace' },
    {
      value:
        days.loggedDays > 0
          ? `${Math.round((days.onTargetDays / days.loggedDays) * 100)}%`
          : '—',
      label: 'on target',
    },
    {
      value:
        endedEarly && plannedDays > lengthDays
          ? `${countOf(Math.max(Math.round(lengthDays / 7), 1), 'week')} of ${Math.round(plannedDays / 7)}`
          : formatPhaseLength(lengthDays),
      label: 'length',
    },
  ];

  return (
    <button
      type="button"
      onClick={() => onOpenPhase(phase.id)}
      className="block w-full rounded-xl py-4 text-left pressable-card focus-ring"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-foreground">
            {phase.name}
          </span>
          <span className="mt-0.5 block text-xs text-muted">
            {formatDateLabel(start, { month: 'short', day: 'numeric' })} –{' '}
            {lastDay}
            {endedEarly ? ', ended early' : ''}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-[15px] font-bold tabular-nums text-foreground">
            {units.bodyWeight.formatDelta(change)}
          </span>
          {plannedNumber !== null && (
            <span className="mt-0.5 block text-xs tabular-nums text-muted">
              plan {plannedNumber > 0 ? '+' : ''}
              {plannedNumber.toFixed(1)}
            </span>
          )}
        </span>
      </span>
      <span className="mt-3 grid grid-cols-3">
        {stats.map(({ value, label }, index) => (
          <span
            key={label}
            className={`min-w-0 ${index > 0 ? 'border-l border-border/50 pl-3' : 'pr-3'}`}
          >
            <span className="block truncate text-[13px] font-semibold tabular-nums text-foreground">
              {value}
            </span>
            <span className="mt-0.5 block text-[11px] text-muted">{label}</span>
          </span>
        ))}
      </span>
    </button>
  );
};

/** The Logbook's phases: the one running, those waiting, those past. */
export const PhaseCards = memo(function PhaseCards({
  onCreatePhase,
  onOpenPhase,
}: PhaseCardsProps) {
  const phases = useEnergyMapStore((state) => state.phasePlans);
  const context = usePhaseData();
  const { current, waiting, past } = useMemo(() => {
    const open = phases.filter(({ closing }) => closing === null);
    const dated = open.filter(({ startDate }) => startDate !== null);
    return {
      current: dated[0] ?? null,
      waiting: open.filter((phase) => phase !== dated[0]),
      past: phases
        .filter(({ closing }) => closing !== null)
        .sort((a, b) => phaseStart(b).localeCompare(phaseStart(a))),
    };
  }, [phases]);

  if (phases.length === 0) {
    return (
      <section className={`${CARD} p-6 text-center`}>
        <PhaseIcon className="mx-auto text-muted" size={32} />
        <h2 className="mt-3 text-lg font-bold text-foreground">
          No phases yet
        </h2>
        <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
          A phase sets your calories for a cut, bulk or maintain period, with a
          target weight or an end date, and shows whether you will finish on
          time.
        </p>
        <button
          type="button"
          onClick={onCreatePhase}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground press-feedback focus-ring"
        >
          <Plus size={18} aria-hidden="true" />
          Plan a phase
        </button>
      </section>
    );
  }

  return (
    <>
      {current ? (
        <CurrentPhaseCard
          phase={current}
          next={waiting}
          context={context}
          onOpenPhase={onOpenPhase}
        />
      ) : (
        waiting.length > 0 && (
          <section className={`${CARD} divide-y divide-border/50 px-5 md:px-6`}>
            {waiting.map((phase) => (
              <div key={phase.id} className="py-4">
                <QueuedPhaseRow
                  phase={phase}
                  detail="ready to start"
                  onOpenPhase={onOpenPhase}
                />
              </div>
            ))}
          </section>
        )
      )}
      {past.length > 0 && (
        <section className={`${CARD} px-5 pb-1 pt-5 md:px-6`}>
          <h2 className="text-lg font-bold text-foreground">Past phases</h2>
          <div className="divide-y divide-border/50">
            {past.map((phase) => (
              <PastPhaseRow
                key={phase.id}
                phase={phase}
                context={context}
                onOpenPhase={onOpenPhase}
              />
            ))}
          </div>
        </section>
      )}
    </>
  );
});
