# PixelProof – Refined PRD v2 (Phase-wise Build Plan)

Oct 18, 2026 · @Anshul

> **Revision, 16 Nov 2026 (email sign-up).** Codes read from the server shell do
> not work when real users sign up on their own phones, so the onboarding
> identity changed from a mobile number with a mock SMS inbox to an email address
> in the server's `ALLOWED_EMAIL_DOMAINS` (demo: `@iiitd.ac.in`), with codes sent
> by SMTP. Receivers now see "Name chosen by the creator · email confirmed". The
> VM's only outbound traffic is SMTP submission (TCP 587) and DNS. Sections 4, 6,
> 10, 11, 12, 13 and 16 are updated; CHANGELOG.md has the details.

## 1. Review summary

This PRD keeps the v1 Build PRD's core design: watermarking and signing run on the phone, and the server is a registry only. It fixes 20 issues found by reading the PRD against the Phase 1 report, the poster review and the raw study data, and adds a staged build plan (section 15).

The most important fixes are about honesty. In a usable-security project, a screen that claims more than the system proves is a defect, not just a copy problem.

| # | Type | What we found | Where | Change in this PRD |
| --- | --- | --- | --- | --- |
| 1 | Honesty | State 2 ("quality changed") cannot rule out a small local edit, because a robust mark survives edits and a 64-bit dHash misses small regions. Prototype 3.3b even says "No local edits found". | PRD 7.1, prototype 3.3b | State 2 copy says the file changed and small edits cannot be ruled out. "No local edits" is never shown in v1. |
| 2 | Honesty | State 5 is a Should. Without it, a copied mark on different content has nowhere to go and risks showing "From Kabir". | PRD 7.1, FR-15 | State 5 becomes a Must. It costs one branch and one card, because the dHash is already computed. |
| 3 | Honesty | "Verified creator" and "Real name" imply a checked identity. Only the email address is checked, and the name is typed by the creator. | FR-04, screens 1.5 and 3.3a | Receivers see "Name chosen by the creator · email confirmed" plus a stable creator code. |
| 4 | Honesty | The "Works offline" badge is wrong. Checking needs the phone to reach the VM over the local network. | Screens 1.1 and 1.6 | The badge becomes "No internet needed · photos stay on this phone". |
| 5 | Honesty | The PRD says a compromised server cannot invent a "verified" verdict. It can, because the server decides which key belongs to which name. | PRD section 7.1 | The trust statement is corrected in section 4. |
| 6 | Honesty | The poster says n = 56 and n = 50, and "Content: Authentic", survival of cropping and edits, and "certificates". The report says 54 and 45, and v1 does none of those. | Project review poster | The final deck uses the report's numbers and v1's real limits. |
| 7 | Technical | Thresholds of 1 to 100 only make sense for one DCT scaling. The threshold rule can also make large changes to a coefficient. QIM on luminance was in the Phase 1 build roadmap, but the PRD defers it. | PRD 6.1 to 6.3, Phase 1 roadmap | DCT scaling matches MATLAB `dct2`. The baseline and a QIM-on-Y candidate are built in the same stage, and data picks the winner. |
| 8 | Technical | The CRC false-positive argument assumes random bits. Unmarked photos decode to patterned bits, such as all zeros. | PRD 6.3 | The payload is XORed with a fixed pseudo-random sequence, and all-zero and all-one decodes are rejected. |
| 9 | Technical | The embed loop only checks the output bytes, yet the parameter table says the rung must survive a simulated pipeline. | PRD 6.1 step 10, table 6.3 | The embed loop checks two things: the output bytes and an on-phone simulated WhatsApp pass. |
| 10 | Technical | `expo-image-picker` can re-encode files, Android's photo picker removes GPS data, and the city name "New Delhi" needs online geocoding. | Screens 2.1, 2.2 and 3.1 | The check flow uses a byte-exact document picker. Screen 2.2 shows "location found" or "already removed by Android", with no city name. |
| 11 | Technical | Android may not resolve `pixelproof.local`, and nobody has confirmed how phones reach the course VM. | PRD 4 and 13.1 | Stage S0 tests this. The fallback is a certificate for the VM's IP address. |
| 12 | Technical | Section 5.1 keeps the key in memory for milliseconds, while 10.2 keeps it for 30 s. Home calls a signed `GET /records`, so every Home visit would ask for a fingerprint. | PRD 5.1, 10.2, screen 1.6 | Home reads the local database. Biometric prompts appear only for sealing, profile changes, unpublishing and key actions, once per action. |
| 13 | Technical | State 3 almost never happens, because the embed loop guarantees the mark is readable in the exact bytes. | PRD 7.1 | State 3 gets a real path: a "seal only" fallback for photos that are hard to mark. |
| 14 | Consistency | "Phase 2" means both the course build phase and "a later version". | Whole PRD | Product scope uses v1, v1.1 and Later. Build work uses stages S0 to S7. |
| 15 | Consistency | The PRD's metrics drop Phase 1 targets: both jobs named ≥ 60%, upload beliefs ≤ 10%, checkable sharing ≥ 90%, SUS ≥ 75 and confident-but-wrong ≤ 10%. | PRD 1, Phase 1 table 13 | All of them are restored in section 3. |
| 16 | Consistency | Phase 1 names a "directory operator" user, but the PRD gives that user no tools. | Phase 1 5.3, PRD 8 | A local admin command-line tool, used over SSH, with no network API. |
| 17 | Consistency | Alembic rebuilds SQLite tables to change them, which silently drops triggers and STRICT. | PRD 8.3 | Plain SQL migration files, tracked with `PRAGMA user_version`. |
| 18 | Consistency | The A/B wording test runs after the build, but the wording must be final before the build ends. | PRD 13.5 | The A/B test runs in stage S2 on static screens. |
| 19 | Scope | `react-native-worklets-core` adds native risk, and the 512×512 DSP is cheap. | PRD 3 | Work runs on the JS thread in short stages. Worklets are added only if the S0 test shows the UI freezing. |
| 20 | Privacy | Uvicorn's access log records request paths, and those paths contain Photo IDs. | PRD 10.4 | Uvicorn runs with `--no-access-log`, and a test checks that no Photo ID reaches the logs. |

Everything else in the v1 Build PRD stands and is carried into the sections below. Decisions the team or TA must make are listed in section 16.

## 2. Product overview and scope

PixelProof v1 is an Android app plus a small registry server on the course VM. A creator protects a photo on their phone. Anyone can then check, on their own phone, who protected it and whether the file changed. Photos never reach the server, and the app never calls a photo "fake" or "authentic".

**Problem.** 92.6% of survey respondents receive images on WhatsApp, which compresses photos and strips metadata (Study 1, N = 54). Only 51.1% read all four lo-fi results correctly, and 37.8% read at least one as "fake" or "AI" (Study 2, N = 45).

**Users.** Creators (persona Kabir), receivers (Riya and Vishesh), privacy-conscious users (Neha) and the directory operator (the team, at demo time).

**Goals**

1. A creator protects a photo in three taps or fewer and gets one file to share.
2. A receiver gets a plain-language verdict on their phone in 5 s or less.
3. The Photo ID survives a WhatsApp-like pipeline in 90% or more of held-out test photos.
4. The private key never leaves the phone, the server stores no pixels, and the interface says so in a way users believe.
5. Every result screen claims exactly what the evidence proves, and no more.

**Non-goals:** detecting AI images or labelling any photo fake; claims about photos never protected with PixelProof; deep learning, cloud services beyond SMTP for sign-up codes, SMS and an iOS build (constraints CON-1 to CON-5).

### Scope (MoSCoW)

v1 is what ships for the demo. v1.1 is built only if stages S0 to S6 finish early. Later means after the course.

| Capability | v1 Must | v1 Should | v1.1 / Later |
| --- | --- | --- | --- |
| Account | `@iiitd.ac.in` email, 6-digit OTP by email (SMTP), display-name choice | Profile edit, account delete | Other domains, recovery codes, sign-in notices |
| Keys | Ed25519 seed in Keystore-backed secure storage, behind biometrics or the device PIN | Key replacement and recovery | Hardware-backed P-256 key |
| Watermark | Winning scheme from stage S3 (DCT-DWT baseline or QIM on Y), 64-bit Photo ID, whitened payload, CRC-32 | Reed-Solomon error correction | Tiling, recovery from crop and rotation |
| Verdicts | States 1, 2, 4 and 5, plus "Can't reach the directory" | State 3 with proof file and "seal only" fallback | Tamper region map (FR-16), PDQ hash |
| Explanations | "Why this result?", "What changed?" (size, JPEG quality, format, metadata) | Shareable text summary of a result (FR-19) | Region highlighting |
| Entry points | Gallery or file picker | Share-to-app from WhatsApp | Reading C2PA labels (FR-21) |
| Platform | Android APK, sideloaded from the VM |  | iOS, Play Store |
| Operator | Admin CLI over SSH |  | Moderation workflow |

**Cut line.** If the plan slips, drop these in this order: share-to-app, proof file and state 3, key replacement, shareable result, Reed-Solomon. Never cut state 5, the "does NOT mean" lines, or the security basics in section 13.

## 3. Success metrics

v1 passes when it meets every Must target below. The v1 baselines come from Study 2 (lo-fi v1, N = 45), and each target keeps its Phase 1 requirement ID so the final report can trace it.

