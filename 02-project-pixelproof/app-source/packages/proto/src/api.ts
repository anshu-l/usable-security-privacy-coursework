// JSON shapes of the /v1 API (docs/PRD.md section 11). The server's Pydantic
// models in server/app/models.py mirror these field names exactly.

export type DisplayMode = 'named' | 'hidden';
export type KeyStatus = 'active' | 'revoked';
export type OtpPurpose = 'register' | 'recovery';

/** An address in the server's ALLOWED_EMAIL_DOMAINS (demo: @iiitd.ac.in). */
export interface OtpRequestBody { email: string }
export interface OtpRequestResponse { otp_id: string; resend_after_s: number; expires_in_s: number }

export interface OtpVerifyBody { otp_id: string; code: string }
export interface OtpVerifyResponse { onboarding_token: string; purpose: OtpPurpose; expires_in_s: number }

export interface CreateCreatorBody {
  alg: 'ed25519';
  public_key: string;
  pop_signature: string;
  display_mode: DisplayMode;
  display_name: string | null;
}
export interface CreateCreatorResponse { key_id: string; creator_code: string }

export interface ReplaceKeyBody { alg: 'ed25519'; public_key: string; pop_signature: string }
export interface ReplaceKeyResponse { key_id: string; creator_code: string; revoked_key_ids: string[] }

export interface CreatorMe {
  display_mode: DisplayMode;
  display_name: string | null;
  creator_code: string;
  /** First letter and domain only, e.g. "k***@iiitd.ac.in". */
  email_hint: string;
  key: { key_id: string; alg: 'ed25519'; status: KeyStatus; created_at: string };
  record_count: number;
}
export interface PatchCreatorBody { display_mode: DisplayMode; display_name: string | null }

export interface RecordBody {
  photo_id: string;
  image_sha256: string;
  phash_alg: 'dhash64' | null;
  phash: string | null;
  width: number;
  height: number;
  wm_version: number;
  signed_at: string;
  signature: string;
}
export interface RecordCreated { photo_id: string; received_at: string }

export interface PublicKeyInfo {
  key_id: string;
  alg: 'ed25519';
  public_key: string;
  status: KeyStatus;
  revoked_at: string | null;
}
export interface CreatorPublic { display_mode: DisplayMode; display_name: string | null; creator_code: string }

export interface RecordPublic extends Omit<RecordBody, 'signature'> {
  signature: string;
  received_at: string;
  key: PublicKeyInfo;
  creator: CreatorPublic;
}

export interface OwnRecordSummary {
  photo_id: string;
  image_sha256: string;
  width: number;
  height: number;
  received_at: string;
  status: 'active' | 'unpublished';
}
export interface OwnRecordsPage { items: OwnRecordSummary[]; next_cursor: string | null }

export interface KeyPublicResponse extends PublicKeyInfo { creator: CreatorPublic }

export interface TimeResponse { now: string; unix: number }
export interface HealthResponse { status: 'ok' }

export type ErrorCode =
  | 'validation_error' | 'otp_invalid' | 'otp_locked' | 'invalid_token' | 'invalid_signature'
  | 'stale_timestamp' | 'replayed_nonce' | 'unknown_key' | 'key_revoked' | 'photo_exists'
  | 'hash_exists' | 'already_protected' | 'not_found' | 'payload_too_large'
  | 'unsupported_media_type' | 'rate_limited' | 'mail_unavailable' | 'internal_error';

export interface ApiError {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  detail: string;
  request_id: string;
}

/** Proof file (*.proof.json) exported under Advanced; enables state 3. */
export interface ProofFile {
  format: 'pixelproof-proof';
  version: 1;
  record: Omit<RecordBody, 'signature'> & { key_id: string };
  public_key: string;
  signature: string;
}
