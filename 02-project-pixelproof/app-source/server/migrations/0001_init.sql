-- PixelProof registry schema v1 (docs/PRD.md section 10).
-- Times are UTC Unix seconds. Applied by `pxp-admin migrate`, never at app start.

CREATE TABLE creators (
  creator_id    TEXT    PRIMARY KEY CHECK (length(creator_id) = 36),
  phone_hash    BLOB    UNIQUE CHECK (phone_hash IS NULL OR length(phone_hash) = 32),
  phone_last4   TEXT    NOT NULL DEFAULT '' CHECK (phone_last4 NOT GLOB '*[^0-9]*' AND length(phone_last4) <= 4),
  creator_code  TEXT    NOT NULL UNIQUE CHECK (
    length(creator_code) = 6 AND creator_code NOT GLOB '*[^0-9ABCDEFGHJKMNPQRSTVWXYZ]*'),
  display_mode  TEXT    NOT NULL DEFAULT 'hidden' CHECK (display_mode IN ('named', 'hidden')),
  display_name  TEXT    CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 40),
  status        TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  -- A name is present exactly when the creator chose to be named.
  CHECK ((display_mode = 'named') = (display_name IS NOT NULL)),
  -- A deleted account keeps no phone hash and no name.
  CHECK (status = 'active' OR (phone_hash IS NULL AND display_name IS NULL AND phone_last4 = ''))
) STRICT;

CREATE TABLE keys (
  key_id        TEXT    PRIMARY KEY CHECK (
    length(key_id) = 16 AND substr(key_id, 1, 4) = 'KEY_'
    AND substr(key_id, 5) NOT GLOB '*[^0-9ABCDEFGHJKMNPQRSTVWXYZ]*'),
  creator_id    TEXT    NOT NULL REFERENCES creators (creator_id),
  alg           TEXT    NOT NULL CHECK (alg IN ('ed25519', 'p256')),
  public_key    BLOB    NOT NULL UNIQUE,
  status        TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at    INTEGER NOT NULL,
  revoked_at    INTEGER,
  revoke_reason TEXT    CHECK (revoke_reason IS NULL OR revoke_reason IN ('replaced', 'lost', 'compromised', 'deleted')),
  CHECK (alg <> 'ed25519' OR length(public_key) = 32),
  CHECK ((status = 'active' AND revoked_at IS NULL AND revoke_reason IS NULL)
      OR (status = 'revoked' AND revoked_at IS NOT NULL AND revoke_reason IS NOT NULL))
) STRICT;

CREATE UNIQUE INDEX keys_one_active_per_creator ON keys (creator_id) WHERE status = 'active';
CREATE INDEX keys_creator ON keys (creator_id);

-- Keys are never deleted and a revoked key never comes back.
CREATE TRIGGER keys_no_delete BEFORE DELETE ON keys
BEGIN
  SELECT RAISE(ABORT, 'keys cannot be deleted');
END;

CREATE TRIGGER keys_update_guard BEFORE UPDATE ON keys
WHEN OLD.status = 'revoked'
  OR NEW.key_id IS NOT OLD.key_id
  OR NEW.creator_id IS NOT OLD.creator_id
  OR NEW.alg IS NOT OLD.alg
  OR NEW.public_key IS NOT OLD.public_key
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'only an active key can change, and only to revoked');
END;

CREATE TABLE records (
  photo_id      TEXT    PRIMARY KEY CHECK (
    length(photo_id) = 16 AND photo_id NOT GLOB '*[^0-9a-f]*'
    AND photo_id NOT IN ('0000000000000000', 'ffffffffffffffff')),
  creator_id    TEXT    NOT NULL REFERENCES creators (creator_id),
  key_id        TEXT    NOT NULL REFERENCES keys (key_id),
  image_sha256  BLOB    NOT NULL UNIQUE CHECK (length(image_sha256) = 32),
  phash_alg     TEXT    CHECK (phash_alg IS NULL OR phash_alg = 'dhash64'),
  phash         BLOB    CHECK (phash IS NULL OR length(phash) = 8),
  width         INTEGER NOT NULL CHECK (width BETWEEN 1 AND 20000),
  height        INTEGER NOT NULL CHECK (height BETWEEN 1 AND 20000),
  wm_version    INTEGER NOT NULL CHECK (wm_version >= 1),
  signed_at     INTEGER NOT NULL,
  received_at   INTEGER NOT NULL,
  signature     BLOB    NOT NULL CHECK (length(signature) = 64),
  status        TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unpublished')),
  CHECK ((phash_alg IS NULL) = (phash IS NULL))
) STRICT;

CREATE INDEX records_creator_received ON records (creator_id, received_at DESC);

