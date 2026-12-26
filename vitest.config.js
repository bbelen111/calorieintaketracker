import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Dedicated config for the UI tier (hooks + components).
//
// Intentionally standalone rather than extending `vite.config.js`: that file
// carries the app's Rolldown `manualChunks` build options, which have no place
// in a test run (and previously broke `dist/index.html` emission when
// misconfigured). Only the React JSX transform is shared, via the same plugin.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: false,
    // UI specs live next to their source and use `.spec.*`; the Node runner
    // owns `tests/**/*.test.js`. The two never overlap.
    include: ['src/**/*.spec.{js,jsx,ts,tsx}'],
    setupFiles: ['src/tests/setup.js'],
    css: false,
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      // Scope the UI tier's coverage to what this tier actually owns. Logic-only
      // modules are covered by the Node tier (`npm run test:coverage`), so
      // including all of `src/**` here would report them at 0% and make the
      // headline number meaningless.
      include: [
        'src/components/**/*.{js,jsx,ts,tsx}',
        'src/hooks/**/*.{js,jsx,ts,tsx}',
        'src/utils/visuals/modalStack.js',
        // Plugin-boundary service owned by this tier (the rest of services/** is
        // logic-only and covered by the Node tier).
        'src/services/barcodeScanner.js',
      ],
      exclude: ['src/tests/**', 'src/**/*.spec.{js,jsx,ts,tsx}'],
      reporter: ['text-summary', 'text'],
      // Floors, not exact ratchets: set well below the current measured values
      // (lines 71.7 / branches 60.2 / functions 66.9, Dec 2026) because this
      // tier's aggregate tracks which surfaces have a mount spec, so adding an
      // untested modal nudges rather than blocks CI, while a real collapse fails
      // the build. Raise these as coverage improves.
      thresholds: {
        lines: 22,
        branches: 11,
        functions: 18,
      },
    },
  },
});
