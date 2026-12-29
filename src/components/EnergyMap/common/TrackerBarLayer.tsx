import type { ReactNode } from 'react';

interface TrackerBarLayerProps {
  /** In chart coordinates; `null` while no bar is selected. */
  selected: {
    x: number;
    y: number;
    height: number;
    fill: string;
  } | null;
  barWidth: number;
  barRadius: number;
  /** Every bar, memoized by the caller. */
  children: ReactNode;
}

/**
 * The bars of a tracker chart (SVG). A selection dims them as one group and is
 * drawn again on top, so a tap never renders the other bars. Taps go through it
 * to the bar underneath.
 */
export const TrackerBarLayer = ({
  selected,
  barWidth,
  barRadius,
  children,
}: TrackerBarLayerProps) => {
  const height = Math.max(selected?.height ?? 0, 2);
  return (
    <>
      <g
        className={`transition-opacity duration-150 ${selected ? 'opacity-40' : ''}`}
      >
        {children}
      </g>
      {selected && (
        <g pointerEvents="none">
          <rect
            x={selected.x - barWidth / 2}
            y={selected.y}
            width={barWidth}
            height={height}
            rx={barRadius}
            ry={barRadius}
            fill={selected.fill}
          />
          <rect
            x={selected.x - barWidth / 2 - 2}
            y={selected.y - 2}
            width={barWidth + 4}
            height={height + 4}
            rx={barRadius + 1}
            ry={barRadius + 1}
            fill="none"
            stroke="rgb(var(--accent-blue) / 1)"
            strokeWidth="2"
          />
        </g>
      )}
    </>
  );
};
