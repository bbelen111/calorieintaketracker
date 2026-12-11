import React from 'react';

/**
 * Unboxed, vertically divided two-column stat layout matching the Activity
 * screen's Workouts/Cardio cards.
 */
export const CardStatSplit = ({ left, right, className = 'mt-4', testId }) => (
  <div
    data-testid={testId}
    className={`grid grid-cols-2 items-stretch ${className}`}
  >
    <div className="min-w-0 pr-4">{left}</div>
    <div className="min-w-0 pl-4 border-l border-border/50">{right}</div>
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
}) => (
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
