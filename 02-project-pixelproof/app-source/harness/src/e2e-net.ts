// The phone's network as seen by the e2e check: wraps global fetch (which the
// app's ApiClient calls) to record every exchange for the contract-shape and
// replay checks, to simulate "offline" and "response lost", and to pace record
// lookups under the registry's per-IP burst limit (20 per 10 s) so ordinary
// checks never trip it by accident. The rate-limit checks switch pacing off.

export interface Exchange {
  method: string;
  path: string;
  query: string;
  headers: Record<string, string>;
  body: string | undefined;
  status: number;
  resHeaders: Headers;
  resText: string;
}

export const net = {
  mode: 'online' as 'online' | 'offline' | 'drop-response',
  pace: true,
  log: [] as Exchange[],
};

const realFetch = globalThis.fetch.bind(globalThis);
const lookups: number[] = [];
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function paceLookup() {
  for (;;) {
    const now = Date.now();
    while (lookups.length && lookups[0] < now - 60_000) lookups.shift();
    const last10 = lookups.filter((t) => t > now - 10_000);
    if (last10.length >= 15) await sleep(last10[0] + 10_050 - now);
    else if (lookups.length >= 50) await sleep(lookups[0] + 60_050 - now);
    else break;
  }
  lookups.push(Date.now());
}

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const method = (init?.method ?? 'GET').toUpperCase();
  if (net.mode === 'offline') throw new TypeError('Network request failed');
  const isLookup = method === 'GET' && /^\/v1\/records\/[^/]+$/.test(url.pathname);
  if (isLookup) {
    if (net.pace) await paceLookup();
    else lookups.push(Date.now());
  }
  const res = await realFetch(input, init);
  const resText = await res.clone().text();
  net.log.push({
    method,
    path: url.pathname,
    query: url.search.replace(/^\?/, ''),
    headers: { ...((init?.headers as Record<string, string>) ?? {}) },
    body: typeof init?.body === 'string' ? init.body : undefined,
    status: res.status,
    resHeaders: res.headers,
    resText,
  });
  if (net.mode === 'drop-response') throw new TypeError('Network request failed');
  return res;
};

/** Raw fetch that bypasses recording (used to replay captured requests verbatim). */
export const rawFetch = realFetch;
