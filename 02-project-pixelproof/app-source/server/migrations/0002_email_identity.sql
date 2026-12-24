-- PixelProof registry schema v2: an email address replaces the phone number as
-- the onboarding identity (OTP by email, docs/PRD.md section 12).
--
-- Only an HMAC of the normalised address is stored (email_hash) plus a short
-- hint for the owner's profile ("a***@iiitd.ac.in"). The full address is never
-- written to disk, except in the mock_mail demo inbox (MOCK_MAIL=1 only, purged
-- after an hour and left out of backups). Run by `pxp-admin migrate` with foreign keys off and a
-- foreign_key_check before COMMIT (app/db/migrate.py).
--
-- Existing creators keep their keys and records but lose recovery: a phone hash
-- cannot be turned into an email hash, so their email_hash starts NULL.

CREATE TABLE creators_v2 (
  creator_id    TEXT    PRIMARY KEY CHECK (length(creator_id) = 36),
  email_hash    BLOB    UNIQUE CHECK (email_hash IS NULL OR length(email_hash) = 32),
  -- Printable ASCII only: the hint is shown back to the owner.
  email_hint    TEXT    NOT NULL DEFAULT '' CHECK (length(email_hint) <= 80 AND email_hint NOT GLOB '*[^ -~]*'),
  creator_code  TEXT    NOT NULL UNIQUE CHECK (
    length(creator_code) = 6 AND creator_code NOT GLOB '*[^0-9ABCDEFGHJKMNPQRSTVWXYZ]*'),
  display_mode  TEXT    NOT NULL DEFAULT 'hidden' CHECK (display_mode IN ('named', 'hidden')),
  display_name  TEXT    CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 40),
  status        TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  -- A name is present exactly when the creator chose to be named.
  CHECK ((display_mode = 'named') = (display_name IS NOT NULL)),
  -- A deleted account keeps no email hash, no hint and no name.
  CHECK (status = 'active' OR (email_hash IS NULL AND display_name IS NULL AND email_hint = ''))
) STRICT;

INSERT INTO creators_v2 (creator_id, email_hash, email_hint, creator_code, display_mode,
                         display_name, status, created_at, updated_at)
SELECT creator_id, NULL, '', creator_code, display_mode, display_name, status, created_at, updated_at
FROM creators;

DROP TABLE creators;
ALTER TABLE creators_v2 RENAME TO creators;

-- Short-lived OTP state holds nothing worth keeping across the switch.
DROP TABLE otp_challenges;
DROP TABLE phone_locks;
DROP TABLE onboarding_tokens;
DROP TABLE mock_sms;

CREATE TABLE otp_challenges (
  otp_id        TEXT    PRIMARY KEY CHECK (length(otp_id) BETWEEN 16 AND 64),
  email_hash    BLOB    NOT NULL CHECK (length(email_hash) = 32),
  email_hint    TEXT    NOT NULL CHECK (length(email_hint) <= 80 AND email_hint NOT GLOB '*[^ -~]*'),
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

CREATE INDEX otp_challenges_email_sent ON otp_challenges (email_hash, last_sent_at);
CREATE INDEX otp_challenges_created ON otp_challenges (created_at);

CREATE TABLE email_locks (
  email_hash    BLOB    PRIMARY KEY CHECK (length(email_hash) = 32),
  failures      INTEGER NOT NULL DEFAULT 0 CHECK (failures >= 0),
  locked_until  INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE onboarding_tokens (
  token_hash    BLOB    PRIMARY KEY CHECK (length(token_hash) = 32),
  otp_id        TEXT    NOT NULL,
  email_hash    BLOB    NOT NULL CHECK (length(email_hash) = 32),
  email_hint    TEXT    NOT NULL CHECK (length(email_hint) <= 80 AND email_hint NOT GLOB '*[^ -~]*'),
  purpose       TEXT    NOT NULL CHECK (purpose IN ('register', 'recovery')),
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  consumed_at   INTEGER
) STRICT, WITHOUT ROWID;

-- Demo inbox. Written only when MOCK_MAIL=1 (refused with ENV=production);
-- purged after an hour.
CREATE TABLE mock_mail (
  id            INTEGER PRIMARY KEY,
  email         TEXT    NOT NULL,
  code          TEXT    NOT NULL,
  body          TEXT    NOT NULL,
  created_at    INTEGER NOT NULL
) STRICT;
