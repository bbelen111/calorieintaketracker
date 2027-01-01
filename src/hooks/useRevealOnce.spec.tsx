import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRevealOnce } from './useRevealOnce.ts';

const Picture = () => {
  const { ref, isRevealed } = useRevealOnce();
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
    vi.unstubAllGlobals();
  });

  it('reveals once it is on screen, and stays revealed', () => {
    render(<Picture />);
    report(false);
    expect(isRevealed()).toBe('false');
    report(true);
    expect(isRevealed()).toBe('true');
    report(false);
    expect(isRevealed()).toBe('true');
  });
});
