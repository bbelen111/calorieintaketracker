import type { Mock } from 'vitest';

/** Whether a key stands for a whole set (`Record<DateKey, …>`), not one name. */
type IsIndex<Key extends PropertyKey> =
  Record<never, never> extends Record<Key, 1> ? true : false;

type AnyFunction = (...args: never[]) => unknown;

/**
 * A type loosened for fixtures: every field is optional, however deep, and
 * literals and branded strings (`GoalKey`, `DateKey`…) are plain strings and
 * numbers. A spec fills in only what its case is about, then casts at the call.
 */
export type Loose<T> = unknown extends T
  ? T
  : T extends string
    ? string
    : T extends number
      ? number
      : T extends AnyFunction
        ? T
        : T extends Date
          ? unknown
          : T extends readonly (infer Item)[]
            ? Loose<Item>[]
            : T extends object
              ? {
                  [
                    Key in keyof T as IsIndex<Key> extends true ? string : Key
                  ]?: Loose<T[Key]>;
                }
              : T;

/**
 * What a spec may override in a hook's options or a component's props: loose
 * data, and a spy for each callback so the spec can read its calls.
 */
export type Overrides<Props> = {
  [Key in keyof Props]?: NonNullable<Props[Key]> extends AnyFunction
    ? Mock
    : Loose<Props[Key]>;
};

/** What a spec's stand-in `ResizeObserver` records, and how it reports a size. */
export interface FakeResizeObserver {
  callback: (
    entries: { contentRect: { width: number; height: number } }[]
  ) => void;
  observed: Element[];
}
