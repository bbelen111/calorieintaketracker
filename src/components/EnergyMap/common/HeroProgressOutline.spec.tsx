import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HeroProgressOutline } from './HeroProgressOutline';

type ChangeHandler = (event: { matches: boolean }) => void;

const getRects = (container: HTMLElement) => [
  container.querySelector('rect[data-part="track"]')!,
  container.querySelector('rect[data-part="progress"]')!,
];

const originalMatchMedia = window.matchMedia;

afterEach(() => {
  vi.restoreAllMocks();
  if (originalMatchMedia === undefined) {
    delete (window as Partial<Window>).matchMedia;
  } else {
    window.matchMedia = originalMatchMedia;
  }
});

describe('HeroProgressOutline', () => {
  it('falls back to the radius prop when host has no computed borderTopLeftRadius', () => {
    const { container } = render(
      <div className="relative">
        <HeroProgressOutline progress={50} radius={11} />
      </div>
    );

    for (const rect of getRects(container)) {
      expect(rect.getAttribute('rx')).toBe('11');
    }
  });

  it.each([
    [
      'bordered rounded-2xl tile (3px stroke)',
      { borderTopLeftRadius: '13.5px', borderTopWidth: '1px' },
      3,
      99,
      '11',
    ],
    [
      'bordered rounded-xl tracker day button (2px stroke)',
      { borderTopLeftRadius: '10.125px', borderTopWidth: '1px' },
      2,
      99,
      '8.125',
    ],
    [
      'borderless rounded-xl hero pill (3px stroke)',
      { borderTopLeftRadius: '10.125px', borderTopWidth: '0px' },
      3,
      99,
      '8.625',
    ],
  ])(
    'computes concentric rx from computed styles for %s',
    (_label, computedStyle, strokeWidth, fallbackRadius, expectedRx) => {
      vi.spyOn(window, 'getComputedStyle').mockReturnValue(
        computedStyle as CSSStyleDeclaration
      );

      const { container } = render(
        <div className="relative">
          <HeroProgressOutline
            progress={60}
            radius={fallbackRadius}
            strokeWidth={strokeWidth}
          />
        </div>
      );

      for (const rect of getRects(container)) {
        expect(rect.getAttribute('rx')).toBe(expectedRx);
      }
    }
  );

  it('clamps rx for full-round pill hosts using offsetWidth and offsetHeight', () => {
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      borderTopLeftRadius: '9999px',
      borderTopWidth: '0px',
    } as CSSStyleDeclaration);

    const { container, rerender } = render(<div className="relative" />);
    const host = container.firstChild!;
    Object.defineProperty(host, 'offsetWidth', {
      configurable: true,
      value: 120,
    });
    Object.defineProperty(host, 'offsetHeight', {
      configurable: true,
      value: 36,
    });

    // Mount inside the already-laid-out host (matching real browser layout).
    rerender(
      <div className="relative">
        <HeroProgressOutline progress={75} radius={8.625} strokeWidth={3} />
      </div>
    );

    for (const rect of getRects(container)) {
      expect(rect.getAttribute('rx')).toBe('16.5');
    }
  });

  it('re-measures when the 768px breakpoint media query changes', () => {
    let radiusValue = '10.125px';
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      () =>
        ({
          borderTopLeftRadius: radiusValue,
          borderTopWidth: '1px',
        }) as CSSStyleDeclaration
    );

    const listeners = new Set<ChangeHandler>();
    const removeEventListener = vi.fn(
      (event: string, handler: ChangeHandler) => {
        if (event === 'change') listeners.delete(handler);
      }
    );
    window.matchMedia = vi.fn(
      () =>
        ({
          matches: false,
          media: '(min-width: 768px)',
          addEventListener: (event: string, handler: ChangeHandler) => {
            if (event === 'change') listeners.add(handler);
          },
          removeEventListener,
        }) as unknown as MediaQueryList
    );

    const { container, unmount } = render(
      <div className="relative">
        <HeroProgressOutline progress={40} radius={8.125} strokeWidth={2} />
      </div>
    );

    for (const rect of getRects(container)) {
      expect(rect.getAttribute('rx')).toBe('8.125');
    }

    // Desktop breakpoint (17px root -> rounded-xl is 12.75px -> 12.75 - 1 - 1 = 10.75)
    radiusValue = '12.75px';
    act(() => {
      for (const listener of listeners) {
        listener({ matches: true });
      }
    });

    for (const rect of getRects(container)) {
      expect(rect.getAttribute('rx')).toBe('10.75');
    }

    unmount();
    expect(removeEventListener).toHaveBeenCalledTimes(1);
  });
});
