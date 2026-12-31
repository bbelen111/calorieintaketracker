import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useScrollJumpCover } from './useScrollJumpCover.ts';
import { MOTION_MODES } from '../constants/appearance/motion.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../utils/visuals/motionPreference.ts';

const HEADER = { top: 10, height: 100 };
const BAR = { top: 120, height: 80 };

const Harness = ({ to, from }: { to: number; from?: number }) => {
  const { headerRef, veilRef, coverScrollJump } = useScrollJumpCover();
  return (
    <div>
      <div ref={veilRef} data-testid="veil">
        <div data-testid="old-backdrop" />
      </div>
      <div ref={headerRef} data-testid="header" />
      <div data-testid="bar" />
      <button
        type="button"
        onClick={() => coverScrollJump(to, screen.getByTestId('bar'), from)}
      >
        jump
      </button>
    </div>
  );
};

describe('useScrollJumpCover', () => {
  const originalAnimate = Element.prototype.animate;
  const animate = vi.fn();
  let scrollY = 0;

  beforeEach(() => {
    animate.mockReset();
    animate.mockImplementation(() => ({ onfinish: null, cancel: vi.fn() }));
    Element.prototype.animate = animate;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY);
    vi.spyOn(window, 'scrollTo').mockImplementation(((
      options: ScrollToOptions
    ) => {
      scrollY = options.top ?? 0;
    }) as typeof window.scrollTo);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const box = this.getAttribute('data-testid') === 'bar' ? BAR : HEADER;
        return new DOMRect(0, box.top - scrollY, 300, box.height);
      }
    );
  });

  afterEach(() => {
    Element.prototype.animate = originalAnimate;
    vi.restoreAllMocks();
    resetMotionMode();
    document.documentElement.removeAttribute('data-backdrop');
  });

  const jump = (from: number, to: number, pulledUpFrom?: number) => {
    scrollY = from;
    render(<Harness to={to} from={pulledUpFrom} />);
    act(() => screen.getByRole('button').click());
  };

  const framesOf = (testId: string): Keyframe[] | undefined => {
    const index = animate.mock.contexts.indexOf(screen.getByTestId(testId));
    return animate.mock.calls[index]?.[0];
  };

  it('fades in a bar from out of view and glides one that was in view', () => {
    jump(150, 0);

    expect(scrollY).toBe(0);
    expect(framesOf('header')![0]).toMatchObject({ opacity: 0 });
    expect(framesOf('bar')).toEqual([
      { opacity: 1, transform: 'translateY(-150px)' },
      { opacity: 1, transform: 'translateY(0px)' },
    ]);
  });

  it('fades the bars out where they were on the way back down', () => {
    jump(0, 600);

    expect(framesOf('header')).toEqual([
      { opacity: 1, transform: 'translateY(600px)' },
      { opacity: 0, transform: 'translateY(576px)' },
    ]);
    expect(framesOf('bar')![1]).toMatchObject({ opacity: 0 });
  });

  it('shows the old backdrop at the new position only while it fades', () => {
    jump(100, 600);
    const veil = screen.getByTestId('veil');

    expect(veil).toHaveStyle({ visibility: 'visible', top: '600px' });
    expect(screen.getByTestId('old-backdrop').style.transform).toBe(
      'translateY(-100px)'
    );

    const index = animate.mock.contexts.indexOf(veil);
    animate.mock.results[index].value.onfinish();
    expect(veil).toHaveStyle({ visibility: 'hidden', top: '0px' });
  });

  it('starts from where the page was when the browser has pulled it up', () => {
    jump(0, 0, 150);

    expect(framesOf('bar')![0]).toEqual({
      opacity: 1,
      transform: 'translateY(-150px)',
    });
    expect(screen.getByTestId('old-backdrop').style.transform).toBe(
      'translateY(-150px)'
    );
  });

  it('covers a page that only changes height when the backdrop spans it', () => {
    jump(0, 0);
    expect(animate).not.toHaveBeenCalled();

    document.documentElement.setAttribute('data-backdrop', 'gradient');
    act(() => screen.getByRole('button').click());
    expect(framesOf('veil')).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(framesOf('header')).toBeUndefined();
  });

  it('only fades with reduced motion, and only jumps with motion off', () => {
    setMotionMode(MOTION_MODES.REDUCED);
    jump(150, 0);
    expect(framesOf('bar')).toEqual([{ opacity: 0 }, { opacity: 1 }]);

    animate.mockClear();
    setMotionMode(MOTION_MODES.OFF);
    scrollY = 150;
    act(() => screen.getByRole('button').click());
    expect(scrollY).toBe(0);
    expect(animate).not.toHaveBeenCalled();
  });
});
