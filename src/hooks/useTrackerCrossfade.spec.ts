import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAnimatedModal } from './useAnimatedModal.ts';
import {
  TRACKER_SWITCH_BACKSTOP_MS,
  useTrackerCrossfade,
} from './useTrackerCrossfade.ts';
import type { Overrides } from '../tests/types.ts';

type Options = Parameters<typeof useTrackerCrossfade>[0];

const createDeferred = () => {
  let resolve!: (value?: unknown) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

const renderCrossfade = (overrides: Overrides<Options> = {}) => {
  const preloadWeight =
    overrides.preloadWeight ?? vi.fn(() => Promise.resolve());
  const preloadBodyFat =
    overrides.preloadBodyFat ?? vi.fn(() => Promise.resolve());
  const onOpenWeight = overrides.onOpenWeight ?? vi.fn();
  const onOpenBodyFat = overrides.onOpenBodyFat ?? vi.fn();

  const view = renderHook(() => {
    const weightModal = useAnimatedModal();
    const bodyFatModal = useAnimatedModal();
    const crossfade = useTrackerCrossfade({
      weightModal,
      bodyFatModal,
      preloadWeight,
      preloadBodyFat,
      onOpenWeight,
      onOpenBodyFat,
    });
    return { weightModal, bodyFatModal, crossfade };
  });

  return {
    ...view,
    preloadWeight,
    preloadBodyFat,
    onOpenWeight,
    onOpenBodyFat,
  };
};

describe('useTrackerCrossfade', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens trackers without fadeIn and calls onOpen callbacks', () => {
    const { result, onOpenWeight, onOpenBodyFat } = renderCrossfade();

    act(() => {
      result.current.crossfade.openWeight();
    });
    expect(onOpenWeight).toHaveBeenCalledTimes(1);
    expect(result.current.weightModal.isOpen).toBe(true);
    expect(result.current.crossfade.fadeIn.weight).toBe(false);

    act(() => {
      result.current.crossfade.openBodyFat();
    });
    expect(onOpenBodyFat).toHaveBeenCalledTimes(1);
    expect(result.current.bodyFatModal.isOpen).toBe(true);
    expect(result.current.crossfade.fadeIn.bodyFat).toBe(false);
  });

  it('crossfades across repeated Weight <-> Body Fat switches without stripping outgoing fadeIn', async () => {
    const { result } = renderCrossfade();

    act(() => {
      result.current.crossfade.openWeight();
    });
    expect(result.current.crossfade.fadeIn).toEqual({
      weight: false,
      bodyFat: false,
    });

    await act(async () => {
      result.current.crossfade.switchToBodyFat();
      await flushMicrotasks();
    });

    expect(result.current.weightModal.isOpen).toBe(true);
    expect(result.current.bodyFatModal.isOpen).toBe(true);
    expect(result.current.crossfade.fadeIn).toEqual({
      weight: false,
      bodyFat: true,
    });

    act(() => result.current.crossfade.handleBodyFatEntered());
    expect(result.current.weightModal.isOpen).toBe(false);
    expect(result.current.bodyFatModal.isOpen).toBe(true);
    expect(result.current.crossfade.fadeIn.bodyFat).toBe(true);

    await act(async () => {
      result.current.crossfade.switchToWeight();
      await flushMicrotasks();
    });
    expect(result.current.crossfade.fadeIn).toEqual({
      weight: true,
      bodyFat: true,
    });
    expect(result.current.weightModal.isOpen).toBe(true);
    expect(result.current.bodyFatModal.isOpen).toBe(true);

    act(() => result.current.crossfade.handleWeightEntered());
    expect(result.current.bodyFatModal.isOpen).toBe(false);
    expect(result.current.weightModal.isOpen).toBe(true);
  });

  it('ignores re-entrant taps while switching or when target is already open', async () => {
    const { result, preloadBodyFat } = renderCrossfade();

    act(() => {
      result.current.crossfade.openWeight();
    });

    await act(async () => {
      result.current.crossfade.switchToBodyFat();
      await flushMicrotasks();
    });
    expect(preloadBodyFat).toHaveBeenCalledTimes(1);

    // The crossfade is still playing -> ignore re-entrant tap.
    await act(async () => {
      result.current.crossfade.switchToWeight();
      result.current.crossfade.switchToBodyFat();
      await flushMicrotasks();
    });
    expect(preloadBodyFat).toHaveBeenCalledTimes(1);

    act(() => result.current.crossfade.handleBodyFatEntered());

    // If both are open manually, switching is ignored.
    act(() => {
      result.current.crossfade.openWeight();
    });
    await act(async () => {
      result.current.crossfade.switchToBodyFat();
      await flushMicrotasks();
    });
    expect(preloadBodyFat).toHaveBeenCalledTimes(1);
  });

  it('degrades cleanly when lazy preload rejects', async () => {
    const preloadBodyFat = vi.fn(() =>
      Promise.reject(new Error('Chunk load failed'))
    );
    const { result } = renderCrossfade({ preloadBodyFat });

    act(() => {
      result.current.crossfade.openWeight();
    });

    await act(async () => {
      result.current.crossfade.switchToBodyFat();
      await flushMicrotasks();
    });

    expect(result.current.bodyFatModal.isOpen).toBe(true);
    expect(result.current.crossfade.fadeIn.bodyFat).toBe(true);

    act(() => {
      vi.advanceTimersByTime(TRACKER_SWITCH_BACKSTOP_MS);
    });
    expect(result.current.weightModal.isOpen).toBe(false);
  });

  it('keeps the outgoing tracker mounted until the incoming one has entered', async () => {
    const { result } = renderCrossfade();

    act(() => result.current.crossfade.openWeight());
    // An ordinary opening must not disturb anything.
    act(() => result.current.crossfade.handleWeightEntered());
    expect(result.current.weightModal.isOpen).toBe(true);

    await act(async () => {
      result.current.crossfade.switchToBodyFat();
      await flushMicrotasks();
    });
    // A slow phone: the fade is long overdue but has not finished.
    act(() => {
      vi.advanceTimersByTime(TRACKER_SWITCH_BACKSTOP_MS - 1);
    });
    expect(result.current.weightModal.isOpen).toBe(true);

    act(() => result.current.crossfade.handleBodyFatEntered());
    expect(result.current.weightModal.isOpen).toBe(false);
    expect(result.current.bodyFatModal.isOpen).toBe(true);
  });

  it('closes both trackers when the user leaves mid-crossfade', async () => {
    const { result } = renderCrossfade();

    act(() => result.current.crossfade.openWeight());
    await act(async () => {
      result.current.crossfade.switchToBodyFat();
      await flushMicrotasks();
    });
    act(() => result.current.crossfade.closeBodyFat());
    expect(result.current.weightModal.isClosing).toBe(true);
    expect(result.current.bodyFatModal.isClosing).toBe(true);

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(result.current.weightModal.isOpen).toBe(false);
    expect(result.current.bodyFatModal.isOpen).toBe(false);
  });

  it('cancels pending switch when source tracker is closed during preload', async () => {
    const deferred = createDeferred();
    const { result } = renderCrossfade({
      preloadBodyFat: vi.fn(() => deferred.promise),
    });

    act(() => {
      result.current.crossfade.openWeight();
    });
    act(() => {
      result.current.crossfade.switchToBodyFat();
    });
    act(() => {
      result.current.crossfade.closeWeight();
    });

    await act(async () => {
      deferred.resolve!();
      await flushMicrotasks();
    });

    expect(result.current.bodyFatModal.isOpen).toBe(false);
    expect(result.current.weightModal.isClosing).toBe(true);
  });

  it('clears pending crossfade timer and invalidates preload on unmount', async () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const deferred = createDeferred();
    const { result, unmount } = renderCrossfade({
      preloadBodyFat: vi.fn(() => deferred.promise),
    });

    act(() => {
      result.current.crossfade.openWeight();
    });
    await act(async () => {
      result.current.crossfade.switchToBodyFat();
      deferred.resolve!();
      await flushMicrotasks();
    });

    unmount();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });
});
