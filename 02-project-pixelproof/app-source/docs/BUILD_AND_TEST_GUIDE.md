# Build and test guide: from this repo to two phones

Goal: PixelProof running on two Android phones against your own registry, then
the checks that settle what could not be tested on a laptop.

Time: about 2 hours the first time (the cloud build is most of the wait).
You need: two Android phones (a mid-range one and, ideally, a low-end one), a
free Expo account, a laptop on the same Wi-Fi, and 20 minutes of WhatsApp.

Commands marked **[verified]** were run in this repo. Commands marked
**[not verified]** are standard tool usage that I could not run here; if one
fails, read the error before retrying, and expect small path differences.

---

## Step 0. Pick where the registry runs

| Option | Use when | Effort |
| --- | --- | --- |
| **A. Your laptop** (recommended first) | Class demo, quick smoke test | Low |
| **B. Linux VM** | Final demo that matches the PRD | High, follow `deploy/RUNBOOK.md` |
| **C. Linux VM with Docker** (what the demo VM runs) | Final demo; same `pxp.sh` as the laptop | Medium, follow `deploy/docker/README.md` |

Everything below is written for A. For B, do RUNBOOK sections 1 to 8 instead of
Steps 1 to 3, then continue at Step 4 with the VM IP. For C, `deploy/docker/README.md`
covers the VM and building its APK (`APK_CA=… pxp.sh apk <VM IP>`) on the laptop.
Codes are sent by email now (`@iiitd.ac.in` addresses), not SMS.

Important for both: phones and registry must be on the same network, and the
address must be an **IP address** (not a `.local` name). Find your laptop IP:

```sh
ipconfig getifaddr en0      # Wi-Fi on a Mac; try en1 if empty
```

Write it down as `HOST` (example `192.168.1.23`). If your router isolates
clients ("AP isolation", common on campus Wi-Fi), phones cannot reach the
laptop: use your phone's hotspot for the laptop and the other phone instead.

---

## Step 1. Start the registry [verified, laptop path]

```sh
cd pixelproof/server
.venv/bin/pxp-admin --db /tmp/pxp-demo.db migrate
ENV=demo MOCK_MAIL=1 RATE_LIMIT_PROFILE=demo DB_PATH=/tmp/pxp-demo.db \
ALLOWED_HOSTS=<HOST>,127.0.0.1 ALLOWED_EMAIL_DOMAINS=iiitd.ac.in \
OTP_HMAC_KEY=$(openssl rand -hex 32) EMAIL_PEPPER=$(openssl rand -hex 32) IP_HASH_SALT=$(openssl rand -hex 32) \
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --no-access-log --no-server-header
```

Leave it running. Check: `curl http://127.0.0.1:8000/v1/health` returns `{"status":"ok"}`.

The EMAIL_PEPPER is random each start, so restarting the registry forgets which
addresses were seen. For repeat sessions, save the three values in a file and
reuse them. Keep `/tmp/pxp-demo.db` (or move it somewhere permanent) too.

In a second terminal, show the mock email codes (you will need them in Step 6):

```sh
cd pixelproof/server && .venv/bin/pxp-admin --db /tmp/pxp-demo.db mail-tail -f
```

With Docker instead: `deploy/docker/pxp.sh up` and `deploy/docker/pxp.sh mail`.
To send real email, run `deploy/docker/pxp.sh smtp` (asks for the sending Gmail
address and its app password; see deploy/RUNBOOK.md section 4b) and `pxp.sh up`.

## Step 2. Put HTTPS in front of it (Caddy) [not verified on macOS]

The phone app only talks HTTPS to the registry and trusts only your own
certificate authority (CA), so this step is required.

```sh
brew install caddy
cd pixelproof/deploy
PXP_HOST=<HOST> caddy run --config Caddyfile
```

Caddy creates its own root CA on first start. The Caddyfile writes `/download/`
from `/srv/pixelproof/download`, which does not exist on a laptop; ignore the
warning, you will share the APK another way (Step 5).

Check from the laptop. `<HOST>` must be reachable, so this also tests the Wi-Fi:

