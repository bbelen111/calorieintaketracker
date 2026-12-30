import { useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ChevronRight, Info, Pencil, Trash2 } from 'lucide-react';
import { useReducedMotionPreference } from '../../../hooks/useMotionMode.ts';
import { usePhaseData } from '../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../hooks/useUnits.ts';
import { useEnergyMapStore } from '../../../store/useEnergyMapStore.ts';
import { MAINTAIN_RANGE_SHARE } from '../../../constants/phases/phasePaces.ts';
import { buildPhaseCheckIn } from '../../../utils/phases/phaseCheckIn.ts';
import {
  addDays,
  currentRevision,
} from '../../../utils/phases/phasePlanning.ts';
import {
  countOf,
  describeAssessment,
  describeHeadline,
  describeNextCheckIn,
  describePhaseDay,
  describeVerdict,
  formatDateRange,
  PHASE_TONE_CLASSES,
} from '../../../utils/phases/phasePresentation.ts';
import {
  buildPhaseDays,
  buildPhaseProgress,
  buildPhaseWeeks,
} from '../../../utils/phases/phaseProgress.ts';
import { endBreak } from '../../../utils/phases/phaseRecords.ts';
import {
  buildPhaseReview,
  startQueuedPhase,
} from '../../../utils/phases/phaseReview.ts';
import { startingWeightOn } from '../../../utils/phases/phaseTrend.ts';
import { averageLoggedProtein } from '../../../utils/phases/phaseProtein.ts';
import { AnimatedNumber } from '../common/AnimatedNumber.tsx';
import { CardStatMetric, CardStatSplit } from '../common/CardStatSplit.tsx';
import { describeWeekTotals, PhaseDayRow } from '../common/PhaseDayRow.tsx';
import { PhaseForecastChart } from '../common/PhaseForecastChart.tsx';
import { PhaseReviewTable } from '../common/PhaseReviewTable.tsx';
import { RefreshText } from '../common/RefreshText.tsx';
import {
  RevealItem,
  SettingsReveal,
} from '../modals/fullscreen/SettingsReveal.tsx';
import type { PhaseSheetName } from '../../../hooks/usePhaseSheets.ts';
import type { ReactNode } from 'react';
import type { PhasePlan } from '../../../types/phasePlan.ts';
import type { DateKey } from '../../../types/primitives.ts';

interface PhaseDetailScreenProps {
  phase: PhasePlan;
  onOpenSheet: (sheet: PhaseSheetName, phaseId: string) => void;
  onOpenDay: (date: DateKey) => void;
  onOpenTracker?: (phaseId: string) => void;
}

const CARD = 'rounded-2xl border border-border bg-surface p-5 shadow-lg md:p-6';
const HEADER_BUTTON =
  'rounded-xl p-2.5 text-muted press-feedback focus-ring md:hover:text-foreground';
const SECONDARY_BUTTON =
  'flex-1 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-foreground press-feedback focus-ring disabled:cursor-not-allowed disabled:text-muted';
const PRIMARY_BUTTON =
  'w-full rounded-xl bg-primary px-4 py-3 font-semibold text-primary-foreground press-feedback focus-ring';

