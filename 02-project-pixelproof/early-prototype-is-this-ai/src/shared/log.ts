/**
 * Development-only logging (SPEC P5).
 *
 * `import.meta.env.DEV` is replaced by `false` in production builds, so every call below
 * becomes dead code and is removed by the bundler: production builds never log.
 * ESLint forbids `console` everywhere else, so all logging must come through here.
 *
 * Never pass image data, file names or metadata values, even in development.
 */
export function devWarn(message: string, detail?: unknown): void {
  if (import.meta.env.DEV) {
    console.warn(`[is-this-ai] ${message}`, detail ?? '');
  }
}

export function devInfo(message: string): void {
  if (import.meta.env.DEV) {
    console.info(`[is-this-ai] ${message}`);
  }
}
