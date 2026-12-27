/**
 * Stricter signatures for a few built-ins, used only by the type checker.
 *
 * `Number.isFinite` narrows a value that may be missing (`number | null`,
 * `unknown`), and stays a plain boolean for something already typed `number`,
 * where "not finite" still means NaN or Infinity; `Number.isInteger` is the same.
 * `filter(Boolean)` drops the empty values from the element type.
 * `Array.isArray` gives `unknown[]` rather than `any[]` for untyped input.
 * `includes`, `Set.has` and `Object.hasOwn` narrow a wider value (a stored
 * string, `unknown`) to the known ones.
 */
interface NumberConstructor {
  isFinite(value: number): boolean;
  isFinite(value: unknown): value is number;
  isInteger(value: number): boolean;
  isInteger(value: unknown): value is number;
}

interface Array<T> {
  filter(
    predicate: BooleanConstructor
  ): Exclude<T, null | undefined | false | 0 | ''>[];
}

interface ArrayConstructor {
  isArray(value: unknown): value is unknown[];
}

interface ReadonlyArray<T> {
  includes(value: T, fromIndex?: number): boolean;
  includes(value: unknown): value is T;
}

interface Array<T> {
  includes(value: T, fromIndex?: number): boolean;
  includes(value: unknown): value is T;
}

interface ReadonlySet<T> {
  has(value: T): boolean;
  has(value: unknown): value is T;
}

interface Set<T> {
  has(value: T): boolean;
  has(value: unknown): value is T;
}

interface ObjectConstructor {
  hasOwn<T extends object>(table: T, key: PropertyKey): key is keyof T;
}

/** Parsed text can hold anything: check it before use. */
interface JSON {
  parse(text: string): unknown;
}

interface Body {
  json(): Promise<unknown>;
}

/** Anything can be thrown: read its text with `getErrorMessage`. */
interface Promise<T> {
  catch<Result = never>(
    onrejected?: ((reason: unknown) => Result | PromiseLike<Result>) | null
  ): Promise<T | Result>;
}

/** Phone browsers support it; the DOM types do not list it. */
interface MediaTrackCapabilities {
  torch?: boolean;
}

interface MediaTrackConstraintSet {
  torch?: boolean;
}

/** Clearing a timer that is not set does nothing, so a ref may hold `null`. */
declare function clearTimeout(
  id: ReturnType<typeof setTimeout> | null | undefined
): void;
