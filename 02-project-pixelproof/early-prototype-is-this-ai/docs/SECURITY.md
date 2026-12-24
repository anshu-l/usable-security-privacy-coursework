# Security

> Status: **M0 skeleton.** The full threat model, the self red-team results and the known limitations are completed in M7. The controls table below is kept up to date at every milestone.

## 1. Threat model (summary; full version in M7)

**Assets:** users' images and privacy · integrity and honesty of verdicts · study data · app code and model files · availability.

**Adversaries:** rival teams with full source access (XSS, leaking images, crashing or hanging the app, forging or poisoning verdicts, tampering with models or config, corrupting study data, CSV exploits, overclaiming wording) · malicious image files · malicious or compromised npm packages · curious local users of a shared computer.

**Out of scope:** a compromised OS or browser · malicious browser extensions · physical access · a determined white-box adversarial-example attacker (see §4).

## 2. Controls → tests / checks

| Control | What | Where enforced | Test / check | Status |
|---|---|---|---|---|
| C1 | Content-Security-Policy + Trusted Types | `config/securityHeaders.ts`; `<meta>` in all pages; `public/_headers`; `vite preview`; policies `detector-worker` (`detectorClient.ts`) and `ort-policy` (`ortWorkerPolicy.ts`) | `tests/security/csp.test.ts`, `ort-worker-policy.test.ts`, `detectorClient.test.ts`; `npm run browser-check` (page **and workers**, Chrome) | M1 ✅ Chrome; Safari manual |
| C2 | No HTML injection | `src/shared/el.ts`; ESLint bans | `tests/security/xss-el.test.ts`; `npm run lint` | M0 ✅ |
| C3 | Other security headers | same as C1 | `csp.test.ts`; `curl -I` (M7) | M0 ✅ (manual check in M7) |
| C4 | Intake hardening | `src/engine/intake.ts` (size, magic bytes, declared size before decode, decode timeout, decoded-vs-declared size check), `src/engine/formats/*` (bounded readers), `metadata.ts` (200 ms budget) | `tests/security/intake-attacks.test.ts` (polyglots, renamed files, bombs), `tests/security/fuzz.test.ts` (2,000 seeded mutated files), `tests/security/metadata-xss.test.ts`, unit tests | M2 ✅ |
| C5 | Worker protocol validation | `src/engine/worker/protocol.ts`, `detectorClient.ts` | `tests/security/protocol.test.ts`, `tests/unit/detectorClient.test.ts` | M1 ✅ |
| C6b | Content Credentials verification | `src/engine/worker/c2paVerifier.ts` (official c2pa-rs in WebAssembly, in the worker, offline, pinned by hash, bundled trust lists); `src/engine/provenance.ts` (only "Trusted" + AI source type counts) | `tests/unit/provenance.test.ts`, `combine.test.ts` (property: checked credentials → SIGNS; unverified labels never), `protocol.test.ts`; `browser-check` with `C2PA_SAMPLE` | Added 2026-10-01 ✅ |
| C6 | Model + config integrity | `src/engine/worker/modelLoader.ts` (same-origin, size cap, SHA-256 before use); `src/engine/config.ts` (strict validation, `ai > real`, AI-label rule) | `tests/security/model-integrity.test.ts`, `tests/unit/config.test.ts`; Diagnostics shows expected vs actual hashes | M1 ✅ |
| C7 | CSV / export safety | `src/shared/csv.ts` | `tests/security/csv-injection.test.ts` | M0 ✅ (helper; used from M5) |
| C8 | Study-data integrity | study export | M6 tests | M6 |
| C9 | URL parameters | Check page reads none (ESLint ban in `src/pages/check/`); lab accepts only an allowlisted `?tab=` | lint; `tests/unit/lab.test.ts` | M4 ✅ (study page: M6) |
| C10 | Resource exhaustion | intake: 25 MB, 12,000 px, 40 MP, 2048 px processing size, loop caps, time budget; worker: one request at a time, 60 s hang timeout, one restart; model downloads capped at the expected size; lab (M5) | `intake-attacks.test.ts`, `fuzz.test.ts` (incl. 25 MB hostile buffers), `detectorClient.test.ts`, `model-integrity.test.ts` | M2 ✅; lab in M5 |
| C11 | Supply chain | `.npmrc`, `scripts/check-deps.mjs`, `npm audit` | `npm run check` | M0 ✅ |
| C12 | Honest wording | `src/shared/strings.en.ts` | `tests/security/wording.test.ts` | M0 ✅ |
| C13 | Error handling | `src/shared/errors.ts` | `tests/unit/shared.test.ts` | M0 ✅ (helper) |
| C14 | Clipboard | Check page: writes only on a click of "Copy result summary"; reads only files from a paste event, never text | `tests/unit/checkPage.test.ts`, `tests/unit/checkHelpers.test.ts` | M4 ✅ |

