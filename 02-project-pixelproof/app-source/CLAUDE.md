# PixelProof monorepo – rules for anyone (human or agent) working here

PixelProof v1: an Android app (Expo) where a creator protects a photo with an
invisible watermark (random 64-bit Photo ID) and an Ed25519 signature, plus a
tiny FastAPI + SQLite registry on a VM whose only outbound traffic is SMTP
(sign-up codes by email) and DNS. Receivers check photos on their own phone.
Photos and private keys never leave the phone.

* Product spec: `docs/PRD.md` (also `docs/PixelProof_PRD_v2.pdf`). Read only the
  sections you need.
* Cross-component formats (normative): `spec/CONTRACTS.md` + `spec/vectors/`.
  Never change a canonical message or vector without updating both sides.

## Layout and ownership

| Path | What | Stack |
| --- | --- | --- |
| `packages/proto` | Canonical message builders, API types, vector generator | TS, zero runtime deps |
| `packages/wm-core` | Watermark DSP, dHash, JPEG/EXIF parsing. Public API = `src/api.ts` | TS, zero runtime deps, no React/Skia/Node APIs in `src/` |
| `app` | Expo Router Android app | Expo, Skia, noble, expo-secure-store |
| `server` | FastAPI registry, SQL migrations, `pxp-admin` CLI | Python 3.12, stdlib sqlite3 |
| `harness` | Attack suite: Node runner + Python attacks + pytest judge | Node, Python |
| `deploy` | Caddyfile, systemd unit, VM runbook | |
| `deploy/docker` | `pxp.sh`: registry + Caddy + housekeeping (`pxp-jobs`) and the APK build in containers; `.env` and `out/` are git-ignored | Docker, bash |
| `server/Dockerfile` | `test` and `runtime` images for the registry (build from the repo root) | Docker |

Production: the demo VM `course-vm` (VM_IP, reached over the institute VPN)
runs the registry with `deploy/docker/pxp.sh` in production mode; how it was set
up and how to operate and update it is in `deploy/docker/README.md`. On that VM
the owner types every `sudo` command; never change ufw's state or SSH settings
from an SSH session, and never run `pxp.sh reset` there (it deletes the database
and the CA every installed APK trusts).

Each JS package has its own `package.json` and `node_modules` (no root
workspace install). The app imports `packages/*` source through tsconfig
`paths` + Metro `watchFolders`.

## Non-negotiable product rules

* Never show the words "fake", "authentic", "real" or "genuine" about a photo; no red.
* Every non-green result has a "This does NOT mean…" line.
* Receivers see "Name chosen by the creator · email confirmed" + creator code, never "Verified creator".
* Onboarding identity is an email address in the server's `ALLOWED_EMAIL_DOMAINS`
  (demo: `@iiitd.ac.in`), proven by a 6-digit code sent by email. The server stores
  only an HMAC of the address and a hint; codes never go to logs or disk outside
  the `MOCK_MAIL=1` demo inbox.
* The server never receives pixels, private keys or location, and never logs Photo IDs.
* No `Math.random` for anything security-relevant.

## Working rules

* Stay inside the directories you own; do not edit another component to make
  your tests pass – report the mismatch instead.
* Git: agents may make **local** commits on a feature branch, authored by the
  repository owner's git identity, with **no AI co-author or "generated with"
  lines** in commits, PRs or comments. Never `git reset`, rewrite history, push,
  open/merge/close PRs, delete branches or post anything to GitHub without the
  owner's explicit approval for that action.
* Every change updates `CHANGELOG.md` (newest first) and, when rules, layout,
  settings or workflows change, this file, in the same commit, so the next
  session knows the current state.
* Security first: for every change, think about how an attacker would abuse it
  on the production VM/VPS and mitigate it before building.
* Before any push, run static analysis on the diff (server: `deploy/docker/pxp.sh
  test` = ruff + bandit + pytest, plus `pip-audit` on both locks; JS:
  `deploy/docker/pxp.sh jstest` = tsc, eslint, Jest, npm audit for proto, wm-core
  and app; a secret scan) and a security review of the diff, and report the
  findings.
* Tests are the judge: add tests with the code; keep `npm test` / `pytest` green.
* Comments explain why, not what. Match the surrounding style.
