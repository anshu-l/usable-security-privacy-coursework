# PixelProof registry server

This is a FastAPI and SQLite registry. It runs OTP onboarding, registers
Ed25519 device keys, stores signed photo records and serves them by Photo ID.
It never receives pixels, private keys or locations, and it never logs Photo
IDs.

* Spec: `docs/PRD.md` sections 10 to 13.
* Wire formats: `spec/CONTRACTS.md` and `spec/vectors/`.
* JSON field names: `packages/proto/src/api.ts`, mirrored in `app/models.py`.
* Deployment: `deploy/RUNBOOK.md`.

```
app/main.py         create_app(settings) + startup self-check; `app.main:app` builds from env
app/config.py       Settings from env (ENV, DB_PATH, OTP_HMAC_KEY, EMAIL_PEPPER, IP_HASH_SALT,
                    ALLOWED_EMAIL_DOMAINS, MOCK_MAIL, SMTP_*, MAIL_FROM, ...)
app/errors.py       one RFC 9457-style error shape
app/middleware.py   request IDs, 16 KB body cap, no-store/nosniff headers, last-resort 500, request log
app/deps.py         DB connection, client IP, rate-limit and signature dependencies, JSON parsing
app/models.py       Pydantic v2 strict models (extra="forbid")
app/api/            otp, creators, keys, records, meta (time/health), dev_mail (MOCK_MAIL=1 only)
app/core/           canonical messages, signed requests, OTP, rate limits, redacting JSON logs, ids
app/db/             connections + pragmas, migration runner, shared queries
migrations/         0001_init.sql ... (PRAGMA user_version), applied only by `pxp-admin migrate`
admin/pxp_admin.py  operator CLI (console script `pxp-admin`)
scripts/smoke.py    end-to-end smoke test (stdlib + cryptography)
tests/              unit/, api/, abuse/ (pytest; fake clock; signs with the vector seed)
```

## Setup

```sh
cd server
uv python install 3.12
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements-dev.lock   # hash-pinned
uv pip install --python .venv/bin/python --no-deps -e .              # app + pxp-admin
```

`requirements.lock` (runtime) and `requirements-dev.lock` (runtime + dev) are
generated with hashes:

```sh
uv pip compile pyproject.toml --python-version 3.12 --generate-hashes -o requirements.lock
uv pip compile pyproject.toml --extra dev --python-version 3.12 --generate-hashes -o requirements-dev.lock
```

## Run the dev server

```sh
.venv/bin/pxp-admin --db ./dev.db migrate
ENV=development MOCK_MAIL=1 DB_PATH=./dev.db ALLOWED_HOSTS=127.0.0.1,localhost \
ALLOWED_EMAIL_DOMAINS=iiitd.ac.in \
OTP_HMAC_KEY=$(openssl rand -hex 32) EMAIL_PEPPER=$(openssl rand -hex 32) IP_HASH_SALT=$(openssl rand -hex 32) \
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 \
  --no-access-log --no-server-header --no-proxy-headers
```

* OpenAPI docs are at http://127.0.0.1:8000/docs (only when `ENV` is `development` or `test`).
* Demo email codes: `curl http://127.0.0.1:8000/dev/mail` or `.venv/bin/pxp-admin --db ./dev.db mail-tail -f`.
* Smoke test (onboarding, then record, then public lookup, signed with the
  RFC 8032 vector seed): `.venv/bin/python scripts/smoke.py --base-url http://127.0.0.1:8000`.
  Add `--random-key` when re-running against the same database.

The server refuses to start if any of these is true:

* a secret is missing or shorter than 32 bytes, or two secrets are equal;
* `ALLOWED_EMAIL_DOMAINS` is empty or not a list of plain domain names (an empty
  list never means "any domain": that would make `/v1/otp/request` a mail relay);
* `MOCK_MAIL=1` is combined with `ENV=production`, or `ENV=production` lacks
  `SMTP_HOST`, `SMTP_USER` and `SMTP_PASSWORD`;
* the database pragmas are not applied;
* the schema version does not match `app/db/conn.py:SCHEMA_VERSION`.

## Tests and checks