| Area | Metric | v1 baseline | Target | Req. | Priority | Measured in |
| --- | --- | --- | --- | --- | --- | --- |
| Comprehension | Correct reading, per state | 68.9 to 77.8% | ≥ 85% | NFR-U1 | Must | A/B test (S2), think-aloud (S6) |
| Comprehension | "Fake" or "AI" misreading, per state | up to 22.2% | ≤ 5% | NFR-U1 | Must | Same |
| Comprehension | All states read correctly | 51.1% | ≥ 75% | NFR-U1 | Must | Same |
| Calibration | Confident (4 to 5) yet wrong | 43.2% | ≤ 10% | NFR-U5 | Should | Same |
| First impression | Names both jobs from the Welcome screen | 18.5% | ≥ 60% | FR-01 | Must | Same |
| Privacy model | Believes the private key is uploaded | 33.3% | ≤ 10% | NFR-P1 | Must | Same |
| Privacy model | Believes the photo is uploaded | 24.4% | ≤ 10% | NFR-P1 | Must | Same |
| Sharing | Shares in a way that allows the full check | 62.2% | ≥ 90% | FR-10 | Must | Observed task (S6) |
| Usability | Unaided task success; SUS | n/a | ≥ 90%; ≥ 75 | NFR-U2 | Must | Think-aloud (S6) |
| Robustness | Photo ID recovered after the WhatsApp-like pipeline, held-out set | n/a | ≥ 90% | NFR-R1 | Must | Attack suite (S3, S6) |
| Robustness | Photo ID recovered after real WhatsApp, SD and HD | n/a | Reported; SD ≥ 80% | NFR-R1 | Should | 20-photo field test |
| False positives | CRC passes on unmarked images; wrong-ID results | n/a | 0 of ≥ 5,000; 0 | NFR-S4 | Must | Clean-image run (S3) |
| Invisibility | Mark's own cost against the same-quality JPEG without a mark | n/a | PSNR ≥ 40 dB, SSIM ≥ 0.98 | NFR-R2 | Must | Attack suite |
| Speed | Check / protect, 12 MP photo, mid-range Android | n/a | ≤ 5 s / ≤ 10 s | NFR-R3 (re-based) | Should | On-phone timing (S4, S5) |
| Speed | Check, low-end Android | n/a | ≤ 10 s | NFR-R3 | Should | Same |
| Security | Open high or critical findings | n/a | 0 | G4 | Must | Scans and abuse tests (S6) |

NFR-R3 moves from "on the VM" to "on the phone" because all pixel work now runs on the phone. The 5,000-image clean run can only show a false-positive rate below about 6 in 10,000 at 95% confidence. The 10⁻⁶ target in gate G2 therefore rests on the CRC and whitening design in section 8.

## 4. Architecture and trust model

All pixel work and all signing happen on phones. The VM runs a registry that stores public keys and signed records, and it never receives an image. Only three things leave a phone: the public key, the photo record, and a 64-bit Photo ID for lookup.

| Responsibility | Creator's or receiver's phone (Expo app) | VM (Caddy + FastAPI + SQLite) |
| --- | --- | --- |
| Decode, embed and detect the mark | Yes | Never |
| Hash and sign the protected file | Yes | Checks the signature on insert |
| Private key (seed) | Generates, stores and uses it | Never sees it |
| Public key | Sends it once, with proof of possession | Stores it, serves it, tracks revocation |
| Photo record (Photo ID, SHA-256, dHash, size, time, signature) | Builds and signs it | Verifies, stores and serves it; append-only |
| Location and device EXIF | Drops it when re-encoding | Never receives it |
| OTP | User types the code | Generates, stores only an HMAC, rate-limits |
| Verdict (states 1 to 5) | Decided on the receiver's phone, which re-checks the signature | Returns the record only |
| Lookups ("who checked what") | Sends the Photo ID only | Neither stored nor logged |

### What each party must trust (corrected)

- **The receiver's phone checks the signature itself.** A network attacker, or a server that alters a record's hash, cannot produce state 1 or 2 for a real creator's key.
- **The directory is a trusted third party.** It decides which public key belongs to which display name and phone. A compromised VM could register its own key under "Kabir Mehta" and produce a convincing verdict. v1 reduces this risk by hardening the VM, keeping an append-only audit log, and showing a stable creator code that regular receivers can recognise. It does not remove it. This matches Phase 1 Table 1, which lists the "trusted creator directory" as an evidence layer.
- **The mark only says which record a photo claims to be.** Marks can be copied or removed (Zhao et al. 2023; WMCopier, 2025). Identity always rests on the signature plus the directory, and content consistency rests on the hash and dHash.
- **Time.** "Protected on" shows the server's receive time, and key validity is anchored to that time. The phone's own clock is used only to sign requests, after it has been corrected using `GET /v1/time`.

### Network reality

The course VM has no internet, but phones must still reach it over a local network to register, protect (send the record) and check (look up the Photo ID). Before any app code is written, stage S0 must confirm how phones reach the VM, for example a bridged VM on a laptop with the phones on the same Wi-Fi hotspot. If they cannot, the architecture needs a different plan, so this is decision D1 in section 16.

&#91;embedded content: v1 architecture · 2 phones, 1 registry, 3 data flows\]

Flow A happens once per protected photo, and flow B once per check. Flow C carries the photo itself between people and never touches the VM.

## 5. Tech stack

The stack is one monorepo with three parts: an Expo app, a shared TypeScript watermark package, and a small Python registry. Two changes from the v1 Build PRD keep it smaller: the DSP lives in its own package that the app and Node both import, and the server drops Alembic and the ORM. Pin every version in lockfiles in stage S0.

### Repository layout

```
pixelproof/
  packages/wm-core/     TypeScript DSP: dct, dwt, embed, detect, payload, crc, prng, dhash, jpeg-dqt (no React, no Skia)
  packages/proto/       Canonical message builders + types shared by app and tests
  app/                  Expo Router app (screens, Skia image I/O, crypto, api, local db)
  server/               FastAPI registry, SQL migrations, admin CLI
  harness/              Node embed/detect runner + Python attack generator + pytest judge
  spec/vectors/         Golden vectors: crypto, canonical messages, DSP, dHash
  deploy/               Caddyfile, systemd unit, wheel lock, VM runbook
```

### Mobile (Android APK)

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | React Native on Expo (SDK pinned in S0), TypeScript strict, Hermes, development build (`expo-dev-client`) | One codebase; Skia and secure storage need native code, so Expo Go is not enough |
| Navigation | Expo Router | One route per prototype v2 screen |
| Pixel I/O | `@shopify/react-native-skia`: decode, draw to an sRGB surface, read RGBA, encode JPEG | The only practical way to get raw pixels and fast JPEG encoding in Expo; tested in S0 |
| DSP | `packages/wm-core`, `Float64Array`, FFT-based DCT with precomputed tables | No dependency; runs unchanged in Node for the attack suite |
| Threading | Main JS thread, in staged steps that yield between stages; Reanimated for the progress UI | Simpler than worklets. Add `react-native-worklets-core` only if S0 measures UI freezes over 200 ms |
| Signatures | `@noble/curves` (Ed25519) + `@noble/hashes` | Audited pure JS; Expo has no native Ed25519 |
| Randomness, SHA-256 | `expo-crypto` (OS random source; digest over bytes) | Native speed for 5 to 10 MB files |
| Key storage | `expo-secure-store` + `expo-local-authentication` | Value encrypted with an Android Keystore key, unlocked by biometrics or the device PIN |
| File input | `expo-document-picker` for check (byte-exact); `expo-image-picker` for protect, only after S0 shows it does not re-encode | The check flow needs exact bytes for the SHA-256 match in state 1 |
| Output | `expo-file-system`, `expo-media-library` (save), `expo-sharing` | Share and save one file |
| Share-in | `expo-share-intent` (Should) | "Share to PixelProof" from WhatsApp |
| Local data | `expo-sqlite` | "My protected photos", cached records |
| Network | `fetch` wrapper of about 80 lines: timeout, request signing, clock offset, retry on GET only | No axios or query library |
| Email input | `src/lib/email.ts` (no dependency) | Same rules as the server; the server decides |
| Native config | `expo-build-properties` + a config plugin for network security, `allowBackup=false` and R8 | Trusts the project CA only; release hardening |

### Server (offline VM)

| Layer | Choice | Why |
| --- | --- | --- |
| Runtime | Python 3.12, FastAPI, Uvicorn, 1 worker, `--no-access-log`, bound to 127.0.0.1 | No CPU-heavy work; one worker keeps the in-memory rate limits exact |
| Validation | Pydantic v2, strict, `extra="forbid"`, length and regex limits on every field | Rejects bad input at the edge |
| Database | SQLite (WAL, STRICT tables, triggers) through stdlib `sqlite3` with parameterised SQL; numbered `.sql` migrations tracked by `PRAGMA user_version` | Fewer wheels for the offline install; triggers and STRICT survive migrations |
| Crypto | `cryptography` (Ed25519 verify), stdlib `hmac`, `secrets`, `hashlib` | Nothing else needed |
| Rate limits | `slowapi`, in memory; OTP counters in the database | Exact with one worker; counters survive a restart |
| Logging | stdlib `logging`, JSON formatter, redaction filter | No extra dependency |
| Proxy | Caddy: TLS (internal CA, IP SAN if needed), body cap, headers, APK download | One static binary |
| Process | systemd with sandboxing | Restarts on failure, least privilege |
| Operator | `pxp-admin` CLI (Typer or argparse) run over SSH | Stats, revoke a key, unpublish a record, backup; no network API |

### Test and quality tooling

| Area | Tools |
| --- | --- |
| Watermark | Node runner using `wm-core` + CanvasKit (Skia WASM) for decoding, so desktop decoding matches the phone; Python (Pillow, NumPy) for attacks; pytest as judge |
| App | Jest (`jest-expo`); Maestro end-to-end on the APK (Should) |
| Server | pytest + httpx; schemathesis (Should) |
| Static checks and scans | ESLint, `tsc --noEmit`, ruff, bandit, pip-audit, npm audit, gitleaks (Must); semgrep, OWASP ZAP baseline, testssl.sh, MobSF (Should) |
| Build | EAS Build or `eas build --local` on a connected laptop; only the signed APK goes to the VM |

