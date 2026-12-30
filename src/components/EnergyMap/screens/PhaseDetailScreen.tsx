import { useMemo } from 'react';
import { ChevronRight, Pencil } from 'lucide-react';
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
import { CardStatMetric, CardStatSplit } from '../common/CardStatSplit.tsx';
import { describeWeekTotals, PhaseDayRow } from '../common/PhaseDayRow.tsx';
import { PhaseForecastChart } from '../common/PhaseForecastChart.tsx';
import { PhaseReviewTable } from '../common/PhaseReviewTable.tsx';
import type { PhaseSheetName } from '../../../hooks/usePhaseSheets.ts';
import type { PhasePlan } from '../../../types/phasePlan.ts';
import type { DateKey } from '../../../types/primitives.ts';

interface PhaseDetailScreenProps {
  phase: PhasePlan;
  onOpenSheet: (sheet: PhaseSheetName, phaseId: string) => void;
  onOpenDay: (date: DateKey) => void;
}

const CARD = 'rounded-2xl border border-border bg-surface p-5 shadow-lg md:p-6';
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
      <span className="font-semibold text-foreground">{value}</span> {detail}
    </dd>
  </div>
);

/** One phase inside the Logbook: will it finish on time, and why. */
export const PhaseDetailScreen = ({
  phase,
  onOpenSheet,
  onOpenDay,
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

  const { bodyWeight, energy } = units;
  const verdict = describeVerdict(phase, progress, today);
  const headline = describeHeadline(phase, progress, today, units);
  const isWaiting = stage === 'queued' || stage === 'scheduled';
  const isClosed = stage === 'closed';
  const isReview = stage === 'review' || stage === 'lapsed';
  const comingBreaks = phase.breaks.filter((pause) => pause.startDate > today);
  const weekText = week ? describeWeekTotals(week) : '';
  const open = (sheet: PhaseSheetName) => () => onOpenSheet(sheet, phase.id);

  const weightStat = (label: string, kg: number) => {
    const parts = bodyWeight.parts(kg, { fixed: 1 });
    return (
      <CardStatMetric
        label={label}
        value={parts?.value ?? '—'}
        unit={parts?.unit}
      />
    );
  };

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

  return (
    <div className="space-y-5">
      <section className={CARD}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-foreground">
              {phase.name}
            </h2>
            <p className="text-sm text-muted">{describePhaseDay(progress)}</p>
          </div>
          <button
            type="button"
            onClick={open('edit')}
            aria-label={isClosed ? 'Edit phase' : 'Edit plan'}
            className="-mr-2 -mt-1 shrink-0 rounded-xl p-2.5 text-muted press-feedback focus-ring md:hover:text-foreground"
          >
            <Pencil size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <p className="text-sm text-muted">{headline.label}</p>
          <span
            data-testid="phase-verdict"
            className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${PHASE_TONE_CLASSES[verdict.tone].pill}`}
          >
            {verdict.label}
          </span>
        </div>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <span className="text-4xl font-extrabold leading-none tabular-nums text-foreground">
            {headline.value}
          </span>
          <span className="text-sm text-muted">{headline.detail}</span>
        </p>

        <div className="mt-5">
          <PhaseForecastChart
            phase={phase}
            data={data}
            progress={progress}
            today={today}
          />
        </div>

        <CardStatSplit
          className="mt-5"
          left={weightStat('Start', startWeight)}
          middle={weightStat(isClosed ? 'End' : 'Now', weight)}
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
        <section className={CARD}>
          <h3 className="mb-2 text-lg font-bold text-foreground">Results</h3>
          <PhaseReviewTable review={review} />
          {review.bodyFat && (
            <p className="mt-3 text-sm text-muted">
              Body fat went from {review.bodyFat.start.toFixed(1)}% to{' '}
              {review.bodyFat.end.toFixed(1)}%.
            </p>
          )}
        </section>
      ) : (
        <section className={CARD}>
          <h3 className="text-lg font-bold text-foreground">Assessment</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            {describeAssessment(phase, data, progress, today, units)}
          </p>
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
                      detail={
                        phase.proteinTarget === null
                          ? 'g'
                          : `of ${phase.proteinTarget} g`
                      }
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
            {comingBreaks.map((pause) => (
              <div
                key={pause.startDate}
                className="flex items-center justify-between gap-3 py-2.5 text-sm"
              >
                <dt className="text-muted">
                  Break planned,{' '}
                  {formatDateRange(pause.startDate, pause.endDate)}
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
            ))}
          </dl>
          {isReview ? (
            <button
              type="button"
              onClick={open('review')}
              className={`mt-4 ${PRIMARY_BUTTON}`}
            >
              Review phase
            </button>
          ) : checkIn ? (
            <button
              type="button"
              onClick={open('checkIn')}
              className={`mt-4 ${PRIMARY_BUTTON}`}
            >
              Check in on week {checkIn.weekNumber}
            </button>
          ) : (
            progress.nextCheckIn && (
              <p className="border-t border-border/50 pt-3 text-xs text-muted">
                {describeNextCheckIn(progress, today)}
              </p>
            )
          )}
        </section>
      )}

      {week && !isWaiting && (
        <section className={CARD}>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h3 className="text-lg font-bold text-foreground">
              Week {week.number}
            </h3>
            <p className="text-xs text-muted">{weekText}</p>
          </div>
          <PhaseDayRow
            days={week.days}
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
        </section>
      )}

      {isWaiting && (
        <button
          type="button"
          onClick={startNow}
          disabled={hasOtherRunning}
          className={`${PRIMARY_BUTTON} disabled:cursor-not-allowed disabled:bg-surface-highlight disabled:text-muted`}
        >
          {hasOtherRunning ? 'Starts after the current phase' : 'Start now'}
        </button>
      )}
      {(stage === 'active' || stage === 'break') && (
        <div className="flex gap-3">
          {stage === 'break' ? (
            <button
              type="button"
              onClick={() =>
                changePhase(phase.id, (current, now) =>
                  endBreak(current, today, now)
                )
              }
              className={SECONDARY_BUTTON}
            >
              Resume today
            </button>
          ) : (
            <button
              type="button"
              onClick={open('break')}
              className={SECONDARY_BUTTON}
            >
              Take a break
            </button>
          )}
          <button
            type="button"
            onClick={open('review')}
            className={SECONDARY_BUTTON}
          >
            End phase
          </button>
        </div>
      )}
    </div>
  );
};
