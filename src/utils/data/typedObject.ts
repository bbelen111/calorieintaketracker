/**
 * `Object` helpers that keep the key type. TypeScript types `Object.keys` as
 * `string[]` because an object may hold more keys than its type names; use
 * these only on tables and records whose keys are all known.
 */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export const keysOf = <T extends object>(table: T): (keyof T & string)[] =>
  Object.keys(table) as (keyof T & string)[];

export const entriesOf = <T extends object>(
  table: T
): [keyof T & string, T[keyof T & string]][] =>
  Object.entries(table) as [keyof T & string, T[keyof T & string]][];

/** One value per key, so no key can be forgotten. */
export const recordOf = <Key extends string, Value>(
  keys: readonly Key[],
  getValue: (key: Key) => Value
): Record<Key, Value> =>
  Object.fromEntries(keys.map((key) => [key, getValue(key)])) as Record<
    Key,
    Value
  >;

/** A deep copy of plain data, for engines without `structuredClone`. */
export const cloneJson = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value)) as T;
