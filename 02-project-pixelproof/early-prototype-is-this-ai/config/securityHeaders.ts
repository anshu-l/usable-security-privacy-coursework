/**
 * Single source of truth for the Content-Security-Policy and other security headers
 * (SPEC §10.3, controls C1 and C3).
 *
 * The same policy appears in three places:
 *   1. a <meta http-equiv="Content-Security-Policy"> tag in index.html, study.html and lab.html
 *   2. the HTTP headers sent by `vite preview` (vite.config.ts)
 *   3. public/_headers (used by static hosts such as Netlify and Cloudflare Pages)
 * tests/security/csp.test.ts fails if any of them drifts from this file.
 *
 * NEVER loosen a directive here without a dated entry in docs/DECISIONS.md.
 */

/** Production policy. Each directive is explained next to it. */
export const CSP_DIRECTIVES: readonly (readonly [string, string])[] = [
  // Deny everything by default; each resource type below is then opened as narrowly as possible.
  ['default-src', "'none'"],
  // Scripts only from our own origin. 'wasm-unsafe-eval' lets WebAssembly (the ONNX runtime)
  // compile; it does NOT allow JavaScript eval() or new Function().
  ['script-src', "'self' 'wasm-unsafe-eval'"],
  // Web Workers (the detector and onnxruntime's threads) only from our own files. The SPEC's
  // draft allowed blob: too; M1 testing showed it is unused, so it was removed (D-018).
  ['worker-src', "'self'"],
  // fetch()/XHR/WebSocket only to our own origin: this is what makes "your image never
  // leaves this device" enforced by the browser, not just promised.
  ['connect-src', "'self'"],
  // Images from our origin, and blob:/data: URLs we create locally for thumbnails.
  ['img-src', "'self' blob: data:"],
  // Stylesheets only from our own files. No inline <style> or style="" attributes.
  ['style-src', "'self'"],
  // Fonts only from our origin (we ship none; no Google Fonts or other CDNs).
  ['font-src', "'self'"],
  // Web app manifest (for a possible installable version later) only from our origin.
  ['manifest-src', "'self'"],
  // Stops injected <base> tags from redirecting relative URLs to another site.
  ['base-uri', "'none'"],
  // Forms may not submit anywhere: we never send data to a server.
  ['form-action', "'none'"],
  // No plugins (<object>, <embed>).
  ['object-src', "'none'"],
  // DOM XSS sinks (innerHTML, script.src, new Worker(url), ...) only accept Trusted Types
  // objects created by the named policies below. Browsers without Trusted Types ignore this.
  ['require-trusted-types-for', "'script'"],
  // The only Trusted Types policy names allowed to exist. No 'default' policy, ever.
  //  - detector-worker: src/engine/detectorClient.ts; accepts exactly our own bundled worker
  //    script URL (DECISIONS D-017).
  //  - ort-policy: reserved by the SPEC for onnxruntime-web, if it ever needs one.
  ['trusted-types', 'detector-worker ort-policy'],
];

/**
 * Directives that browsers ignore (and warn about) inside a <meta> tag, so they are
 * sent only as HTTP headers.
 */
export const CSP_HEADER_ONLY_DIRECTIVES: readonly (readonly [string, string])[] = [
  // Nobody may put our pages inside an <iframe> (clickjacking protection).
  ['frame-ancestors', "'none'"],
];

function serialise(directives: readonly (readonly [string, string])[]): string {
  return directives.map(([name, value]) => `${name} ${value}`).join('; ');
}

/** Policy used in the <meta> tag of every HTML page. */
export const CSP_META = serialise(CSP_DIRECTIVES);

/** Policy used in the Content-Security-Policy HTTP header. */
export const CSP_HEADER = serialise([...CSP_DIRECTIVES, ...CSP_HEADER_ONLY_DIRECTIVES]);

/**
 * DEV SERVER ONLY (`npm run dev`). Vite's hot-reload client needs a WebSocket, injects
 * CSS as <style> tags and draws its error overlay with innerHTML. These relaxations are
 * applied by a plugin that only runs in `vite serve`; builds and `vite preview` always
 * use CSP_META / CSP_HEADER above.
 */
export const CSP_DEV = serialise(
  CSP_DIRECTIVES.filter(
    ([name]) => name !== 'require-trusted-types-for' && name !== 'trusted-types',
  ).map(([name, value]): [string, string] => {
    if (name === 'connect-src') return [name, `${value} ws://localhost:* ws://127.0.0.1:*`];
    if (name === 'style-src') return [name, `${value} 'unsafe-inline'`];
    return [name, value];
  }),
);

/**
 * Cross-origin isolation. Required for multi-threaded WebAssembly (SharedArrayBuffer) and
 * also stops other sites from reading or embedding our resources.
 */
export const ISOLATION_HEADERS: Readonly<Record<string, string>> = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** Full header set for production-like serving (vite preview, public/_headers). */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': CSP_HEADER,
  // Browsers must not guess file types (stops e.g. an image being run as a script).
  'X-Content-Type-Options': 'nosniff',
  // Never tell other sites which page a visitor came from.
  'Referrer-Policy': 'no-referrer',
  // Turn off powerful browser features we never use. `browsing-topics` replaces the
  // obsolete `interest-cohort` (see DECISIONS.md, 2026-09-30).
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), usb=(), payment=(), browsing-topics=()',
  ...ISOLATION_HEADERS,
};

/** The exact <meta> tag every HTML page must contain. */
export const CSP_META_TAG = `<meta http-equiv="Content-Security-Policy" content="${CSP_META}" />`;
