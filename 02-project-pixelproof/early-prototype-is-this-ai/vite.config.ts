import { defaultClientConditions } from 'vite';
import { defineConfig, type Plugin } from 'vitest/config';
import {
  CSP_DEV,
  CSP_META,
  ISOLATION_HEADERS,
  SECURITY_HEADERS,
} from './config/securityHeaders.ts';

/**
 * DEV SERVER ONLY: swaps the production CSP <meta> tag for the relaxed dev policy that
 * Vite's hot-reload client needs. `apply: 'serve'` guarantees this never runs during
 * `vite build`, so built pages always carry the production policy.
 * Fails loudly if a page is missing the exact production tag.
 */
function devOnlyCsp(): Plugin {
  return {
    name: 'is-this-ai:dev-only-csp',
    apply: 'serve',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const prodContent = `content="${CSP_META}"`;
        if (!html.includes(prodContent)) {
          throw new Error(`${ctx.path}: missing the production CSP <meta> tag`);
        }
        return html.replace(prodContent, `content="${CSP_DEV}"`);
      },
    },
  };
}

export default defineConfig({
  // Multi-page app: unknown URLs return 404 instead of silently serving index.html.
  appType: 'mpa',
  plugins: [devOnlyCsp()],
  resolve: {
    // Use onnxruntime-web's "external wasm" build: its runtime glue (.mjs) and WebAssembly
    // are loaded from our own /ort/ folder (scripts/copy-ort.mjs) instead of being inlined,
    // so its helper threads load onnxruntime's own file, not our worker (DECISIONS D-016).
    conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  server: {
    // Cross-origin isolation in dev too, so multi-threaded WASM behaves like production.
    headers: { ...ISOLATION_HEADERS, 'X-Content-Type-Options': 'nosniff' },
  },
  preview: {
    headers: { ...SECURITY_HEADERS },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Never turn small files into data: URLs; everything stays a same-origin file.
    assetsInlineLimit: 0,
    // Our target browsers support modulepreload natively; no polyfill code needed.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        index: 'index.html',
        study: 'study.html',
        lab: 'lab.html',
      },
    },
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // The worker entry runs onnxruntime-web, which only works in a real browser; it is
      // exercised by `npm run browser-check` (self-test, and with --full the parity test).
      exclude: ['src/**/*.d.ts', 'src/engine/worker/detector.worker.ts'],
      reporter: ['text-summary', 'text'],
      // SPEC §12 coverage targets.
      thresholds: {
        lines: 70,
        functions: 70,
        branches: 70,
        statements: 70,
        'src/engine/**/*.ts': { lines: 85, functions: 85, branches: 85, statements: 85 },
        'src/engine/combine.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
      },
    },
  },
});