## 6. Mobile app

The app has the 20 screens of prototype v2 plus three system sheets. All five result screens share one `ResultCard` component, driven by a state value and a copy table. The last column lists the changes this PRD makes to the prototype.

### Screens

| Screen | Route | Behaviour | API | Change from prototype v2 |
| --- | --- | --- | --- | --- |
| 1.1 Welcome | `(onboarding)/welcome` | Two equal cards (protect, check), scope line "does not detect AI or label photos fake", logo not tappable | none | Badge reads "No internet needed · photos stay on this phone" |
| 1.2 Email | `(onboarding)/email` | `@iiitd.ac.in` address, Send code, "never shown to people who check your photos" | `POST /otp/request` |  |
| 1.3 Enter code | `(onboarding)/code` | 6 digits, resend after 30 s, 10-minute expiry, 5 tries | `POST /otp/verify` |  |
| 1.4 You're set up | `(onboarding)/setup` | Checks for a screen lock, creates the key, shows the device-boundary picture, registers the public key | `POST /creators` | Explains a missing screen lock instead of stopping silently |
| 1.5 How you appear | `(onboarding)/name` | Your name, a pseudonym, or hidden | `PATCH /creators/me` | Says "People will see this name as you typed it" |
| 1.6 Home | `home` | Protect, Check, "My protected photos" from the local database | none (local) | No signed call on open, so no fingerprint prompt |
| 4.1 Profile and privacy | `profile` | Shown-as, creator code, key status, replace key, unpublish, delete account | `GET/PATCH/DELETE /creators/me`, `POST /keys/replace`, `DELETE /records/{id}` | Shows the creator code |
| 2.1 Choose photo | `protect/choose` | Picker; warns on screenshots; detects an existing mark | `GET /records/{id}` if a mark is found | Rules for spotting screenshots are defined below |
| 2.2 Ready to protect | `protect/ready` | Consequences, no recipient, location and device info found, with a toggle | none | No city name; says when Android has already removed the location |
| 2.3 Protecting | `protect/progress` | Real steps, "On this phone · not uploaded", one biometric prompt before sealing | `GET /time`, `POST /records` |  |
| 2.4 Protected | `protect/done` | Share photo, Save to gallery, Advanced: export proof file | none |  |
| 3.1 Check a photo | `check/choose` | Byte-exact picker or share-in; proof file optional and collapsed | none |  |
| 3.2 Checking | `check/progress` | Looks for the mark, finds the record, compares, checks the seal | `GET /records/{id}` |  |
| 3.3a to 3.3e Results | `check/result` | One `ResultCard`, five states (section 9) | none | New copy for states 2 and 5; state 5 is a Must |
| 3.4 Why this result? | `check/why` | Evidence checklist, technical details behind a toggle, glossary | none | No "visual match 96%"; shows dHash distance only under Technical |
| 3.5 What changed? | `check/changed` | Size, estimated JPEG quality, format, metadata | none | No region map in v1, and says so |

**System sheets:** "Can't reach the creator directory" (never shown as state 4), "Photo is hard to protect" (offers "Seal without hidden mark" so the proof file can still be used), and "Signing key unavailable" (retry or recover).

### Copy rules (from Phase 1 findings)

- Never use the words "fake", "authentic", "real" or "genuine" about a photo, and never use red. Status is always colour plus icon plus words.
- Every non-green state carries a "This does NOT mean…" line.
- Say "Protected by", never "Created by". The app cannot know who took the photo.
- Say "Name chosen by the creator · email confirmed", never "Verified creator".
- WCAG AA contrast, layouts that survive 200% text, and an accessibility label on every control.
- All copy lives in one `copy.ts` table, so the A/B test winners (stage S2) drop in without code changes.

### Platform pitfalls to settle in stage S0

| Pitfall | Risk | Plan |
| --- | --- | --- |
| Image picker re-encodes files | Check never reaches state 1; JPEG tables change | Use `expo-document-picker` for check. Compare the SHA-256 of picked bytes with the original in S0 |
| Android photo picker redacts GPS | Screen 2.2 cannot show "GPS found" | Show what is actually present. If nothing is, say "Location already removed by Android" |
| Skia ignores EXIF orientation | Rotated photos give the wrong mark grid | Parse the EXIF orientation tag in `wm-core` and rotate explicitly |
| Display P3 and HEIC sources | Pixel drift; HEIC may not decode | Draw onto an sRGB surface. Accept HEIC only if Skia decodes it, else ask for JPEG |
| Memory with 12 to 50 MP photos | Crash on low-end phones | Cap the long edge at 4096 px and keep at most two full-size buffers |
| `.local` hostnames on Android | API unreachable | Use a certificate for the VM's IP address and an IP base URL |

**Screenshot rule (FR-05):** warn when the file name contains "Screenshot", or when the image is a PNG with no camera EXIF whose size matches a common phone screen. The warning never blocks protection.

### Building and delivering the APK

1. Create the project with `create-expo-app` (TypeScript). Add `expo-dev-client`, then pin the SDK.
2. In `app.config.ts`, set the package id, `allowBackup: false`, no cleartext traffic, the network-security plugin trusting the bundled project CA, and `EXPO_PUBLIC_API_BASE_URL` for each profile.
3. Use three EAS profiles. `development` builds an APK with the dev client, `preview` builds the demo APK, and `production` builds an app bundle.
4. Build on a connected laptop: `eas build -p android --profile preview`, or `eas build --local`.
5. Sign with a release keystore, and back up the keystore and its passwords in two places.
6. Copy the APK and its `.sha256` file to `/var/www/download/` on the VM.
7. Smoke-test on two physical phones, one of them low-end, before every user session.

## 7. Private key custody

The signing key is a 32-byte Ed25519 seed. It comes from the OS random source, is stored encrypted by an Android Keystore key, and is unlocked by biometrics or the device PIN. It is never transmitted, and it is held in memory only for the length of one user action. It is not hardware-bound in v1, and the threats table says exactly what that costs.

### Lifecycle

| Stage | What happens | Control |
| --- | --- | --- |
| Precheck | `expo-local-authentication` confirms the phone has a screen lock | No lock: explain why it is needed and link to Settings. Never create an unprotected key |
| Generate | `expo-crypto` returns 32 random bytes; `@noble/curves` derives the public key | Never `Math.random`; the seed is never logged |
| Store | `SecureStore.setItemAsync` with `requireAuthentication: true` | Android: AES key in Keystore; `allowBackup=false` |
| Fallback (no enrolled biometrics) | Keystore-backed entry without the authentication flag, plus an app-level `authenticateAsync` that accepts the device PIN | Weaker, because the gate is app logic. The profile shows "Key protected by app lock" |
| Register | Public key + proof-of-possession signature over `PXP1-REG` | The server checks it before storing |
| Use | One prompt per user action. The seed is read, every signature for that action is made (record + request headers), then the buffer is zero-filled | No 30-second window, and nothing is kept in app state; going to the background clears the seed at once |
| Replace or revoke | Profile → Replace key, or recovery by OTP on a new phone | Validity is anchored on server receive time |
| Delete | Uninstalling removes the entry; account deletion revokes keys | No export or "show key" screen exists |

### When a prompt appears

| Action | Prompt? | Why |
| --- | --- | --- |
| Open the app or Home, check a photo | No | Home reads local data; checks need no key |
| Protect (seal + `POST /records`) | Once | One unlock covers the record signature and the request signature |
| Change display name, unpublish, delete account, replace key | Once per action | These change what receivers see |
| Sync "My protected photos" after recovery | Once | A rare, explicit action |

### What this protects, and what it does not

| Threat | Protected in v1? | Notes |
| --- | --- | --- |
| Another app reads the key | Yes | App sandbox plus Keystore encryption |
| Lost or stolen locked phone | Yes | Screen lock and prompt |
| Key leaks through cloud or ADB backup | Yes | Backups are off |
| Network eavesdropper or server breach | Yes | The seed never leaves the phone |
| Malware on a rooted phone, or Frida hooking JS during signing | No | The seed is readable in JS memory for a moment. Later: hardware-backed P-256 + integrity checks |
| Mailbox takeover used to re-register | Partly | The attacker can enrol a new key but cannot forge old photos. The code email says when it is for recovery. Production adds a 24-hour cooling-off and a notice to the old device. IIITD mailboxes are institute-managed; group or alias addresses are an accepted demo risk |

**Upgrade path.** Keys carry an `alg` field and the server signs nothing itself. Moving to hardware P-256 later is a client change only: a small Expo native module around Android Keystore that signs the same canonical messages.

## 8. Watermarking on the phone

v1 builds two schemes behind one interface and lets the attack suite choose between them in stage S3. Scheme A is the Al-maweri et al. hybrid DCT-DWT threshold method, kept for fidelity to the paper and gate G1. Scheme B uses the same transform chain with QIM on luminance, which the Phase 1 roadmap promised for the build (D15). Both share the payload, whitening, CRC, repetition and detection ladder, so B costs about one extra day once A works.

We could not open the paper's full text, because the publisher's page returns 403 without a login. The A-specific details below (red channel, cH1 and cV1, thresholds 1 to 100) come from architecture diagram B3. The TA must confirm them for G1.

### Embedding (both schemes)

