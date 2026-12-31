import { useRef } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { whenCarouselRests } from '../utils/visuals/carouselRest.ts';
import { useSwipeableScreens } from './useSwipeableScreens.ts';
import type { ScreenChangeCover } from './useScrollJumpCover.ts';
import {
  CAROUSEL_SETTLE_MS,
  SCREEN_DRAG_DURATION_ANIMATED,
  SCREEN_DRAG_DURATION_INSTANT,
  SCREEN_DRAG_DURATION_VAR,
  SCREEN_DRAG_PROGRESS_VAR,
  EDGE_RESISTANCE,
  SLIDE_SETTLE_TRANSITION,
  buildSlideTransform,
} from '../utils/visuals/carouselLoop.ts';
import {
  registerCarouselDragVarSink,
  resetCarouselDragVars,
} from '../utils/visuals/carouselDragVars.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../utils/visuals/motionPreference.ts';

const createCover = () => ({
  start: vi.fn(),
  follow: vi.fn(),
  land: vi.fn(),
  cancel: vi.fn(),
});

type CarouselApi = ReturnType<typeof useSwipeableScreens>;
interface HarnessProps {
  onApi: (api: CarouselApi) => void;
  initialScreen?: number;
  loop?: boolean;
  screenKeys?: readonly string[];
  screenChangeCover?: ScreenChangeCover;
}

const SCREEN_COUNT = 5;

const KEYS = ['a', 'b', 'c', 'd', 'e'];

const CarouselHarness = ({
  onApi,
  initialScreen = 2,
  loop,
  screenKeys,
  screenChangeCover,
}: HarnessProps) => {
  const viewportRef = useRef(null);
  const api = useSwipeableScreens(SCREEN_COUNT, viewportRef, initialScreen, {
    loop,
    screenKeys,
    screenChangeCover,
  } as Parameters<typeof useSwipeableScreens>[3]);

  onApi(api);

  return (
    <div ref={viewportRef} data-testid="viewport" {...api.handlers}>
      {(screenKeys ?? KEYS).map((key, index) => (
        <div
          key={key}
          data-testid={`slide-${index}`}
          data-screen={key}
          className="carousel-slide"
          {...api.getSlideProps(index)}
        />
      ))}
    </div>
  );
};

