import { startTransition, useState } from 'react';

import { useReducedMotionPreference } from '../../../hooks/useMotionMode.ts';

interface TrackerRangeSwitchProps<Range extends string | number> {
  options: readonly { key: Range; label: string }[];
  value: Range;
  onChange: (range: Range) => void;
  /** `false` hides the pill while the chart shows a range of its own. */
  isActive?: boolean;
}

/**
 * The range pills above a tracker chart. The pill moves on the tap itself and
 * `onChange` runs as a transition, so building the next chart never holds it up.
 */
export const TrackerRangeSwitch = <Range extends string | number>({
  options,
  value,
  onChange,
  isActive = true,
}: TrackerRangeSwitchProps<Range>) => {
  const prefersReducedMotion = useReducedMotionPreference();
  // The tapped range leads until `value` follows, or changes on its own.
  const [tapped, setTapped] = useState({ from: value, to: value });
  if (tapped.from !== value) setTapped({ from: value, to: value });
  const current = tapped.from === value ? tapped.to : value;
  const index = Math.max(
    0,
    options.findIndex(({ key }) => key === current)
  );
  // Four labels need the room that three can spend on the gaps.
  const gap = options.length > 3 ? 1 : 2;
  const spacing = 2 + gap * (options.length - 1);

  return (
    <div
      className={`relative flex items-center p-1 bg-surface-highlight rounded-lg ${
        gap === 1 ? 'gap-1' : 'gap-2'
      }`}
    >
      <div
        aria-hidden="true"
        className="absolute inset-y-1 rounded-md shadow-md bg-accent-blue"
        style={{
          left: 'var(--spacing)',
          width: `calc((100% - var(--spacing) * ${spacing}) / ${options.length})`,
          transform: `translate3d(calc(${index * 100}% + var(--spacing) * ${index * gap}), 0, 0)`,
          transition: prefersReducedMotion
            ? 'opacity 0.2s ease-out'
            : 'transform 0.24s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.2s ease-out',
          opacity: isActive ? 1 : 0,
        }}
      />
      {options.map(({ key, label }) => {
        const isPressed = isActive && key === current;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={isPressed}
            onClick={() => {
              setTapped({ from: value, to: key });
              startTransition(() => onChange(key));
            }}
            className={`relative z-10 flex-1 flex items-center justify-center px-3 py-2 rounded-md text-sm font-medium transition-colors focus-ring ${
              isPressed
                ? 'text-primary-foreground'
                : 'text-muted md:hover:text-foreground'
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
};
