import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { usePhaseData } from '../../../../hooks/usePhaseData.ts';
import { useUnits } from '../../../../hooks/useUnits.ts';
import {
  currentRevision,
  daysBetween,
} from '../../../../utils/phases/phasePlanning.ts';
import {
  countOf,
  expectedEnd,
  formatDateRange,
  formatPhaseDate,
} from '../../../../utils/phases/phasePresentation.ts';
import {
  buildPhaseProgress,
  buildPhaseWeeks,
  buildPlannedWeeks,
} from '../../../../utils/phases/phaseProgress.ts';
import { CollapsibleSection } from '../../common/CollapsibleSection.tsx';
import { describeWeekTotals, PhaseDayRow } from '../../common/PhaseDayRow.tsx';
import { PhaseSheet } from './PhaseSheet.tsx';
import type { PhaseSheetState } from './PhaseSheet.tsx';
import type { PhasePlan } from '../../../../types/phasePlan.ts';
import type { DateKey } from '../../../../types/primitives.ts';

interface PhaseWeeksModalProps extends PhaseSheetState {
  phase: PhasePlan;
  onOpenDay: (date: DateKey) => void;
}

/** A week to come cannot be opened, so it has no fill. */
const TO_COME_CARD =
  'flex items-center gap-3 rounded-xl border border-dashed border-border px-3.5 py-3';

export const PhaseWeeksModal = ({
  isOpen,
  isClosing,
  onClose,
  phase,
  onOpenDay,
}: PhaseWeeksModalProps) => {
  const { bodyWeight } = useUnits();
  const { data, today } = usePhaseData();
  const { weeks, progress, plannedWeeks } = useMemo(() => {
    const started = buildPhaseWeeks(phase, data, today);
    return {
      weeks: started,
      progress: buildPhaseProgress(phase, data, today),
      plannedWeeks: buildPlannedWeeks(phase, started.length + 1),
    };
  }, [phase, data, today]);
  const [openWeek, setOpenWeek] = useState<number | null>(
    weeks[weeks.length - 1]?.number ?? null
  );
  // A week's days mount on its first opening and stay, so it can close too.
  const [seenWeeks, setSeenWeeks] = useState<ReadonlySet<number>>(
    () => new Set(openWeek === null ? [] : [openWeek])
  );
  const toggleWeek = (number: number) => {
    setOpenWeek(openWeek === number ? null : number);
    setSeenWeeks((seen) => new Set(seen).add(number));
  };

  const end = expectedEnd(progress);
  const lastWeek = Math.floor(daysBetween(progress.startDate, end) / 7) + 1;
  const planWeeks = Math.ceil(progress.totalDays / 7);
  const isRunning = progress.stage === 'active' || progress.stage === 'break';
  const currentWeek = weeks.length;
  // The weeks past the plan that the measured pace needs.
  const firstExtra = Math.max(planWeeks, currentWeek) + 1;
  const { targetWeight } = currentRevision(phase);

  // A long phase opens at its latest week, with the one before still in view.
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const latest = list?.querySelector<HTMLElement>('[data-latest-week]');
    const before = latest?.previousElementSibling;
    if (list && before) {
      list.scrollTop +=
        before.getBoundingClientRect().top - list.getBoundingClientRect().top;
    }
  }, []);

  return (
    <PhaseSheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      title="All weeks"
      aside={
        !isRunning
          ? countOf(currentWeek, 'week')
          : currentWeek > planWeeks
            ? `Week ${currentWeek}, planned ${planWeeks}`
            : `Week ${currentWeek} of ${planWeeks}`
      }
    >
      <div
        ref={listRef}
        className="-mr-2 max-h-[60dvh] space-y-2 overflow-y-auto overscroll-contain pr-2"
      >
        {weeks.map((week) => {
          const isExpanded = openWeek === week.number;
          return (
            <div
              key={week.number}
              data-latest-week={week.number === currentWeek ? '' : undefined}
              className={`overflow-hidden rounded-xl ring-1 ring-inset transition ${
                isExpanded
                  ? 'bg-surface-highlight/60 ring-accent-blue/40'
                  : 'bg-surface-highlight/40 ring-transparent'
              }`}
            >
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => toggleWeek(week.number)}
                className="flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-left transition-colors md:hover:bg-surface-highlight/60 active:bg-surface-highlight/70 focus-ring"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">
                    Week {week.number}
                    {week.isCurrent ? ', this week' : ''}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {formatDateRange(week.startDate, week.endDate)} ·{' '}
                    {describeWeekTotals(week)}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-semibold tabular-nums text-foreground">
                    {week.weightChange === null
                      ? '—'
                      : bodyWeight.formatDelta(week.weightChange)}
                  </span>
                  {phase.direction !== 'maintain' && (
                    <span className="mt-0.5 block text-xs tabular-nums text-muted">
                      plan {bodyWeight.formatDelta(week.plannedChange)}
                    </span>
                  )}
                </span>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className={`shrink-0 text-muted transition-transform duration-220 ease-[cubic-bezier(0.32,0.72,0,1)] ${isExpanded ? 'rotate-180' : ''}`}
                />
              </button>
              <CollapsibleSection expanded={isExpanded}>
                {seenWeeks.has(week.number) && (
                  <div className="px-3 pb-3 pt-1">
                    <PhaseDayRow
                      days={week.days}
                      snapshots={data.dailySnapshots}
                      canOpen={(date) =>
                        date <= today &&
                        date <= (phase.closing?.lastDay ?? today) &&
                        data.dailySnapshots[date] !== undefined
                      }
                      onOpenDay={onOpenDay}
                    />
                  </div>
                )}
              </CollapsibleSection>
            </div>
          );
        })}
        {isRunning &&
          plannedWeeks.map((week) => (
            <div key={week.number} className={TO_COME_CARD}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">
                  Week {week.number}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {formatDateRange(week.startDate, week.endDate)}
                </p>
              </div>
              {targetWeight !== null && (
                <p className="shrink-0 text-right text-xs tabular-nums text-muted">
                  <span className="block text-sm">
                    {bodyWeight.format(week.weight, { fixed: 1 })}
                  </span>
                  <span className="mt-0.5 block">
                    plan {bodyWeight.formatDelta(week.plannedChange)}
                  </span>
                </p>
              )}
              <span aria-hidden="true" className="w-4 shrink-0" />
            </div>
          ))}
        {isRunning && lastWeek >= firstExtra && (
          <div className={TO_COME_CARD}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-foreground">
                {lastWeek === firstExtra
                  ? `Week ${lastWeek}`
                  : `Weeks ${firstExtra} to ${lastWeek}`}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                Past the plan, at your current pace
              </p>
            </div>
            <p className="shrink-0 text-right text-xs tabular-nums text-muted">
              {targetWeight !== null && (
                <span className="block text-sm">
                  {bodyWeight.format(targetWeight, { fixed: 1 })}
                </span>
              )}
              <span className="mt-0.5 block">
                {formatPhaseDate(end, today)}
              </span>
            </p>
            <span aria-hidden="true" className="w-4 shrink-0" />
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onClose}
        className="w-full rounded-xl bg-surface-highlight px-4 py-3 font-medium text-foreground press-feedback focus-ring"
      >
        Close
      </button>
    </PhaseSheet>
  );
};