describe('useSwipeableScreens', () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeAll(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });

  afterAll(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  afterEach(() => {
    resetMotionMode();
    resetCarouselDragVars();
    vi.useRealTimers();
  });

  it.each(['full', 'reduced', 'off'])(
    'keeps tab-switch settles smoothly animated when motion mode is %s',
    (mode) => {
      vi.useFakeTimers();
      setMotionMode(mode);

      const sink = document.createElement('div');
      const unregisterSink = registerCarouselDragVarSink(sink);

      let latestApi!: CarouselApi;
      const { getByTestId } = render(
        <CarouselHarness
          initialScreen={2}
          onApi={(api) => {
            latestApi = api;
          }}
        />
      );

      act(() => {
        latestApi.goToScreen(3);
      });

      // Non-teleporting slides receive the compositor settle transition and the
      // drag-linked chrome receives the matching settle duration.
      expect(getByTestId('slide-2').style.transition).toBe(
        SLIDE_SETTLE_TRANSITION
      );
      expect(getByTestId('slide-3').style.transition).toBe(
        SLIDE_SETTLE_TRANSITION
      );
      expect(sink.style.getPropertyValue(SCREEN_DRAG_DURATION_VAR)).toBe(
        SCREEN_DRAG_DURATION_ANIMATED
      );
      expect(latestApi!.visibleScreen).toBe(3);

      // After the settle window lands, normalization writes instant resting state.
      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });

      expect(latestApi!.currentScreen).toBe(3);
      expect(sink.style.getPropertyValue(SCREEN_DRAG_DURATION_VAR)).toBe(
        SCREEN_DRAG_DURATION_INSTANT
      );

      unregisterSink();
    }
  );

  /** Mount the harness against a 400px viewport with a registered var sink. */
  const mountCarousel = (props: Partial<HarnessProps> = {}) => {
    vi.useFakeTimers();
    const sink = document.createElement('div');
    registerCarouselDragVarSink(sink);

    const state: { api: CarouselApi | null } = { api: null };
    const element = (overrides: Partial<HarnessProps> = {}) => (
      <CarouselHarness
        {...props}
        {...overrides}
        onApi={(api) => {
          state.api = api;
        }}
      />
    );
    const view = render(element());
    Object.defineProperty(view.getByTestId('viewport'), 'clientWidth', {
      configurable: true,
      value: 400,
    });

    return {
      state,
      view,
      rerender: (overrides: Partial<HarnessProps>) =>
        view.rerender(element(overrides)),
      progress: () =>
        Number(sink.style.getPropertyValue(SCREEN_DRAG_PROGRESS_VAR)),
      transformOf: (key: string) =>
        view.container.querySelector<HTMLElement>(`[data-screen="${key}"]`)!
          .style.transform,
    };
  };

  const drag = (viewport: HTMLElement, fromX: number, toX: number) => {
    act(() => {
      fireEvent.mouseDown(viewport, {
        button: 0,
        clientX: fromX,
        clientY: 100,
      });
      fireEvent.mouseMove(viewport, { clientX: toX, clientY: 101 });
      vi.advanceTimersByTime(20);
    });
  };

  const release = (viewport: HTMLElement) => {
    act(() => {
      fireEvent.mouseUp(viewport);
    });
    act(() => {
      vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
    });
  };

  describe('with the loop off', () => {
    it('lays the screens out as a track with two ends', () => {
      const { transformOf } = mountCarousel({ initialScreen: 0, loop: false });

      // The last screen waits four slides to the right instead of peeking in
      // from the left.
      expect(transformOf('e')).toBe(buildSlideTransform(4, 4));
    });

    it('resists a drag past the first screen and springs back', () => {
      const { state, view, progress, transformOf } = mountCarousel({
        initialScreen: 0,
        loop: false,
      });
      const viewport = view.getByTestId('viewport');

      drag(viewport, 50, 350);

      // 300px over a 368px stride, damped to 30%.
      const overshoot = (300 / 368) * EDGE_RESISTANCE;
      expect(transformOf('a')).toBe(buildSlideTransform(overshoot, 0));
      // The tab bar and dots stay pinned to the end.
      expect(progress()).toBe(1);

      release(viewport);

      expect(state.api!.currentScreen).toBe(0);
      expect(transformOf('a')).toBe(buildSlideTransform(0, 0));
    });

    it('does not wrap from the last screen to the first', () => {
      const { state, view } = mountCarousel({ initialScreen: 4, loop: false });
      const viewport = view.getByTestId('viewport');

      drag(viewport, 390, 10);
      release(viewport);

      expect(state.api!.currentScreen).toBe(4);
    });

    it('slides the whole way on a first-to-last tab jump', () => {
      const { state, view } = mountCarousel({ initialScreen: 0, loop: false });

      act(() => {
        state.api!.goToScreen(4);
      });

      // Nothing "teleports": every slide animates across.
      KEYS.forEach((_, index) => {
        expect(view.getByTestId(`slide-${index}`).style.transition).toBe(
          SLIDE_SETTLE_TRANSITION
        );
      });

      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });
      expect(state.api!.currentScreen).toBe(4);
    });

    it('re-lays the track when the loop is switched off', () => {
      const { rerender, transformOf } = mountCarousel({ initialScreen: 0 });
      expect(transformOf('e')).toBe(buildSlideTransform(-1, 4));

      rerender({ loop: false });

      expect(transformOf('e')).toBe(buildSlideTransform(4, 4));
    });
  });

  describe('with the page scrolled', () => {
    let scrollTo: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      window.scrollY = 500;
      scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {
        window.scrollY = 0;
      });
    });

    afterEach(() => {
      scrollTo.mockRestore();
      window.scrollY = 0;
    });

    it('opens the next screen at its top, and moves the page at the landing', () => {
      const { state, view } = mountCarousel();
      const viewport = view.getByTestId('viewport');

      drag(viewport, 300, 160);
      act(() => {
        fireEvent.mouseUp(viewport);
      });
      // Page work in the release frame holds up the settle on a phone.
      expect(scrollTo).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
      expect(state.api!.currentScreen).toBe(3);
    });

    it('does the same for a tab tap, through the cover', () => {
      const cover = createCover();
      const { state } = mountCarousel({ screenChangeCover: cover });

      act(() => {
        state.api!.goToScreen(4);
      });
      expect(cover.start).toHaveBeenCalledExactlyOnceWith(500);
      expect(cover.follow).toHaveBeenLastCalledWith(1, true);
      expect(cover.land).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });
      expect(cover.land).toHaveBeenCalledOnce();
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('lands at once when the finger is back early, and swipes on plainly', () => {
      const { state, view } = mountCarousel();
      const viewport = view.getByTestId('viewport');

      drag(viewport, 300, 160);
      act(() => {
        fireEvent.mouseUp(viewport);
        vi.advanceTimersByTime(200);
      });
      expect(scrollTo).not.toHaveBeenCalled();
      drag(viewport, 100, 240);
      expect(window.scrollY).toBe(0);
      release(viewport);

      expect(state.api!.currentScreen).toBe(2);
      expect(window.scrollY).toBe(0);
    });

    it('moves the cover with the finger, both ways, and turns it back', () => {
      const cover = createCover();
      const { view } = mountCarousel({ screenChangeCover: cover });
      const viewport = view.getByTestId('viewport');

      drag(viewport, 300, 263.2);
      expect(cover.follow.mock.lastCall![0]).toBeCloseTo(0.1);
      expect(cover.follow.mock.lastCall![1]).toBe(false);
      act(() => {
        fireEvent.mouseMove(viewport, { clientX: 336.8, clientY: 101 });
        vi.advanceTimersByTime(20);
      });
      expect(cover.follow.mock.lastCall![0]).toBeCloseTo(-0.1);

      act(() => {
        fireEvent.mouseUp(viewport);
      });
      expect(cover.follow).toHaveBeenLastCalledWith(0, true);
      cover.cancel.mockClear();
      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });
      expect(cover.cancel).toHaveBeenCalledOnce();
      expect(cover.land).not.toHaveBeenCalled();
    });

    it('never fades a slide, which would show the bare backdrop', () => {
      const original = Element.prototype.animate;
      const animate = vi.fn<(frames: Keyframe[]) => { cancel: () => void }>(
        () => ({
          cancel: () => {},
        })
      );
      Element.prototype.animate =
        animate as unknown as typeof Element.prototype.animate;
      try {
        const { view } = mountCarousel();
        const viewport = view.getByTestId('viewport');
        drag(viewport, 300, 160);
        release(viewport);

        // Only the screen that was left changes. It goes back to its top while it
        // is past the edge, and then comes back into the peek sideways.
        expect(animate.mock.calls.map(([frames]) => frames)).toEqual([
          [
            { translate: '0px 0px', easing: 'ease-out', offset: 0 },
            { translate: '-20px 0px', offset: 0.7 },
            { translate: '-20px 500px', offset: 0.7 },
            { translate: '-20px 500px', offset: 1 },
          ],
          [{ translate: '-20px 0px' }, { translate: '0px 0px' }],
        ]);
      } finally {
        Element.prototype.animate = original;
      }
    });

    it('keeps the scroll when the swipe is rejected', () => {
      const { state, view } = mountCarousel();
      const viewport = view.getByTestId('viewport');

      drag(viewport, 300, 270);
      release(viewport);

      expect(state.api!.currentScreen).toBe(2);
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('keeps the scroll when the current tab is tapped', () => {
      const { state } = mountCarousel();

      act(() => {
        state.api!.goToScreen(2);
      });
      expect(scrollTo).not.toHaveBeenCalled();
    });
  });

  describe('page height', () => {
    const SCREENS = KEYS.map((_, index) => index);
    /** The screens that give the page its height. */
    const sizing = (view: ReturnType<typeof render>) =>
      SCREENS.filter(
        (index) => view.getByTestId(`slide-${index}`).style.maxHeight !== '0px'
      );

    it('comes from the screen in view alone', () => {
      const { state, view } = mountCarousel();
      const viewport = view.getByTestId('viewport');
      expect(sizing(view)).toEqual([2]);

      // A drag keeps it, and a rejected one too.
      drag(viewport, 300, 270);
      expect(sizing(view)).toEqual([2]);
      release(viewport);
      expect(sizing(view)).toEqual([2]);

      act(() => {
        state.api!.goToScreen(4);
      });
      expect(sizing(view)).toEqual([2]);
      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });
      expect(sizing(view)).toEqual([4]);
    });

    it('changes only after the page has jumped to the top', () => {
      let sizingAtJump: number[] = [];
      const { state, view } = mountCarousel({
        screenChangeCover: {
          ...createCover(),
          land: () => {
            sizingAtJump = sizing(view);
          },
        },
      });

      act(() => {
        state.api!.goToScreen(3);
      });
      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });
      expect(sizingAtJump).toEqual([2]);
      expect(sizing(view)).toEqual([3]);
    });

    it('follows the screen in view to its new slot', () => {
      const { rerender, view } = mountCarousel({ screenKeys: KEYS });

      rerender({ screenKeys: ['c', 'a', 'b', 'd', 'e'] });
      expect(sizing(view)).toEqual([0]);
    });
  });

  it('keeps the screen in view when the order changes', () => {
    const { state, rerender, transformOf, progress } = mountCarousel({
      initialScreen: 2,
      screenKeys: KEYS,
    });

    rerender({ screenKeys: ['c', 'a', 'b', 'd', 'e'] });

    expect(state.api!.currentScreen).toBe(0);
    expect(state.api!.visibleScreen).toBe(0);
    expect(transformOf('c')).toBe(buildSlideTransform(0, 0));
    expect(transformOf('a')).toBe(buildSlideTransform(1, 1));
    expect(progress()).toBe(1);
  });

  it.each(['reduced', 'off'])(
    'keeps finger-swipe release settles smoothly animated when motion mode is %s',
    (mode) => {
      vi.useFakeTimers();
      setMotionMode(mode);

      const sink = document.createElement('div');
      const unregisterSink = registerCarouselDragVarSink(sink);

      let latestApi!: CarouselApi;
      const { getByTestId } = render(
        <CarouselHarness
          initialScreen={2}
          onApi={(api) => {
            latestApi = api;
          }}
        />
      );

      const viewport = getByTestId('viewport');
      Object.defineProperty(viewport, 'clientWidth', {
        configurable: true,
        value: 400,
      });

      // Drag left past the threshold (25% of 400 = 100px) and release.
      act(() => {
        fireEvent.mouseDown(viewport, {
          button: 0,
          clientX: 300,
          clientY: 100,
        });
        fireEvent.mouseMove(viewport, { clientX: 160, clientY: 102 });
        vi.advanceTimersByTime(20);
      });

      expect(getByTestId('slide-2').style.transition).toBe('none');
      expect(sink.style.getPropertyValue(SCREEN_DRAG_DURATION_VAR)).toBe(
        SCREEN_DRAG_DURATION_INSTANT
      );

      act(() => {
        fireEvent.mouseUp(viewport);
      });

      // Releasing the drag must smoothly settle to the next screen instead of snapping.
      expect(latestApi!.visibleScreen).toBe(3);
      expect(getByTestId('slide-2').style.transition).toBe(
        SLIDE_SETTLE_TRANSITION
      );
      expect(getByTestId('slide-3').style.transition).toBe(
        SLIDE_SETTLE_TRANSITION
      );
      expect(sink.style.getPropertyValue(SCREEN_DRAG_DURATION_VAR)).toBe(
        SCREEN_DRAG_DURATION_ANIMATED
      );

      act(() => {
        vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
      });

      expect(latestApi!.currentScreen).toBe(3);

      unregisterSink();
    }
  );

  it('promotes slide GPU layers only while dragging or settling and releases them at rest', () => {
    const { view } = mountCarousel({ initialScreen: 2 });
    const viewport = view.getByTestId('viewport');
    const activeSlide = view.getByTestId('slide-2');
    const neighbourSlide = view.getByTestId('slide-3');

    // Resting on screen 2: no permanent will-change.
    expect(activeSlide.style.willChange).toBe('');
    expect(neighbourSlide.style.willChange).toBe('');

    // Plain tap at rest leaves resting GPU state untouched.
    act(() => {
      fireEvent.mouseDown(viewport, { button: 0, clientX: 200, clientY: 100 });
      fireEvent.mouseUp(viewport);
    });
    expect(activeSlide.style.willChange).toBe('');

    // Horizontal drag promotes slides.
    drag(viewport, 300, 160);
    expect(activeSlide.style.willChange).toBe('transform');
    expect(neighbourSlide.style.willChange).toBe('transform');

    // Releasing keeps slides promoted throughout the settle animation.
    act(() => {
      fireEvent.mouseUp(viewport);
    });
    expect(activeSlide.style.willChange).toBe('transform');
    expect(neighbourSlide.style.willChange).toBe('transform');

    // Landing keeps the layers for a moment, so the repaint that releasing them
    // causes never shares a frame with the end of the settle.
    act(() => {
      vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
    });
    expect(activeSlide.style.willChange).toBe('transform');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(activeSlide.style.willChange).toBe('');
    expect(neighbourSlide.style.willChange).toBe('');
  });

  it('trims the screens out of view at rest, and never while they move', () => {
    const { view } = mountCarousel({ initialScreen: 2 });
    const viewport = view.getByTestId('viewport');
    const clips = () =>
      [0, 1, 2, 3, 4].map(
        (index) => view.getByTestId(`slide-${index}`).style.clipPath
      );
    const isTrimmed = () => clips().map((clip) => clip !== '');

    expect(isTrimmed()).toEqual([true, true, false, true, true]);
    expect(clips()[0]).toBe('inset(100%)');

    drag(viewport, 300, 160);
    expect(isTrimmed()).toEqual([false, false, false, false, false]);

    act(() => {
      fireEvent.mouseUp(viewport);
    });
    act(() => {
      vi.advanceTimersByTime(CAROUSEL_SETTLE_MS + 50);
    });
    // The screen that was left still slides its edge back in.
    expect(isTrimmed()).toEqual([false, false, false, false, false]);

    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(isTrimmed()).toEqual([true, true, true, false, true]);
  });

  it('starts a waiting entrance at the landing, and keeps the layers until it is over', () => {
    const { view } = mountCarousel({ initialScreen: 2 });
    const viewport = view.getByTestId('viewport');
    const isPromoted = () =>
      view.getByTestId('slide-3').style.willChange === 'transform';
    const entrance = vi.fn();

    drag(viewport, 300, 160);
    whenCarouselRests(entrance);
    act(() => {
      fireEvent.mouseUp(viewport);
    });
    act(() => {
      vi.advanceTimersByTime(CAROUSEL_SETTLE_MS - 50);
    });
    expect(entrance).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(entrance).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(isPromoted()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(isPromoted()).toBe(false);
  });
});
