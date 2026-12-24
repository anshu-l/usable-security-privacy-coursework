// Runtime mirror of packages/proto/src/api.ts for the live contract check.
// `fields<T>()(...)` only compiles when the list names every key of T exactly,
// so a field added to proto without the harness (or vice versa) fails
// `npm run typecheck` before it can drift silently.
import {
  KEY_ID_RE, SIGNED_AT_RE,
  type ApiError, type CreateCreatorResponse, type CreatorMe, type CreatorPublic, type ErrorCode,
  type HealthResponse, type KeyPublicResponse, type OtpRequestResponse, type OtpVerifyResponse,
  type OwnRecordSummary, type OwnRecordsPage, type PublicKeyInfo, type RecordCreated, type RecordPublic,
  type ReplaceKeyResponse, type TimeResponse,
} from '@pixelproof/proto';

import type { Exchange } from './e2e-net';

type Exact<T, K extends readonly PropertyKey[]> = [Exclude<keyof T, K[number]>] extends [never] ? K : never;
const fields = <T>() => <const K extends readonly (keyof T)[]>(...k: Exact<T, K>) => k as readonly string[];

const S = {
  OtpRequestResponse: fields<OtpRequestResponse>()('otp_id', 'resend_after_s', 'expires_in_s'),
  OtpVerifyResponse: fields<OtpVerifyResponse>()('onboarding_token', 'purpose', 'expires_in_s'),
  CreateCreatorResponse: fields<CreateCreatorResponse>()('key_id', 'creator_code'),
  ReplaceKeyResponse: fields<ReplaceKeyResponse>()('key_id', 'creator_code', 'revoked_key_ids'),
  CreatorMe: fields<CreatorMe>()('display_mode', 'display_name', 'creator_code', 'email_hint', 'key', 'record_count'),
  CreatorMeKey: fields<CreatorMe['key']>()('key_id', 'alg', 'status', 'created_at'),
  RecordCreated: fields<RecordCreated>()('photo_id', 'received_at'),
  RecordPublic: fields<RecordPublic>()(
    'photo_id', 'image_sha256', 'phash_alg', 'phash', 'width', 'height', 'wm_version', 'signed_at', 'signature', 'received_at', 'key', 'creator',
  ),
  PublicKeyInfo: fields<PublicKeyInfo>()('key_id', 'alg', 'public_key', 'status', 'revoked_at'),
  CreatorPublic: fields<CreatorPublic>()('display_mode', 'display_name', 'creator_code'),
  OwnRecordsPage: fields<OwnRecordsPage>()('items', 'next_cursor'),
  OwnRecordSummary: fields<OwnRecordSummary>()('photo_id', 'image_sha256', 'width', 'height', 'received_at', 'status'),
  KeyPublicResponse: fields<KeyPublicResponse>()('key_id', 'alg', 'public_key', 'status', 'revoked_at', 'creator'),
  TimeResponse: fields<TimeResponse>()('now', 'unix'),
  HealthResponse: fields<HealthResponse>()('status'),
  ApiError: fields<ApiError>()('type', 'title', 'status', 'code', 'detail', 'request_id'),
};

const ERROR_CODES: Record<ErrorCode, number> = {
  validation_error: 422, otp_invalid: 400, otp_locked: 429, invalid_token: 401, invalid_signature: 401,
  stale_timestamp: 401, replayed_nonce: 401, unknown_key: 401, key_revoked: 403, photo_exists: 409,
  hash_exists: 409, already_protected: 409, not_found: 404, payload_too_large: 413,
  unsupported_media_type: 415, rate_limited: 429, mail_unavailable: 503, internal_error: 500,
};
export const ALL_ERROR_CODES = Object.keys(ERROR_CODES) as ErrorCode[];
export const statusOf = (c: ErrorCode) => ERROR_CODES[c];

const B64_PUB = /^[A-Za-z0-9+/]{43}=$/;
const B64_SIG = /^[A-Za-z0-9+/]{86}==$/;
const CODE6 = /^[0-9A-HJKMNP-TV-Z]{6}$/;
const HEX16 = /^[0-9a-f]{16}$/;
const HEX64 = /^[0-9a-f]{64}$/;

type J = Record<string, unknown>;

