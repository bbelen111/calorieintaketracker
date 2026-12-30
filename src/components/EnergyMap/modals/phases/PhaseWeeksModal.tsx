import { useMemo, useState } from 'react';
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

export const PhaseWeeksModal = ({
  isOpen,
  isClosing,
  onClose,
  phase,
  onOpenDay,
}: PhaseWeeksModalProps) => {
  const { bodyWeight } = useUnits();
  const { data, today } = usePhaseData();
  const { weeks, progress } = useMemo(
    () => ({
      weeks: buildPhaseWeeks(phase, data, today),
      progress: buildPhaseProgress(phase, data, today),
    }),
    [phase, data, today]
  );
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
  const firstToCome = weeks.length + 1;
  const extraWeeks = lastWeek - planWeeks;
  const { targetWeight } = currentRevision(phase);

  return (
    <PhaseSheet
      isOpen={isOpen}
      isClosing={isClosing}
      onClose={onClose}
      title="All weeks"
      subtitle={phase.name}
    >
      <div className="space-y-2">
        {weeks.map((week) => {
          const isExpanded = openWeek === week.number;
          return (
            <div
              key={week.number}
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
        {isRunning && lastWeek >= firstToCome && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-dashed border-border px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                {lastWeek === firstToCome
                  ? `Week ${lastWeek}`
                  : `Weeks ${firstToCome} to ${lastWeek}`}
              </p>
              <p className="mt-0.5 text-xs text-muted">
                {phase.direction === 'maintain'
                  ? 'To come'
                  : `Planned at ${bodyWeight.formatRate(progress.plannedKgPerWeek)}`}
                {extraWeeks > 0
                  ? `, plus ${countOf(extraWeeks, 'week')} at your current pace`
                  : ''}
              </p>
            </div>
            <p className="shrink-0 text-right text-sm font-semibold tabular-nums text-foreground">
              {targetWeight !== null && (
                <span className="block">
                  {bodyWeight.format(targetWeight, { fixed: 1 })}
                </span>
              )}
              <span className="block text-xs font-normal text-muted">
                {formatPhaseDate(end, today)}
              </span>
            </p>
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
