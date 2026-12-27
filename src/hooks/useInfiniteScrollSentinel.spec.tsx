import React, { useRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useInfiniteScrollSentinel } from './useInfiniteScrollSentinel';

type ObserverCallback = (entries: { isIntersecting: boolean }[]) => void;

const Harness = ({
  enabled = true,
  resetKey = 0,
  onLoadMore,
}: {
  enabled?: boolean;
  resetKey?: number;
  onLoadMore: () => void;
}) => {
  const scrollContainerRef = useRef(null);
  const sentinelRef = useRef(null);

  useInfiniteScrollSentinel({
    scrollContainerRef,
    sentinelRef,
    onLoadMore,
    enabled,
    resetKey,
  });

  return (
    <div data-testid="scroller" ref={scrollContainerRef}>
      <div data-testid="sentinel" ref={sentinelRef} />
    </div>
  );
};

const installFakeIntersectionObserver = () => {
  const instances: FakeIntersectionObserver[] = [];

  class FakeIntersectionObserver {
    declare callback: ObserverCallback;
    declare options: unknown;
    declare observed: Element[];
    declare disconnected: boolean;

    constructor(callback: ObserverCallback, options: unknown) {
      this.callback = callback;
      this.options = options;
      this.observed = [];
      this.disconnected = false;
      instances.push(this);
    }

    observe(target: Element) {
      this.observed.push(target);
    }

    disconnect() {
      this.disconnected = true;
    }

    trigger(isIntersecting: boolean) {
      this.callback([{ isIntersecting }]);
    }
  }

  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  return instances;
};

describe('useInfiniteScrollSentinel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('triggers onLoadMore once when the sentinel intersects and disconnects on cleanup', () => {
    const instances = installFakeIntersectionObserver();
    const onLoadMore = vi.fn();

    const { unmount } = render(<Harness onLoadMore={onLoadMore} />);

    expect(instances).toHaveLength(1);
    act(() => {
      instances[0].trigger(false);
    });
    expect(onLoadMore).not.toHaveBeenCalled();

    act(() => {
      instances[0].trigger(true);
      instances[0].trigger(true);
    });
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    unmount();
    expect(instances[0].disconnected).toBe(true);
  });

  it('re-arms when resetKey changes after an in-memory batch reveal', () => {
    const instances = installFakeIntersectionObserver();
    const onLoadMore = vi.fn();

    const { rerender } = render(
      <Harness onLoadMore={onLoadMore} resetKey={1} />
    );

    act(() => {
      instances[0].trigger(true);
    });
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(<Harness onLoadMore={onLoadMore} resetKey={2} />);
    expect(instances[0].disconnected).toBe(true);
    expect(instances).toHaveLength(2);

    act(() => {
      instances[1].trigger(true);
    });
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('does not observe when disabled', () => {
    const instances = installFakeIntersectionObserver();
    const onLoadMore = vi.fn();

    render(<Harness enabled={false} onLoadMore={onLoadMore} />);

    expect(instances).toHaveLength(0);
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('falls back to scroll proximity when IntersectionObserver is unavailable', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      (cb as () => void)();
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    const onLoadMore = vi.fn();
    const { getByTestId, rerender } = render(
      <Harness onLoadMore={onLoadMore} enabled={false} />
    );
    const scroller = getByTestId('scroller');

    Object.defineProperty(scroller, 'scrollHeight', {
      configurable: true,
      value: 1200,
    });
    Object.defineProperty(scroller, 'clientHeight', {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      value: 0,
      writable: true,
    });

    rerender(<Harness onLoadMore={onLoadMore} enabled />);
    expect(onLoadMore).not.toHaveBeenCalled();

    scroller.scrollTop = 650;
    fireEvent.scroll(scroller);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });
});
