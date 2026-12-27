/**
 * Tiny deterministic PRNG for the dev data generator and named scenarios.
 * Pure and dependency-free so the Node test tier can pin determinism.
 */

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** Hash a string seed into an unsigned 32-bit integer. */
export const hashSeed = (seed: unknown) => {
  const text = String(seed ?? '');
  let hash = FNV_OFFSET_BASIS;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
};

const normalizeSeed = (seed: unknown) => {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return Math.floor(seed) >>> 0;
  }
  return hashSeed(seed);
};

/**
 * Mulberry32 generator with small helpers. Returns:
 * `next()` → [0, 1), `int(min, max)` inclusive integers,
 * `float(min, max)`, `chance(p)`, `pick(list)`.
 */
export const createDevRng = (seed: unknown = 'dev-seed') => {
  let state = normalizeSeed(seed) || 0x9e3779b9;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };

  const int = (min: number, max: number) => {
    const low = Math.ceil(Math.min(min, max));
    const high = Math.floor(Math.max(min, max));
    if (high < low) return low;
    return low + Math.floor(next() * (high - low + 1));
  };

  const float = (min: number, max: number) => min + next() * (max - min);

  const chance = (probability: number) => next() < probability;

  const pick = <T>(list: readonly T[]): T | undefined => {
    if (!Array.isArray(list) || list.length === 0) return undefined;
    return list[Math.floor(next() * list.length)];
  };

  const shuffle = <T>(list: readonly T[]): T[] => {
    const copy = Array.isArray(list) ? [...list] : [];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const swapIndex = Math.floor(next() * (index + 1));
      [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
    }
    return copy;
  };

  return { next, int, float, chance, pick, shuffle };
};
