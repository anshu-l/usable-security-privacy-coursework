// First import of e2e.ts: app/src/api/index.ts reads its base URL when it is
// first imported, so the registry address must be in place before that.
const i = process.argv.indexOf('--base-url');
export const baseUrl = (i > 0 ? process.argv[i + 1] : 'http://127.0.0.1:8000').replace(/\/$/, '');
process.env.EXPO_PUBLIC_API_BASE_URL = baseUrl;

/** Second registry on the default (strict) rate-limit profile, used only for the explicit limit checks. */
const j = process.argv.indexOf('--limits-url');
export const limitsUrl = j > 0 ? process.argv[j + 1].replace(/\/$/, '') : null;
