import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';

import { useSizeGlide } from './useSizeGlide.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../utils/visuals/motionPreference.ts';

const Bar = ({
  height,
  canGlide,
}: {
  height: number;
  canGlide?: () => boolean;
}) => {
  const ref = useSizeGlide(height, canGlide);
  return <span ref={ref} data-testid="bar" style={{ height }} />;
};

describe('useSizeGlide', () => {
  let progress: number | null;
  let cancel: Mock<() => void>;
  let animate: Mock<(frames: Keyframe[]) => object>;
  const startOf = (call: number) => animate.mock.calls[call][0][0].transform;

  beforeEach(() => {
    setMotionMode('full');
    progress = null;
    cancel = vi.fn();
    animate = vi.fn(() => ({
      cancel,
      effect: { getComputedTiming: () => ({ progress }) },
    }));
    Object.defineProperty(window.Element.prototype, 'animate', {
      configurable: true,
      value: animate,
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(window.Element.prototype, 'animate');
    resetMotionMode();
  });

  it('has the new height at once and glides there from the old one', () => {
    const { rerender } = render(<Bar height={50} />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<Bar height={100} />);
    expect(screen.getByTestId('bar')).toHaveStyle({ height: '100px' });
    expect(startOf(0)).toBe('scaleY(0.5)');
    rerender(<Bar height={100} />);
    expect(animate).toHaveBeenCalledTimes(1);
  });

  it('carries on from where an interrupted glide was', () => {
    const { rerender } = render(<Bar height={50} />);
    rerender(<Bar height={100} />);
    progress = 0.5; // 75px high
    rerender(<Bar height={150} />);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(startOf(1)).toBe('scaleY(0.5)');
  });

  it('starts from the full height once the last glide is over', () => {
    const { rerender } = render(<Bar height={50} />);
    rerender(<Bar height={100} />);
    rerender(<Bar height={200} />);
    expect(startOf(1)).toBe('scaleY(0.5)');
  });

  it('jumps when out of view, empty, or with reduced motion', () => {
    const { rerender } = render(<Bar height={50} canGlide={() => false} />);
    rerender(<Bar height={100} canGlide={() => false} />);
    rerender(<Bar height={0} />);
    setMotionMode('reduced');
    rerender(<Bar height={80} />);
    expect(animate).not.toHaveBeenCalled();
  });
});
