import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clickOnNextTap } from './tapAfterSwipe.ts';

const touchEvent = (
  type: string,
  target: Element,
  { x = 100, y = 100, fingers = 1 } = {}
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touch = { target, clientX: x, clientY: y };
  Object.assign(event, {
    touches:
      type === 'touchend' ? [] : Array.from({ length: fingers }, () => touch),
  });
  target.dispatchEvent(event);
  return event;
};

describe('clickOnNextTap', () => {
  let button: HTMLButtonElement;
  const onClick = vi.fn<(event: MouseEvent) => void>();

  const tap = (target: Element = button) => {
    touchEvent('touchstart', target);
    const end = touchEvent('touchend', target);
    vi.runAllTimers();
    return end;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    onClick.mockClear();
    button = document.createElement('button');
    button.addEventListener('click', onClick);
    document.body.append(button);
  });

  afterEach(() => {
    // Uses up whatever a test left waiting.
    tap(document.body);
    button.remove();
    vi.useRealTimers();
  });

  it('clicks where the finger landed, in place of the browser', () => {
    clickOnNextTap();
    const end = tap();

    expect(end.defaultPrevented).toBe(true);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0]).toMatchObject({
      clientX: 100,
      clientY: 100,
    });
  });

  it('leaves every later tap to the browser', () => {
    clickOnNextTap();
    clickOnNextTap();
    tap();
    const end = tap();

    expect(end.defaultPrevented).toBe(false);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('works on a control that keeps its touches from the carousel', () => {
    button.addEventListener('touchstart', (event) => event.stopPropagation());
    button.addEventListener('touchend', (event) => event.stopPropagation());
    clickOnNextTap();
    tap();

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not click after a scroll or another swipe', () => {
    clickOnNextTap();
    touchEvent('touchstart', button);
    touchEvent('touchmove', button, { y: 130 });
    touchEvent('touchmove', button);
    const end = touchEvent('touchend', button);
    vi.runAllTimers();

    expect(end.defaultPrevented).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('allows a finger to wander a little', () => {
    clickOnNextTap();
    touchEvent('touchstart', button);
    touchEvent('touchmove', button, { x: 105, y: 104 });
    touchEvent('touchend', button);
    vi.runAllTimers();

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not click for two fingers or a cancelled touch', () => {
    clickOnNextTap();
    touchEvent('touchstart', button, { fingers: 2 });
    touchEvent('touchend', button);

    clickOnNextTap();
    touchEvent('touchstart', button);
    touchEvent('touchcancel', button);
    touchEvent('touchend', button);
    vi.runAllTimers();

    expect(onClick).not.toHaveBeenCalled();
  });

  it('leaves a field to the browser, which also focuses it', () => {
    const input = document.createElement('input');
    input.addEventListener('click', onClick);
    document.body.append(input);
    clickOnNextTap();
    const end = tap(input);
    input.remove();

    expect(end.defaultPrevented).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
  });
});
