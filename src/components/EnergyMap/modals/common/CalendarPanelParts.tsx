import type { ReactNode } from 'react';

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