```sh
# the root CA on macOS is normally here:
CA="$HOME/Library/Application Support/Caddy/pki/authorities/local/root.crt"
ls "$CA"
curl --cacert "$CA" https://<HOST>/v1/health          # {"status":"ok"}
openssl x509 -in "$CA" -noout -subject -fingerprint -sha256   # note the fingerprint
```

If `ls` fails, run `find ~/Library ~/.local -name root.crt -path '*caddy*' 2>/dev/null`.

## Step 3. Give the app your CA and address

```sh
cp "$CA" pixelproof/app/certs/pixelproof_ca.crt
```

Edit `pixelproof/app/eas.json`: replace `192.168.43.10` with `<HOST>` in
**both** `PXP_VM_HOST` and `EXPO_PUBLIC_API_BASE_URL` (`https://<HOST>`) for the
`preview` profile (do all three profiles to be safe).

Never commit the CA's private key. Only `root.crt` is public; you copied only that.

## Step 4. Final laptop check before building [verified]

```sh
cd pixelproof/app && npm install && npm test && npm run typecheck
APP_VARIANT=preview npx expo prebuild --platform android --no-install   # checks the plugin accepts your CA
```

Prebuild generates an `android/` folder; delete it afterwards
(`rm -rf android`) unless you plan a local build.

## Step 5. Build the APK [not verified here]

**Cloud build (easiest, no Android tools):**

```sh
cd pixelproof/app
npx eas-cli@latest login
npx eas-cli@latest build:configure          # only if it asks; keep eas.json as is
npx eas-cli@latest build -p android --profile preview
```

The first build asks to create a project and an Android keystore: say yes and
let EAS manage it. It takes 10 to 20 minutes and ends with a download URL and QR
code. Open that URL on each phone (or download on the laptop and send it).
Then on the phone: allow "install unknown apps" for the browser, install.

A local build needs JDK 17 and the Android SDK; use the cloud build unless you
already have those.

If the build fails, the log has a "Run gradlew" section near the bottom; send me
the last 40 lines and I will fix it.

## Step 6. First launch on phone A (creator)

1. Phone on the same Wi-Fi. Open the app.
2. Welcome: choose "I want to protect my photos".
3. The phone needs a screen lock. Set one if prompted.
4. Enter an `@iiitd.ac.in` email address. The code arrives by email (check spam),
   or in the `mail-tail` terminal with `MOCK_MAIL=1`. Enter it.
5. One fingerprint/PIN prompt, then choose "Your name" and save.

If it says it cannot reach the creator directory: on the phone's browser open
`https://<HOST>/v1/health`. A certificate warning in the browser is normal
(the browser does not trust your CA); a timeout means Wi-Fi isolation or a
firewall. On the Mac, allow incoming connections for Caddy when macOS asks.
If the browser loads the page but the app fails, the CA or address in Step 3
is wrong: rebuild.

## Step 7. Smoke tests (about 30 minutes)

Use the full checklist in `app/README.md` (sections "Two-phone smoke test" and
"Device test checklist"). If you have little time, do these eight. Write down
pass/fail and anything odd.

| # | Do | Expect |
| --- | --- | --- |
| 1 | A: Protect a 12 MP camera photo | Done in about 10 s or less; one fingerprint prompt |
| 2 | A: Time it, and note whether the phone froze or the app crashed | Note seconds |
| 3 | A: Share the protected photo to B **as a document** (Telegram "File", Gmail attachment, USB) | |
| 4 | B: Check it (no account needed) | Green "Verified original", name, creator code |
| 5 | A: Share it again **as a normal WhatsApp photo**; B: save it and check | Amber "file changed", not an error |
| 6 | B: Take a screenshot of the photo and check | Grey "no protection found" with "This does NOT mean… fake" |
| 7 | B: Turn off Wi-Fi, check a photo you already checked | "Using a saved record" |
| 8 | B: Turn off Wi-Fi, check a new protected photo | "Can't reach the creator directory", never grey |

