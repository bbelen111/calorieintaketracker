// Text size and density: the two user-facing display-scale settings.
//
// Both are applied as CSS custom properties on <html> and consumed by index.css,
// never as per-component styling:
//
//  - `--font-scale` multiplies the `--text-*` tokens (and the fixed-px text
//    sizes), so it scales TEXT ONLY - layout does not grow with it.
//  - `--density` multiplies Tailwind v4's single `--spacing` unit, which every
//    numeric spacing/size utility (`p-4`, `gap-2`, `h-10`, `w-11`...) derives from,
//    so it tightens or loosens the whole layout in one move without touching text.
//
// The persisted value is the option KEY, not the number: a key can be validated
// and remapped later, a stored multiplier cannot.

interface ScaleOption {
  key: string;
  label: string;
  scale: number;
}

export const FONT_SCALE_OPTIONS: ScaleOption[] = [
  { key: 'small', label: 'Small', scale: 0.85 },
  { key: 'default', label: 'Default', scale: 1 },
  { key: 'large', label: 'Large', scale: 1.15 },
  { key: 'xlarge', label: 'Largest', scale: 1.25 },
];

export const DENSITY_OPTIONS: ScaleOption[] = [
  { key: 'compact', label: 'Compact', scale: 0.85 },
  { key: 'default', label: 'Default', scale: 1 },
  { key: 'comfortable', label: 'Comfortable', scale: 1.25 },
];

export const DEFAULT_FONT_SCALE_KEY = 'default';
export const DEFAULT_UI_DENSITY_KEY = 'default';

export const FONT_SCALE_CSS_VAR = '--font-scale';
export const UI_DENSITY_CSS_VAR = '--density';

const normalizeKey = (
  value: unknown,
  options: ScaleOption[],
  fallback: string
): string => {
  const key = String(value ?? '')
    .trim()
    .toLowerCase();
  return options.some((option) => option.key === key) ? key : fallback;
};

export const normalizeFontScaleKey = (value: unknown): string =>
  normalizeKey(value, FONT_SCALE_OPTIONS, DEFAULT_FONT_SCALE_KEY);

export const normalizeUiDensityKey = (value: unknown): string =>
  normalizeKey(value, DENSITY_OPTIONS, DEFAULT_UI_DENSITY_KEY);

const resolveScale = (
  key: string,
  options: ScaleOption[],
  fallbackKey: string
): number => {
  const option =
    options.find((candidate) => candidate.key === key) ??
    options.find((candidate) => candidate.key === fallbackKey);
  return option?.scale ?? 1;
};

/** The multiplier for a (possibly invalid) font-scale key; never throws. */
export const resolveFontScale = (key: unknown): number =>
  resolveScale(
    normalizeFontScaleKey(key),
    FONT_SCALE_OPTIONS,
    DEFAULT_FONT_SCALE_KEY
  );

/** The multiplier for a (possibly invalid) density key; never throws. */
export const resolveUiDensity = (key: unknown): number =>
  resolveScale(
    normalizeUiDensityKey(key),
    DENSITY_OPTIONS,
    DEFAULT_UI_DENSITY_KEY
  );

/** Publish both scales on the root element (see index.css for the consumers). */
export const applyUiScale = (
  { fontScale, uiDensity }: { fontScale?: unknown; uiDensity?: unknown },
  root: HTMLElement | null | undefined
): void => {
  if (!root?.style) {
    return;
  }
  root.style.setProperty(
    FONT_SCALE_CSS_VAR,
    String(resolveFontScale(fontScale))
  );
  root.style.setProperty(
    UI_DENSITY_CSS_VAR,
    String(resolveUiDensity(uiDensity))
  );
};
