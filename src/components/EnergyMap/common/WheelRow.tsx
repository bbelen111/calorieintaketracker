import { memo } from 'react';

interface WheelRowProps {
  value: number;
  label: string;
  isSelected: boolean;
  isDisabled?: boolean;
  /** Set when the wheel is a `listbox`, to give the row `option` semantics. */
  isOption?: boolean;
  /** Must be referentially stable, or every row renders on each scroll frame. */
  onPick: (value: number) => void;
}

/**
 * One value on a picker wheel. Memoized: scrolling a wheel moves the selection by
 * one row at a time, so only the two rows that change should render, not all of
 * the (up to ~190) rows on the wheel.
 */
export const WheelRow = memo(function WheelRow({
  value,
  label,
  isSelected,
  isDisabled = false,
  isOption = false,
  onPick,
}: WheelRowProps) {
  return (
    <div
      data-value={value}
      role={isOption ? 'option' : undefined}
      aria-selected={isOption ? isSelected : undefined}
      aria-disabled={(isOption && isDisabled) || undefined}
      onClick={() => {
        if (!isDisabled) onPick(value);
      }}
      className={`h-16 flex items-center justify-center text-2xl font-bold snap-center cursor-pointer transition-all ${
        isSelected ? 'text-foreground scale-110' : 'text-muted'
      } ${isDisabled ? 'opacity-40 pointer-events-none' : ''}`}
    >
      {label}
    </div>
  );
});