1. Decode the file, apply EXIF orientation, draw it onto an sRGB surface, and cap the long edge at 4096 px. Refuse images whose short edge is under 512 px.
2. Build a 512×512 working plane by area averaging. A uses the red channel; B uses luminance Y = 0.299R + 0.587G + 0.114B.
3. Run an orthonormal 2-D DCT-II, scaled like MATLAB `dct2` or SciPy `norm="ortho"`, and keep the top-left 256×256 block.
4. Run a one-level 2-D DWT with db4 in periodization mode on that block. This gives cA1, cH1, cV1 and cD1, each 128×128 exactly.
5. Build the codeword: 4-bit version, 64-bit random Photo ID, and a CRC-32 over both (100 bits). XOR it with a fixed 100-bit pseudo-random whitening sequence.
6. Spread each bit over R slots, chosen by a fixed seeded permutation of the 32,768 coefficients in cH1 and cV1.
7. Modulate each slot at the current strength rung (rules below).
8. Run the inverse DWT, put the block back, and run the inverse DCT. Take the difference between the marked and original planes, upsample it bilinearly to full size, and add it. A adds it to R only. B adds it equally to R, G and B, which changes Y and leaves the chroma untouched. Clamp to 0 to 255.
9. Encode as JPEG at quality 92 with Skia.
10. **Verify twice.** Detect on (a) the exact output bytes and (b) an on-phone simulated WhatsApp pass: long edge 1600 px, then JPEG at the quality measured in the field test. If either fails, or quality drops below the floor, try the next rung, up to 4 rounds. If all fail, show "Photo is hard to protect".
11. Hash the final bytes (SHA-256), compute the dHash, and sign the record (section 9).

**Modulation rules**

- **A, threshold (B3):** for bit 0, make |c| < T, moving it to T − F if needed. For bit 1, make |c| > T, moving it to T + F if needed. The sign is kept and F is about 0.25 T. The change can be large when |c| is far from T, which is why the quality floor is checked on every round.
- **B, dither QIM:** c′ = Δ · round((c − dᵢ − bΔ/2) / Δ) + dᵢ + bΔ/2, where b is the bit and dᵢ is a fixed pseudo-random dither for each slot. The change is never more than Δ/2.

### Detection (blind, no original needed)

1. Decode, orient, build the 512×512 plane, run the DCT, take the 256×256 block, run the DWT, and read the slots. This is done once.
2. For each strength rung, give each slot a soft value: the distance past T for A, or the signed distance between the two lattices for B. Sum the soft values over each bit's R slots, take signs, remove the whitening, and check the CRC.
3. Reject the result if the CRC fails, the version is unknown, or the 64-bit ID is all zeros or all ones.
4. The first rung that passes gives the Photo ID. Also report the raw bit-error rate against the re-encoded codeword, for "Why this result?" and the harness.

### Parameters (starting values; S3 calibrates on the tuning set only)

| Parameter | Scheme A | Scheme B |
| --- | --- | --- |
| Working plane | 512×512, red channel | 512×512, luminance Y |
| Transform chain | Orthonormal DCT, top-left 256², db4 periodization DWT | Same |
| Bands carrying bits | cH1 + cV1 (32,768 slots) | Same |
| Payload | 4 + 64 + 32 = 100 bits, whitened | Same |
| Repetition R | 64 (6,400 slots used) | 64 |
| Strength ladder | 8 rungs of T, set from the coefficient statistics of the orthonormal DCT; F ≈ 0.25 T | 4 rungs of Δ |
| Output JPEG quality | 92 | 92 |
| Quality floor | Mark's own cost: PSNR ≥ 40 dB, SSIM ≥ 0.98 | Same |
| Embed rounds | At most 4 | At most 4 |

**Scaling warning.** T and Δ only mean something for one DCT scaling. `wm-core` uses the orthonormal DCT, and a SciPy reference in the harness checks it against golden vectors. With this scaling, cH1 and cV1 magnitudes in the low-frequency block often exceed 100, so the B3 range of 1 to 100 may need rescaling. Record that as a G1 note.

**False-positive bound.** Whitening turns the patterned bits from unmarked photos into effectively random codewords. A CRC-32 then passes with probability 2⁻³² per rung, about 1.9 × 10⁻⁹ over 8 rungs. The Photo ID must also exist in the directory. The clean-image run (G2) checks this empirically.

**Choosing a scheme at the end of S3.** Pick the scheme with the higher held-out recovery after the WhatsApp-like attack, among those that meet the quality floor. On a tie, keep A for fidelity to the paper. The app ships one scheme, identified by `wm_version`, and the final report presents both results as a comparison.

### Known limits in v1

Neither scheme survives cropping, rotation, flips, or screenshots with a different aspect ratio, because the grid shifts. Diffusion regeneration can remove marks, and mark-copying attacks can forge them. That is why identity rests on the signature and the directory, and why state 5 is a Must. Tiling and resynchronisation come later.

## 9. Verification logic and signed record

The receiver's phone reads the Photo ID, fetches the signed record, checks the signature itself, and picks the first matching state from a fixed order. A network failure is never shown as "No protection found".

### Decision order (first match wins)

1. **Detect** (section 8). Result: a Photo ID or none.
2. **Look up** `GET /v1/records/{photo_id}`. If the network fails, use a cached record labelled "using a saved record", or show the "Can't reach the creator directory" sheet and stop. A 404 counts as no mark, so go to step 6.
3. **Check the record on the phone.** Rebuild the canonical message and verify it with the returned key. The key must be active, or revoked after the record's `received_at`. If this fails, go to step 6 and add the technical note "record failed its check".
4. **State 1, Verified original:** the SHA-256 of the received bytes equals `image_sha256`.
5. **State 2 or 5:** if the dHash distance is ≤ τ and the aspect ratio is within 2% of the record, show **State 2**. Otherwise show **State 5**. τ is set in S3 so that 99% of WhatsApp-like copies fall inside it, starting at 10 of 64 bits.
6. **State 3, Exact match with proof file:** a proof file is supplied, its signature verifies, `GET /v1/keys/{key_id}` confirms the key, and its hash equals the received bytes. If a proof file is supplied but the hash differs, show State 4 with the note "The proof file is for a different file".
7. **State 4, No protection found:** everything else.

### The five states

The headlines below are the A/B test's starting candidates, not final copy. The state 2 headline is tested in two versions.

| State | Look | Headline | What this means | What this does NOT mean | Reached when |
| --- | --- | --- | --- | --- | --- |
| 1 | Green, check icon | Verified original | This is exactly the file {name} protected on {date}. | It does not tell you whether the scene itself is real or staged. | Byte-identical copy (sent as a document, or saved directly) |
| 2 | Amber, info icon | From {name} – file changed (A/B: "– quality changed") | The hidden mark points to {name}'s record. The file was resized or re-compressed since, for example by WhatsApp. It looks the same overall, but small edits can't be ruled out. | This does not mean the photo is fake. | The normal WhatsApp or Instagram path |
| 3 | Teal, document icon | Exact match – proof file | The proof file confirms this is exactly the file {name} sealed. The hidden mark could not be read. | This does not mean the photo is fake or edited. | "Seal without hidden mark" fallback, or a mark that cannot be read on this phone |
| 4 | Grey, question icon | No protection found | We found nothing to compare this photo with. It was not protected with PixelProof, or the mark was lost (screenshots and crops often lose it). | This does NOT mean the photo is fake or made by AI. | Unprotected, cropped or screenshotted photos; unpublished records |
| 5 | Orange, alert icon | Mark found – content doesn't match | This photo carries {name}'s mark, but it looks different from what they protected. | It does not prove who made this version, and it does not mean "fake". | Copied mark, heavy edit, or a different photo carrying the mark |

{name} is always followed by "name chosen by the creator · email confirmed" and the creator code. A hidden creator shows as "A PixelProof creator (name hidden)".

### Canonical record message

The phone signs, and the server and every receiver verify, the UTF-8 bytes of these eight lines joined by `\n`, with no trailing newline. `wm_version` is added to the PRD's seven lines, so the server cannot change it unnoticed.

```
PXP1-REC
<photo_id: 16 lowercase hex>
<image_sha256: 64 lowercase hex>
<phash_alg>:<phash_hex>          ("-" when absent)
<width>x<height>
<wm_version>
<signed_at: YYYY-MM-DDThh:mm:ssZ>
<key_id>
```

The first line is a domain separator: `PXP1-REG` is used for registration and `PXP1-REQ` for requests, so a signature can never be reused for another purpose. `packages/proto` builds all three, and `spec/vectors/` pins them for both Jest and pytest.

### Fingerprints, proof file and "What changed?"

- **File hash:** SHA-256 over the exact shared bytes, so state 1 applies only to identical copies. This replaces FR-09's "canonical pixels"; record it in the change log.
- **dHash:** 64 bits, from a 9×8 grayscale thumbnail, tagged `dhash64`. It is shown only under "Technical details", as "x of 64 bits differ", and never as a percentage match.
- **Proof file** `*.proof.json`: the record fields plus the base64 public key and signature. It lives under Advanced.
- **What changed? (v1):** the size (record against received), the estimated JPEG quality (from the quantisation tables), any format change, and whether metadata is present. Always add: "This version can't show where small edits are."

## 10. Server and database

The server does five things: it runs OTP, registers public keys, stores signed records, serves records by Photo ID, and enforces limits and integrity. It has no image endpoint, no outbound network calls and no admin HTTP API. Operators use a local CLI.

```
server/
  app/main.py config.py deps.py errors.py
  app/api/      otp.py creators.py keys.py records.py meta.py dev_mail.py
  app/core/     canonical.py sigreq.py otp.py limits.py logging.py ids.py
  app/db/       conn.py queries.py
  migrations/   0001_init.sql 0002_....sql   (applied in order; PRAGMA user_version)
  admin/        pxp_admin.py
  tests/        unit/ api/ abuse/ vectors/
```

