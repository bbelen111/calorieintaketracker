import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRevealOnce } from './useRevealOnce.ts';
import { setCarouselMoving } from '../utils/visuals/carouselRest.ts';

const Picture = ({ afterLanding = false }) => {
  const { ref, isRevealed } = useRevealOnce({ afterLanding });
  return <div ref={ref} data-testid="picture" data-revealed={isRevealed} />;
};

describe('useRevealOnce', () => {
  let report: (isIntersecting: boolean) => void;
  const isRevealed = () => screen.getByTestId('picture').dataset.revealed;

  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(
          callback: (entries: { isIntersecting: boolean }[]) => void
        ) {
          report = (isIntersecting) =>
            act(() => callback([{ isIntersecting }]));
        }
        observe() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    act(() => setCarouselMoving(false));
    vi.unstubAllGlobals();
  });

  it('reveals as soon as it is on screen, also during a swipe', () => {
    render(<Picture />);
    setCarouselMoving(true);
    expect(isRevealed()).toBe('false');
    report(true);
    expect(isRevealed()).toBe('true');
  });

  it('waits for a swipe to land, if asked', () => {
    render(<Picture afterLanding />);
    setCarouselMoving(true);
    report(true);
    expect(isRevealed()).toBe('false');

    act(() => setCarouselMoving(false));
    expect(isRevealed()).toBe('true');
  });

  it('stays hidden when the swipe went back', () => {
    render(<Picture afterLanding />);
    setCarouselMoving(true);
    report(true);
    report(false);
    act(() => setCarouselMoving(false));
    expect(isRevealed()).toBe('false');
  });
});
