// Screen backdrop preference (Settings -> Appearance -> Background).
//
// Applied as the `data-backdrop` attribute on <html> by App.jsx and consumed
// by `.app-backdrop` in src/index.css:
//
//   - 'spotlight' (default): Zenith primary halo + dissolving 22px dot matrix
//   - 'gradient': original diagonal background -> surface -> background wash
//   - 'plain': flat theme background with no pattern or gradient

export const BACKDROP_STYLE_OPTIONS = [
  { key: 'spotlight', label: 'Spotlight' },
  { key: 'gradient', label: 'Gradient' },
  { key: 'plain', label: 'Plain' },
];

export const DEFAULT_BACKDROP_STYLE_KEY = 'spotlight';

/** The attribute on <html> that index.css keys its backdrop variants on. */
export const BACKDROP_STYLE_ATTRIBUTE = 'data-backdrop';

export const normalizeBackdropStyleKey = (value: unknown): string => {
  const key = String(value ?? '')
    .trim()
    .toLowerCase();
  return BACKDROP_STYLE_OPTIONS.some((option) => option.key === key)
    ? key
    : DEFAULT_BACKDROP_STYLE_KEY;
};

/** Publish the normalized backdrop style attribute on the root element. */
export const applyBackdropStyle = (
  backdropStyle: unknown,
  root: Element | null | undefined
): void => {
  if (!root?.setAttribute) {
    return;
  }
  root.setAttribute(
    BACKDROP_STYLE_ATTRIBUTE,
    normalizeBackdropStyleKey(backdropStyle)
  );
};
