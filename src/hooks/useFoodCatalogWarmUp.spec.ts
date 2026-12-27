import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFoodCatalogWarmUp } from './useFoodCatalogWarmUp.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { warmUpFoodCatalog } from '../services/foodCatalog.ts';

vi.mock('../services/foodCatalog.ts', () => ({
  warmUpFoodCatalog: vi.fn(async () => undefined),
}));

const setStoreLoaded = (isLoaded: boolean) => {
  act(() => {
    useEnergyMapStore.setState({ isLoaded });
  });
};

const advanceUntilWarmUp = async () => {
  // WARM_UP_DELAY_MS, then the idle fallback (jsdom has no
  // requestIdleCallback, so the hook degrades to setTimeout(0)). runAll
  // covers the timer created during the advance plus the dynamic-import
  // microtask chain behind it.
  await act(async () => {
    await vi.runAllTimersAsync();
  });
  await act(async () => {
    await Promise.resolve();
  });
};

describe('useFoodCatalogWarmUp', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setStoreLoaded(false);
    vi.mocked(warmUpFoodCatalog).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    setStoreLoaded(false);
  });

  it('does not warm up before the store hydrates', async () => {
    renderHook(() => useFoodCatalogWarmUp());

    await advanceUntilWarmUp();

    expect(warmUpFoodCatalog).not.toHaveBeenCalled();
  });

  it('warms the catalog up once, after hydration and an idle delay', async () => {
    renderHook(() => useFoodCatalogWarmUp());

    setStoreLoaded(true);
    await advanceUntilWarmUp();

    expect(warmUpFoodCatalog).toHaveBeenCalledTimes(1);

    // A remount (or a second call site) must not schedule a second warm-up:
    // the module-scoped guard keeps it once per page load.
    renderHook(() => useFoodCatalogWarmUp());
    setStoreLoaded(true);
    await advanceUntilWarmUp();

    expect(warmUpFoodCatalog).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending warm-up on unmount before the delay elapses', async () => {
    const { unmount } = renderHook(() => useFoodCatalogWarmUp());

    setStoreLoaded(true);
    await vi.advanceTimersByTimeAsync(1000); // less than WARM_UP_DELAY_MS
    unmount();
    await advanceUntilWarmUp();

    expect(warmUpFoodCatalog).not.toHaveBeenCalled();
  });

  it('cancels a scheduled idle callback with window as receiver on unmount', async () => {
    vi.resetModules();

    const originalRequestIdleCallback = window.requestIdleCallback;
    const originalCancelIdleCallback = window.cancelIdleCallback;
    const cancelSpy = vi.fn(function (this: unknown, id: number) {
      if (this !== window) {
        throw new TypeError('Illegal invocation');
      }
      return id;
    });
    window.requestIdleCallback = vi.fn(() => 42);
    window.cancelIdleCallback = cancelSpy;

    try {
      const { useFoodCatalogWarmUp: useFreshWarmUp } =
        await import('./useFoodCatalogWarmUp.ts');
      const { useEnergyMapStore: freshStore } =
        await import('../store/useEnergyMapStore.ts');

      const { unmount } = renderHook(() => useFreshWarmUp());

      act(() => {
        freshStore.setState({ isLoaded: true });
      });

      await vi.advanceTimersByTimeAsync(2500);
      expect(window.requestIdleCallback).toHaveBeenCalledTimes(1);

      expect(() => unmount()).not.toThrow();
      expect(cancelSpy).toHaveBeenCalledWith(42);
    } finally {
      if (originalRequestIdleCallback === undefined) {
        delete (window as Partial<Window>).requestIdleCallback;
      } else {
        window.requestIdleCallback = originalRequestIdleCallback;
      }
      if (originalCancelIdleCallback === undefined) {
        delete (window as Partial<Window>).cancelIdleCallback;
      } else {
        window.cancelIdleCallback = originalCancelIdleCallback;
      }
    }
  });
});
