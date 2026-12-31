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
 */
interface ModalLayer {
  element: HTMLElement;
  zIndex: number;
  covers: boolean;
}

const layers = new Map<ModalId, ModalLayer>();

const setCovered = (element: HTMLElement | null, isCovered: boolean): void => {
  element?.toggleAttribute('data-covered', isCovered);
};

const syncCovered = (): void => {
  let coverZIndex = -Infinity;
  layers.forEach((layer) => {
    if (layer.covers) coverZIndex = Math.max(coverZIndex, layer.zIndex);
  });
  setCovered(document.getElementById('root'), coverZIndex > -Infinity);
  layers.forEach((layer) => {
    setCovered(layer.element, layer.zIndex < coverZIndex);
  });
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