CREATE TRIGGER records_insert_guard BEFORE INSERT ON records
WHEN NEW.status IS NOT 'active'
  OR NOT EXISTS (
    SELECT 1 FROM keys
    WHERE key_id = NEW.key_id AND creator_id = NEW.creator_id AND status = 'active')
BEGIN
  SELECT RAISE(ABORT, 'record key must be active and belong to the creator');
END;

-- Append-only: the only change ever allowed is active -> unpublished.
CREATE TRIGGER records_no_delete BEFORE DELETE ON records
BEGIN
  SELECT RAISE(ABORT, 'records are append-only');
END;

CREATE TRIGGER records_update_guard BEFORE UPDATE ON records
WHEN NOT (
      OLD.status = 'active' AND NEW.status = 'unpublished'
  AND NEW.photo_id IS OLD.photo_id
  AND NEW.creator_id IS OLD.creator_id
  AND NEW.key_id IS OLD.key_id
  AND NEW.image_sha256 IS OLD.image_sha256
  AND NEW.phash_alg IS OLD.phash_alg
  AND NEW.phash IS OLD.phash
  AND NEW.width IS OLD.width
  AND NEW.height IS OLD.height
  AND NEW.wm_version IS OLD.wm_version
  AND NEW.signed_at IS OLD.signed_at
  AND NEW.received_at IS OLD.received_at
  AND NEW.signature IS OLD.signature)
BEGIN
  SELECT RAISE(ABORT, 'records are append-only');
END;

CREATE TABLE otp_challenges (
  otp_id        TEXT    PRIMARY KEY CHECK (length(otp_id) BETWEEN 16 AND 64),
  phone_hash    BLOB    NOT NULL CHECK (length(phone_hash) = 32),
  phone_last4   TEXT    NOT NULL CHECK (length(phone_last4) <= 4),
  purpose       TEXT    NOT NULL CHECK (purpose IN ('register', 'recovery')),
  code_mac      BLOB    NOT NULL CHECK (length(code_mac) = 32),
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  send_count    INTEGER NOT NULL DEFAULT 1 CHECK (send_count >= 1),
  last_sent_at  INTEGER NOT NULL,
  consumed_at   INTEGER,
  ip_hash       TEXT
) STRICT;

CREATE INDEX otp_challenges_phone_sent ON otp_challenges (phone_hash, last_sent_at);
CREATE INDEX otp_challenges_created ON otp_challenges (created_at);

CREATE TABLE phone_locks (
  phone_hash    BLOB    PRIMARY KEY CHECK (length(phone_hash) = 32),
  failures      INTEGER NOT NULL DEFAULT 0 CHECK (failures >= 0),
  locked_until  INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE onboarding_tokens (
  token_hash    BLOB    PRIMARY KEY CHECK (length(token_hash) = 32),
  otp_id        TEXT    NOT NULL,
  phone_hash    BLOB    NOT NULL CHECK (length(phone_hash) = 32),
  phone_last4   TEXT    NOT NULL CHECK (length(phone_last4) <= 4),
  purpose       TEXT    NOT NULL CHECK (purpose IN ('register', 'recovery')),
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  consumed_at   INTEGER
) STRICT, WITHOUT ROWID;

CREATE TABLE request_nonces (
  key_id        TEXT    NOT NULL,
  nonce         TEXT    NOT NULL CHECK (length(nonce) = 22),
  seen_at       INTEGER NOT NULL,
  PRIMARY KEY (key_id, nonce)
) STRICT, WITHOUT ROWID;

CREATE INDEX request_nonces_seen ON request_nonces (seen_at);

CREATE TABLE audit_log (
  id            INTEGER PRIMARY KEY,
  ts            INTEGER NOT NULL,
  event         TEXT    NOT NULL CHECK (event IN (
    'otp_locked', 'key_registered', 'key_revoked', 'record_created',
    'record_unpublished', 'account_deleted', 'rate_limit_global')),
  creator_id    TEXT,
  ip_hash       TEXT,
  request_id    TEXT,
  detail        TEXT    CHECK (detail IS NULL OR length(detail) <= 200)
) STRICT;

CREATE INDEX audit_log_ts ON audit_log (ts);

-- Immutable: no updates ever; deletes only for rows past the 90-day retention.
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN
  SELECT RAISE(ABORT, 'audit_log is immutable');
END;

CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
WHEN OLD.ts > CAST(strftime('%s', 'now') AS INTEGER) - 7776000
BEGIN
  SELECT RAISE(ABORT, 'audit_log is immutable');
END;

-- Demo inbox. Written only when MOCK_SMS=1; purged after an hour.
CREATE TABLE mock_sms (
  id            INTEGER PRIMARY KEY,
  phone         TEXT    NOT NULL,
  code          TEXT    NOT NULL,
  body          TEXT    NOT NULL,
  created_at    INTEGER NOT NULL
) STRICT;