/** Checks one exchange against proto; returns problems (empty = conforms). */
export function conformance(x: Exchange): string[] {
  const out: string[] = [];
  const where = `${x.method} ${x.path} -> ${x.status}`;
  const keys = (o: unknown, want: readonly string[], what: string) => {
    if (!o || typeof o !== 'object') return void out.push(`${where}: ${what} is not an object`);
    const got = Object.keys(o).sort().join(',');
    const exp = [...want].sort().join(',');
    if (got !== exp) out.push(`${where}: ${what} keys {${got}} != proto {${exp}}`);
  };
  const fmt = (ok: boolean, what: string) => {
    if (!ok) out.push(`${where}: ${what}`);
  };
  const time = (v: unknown, what: string, nullable = false) => fmt((nullable && v === null) || (typeof v === 'string' && SIGNED_AT_RE.test(v)), `${what} not ISO-8601 Z (${String(v)})`);

  if (x.resHeaders.get('cache-control') !== 'no-store') out.push(`${where}: Cache-Control is not no-store`);
  const rid = x.resHeaders.get('x-request-id');
  if (!rid) out.push(`${where}: no X-Request-Id`);
  if (x.status === 204) {
    fmt(x.resText === '', '204 with a body');
    return out;
  }
  let j: J;
  try {
    j = JSON.parse(x.resText) as J;
  } catch {
    out.push(`${where}: body is not JSON`);
    return out;
  }
  if (x.status >= 400) {
    keys(j, S.ApiError, 'error body');
    const code = j.code as ErrorCode;
    fmt(code in ERROR_CODES, `unknown error code ${String(code)}`);
    fmt(ERROR_CODES[code] === x.status && j.status === x.status, `code ${code} sent with HTTP ${x.status} / status ${String(j.status)}`);
    fmt(j.type === `https://pixelproof.local/errors/${code}`, `error type ${String(j.type)}`);
    fmt(j.request_id === rid, 'request_id differs from X-Request-Id');
    const ra = x.resHeaders.get('retry-after');
    if (x.status === 429) fmt(!!ra && /^\d+$/.test(ra) && Number(ra) >= 1, `429 without a usable Retry-After (${ra})`);
    return out;
  }
  const route = `${x.method} ${x.path.replace(/^\/v1\/records\/[^/]+$/, '/v1/records/{id}').replace(/^\/v1\/keys\/KEY_[^/]+$/, '/v1/keys/{id}')}`;
  const creatorPublic = (c: unknown) => {
    keys(c, S.CreatorPublic, 'creator');
    const cp = c as J;
    fmt(CODE6.test(String(cp.creator_code)), 'creator_code format');
    fmt(cp.display_mode === 'named' ? typeof cp.display_name === 'string' : cp.display_name === null, 'display_name vs display_mode');
  };
  const keyInfo = (k: J) => {
    fmt(KEY_ID_RE.test(String(k.key_id)), 'key_id format');
    fmt(k.alg === 'ed25519', 'alg');
    fmt(B64_PUB.test(String(k.public_key)), 'public_key is not 44-char standard base64');
    fmt(k.status === 'active' ? k.revoked_at === null : k.status === 'revoked' && typeof k.revoked_at === 'string', 'status vs revoked_at');
    time(k.revoked_at, 'revoked_at', true);
  };
  switch (route) {
    case 'POST /v1/otp/request':
      keys(j, S.OtpRequestResponse, 'body');
      fmt(x.status === 202, 'status is not 202');
      fmt(/^[A-Za-z0-9_-]{22}$/.test(String(j.otp_id)), 'otp_id format');
      break;
    case 'POST /v1/otp/verify':
      keys(j, S.OtpVerifyResponse, 'body');
      fmt(HEX64.test(String(j.onboarding_token)), 'onboarding_token is not 64 lowercase hex');
      fmt(j.purpose === 'register' || j.purpose === 'recovery', 'purpose');
      break;
    case 'POST /v1/creators':
      keys(j, S.CreateCreatorResponse, 'body');
      fmt(x.status === 201, 'status is not 201');
      fmt(KEY_ID_RE.test(String(j.key_id)) && CODE6.test(String(j.creator_code)), 'key_id / creator_code format');
      break;
    case 'POST /v1/keys/replace':
      keys(j, S.ReplaceKeyResponse, 'body');
      fmt(x.status === 201, 'status is not 201');
      fmt(Array.isArray(j.revoked_key_ids) && (j.revoked_key_ids as string[]).every((k) => KEY_ID_RE.test(k)), 'revoked_key_ids');
      break;
    case 'GET /v1/creators/me':
    case 'PATCH /v1/creators/me':
      keys(j, S.CreatorMe, 'body');
      keys(j.key, S.CreatorMeKey, 'key');
      time((j.key as J)?.created_at, 'key.created_at');
      fmt(/^[ -~]{0,80}$/.test(String(j.email_hint)), 'email_hint');
      break;
    case 'POST /v1/records':
      keys(j, S.RecordCreated, 'body');
      fmt(x.status === 201 || x.status === 200, 'status is not 201/200');
      time(j.received_at, 'received_at');
      break;
    case 'GET /v1/records': {
      keys(j, S.OwnRecordsPage, 'body');
      for (const it of (j.items as J[]) ?? []) {
        keys(it, S.OwnRecordSummary, 'item');
        time(it.received_at, 'item.received_at');
        fmt(HEX16.test(String(it.photo_id)) && HEX64.test(String(it.image_sha256)), 'item ids');
      }
      fmt(j.next_cursor === null || /^[A-Za-z0-9_-]+$/.test(String(j.next_cursor)), 'next_cursor is not base64url');
      break;
    }
    case 'GET /v1/records/{id}':
      keys(j, S.RecordPublic, 'body');
      keys(j.key, S.PublicKeyInfo, 'key');
      keyInfo(j.key as J);
      creatorPublic(j.creator);
      time(j.signed_at, 'signed_at');
      time(j.received_at, 'received_at');
      fmt(B64_SIG.test(String(j.signature)), 'signature is not 88-char standard base64');
      fmt((j.phash_alg === null) === (j.phash === null), 'phash_alg/phash pairing');
      break;
    case 'GET /v1/keys/{id}':
      keys(j, S.KeyPublicResponse, 'body');
      keyInfo(j);
      creatorPublic(j.creator);
      break;
    case 'GET /v1/time':
      keys(j, S.TimeResponse, 'body');
      time(j.now, 'now');
      fmt(Number.isInteger(j.unix), 'unix');
      break;
    case 'GET /v1/health':
      keys(j, S.HealthResponse, 'body');
      break;
    case 'GET /dev/mail': {
      keys(j, ['messages'], 'body');
      for (const m of (j.messages as J[]) ?? []) {
        keys(m, ['email', 'code', 'body', 'sent_at'], 'message');
        time(m.sent_at, 'sent_at');
      }
      break;
    }
    default:
      out.push(`${where}: route not in the API table`);
  }
  return out;
}