```sh
.venv/bin/pytest -q                       # coverage report for app/ and admin/ is printed
.venv/bin/ruff check . && .venv/bin/ruff format --check .
.venv/bin/bandit -r app admin -ll
.venv/bin/pip-audit -r requirements.lock --require-hashes
```

Tests use a `FakeClock` injected through `create_app(settings, clock=...)`. The
same clock drives the rate limiter's storage, so the OTP windows, lock periods,
miss blocks and per-minute limits are all tested without sleeping. API tests
sign with `Ed25519PrivateKey.from_private_bytes(<vector seed>)`.
`tests/unit/test_vectors.py` reproduces every case in `spec/vectors/`.

## Protocol notes

* **Signed requests** carry `X-PX-Key-Id`, `X-PX-Timestamp`, `X-PX-Nonce` and
  `X-PX-Signature` over `PXP1-REQ` (CONTRACTS section 2.2). The path is the raw
  path as sent. The query is canonicalised. The body hash covers the exact bytes.
  The checks run in this order: headers, `unknown_key`, `stale_timestamp` (±120 s),
  `invalid_signature`, `replayed_nonce`, `key_revoked`, then ownership (`not_found`).
* **Voluntary key replacement** (`POST /v1/keys/replace` signed by the current
  key): the new key's proof of possession is
  `PXP1-REG\n<sha256 hex of the X-PX-Nonce header value>\n<new public_key b64>`.
  The recovery form uses the onboarding token, exactly as `POST /v1/creators` does.
* **`POST /v1/records`**:
  * It is idempotent: an identical payload from the same key returns `200` with
    the original body, even after the `signed_at` window has passed.
  * A `signed_at` more than 10 minutes from server time returns `422 validation_error`.
  * `already_protected` checks the active records of *other* creators only.
* **`GET /v1/records/{id}`**: unknown, unpublished and malformed IDs return the
  same 404 body; only `request_id` differs. Twenty misses in one minute block
  that IP for 5 minutes.

## Behaviour notes from the adversarial review

* Email addresses must be plain ASCII (checked before lower-casing, which maps
  some non-ASCII letters onto ASCII ones), are lower-cased and trimmed, and must
  end in exactly one of `ALLOWED_EMAIL_DOMAINS` (no subdomains, no `+tags`, no
  quoted or dotted-edge local parts), so variants share one set of per-address
  limits and one mailbox cannot open many accounts. Only an HMAC (`EMAIL_PEPPER`)
  and a hint like `k***@iiitd.ac.in` are stored; the full address is never written.
* Codes are mailed by a bounded in-memory outbox **after** the challenge is
  committed: SMTP never runs inside the database write lock, the response time
  does not depend on whether the address has an account, and a full outbox
  answers `503 mail_unavailable` and voids that challenge. SMTP requires STARTTLS
  with a verified certificate before logging in, and connects over IPv4 only.
  Delivery failures are logged as a short category (`auth`, `connection`, ...),
  never with the address or the server's reply.
* `/v1/otp/request` is also capped at 200/hour and 400/day in total, under the
  sending mailbox's provider quota (Gmail allows about 500 a day).
* Per-IP limits count IPv6 clients per /64, and `::ffff:a.b.c.d` as `a.b.c.d`.
  The in-memory limiter sweeps idle clients once a minute.
* Writes by a signed caller (`POST /records`, `PATCH`/`DELETE /creators/me`,
  `DELETE /records/{id}`, signed `POST /keys/replace`) re-check inside the write
  transaction that the key is still active; a key revoked mid-request gets `key_revoked`.
* `POST /records` repeats the idempotency check inside the transaction, so
  parallel identical retries get one `201` and `200` for the rest.
* Trailing-slash URLs are plain 404s (no redirect). Display names reject blank
  filler characters, a leading combining mark, and runs of more than 4 marks.
* Connections set `PRAGMA recursive_triggers=ON` (checked at startup), otherwise
  `INSERT OR REPLACE` bypasses the append-only DELETE triggers.
* `DELETE /creators/me` also deletes OTP challenges, tokens and lock rows for the number.
* `pxp-admin backup` rejects `--keep < 1`, creates files with umask 077 and removes a copy that fails its check.
* `tests/abuse/test_live_races.py` starts real uvicorn and races requests from threads.
