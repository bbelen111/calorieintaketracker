import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabDrillContainer } from './TabDrillContainer.tsx';
import { MOTION_MODES } from '../../../constants/appearance/motion.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../utils/visuals/motionPreference.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetMotionMode();
});

/** Past the frame that draws the old view leaving, so the new one mounts. */
const drawFrame = () => act(() => vi.advanceTimersByTime(20));
const settle = () => act(() => vi.advanceTimersByTime(510));

const view = (key: string, isDetail = key !== 'root') => (
  <TabDrillContainer isDetail={isDetail} viewKey={key}>
    <div>{key} view</div>
  </TabDrillContainer>
);

describe('TabDrillContainer', () => {
  it('crossfades forward/back while keeping the outgoing DOM node mounted until exit finishes', () => {
    vi.useFakeTimers();

    const { container, rerender } = render(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );

    let active = container.querySelector('[data-drill-direction]');
    expect(active).toHaveAttribute('data-drill-direction', 'none');
    expect(active).not.toHaveClass('tab-drill-forward');
    expect(active).not.toHaveClass('tab-drill-back');
    expect(container.querySelector('[data-drill-exiting]')).toBeNull();

    const rootNode = screen.getByText('Root view');

    // Root -> Detail: outgoing root node stays mounted without remounting alongside entering detail
    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );

    // The old view starts leaving first; the new one mounts a frame later.
    expect(rootNode.parentElement).toHaveClass('tab-drill-exit-forward');
    expect(rootNode.parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByText('Detail view 1')).toBeNull();
    drawFrame();

    const exiting = container.querySelector('[data-drill-exiting="true"]');
    expect(exiting).toBeInTheDocument();
    expect(exiting).toHaveAttribute('aria-hidden', 'true');
    expect(exiting).toHaveClass('tab-drill-exit-forward');
    expect(exiting!.contains(rootNode)).toBe(true);

    active = container.querySelector('[data-drill-direction]');
    expect(active).toHaveAttribute('data-drill-direction', 'forward');
    expect(active).toHaveClass('tab-drill-forward');
    expect(screen.getByText('Detail view 1')).toBeInTheDocument();

    // Settling drops the old view and the entrance class, keeping the node
    const detailNode = screen.getByText('Detail view 1');
    settle();
    expect(container.querySelector('[data-drill-exiting]')).toBeNull();
    expect(active).not.toHaveClass('tab-drill-forward');

    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );
    expect(screen.getByText('Detail view 1')).toBe(detailNode);

    // Detail A -> Detail B -> Root rapidly: never leaves more than 1 exiting layer
    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-2">
        <div>Detail view 2</div>
      </TabDrillContainer>
    );
    drawFrame();
    rerender(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );
    drawFrame();

    expect(
      container.querySelectorAll('[data-drill-exiting="true"]')
    ).toHaveLength(1);
    const backExit = container.querySelector('[data-drill-exiting="true"]');
    expect(backExit).toHaveClass('tab-drill-exit-back');
    // Interrupted part-way in, so its cards finish arriving under the fade.
    expect(backExit).toHaveClass('tab-drill-forward');
    active = container.querySelector('[data-drill-direction]');
    expect(active).toHaveAttribute('data-drill-direction', 'back');
    expect(active).toHaveClass('tab-drill-back');

    // Exiting layer cleans up automatically after the fallback timer
    settle();
    expect(container.querySelector('[data-drill-exiting]')).toBeNull();
  });

  it('drops the focus with the leaving view, and never restyles it whole', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(
      <TabDrillContainer isDetail={false} viewKey="root">
        <button type="button">Open</button>
      </TabDrillContainer>
    );
    screen.getByText('Open').focus();
    rerender(view('steps'));
    expect(document.body).toHaveFocus();
    drawFrame();
    // `inert` and `pointer-events` inherit: every element in the view pays.
    const exiting = container.querySelector('[data-drill-exiting]');
    expect(exiting).not.toHaveAttribute('inert');
    expect(exiting).not.toHaveClass('pointer-events-none');
  });

  it('marks the cards the entrance plays on', () => {
    vi.useFakeTimers();
    const { rerender } = render(view('root'));
    rerender(
      <TabDrillContainer isDetail viewKey="steps">
        <div>
          <section>
            <p>Card</p>
          </section>
        </div>
      </TabDrillContainer>
    );
    drawFrame();
    const text = screen.getByText('Card');
    expect(text.parentElement).toHaveAttribute('data-drill-card');
    expect(text).not.toHaveAttribute('data-drill-card');
  });

  it('stops drawing the old view once it has faded out, not when a card of it ends', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(view('root'));
    rerender(view('detail'));
    drawFrame();
    const exiting = container.querySelector<HTMLElement>(
      '[data-drill-exiting="true"]'
    )!;
    // The name React listens for in jsdom, which has no `AnimationEvent`.
    const endOn = (element: Element, animationName: string) =>
      fireEvent(
        element,
        Object.assign(new Event('webkitAnimationEnd', { bubbles: true }), {
          animationName,
        })
      );

    endOn(screen.getByText('root view'), 'tabCrossfadeOut');
    endOn(exiting, 'tabDrillToAbove');
    expect(exiting.style.clipPath).toBe('');

    endOn(exiting, 'tabDrillExitForward');
    expect(exiting.style.clipPath).toBe('inset(100%)');
    expect(screen.getByText('detail view')).toBeInTheDocument();
    settle();
    expect(exiting).not.toBeInTheDocument();
  });

  it('leaves the cards their own rise when the page stays where it is', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(view('root'));
    rerender(view('steps'));
    expect(container).not.toHaveAttribute('data-drill-rolls');
  });

  it('does not replay the entrance of a settled view when it leaves', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(view('root'));
    rerender(view('steps'));
    drawFrame();
    settle();
    rerender(view('root'));
    drawFrame();

    const exiting = container.querySelector('[data-drill-exiting]');
    expect(exiting).toHaveClass('tab-drill-exit-back');
    expect(exiting).not.toHaveClass('tab-drill-forward');
  });

  it('opens a detail from the top and returns to where the list was', () => {
    vi.useFakeTimers();
    let scrollY = 300;
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(((
      options: ScrollToOptions
    ) => {
      scrollY = options.top ?? 0;
    }) as typeof window.scrollTo);

    const { container, rerender } = render(view('root'));
    rerender(view('steps'));
    // The page rolls, so the cards must not rise by themselves.
    expect(container).toHaveAttribute('data-drill-rolls');
    drawFrame();
    expect(scrollY).toBe(0);
    // The leaving list is held where it was on screen.
    expect(container.querySelector('[data-drill-exiting]')).toHaveStyle({
      top: '-300px',
    });

    settle();
    rerender(view('root'));
    drawFrame();
    expect(scrollY).toBe(300);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('remembers the scroll when a shorter detail makes the browser pull it up', () => {
    vi.useFakeTimers();
    let scrollY = 300;
    // The detail fits the screen, so the page cannot stay scrolled under it.
    vi.spyOn(window, 'scrollY', 'get').mockImplementation(() =>
      screen.queryByText('root view')?.closest('[data-drill-direction]')
        ? scrollY
        : 0
    );
    vi.spyOn(window, 'scrollTo').mockImplementation(((
      options: ScrollToOptions
    ) => {
      scrollY = options.top ?? 0;
    }) as typeof window.scrollTo);

    const { container, rerender } = render(view('root'));
    rerender(view('steps'));
    drawFrame();
    expect(container.querySelector('[data-drill-exiting]')).toHaveStyle({
      top: '-300px',
    });

    settle();
    rerender(view('root'));
    drawFrame();
    expect(scrollY).toBe(300);
  });

  it('leaves the scroll alone when its tab is off screen', () => {
    vi.useFakeTimers();
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(300);
    const scrollTo = vi
      .spyOn(window, 'scrollTo')
      .mockImplementation(() => undefined);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(window.innerWidth, 0, window.innerWidth, 500)
    );

    const { rerender } = render(view('root'));
    rerender(view('steps'));
    drawFrame();
    expect(screen.getByText('steps view')).toBeInTheDocument();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('swaps immediately with no exiting layer when motion mode is off', () => {
    setMotionMode(MOTION_MODES.OFF);

    const { container, rerender } = render(
      <TabDrillContainer isDetail={false} viewKey="root">
        <div>Root view</div>
      </TabDrillContainer>
    );

    rerender(
      <TabDrillContainer isDetail={true} viewKey="detail-1">
        <div>Detail view 1</div>
      </TabDrillContainer>
    );

    expect(container.querySelector('[data-drill-exiting]')).toBeNull();
    expect(screen.queryByText('Root view')).toBeNull();
    expect(screen.getByText('Detail view 1')).toBeInTheDocument();
  });

  it('travels with a closing header band between list and detail only', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(view('root'));
    const active = () => container.querySelector('[data-drill-direction]');
    expect(active()).not.toHaveClass('tab-drill-detail');

    rerender(view('detail-1'));
    expect(active()).toHaveClass('tab-drill-crossing');
    drawFrame();
    expect(active()).toHaveClass('tab-drill-crossing', 'tab-drill-detail');
    settle();
    expect(active()).not.toHaveClass('tab-drill-crossing');
    expect(active()).toHaveClass('tab-drill-detail');

    // One detail to another: the band is shut already, so nothing extra moves.
    rerender(view('detail-2'));
    drawFrame();
    expect(active()).not.toHaveClass('tab-drill-crossing');
    settle();

    rerender(view('root'));
    drawFrame();
    expect(active()).toHaveClass('tab-drill-crossing');
    expect(active()).not.toHaveClass('tab-drill-detail');
    expect(container.querySelector('[data-drill-exiting]')).toHaveClass(
      'tab-drill-crossing',
      'tab-drill-detail'
    );
  });
});
