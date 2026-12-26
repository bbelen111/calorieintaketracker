/** Building blocks shared by the domain types. Types only, no runtime code. */

declare const dateKeyBrand: unique symbol;
declare const signBrand: unique symbol;

/**
 * A validated `YYYY-MM-DD` calendar day. Get one from `utils/data/dateKeys.ts`
 * or `normalizeDateKey`; a plain string is not accepted where one is needed.
 */
export type DateKey = string & { readonly [dateKeyBrand]: true };

/**
 * Daily kcal where POSITIVE = DEFICIT: everything persisted (`deficit`,
 * `goalTarget`, `goalDailyBalanceTarget`) and the rolling balance.
 */
export type DeficitKcal = number & { readonly [signBrand]: 'deficit' };

/**
 * Daily kcal where POSITIVE = SURPLUS: a goal's `calorieDelta`, a phase's
 * planned change, and anything shown with a sign. Negate to get a
 * `DeficitKcal`; the two are never assignable to each other.
 */
export type SurplusKcal = number & { readonly [signBrand]: 'surplus' };

/** Ids are generated strings, or epoch-ms numbers on older records. */
export type EntityId = string | number;

export type Gender = 'male' | 'female';
export type DayType = 'training' | 'rest';

/**
 * An object that has not been validated: a stored document, an import, a form
 * draft. The keys are known, their values are not.
 */
export type Untrusted<T> =
  { readonly [K in keyof T]?: unknown } | null | undefined;
