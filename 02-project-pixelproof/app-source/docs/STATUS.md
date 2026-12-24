# Status

## Done and committed
- PRD v2 (docs/PRD.md, docs/PixelProof_PRD_v2.pdf), spec/CONTRACTS.md, golden vectors, packages/proto (4 tests pass).
- Server + deploy (server/, deploy/): 267 tests pass, 96% coverage, ruff clean, pip-audit clean. Not verified: systemd unit (no systemd on macOS).
- Expo app (app/): 423 Jest tests, tsc, lint, expo export and prebuild pass. No APK built (no Java/Android SDK here), nothing run on a phone.

## Watermark core + harness (committed, lead-verified)
- packages/wm-core: 47 tests pass, tsc clean. harness: 13 pytest pass.
- DEFAULT_SCHEME = B (dither QIM on luma, delta ladder 12/14/16/20). Held-out (104 images): WhatsApp-like recovery B 100% vs A 90.4%; 0 wrong IDs; 0 false positives in 5,200 unmarked images; B mark-cost PSNR min 44.3 dB, SSIM min 0.984.
- dHash tau = 11 in the app; server DHASH_TAU still defaults to 10 (set env DHASH_TAU=11 to match).
- Caveats (harness/REPORT.md): synthetic/web corpus (no phone photos), placeholder WhatsApp parameters (1600 px, q60), false-positive set partly synthetic, Node CanvasKit is not phone Skia, nothing run on Hermes. Re-run calibration after the real WhatsApp field test.

## End-to-end check (lead-verified)
- `harness/e2e.sh`: live server + wm-core + proto + the app's decide(): 19/19 checks pass on 3 runs; server log has no Photo ID.
- Finding: protect() accepts an embed whose simulated WhatsApp copy has BER up to 0.2 (VERIFY_MAX_BER). On kodak_01 (768x512, textured) that gave BER 0.199, and a second harsher re-compression (q60 then q50) lost the mark in 1 of 3 runs. A 30-image sample survived it 30/30. Consider lowering VERIFY_MAX_BER to about 0.12 and re-running the harness eval (costs some PSNR and rounds).

## Deep review round (committed, lead-verified)
- Server: 314 tests, 97% coverage; races closed (key revoked mid-request, idempotent retry), REPLACE trigger bypass, IPv6 /64 limits, Unicode/cursor 500s, service working dir.
- App: 467 tests; secure randomness, Skia CPU surface, key-slot safety, serialized prompts, idempotent protect retry, single-flight UI, proof files need an active key (state 3), name validation mirrors server, clock re-sign, revoked/unknown-key paths.
- Watermark: 56 wm-core tests; protect() fallback bug fixed (lowest-BER round), gain-invariant detect (brightness/contrast/Instagram-like), letterboxed screenshots recovered, alpha flattening; G2 on held-out 100%, 0 FP in 5,200. See harness/REPORT.md. Crop/rotate still 0% by design.
- e2e (`harness/e2e.sh`): 86 checks, two registries (demo profile + real limits), all passing; server log has no Photo ID.
- Open product notes: dHash tau 11 in app/server (harness suggests 12 on the latest run; re-measure after the real WhatsApp test); app should tolerate a several-second check on slow phones; consider an SSIM check at protect time.

## Still to do
1. Replace app/certs/pixelproof_ca.crt with the Caddy root CA; build the APK (`eas build -p android --profile preview`, needs your Expo login; or a local build with JDK 17 + Android SDK).
2. Two-phone smoke test (checklist in app/README.md): Skia EXIF orientation, speed/memory, SecureStore + biometrics, picker byte-preservation, share/save, TLS trust.
3. Real WhatsApp field test (20 photos: SD, HD, document), then re-calibrate; wording A/B test; think-aloud study.
4. TA sign-off for gate G1 (scheme A deviates from B3; B is the shipped scheme); decisions D1-D8 in PRD section 16.
5. (done) wm-core fallback shim removed.
6. Open items: state 3 key-validity rule for proof files, v1 cannot keep metadata (toggle shown locked), expo-share-intent needs a different Expo SDK, server returns 422 for a far-off signed_at.

## Email sign-up and first deployment (2026-11-16)
- Sign-up moved from phone numbers + mock SMS to `@iiitd.ac.in` email codes sent
  over SMTP (anshu-l/pixelproof#2, merged). Server 390 tests, app 471, proto 4,
  wm-core 56, gitleaks clean, two security reviews (fixed or documented).
- APK built locally in Docker (no Expo account needed; arm64, 47 MB) and tested
  on a real phone against a laptop registry with real Gmail.
- **Deployed** on the demo VM `course-vm` (VM_IP) with Docker, production
  mode, real email, egress rule: two phones signed up at the same time over the
  institute VPN; protect and check worked. See `deploy/docker/README.md`.
- This settles Still-to-do items 1 (CA + APK) and part of 2 (sign-up, protect,
  check, recovery and two users on real phones). Not yet re-done with email:
  the full `harness/e2e.sh` run, the WhatsApp field test, account deletion on a
  phone, and `docs/PixelProof_PRD_v2.pdf` (still describes SMS).
- Known limits: all VPN users share one IP for rate limits (~25 sign-ups/hour
  with the demo profile); `pxp.sh up` does not take a backup before migrating
  (do `pxp.sh admin backup` first on the VM).

## Recheck 2026-10-21
All suites re-run from scratch: server 314, app 467, wm-core 56, proto 4, harness 13, e2e 86/86. One test (`test_admin.py::test_stats`) had gone stale because the fixtures use a fixed 2026-10-18 clock while the CLI reads the wall clock; the test now pins `time.time`. No product bug found.
