/**
 * Loads one drawing at a time. They are 30-40 KB each, so none is in the
 * startup bundle, and a person only ever needs the one their card shows.
 */
import type { BodyFigureDrawing, BodyFigureView } from './types.ts';

const LOADERS: Record<
  BodyFigureView,
  () => Promise<{ default: BodyFigureDrawing }>
> = {
  maleFront: () => import('./maleFront.ts'),
  maleBack: () => import('./maleBack.ts'),
  femaleFront: () => import('./femaleFront.ts'),
  femaleBack: () => import('./femaleBack.ts'),
};

const loaded = new Map<BodyFigureView, BodyFigureDrawing>();

/** The drawing if it is already here, so a remount never flashes. */
export const getLoadedFigure = (
  view: BodyFigureView
): BodyFigureDrawing | null => loaded.get(view) ?? null;

/** `null` when the chunk cannot be fetched; the card works without it. */
export const loadFigure = async (
  view: BodyFigureView
): Promise<BodyFigureDrawing | null> => {
  const ready = loaded.get(view);
  if (ready) return ready;
  try {
    const { default: drawing } = await LOADERS[view]();
    loaded.set(view, drawing);
    return drawing;
  } catch (error) {
    console.warn('Failed to load the body figure', error);
    return null;
  }
};
