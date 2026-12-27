import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Dev-only middleware: Vite responds with `304 Not Modified` on `If-None-Match`
// for `/src/*` modules; on Chromium profiles with a corrupted local disk cache,
// those `304`s fail with `net::ERR_CACHE_READ_FAILURE` and break `React.lazy()`
// dynamic imports. Stripping conditional headers in dev serves modules from
// Vite's in-memory transform cache as `200 OK` without affecting `vite build`
// or pre-bundled deps.
const disableDev304Plugin: Plugin = {
  name: 'disable-dev-304-cache',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url && !req.url.includes('/node_modules/.vite/deps/')) {
        delete req.headers['if-none-match'];
        delete req.headers['if-modified-since'];
      }
      next();
    });
  },
};

// Release builds (`VITE_DEV_TOOLS` unset) must ship zero dev-tool code. Rollup
// folds the `DEV_TOOLS_*` gates so the dev-only `import()` expressions vanish
// from emitted code, but still emits their chunks and keeps dead
// `dynamicImports` metadata pointing at them. Delete any chunk made purely of
// `src/dev/**` modules only after proving no remaining chunk statically
// imports it or names it in emitted code; fail the build otherwise, so a
// future live prod -> dev import can never ship a missing chunk. QA builds
// with `VITE_DEV_TOOLS=true` keep them.
const DEV_MODULE_PATH = /[\\/]src[\\/]dev[\\/]/;
const normalizeChunkRef = (value: string) =>
  String(value)
    .replace(/^\.\//, '')
    .replace(/^assets\//, '');

const pruneDevToolsPlugin = (includeDevTools: boolean): Plugin => ({
  name: 'prune-dev-tools',
  apply: 'build',
  generateBundle(_options, bundle) {
    if (includeDevTools) return;

    const candidates = Object.entries(bundle).filter(
      ([, output]) =>
        output.type === 'chunk' &&
        (output.moduleIds ?? Object.keys(output.modules ?? {})).length > 0 &&
        (output.moduleIds ?? Object.keys(output.modules ?? {})).every((id) =>
          DEV_MODULE_PATH.test(id)
        )
    );
    if (candidates.length === 0) return;

    const candidateNames = new Set(
      candidates.map(([fileName]) => normalizeChunkRef(fileName))
    );
    const candidateBases = new Set(
      candidates.map(([fileName]) => String(fileName).split(/[\\/]/).pop())
    );
    const referencedBy: string[] = [];
    Object.entries(bundle).forEach(([fileName, output]) => {
      if (
        output.type !== 'chunk' ||
        candidateNames.has(normalizeChunkRef(fileName))
      ) {
        return;
      }
      // A STATIC import is always live: deleting the target would break the
      // release bundle. `dynamicImports` is only metadata here — Rolldown
      // keeps entries for gated-out import() expressions that no longer appear
      // in the emitted code, which is why those dev chunks are prunable.
      (output.imports ?? []).forEach((dep) => {
        if (candidateNames.has(normalizeChunkRef(dep))) {
          referencedBy.push(`${fileName} -> ${dep} (static import)`);
        }
      });
      const code = typeof output.code === 'string' ? output.code : '';
      candidateBases.forEach((base) => {
        if (base && code.includes(base)) {
          referencedBy.push(`${fileName} references ${base} in emitted code`);
        }
      });
    });
    if (referencedBy.length > 0) {
      throw new Error(
        `Developer tools chunk is referenced by production code: ${referencedBy.join(', ')}. ` +
          'Fix the DEV_TOOLS_* gates instead of pruning a live chunk.'
      );
    }

    candidates.forEach(([fileName]) => delete bundle[fileName]);
  },
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const includeDevTools = env.VITE_DEV_TOOLS === 'true';

  return {
    plugins: [
      react(),
      disableDev304Plugin,
      pruneDevToolsPlugin(includeDevTools),
    ],
    // Dev-only dependency pre-bundling. These packages are only reachable
    // through lazy/dynamic imports (React.lazy modals, notification/HR service
    // bridges), so Vite's startup scan can miss them in a stale cache and then
    // re-optimize the first time the surface opens. That runtime re-optimization
    // changes the deps hash while the lazy import is in flight, aborting it with
    // "504 (Outdated Optimize Dep)" and crashing the dynamic import. Declaring
    // them up front keeps the optimizer hash stable for the whole session.
    optimizeDeps: {
      include: [
        '@capacitor/barcode-scanner',
        '@capacitor-community/bluetooth-le',
        '@capacitor-community/keep-awake',
        '@capacitor/filesystem',
        '@capacitor/local-notifications',
        '@capacitor/push-notifications',
        '@capacitor/share',
        'sql.js',
      ],
    },
    server: {
      host: true, // This is fine to keep
      port: 5173, // Enforce port 5173 explicitly
      strictPort: true, // Don't let it switch to 5174 if 5173 is busy
      // Only keep this proxy if you are ACTUALLY running a separate backend server on port 3000
      // proxy: {
      //   '/api': {
      //     target: 'http://localhost:3000',
      //     changeOrigin: true,
      //   },
      // },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('/react/') || id.includes('/react-dom/')) {
                return 'chunk-react';
              }

              if (id.includes('/framer-motion/')) {
                return 'chunk-framer-motion';
              }

              if (
                id.includes('/zustand/') ||
                id.includes('/zustand/traditional') ||
                id.includes('/zustand/middleware')
              ) {
                return 'chunk-zustand';
              }

              // The barcode scanner's web fallback bundles html5-qrcode
              // (~350 kB min) and is dynamically imported by the plugin itself
              // ("web: () => import('./web')"). It is only reachable through the
              // lazy Food Search chunk and never runs on native — keep it OUT
              // of the boot-critical capacitor chunk (pulled in at launch via
              // the static @capacitor/keyboard import in main.tsx) so rolldown
              // preserves its own async chunk. Check this BEFORE the generic
              // @capacitor rule below.
              // html5-qrcode is the barcode scanner's WEB-only decode engine
              // (~350 kB min), statically imported only by the plugin's async
              // `web.js`. Without this rule rolldown hoists it into the Food
              // Search chunk (its nearest static graph); with it the engine
              // stays in its own chunk, fetched only when a web-platform scan
              // actually initialises — never on native.
              if (id.includes('/html5-qrcode/')) {
                return 'chunk-html5-qrcode';
              }

              if (id.includes('/@capacitor/barcode-scanner')) {
                return undefined;
              }

              // The live heart-rate sensor (Bluetooth LE) and keep-awake
              // plugins are dynamically imported by services/heartRateSensor.ts
              // only when the user pairs or records. Keep them in their own
              // async chunks — never in the boot-critical capacitor chunk.
              if (id.includes('/@capacitor-community/')) {
                return undefined;
              }

              // Local and remote push notification plugins are dynamically
              // imported by services/notificationBridge.ts so they never enter
              // the boot-critical capacitor chunk.
              if (
                id.includes('/@capacitor/local-notifications') ||
                id.includes('/@capacitor/push-notifications')
              ) {
                return undefined;
              }

              if (
                id.includes('/@capacitor/') ||
                id.includes('/@capgo/capacitor-health') ||
                id.includes('/@capgo/capacitor-navigation-bar')
              ) {
                return 'chunk-capacitor';
              }

              if (id.includes('/lucide-react/')) {
                return 'chunk-lucide';
              }

              if (id.includes('/dexie/')) {
                return 'chunk-dexie';
              }

              if (id.includes('/sql.js/')) {
                return 'chunk-sql-vendor';
              }
            }

            if (id.includes('/src/services/foodCatalog.ts')) {
              return 'chunk-food-catalog';
            }

            if (id.includes('/src/services/openrouter.ts')) {
              return 'chunk-openrouter';
            }

            return undefined;
          },
        },
      },
    },
  };
});
