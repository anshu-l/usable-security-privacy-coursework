# PixelProof app (`app/`)

Expo SDK 58 (React Native 0.88, Hermes), TypeScript strict, Expo Router
(routes in `src/app/`), development build with `expo-dev-client`. Android only.
Spec: `docs/PRD.md` sections 4–12 and `spec/CONTRACTS.md`.

The app imports the shared packages as TypeScript source (no root workspace):

| Import | Points to | Wired in |
| --- | --- | --- |
| `@pixelproof/proto` | `../packages/proto/src/index.ts` | `tsconfig.json` paths, `metro.config.js`, `jest.config.js` |
| `@pixelproof/wm-core` | `../packages/wm-core/src/index.ts` | same |

## Layout

```
src/app/                 Expo Router screens (PRD 6 table) + dev/selftest
src/copy.ts              every user-facing string (A/B variants included)
src/config.ts            τ, aspect tolerance, S0 flags (picker, Skia EXIF), state-2 headline variant
src/verify/decide.ts     PRD 9 decision order (pure)
src/check/pipeline.ts    decode → detect → lookup → decide
src/protect/pipeline.ts  existing-mark check, protect(), fingerprints, one unlock, POST /records
src/image/skiaCodec.ts   wm-core Codec on Skia (sRGB surface, EXIF, 4096 cap, JPEG)
src/crypto/              key custody (SecureStore + LocalAuthentication), Ed25519, request signing
src/api/                 fetch wrapper (timeout, signing, clock offset, retries) + typed endpoints
src/db/local.ts          expo-sqlite: My protected photos, cached records, profile meta
src/ui/                  theme tokens, ResultCard, Button, badges, sheets, device-boundary picture
plugins/withNetworkSecurity.js   network_security_config.xml + bundled CA
certs/pixelproof_ca.crt          PLACEHOLDER CA (replace, see below)
```

## Run in development

```bash
cd app
npm install
npm test               # Jest (jest-expo)
npm run typecheck      # tsc --noEmit
npm run lint           # expo lint
npx expo-doctor
```

The dev client is a native build (Skia, SecureStore and biometrics are native),
so Expo Go is not enough. Build the development APK once
(`eas build -p android --profile development`), install it, then:

```bash
EXPO_PUBLIC_API_BASE_URL=https://<VM IP> npx expo start --dev-client
```

The development profile allows cleartext in `base-config` only so the dev
client can reach Metro over HTTP; the VM domain is always HTTPS-only.

## Build the demo APK

Set the VM address in `eas.json` (all three profiles): `PXP_VM_HOST` (IP or
host name, used by the network-security plugin) and `EXPO_PUBLIC_API_BASE_URL`
(e.g. `https://192.168.43.10`). Use an IP address, not a `.local` name (PRD 6).

```bash
npx eas-cli@latest build -p android --profile preview          # cloud
npx eas-cli@latest build -p android --profile preview --local  # on this laptop (needs JDK 17 + Android SDK)
```

`preview` and `development` produce APKs, `production` an app bundle. Sign with
the release keystore and back it up in two places (PRD 6). Copy the APK and its
`.sha256` to `/var/www/download/` on the VM.

Release hardening (checked with `APP_VARIANT=preview npx expo prebuild`):
`allowBackup=false`, `usesCleartextTraffic=false`, network security config
trusting only the project CA for the VM host, R8 minify + resource shrinking,
location/audio/video permissions removed.

## Replace the CA certificate and VM host

`certs/pixelproof_ca.crt` is a throw-away placeholder. Before any build that
talks to the VM:

1. On the VM, copy Caddy's internal root:
   `sudo cat /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt`
   (path per `deploy/` runbook) into `app/certs/pixelproof_ca.crt` (PEM).
2. Make sure the Caddy certificate has an IP SAN for the VM address.
3. Set `PXP_VM_HOST`, `EXPO_PUBLIC_API_BASE_URL` and `EXPO_PUBLIC_EMAIL_DOMAIN`
   (sign-up domain shown in hints, default `iiitd.ac.in`; the server's
   `ALLOWED_EMAIL_DOMAINS` decides) in `eas.json`.
4. Rebuild the APK (the CA is compiled into `res/raw/pixelproof_ca`).

## Tunables (S0/S3 results go here)

`src/config.ts`: `DHASH_TAU` (τ, default 11), `ASPECT_TOLERANCE` (2%),
`IMAGE_PICKER_PRESERVES_BYTES` (protect uses the document picker until the
picker spike proves the image picker keeps bytes), `SKIA_APPLIES_EXIF_ORIENTATION`
(5–8 are auto-detected from the JPEG frame size either way),
`STATE2_HEADLINE_VARIANT` (A/B winner). Copy changes go in `src/copy.ts` only.

## Known gaps

* Share-in from WhatsApp (`expo-share-intent`, Should): v8.0.1 declares
  `expo@^57` and SDK 58 is used here. TODO: add it once a SDK 58-compatible
  release exists (plugin + a `check/choose` handler that reads the shared URI
  byte-exact).
* "Remove location and device info" is shown locked on: the re-encoded copy
  never carries metadata in v1, so there is nothing to keep.
* Voluntary key replacement asks for two unlocks on a biometric phone (read the
  old key, write the new one), because Android requires auth for every write of
  an auth-bound Keystore entry. Every other signed action is one unlock.
  This is deliberate and shown in the Replace key confirmation text (expo-secure-store
  `AuthenticationHelper` authenticates the cipher for each `setItemAsync` with
  `requireAuthentication`; the new key cannot be written without a prompt).
