import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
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

  beforeEach(() => {
    root = document.createElement('div');
    root.id = 'root';
    document.body.append(root);
  });

  afterEach(() => {
    sheets.forEach((_, id) => removeModalLayer(id));
    sheets.clear();
    root.remove();
  });

  it('covers the app and the sheets below, never the ones above', () => {
    open(1);
    open(2);
    open(3);
    expect(root.hasAttribute('data-covered')).toBe(false);

    setModalCovers(2, true);
    expect(root.hasAttribute('data-covered')).toBe(true);
    expect([1, 2, 3].map(isCovered)).toEqual([true, false, false]);
  });

  it('shows only what the sheet that leaves was covering', () => {
    open(1);
    open(2);
    setModalCovers(1, true);
    setModalCovers(2, true);
    expect([1, 2].map(isCovered)).toEqual([true, false]);

    setModalCovers(2, false);
    expect([1, 2].map(isCovered)).toEqual([false, false]);
    expect(root.hasAttribute('data-covered')).toBe(true);
  });

  it('shows the app again when a covering sheet is removed outright', () => {
    open(1);
    setModalCovers(1, true);
    removeModalLayer(1);
    expect(root.hasAttribute('data-covered')).toBe(false);
  });
});
