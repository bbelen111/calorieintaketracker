import type { ReactNode } from 'react';

interface CardStatSplitProps {
  left: ReactNode;
  middle?: ReactNode;
  right: ReactNode;
  className?: string;
  testId?: string;
}

interface CardStatMetricProps {
  value: string | number;
  unit?: string | null;
  label: string;
  valueClass?: string;
  isText?: boolean;
}

/**
 * Unboxed, vertically divided stat layout matching the Activity screen's
 * Workouts/Cardio cards. Two columns, or three when `middle` is given.
 */
export const CardStatSplit = ({
  left,
  middle = null,
  right,
  className = 'mt-4',
  testId,
}: CardStatSplitProps) => (
  <div
    data-testid={testId}
    className={`grid ${middle ? 'grid-cols-3' : 'grid-cols-2'} items-stretch ${className}`}
  >
    <div className="min-w-0 flex flex-col pr-4">{left}</div>
    {middle && (
      <div className="min-w-0 flex flex-col px-4 border-l border-border/50">
        {middle}
      </div>
    )}
    <div className="min-w-0 flex flex-col pl-4 border-l border-border/50">
      {right}
    </div>
  </div>
);

/**
 * Metric readout for `CardStatSplit`: prominent value + muted unit on top,
 * muted label underneath. `isText` uses `text-base leading-tight` (1.25rem)
 * so text states align horizontally with `text-xl leading-none` (1.25rem)
 * numeric readouts.
 */
export const CardStatMetric = ({
  value,
  unit = null,
  label,
  valueClass = 'text-foreground',
  isText = false,
}: CardStatMetricProps) => (
  <>
    <p
      className={
        isText
          ? `font-bold text-base leading-tight truncate ${valueClass}`
          : `font-extrabold text-xl tabular-nums leading-none truncate ${valueClass}`
      }
    >
      {value}
      {unit != null && unit !== '' && (
        <>
          {' '}
          <span className="text-xs font-normal text-muted">{unit}</span>
        </>
      )}
    </p>
    <p className="text-xs text-muted mt-1.5">{label}</p>
  </>
);
