import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  NOTCH_TRANSITION,
  NotchedCardSurface,
  WEEK_PHASE_MS,
  buildNotchPaths,
  computeNotchGeometry,
} from './NotchedCardSurface';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('computeNotchGeometry', () => {
  it('returns null when cardWidth is non-positive or missing', () => {
    expect(
      computeNotchGeometry({ cardWidth: 0, padLeft: 20, activeIndex: 0 })
    ).toBeNull();
    expect(
      computeNotchGeometry({ cardWidth: -10, padLeft: 20, activeIndex: 0 })
    ).toBeNull();
  });

  it.each([
    ['narrow mobile (320px)', 320, 20.25, 13.5],
    ['mobile (390px)', 390, 20.25, 13.5],
    ['desktop (600px)', 600, 25.5, 17],
  ])(
    'centers middle day, keeps edge days symmetric and clear of corners at %s',
    (_label, cardWidth, padLeft, cornerRadius) => {
      const first = computeNotchGeometry({
        cardWidth,
        padLeft,
        cornerRadius,
        activeIndex: 0,
        count: 7,
      });
      const middle = computeNotchGeometry({
        cardWidth,
        padLeft,
        cornerRadius,
        activeIndex: 3,
        count: 7,
      });
      const last = computeNotchGeometry({
        cardWidth,
        padLeft,
        cornerRadius,
        activeIndex: 6,
        count: 7,
      });

      expect(middle!.activeCenterX).toBeCloseTo(cardWidth / 2, 5);
      expect(first!.activeCenterX + last!.activeCenterX).toBeCloseTo(
        cardWidth,
        5
      );
      expect(first!.activeCenterX - first!.halfWidth).toBeGreaterThanOrEqual(
        first!.cornerSpan
      );
      expect(last!.activeCenterX + last!.halfWidth).toBeLessThanOrEqual(
        cardWidth - last!.cornerSpan
      );

      // Consecutive days step translateX by exact column pitch.
      const step1 = computeNotchGeometry({
        cardWidth,
        padLeft,
        cornerRadius,
        activeIndex: 1,
        count: 7,
      });
      const step2 = computeNotchGeometry({
        cardWidth,
        padLeft,
        cornerRadius,
        activeIndex: 2,
        count: 7,
      });
      expect(step2!.translateX - step1!.translateX).toBeCloseTo(
        step1!.translateX - first!.translateX,
        5
      );
    }
  );
});

describe('buildNotchPaths', () => {
  it('builds a rounded trapezoid with a flat ceiling at depthFactor=1 and flattens at depthFactor=0', () => {
    const geom = computeNotchGeometry({
      cardWidth: 390,
      padLeft: 20.25,
      cornerRadius: 13.5,
      activeIndex: 3,
      count: 7,
    });

    const full = buildNotchPaths(geom!, 1);
    expect(full.yPeak).toBe(full.yBottom - geom!.notchDepth);
    expect(full.topHalfWidth).toBeGreaterThan(0);
    expect(full.curvePath).toContain(
      `L ${geom!.notchCenterX + full.topHalfWidth} ${full.yPeak}`
    );

    const flat = buildNotchPaths(geom!, 0);
    expect(flat.yPeak).toBe(flat.yBottom);
    expect(flat.borderPath).toContain(
      `L ${geom!.notchCenterX + flat.topHalfWidth} ${flat.yBottom}`
    );
  });
});

