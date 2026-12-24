# Changelog

Every change to this repository gets an entry here, newest first, in the same
commit as the change (see CLAUDE.md, "Working rules"). Say what changed, why,
and anything the next person must know (migrations, new settings, manual steps).

## Unreleased (branch `feat/vm-deploy`)

### Docs: the demo VM deployment
- New `deploy/docker/README.md`: what the containers and volumes are, the
  production VM (`course-vm`, VM_IP, VPN-only, production mode, real email),
  the exact first-time setup we ran (updates, Docker, code copy with `git
  archive`, `pxp.sh up` and `smtp`, the egress rule with `meta skuid 10001`),
  building the VM's APK with `APK_CA`, daily operations, and updating the VM.
- Recorded decisions and limits: ufw stays inactive (enabling it over SSH can
  lock you out); all VPN users are NATed to one address, so per-IP limits are
  shared; never `pxp.sh reset` on the VM; take `pxp.sh admin backup` before
  `pxp.sh up` on an update (pxp.sh does not do it yet).
- Pointers in `deploy/RUNBOOK.md` and `docs/BUILD_AND_TEST_GUIDE.md` (new option
  C), a 2026-11-16 section in `docs/STATUS.md`, and the production note in
  CLAUDE.md.

### Build the APK for another server (the IIITD VM)
- `pxp.sh apk HOST` takes `APK_CA=path/to/root.crt`, so the laptop can build the
  APK for the VM with the VM's Caddy CA without touching the local stack's
  `out/root.crt`. It prints the CA fingerprint it bakes in, and refuses a file
  that is not a PEM certificate or contains a private key before building (the
  file is mounted into a container that runs npm scripts with network access and
  is baked into the APK; Caddy's key sits next to `root.crt` on the server).
- APKs are named after their server: `out/apk/pixelproof-preview-<HOST>.apk`
  (was `pixelproof-preview.apk`), because each APK trusts only its server's CA.

## Merged in anshu-l/pixelproof#2 (email sign-up, Docker setup, hardening)

### Fix: the app still sent `{ phone }` to `/v1/otp/request`
- Found in the first real-phone test: every code request got `422
  validation_error` ("Something in the request was not accepted") because
  `app/src/api/index.ts` still sent the email in a `phone` field, which the
  server's strict model refuses. Unit tests, tsc and the contract checks missed it
  (request bodies are typed `unknown`; the harness e2e was not run).
- Now sends `{ email }`. The OTP bodies use `satisfies OtpRequestBody` /
  `OtpVerifyBody`, so a wrong field fails `tsc`, and `__tests__/api.test.ts`
  checks the JSON actually sent. App: 471 tests.

### APK build no longer freezes the machine
- `pxp.sh apk` runs the build container with `--memory 8g`, pinned to 3 cores (override with
  `APK_MEMORY`/`APK_CPUS`). Gradle uses 1 worker (`GRADLE_WORKERS`), so one native
  module compiles at a time, with a 2 GB heap and a 1 GB Kotlin daemon. An unlimited
  build froze the desktop once; 6 GB with 2 workers still OOM-killed the Skia compile.
- The container is pinned to N cores (`--cpuset-cpus`, `APK_CPUS`, default 3)
  instead of a CPU quota. The native C++ build starts `nproc + 2` compilers; with
  all 12 cores visible that was ~14 at once, which filled the 6 GB, triggered
  OOM kills and thrashed (168 GB of disk reads). That was also the likely cause
  of the earlier freeze.
- `APK_CPUS` is validated (1 to the host's core count, digits only) before it
  reaches bash arithmetic.
- By default the APK is built for **arm64-v8a only** (about 50 MB instead of
  154 MB, roughly half the build time and memory); `ANDROID_ABIS=all` builds all
  four processor types.

### Security review fixes: egress rule and migration safety
- The egress allow-list is now shipped as files: `deploy/pixelproof-egress.nft`
  (its own `inet pxp_egress` table, replaced idempotently, **never
  `flush ruleset`**) and `deploy/pixelproof-egress.service` (oneshot, wanted by
  `pixelproof.service`). The old runbook step ran `nft -f /etc/nftables.conf`,
  which flushes the whole ruleset on Debian/Ubuntu (wiping ufw/Docker rules),
  and wrote to `/etc/nftables.d`, which may not exist.
- The rule allows only loopback (Caddy, DNS via the systemd-resolved stub) and
  IPv4 TCP 587; direct DNS to other servers (tunnelling) and all IPv6 are
  refused. Checked in a throwaway network namespace: as uid 10001, SMTP 587 is
  allowed and 465, 443 and 53 are refused. Residual risk (documented): 587 is
  open to any IPv4 address. Docker hosts use `meta skuid 10001`; `pxp.sh` does
  not touch the host firewall.
- Runbook: back up right before `migrate`. 0002 is one-way: phone-era creators
  cannot recover and would get a new creator code.
- After a second review: `pixelproof.service` **Requires** (not Wants) the egress
  unit, so a rule that fails to load or is stopped stops the registry instead of
  leaving it unfiltered; the egress unit is `PartOf=nftables.service`, so
  `systemctl restart nftables` (which flushes everything) reloads it. Loopback
  is narrowed to replies to Caddy (from `127.0.0.1:8000`) and the
  `127.0.0.53` resolver stub, and the Caddyfile sets `admin off`, so code running
  as the service user cannot reconfigure Caddy through `localhost:2019`
  (checked in a namespace: admin port refused, replies on :8000 still work).
  The runbook no longer claims DNS tunnelling is closed: lookups through the stub
  still resolve recursively.

### Security review fixes: production mode and the demo inbox
- `pxp.sh smtp` also sets `ENV=production`, so the Docker stack gets the
  production guards (no mock inbox, complete SMTP required, no API docs) once
  real users sign up.
- A partial SMTP setup (e.g. a blank password) now refuses to start in every
  environment. Before, it silently fell back to no transport: every request
  answered 202 and no code arrived.
- `pxp-admin backup` deletes the `mock_mail` demo inbox (plain addresses and
  codes) from the copy and VACUUMs it, so 7-day backups never carry it.

### Security review fixes: email OTP core
From the pre-push security review of this branch.
- **Global send caps are now durable and only count codes actually sent**
  (200/hour, 400/day, `GLOBAL_SENDS_PER_*` in `app/core/otp.py`). They are
  counted in the database inside the locked transaction, after the per-address
  checks. Before, an in-memory limiter ran first: requests refused by the
  per-address rules spent the budget (8 IP-hours could block sign-ups for a day),
  and a restart reset it.
- **Expired, superseded or used challenges no longer count towards the
  5-failure lock**, so one old `otp_id` cannot keep someone's address locked out.
- **A full mail queue is checked before anything is written**: the user's
  previous code stays valid. If the queue fills up mid-request, the unsent
  challenge is deleted, so it counts against no limit.
- Delivery failures name the SMTP reply (`rejected by the server (SMTP 550)`
  for quota or throttling) instead of logging them as `connection`.
- Shutdown hands queued mail over for up to 20 s, in a thread, without blocking
  the event loop; `pxp.sh` now stops the registry with `docker stop -t 25`
  (SIGTERM) before removing containers, so that drain actually runs in Docker.
- Account deletion **unlinks** the address's challenge rows (random hash, empty
  hint) instead of deleting them: they are the global send count, so
  sign-up/delete loops can no longer mail past the daily cap.
- Documented trade-offs: the total caps need no real mailbox to fill, so a few
  IPs can block new sign-ups for up to a day; an attacker can still lock a
  victim's address for about 45 minutes per hour by requesting fresh codes.

### Deploy and docs: email sign-up in production
- **`deploy/pixelproof.service`: `IPAddressAllow=localhost` / `IPAddressDeny=any`
  are now commented out**, because they would block SMTP and every code email
  would fail. Egress is limited instead by an nftables rule for the
  `pixelproof` user (TCP 587 + DNS only), RUNBOOK section 4b; a deploy test pins
  both. With `MOCK_MAIL=1` the old lock-down can be restored.
- `deploy/RUNBOOK.md` §4b: Gmail 2-Step Verification + app password, editing
  `/etc/pixelproof/env` (never on a command line), the egress rule and how to test
  it, the anti-spam limits, `mail delivery failed: <kind>` in the journal.
- `deploy/env.example`: `EMAIL_PEPPER`, `ALLOWED_EMAIL_DOMAINS`, `MOCK_MAIL`,
  commented `SMTP_*`/`MAIL_FROM`.
- `docs/PRD.md` (revision note + sections 4, 6, 10–13, 16), `spec/CONTRACTS.md` §6/§8,
  `docs/BUILD_AND_TEST_GUIDE.md`, CLAUDE.md intro: email identity, `/dev/mail`,
  `mail-tail`, `503 mail_unavailable`, SMTP as the VM's only egress.
  `docs/PixelProof_PRD_v2.pdf` was not regenerated and still describes SMS.
- App copy: "Recover with my email"; account deletion "removes your name and
  email from the directory".

### Harness: email sign-up in the end-to-end check
- `harness/e2e.sh` starts the throwaway registries with `MOCK_MAIL=1`,
  `EMAIL_PEPPER` and `ALLOWED_EMAIL_DOMAINS=iiitd.ac.in`; `src/e2e.ts` signs up
  with random `e2e.*@iiitd.ac.in` addresses and polls `/dev/mail` (codes leave
  through the background outbox); the contract check knows `email_hint`,
  `/dev/mail` and `503 mail_unavailable`.
- `pxp.sh jstest` also type-checks the harness (install scripts off). The full
  harness e2e still needs `server/.venv` and the image corpus; it was not run.

### App and proto: sign up with an @iiitd.ac.in email
- `packages/proto`: `OtpRequestBody { email }`, `CreatorMe.email_hint`, error
  code `mail_unavailable`.
- App: the onboarding screen is now `/email` (email keyboard, no autocapitalise,
  a typo check mirroring the server rules in `src/lib/email.ts`); the code screen
  shows the hint (`k***@iiitd.ac.in`); Profile shows "Email k***@iiitd.ac.in";
  receivers see **"Name chosen by the creator · email confirmed"** (CLAUDE.md
  product rule updated). The sign-up domain hint is build-time
  `EXPO_PUBLIC_EMAIL_DOMAIN` (eas.json, `pxp.sh apk`; default `iiitd.ac.in`).
- Removed the `libphonenumber-js` dependency.
- `deploy/docker/pxp.sh jstest` (+ `js-check.sh`): proto, wm-core and app type
  checks, lint, tests and `npm audit` in the Node build container (only `app/`,
  `packages/` and `spec/` are mounted, read-only). Current result: proto 4/4,
  wm-core 56/56, app 469/469. Known, pre-existing audit findings: `node-forge`
  and `zod` via `@expo/cli` (build tooling, not in the APK; needs an Expo bump).

### Server: email codes replace SMS (schema v2)
- **Breaking API change:** `POST /v1/otp/request` takes `{"email": ...}`;
  `GET /v1/creators/me` returns `email_hint` (e.g. `k***@iiitd.ac.in`) instead of
  `phone_last4`; the demo inbox is `GET /dev/mail` (`MOCK_MAIL=1` only) and
  `pxp-admin mail-tail`; new error `503 mail_unavailable`.
- **Migration 0002** (`pxp-admin migrate`, schema 2): rebuilds `creators` with
  `email_hash`/`email_hint` and recreates the short-lived OTP tables
  (`email_locks`, `mock_mail`). Existing creators keep keys and records but
  cannot recover (a phone hash cannot become an email hash); start the demo from
  a fresh database. The runner now applies each file with foreign keys off and
  a `PRAGMA foreign_key_check` before COMMIT (SQLite's table-rebuild procedure).
- **Settings:** `EMAIL_PEPPER` (replaces `PHONE_PEPPER`), `MOCK_MAIL` (replaces
  `MOCK_SMS`), required `ALLOWED_EMAIL_DOMAINS` (demo: `iiitd.ac.in`; empty never
  means "any"), `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASSWORD`/`MAIL_FROM`.
  `ENV=production` refuses to start without SMTP or with `MOCK_MAIL=1`.
- **Security:** strict ASCII address rules (no `+tags`, subdomains, quoted or
  dotted-edge local parts, look-alike letters; checked before lower-casing);
  only an HMAC and a hint are stored; mail goes through a bounded in-memory
  outbox **after** the challenge commits (no SMTP inside the DB write lock, no
  timing difference between new and known addresses, full outbox → 503 and a
  voided challenge); STARTTLS with certificate checks before login, IPv4 only;
  plain-text mail without links; delivery failures logged as a category only;
  email addresses redacted from logs; new global cap 400/day under Gmail's quota.
- `deploy/docker/pxp.sh`: `.env` generation and upgrade (`EMAIL_PEPPER`,
  `ALLOWED_EMAIL_DOMAINS`, `MOCK_MAIL`), `mail` (mock inbox) and `smtp` (asks for
  the sending address and app password at hidden prompts) commands.
- `deploy/Caddyfile`: the loopback-only demo route is now `/dev/mail`.
- Tests: 376 passing (address matrix, outbox, SMTP/STARTTLS, write-lock, daily
  cap, v1→v2 migration, FK-check rollback, log redaction).

### Docker setup for the registry, housekeeping and the APK build
- `server/Dockerfile`: `test` target (ruff, bandit, pytest as a non-root user)
  and `runtime` target (hash-pinned locks, non-root uid 10001, same uvicorn
  flags as `deploy/pixelproof.service`). Root `.dockerignore` sends only
  `server/`, `spec/` and `deploy/` to the daemon.
- `deploy/docker/pxp.sh`: `test | up [HOST] | ca | sms | admin | logs |
  jobs | backups | apk [HOST] | down | reset`. Registry and Caddy use host
  networking, read-only root, all capabilities dropped, no-new-privileges.
  Secrets are generated once into `deploy/docker/.env` (git-ignored; never
  regenerate the pepper, it breaks recovery for every account).
- `deploy/docker/jobs.sh` (`pxp-jobs` container, no network, no secrets):
  `pxp-admin purge` every 10 minutes and a checked backup when none is younger
  than 24 h, keeping 7. Stands in for the cron lines in `deploy/RUNBOOK.md` §9.
- `deploy/docker/android.Dockerfile` + `apk-build.sh`: builds the preview APK
  without Node/JDK/SDK on the host. Only `app/`, `packages/` and the public CA
  are mounted (npm install scripts must never see `.env` or backups); the CA
  and server IP are swapped into a copy, so tracked files stay untouched.
  Output: `deploy/docker/out/apk/` (git- and docker-ignored).

## Earlier history (from git)

- 2026-11-15 `e46bb86` Bump opentelemetry-api to 1.45.2 for CVE-2026-126360
  (pip-audit in CI; only that pin moved).
- 2026-11-15 `1629044` Fix `pxp-admin backup` leaving `-wal`/`-shm` side files
  and failing `restore --check` in read-only folders (backup now switched to a
  rollback journal; pruning removes side files; 5 regression tests).
- 2026-10-21 `f6b3d0f`…`4593844` Initial project: PRD and repo rules,
  contracts and golden vectors, `packages/proto`, `packages/wm-core`, the
  registry server, offline-VM deployment files, the attack harness, the Expo
  Android app, CI (with gitleaks allowlist for public test fixtures).
