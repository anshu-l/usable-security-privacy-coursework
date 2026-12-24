import { buildRegMessage, buildReqMessage, EMPTY_SHA256 } from '@pixelproof/proto';

import { ApiClient, ApiError } from '@/api/client';
import { publicKeyFromSeed, signMessage, verifyMessage } from '@/crypto/ed25519';
import { sha256HexSync } from '@/crypto/hash';
import { fromHex, toBase64 } from '@/lib/bytes';
import { vector } from './helpers';

const seed = fromHex(vector('crypto.json').seed_hex);
const PUB = toBase64(publicKeyFromSeed(seed));

type Call = { url: string; init: RequestInit };

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req-1', ...headers },
  });
}

function makeClient(responses: (Response | Error | 'hang')[], nowMs = 1_792_321_000_000) {
  const calls: Call[] = [];
  let i = 0;
  const fetchImpl = jest.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses[Math.min(i++, responses.length - 1)];
    if (r === 'hang') {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => {
          const e = new Error('aborted');
          e.name = 'AbortError';
          reject(e);
        });
      });
    }
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
  let n = 0;
  const client = new ApiClient({
    baseUrl: 'https://10.0.0.2/',
    fetchImpl,
    nowMs: () => nowMs,
    timeoutMs: 50,
    randomBytes: (len) => new Uint8Array(len).fill(++n),
    sleep: async () => undefined,
  });
  return { client, calls };
}

const errBody = (code: string, status: number, detail = 'x') => ({
  type: `https://pixelproof.local/errors/${code}`,
  title: 'Error',
  status,
  code,
  detail,
  request_id: 'rid-42',
});