### Extra controls (beyond the SPEC)
- **Automated privacy proof:** `npm run browser-check -- --full` fails if the Check page makes any network request during a check (last run: 0).
- **Network and storage APIs are allowed only in named files** (ESLint): `fetch` only in the model loader, `localStorage` only in `prefs.ts`, `indexedDB` only in `db.ts`, no cookies, no `sendBeacon`, no WebSocket. See DECISIONS D-007.
- **`// eslint-disable` comments are switched off**, so these bans can't be bypassed inline.
- **Lockfile integrity:** every package must come from the official npm registry with a sha512 hash (D-010).
- **Worker requests carry model IDs only**: the worker looks up files, hashes and preprocessing in its own bundled config (D-023).
- **Built-in runtime self-test** (tiny model, pinned hash) separates runtime problems from model problems (D-022).
- **Raw metadata values are cleaned** (control, zero-width and bidi-override characters removed; 200 characters max) before they are stored, and are still only rendered as text.
- **`el()` accepts only blob: URLs that this page created**, so an attacker-supplied `blob:` string can't be used as an image or link source.

### New attack surface: Content Credentials (added 2026-10-01)
- **Hostile C2PA data** is parsed by c2pa-rs (memory-safe Rust compiled to WebAssembly) inside the worker, only when a marker was found, with a 25 MB cap and a 30 s timeout. A crash or error means "no usable credentials" and never blocks the check.
- **Forged credentials:** a manifest signed with the attacker's own certificate is "Valid but untrusted", so at most "Can't tell". A genuine OpenAI stamp copied onto a real photo breaks the image hash, so it is "Invalid", also at most "Can't tell". Only certificates chaining to the bundled official C2PA trust list can produce "Signs", and changing that list means changing the built app.
- **Residual risk (documented):** anyone with a trusted AI tool can make an image that is honestly labelled "made with AI". That's correct behaviour. A compromised signer on the trust list would be trusted until the list is updated.

## 3. Hosting notes
- The `<meta>` CSP protects the pages anywhere, but **`frame-ancestors`, cross-origin isolation and the CSP inside workers need real HTTP headers**. Without cross-origin isolation, onnxruntime runs single-threaded (slower, still private).
- **GitHub Pages cannot set headers.** Use Netlify or Cloudflare Pages (they read `public/_headers`), or `npm run preview` locally.

## 4. Adversarial ML (honest position)
The models run on the user's device, so an attacker has the exact models and can craft images that flip the verdict (white-box adversarial examples). **We do not claim robustness against this.** The mitigations below raise the effort needed; they are not guarantees. Measured flip rates under simple changes (JPEG, resize, crop, WhatsApp, screenshot) will be reported here after M5.

| Mitigation | Where | What it does | Proven by |
|---|---|---|---|
| Two different architectures (SigLIP, Swin) | `config/models.json` | An attack tuned to one model may not transfer; strong disagreement → "Can't tell" | `combine.test.ts` |
| Multi-view stability check | worker (view 1 = JPEG q85 at 85 %), `combine.ts` | A small change that flips one view but not the other → "Can't tell" | `combine.test.ts` (property tests) |
| Can't-tell zone (0.30–0.70), wider for poor-quality images | `config/thresholds.json`, `combine.ts` | Borderline scores don't become confident answers | `combine.test.ts` |
| Unverified metadata can't decide | `combine.ts` | A forged "made by AI" label can't frame a real photo; a forged camera tag can't clear an AI image | 5,000-case property tests in `combine.test.ts` |
| Exact thresholds | `combine.ts` (D-031) | No floating-point edge cases at the boundaries | `combine.test.ts` |

## 5. Pre-competition self red-team checklist
Filled in during M7.