### Core entities (STRICT tables; times are UTC Unix seconds as INTEGER)

| Table | Column | Type | Rules |
| --- | --- | --- | --- |
| creators | `creator_id` | TEXT PK | Random UUID v4; never returned by the public endpoints |
|  | `email_hash` | BLOB(32) UNIQUE, nullable | HMAC-SHA256(lower-cased address, `EMAIL_PEPPER`); set to NULL on delete |
|  | `email_hint` | TEXT (printable ASCII, ≤ 80) | `k***@iiitd.ac.in`, Profile screen only |
|  | `creator_code` | TEXT UNIQUE | 6 characters from a Crockford base32 hash of the first public key, for example `KM7F2A`; shown to receivers; stays the same when the key is replaced |
|  | `display_mode` | TEXT CHECK IN ('named', 'hidden') | Default `hidden`. "Real name" and "pseudonym" in the UI both map to `named`, because the server cannot tell them apart |
|  | `display_name` | TEXT | 1 to 40 characters, Unicode NFC, no control characters; required when `named` |
|  | `status` | TEXT CHECK IN ('active', 'deleted') |  |
|  | `created_at`, `updated_at` | INTEGER |  |
| keys | `key_id` | TEXT PK | `KEY_` + 12 random base32 characters |
|  | `creator_id` | TEXT FK |  |
|  | `alg` | TEXT CHECK IN ('ed25519', 'p256') | `p256` is reserved |
|  | `public_key` | BLOB UNIQUE | CHECK length = 32 for ed25519 |
|  | `status` | TEXT CHECK IN ('active', 'revoked') | Partial unique index: one active key per creator |
|  | `created_at`, `revoked_at`, `revoke_reason` | INTEGER, INTEGER, TEXT | Reasons: `replaced`, `lost`, `compromised`, `deleted` |
| records | `photo_id` | TEXT PK | 16 lowercase hex characters |
|  | `creator_id`, `key_id` | TEXT FK | The key must belong to the creator and be active at insert |
|  | `image_sha256` | BLOB(32) UNIQUE |  |
|  | `phash_alg`, `phash` | TEXT, BLOB | `dhash64` |
|  | `width`, `height` | INTEGER | CHECK 1 to 20,000 |
|  | `wm_version` | INTEGER | Signed (section 9) |
|  | `signed_at`, `received_at` | INTEGER | `received_at` anchors key validity |
|  | `signature` | BLOB(64) | Verified at insert |
|  | `status` | TEXT CHECK IN ('active', 'unpublished') |  |

Records are append-only. A trigger rejects any UPDATE except `status` going from active to unpublished, and rejects every DELETE. An index on `(creator_id, received_at DESC)` serves sync after recovery.

### Operational entities

| Table | Purpose | Key columns and rules |
| --- | --- | --- |
| `otp_challenges` | One row per code sent | `otp_id`, `email_hash`, `email_hint`, `purpose` (register or recovery), `code_mac`, `expires_at`, `attempts`, `send_count`, `last_sent_at`, `consumed_at`, `ip_hash`; purged after 24 h |
| `email_locks` | Lock after 5 failures | `email_hash` PK, `locked_until` |
| `onboarding_tokens` | Proof that OTP succeeded | `token_hash` PK, `otp_id`, `email_hash`, `email_hint`, `purpose`, `expires_at`, `consumed_at`; single use, 15 min |
| `request_nonces` | Replay protection | PK (`key_id`, `nonce`), `seen_at`; purged after 10 min |
| `audit_log` | Security events | `ts`, `event`, `creator_id`, `ip_hash`, `request_id`, `detail`; no personal data; triggers block UPDATE and DELETE; 90 days |
| `mock_mail` | Demo inbox | Written only when `MOCK_MAIL=1`; purged hourly |

### Storage rules

- **Never stored:** images, private keys, location, email addresses (except the demo `mock_mail` table) and plain OTP codes, which Photo IDs anyone looked up, and raw IPs (only a salted hash, with the salt rotated daily).
- **Stored and public by design:** the dHash. It is a coarse 64-bit visual fingerprint returned with each record. Mention this in the privacy notice.
- **SQLite settings:** `foreign_keys=ON`, `journal_mode=WAL`, `synchronous=FULL`, `busy_timeout=5000`. File mode 600, owned by the service user, on an encrypted disk.
- **Migrations:** plain SQL files applied in order at deploy time by `pxp-admin migrate`, never at app start. Each file is tested against a copy of the demo database.
- **Backups:** nightly `sqlite3 .backup` with `PRAGMA integrity_check`, 7 copies kept, and one restore rehearsal before the demo.
- **Secrets:** `OTP_HMAC_KEY`, `EMAIL_PEPPER` and `IP_HASH_SALT`, each at least 32 bytes, plus `SMTP_PASSWORD` (an app password for a mailbox used only for this), in a root-owned env file (mode 600). Back up `EMAIL_PEPPER` separately: if it is lost, address lookups break.

### Operator CLI (`pxp-admin`, run over SSH)

| Command | Does |
| --- | --- |
| `migrate`, `backup`, `restore --check` | Schema and backup tasks |
| `stats` | Counts of creators, keys and records; recent rate-limit and audit spikes |
| `revoke-key KEY_… --reason compromised` | Revokes a key (writes an audit entry) |
| `unpublish PHOTO_ID --reason` | Takedown of an abusive record |
| `mail-tail` | Shows mock email codes on the VM console (`MOCK_MAIL=1` only) |

## 11. API specification (v1)

The API has 14 JSON endpoints under `/v1`, at three trust levels: public, onboarding token, and device-signed. None of them accepts an image.

**Conventions:** `Content-Type: application/json`; body ≤ 16 KB; unknown fields rejected. Hashes and IDs are lowercase hex; keys and signatures are standard base64; times are ISO-8601 UTC with `Z`. Every response carries `X-Request-Id` and `Cache-Control: no-store`. Errors use one RFC 9457-style shape: `{type, title, status, code, detail, request_id}`.

| Method and path | Auth | Purpose | Success |
| --- | --- | --- | --- |
| `POST /v1/otp/request` | Public | Send a 6-digit code; same response for new and known numbers | 202 |
| `POST /v1/otp/verify` | Public | Check the code; return an onboarding token with purpose `register` or `recovery` | 200 |
| `POST /v1/creators` | Token (register) | Create the creator and first key, with proof of possession | 201 |
| `POST /v1/keys/replace` | Token (recovery) or signed | Register a new key and revoke all active keys | 201 |
| `GET /v1/creators/me` | Signed | Profile, creator code, key status, record count | 200 |
| `PATCH /v1/creators/me` | Signed | Display mode and name | 200 |
| `DELETE /v1/creators/me` | Signed | Unpublish all records, revoke keys, clear phone hash and name | 204 |
| `POST /v1/records` | Signed | Store a signed record; idempotent (identical payload returns 200) | 201 |
| `GET /v1/records?cursor=&limit=` | Signed | Own records, used for sync after recovery | 200 |
| `GET /v1/records/{photo_id}` | Public | Record + key + creator display info | 200 |
| `DELETE /v1/records/{photo_id}` | Signed | Unpublish own record | 204 |
| `GET /v1/keys/{key_id}` | Public | Public key, status, `revoked_at`, creator display info (for proof files) | 200 |
| `GET /v1/time` | Public | Server time, so the phone can correct its clock | 200 |
| `GET /v1/health` | Public | Liveness + database check; no version details | 200 |

`GET /dev/mail` exists only when `MOCK_MAIL=1`. Caddy limits it to loopback, and the process refuses to start when `MOCK_MAIL=1` is combined with `ENV=production`, or when production has no SMTP settings.

### Key bodies

`POST /v1/creators` (header `Authorization: Bearer <onboarding_token>`):

```json
{ "alg": "ed25519", "public_key": "11qYAYKx...URo=", "pop_signature": "c2ln...",
  "display_mode": "named", "display_name": "Kabir Mehta" }
→ 201 { "key_id": "KEY_8F2K9Q1ZP3TA", "creator_code": "KM7F2A" }
```

`POST /v1/records` (signed; the creator and key come from `X-PX-Key-Id`):

```json
{ "photo_id": "9f3a1c20b7d84e55", "image_sha256": "3b1c...e9", "phash_alg": "dhash64",
  "phash": "a5f0c3d1e2b49687", "width": 1600, "height": 1200, "wm_version": 1,
  "signed_at": "2026-10-18T10:42:07Z", "signature": "5dQm...Aw==" }
→ 201 { "photo_id": "9f3a1c20b7d84e55", "received_at": "2026-10-18T10:42:08Z" }
```

The server rebuilds the canonical message, verifies the signature with the caller's active key, and inserts the record in one transaction. It also rejects a `signed_at` more than 10 minutes away from server time.

`GET /v1/records/{photo_id}` returns the record fields, `received_at`, `key {key_id, alg, public_key, status, revoked_at}` and `creator {display_mode, display_name, creator_code}`. It never returns the email address or `creator_id`.

### Error codes

| Code | HTTP | When |
| --- | --- | --- |
| `validation_error` | 422 | Schema violation, unknown field, bad length |
| `otp_invalid` | 400 | Wrong, expired or already-used code (one code for all three) |
| `otp_locked` | 429 | 5 failures on the address; 15-minute lock |
| `mail_unavailable` | 503 | The mail outbox is full; that code is void, ask again |
| `invalid_token` | 401 | Onboarding token missing, expired, used, or for the wrong purpose |
| `invalid_signature` | 401 | Request, proof-of-possession or record signature fails |
| `stale_timestamp`, `replayed_nonce` | 401 | Outside ±120 s, or nonce already seen |
| `unknown_key` | 401 | `X-PX-Key-Id` not registered |
| `key_revoked` | 403 | Key revoked or account deleted |
| `photo_exists`, `hash_exists` | 409 | Duplicate Photo ID (the app re-draws the ID and re-embeds) or duplicate file hash |
| `already_protected` | 409 | dHash within τ of another creator's record (Should) |
| `not_found` | 404 | Unknown, unpublished or someone else's record (identical body for all) |
| `payload_too_large`, `unsupported_media_type` | 413, 415 | Body over 16 KB, or not JSON |
| `rate_limited` | 429 | Any limit in section 13; includes `Retry-After` |

