/**
 * The few Node modules a spec may use. The full `@types/node` is left out of
 * this project on purpose: its globals would change what `setTimeout` and
 * friends return in app code.
 */
declare module 'node:fs' {
  const fs: { readFileSync: (path: string) => Uint8Array };
  export default fs;
}

declare module 'node:path' {
  const path: { resolve: (...segments: string[]) => string };
  export default path;
}

declare module 'node:process' {
  const process: { cwd: () => string };
  export default process;
}