describe('NotchedCardSurface', () => {
  it('renders fallback surface when host has zero clientWidth', () => {
    render(
      <div className="relative p-6">
        <NotchedCardSurface activeIndex={3} weekKey={null} />
      </div>
    );
    expect(
      screen.getByTestId('tracker-header-surface-fallback')
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('tracker-header-notch')
    ).not.toBeInTheDocument();
  });

  it('measures parentElement on initial mount, updates translate3d on day change, and respects reducedMotion', () => {
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockReturnValue(328);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element === document.documentElement) {
        return { fontSize: '13.5px' } as CSSStyleDeclaration;
      }
      return {
        paddingLeft: '20.25px',
        paddingRight: '20.25px',
      } as CSSStyleDeclaration;
    });

    const renderView = (activeIndex: number, reducedMotion = false) => (
      <div className="relative p-6">
        <NotchedCardSurface
          activeIndex={activeIndex}
          weekKey={null}
          reducedMotion={reducedMotion}
        />
      </div>
    );

    const { rerender } = render(renderView(1));

    const notch = screen.getByTestId('tracker-header-notch');
    expect(notch).toHaveAttribute('data-active-index', '1');
    const firstTransform = notch.style.transform;
    expect(firstTransform).toMatch(/^translate3d\(-?\d+(\.\d+)?px, 0, 0\)$/);
    expect(notch.style.transition).toBe(NOTCH_TRANSITION);

    rerender(renderView(5));
    const movedNotch = screen.getByTestId('tracker-header-notch');
    expect(movedNotch).toHaveAttribute('data-active-index', '5');
    expect(movedNotch.style.transform).not.toBe(firstTransform);

    rerender(renderView(5, true));
    expect(screen.getByTestId('tracker-header-notch').style.transition).toBe(
      'none'
    );
  });

  it('flattens to straight at the week-change midpoint and rises back by 400ms', () => {
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockReturnValue(328);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element === document.documentElement) {
        return { fontSize: '13.5px' } as CSSStyleDeclaration;
      }
      return {
        paddingLeft: '20.25px',
        paddingRight: '20.25px',
      } as CSSStyleDeclaration;
    });

    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    let nextRafId = 1;
    const rafCallbacks = new Map();
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafCallbacks.delete(id);
    });

    const flushFrame = (timestamp: number) => {
      now = timestamp;
      const pending = [...rafCallbacks.entries()];
      rafCallbacks.clear();
      act(() => {
        for (const [, cb] of pending) {
          cb(timestamp);
        }
      });
    };

    const { container, rerender } = render(
      <div className="relative p-6">
        <NotchedCardSurface activeIndex={2} weekKey="2026-12-06" />
      </div>
    );

    const borderPath = container.querySelector(
      'path[data-part="notch-border"]'
    );
    const glowPath = container.querySelector('path[data-part="notch-glow"]');
    const initialBorderD = borderPath!.getAttribute('d');
    expect(glowPath!.getAttribute('stroke-opacity')).toBe('1');

    // Change week -> schedules flatten-and-rise rAF loop.
    rerender(
      <div className="relative p-6">
        <NotchedCardSurface activeIndex={2} weekKey="2026-12-13" />
      </div>
    );
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Start frame at t = 1000, then advance to midpoint (t = 1000 + WEEK_PHASE_MS).
    flushFrame(1000);
    flushFrame(1000 + WEEK_PHASE_MS);

    expect(glowPath!.getAttribute('stroke-opacity')).toBe('0');
    expect(borderPath!.getAttribute('d')).not.toBe(initialBorderD);
    // At midpoint, peak y equals yBottom (14.5 for cornerSpan 15).
    expect(borderPath!.getAttribute('d')).not.toContain(' 4.5 ');

    // Advance to end of enter phase (t = 1000 + WEEK_PHASE_MS * 2).
    flushFrame(1000 + WEEK_PHASE_MS * 2);

    expect(glowPath!.getAttribute('stroke-opacity')).toBe('1');
    expect(borderPath!.getAttribute('d')).toBe(initialBorderD);
  });

  it('skips week-change rAF animation when reducedMotion is true', () => {
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockReturnValue(328);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
      if (element === document.documentElement) {
        return { fontSize: '13.5px' } as CSSStyleDeclaration;
      }
      return {
        paddingLeft: '20.25px',
        paddingRight: '20.25px',
      } as CSSStyleDeclaration;
    });
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

    const { rerender } = render(
      <div className="relative p-6">
        <NotchedCardSurface
          activeIndex={2}
          weekKey="2026-12-06"
          reducedMotion
        />
      </div>
    );

    rerender(
      <div className="relative p-6">
        <NotchedCardSurface
          activeIndex={4}
          weekKey="2026-12-13"
          reducedMotion
        />
      </div>
    );

    expect(rafSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('tracker-header-notch')).toHaveAttribute(
      'data-active-index',
      '4'
    );
  });
});
