/**
 * Compile-time gate for the in-app Developer tools (Settings -> Developer).
 *
 * Two separate questions, so production ships none of it while tests and QA
 * builds can still opt in:
 *
 * - `DEV_TOOLS_ENABLED`: should the Developer category/page be available right
 *   now? Auto-on in the Vite dev server; OFF in Vitest (MODE === 'test') so
 *   none of the existing SettingsModal / orchestrator specs suddenly see an
 *   extra category; opt-in for QA device builds via `VITE_DEV_TOOLS=true`;
 *   always off in a normal production build.
 * - `DEV_TOOLS_COMPILED`: was the dev section chunk compiled into this bundle
 *   at all? False in a normal production build, which lets Rollup drop the
 *   lazy import and emit no dev chunk. True in dev, tests, and QA builds.
 *
 * Both expressions are direct `import.meta.env.*` reads so Vite's static
 * replacements fold them to constants and dead-code elimination removes every
 * dev branch from a release build.
 */
export const DEV_TOOLS_ENABLED =
  import.meta.env.VITE_DEV_TOOLS === 'true' ||
  (import.meta.env.DEV && import.meta.env.MODE !== 'test');

export const DEV_TOOLS_COMPILED =
  import.meta.env.MODE !== 'production' ||
  import.meta.env.VITE_DEV_TOOLS === 'true';
