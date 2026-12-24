// Canonical message builders shared by the app and the tests.
// Normative spec: spec/CONTRACTS.md section 2. The server mirrors these in
// server/app/core/canonical.py; spec/vectors/canonical.json pins both.

export const PHOTO_ID_RE = /^[0-9a-f]{16}$/;
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
export const PHASH_HEX_RE = /^[0-9a-f]{16}$/;
export const KEY_ID_RE = /^KEY_[0-9A-HJKMNP-TV-Z]{12}$/;
export const SIGNED_AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export interface RecordFields {
  photo_id: string;
  image_sha256: string;
  phash_alg: string | null;
  phash: string | null;
  width: number;
  height: number;
  wm_version: number;
  signed_at: string;
  key_id: string;
}

export function isValidPhotoId(id: string): boolean {
  return PHOTO_ID_RE.test(id) && id !== '0000000000000000' && id !== 'ffffffffffffffff';
}

/** ISO-8601 UTC with second precision and a Z suffix. */
export function formatSignedAt(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function buildRegMessage(tokenSha256Hex: string, publicKeyB64: string): string {
  return ['PXP1-REG', tokenSha256Hex, publicKeyB64].join('\n');
}

/** RFC 3986 encoding identical to Python quote(s, safe="-_.!~*'()"). */
function encodeQueryPart(s: string): string {
  return encodeURIComponent(s);
}

function compareBytes(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Canonical query: decoded pairs, re-encoded, sorted by key then value, joined by &. */
export function canonicalQuery(query: string | Record<string, string> | undefined): string {
  if (query === undefined) return '';
  let pairs: [string, string][];
  if (typeof query === 'string') {
    const q = query.startsWith('?') ? query.slice(1) : query;
    if (q === '') return '';
    pairs = q.split('&').filter((p) => p !== '').map((p) => {
      const i = p.indexOf('=');
      const k = i < 0 ? p : p.slice(0, i);
      const v = i < 0 ? '' : p.slice(i + 1);
      const dec = (x: string) => decodeURIComponent(x.replace(/\+/g, ' '));
      return [dec(k), dec(v)];
    });
  } else {
    pairs = Object.entries(query);
  }
  return pairs
    .map(([k, v]) => [encodeQueryPart(k), encodeQueryPart(v)] as [string, string])
    .sort((a, b) => compareBytes(a[0], b[0]) || compareBytes(a[1], b[1]))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

export interface ReqParts {
  method: string;
  path: string;
  query?: string | Record<string, string>;
  timestamp: string;
  nonce: string;
  bodySha256Hex: string;
}

export function buildReqMessage(p: ReqParts): string {
  return [
    'PXP1-REQ',
    p.method.toUpperCase(),
    p.path,
    canonicalQuery(p.query),
    p.timestamp,
    p.nonce,
    p.bodySha256Hex,
  ].join('\n');
}

export function buildRecMessage(r: RecordFields): string {
  const phash = r.phash_alg && r.phash ? `${r.phash_alg}:${r.phash}` : '-';
  return [
    'PXP1-REC',
    r.photo_id,
    r.image_sha256,
    phash,
    `${r.width}x${r.height}`,
    String(r.wm_version),
    r.signed_at,
    r.key_id,
  ].join('\n');
}

export function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/** SHA-256 of the empty string, used when a request has no body. */
export const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
