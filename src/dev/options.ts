/** `value` as one of `options`, or `undefined` when it is none of them. */
export const matchOption = <T extends string>(
  options: readonly T[],
  value: unknown
): T | undefined => options.find((option) => option === value);