const FactRow = ({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) => (
  <div className="flex items-baseline justify-between gap-3 py-2.5 text-sm">
    <dt className="text-muted">{label}</dt>
    <dd className="text-right tabular-nums text-muted">
      <RefreshText
        text={value}
        className="inline-block font-semibold text-foreground"
      />{' '}
      {detail}
    </dd>
  </div>
);

/**
 * A block that fades in when it joins a screen already on show. The ones there
 * from the start come in with the Logbook's drill-down.
 */
const LateBlock = ({
  isLate,
  as: Tag = 'section',
  className,
  children,
}: {
  isLate: boolean;
  as?: 'section' | 'div';
  className?: string;
  children: ReactNode;
}) => {
  const [enters] = useState(isLate);
  return (
    <Tag className={`${className} ${enters ? 'tracker-graph-enter' : ''}`}>
      {children}
    </Tag>
  );
};

/** One phase inside the Logbook: will it finish on time, and why. */
export const PhaseDetailScreen = ({
  phase,
  onOpenSheet,
  onOpenDay,
  onOpenTracker,
}: PhaseDetailScreenProps) => {
  const units = useUnits();
  const { data, today, tdee, bmr } = usePhaseData();
  const nutritionData = useEnergyMapStore((state) => state.nutritionData);
  const bodyFatEntries = useEnergyMapStore((state) => state.bodyFatEntries);
  const profileWeight = useEnergyMapStore((state) => state.userData.weight);
  const changePhase = useEnergyMapStore((state) => state.changePhase);
  const hasOtherRunning = useEnergyMapStore((state) =>
    state.phasePlans.some(
      ({ id, closing, startDate }) =>
        id !== phase.id && closing === null && startDate !== null
    )
  );

  const progress = useMemo(
    () => buildPhaseProgress(phase, data, today),
    [phase, data, today]
  );
  const checkIn = useMemo(
    () => buildPhaseCheckIn(phase, data, today, { tdee, bmr }),
    [phase, data, today, tdee, bmr]
  );
  const week = useMemo(
    () => buildPhaseWeeks(phase, data, today).pop() ?? null,
    [phase, data, today]
  );
  const review = useMemo(
    () =>
      phase.closing
        ? buildPhaseReview(phase, { ...data, bodyFatEntries }, today)
        : null,
    [phase, data, bodyFatEntries, today]
  );
  const { startDate, stage, days, startWeight, weight, targetWeight } =
    progress;
  const avgProtein = useMemo(
    () =>
      averageLoggedProtein(
        buildPhaseDays(phase, data, startDate, addDays(today, -1), today),
        nutritionData
      ),
    [phase, data, startDate, today, nutritionData]
  );

  const reduceMotion = useReducedMotionPreference();
  const [shown, setShown] = useState({ stage, hasChanged: false });
  if (shown.stage !== stage) {
    setShown({ stage, hasChanged: true });
  }
  const { hasChanged } = shown;

  const { bodyWeight, energy } = units;
  const verdict = describeVerdict(phase, progress, today);
  const headline = describeHeadline(phase, progress, today, units);
  const isWaiting = stage === 'queued' || stage === 'scheduled';
  const isClosed = stage === 'closed';
  const isReview = stage === 'review' || stage === 'lapsed';
  const comingBreaks = phase.breaks.filter((pause) => pause.startDate > today);
  const weekText = week ? describeWeekTotals(week) : '';
  const open = (sheet: PhaseSheetName) => () => onOpenSheet(sheet, phase.id);

  const weightStat = (label: string, kg: number) => (
    <CardStatMetric
      label={label}
      value={
        <AnimatedNumber
          value={kg}
          format={(value) =>
            bodyWeight.parts(value, { fixed: 1 })?.value ?? '—'
          }
        />
      }
      unit={bodyWeight.parts(kg, { fixed: 1 })?.unit}
    />
  );

  const startNow = () =>
    changePhase(phase.id, (current, now) =>
      startQueuedPhase(
        current,
        today,
        startingWeightOn(data.weightEntries, today, Number(profileWeight)),
        now
      )
    );
  const removeBreak = (from: DateKey) =>
    changePhase(phase.id, (current, now) => ({
      ...current,
      breaks: current.breaks.filter((pause) => pause.startDate !== from),
      updatedAt: now,
    }));

  const BreakItem = reduceMotion ? 'div' : RevealItem;
  const plannedBreaks = comingBreaks.map((pause) => (
    <BreakItem key={pause.startDate}>
      <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
        <dt className="text-muted">
          Break planned, {formatDateRange(pause.startDate, pause.endDate)}
        </dt>
        <dd>
          <button
            type="button"
            onClick={() => removeBreak(pause.startDate)}
            className="rounded-lg px-2 py-1 font-semibold text-accent-blue press-feedback focus-ring"
          >
            Remove
          </button>
        </dd>
      </div>
    </BreakItem>
  ));
  const task = isReview
    ? ({ sheet: 'review', label: 'Review phase' } as const)
    : checkIn
      ? ({
          sheet: 'checkIn',
          label: `Check in on week ${checkIn.weekNumber}`,
        } as const)
      : null;
  const nextCheckIn = progress.nextCheckIn
    ? describeNextCheckIn(progress, today)
    : '';

  return (
    <div className="space-y-5">
      <section className={CARD}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-foreground">
              {phase.name}
            </h2>
            {/* Before the start the headline has the length. */}
            {!isWaiting && (
              <p className="text-sm text-muted">
                <RefreshText text={describePhaseDay(progress)} />
              </p>
            )}
          </div>
          <div className="-mr-2 -mt-1 flex shrink-0">
            <button
              type="button"
              onClick={open('info')}
              aria-label="About phases"
              className={HEADER_BUTTON}
            >
              <Info size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={open('edit')}
              aria-label={isClosed ? 'Edit phase' : 'Edit plan'}
              className={HEADER_BUTTON}
            >
              <Pencil size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-sm text-muted">
            <RefreshText text={headline.label} />
          </p>
          <span
            data-testid="phase-verdict"
            className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${PHASE_TONE_CLASSES[verdict.tone].pill}`}
          >
            <RefreshText text={verdict.label} />
          </span>
        </div>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <RefreshText
            text={headline.value}
            className="text-4xl font-extrabold leading-none tabular-nums text-foreground"
          />
          <RefreshText text={headline.detail} className="text-sm text-muted" />
        </p>

        <div className="mt-5">
          <PhaseForecastChart
            phase={phase}
            data={data}
            progress={progress}
            today={today}
            onOpenTracker={
              isWaiting || !onOpenTracker
                ? undefined
                : () => onOpenTracker(phase.id)
            }
          />
        </div>

        <CardStatSplit
          className="mt-5"
          left={weightStat('Start', startWeight)}
          middle={weightStat(isClosed ? 'End' : 'Trend', weight)}
          right={
            targetWeight === null ? (
              <CardStatMetric
                label="Range"
                value={`±${(bodyWeight.toNumber(startWeight * MAINTAIN_RANGE_SHARE) ?? 0).toFixed(1)}`}
                unit={bodyWeight.linearUnit}
              />
            ) : (
              weightStat('Target', targetWeight)
            )
          }
        />
      </section>

      {review ? (
        <LateBlock key="results" isLate={hasChanged} className={CARD}>
          <h3 className="mb-2 text-lg font-bold text-foreground">Results</h3>
          <PhaseReviewTable review={review} />
          {review.bodyFat && (
            <p className="mt-3 text-sm text-muted">
              Body fat went from {review.bodyFat.start.toFixed(1)}% to{' '}
              {review.bodyFat.end.toFixed(1)}%.
            </p>
          )}
        </LateBlock>
      ) : (
        <LateBlock key="assessment" isLate={hasChanged} className={CARD}>
          <h3 className="text-lg font-bold text-foreground">Assessment</h3>
          <RefreshText
            text={describeAssessment(phase, data, progress, today, units)}
            className="mt-1.5 block text-sm leading-relaxed text-muted"
          />
          <dl className="mt-3 divide-y divide-border/50 border-t border-border/50">
            {isWaiting ? (
              <FactRow
                label="Avg target"
                value={energy.format(
                  Math.round((tdee + currentRevision(phase).dailyDelta) / 10) *
                    10
                )}
                detail="a day"
              />
            ) : (
              days.loggedDays > 0 && (
                <>
                  <FactRow
                    label="Avg intake"
                    value={energy.value(days.avgIntake)}
                    detail={`of ${energy.format(days.avgTarget)}`}
                  />
                  {avgProtein !== null && (
                    <FactRow
                      label="Avg protein"
                      value={String(avgProtein)}
                      detail="g a day"
                    />
                  )}
                  <FactRow
                    label="On target"
                    value={String(days.onTargetDays)}
                    detail={`of ${countOf(days.loggedDays, 'logged day')}`}
                  />
                </>
              )
            )}
            {reduceMotion ? (
              plannedBreaks
            ) : (
              <AnimatePresence initial={false}>{plannedBreaks}</AnimatePresence>
            )}
          </dl>
          <SettingsReveal open={task !== null} className="pt-4">
            {task && (
              <button
                type="button"
                onClick={open(task.sheet)}
                className={PRIMARY_BUTTON}
              >
                <RefreshText text={task.label} />
              </button>
            )}
          </SettingsReveal>
          <SettingsReveal open={task === null && nextCheckIn !== ''}>
            <p className="border-t border-border/50 pt-3 text-xs text-muted">
              {nextCheckIn}
            </p>
          </SettingsReveal>
        </LateBlock>
      )}

      {week && !isWaiting && (
        <LateBlock isLate={hasChanged} className={CARD}>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h3 className="text-lg font-bold text-foreground">
              Week {week.number}
            </h3>
            <p className="text-xs text-muted">{weekText}</p>
          </div>
          <PhaseDayRow
            days={week.days}
            snapshots={data.dailySnapshots}
            canOpen={(date) =>
              date <= (phase.closing?.lastDay ?? today) &&
              data.dailySnapshots[date] !== undefined
            }
            onOpenDay={onOpenDay}
          />
          <button
            type="button"
            onClick={open('weeks')}
            className="mt-4 flex w-full items-center justify-between rounded-xl border-t border-border/50 pt-4 text-sm font-semibold text-foreground press-feedback focus-ring"
          >
            All weeks
            <ChevronRight size={16} aria-hidden="true" className="text-muted" />
          </button>
        </LateBlock>
      )}

      {isWaiting && (
        <div className="flex gap-3">
          <button
            type="button"
            onClick={open('delete')}
            aria-label="Delete phase"
            className="inline-flex shrink-0 items-center justify-center rounded-xl border border-accent-red/60 bg-accent-red/15 px-4 text-accent-red press-feedback focus-ring md:hover:bg-accent-red/20"
          >
            <Trash2 size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={startNow}
            disabled={hasOtherRunning}
            className={`${PRIMARY_BUTTON} disabled:cursor-not-allowed disabled:bg-surface-highlight disabled:text-muted`}
          >
            {hasOtherRunning ? 'Starts after the current phase' : 'Start now'}
          </button>
        </div>
      )}
      {(stage === 'active' || stage === 'break') && (
        <LateBlock as="div" isLate={hasChanged} className="flex gap-3">
          <button
            type="button"
            onClick={
              stage === 'break'
                ? () =>
                    changePhase(phase.id, (current, now) =>
                      endBreak(current, today, now)
                    )
                : open('break')
            }
            className={SECONDARY_BUTTON}
          >
            <RefreshText
              text={stage === 'break' ? 'Resume today' : 'Take a break'}
            />
          </button>
          <button
            type="button"
            onClick={open('review')}
            className={SECONDARY_BUTTON}
          >
            End phase
          </button>
        </LateBlock>
      )}
    </div>
  );
};
