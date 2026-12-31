import { useEffect } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useScrollJumpCover } from './useScrollJumpCover.ts';
import type { ScreenChangeCover } from './useScrollJumpCover.ts';
import { MOTION_MODES } from '../constants/appearance/motion.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../utils/visuals/motionPreference.ts';

const HEADER = { top: 10, height: 100 };
const BAR = { top: 120, height: 80 };
const BODY = { top: 220, height: 900 };

let cover: ScreenChangeCover;
let bodyGap = 0;

const Harness = ({ to, from }: { to: number; from?: number }) => {
  const { headerRef, veilRef, coverScrollJump, screenChangeCover } =
    useScrollJumpCover();
  useEffect(() => {
    cover = screenChangeCover;
  }, [screenChangeCover]);
  return (
    <div>
      <div ref={veilRef} data-testid="veil">
        <div data-testid="old-backdrop" />
      </div>
      <div ref={headerRef} data-testid="header" />
      <div data-testid="bar" />
      <div data-testid="body" />
      <button
        type="button"
        onClick={() => {
          bodyGap = coverScrollJump(
            to,
            {
              bar: screen.getByTestId('bar'),
              body: screen.getByTestId('body'),
            },
            from
          );
        }}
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
        const box =
          { bar: BAR, body: BODY }[this.getAttribute('data-testid') ?? ''] ??
          HEADER;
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

  const rollOf = (testId: string) =>
    framesOf(testId)?.map(({ transform }) => transform);

  it('rolls the header, the bar and the body to the top as one sheet', () => {
    jump(150, 0);

    expect(scrollY).toBe(0);
    ['header', 'bar', 'body'].forEach((part) => {
      expect(framesOf(part)).toEqual([
        { transform: 'translateY(-150px)' },
        { transform: 'translateY(0px)' },
      ]);
    });
    expect(bodyGap).toBe(0);
    const timings = animate.mock.calls.map(([, timing]) => timing);
    expect(new Set(timings.map((timing) => JSON.stringify(timing))).size).toBe(
      1
    );
  });

  it('rolls only the last stretch of a long jump back down', () => {
    jump(0, 2000);

    // The bars leave from where they were; the body arrives where it belongs, and
    // its caller holds the leaving view back by the rest.
    expect(rollOf('header')).toEqual([
      'translateY(2000px)',
      'translateY(1520px)',
    ]);
    expect(rollOf('body')).toEqual(['translateY(480px)', 'translateY(0px)']);
    expect(bodyGap).toBe(1520);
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

    expect(rollOf('bar')![0]).toBe('translateY(-150px)');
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
    expect(framesOf('body')).toBeUndefined();
    expect(bodyGap).toBe(-150);

    animate.mockClear();
    setMotionMode(MOTION_MODES.OFF);
    scrollY = 150;
    act(() => screen.getByRole('button').click());
    expect(scrollY).toBe(0);
    expect(animate).not.toHaveBeenCalled();
  });

  describe('screen changes', () => {
    const leaveFrom = (scrolledBy: number) => {
      scrollY = scrolledBy;
      render(<Harness to={0} />);
      act(() => cover.start(scrolledBy));
    };
    const headerStyle = () => screen.getByTestId('header').style;
    const veilStyle = () => screen.getByTestId('veil').style;

    it('brings a header that is out of view in with the next screen', () => {
      leaveFrom(150);

      cover.follow(0.25, false);
      expect(headerStyle().translate).toBe('0 150px');
      expect(headerStyle().transform).toBe('translateX(calc(75% + 24px))');
      cover.follow(-0.25, false);
      expect(headerStyle().transform).toBe('translateX(calc(-75% + -24px))');

      cover.follow(-1, true);
      expect(framesOf('header')).toEqual([
        { transform: 'translateX(calc(-75% + -24px))' },
        { transform: 'translateX(calc(0% + 0px))' },
      ]);
      expect(scrollY).toBe(150);
    });

    it('lets the header finish by itself when the page lands early', () => {
      const flight = { onfinish: null, cancel: vi.fn(), playState: 'running' };
      animate.mockImplementation(() => flight as never);
      leaveFrom(150);
      cover.follow(0.25, false);
      cover.follow(1, true);

      cover.land();
      expect(scrollY).toBe(0);
      // The page's offset is gone, the motion goes on, and a finger that drags
      // the carousel meanwhile does not take it along.
      expect(headerStyle().translate).toBe('');
      cover.follow(0.5, false);
      expect(headerStyle().transform).toBe('translateX(calc(0% + 0px))');

      act(() => (flight.onfinish as unknown as () => void)());
      expect(headerStyle().transform).toBe('');
    });

    it('comes from the side of a tapped tab', () => {
      leaveFrom(150);
      cover.follow(-1, true);
      expect(framesOf('header')![0]).toEqual({
        transform: 'translateX(calc(-100% + -32px))',
      });
    });

    it('glides a header down that is still partly in view', () => {
      leaveFrom(40);

      cover.follow(0.5, false);
      expect(headerStyle().transform).toBe('translateY(20px)');
      cover.follow(1, false);
      expect(headerStyle().transform).toBe('translateY(40px)');
      cover.land();
      expect(headerStyle().transform).toBe('');
    });

    it('blends in the backdrop at the top by the same position', () => {
      leaveFrom(150);

      cover.follow(0.25, false);
      expect(veilStyle()).toMatchObject({ top: '150px', opacity: '0.25' });
      cover.land();
      expect(veilStyle().visibility).toBe('hidden');
    });

    it('leaves nothing behind when the swipe is turned down', () => {
      leaveFrom(150);
      cover.follow(0.25, false);
      cover.cancel();
      expect(scrollY).toBe(150);

      expect(headerStyle().transform).toBe('');
      expect(headerStyle().translate).toBe('');
      expect(veilStyle()).toMatchObject({ visibility: 'hidden', opacity: '' });
    });
  });
});
