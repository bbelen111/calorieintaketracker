import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ModalShell } from './ModalShell.tsx';
import { CapacitorMock } from '../../../tests/mocks/capacitor.ts';
import { COVER_DELAY_MS } from '../../../utils/visuals/modalCover.ts';
import { closeTopmostStackedModal } from '../../../utils/visuals/modalStack.ts';
import {
  resetMotionMode,
  setMotionMode,
} from '../../../utils/visuals/motionPreference.ts';

type Dismissal = { onClose?: () => void; closeOnEscape?: boolean };

/**
 * ModalShell owns the keyboard-aware geometry for *centered* modals. Android
 * needs nothing from it (`adjustResize` already ends the layout viewport at the
 * keyboard, so `--keyboard-inset` is 0 there), but iOS keeps `resize: "none"`, so
 * the covered height arrives as `--keyboard-inset`: the centering band has to
 * shrink and the content has to be capped to what is left of it — and none of
 * that may come back as a measured `height` write on either node (the removed
 * viewport lock is what used to leave the backdrop short and clip the modal).
 */

const renderShell = (props = {}) =>
  render(
    <ModalShell isOpen {...props}>
      <p>modal body</p>
    </ModalShell>
  );

const overlayNode = () => screen.getByRole('dialog');
const contentNode = () => overlayNode().firstElementChild;
const backdropOpacity = () =>
  Number(
    overlayNode().querySelector<HTMLElement>('[data-modal-backdrop]')!.style
      .opacity
  );

describe('ModalShell keyboard sizing', () => {
  beforeEach(() => {
    CapacitorMock.isNativePlatform.mockReturnValue(false);
  });

  it('sizes a centered modal against the keyboard without writing a height', () => {
    renderShell();

    const overlay = overlayNode();
    const content = contentNode();

    expect(overlay.style.paddingBottom).toBe(
      'max(calc(var(--spacing) * 4), var(--keyboard-inset, 0px))'
    );
    expect((content! as HTMLElement).style.maxHeight).toBe(
      'min(90dvh, calc(100dvh - var(--keyboard-inset, 0px) - var(--spacing) * 8))'
    );

    // The removed viewport lock must not come back.
    expect(overlay.style.height).toBe('');
    expect((content! as HTMLElement).style.height).toBe('');
  });

  it('leaves the fullscreen takeover layout to the modal itself', () => {
    CapacitorMock.isNativePlatform.mockReturnValue(true);
    renderShell({ fullHeight: true });

    // Fullscreen modals bring their own `fixed inset-0 h-screen` content (and
    // `.keyboard-bottom-inset`), so the centering path must not add anything.
    expect(overlayNode().style.paddingBottom).toBe('');
    expect((contentNode()! as HTMLElement).style.maxHeight).toBe('');
    expect((contentNode()! as HTMLElement).style.height).toBe('');
  });

  it('omits isolation: isolate and keeps the glass shell unclipped when allowBackdropBlur is enabled', () => {
    const { rerender } = renderShell();
    expect(overlayNode().style.isolation).toBe('isolate');
    expect(contentNode()).toHaveClass('overflow-y-auto', 'bg-surface');
    expect(contentNode()).not.toHaveClass('overflow-visible');

    rerender(
      <ModalShell isOpen allowBackdropBlur>
        <p>glass popover</p>
      </ModalShell>
    );
    expect(overlayNode().style.isolation).toBe('');
    expect(contentNode()).toHaveClass('overflow-visible');
    expect(contentNode()).not.toHaveClass('overflow-y-auto');
    expect(contentNode()).not.toHaveClass('bg-surface');
  });
});

/**
 * Android hardware back = Escape on the topmost modal, at ANY level of the app.
 * The orchestrator's fixed list only knew its own modals, so a child opened from
 * inside one (Add Custom Food over Food Search, the ingredient page over that)
 * was skipped and back closed the parent underneath it. Every ModalShell now
 * registers its dismissal with the shared stack instead.
 */