describe('error mapping', () => {
  test('RFC 9457 body → typed ApiError with code, detail, request id and Retry-After', async () => {
    const { client } = makeClient([jsonResponse(429, errBody('rate_limited', 429, 'slow down'), { 'Retry-After': '30' })]);
    const e = (await client.request('POST', '/v1/otp/request', { body: { email: 'kabir@iiitd.ac.in' } }).catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 429, code: 'rate_limited', detail: 'slow down', requestId: 'rid-42', retryAfterS: 30 });
    expect(e.isNetwork).toBe(false);
  });

  test('404 not_found', async () => {
    const { client } = makeClient([jsonResponse(404, errBody('not_found', 404))]);
    await expect(client.request('GET', '/v1/records/0123456789abcdef')).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  test('non-JSON 5xx → internal_error; non-JSON 4xx → bad_response', async () => {
    const a = makeClient([jsonResponse(500, '<html>oops</html>')]);
    await expect(a.client.request('POST', '/v1/otp/verify', { body: {} })).rejects.toMatchObject({ code: 'internal_error', status: 500 });
    const b = makeClient([jsonResponse(400, 'nope')]);
    await expect(b.client.request('POST', '/v1/otp/verify', { body: {} })).rejects.toMatchObject({ code: 'bad_response' });
  });

  test('non-JSON proxy answers: 413/429 keep their meaning; an HTML 404 is never not_found', async () => {
    const a = makeClient([jsonResponse(413, '<html>413 Request Entity Too Large</html>')]);
    await expect(a.client.request('POST', '/v1/otp/verify', { body: {} })).rejects.toMatchObject({ code: 'payload_too_large' });
    const b = makeClient([jsonResponse(429, 'slow down', { 'Retry-After': '5' })]);
    await expect(b.client.request('POST', '/v1/otp/verify', { body: {} })).rejects.toMatchObject({ code: 'rate_limited', retryAfterS: 5 });
    const c = makeClient([jsonResponse(404, '<html>Not Found</html>')]);
    await expect(c.client.request('GET', '/v1/records/0123456789abcdef')).rejects.toMatchObject({ code: 'bad_response', status: 404 });
  });

  test('fetch throws → network_error', async () => {
    const { client } = makeClient([new TypeError('Network request failed')]);
    const e = (await client.request('POST', '/v1/otp/request', { body: {} }).catch((x: unknown) => x)) as ApiError;
    expect(e.code).toBe('network_error');
    expect(e.isNetwork).toBe(true);
  });

  test('timeout → timeout', async () => {
    const { client } = makeClient(['hang']);
    await expect(client.request('POST', '/v1/otp/request', { body: {} })).rejects.toMatchObject({ code: 'timeout' });
  });

  test('204 → undefined, 200 → parsed JSON', async () => {
    const { client } = makeClient([new Response(null, { status: 204 }), jsonResponse(200, { status: 'ok' })]);
    await expect(client.request('DELETE', '/v1/records/0123456789abcdef')).resolves.toBeUndefined();
    await expect(client.request('GET', '/v1/health')).resolves.toEqual({ status: 'ok' });
  });
});

describe('retries', () => {
  test('GET is retried on network errors and 503', async () => {
    const { client, calls } = makeClient([new TypeError('x'), jsonResponse(503, 'busy'), jsonResponse(200, { status: 'ok' })]);
    await expect(client.request('GET', '/v1/health')).resolves.toEqual({ status: 'ok' });
    expect(calls).toHaveLength(3);
  });

  test('GET gives up after 3 attempts', async () => {
    const { client, calls } = makeClient([new TypeError('x')]);
    await expect(client.request('GET', '/v1/health')).rejects.toMatchObject({ code: 'network_error' });
    expect(calls).toHaveLength(3);
  });

  test('non-idempotent POST is never retried', async () => {
    const { client, calls } = makeClient([new TypeError('x'), jsonResponse(202, {})]);
    await expect(client.request('POST', '/v1/otp/request', { body: {} })).rejects.toMatchObject({ code: 'network_error' });
    expect(calls).toHaveLength(1);
  });

  test('4xx is never retried, even for GET', async () => {
    const { client, calls } = makeClient([jsonResponse(404, errBody('not_found', 404))]);
    await expect(client.request('GET', '/v1/records/0123456789abcdef')).rejects.toMatchObject({ code: 'not_found' });
    expect(calls).toHaveLength(1);
  });

  test('POST /v1/records is retried with a fresh nonce and the same body', async () => {
    const time = jsonResponse(200, { now: '2026-10-18T10:42:07Z', unix: 1792321327 });
    const { client, calls } = makeClient([time, new TypeError('x'), jsonResponse(201, { photo_id: 'a', received_at: 'b' })]);
    const signer = { keyId: 'KEY_8F2K9Q1ZP3TA', sign: (m: string) => signMessage(seed, m) };
    await client.request('POST', '/v1/records', { signer, body: { photo_id: 'a' } });
    const posts = calls.filter((c) => c.url.endsWith('/v1/records'));
    expect(posts).toHaveLength(2);
    const h = (c: Call) => c.init.headers as Record<string, string>;
    expect(h(posts[0])['X-PX-Nonce']).not.toBe(h(posts[1])['X-PX-Nonce']);
    expect(posts[0].init.body).toBe(posts[1].init.body);
  });
});

describe('signed requests and clock offset', () => {
  test('syncs /v1/time once, signs with corrected time, signature verifies', async () => {
    // Phone clock is 1000 s behind the server.
    const serverUnix = 1_792_322_000;
    const { client, calls } = makeClient(
      [jsonResponse(200, { now: 'x', unix: serverUnix }), jsonResponse(200, { items: [], next_cursor: null }), jsonResponse(200, { items: [], next_cursor: null })],
      (serverUnix - 1000) * 1000,
    );
    const signer = { keyId: 'KEY_8F2K9Q1ZP3TA', sign: (m: string) => signMessage(seed, m) };
    await client.request('GET', '/v1/records', { signer, query: { limit: '20', cursor: 'abc d' } });
    await client.request('GET', '/v1/records', { signer, query: { limit: '20' } });
    expect(calls.filter((c) => c.url.includes('/v1/time'))).toHaveLength(1);
    expect(client.clockOffset).toBe(1000);

    const first = calls[1];
    expect(first.url).toBe('https://10.0.0.2/v1/records?limit=20&cursor=abc%20d');
    const h = first.init.headers as Record<string, string>;
    expect(h['X-PX-Timestamp']).toBe(String(serverUnix));
    expect(h['X-PX-Key-Id']).toBe('KEY_8F2K9Q1ZP3TA');
    expect(h['X-PX-Nonce']).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const msg = buildReqMessage({
      method: 'GET',
      path: '/v1/records',
      query: 'cursor=abc%20d&limit=20',
      timestamp: h['X-PX-Timestamp'],
      nonce: h['X-PX-Nonce'],
      bodySha256Hex: EMPTY_SHA256,
    });
    expect(verifyMessage(msg, h['X-PX-Signature'], PUB)).toBe(true);
  });

  test('the signed query is exactly the query sent (an empty value is dropped from both)', async () => {
    const { client, calls } = makeClient([jsonResponse(200, { now: 'x', unix: 1_792_321_000 }), jsonResponse(200, { items: [], next_cursor: null })]);
    const signer = { keyId: 'KEY_8F2K9Q1ZP3TA', sign: (m: string) => signMessage(seed, m) };
    await client.request('GET', '/v1/records', { signer, query: { cursor: '', limit: '100' } });
    const c = calls[1];
    const h = c.init.headers as Record<string, string>;
    const sent = new URL(c.url).search.slice(1);
    expect(sent).toBe('limit=100');
    // What the server rebuilds from the request line it received:
    const msg = buildReqMessage({ method: 'GET', path: '/v1/records', query: sent, timestamp: h['X-PX-Timestamp'], nonce: h['X-PX-Nonce'], bodySha256Hex: EMPTY_SHA256 });
    expect(verifyMessage(msg, h['X-PX-Signature'], PUB)).toBe(true);
  });

  test('body hash covers the exact bytes sent', async () => {
    const { client, calls } = makeClient([jsonResponse(200, { now: 'x', unix: 1_792_321_000 }), jsonResponse(200, {})]);
    const signer = { keyId: 'KEY_8F2K9Q1ZP3TA', sign: (m: string) => signMessage(seed, m) };
    await client.request('PATCH', '/v1/creators/me', { signer, body: { display_mode: 'named', display_name: 'Kabir Mehta' } });
    const c = calls[1];
    const h = c.init.headers as Record<string, string>;
    expect(c.init.body).toBe('{"display_mode":"named","display_name":"Kabir Mehta"}');
    const msg = buildReqMessage({
      method: 'PATCH',
      path: '/v1/creators/me',
      timestamp: h['X-PX-Timestamp'],
      nonce: h['X-PX-Nonce'],
      bodySha256Hex: sha256HexSync(c.init.body as string),
    });
    expect(verifyMessage(msg, h['X-PX-Signature'], PUB)).toBe(true);
    expect(h['Content-Type']).toBe('application/json');
  });

  test('stale_timestamp triggers one clock resync and one re-signed retry', async () => {
    const { client, calls } = makeClient([
      jsonResponse(200, { now: 'x', unix: 1_792_321_000 }),
      jsonResponse(401, errBody('stale_timestamp', 401)),
      jsonResponse(200, { now: 'x', unix: 1_792_321_000 }),
      jsonResponse(204, undefined),
    ]);
    const signer = { keyId: 'KEY_8F2K9Q1ZP3TA', sign: (m: string) => signMessage(seed, m) };
    await expect(client.request('DELETE', '/v1/creators/me', { signer })).resolves.toBeUndefined();
    expect(calls.map((c) => c.url.replace('https://10.0.0.2', ''))).toEqual(['/v1/time', '/v1/creators/me', '/v1/time', '/v1/creators/me']);
  });

  test('bearer token for onboarding calls', async () => {
    const { client, calls } = makeClient([jsonResponse(201, { key_id: 'K', creator_code: 'C' })]);
    await client.request('POST', '/v1/creators', { bearer: 'tok', body: {} });
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect((calls[0].init.headers as Record<string, string>)['X-PX-Signature']).toBeUndefined();
  });

  test('signed key replacement: new-key PoP is bound to this request\'s X-PX-Nonce (CONTRACTS 2.1b)', async () => {
    const newSeed = new Uint8Array(32).fill(9);
    const NEW_PUB = toBase64(publicKeyFromSeed(newSeed));
    const { client, calls } = makeClient([
      jsonResponse(200, { now: 'x', unix: 1_792_321_000 }),
      jsonResponse(401, errBody('stale_timestamp', 401)),
      jsonResponse(200, { now: 'x', unix: 1_792_321_000 }),
      jsonResponse(201, { key_id: 'KEY_NEW', creator_code: 'KM7F2A', revoked_key_ids: [] }),
    ]);
    const signer = { keyId: 'KEY_8F2K9Q1ZP3TA', sign: (m: string) => signMessage(seed, m) };
    await client.request('POST', '/v1/keys/replace', {
      signer,
      bodyFor: (nonce) => ({
        alg: 'ed25519',
        public_key: NEW_PUB,
        pop_signature: signMessage(newSeed, buildRegMessage(sha256HexSync(nonce), NEW_PUB)),
      }),
    });
    const posts = calls.filter((c) => c.url.endsWith('/v1/keys/replace'));
    expect(posts).toHaveLength(2);
    for (const c of posts) {
      const h = c.init.headers as Record<string, string>;
      const body = JSON.parse(c.init.body as string);
      expect(verifyMessage(buildRegMessage(sha256HexSync(h['X-PX-Nonce']), NEW_PUB), body.pop_signature, NEW_PUB)).toBe(true);
      const msg = buildReqMessage({
        method: 'POST',
        path: '/v1/keys/replace',
        timestamp: h['X-PX-Timestamp'],
        nonce: h['X-PX-Nonce'],
        bodySha256Hex: sha256HexSync(c.init.body as string),
      });
      expect(verifyMessage(msg, h['X-PX-Signature'], PUB)).toBe(true);
    }
    // The retry used a fresh nonce, so its PoP differs too.
    expect(posts[0].init.body).not.toBe(posts[1].init.body);
  });
});