* Name validation uses `\p{C}`/`\p{M}` Unicode property escapes (mirrors the server); confirm on a device that Hermes accepts them (typing a ZWJ name must show the calm message, not crash).
* `wm_version` in a record means record/mark format version; seal-only records keep 1.
* `assets/selftest/*.jpg` (140 KB) ship in every bundle; the self-test screen
  itself redirects away unless `__DEV__`.

## Two-phone smoke test (before every user session)

Phone A = creator (mid-range), phone B = receiver (low-end). Both on the VM's
Wi-Fi. Codes arrive by email (or, with `MOCK_MAIL=1`, on the VM console:
`pxp-admin mail-tail`).

Install and onboarding
- [ ] Download the APK from the VM on both phones, compare the `.sha256`, install.
- [ ] A: Welcome shows two equal cards, the scope line and "No internet needed · photos stay on this phone"; logo does nothing when tapped.
- [ ] A: phone with no screen lock → "Set a screen lock first" sheet (no key created). Set a lock, "I've set one".
- [ ] A: enter an `@iiitd.ac.in` email → code arrives in the inbox (check spam) → enter it; resend is disabled for 30 s. A `@gmail.com` address is refused before any code is sent.
- [ ] A: "You're set up" shows the device-boundary picture; exactly one fingerprint/PIN prompt.
- [ ] A: choose "Your name", type a name, Save → one prompt → Home. Profile shows name, creator code, key status.
- [ ] A: kill and reopen the app → Home opens with no prompt and no network call.

Protect
- [ ] A: Protect → choose a 12 MP camera JPEG → Ready shows what was found (no city names) → Protect.
- [ ] Progress shows real steps and "On this phone · not uploaded"; one prompt before sealing; done in ≤ 10 s.
- [ ] A: Share (as document to B) and Save to gallery both work; Advanced → Export proof file.
- [ ] A: protect a screenshot → screenshot warning shown, protection still allowed.
- [ ] A: protect a < 512 px image → "Photo is hard to protect".
- [ ] A: press Home during the fingerprint prompt / sealing → "Signing key unavailable", nothing sent.

Check (on B, no account needed)
- [ ] File sent as document → State 1 "Verified original" (green), name + "Name chosen by the creator · email confirmed" + creator code.
- [ ] Same photo sent through WhatsApp as a photo → State 2 (amber) "From … – file changed"; "What changed?" shows size, quality, format.
- [ ] Screenshot or crop of it → State 4 (grey) with "This does NOT mean the photo is fake or made by AI."
- [ ] A photo carrying A's mark but a different scene (harness fixture) → State 5 (orange).
- [ ] Seal-only photo + its proof file → State 3 (teal).
- [ ] Turn Wi-Fi off and check an already-checked photo → result with "Using a saved record"; a new photo → "Can't reach the creator directory" sheet, never State 4.
- [ ] "Why this result?" checklist; Technical details shows "x of 64 bits differ", never a percentage.
- [ ] Android font size at largest + display size large: every screen scrolls, nothing clipped; TalkBack reads every control.

Profile
- [ ] A: Unpublish a photo → B's check of it becomes State 4.
- [ ] A: Replace key → old photos still check as State 1/2; creator code unchanged.
- [ ] Install on a third phone, onboard with A's email → recovery → "Restore my list" rebuilds the list.
- [ ] A: Delete account → back to Welcome; B's checks of A's photos → State 4.
- [ ] Dev build only: Profile → Developer self-test → embed/encode/decode/detect timings, match=true, orientation fixture decodes 1024×768.

## Device test checklist (cannot be settled without a phone)

Native behaviour that was verified only by reading library source (RN Skia 2.14.0, expo-secure-store 58.0.2, expo-local-authentication 58.0.2):

- [ ] Dev self-test: decode, embed, JPEG encode, detect all succeed with the CPU raster surface; note timings of a 12 MP and a 50 MP photo, and that the app survives the 50 MP one (memory).
- [ ] Orientation fixture (`orient6.jpg`) decodes 1024×768 and `manual=` matches what the log says; check a real camera photo taken in portrait.
- [ ] HEIC, PNG, WebP picked via the document picker: opens, or shows "could not be opened as a photo" (never crashes). Zero-byte file likewise.
- [ ] Display P3 photo (Pixel/Samsung "vivid"): protect, then check the protected copy as a document gives State 1; check the WhatsApp copy gives State 2.
- [ ] Biometric phone: protect shows exactly one prompt; Replace key shows two; Profile refresh one.
- [ ] Add a fingerprint in Settings after onboarding, then protect: expect "Signing key unavailable" with "Recover with my number", no crash; recovery works and old photos still check.
- [ ] Weak-biometrics-only phone (2D face unlock) and PIN-only phone: key is created in app-lock mode, Profile says "Key protected by app lock".
- [ ] Press Home or lock the screen during the fingerprint prompt and during sealing: "Signing key unavailable", nothing sent; retry works.
- [ ] Double-tap Protect this photo, Confirm (Delete account / Replace key), Continue on setup, Verify code: only one action and one prompt.
- [ ] Android back during Protecting does nothing until the run ends; back from Protected goes Home; Home on a result screen returns to the existing Home.
- [ ] Kill the network after "Sending the record": sheet "Can't reach the creator directory", Try again resends the same record (check `pxp-admin stats`: one record, no extra Photo ID).
- [ ] Airplane mode: check an already-seen photo shows "Using a saved record"; a new marked photo shows the unreachable sheet; a proof file for a different photo shows State 4 with the note even offline.
- [ ] Release APK: `adb shell dumpsys package org.pixelproof.app` shows no SYSTEM_ALERT_WINDOW/VIBRATE/location; `adb backup` yields nothing; HTTPS to the VM IP works with the project CA and plain HTTP fails; Profile has no self-test button.
- [ ] Largest font and display size: every screen scrolls and nothing is clipped; TalkBack reads each control.
