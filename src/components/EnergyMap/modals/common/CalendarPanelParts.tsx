import { getGoalMeta } from '../../../../constants/goals/goals.ts';
import { NO_FOOD_CELL_CLASS } from '../../../../utils/calculations/dayLedgerPresentation.ts';
import type { ReactNode } from 'react';
import type { ActivityDayRecord } from '../../../../utils/calculations/activityCalendar.ts';

const NBSP = '\u00A0';

/** One figure in a day or month panel. */
export interface CalendarStat {
  label: string;
  value: string;
  valueClass?: string;
  /** The line under the value. */
  sub?: string;
  subClass?: string;
  /** A second reading beside the value, e.g. body fat next to weight. */
  aside?: string;
}

const PILL_TONES = {
  blue: 'text-accent-blue border-accent-blue/20 bg-accent-blue/10',
  green: 'text-accent-green border-accent-green/20 bg-accent-green/10',
  red: 'text-accent-red border-accent-red/20 bg-accent-red/10',
  pink: 'text-accent-pink border-accent-pink/20 bg-accent-pink/10',
  orange: 'text-accent-orange border-accent-orange/20 bg-accent-orange/10',
  amber: 'text-accent-amber border-accent-amber/20 bg-accent-amber/10',
  muted: 'text-muted border-border bg-surface-highlight',
};

export const CalendarPill = ({
  tone,
  children,
}: {
  tone: keyof typeof PILL_TONES;
  children: ReactNode;
}) => (
  <span
    className={`inline-flex shrink-0 items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold leading-tight whitespace-nowrap tabular-nums ${PILL_TONES[tone]}`}
  >
    {children}
  </span>
);

export const InProgressPill = () => (
  <CalendarPill tone="green">
    <span className="w-1.5 h-1.5 rounded-full bg-accent-green animate-pulse" />
    In progress
  </CalendarPill>
);

/** The goal a day was lived under. */
export const GoalPill = ({ goal }: { goal: string | null }) => {
  const meta = getGoalMeta(goal);
  return meta ? (
    <span
      className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold leading-tight whitespace-nowrap ${meta.color} text-primary-foreground`}
    >
      {meta.label}
    </span>
  ) : null;
};

export const ActivityKindPill = ({ day }: { day: ActivityDayRecord }) => {
  if (day.hasTraining) {
    return (
      <CalendarPill tone="blue">
        {day.hasCardio ? 'Workout + Cardio' : 'Workout'}
      </CalendarPill>
    );
  }
  if (day.hasCardio) return <CalendarPill tone="red">Cardio</CalendarPill>;
  return (
    <CalendarPill tone="muted">
      {day.hasSteps ? 'Steps only' : 'Rest'}
    </CalendarPill>
  );
};

export const CalendarLegendItem = ({
  swatchClass,
  style,
  children,
}: {
  swatchClass: string;
  style?: { background: string };
  children: ReactNode;
}) => (
  <span className="inline-flex items-center gap-1">
    <span className={`w-2 h-2 ${swatchClass}`} style={style} />
    {children}
  </span>
);

export const NoFoodLegendItem = () => (
  <CalendarLegendItem swatchClass={`rounded-xs border ${NO_FOOD_CELL_CLASS}`}>
    No food
  </CalendarLegendItem>
);

/** `hasSub` reserves the second line, so a missing one never moves the panel. */
export const CalendarStatTile = ({
  stat,
  hasSub,
  isLarge = false,
}: {
  stat: CalendarStat;
  hasSub: boolean;
  isLarge?: boolean;
}) => (
  <div className="min-w-0 rounded-lg border border-border/60 bg-surface px-2 py-1.5">
    <p className="text-[11px] text-muted truncate">{stat.label}</p>
    <p
      className={`font-bold leading-tight truncate tabular-nums ${
        isLarge ? 'text-base' : 'text-sm'
      } ${stat.valueClass ?? 'text-foreground'}`}
    >
      {stat.value}
      {stat.aside && (
        <span className="text-[11px] font-semibold text-accent-pink">
          {' '}
          {stat.aside}
        </span>
      )}
    </p>
    {hasSub && (
      <p
        className={`text-[11px] font-medium leading-tight truncate tabular-nums ${
          stat.subClass ?? 'text-muted'
        }`}
      >
        {stat.sub || NBSP}
      </p>
    )}
  </div>
);
