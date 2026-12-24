// Small fetch wrapper (PRD 5 network row): base URL, 10 s timeout, JSON,
// typed errors, device request signing (CONTRACTS 2.2), clock offset from
// GET /v1/time once per session, retries only for GET and POST /v1/records.
import type { ErrorCode, TimeResponse } from '@pixelproof/proto';

import { API_TIMEOUT_MS } from '@/config';
import { signRequest } from '@/crypto/requestSigning';
import { toBase64Url } from '@/lib/bytes';

export type ApiErrorCode = ErrorCode | 'network_error' | 'timeout' | 'bad_response';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: ApiErrorCode,
    public detail: string,
    public requestId: string | null = null,
    public retryAfterS: number | null = null,
  ) {
    super(`${code} (${status}): ${detail}`);
    this.name = 'ApiError';
  }
  /** Could not talk to the directory at all (never shown as "No protection found"). */
  get isNetwork(): boolean {
    return this.code === 'network_error' || this.code === 'timeout';
  }
}

export interface RequestSigner {
  keyId: string;
  sign(message: string): string;
}

export interface RequestOptions {
  query?: Record<string, string>;
  body?: unknown;
  /**
   * Body that depends on this attempt's X-PX-Nonce (CONTRACTS 2.1b: the new
   * key's PoP in a signed key replacement). Rebuilt on every attempt.
   */
  bodyFor?: (nonce: string) => unknown;
  signer?: RequestSigner;
  bearer?: string;
}

export interface ClientDeps {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  nowMs?: () => number;
  randomBytes: (n: number) => Uint8Array;
  sleep?: (ms: number) => Promise<void>;
}

const RETRYABLE_STATUS = new Set([502, 503, 504]);

export class ApiClient {
  private clockOffsetS: number | null = null;
  constructor(private deps: ClientDeps) {}

  private now(): number {
    return (this.deps.nowMs ?? Date.now)();
  }

  /** Server time minus phone time, in seconds (null until synced). */
  get clockOffset(): number | null {
    return this.clockOffsetS;
  }

  async syncClock(): Promise<number> {
    const t0 = this.now();
    const r = await this.request<TimeResponse>('GET', '/v1/time');
    const t1 = this.now();
    this.clockOffsetS = Math.round(r.unix - (t0 + t1) / 2000);
    return this.clockOffsetS;
  }

  /** Corrected Unix seconds used for X-PX-Timestamp. */
  serverNowS(): number {
    return Math.floor(this.now() / 1000) + (this.clockOffsetS ?? 0);
  }

  async request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    if (opts.signer && this.clockOffsetS === null) {
      await this.syncClock().catch(() => undefined);
    }
    const canRetry = method === 'GET' || (method === 'POST' && path === '/v1/records');
    let resynced = false;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once<T>(method, path, opts);
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        if (e.code === 'stale_timestamp' && opts.signer && !resynced) {
          resynced = true;
          await this.syncClock();
          continue;
        }
        const transient = e.isNetwork || RETRYABLE_STATUS.has(e.status);
        if (!canRetry || !transient || attempt >= 2) throw e;
        await (this.deps.sleep ?? defaultSleep)(400 * (attempt + 1));
      }
    }
  }

  private async once<T>(method: string, path: string, opts: RequestOptions): Promise<T> {
    const nonce = toBase64Url(this.deps.randomBytes(16));
    const rawBody = opts.bodyFor ? opts.bodyFor(nonce) : opts.body;
    const body = rawBody === undefined ? undefined : JSON.stringify(rawBody);
    const qs = encodeQuery(opts.query);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
    if (opts.signer) {
      // Fresh nonce per attempt, so a retry is never a replay. The query that is
      // signed is the exact string on the wire (encodeQuery drops empty values;
      // signing opts.query would cover pairs the server never receives).
      const { headers: sh } = signRequest({
        method,
        path,
        query: qs,
        body,
        keyId: opts.signer.keyId,
        timestamp: this.serverNowS(),
        nonce,
        sign: (m) => opts.signer!.sign(m),
      });
      Object.assign(headers, sh);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.deps.timeoutMs ?? API_TIMEOUT_MS);
    let res: Response;
    try {
      res = await (this.deps.fetchImpl ?? fetch)(this.deps.baseUrl.replace(/\/$/, '') + path + (qs ? `?${qs}` : ''), {
        method,
        headers,
        body,
        signal: controller.signal,
      });
    } catch (e) {
      const aborted = controller.signal.aborted || (e instanceof Error && e.name === 'AbortError');
      throw new ApiError(0, aborted ? 'timeout' : 'network_error', aborted ? 'request timed out' : 'network request failed');
    } finally {
      clearTimeout(timer);
    }
    return parseResponse<T>(res);
  }
}

function defaultSleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms));
}

export function encodeQuery(q?: Record<string, string>): string {
  if (!q) return '';
  return Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

/**
 * Errors Caddy answers itself with a non-JSON body (request_body max_size,
 * rate limiting). A bare 404 is deliberately absent: an HTML 404 means a wrong
 * base URL or proxy, and must stay "can't reach the directory", never "No
 * protection found".
 */
const PROXY_STATUS_CODES: Partial<Record<number, ErrorCode>> = {
  413: 'payload_too_large',
  415: 'unsupported_media_type',
  429: 'rate_limited',
};

export async function parseResponse<T>(res: Response): Promise<T> {
  const requestId = res.headers.get('X-Request-Id');
  if (res.status === 204) return undefined as T;
  let json: unknown = null;
  try {
    const text = await res.text();
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (res.ok) {
    if (json === null) throw new ApiError(res.status, 'bad_response', 'empty or invalid JSON', requestId);
    return json as T;
  }
  const err = (json ?? {}) as Partial<{ code: ErrorCode; detail: string; title: string; request_id: string }>;
  const retryAfter = res.headers.get('Retry-After');
  return Promise.reject(
    new ApiError(
      res.status,
      typeof err.code === 'string' ? err.code : (PROXY_STATUS_CODES[res.status] ?? (res.status >= 500 ? 'internal_error' : 'bad_response')),
      err.detail ?? err.title ?? `HTTP ${res.status}`,
      err.request_id ?? requestId,
      retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null,
    ),
  );
}