## 12. OTP, request signing and recovery

An email address in `ALLOWED_EMAIL_DOMAINS` decides who may onboard. From then on, the device key proves every request. There are no passwords, sessions or JWTs.

### Onboarding

1. The app sends the address to `POST /otp/request`. The server checks it is plain ASCII, lower-cases it, and requires exactly one allowed domain (no subdomains, `+tags`, quoted or dotted-edge local parts), computes the HMAC with the pepper, checks the limits and the lock, and creates a challenge with a code from `secrets.randbelow(10**6)` (zero-padded). It stores only `HMAC(OTP_HMAC_KEY, otp_id || code)` and a hint. After the challenge is committed, a bounded in-memory outbox mails the code over SMTP (STARTTLS with a verified certificate, IPv4), so SMTP never holds the database lock and the response time does not reveal whether the address has an account. With `MOCK_MAIL=1` the code goes to `mock_mail` instead.
2. The user types the code, and `POST /otp/verify` compares the HMACs with `hmac.compare_digest`. A wrong code adds one attempt, and the fifth failure for an address locks it for 15 minutes.
3. On success, the challenge is consumed and the server returns an onboarding token: 32 random bytes, stored as SHA-256, valid 15 minutes, single use, and bound to the address and purpose.
4. The app checks for a screen lock, creates the key (section 7), and calls `POST /creators` with the token and a proof of possession over `PXP1-REG\n<token_sha256_hex>\n<public_key_b64>`. Creator and key are created in one transaction.
5. If the address already belongs to a creator, the purpose is `recovery`, and the token works only on `POST /keys/replace`.

| OTP rule | Value |
| --- | --- |
| Code | 6 digits from a CSPRNG |
| Storage | HMAC only; the code is never logged |
| Lifetime | 10 minutes, single use |
| Attempts | 5 per address, then a 15-minute lock |
| Resend | At least 30 s apart; at most 3 per hour per address; 200 per hour and 400 per day in total |
| Anti-enumeration | Same response and timing for new and known addresses; one error code for wrong, expired and used codes |
| Demo inbox | `MOCK_MAIL=1` only: `pxp-admin mail-tail` on the VM console; never reachable from the LAN |

### Device-signed requests

Every non-public call carries `X-PX-Key-Id`, `X-PX-Timestamp` (Unix seconds), `X-PX-Nonce` (16 random bytes, base64url) and `X-PX-Signature` over:

```
PXP1-REQ
<METHOD>
<path>
<query: sorted key=value pairs joined by &, or empty>
<timestamp>
<nonce>
<sha256 hex of the raw body, or of the empty string>
```

The server checks these in order and stops at the first failure: headers present and within size limits, key exists, timestamp within ±120 s, signature valid, nonce unused (the INSERT is the check, and it runs after the signature check so unsigned noise cannot fill the table), key active, and the resource belongs to the caller. Someone else's resource returns `not_found`.

**Clock handling:** the app calls `GET /v1/time` once per session and signs with the corrected time. Users are never asked to fix their clock. If the phone's clock is more than 10 minutes off, Profile shows a small note.

### Lost phone and key replacement

1. The user confirms their email address by OTP on the new phone and gets a recovery token.
2. The app creates a new key and calls `POST /keys/replace`. Every active key is revoked with `revoked_at` set to server time, and the new key is registered. The creator code stays the same.
3. Records received before `revoked_at` stay valid, and the old key can no longer insert records.
4. The app offers "Restore my list", which calls the signed `GET /v1/records` to rebuild "My protected photos" (the photos themselves are not restored).

A voluntary replacement from Profile uses the same endpoint, signed by the old key. A stolen key can insert records until it is revoked. Later versions will mark records received after a reported compromise time.

### Other concerns

| Concern | Handling |
| --- | --- |
| Flaky network | Retry only GET requests and the idempotent `POST /records` |
| Provenance squatting | Detect a mark before protecting; unique `image_sha256`; dHash near-duplicate check (Should); state 5 |
| Lookup privacy | 64-bit random IDs, rate limits on misses, no Photo IDs in any log |
| Account deletion | Unpublish all records, revoke keys, clear the phone hash and name; the audit log keeps the event only |
| Address change | Treated as a new account on the new address; the old address is not linked |
| Versioning | `/v1` prefix; `wm_version` and `alg` allow upgrades without breaking old records |

## 13. Security, rate limiting and vulnerability checks

The server is hardened in two ways. First, its attack surface stays small: no images, no outbound calls and no admin HTTP API. Second, it limits, validates and scans what remains. The checks come in two tiers. Must checks gate the demo (G4); Should checks run if time allows and are reported either way.

### Threat model (STRIDE)

| Threat | Example | Control |
| --- | --- | --- |
| Spoofing | OTP brute force, forged records, replayed requests | OTP rules, signatures per key, timestamp + nonce, rate limits |
| Tampering | Editing a record or someone else's data | Append-only triggers, signatures re-checked on receivers' phones, object-level ownership checks |
| Repudiation | "I never registered that photo" | Signed records, audit log with request IDs |
| Information disclosure | Email addresses, lookup history, verbose errors | Peppered hashes, no `creator_id` or email in responses, `--no-access-log`, log redaction, identical 404s, no stack traces |
| Denial of service | OTP floods, Photo ID scraping, large or slow bodies | Rate limits, 16 KB body cap, Caddy timeouts, nonce purge |
| Elevation of privilege | Mock mail left on, debug docs, mass assignment | Startup guard, docs off outside dev and test, `extra="forbid"`, no admin API |
| Directory compromise | Attacker registers a key under a famous name | Hardened VM, audit log, creator code, honest copy (section 4); impersonation stays a known limit |
| Client compromise | Rooted phone, repackaged APK | Section 7 limits; signed APK with published checksum |

### Rate limits

| Endpoint | Keyed by | Limit | On exceed |
| --- | --- | --- | --- |
| `POST /otp/request` | Number hash | 3 per hour, 30 s apart | 429 + `Retry-After` |
| `POST /otp/request` | IP / global | 10 per hour / 200 per hour | 429; global limit writes an audit alert |
| `POST /otp/verify` | Number / IP | 5 failures, then 15-minute lock / 20 per 10 minutes | `otp_locked` / 429 |
| `POST /creators`, `POST /keys/replace` | IP | 5 per hour | 429 |
| `POST /records` | Key | 60 per minute, 500 per day | 429 |
| `GET /records/{id}` | IP | 60 per minute, burst 20; 20 misses in a minute gives a 5-minute block | 429 |
| `GET /keys/{id}` | IP | 60 per minute | 429 |
| Other signed endpoints | Key | 120 per minute | 429 |
| Everything | IP | 300 per minute | 429 |

The client IP is taken from `X-Forwarded-For` only when the request comes from Caddy (`--forwarded-allow-ips=127.0.0.1`). Classroom demos put many phones behind one Wi-Fi address, so `RATE_LIMIT_PROFILE=demo` multiplies the IP limits by 5. It never relaxes the per-address OTP limits.

### Hardening checklist

**Application**

- [ ] Pydantic strict models, `extra="forbid"`, a maximum length on every string, regex on IDs and hashes
- [ ] Parameterised SQL only; a CI grep fails on f-strings in `execute(`
- [ ] `/docs`, `/redoc` and `/openapi.json` off unless `ENV` is `development` or `test`
- [ ] `TrustedHostMiddleware` with the VM hostname or IP; no CORS
- [ ] One error shape, no stack traces, request ID in every response
- [ ] `hmac.compare_digest` for codes and tokens
- [ ] Log filter drops email addresses, phone numbers, codes, tokens, signatures, Photo IDs and `Authorization`; Uvicorn `--no-access-log`
- [ ] Startup self-check: secrets present and ≥ 32 bytes, `MOCK_MAIL`/SMTP guard, allowed email domains, pragmas applied, schema version matches

**Host**

