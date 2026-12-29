import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrackerBarLayer } from './TrackerBarLayer.tsx';

const renderLayer = (
  selected: { x: number; y: number; height: number } | null
) =>
  render(
    <svg>
      <TrackerBarLayer
        selected={selected && { ...selected, fill: 'red' }}
        barWidth={20}
        barRadius={4}
      >
        <rect data-testid="bar" />
      </TrackerBarLayer>
    </svg>
  );

describe('TrackerBarLayer', () => {
  it('draws only the bars while none is selected', () => {
    const { container, getByTestId } = renderLayer(null);
    expect(container.querySelectorAll('rect')).toHaveLength(1);
    expect(getByTestId('bar').parentElement).not.toHaveClass('opacity-40');
  });

  it('dims the bars and draws the selected one on top, where taps pass through', () => {
    const { container, getByTestId } = renderLayer({ x: 50, y: 30, height: 1 });
    expect(getByTestId('bar').parentElement).toHaveClass('opacity-40');

    const overlay = container.querySelector('g[pointer-events="none"]');
    const [bar, outline] = overlay?.querySelectorAll('rect') ?? [];
    expect(bar).toHaveAttribute('x', '40');
    // A tiny bar stays visible.
    expect(bar).toHaveAttribute('height', '2');
    expect(outline).toHaveAttribute('width', '24');
  });
});
