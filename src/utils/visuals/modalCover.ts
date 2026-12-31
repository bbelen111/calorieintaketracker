import type { ModalId } from './modalStack.ts';

/**
 * Stops drawing what a fullscreen sheet covers: the app and the sheets below it.
 *
 * An Android WebView draws ahead of time within half its tile memory (97MB on a
 * 1080x2316 phone). The app under a tracker kept its share of that, so the next
 * sheet came in before it was drawn and showed holes for a frame.
 *
 * `data-covered` is a `clip-path` (index.css). It is neither inherited nor part of
 * the layout, so a covered screen keeps its scroll and nothing in it is restyled.
 * It is written straight to the elements, so that a sheet that starts to close has
 * the app behind it in that same frame.
 *
 * Hiding waits until no sheet has opened or closed for `COVER_DELAY_MS`: it changes
 * the layers of the page, and together with the end of an entrance that made the
 * sheet itself flicker.
 */
export const COVER_DELAY_MS = 500;

interface ModalLayer {
  element: HTMLElement;
  zIndex: number;
  covers: boolean;
}

const layers = new Map<ModalId, ModalLayer>();
let hideTimer: ReturnType<typeof setTimeout> | undefined;

const syncCovered = (): void => {
  let coverZIndex = -Infinity;
  layers.forEach((layer) => {
    if (layer.covers) coverZIndex = Math.max(coverZIndex, layer.zIndex);
  });

  const covered: Element[] = [];
  const place = (element: Element | null, isCovered: boolean): void => {
    if (isCovered && element) covered.push(element);
    else element?.removeAttribute('data-covered');
  };
  place(document.getElementById('root'), coverZIndex > -Infinity);
  layers.forEach((layer) => {
    place(layer.element, layer.zIndex < coverZIndex);
  });

  clearTimeout(hideTimer);
  if (covered.length > 0) {
    hideTimer = setTimeout(() => {
      covered.forEach((element) => element.setAttribute('data-covered', ''));
    }, COVER_DELAY_MS);
  }
};

export const addModalLayer = (
  id: ModalId,
  element: HTMLElement,
  zIndex: number
): void => {
  layers.set(id, { element, zIndex, covers: false });
  syncCovered();
};

export const removeModalLayer = (id: ModalId): void => {
  if (layers.delete(id)) syncCovered();
};

/** `covers` is true only while the sheet is opaque and at rest. */
export const setModalCovers = (id: ModalId, covers: boolean): void => {
  const layer = layers.get(id);
  if (!layer || layer.covers === covers) return;
  layer.covers = covers;
  syncCovered();
};