Portrait test (catches a known risk): protect a portrait-orientation camera
photo, share as document, check on B. It must be green and the preview upright.

Where to look when something fails:

- Registry log: the terminal from Step 1 (no Photo IDs are logged).
- Counts: `.venv/bin/pxp-admin --db /tmp/pxp-demo.db stats`
- App log: `adb logcat | grep -i pixelproof` (needs `adb`, optional).

## Step 8. Real WhatsApp field test (about 45 minutes)

This replaces the placeholder numbers in the watermark calibration.

1. On A, protect 20 different photos: ~7 outdoor/bright, ~7 indoor/dark, ~3
   with lots of text or flat colour (posters, whiteboards), ~3 portrait. Use
   camera originals, not downloads.
2. Send each from A to B through WhatsApp in three ways: standard (normal
   photo), HD (the "HD" button), and as a Document.
3. On B, save every received copy to the gallery and check it in the app.
4. Fill in this table (a spreadsheet is fine):

| photo | type | standard: state | HD: state | document: state |
| --- | --- | --- | --- | --- |

Expected: Document gives state 1 every time; standard and HD give state 2
(amber). Anything grey (state 4) on standard or HD is a watermark miss. Anything
orange (state 5) is a serious bug: stop and report it with the photo.

Also open "Technical details" for the amber ones and note "x of 64 bits differ".

Bring the table to me. Include the phone model and Android version. I will
re-tune the watermark strength and the dHash threshold from it. Send also, from
B, the received WhatsApp files as they arrive (Document send of the received
copy is fine), so I can re-run the harness on real data.

## Step 9. Wording and usability study (2 to 3 hours with people)

- Recruit 6 to 8 people who are not on the team.
- Task script (think-aloud): "Here is a photo someone sent you. Find out whether
  it is the original." Ask them to say what each screen means, in their own words.
- After each result screen, ask: "Is this photo fake?" and "Who made it?" Count
  correct answers. Goal from the PRD: 85% answer correctly.
- Test the state-2 headline wording both ways (`STATE2_HEADLINE_VARIANT` in
  `app/src/config.ts`; two APKs, or two sessions with a changed setting).
- Record: where they hesitate, any word they misread, anyone who treats grey as
  "fake". Bring the notes; wording changes go in `app/src/copy.ts` only.

## Step 10. Sign-offs to collect

- TA: approve the watermark method (shipped scheme B, differing from the
  paper's B3 diagram; see `harness/REPORT.md`).
- Your group: answer D1 to D8 in `docs/PRD.md` section 16.
  One needs your explicit OK: after a creator replaces their key, proof files
  signed under the old key stop giving state 3.

## Done criteria

- Both phones onboarded, steps 1 to 8 of Step 7 pass, field table filled in.
- No state 5 on any real photo, no crash during Step 7.
- Server `stats` shows records created equal to photos protected.

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Registry refuses to start | secret shorter than 32 bytes or missing | use the `openssl rand -hex 32` values from Step 1 |
| 421/403 from registry | `<HOST>` not in `ALLOWED_HOSTS` | restart with the right IP |
| App cannot reach directory, browser can | wrong CA/IP baked in | redo Step 3, rebuild |
| Neither can reach | Wi-Fi isolation or macOS firewall | use a phone hotspot; allow Caddy in System Settings |
| "Too many attempts" | rate limits | `RATE_LIMIT_PROFILE=demo` is already on; wait or restart with a fresh db |
| Code never arrives | `MOCK_MAIL=1`, spam folder, or SMTP failing | with mock mail read it from `mail-tail`; otherwise check spam, then the registry log for `mail delivery failed: auth` (wrong app password) or `connection` (outbound 587 blocked) |
| Fingerprint prompt then "Signing key unavailable" | a fingerprint was added/changed after setup | use "Recover with my email" |
| Cannot install APK | unknown sources off | enable for the browser/file app |
| Laptop IP changed (new Wi-Fi) | DHCP | repeat Steps 1 to 3 and rebuild: the IP is compiled in. Prefer a fixed IP or hotspot for demo day |
