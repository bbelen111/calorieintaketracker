import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  COVER_DELAY_MS,
  addModalLayer,
  removeModalLayer,
  setModalCovers,
} from './modalCover.ts';

describe('modalCover', () => {
  let root: HTMLElement;
  const sheets = new Map<number, HTMLElement>();
  const open = (id: number) => {
    const element = document.createElement('div');
    sheets.set(id, element);
    addModalLayer(id, element, 1000 + id * 2);
  };
  const isCovered = (id: number) =>
    sheets.get(id)!.hasAttribute('data-covered');

  const settle = () => vi.advanceTimersByTime(COVER_DELAY_MS);

  beforeEach(() => {
    vi.useFakeTimers();
    root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
  });

  afterEach(() => {
    sheets.forEach((_, id) => removeModalLayer(id));
    sheets.clear();
    root.remove();
    vi.useRealTimers();
  });

  it('covers the app and the sheets below, never the ones above', () => {
    open(1);
    open(2);
    open(3);
    expect(root.hasAttribute('data-covered')).toBe(false);

    setModalCovers(2, true);
    settle();
    expect(root.hasAttribute('data-covered')).toBe(true);
    expect([1, 2, 3].map(isCovered)).toEqual([true, false, false]);
  });

  it('shows only what the sheet that leaves was covering', () => {
    open(1);
    open(2);
    setModalCovers(1, true);
    setModalCovers(2, true);
    settle();
    expect([1, 2].map(isCovered)).toEqual([true, false]);

    setModalCovers(2, false);
    expect([1, 2].map(isCovered)).toEqual([false, false]);
    expect(root.hasAttribute('data-covered')).toBe(true);
  });

  it('shows the app again when a covering sheet is removed outright', () => {
    open(1);
    setModalCovers(1, true);
    settle();
    removeModalLayer(1);
    expect(root.hasAttribute('data-covered')).toBe(false);
  });

  it('waits until no sheet has opened for a while before it hides anything', () => {
    open(1);
    setModalCovers(1, true);
    vi.advanceTimersByTime(COVER_DELAY_MS - 1);
    expect(root.hasAttribute('data-covered')).toBe(false);

    open(2);
    vi.advanceTimersByTime(COVER_DELAY_MS - 1);
    expect(root.hasAttribute('data-covered')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(root.hasAttribute('data-covered')).toBe(true);
  });

  it('never hides the app after the covering sheet has started to leave', () => {
    open(1);
    setModalCovers(1, true);
    setModalCovers(1, false);
    settle();
    expect(root.hasAttribute('data-covered')).toBe(false);
  });
});
