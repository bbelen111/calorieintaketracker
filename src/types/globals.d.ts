/**
 * Stricter signatures for a few built-ins, used only by the type checker.
 *
 * `Number.isFinite` narrows a value that may be missing (`number | null`,
 * `unknown`), and stays a plain boolean for something already typed `number`,
 * where "not finite" still means NaN or Infinity; `Number.isInteger` is the same. `filter(Boolean)` drops the
 * empty values from the element type. `Array.isArray` gives `unknown[]` rather
 * than `any[]` for untyped input.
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
