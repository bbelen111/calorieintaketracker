import { afterEach, describe, expect, it } from 'vitest';

import { blurActiveElement, isEventInside } from './domEvents.ts';

const dispatchFrom = (target: EventTarget): Event => {
  const event = new Event('pointerdown', { bubbles: true });
  target.dispatchEvent(event);
  return event;
};

describe('domEvents', () => {
  afterEach(() => document.body.replaceChildren());

  it('tells an event inside an element from one outside it', () => {
    const menu = document.createElement('div');
    const option = document.createElement('button');
    menu.append(option);
    document.body.append(menu);

    expect(isEventInside(dispatchFrom(option), menu)).toBe(true);
    expect(isEventInside(dispatchFrom(menu), menu)).toBe(true);
    expect(isEventInside(dispatchFrom(document.body), menu)).toBe(false);
    // `window` is an event target but not a node.
    expect(isEventInside(dispatchFrom(window), menu)).toBe(false);
    expect(isEventInside(dispatchFrom(option), null)).toBe(false);
  });

  it('blurs the focused field', () => {
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    expect(document.activeElement).toBe(input);

    blurActiveElement();
    expect(document.activeElement).toBe(document.body);
  });
});
