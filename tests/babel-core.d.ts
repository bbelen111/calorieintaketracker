/** `@babel/core` ships no types; this is the one function the tests call. */
declare module '@babel/core' {
  export function parseSync(
    code: string,
    options: object
  ): { program: { type: string } };
}
