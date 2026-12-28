import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useElementSize } from './useElementSize.ts';

type FakeEntry = { contentRect: { width: number; height: number } };
interface FakeObserver {
  callback: (entries: FakeEntry[]) => void;
  observed: Element[];
  disconnected: boolean;
}

const Harness = ({ mounted }: { mounted: boolean }) => {
  const { ref, width, height, mountCount } = useElementSize();
  return (
    <div>
      <span data-testid="metrics">{`${width}x${height}#${mountCount}`}</span>
      {mounted ? <div ref={ref} data-testid="box" /> : null}
    </div>
  );
};

describe('useElementSize', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('measures a conditionally mounted element, tracks ResizeObserver updates, and re-observes across remounts', () => {
    let currentWidth = 380;
    let currentHeight = 520;
    const observers: FakeObserver[] = [];

    vi.stubGlobal(
      'ResizeObserver',
      class {
        declare callback: FakeObserver['callback'];
        declare observed: Element[];
        declare disconnected: boolean;
        constructor(callback: FakeObserver['callback']) {
          this.callback = callback;
          this.observed = [];
          this.disconnected = false;
          observers.push(this);
        }
        observe(target: Element) {
          this.observed.push(target);
        }
        disconnect() {
          this.disconnected = true;
        }
      }
    );
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockImplementation(() => currentWidth);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientHeight',
      'get'
    ).mockImplementation(() => currentHeight);

    const { rerender } = render(<Harness mounted={false} />);
    expect(screen.getByTestId('metrics')).toHaveTextContent('0x0#0');
    expect(observers).toHaveLength(0);

    // 0 -> 1: container mounts while host stays open
    rerender(<Harness mounted />);
    expect(screen.getByTestId('metrics')).toHaveTextContent('380x520#1');
    expect(observers).toHaveLength(1);
    expect(observers[0].observed).toEqual([screen.getByTestId('box')]);
    expect(observers[0].disconnected).toBe(false);

    // ResizeObserver delivers updated dimensions (fractional values rounded)
    act(() => {
      observers[0].callback([{ contentRect: { width: 412.4, height: 610.6 } }]);
    });
    expect(screen.getByTestId('metrics')).toHaveTextContent('412x611#1');

    // Transient 0x0 reports do not clobber valid measurements
    act(() => {
      observers[0].callback([{ contentRect: { width: 0, height: 0 } }]);
    });
    expect(screen.getByTestId('metrics')).toHaveTextContent('412x611#1');

    // 1 -> 0: detaching disconnects the active observer
    rerender(<Harness mounted={false} />);
    expect(observers[0].disconnected).toBe(true);

    // 0 -> 1 again: remount measures fresh dimensions and attaches a new observer
    currentWidth = 440;
    currentHeight = 640;
    rerender(<Harness mounted />);
    expect(screen.getByTestId('metrics')).toHaveTextContent('440x640#2');
    expect(observers).toHaveLength(2);
    expect(observers[1].observed).toEqual([screen.getByTestId('box')]);
    expect(observers[1].disconnected).toBe(false);
  });

  it('falls back to clientWidth/clientHeight and window resize when ResizeObserver is unavailable', () => {
    let currentWidth = 360;
    let currentHeight = 480;

    vi.stubGlobal('ResizeObserver', undefined);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockImplementation(() => currentWidth);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientHeight',
      'get'
    ).mockImplementation(() => currentHeight);

    const { rerender, unmount } = render(<Harness mounted={false} />);
    expect(screen.getByTestId('metrics')).toHaveTextContent('0x0#0');

    rerender(<Harness mounted />);
    expect(screen.getByTestId('metrics')).toHaveTextContent('360x480#1');

    currentWidth = 420;
    currentHeight = 560;
    act(() => {
      window.dispatchEvent(new window.Event('resize'));
    });
    expect(screen.getByTestId('metrics')).toHaveTextContent('420x560#1');

    unmount();
    // Listener cleaned up on unmount: firing resize afterwards does not throw
    currentWidth = 500;
    window.dispatchEvent(new window.Event('resize'));
  });

  it('starts at the last measured size when given a cache key', () => {
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientWidth',
      'get'
    ).mockReturnValue(390);
    vi.spyOn(
      window.HTMLElement.prototype,
      'clientHeight',
      'get'
    ).mockReturnValue(500);
    const widths: number[] = [];
    const Chart = ({ cacheKey }: { cacheKey: string }) => {
      const { ref, width } = useElementSize(cacheKey);
      widths.push(width);
      return <div ref={ref} />;
    };

    render(<Chart cacheKey="chart-a" />).unmount();
    expect(widths[0]).toBe(0);

    widths.length = 0;
    render(<Chart cacheKey="chart-a" />).unmount();
    expect(new Set(widths)).toEqual(new Set([390]));

    widths.length = 0;
    render(<Chart cacheKey="chart-b" />).unmount();
    expect(widths[0]).toBe(0);
  });
});
