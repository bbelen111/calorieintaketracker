import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useModalWarmUp } from './useModalWarmUp.ts';
import { useEnergyMapStore } from '../store/useEnergyMapStore.ts';
import { lazyModal } from '../utils/lazyModal.ts';

const setStoreLoaded = (isLoaded: boolean) =>
  act(() => useEnergyMapStore.setState({ isLoaded }));

describe('useModalWarmUp', () => {
  const loads: string[] = [];
  const define = (name: string, load = async () => () => null) =>
    lazyModal(() => {
      loads.push(name);
      return load();
    });

  // One failure in the middle must not stop the ones after it.
  define('broken', async () => {
    throw new Error('chunk failed');
  });
  define('rest');
  const first = [define('priority').preload];

  beforeEach(() => {
    vi.useFakeTimers();
    setStoreLoaded(false);
    loads.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    setStoreLoaded(false);
  });

  it('waits for hydration, and stops when unmounted', async () => {
    const { unmount } = renderHook(() => useModalWarmUp(first));
    await vi.runAllTimersAsync();
    expect(loads).toEqual([]);

    setStoreLoaded(true);
    unmount();
    await vi.runAllTimersAsync();
    expect(loads).toEqual([]);
  });

  it('loads the priority modals first, then every other one', async () => {
    renderHook(() => useModalWarmUp(first));
    setStoreLoaded(true);
    await vi.runAllTimersAsync();

    expect(loads).toEqual(['priority', 'broken', 'rest']);
  });
});