- [ ] Uvicorn on 127.0.0.1; Caddy is the only listener; firewall allows 443 and key-only SSH
- [ ] systemd: `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `ReadWritePaths` limited to the data folder, empty `CapabilityBoundingSet`
- [ ] Caddy: 32 KB body cap, 10 s header and body timeouts, HSTS, `nosniff`, no `Server` header, no access log on `/v1/records/*`
- [ ] Wheels installed with `--require-hashes --no-index`

**App**

- [ ] `allowBackup=false`, `debuggable=false`, R8 on in release
- [ ] Only the base URL in `EXPO_PUBLIC_*`; no secrets in the bundle
- [ ] Network security config trusts the project CA only; no cleartext in release
- [ ] `console.log` removed from release builds; the seed and tokens are never logged

### Scans and abuse tests

The VM is offline and scanners need vulnerability databases, so scans run on a connected laptop or in CI against the pinned lockfiles that ship.

| Check | Tool | Tier | Pass |
| --- | --- | --- | --- |
| Python dependency CVEs | `pip-audit` | Must | No high or critical |
| JS dependency CVEs | `npm audit --omit=dev` or `osv-scanner` | Must | No high or critical |
| Python static analysis | `bandit`, ruff | Must | No high |
| Secrets in git | `gitleaks` (pre-commit + CI) | Must | Zero |
| Abuse tests (below) | pytest | Must | All pass |
| TS/Python rule packs | `semgrep` | Should | No high |
| API fuzzing | `schemathesis` | Should | No 5xx, no schema violations |
| Dynamic scan | OWASP ZAP baseline against staging | Should | No unresolved medium or higher |
| TLS | `testssl.sh` | Should | No weak protocols or ciphers |
| APK | MobSF static scan | Should | Backups off, no cleartext, no secrets |

**Abuse tests (pytest):** six wrong codes lock the address, and the correct code is refused until the lock ends. A replayed signed request returns `replayed_nonce`. One changed body byte gives `invalid_signature`, and a timestamp shifted by 200 s gives `stale_timestamp`. A missing or foreign proof of possession is rejected, and so is a token used for the wrong purpose. Reading, listing or unpublishing someone else's record returns `not_found`. A duplicate Photo ID or hash returns 409. 100 random lookups hit 429, and every 404 body is identical. Oversized, wrong-type or unknown-field bodies return 413, 415 and 422. SQL and script metacharacters are stored harmlessly. `MOCK_MAIL=1` with `ENV=production` refuses to start. No Photo ID appears in any log line after a check.

## 14. Testing and acceptance gates

Testing has five layers: watermark, crypto interop, server, app, and people. Each layer has a pass condition, and four gates decide when work may move on.

### Watermark harness

There is one DSP implementation (`wm-core`). Node runs it, Python attacks its output, and pytest judges the result.

1. **Corpus.** At least 200 photos: the team's own 12 MP phone shots (portraits, night, text-heavy, smooth sky, rotated portraits, Display P3) plus licensed public sets such as Kodak-24 and DIV2K. Split it 50/50 into tuning and held-out sets, and tune on the tuning set only.
2. **Embed.** The Node runner uses CanvasKit for decoding and encoding, so the codec matches the phone. It records PSNR, SSIM (whole image and the mark's own cost), the rung used and the number of rounds.
3. **Attack.** Pillow and NumPy generate the attacks below.
4. **Detect.** Node writes JSON per file: ID found, rung, raw bit-error rate, CRC result, and whether the ID was wrong.
5. **Judge.** pytest aggregates the results per attack and fails below the gate thresholds. It keeps CSV and HTML reports as evidence.

| Attack | Parameters | Treatment |
| --- | --- | --- |
| JPEG re-save | Quality 90, 80, 70, 60, 50 | Gated down to 70 |
| Resize | Long edge 2048, 1600, 1280, 1024; scale 0.75 and 0.5 | Gated down to 1280 |
| WhatsApp-like (SD) | Long edge 1600 + JPEG at the quality measured in the field test | **Gated (G2)** |
| WhatsApp HD-like | Long edge 4096 + measured quality | Reported |
| Instagram-like | Width 1080 + JPEG about 75 | Reported |
| Double compression | Two WhatsApp-like passes | Reported |
| Format change | PNG; WebP at 80 | Reported |
| Noise, blur, brightness and contrast | σ 2/5/10; blur 0.5/1.0; ±10% | Reported |
| Screenshot simulation | Fit to a 1080×2400 screen, PNG | Reported (expected to fail) |
| Crop, rotate, flip | 5% and 10%; 1° and 5°; flip | Reported (expected to fail) |

**Field test (real WhatsApp ground truth).** Send 20 protected photos between two phones as Photo (SD), as HD, and as Document. Save what arrives, then measure its size and quality tables. Set the WhatsApp-like parameters from these files, not from assumptions, and do this early in stage S3.

**False positives.** Run `detect()` on at least 5,000 unmarked images from a licensed public set, without committing the set. Pass means zero CRC passes and zero wrong IDs.

**On-phone parity.** A hidden self-test screen in the development build runs 5 golden images through Skia on two phone models and compares the plane, codeword and soft values with the vectors. Fifty files must give the same detection result in Node and on the phone in at least 99% of cases.

### Crypto and protocol vectors

`spec/vectors/` holds the RFC 8032 test seed, the `REG`, `REQ` and `REC` messages with their signatures, SHA-256 values, dHash values for small reference images, and the DCT and DWT outputs for a fixed 512×512 plane checked against SciPy and PyWavelets. Jest and pytest both load these files, and CI fails if either side disagrees.

### Server tests

Server tests cover the OTP lifecycle, single-use and purpose-bound tokens, mandatory proof of possession, every signed-request failure, rate limits with a fake clock (including the miss block), the database triggers, unique constraints and the one-active-key index, idempotent `POST /records` and the 409 cases, the abuse list in section 13, and 85% coverage on `app/core/`.

### App tests

Jest covers the payload, whitening, CRC, soft voting, the rung ladder, the canonical builders, `decide.ts` (one row per branch of section 9), and snapshots of the five `ResultCard` variants. Maestro (Should) runs onboarding, protect, share and checks of fixture photos that must reach states 1, 2, 4 and 5 on the real APK.

### People

- **A/B wording test** (stage S2, static screens, about 60 participants online): the Study 2 comprehension items on v2 copy, including the two state 2 headlines.
- **Moderated think-aloud** (stage S6, 12 to 15 participants, the real APK and provided test photos): task success, SUS, the upload-belief items, and the observed share task.
- **Ethics:** new consent forms, no personal photos (participants use a provided photo set), and test accounts with numbers on the mock inbox only.

### Acceptance gates

| Gate | Criteria | Evidence | When |
| --- | --- | --- | --- |
| G1 | TA agrees that scheme A matches the paper, and that adding QIM candidate B is acceptable; DCT scaling and T range reconciled | Written sign-off | End of S1 |
| G2 | Winning scheme: ≥ 90% Photo ID recovery after the WhatsApp-like attack (held-out set); 0 false detections in ≥ 5,000; 0 wrong IDs; PSNR ≥ 40 dB and SSIM ≥ 0.98 | Harness report | End of S3, re-run in S6 |
| G3 | ≥ 85% correct per state, ≤ 5% fake/AI misreadings, ≥ 75% all correct, ≤ 10% upload beliefs | A/B results (S2), think-aloud (S6) | S2, confirmed in S6 |
| G4 | Every Must item in section 13 passes; no open high or critical finding | Scan reports + abuse run | End of S6 |

## 15. Phase-wise implementation plan

The build runs in eight stages, S0 to S7, across four workstreams, from 19 October to the final demo week starting 11 November. Stages overlap on purpose. The riskiest unknowns (phones reaching the VM, Skia pixel access, mark survival on WhatsApp) are settled first, and every stage ends with something that runs.

Dates follow the Phase 1 roadmap: weeks counted from 7 October, with build in weeks 1 to 3, evaluation in weeks 4 and 5, and delivery in week 6. Today is week 2, so the build spills a few days into week 4. Confirm the final demo date with the TA (decision D6).

**Workstreams (5 people):** WM, watermark and harness (2 people) · APP, Expo app and UX copy (2 people, one shared with RES) · SRV, server, deployment and security (1 person) · RES, A/B test, think-aloud and report (shared, led by the APP person who is not full-time).

### S0 · Foundations and spikes (19 to 21 Oct)

*Goal: prove the four things that could force a redesign, before writing features.*

- [ ] Monorepo, lockfiles, CI (lint, typecheck, pytest, Jest, gitleaks, pip-audit, npm audit), branch rules
- [ ] **Network spike:** VM bridged to a hotspot, Caddy `tls internal` with an IP SAN, CA bundled in a dev APK, `GET /v1/health` succeeding from two physical phones
- [ ] **Skia spike:** pick a 12 MP JPEG, read RGBA, build the 512² plane, encode JPEG 92, measure time and memory on a low-end phone; confirm EXIF orientation handling
- [ ] **Picker spike:** SHA-256 of bytes from the document picker and the image picker against the original; see what EXIF (GPS, model) survives each
- [ ] **Key spike:** `SecureStore` with `requireAuthentication` on a biometric phone and a PIN-only phone; zero-fill after signing
- [ ] Pin the Expo SDK and dependencies; decide on worklets (only if a frame drops over 200 ms)

*Exit:* a dev APK on two phones reaches the VM over HTTPS, reads pixels and signs with a protected key. Spike notes are logged in the repo. **Any spike failure triggers decision D1 or D2 immediately.**

### S1 · Contracts and cores (20 to 24 Oct)

*Goal: freeze the interfaces both sides depend on, and get scheme A working in Node.*

- [ ] `packages/proto`: `REG`/`REQ`/`REC` builders, types, RFC 8032 vectors in `spec/vectors/`
- [ ] `wm-core`: orthonormal FFT-DCT, db4 periodization DWT, payload + whitening + CRC-32, seeded permutation, scheme A embed and detect, dHash, JPEG DQT reader; checked against SciPy and PyWavelets vectors
- [ ] Server skeleton: config and startup guard, SQL migration 0001 (all tables, triggers, indexes), error shape, `/health`, `/time`, the OTP endpoints with the mock inbox, `POST /creators`
- [ ] Draft `copy.ts` for all five states and the system sheets (input to S2)
- [ ] Send the TA a one-page G1 pack: scheme A as built, the DCT-scaling note, the plan for scheme B

*Exit:* a Node script embeds and detects scheme A on 10 photos with no attack; pytest and Jest pass the same vectors; OTP and registration work with curl. **G1 requested.**

### S2 · Onboarding, app shell and wording test (22 to 28 Oct)

*Goal: a real user can install the APK and get an account, while the wording is tested in parallel.*

- [ ] Expo Router shell, theme tokens, `ResultCard`, accessibility labels
- [ ] Screens 1.1 to 1.6 and 4.1 (read-only), API wrapper with clock offset and request signing
- [ ] Server: signed-request middleware, nonce table, `GET/PATCH /creators/me`, the rate limits from section 13
- [ ] **A/B wording test** on static v2 screens (about 60 participants): states 1 to 5, both state 2 headlines, the Welcome scope line, the device-boundary picture
- [ ] Put the A/B winners into `copy.ts`

*Exit:* fresh install → OTP → key → display name → Home on two phones; A/B results analysed. **G3 first read.**

### S3 · Watermark robustness and scheme choice (22 Oct to 1 Nov)

*Goal: a mark that survives WhatsApp, with numbers to prove it.*

- [ ] **Field test first** (by 24 Oct): 20 photos through real WhatsApp as SD, HD and Document; measure sizes and quality tables
- [ ] Python attack generator; Node runner on CanvasKit; pytest judge with CSV and HTML reports
- [ ] Calibrate scheme A's T ladder and F on the tuning set
- [ ] Implement scheme B (QIM on Y) and calibrate the Δ ladder
- [ ] Clean-image run of ≥ 5,000 images; wrong-ID count
- [ ] Choose the scheme (section 8 rule), freeze `wm_version = 1`, and set the dHash τ

*Exit:* **G2 passed on the held-out set** for the chosen scheme, or the fallback in section 16 (R1) is invoked.

### S4 · Protect flow end to end (25 to 30 Oct)

*Goal: a creator protects a photo on the phone and the directory holds a valid record.*

- [ ] Screens 2.1 to 2.4: screenshot heuristic, existing-mark check, metadata found and toggle, progress steps tied to real pipeline stages
- [ ] On-phone embed with the two-way verify loop, "Photo is hard to protect" sheet, "Seal without hidden mark" (Should)
- [ ] SHA-256, dHash, `REC` signature after one biometric prompt; `POST /records` with idempotent retry and a re-draw on 409
- [ ] Share, Save to gallery, proof file export (Should), local "My protected photos"
- [ ] Hidden self-test screen for on-phone parity

*Exit:* 10 photos protected on a mid-range phone in ≤ 10 s each; records verify server-side; parity vectors match on two phone models.

### S5 · Check flow and results (28 Oct to 3 Nov)

*Goal: any phone reaches the right verdict for every state.*

- [ ] Screens 3.1 to 3.5: byte-exact picker, share-in (Should), progress steps, "Can't reach the directory" sheet, saved-record mode
- [ ] `decide.ts` per section 9 with a table-driven Jest suite; on-phone signature verification
- [ ] "Why this result?" checklist and technical toggle; "What changed?" (size, quality estimate, format, metadata)
- [ ] Proof file import and state 3 (Should); shareable text result (Should)
- [ ] Profile actions: unpublish, replace key, delete account, recovery and "Restore my list"

*Exit:* fixture photos reach states 1, 2, 4 and 5 (and 3 if built) on both phones; check ≤ 5 s on mid-range. **Feature freeze on 3 Nov.**

### S6 · Hardening and evaluation (3 to 11 Nov)

*Goal: evidence for every gate.*

- [ ] Security Must tier: scans, the abuse test suite, the hardening checklist, systemd and Caddy config on the real VM
- [ ] Security Should tier as time allows: semgrep, schemathesis, ZAP, testssl.sh, MobSF
- [ ] Re-run the full attack suite on the release build's codec; timing on low-end and mid-range phones
- [ ] **Moderated think-aloud** (12 to 15 participants) with SUS, the upload-belief items and an observed share task
- [ ] Backup and restore rehearsal; clean-VM install from the wheel folder

*Exit:* **G2 re-confirmed, G3 confirmed, G4 passed.**

### S7 · Refine and deliver (11 to 17 Nov)

*Goal: ship what was proven, and report it honestly.*

- [ ] Fix the top think-aloud issues (copy first, code second)
- [ ] Final signed APK + checksum on the VM; release notes
- [ ] Final report: requirement change log (section 16), the A/B and think-aloud results against the v1 baselines, the scheme A vs B comparison, known limits
- [ ] Live demo script on the offline VM with a fallback video; hand over code, data and consent records

*Exit:* demo delivered; all artefacts handed over.

&#91;embedded content: Build timeline · stages S0 to S7 and gates\]

S3 runs alongside S1 to S5 because mark robustness is the biggest risk. Everything after the 3 Nov freeze is evidence-gathering and fixes, not new features.

## 16. Decisions, risks and change log

Eight decisions are needed before or during S0 and S1. Two of them, D1 and D3, can change the architecture.

### Decisions needed

| ID | Decision | Owner | Recommendation | Needed by |
| --- | --- | --- | --- | --- |
| D1 | How do phones reach the course VM (bridged laptop VM + hotspot, campus LAN, other)? | Team + TA | Bridged VM on a team laptop with its own hotspot; IP-based TLS certificate | 21 Oct (S0) |
| D2 | Is a sideloaded Android APK acceptable under the "offline VM" constraint, with iOS out of scope? | TA | Yes; the VM hosts the registry and the APK download | 21 Oct |
| D3 | G1: does scheme A match the paper (channel, bands, T range, DCT scaling), and may we add QIM-on-Y as a candidate? | TA | Approve both; the report compares them | 24 Oct (S1) |
| D4 | Receiver-facing name label: "Name chosen by the creator · email confirmed" + creator code (was "phone confirmed" until 16 Nov) | Team | Adopt; test the wording in the A/B test | 22 Oct |
| D5 | Protect cap of 4096 px on the long edge (larger photos are downscaled) | Team | Adopt; Ready screen says so | 25 Oct |
| D6 | Final demo and report dates; whether build may run to 3 Nov | TA | Confirm | 21 Oct |
| D7 | Output JPEG quality (92) against the PSNR target | WM | Decide from S3 data | 1 Nov |
| D8 | Poster claims (n = 56/50, "Content: Authentic", crop survival, "certificates") | Team | Correct them in the final deck | S7 |

### Risks

| ID | Risk | Impact | Mitigation and fallback |
| --- | --- | --- | --- |
| R1 | Neither scheme reaches 90% after WhatsApp | G2 fails | Field test first; scheme B; add Reed-Solomon; stronger rung with the quality floor relaxed to PSNR 38 dB if the TA agrees; proof-file fallback; report the numbers honestly |
| R2 | Phones cannot reach the VM, or reject its certificate | No demo | S0 network spike; IP SAN; demo hotspot; cleartext limited to the VM IP in dev builds only |
| R3 | Skia pixel access is slow or unstable in Expo | No on-phone watermarking | S0 spike; fallback to `expo-image-manipulator` + `jpeg-js` at 512 px for detect, and a small native module for full-size work |
| R4 | DSP too slow or memory-heavy on low-end phones | Protect over 10 s | FFT-DCT, staged work, 4096 px cap, a low-end phone in every test round |
| R5 | Result wording still misread | Core usable-security failure | A/B test in S2 (not after the build), "does NOT mean" lines, copy table swappable without code |
| R6 | State 2 shown for a locally edited photo | Over-trust | Honest state 2 copy; dHash τ set tightly; tile fingerprints later |
| R7 | Directory impersonation (name squatting) | False attribution | Honest name label, creator code, operator takedown via `pxp-admin` |
| R8 | Key not hardware-bound | Theft on a rooted phone | Disclosed; `alg` field ready for P-256 |
| R9 | Email OTP takeover (mailbox compromise) or the sending mailbox suspended for spam | Account hijack; no new sign-ups | Limits now (per address, per IP, 400/day total, one allowed domain); cooling-off later; old photos stay valid |
| R10 | Missing wheels on the offline VM | Install fails | Hash-pinned wheel folder, rehearsed on a clean VM in S6 |
| R11 | Schedule: the build runs past week 3 | Less evaluation time | Cut line from section 2; A/B test decoupled from the build; feature freeze on 3 Nov |

### Requirement change log (for the final report's traceability)

| Phase 1 item | Change | Reason |
| --- | --- | --- |
| Architecture (B5) | Watermarking moves from the API server to the phone | Makes "processed on this phone" true (D4, NFR-P1) |
| FR-04 | "Verified creator" becomes "name chosen by the creator · email confirmed" + creator code | Only the email address is verified |
| FR-09 | SHA-256 of canonical pixels becomes SHA-256 of the exact file bytes | Decoders differ across devices; state 1 only holds for identical bytes anyway |
| FR-15 (state 5) | Should → Must | Otherwise copied marks can show "From {name}" |
| FR-16 (tamper map) | Should → Later | Needs tile fingerprints; v1 says it cannot locate edits |
| D7 (location preview) | Shows what is actually present; no city name | Android redacts GPS; geocoding needs internet |
| D15 (robust mark) | Built as candidate scheme B beside baseline A; tiling and resync later | Data decides; G1 fidelity kept |
| B3 threshold T | Per-image T becomes a fixed ladder tried at detection | The receiver cannot know T before reading the ID |
| NFR-R3 | "On the VM" becomes "on the phone" | Pixel work moved to the phone |
| Welcome badge | "Works offline" becomes "No internet needed" | Checking needs the local network |
| Roadmap | A/B wording test moves from Phase 3 into the build (S2) | Wording must be final before the build ends |

### Sources

- Phase 1 report: *PixelProof – Phase 1: User studies to evolve requirements, design and workflows*, 6 Oct 2026 (Study 1 N = 54; Study 2 N = 45)
- *PixelProof – Product Requirements Document (v1 Build)*, 18 Oct 2026
- Project review poster (Group 16); Google Forms summaries and response exports for both studies
- Al-maweri et al., "A hybrid digital image watermarking algorithm based on DCT-DWT and auto-thresholding", *Security and Communication Networks* ([publisher page](https://onlinelibrary.wiley.com/doi/epdf/10.1002/sec.1371); the full text was not accessible to us)