describe('ModalShell hardware back', () => {
  beforeEach(() => {
    CapacitorMock.isNativePlatform.mockReturnValue(false);
  });

  const Stack = ({
    parent = {},
    child = {},
    childOpen = false,
    childClosing = false,
  }: {
    parent?: Dismissal;
    child?: Dismissal;
    childOpen?: boolean;
    childClosing?: boolean;
  }) => (
    <>
      <ModalShell
        isOpen
        onClose={parent.onClose}
        closeOnEscape={parent.closeOnEscape}
      >
        <p>parent</p>
      </ModalShell>
      <ModalShell
        isOpen={childOpen}
        isClosing={childClosing}
        onClose={child.onClose}
        closeOnEscape={child.closeOnEscape}
      >
        <p>child</p>
      </ModalShell>
    </>
  );

  const pressBack = () => {
    let consumed;
    act(() => {
      consumed = closeTopmostStackedModal();
    });
    return consumed;
  };

  it('dismisses a lone modal through its onClose', () => {
    const onClose = vi.fn();
    renderShell({ onClose });

    expect(pressBack()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('dismisses the child that is on top, never the parent beneath it', () => {
    const parentClose = vi.fn();
    const childClose = vi.fn();
    const { rerender } = render(<Stack parent={{ onClose: parentClose }} />);

    rerender(
      <Stack
        parent={{ onClose: parentClose }}
        child={{ onClose: childClose }}
        childOpen
      />
    );

    expect(pressBack()).toBe(true);
    expect(childClose).toHaveBeenCalledTimes(1);
    expect(parentClose).not.toHaveBeenCalled();
  });

  it('hands the next press to the parent once the child is closing', () => {
    const parentClose = vi.fn();
    const childClose = vi.fn();
    const { rerender } = render(<Stack parent={{ onClose: parentClose }} />);
    rerender(
      <Stack
        parent={{ onClose: parentClose }}
        child={{ onClose: childClose }}
        childOpen
      />
    );

    pressBack();
    rerender(
      <Stack
        parent={{ onClose: parentClose }}
        child={{ onClose: childClose }}
        childOpen
        childClosing
      />
    );
    pressBack();

    expect(childClose).toHaveBeenCalledTimes(1);
    expect(parentClose).toHaveBeenCalledTimes(1);
  });

  it('always calls the latest onClose, not the one from when it opened', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderShell({ onClose: first });

    rerender(
      <ModalShell isOpen onClose={second}>
        <p>modal body</p>
      </ModalShell>
    );
    pressBack();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('honours closeOnEscape={false}: the press is consumed and nothing closes', () => {
    const parentClose = vi.fn();
    const childClose = vi.fn();
    const { rerender } = render(<Stack parent={{ onClose: parentClose }} />);
    rerender(
      <Stack
        parent={{ onClose: parentClose }}
        child={{ onClose: childClose, closeOnEscape: false }}
        childOpen
      />
    );

    // Consumed, so it cannot fall through and close the parent either.
    expect(pressBack()).toBe(true);
    expect(childClose).not.toHaveBeenCalled();
    expect(parentClose).not.toHaveBeenCalled();
  });

  it('does not consume the press for a modal with no onClose', () => {
    renderShell();

    expect(pressBack()).toBe(false);
  });

  it('forgets a modal once it unmounts', () => {
    const onClose = vi.fn();
    const { unmount } = renderShell({ onClose });

    unmount();

    expect(pressBack()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('ModalShell entrance lifecycle', () => {
  let rafQueue: { id: number; cb: FrameRequestCallback }[];
  let nextRafId: number;

  const flushNextFrame = () => {
    const entry = rafQueue.shift();
    if (entry) {
      act(() => {
        entry.cb(16);
      });
    }
  };

  const dispatchAnimationEnd = (node: Element) => {
    // React 18 maps `onAnimationEnd` to `webkitAnimationEnd` when
    // `window.AnimationEvent` is absent (as in jsdom).
    if ('AnimationEvent' in window) {
      fireEvent.animationEnd(node);
    } else {
      fireEvent(
        node,
        new (window as Window & typeof globalThis).Event('webkitAnimationEnd', {
          bubbles: true,
        })
      );
    }
  };

  beforeEach(() => {
    CapacitorMock.isNativePlatform.mockReturnValue(false);
    rafQueue = [];
    nextRafId = 1;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetMotionMode();
  });

  it('holds prepare phase with transparent backdrop through frame 1 and enters on frame 2', () => {
    renderShell();

    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');
    expect(backdropOpacity()).toBe(0);

    // Frame 1 schedules frame 2, keeping the sheet in prepare.
    flushNextFrame();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');
    expect(backdropOpacity()).toBe(0);

    // Frame 2 begins entrance + backdrop fade.
    flushNextFrame();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entering');
    expect(backdropOpacity()).toBeGreaterThan(0);
  });

  it('settles to entered on content animationend and ignores child animationend', () => {
    render(
      <ModalShell isOpen>
        <span data-testid="child-anim">body</span>
      </ModalShell>
    );

    flushNextFrame();
    flushNextFrame();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entering');

    dispatchAnimationEnd(screen.getByTestId('child-anim'));
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entering');

    dispatchAnimationEnd(contentNode()!);
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');
  });

  it('keeps a late entrance animating until the 1000ms backstop', () => {
    vi.useFakeTimers();
    renderShell();

    flushNextFrame();
    flushNextFrame();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entering');

    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entering');

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');
  });

  it('reports onEntered once, when the entrance has finished', () => {
    const onEntered = vi.fn();
    const { rerender } = renderShell({ onEntered });

    flushNextFrame();
    flushNextFrame();
    expect(onEntered).not.toHaveBeenCalled();

    dispatchAnimationEnd(contentNode()!);
    expect(onEntered).toHaveBeenCalledTimes(1);

    rerender(
      <ModalShell isOpen isClosing onEntered={onEntered}>
        <p>modal body</p>
      </ModalShell>
    );
    expect(onEntered).toHaveBeenCalledTimes(1);
  });

  it('reports onEntered with motion off, where nothing animates', () => {
    setMotionMode('off');
    const onEntered = vi.fn();
    renderShell({ onEntered });

    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');
    expect(onEntered).toHaveBeenCalledTimes(1);
  });

  it('resets to prepare with transparent backdrop when closed and re-opened', () => {
    const { rerender } = renderShell();

    flushNextFrame();
    flushNextFrame();
    dispatchAnimationEnd(contentNode()!);
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');

    rerender(
      <ModalShell isOpen={false}>
        <p>modal body</p>
      </ModalShell>
    );

    rerender(
      <ModalShell isOpen>
        <p>modal body</p>
      </ModalShell>
    );

    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');
    expect(backdropOpacity()).toBe(0);

    flushNextFrame();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');
    flushNextFrame();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entering');
  });

  it('replays prepare -> entering when re-opened mid-close', () => {
    const { rerender } = renderShell();

    flushNextFrame();
    flushNextFrame();
    dispatchAnimationEnd(contentNode()!);
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');

    rerender(
      <ModalShell isOpen isClosing>
        <p>modal body</p>
      </ModalShell>
    );
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');

    rerender(
      <ModalShell isOpen isClosing={false}>
        <p>modal body</p>
      </ModalShell>
    );
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');

    flushNextFrame();
    flushNextFrame();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entering');
  });

  it('cancels pending rAFs when closing while still in prepare', () => {
    const { rerender } = renderShell();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');
    expect(rafQueue).toHaveLength(1);

    flushNextFrame();
    expect(rafQueue).toHaveLength(1);

    rerender(
      <ModalShell isOpen isClosing>
        <p>modal body</p>
      </ModalShell>
    );

    expect(rafQueue).toHaveLength(0);
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'prepare');
  });

  it('renders immediately in entered phase when motionMode is off and does not replay when toggled to full while open', () => {
    setMotionMode('off');
    renderShell();

    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');
    expect(rafQueue).toHaveLength(0);

    act(() => {
      setMotionMode('full');
    });

    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');
    expect(rafQueue).toHaveLength(0);
  });

  it('hides the app under a fullscreen sheet at rest, and shows it as the exit starts', () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    const isHidden = () => root.hasAttribute('data-covered');
    const shell = (isClosing: boolean) => (
      <ModalShell
        isOpen
        isClosing={isClosing}
        contentClassName="fixed inset-0 w-screen h-screen bg-background"
      >
        <p>modal body</p>
      </ModalShell>
    );
    const { rerender, unmount } = render(shell(false));

    flushNextFrame();
    flushNextFrame();
    expect(isHidden()).toBe(false);
    vi.useFakeTimers();
    dispatchAnimationEnd(contentNode()!);
    vi.advanceTimersByTime(COVER_DELAY_MS);
    vi.useRealTimers();
    expect(isHidden()).toBe(true);

    rerender(shell(true));
    expect(isHidden()).toBe(false);

    unmount();
    root.remove();
  });

  it('leaves the app visible under a sheet that does not fill the screen', () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
    renderShell({ contentClassName: 'p-6 w-full max-w-lg' });

    flushNextFrame();
    flushNextFrame();
    vi.useFakeTimers();
    dispatchAnimationEnd(contentNode()!);
    vi.advanceTimersByTime(COVER_DELAY_MS);
    vi.useRealTimers();
    expect(contentNode()).toHaveAttribute('data-modal-phase', 'entered');
    expect(root.hasAttribute('data-covered')).toBe(false);

    root.remove();
  });
});
