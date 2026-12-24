# Decisions log

Every notable technical decision, newest at the bottom of each milestone. Format: **date · decision** → why → alternatives considered.
Deviations from `SPEC.md` are marked **[DEVIATION]**.

---

## M0: Setup (2026-09-30)

### D-001 · Node 24 LTS, pinned
- **Decision:** `.nvmrc` = `24`; `engines.node` = `>=24.15.0 <25.0.0`; `engine-strict=true`.
- **Why:** Node 24 is the current LTS. The developer Mac had Homebrew Node **25.9**, an odd-numbered, non-LTS release that reached end-of-life in June 2026. vitest 5 and jsdom 30 officially exclude Node 25 (`^22 || ^24 || >=26`), so installing on it fails under `engine-strict`. 24.15 is the minimum jsdom 30 accepts.
- **Alternatives:** allow any Node ≥ 22 (weakens reproducibility); keep Node 25 by turning off `engine-strict` (forbidden by the SPEC).

### D-002 · TypeScript 6.0.3, not 7.x **[DEVIATION: not the "latest" version]**
- **Why:** TypeScript 7 is the new native (Go) compiler. typescript-eslint 8.71 supports only TypeScript `<6.1.0`, and type-aware lint rules are part of our security controls.
- **Revisit:** when typescript-eslint supports TypeScript 7.

### D-003 · Own bounded metadata parser instead of `exifr`
- **Decision:** `exifr` stays on the allowed list but is **not installed**. `src/engine/metadata.ts` (M2) will be our own parser.
- **Why:** we only need a handful of fields (EXIF Make/Model/Software, XMP DigitalSourceType, PNG text keys, C2PA/JUMBF markers). A small parser that we own lets us put hard caps on every length, loop and time budget, and lets us fuzz exactly the code that runs. `exifr` is a large general-purpose parser with many code paths an attacker could probe.
- **Alternatives:** `exifr` with a wrapper (larger attack surface, harder to bound).

### D-004 · One source of truth for the CSP; dev relaxations only in `vite serve`
- **Decision:** `config/securityHeaders.ts` defines the policy. The HTML `<meta>` tags, `public/_headers` and `vite preview` headers must equal it (`tests/security/csp.test.ts`). A Vite plugin with `apply: 'serve'` swaps in a relaxed policy (`ws://localhost`, inline styles, no Trusted Types) **only** for `npm run dev`, because Vite's hot-reload client needs those. It throws if a page lacks the exact production tag.
- **Why:** three hand-copied policies would drift. Builds and `vite preview` never see the dev policy.
- **Note:** a `<meta>` CSP does **not** apply inside Web Workers. Workers are only covered by the HTTP header, so the header-serving host (or `vite preview`) matters for the detector worker. See SECURITY.md.

### D-005 · `browsing-topics=()` replaces `interest-cohort=()` **[DEVIATION]**
- **Why:** FLoC (`interest-cohort`) was withdrawn. Chrome logs "Unrecognized feature: 'interest-cohort'" as a console **error**, which would pollute the "zero console errors" checks. `browsing-topics` is its successor and does what the SPEC intended.

### D-006 · Wording test: reviewed exceptions + lab dataset labels
- **Decision:** the banned-word test (C12) allows exactly two sentences, pinned by exact text: the SPEC's own NO_SIGNS subtext ("…doesn't prove the image is **real**…") and footer ("Nothing was **uploaded**"). Editing either sentence fails the test until it is reviewed again. The researcher-only `lab` section may use "real"/"fake" as dataset label names (the `real/` folder, "real photos wrongly flagged"). Every other banned word still applies there.
- **Why:** the SPEC's required wording itself uses banned words in negations; the lab must name the `real/` label.
- **Upcoming:** M6 will need "uploaded to a server" as a *wrong answer option* in the "Where did your image go?" question; it will be added as a reviewed exception.

### D-007 · ESLint: no inline disables; APIs allowed per file
- **Decision:** `noInlineConfig: true`, so `// eslint-disable` comments do nothing. Exceptions are made only as per-file overrides in `eslint.config.js`, each lifting one ban:
  - `setAttribute` → only `src/shared/el.ts` (the allowlist)
  - `fetch` → only `src/engine/worker/modelLoader.ts`
  - `localStorage` → only `src/shared/prefs.ts`
  - `indexedDB` → only `src/shared/db.ts`
  - `console` → only `src/shared/log.ts`
  - `onnxruntime-web` import → only `src/engine/worker/`
- **Why:** makes privacy promises P1/P2 checkable by reading one file; a red team (or a teammate) can't quietly bypass a ban.
- **Alternatives:** inline disables with review (easy to miss in a large diff).

### D-008 · No `@eslint/js`; core rules listed by hand
- **Why:** `@eslint/js` (ESLint's "recommended" preset) is a separate package and is not on the allowed list. typescript-eslint's `strictTypeChecked` covers most of it; the important core rules are enabled explicitly in `eslint.config.js`.

### D-009 · npm pre/post hooks don't run under `ignore-scripts`
- **Why it matters:** `ignore-scripts=true` also skips *our own* `pre*`/`post*` scripts. Any build step (e.g. copying onnxruntime files to `public/ort/` in M1) is therefore chained explicitly inside the script (`a && b`), never as a hook. `scripts/check-deps.mjs` fails if install-time hooks appear in `package.json`.

### D-010 · Supply-chain gate checks the lockfile
- **Decision:** `scripts/check-deps.mjs` also fails if any lockfile entry is resolved from outside `https://registry.npmjs.org/`, lacks a `sha512` integrity hash, or has an install script that hasn't been reviewed.
- **Why:** a tampered lockfile (pointing a package at a Git URL or another registry) is a classic supply-chain attack that `npm audit` does not catch.

### D-010a · Reviewed install scripts (none are run)
- **protobufjs 7.6.6** (dependency of onnxruntime-web): `postinstall` only prints a warning about version-range style. Not needed.
- **fsevents 2.3.3** (optional dependency of vite, macOS file watching): flagged because it ships `binding.gyp`. The prebuilt `fsevents.node` is included, so no build is needed.
- With `ignore-scripts=true`, neither runs. `check-deps.mjs` fails if any *other* package with an install script appears.

### D-011 · Dependencies and their purpose (C11)
| Package | Kind | Purpose |
|---|---|---|
| onnxruntime-web 1.30.0 | runtime | Runs the ONNX detector models in WebAssembly inside a Worker |
| fflate 0.8.3 | runtime | Zip export in the lab (M5) |
| vite 8.3.1 | dev | Dev server and production bundler |
| typescript 6.0.3 | dev | Type checking (see D-002) |
| vitest 5.0.3 | dev | Test runner |
| jsdom 30.1.1 | dev | Browser-like DOM for tests |
| eslint 10.11.0 | dev | Linting including security bans |
| typescript-eslint 8.71.0 | dev | TypeScript rules for ESLint |
| eslint-plugin-security 4.1.0 | dev | Unsafe-regex / bidi-character / non-literal-regexp rules |
| @vitest/coverage-v8 5.0.3 | dev | Coverage thresholds (combine.ts 100 %) |

### D-012 · Existing files relocated
- `prompt.txt` → `SPEC.md` (identical content).
- The Phase 1 brainstorm `README.md` → `docs/PHASE1_BRAINSTORM.md` (unchanged), because the SPEC requires `README.md` to be the beginner setup guide.
- `course work /` (lecture PDFs) is git-ignored: course material, not ours to publish.

### D-013 · Tests read HTML and `_headers` via Vite `?raw` imports
- **Why:** avoids needing `@types/node` (not on the allowed list) in the app type-check. Node-only scripts are plain `.mjs` files.

### D-014 · Study-export fingerprint limits (C8) **[SPEC correction]**
- **Issue:** the SPEC says tampering after export "is detectable by recomputing the hash". A SHA-256 stored *inside the same file* doesn't achieve that: whoever edits the data can recompute and replace the hash.
- **Planned (M6):** the export screen shows the fingerprint so the researcher can write it down somewhere separate (lab notebook, team chat). Only a fingerprint kept apart from the file detects later edits. Documented as a limitation in SECURITY.md.

### D-015 · Sample study pack: 9 trials + 1 practice **[DEVIATION, approved 2026-09-30]**
- **Issue:** "8 trials, 3 per display variant" is impossible with 3 variants (3 × 3 = 9).
- **Decision:** 9 main trials (3 per variant, 2 of them deliberately wrong: one false alarm, one miss) + 1 practice trial. The project owner delegated this choice.

### D-016 · Automated headless-Chrome check (`npm run browser-check`)
- **Decision:** `scripts/browser-check.mjs` starts the installed Chrome headless with a throwaway profile. It opens each page of a running `npm run preview` and fails on any console error, CSP or Trusted Types violation (in the page **and in every worker**), or request to another origin. On the lab page it runs the runtime self-test; with `--full` it also loads the models and runs the parity and timing tests.
- **Why:** repeatable evidence for the SPEC's "zero CSP violations" and "zero external requests" criteria, with no new npm dependency (it uses Node's built-in WebSocket and Chrome's DevTools protocol). Safari still needs the manual check.

---

## M1: Models (2026-10-01)

### D-017 · onnxruntime-web "external wasm" build, served from `/ort/`
- **Decision:** Vite resolves `onnxruntime-web/wasm` with the `onnxruntime-web-use-extern-wasm` condition. `scripts/copy-ort.mjs` copies `ort-wasm-simd-threaded.{mjs,wasm}` (~14 MB) into `public/ort/` before `dev` and `build`, and records their SHA-256 in `public/ort/manifest.json`. The worker sets `env.wasm.wasmPaths` to those same-origin URLs.
- **Why:** with the default "bundle" build, onnxruntime's helper threads would re-load *our* worker script as a thread. The external build keeps the threads on onnxruntime's own file. It also never fetches from a CDN.

### D-018 · Trusted Types for workers: `detector-worker` and `ort-policy` **[CSP exception, narrow]**
- **Found by testing:** the CSP header also enforces Trusted Types *inside* workers. onnxruntime starts each thread with `new Worker(new URL(import.meta.url))`, which the browser blocked ("requires 'TrustedScriptURL'").
- **Decision:**
  - `detector-worker` (page): `src/engine/detectorClient.ts` creates the detector worker through this policy. It accepts exactly one URL, our bundled worker script. Added to the CSP `trusted-types` list.
  - `ort-policy` (worker; name already reserved by the SPEC): `src/engine/worker/ortWorkerPolicy.ts` wraps the worker's global `Worker` constructor so every URL goes through this policy. It accepts exactly `/ort/ort-wasm-simd-threaded.mjs` on our origin and throws for anything else.
  - **No `default` policy** (a test forbids it).
- **Also:** `worker-src` narrowed from `'self' blob:` to `'self'`: headless Chrome showed that no blob: worker is ever created.
- **Verified:** Chrome runs the detector worker plus 3 onnxruntime threads with zero violations (`npm run browser-check`).
- **Alternative rejected:** single-threaded only (slower; the 10 s budget matters), or a permissive default policy (forbidden).

### D-019 · Colab export uses `torch.onnx.export` directly, not `optimum` **[DEVIATION]**
- **Why:** the newest `optimum-onnx` (0.1.0, Dec 2025) requires `transformers < 4.58` and the old `optimum 2.1`, and it doesn't list SigLIP image-classification export. A 10-line wrapper (`pixel_values → logits`) with the legacy TorchScript exporter (`dynamo=False`, opset 17) is simpler, easier to check and works for both models. The acceptance tests (PyTorch vs ONNX ≤ 0.02, int8 rule) are unchanged.
- **Pinned in the notebook:** torch 2.8.0 (CPU), transformers 4.57.1, huggingface-hub 0.36.0, onnx 1.20.1, onnxruntime 1.30.0 (same as the web runtime), pillow 11.3.0. Model commits: ateeqq `60e82406…`, smogy `fb9aadb8…`.
- **int8:** dynamic quantisation of MatMul/Gemm weights only (int8 convolutions are poorly supported in onnxruntime-web).
- **Preprocessing reference:** `AutoImageProcessor(use_fast=False)`, i.e. the Pillow path that the browser code reproduces.

### D-020 · Preprocessing described in `models.json` (bundled), not fetched at runtime
- The notebook translates each `preprocessor_config.json` into an `input` block in `models.json` (size, filter, crop, rescale, mean/std). It is validated strictly at load time (`src/engine/config.ts`). `config.json` and `preprocessor_config.json` are still shipped next to each model for reference, but the app never reads them, which keeps SPEC C6 (config bundled, not fetched).
- Supported: exact or shortest-edge resize (+ centre crop), bilinear or bicubic. Anything else fails loudly.

### D-021 · Pillow's resize ported exactly
- `src/engine/preprocess.ts` reproduces Pillow's `Image.resize` for 8-bit RGB: two passes (horizontal, then vertical), filter support widened when shrinking (antialiasing), 22-bit fixed-point weights, rounding to 8 bits after each pass. Browser canvas scaling is never used for model input.
- **Known, accepted differences:** browsers decode JPEGs slightly differently from Pillow, and they apply EXIF rotation while Pillow does not. That's why the parity tolerance is 0.05. The Colab fixtures are PNGs without EXIF, so they test the maths exactly.

### D-022 · Built-in runtime self-test model
- `public/selftest/selftest.onnx` (260 bytes, hand-encoded by `scripts/make-selftest-model.mjs`; hash pinned in `src/engine/selftest.ts`): mean of each channel × fixed weights. Diagnostics uses it to tell "the runtime is broken" apart from "a model file is broken", and it's how the Trusted Types issue (D-018) was found before any real model existed.

### D-023 · Worker requests carry model IDs only
- The worker looks up file paths, hashes and preprocessing in its own bundled config. A message can't point it at another file or hash. Files must be same-origin paths under `/models/<id>/` or `/selftest/`; downloads use `mode: 'same-origin'`, `redirect: 'error'`, are streamed into a buffer of exactly the expected size (a longer file is aborted), and are hashed before a session is created.

### D-024 · Coverage: worker entry excluded from unit coverage
- `src/engine/worker/detector.worker.ts` runs onnxruntime-web, which works only in a real browser. It is covered by `npm run browser-check` (self-test; parity with `--full`) instead. Everything it calls (protocol, loader, preprocessing, config, thread policy) is unit-tested.

---

## M2: Intake, metadata, quality (2026-10-01)

### D-025 · Own bounded format readers (`src/engine/formats/`)
- One small reader per format: `jpeg.ts` (segments up to SOS, SOF size, DQT tables), `png.ts` (chunks, IHDR), `webp.ts` (RIFF chunks, VP8/VP8L/VP8X size), `tiff.ts` (EXIF: Make, Model, Software, ImageDescription, Artist, UserComment), `xmp.ts` (bounded pattern scan), all built on `bytes.ts` (every read bounds-checked; `ParseError` on overrun).
- Caps: 4,096 JPEG segments, 65,536 fill bytes, 100,000 PNG chunks, 10,000 WebP chunks, 512 EXIF entries per directory, one hop into the Exif directory, no IFD chains, no recursion, 256 KB of XMP text, 64 KB of any text value. Metadata also has a 200 ms time budget.
- **Not done, on purpose:** PNG compressed text (zTXt, compressed iTXt) is never decompressed (decompression-bomb risk); the keyword alone is enough. XMP is never parsed as XML (no DOMParser, no entity expansion).

### D-026 · JPEG quality estimated by best-matching libjpeg table
- For each quality 1–100, rebuild the table libjpeg would write (standard Annex K luminance table, scaled, rounded, clamped 1–255, in zigzag file order) and pick the quality with the smallest total difference from the file's table 0.
- **Why not the simpler "sum ratio" method:** tested and found to be off by 5 at quality 10, where libjpeg clamps values at 255. The best-match method recovers libjpeg qualities exactly (tests: 5–99) and gives an "equivalent quality" for other encoders. Flag: estimate < 60.

### D-027 · Screenshot heuristic: explicit screen list
- `quality.ts` lists common iPhone, Android, iPad, Mac and PC screen sizes. A match (either orientation) without camera EXIF, or a PNG with exactly one of those aspect ratios, is flagged as "likely a screenshot". Extend the list as new devices appear. It's a heuristic: it lowers reliability, it never decides a verdict.

### D-028 · Intake details
- **Hierarchical JPEGs** (more than one frame header before the image data) are refused as "damaged": the size is ambiguous, and a second, huge frame header is a way to sneak past the size check.
- **After decoding, the bitmap's size must match the header** (either orientation, because browsers apply EXIF rotation). A mismatch is refused and the bitmap closed; this catches files whose header lies.
- **Decode timeout (15 s)** can't cancel the browser's decoder; a late result is closed as soon as it arrives.
- **Downscaling to 2048 px** uses an OffscreenCanvas with high-quality smoothing. The models then resize again with Pillow-exact maths. For very large photos, browser and Python scores can therefore differ slightly (accepted; the parity test uses small images).
- **Animated WebP** is accepted; the browser decodes the first frame. HEIC (iPhone) is recognised only to show the "Most Compatible" tip; AVIF, GIF, TIFF, BMP, SVG and everything else are refused.
- **File names and browser-reported types are never read**, not even for error messages.

### D-029 · Wording exception: camera caveat
- The SPEC's own caveat "…it's not evidence the photo is **real**" is added to the reviewed exceptions in `tests/security/wording.test.ts`. "Content Credentials present (not **verified**)" is reworded as "…can't check them yet", so no exception is needed there.

### D-030 · No raw invisible characters in source
- The security lint rule caught two test files that contained actual right-to-left-override characters (created while writing the tests). They are now built at runtime with `String.fromCodePoint`. A project-wide scan found no others.

---

## M3: Views, combine, pipeline, result (2026-10-01)

### D-031 · Threshold boundaries are exact
- Widening thresholds for reduced reliability (e.g. 0.7 + 0.1) produced floating-point noise (0.7999999999999999), which could put a score of exactly 0.8 or 0.2 on the wrong side. Adjusted thresholds are rounded to 6 decimals. Found by the combine tests.

### D-032 · Reasons shown for every verdict
- The SPEC gives reasons for the "can't tell" cases. For consistency, SIGNS and NO_SIGNS also get one plain reason ("The image checks found (no) patterns …"). When reliability is reduced, each quality flag's reason and a note that stronger signs were needed are added, so the user sees *why* the answer is more cautious.

### D-033 · No verified-metadata path yet
- The SPEC allows a *cryptographically verified* C2PA manifest to set SIGNS on its own (stretch goal, M9). Until that exists, `combine()` has **no input** through which metadata could create SIGNS. The unverified claim can only move NO_SIGNS to CANT_TELL or add a reason (proven by 5,000-case property tests). A dormant code path would be an attack surface.

### D-034 · Result record additions
- Beyond the SPEC's fields, the Result also has `maxViewSpread` (needed to explain "unstable") and `errorCode` (why an ERROR happened, as a code, never a message with details). It never contains image data, a thumbnail or a file name (tested).

### D-035 · Pipeline order
- Models must be loaded and verified before anything else; then intake (size → type → declared size), metadata, quality, decode, detector, combine. Every failure becomes an ERROR Result with a friendly message chosen by code; the pipeline never throws.
- View 1 (JPEG quality 85 at 85 % scale, SPEC §7.4) is produced in the worker with OffscreenCanvas; `config/app.json` → `features.views` (1 or 2) controls it.

### D-036 · Lab: intake self-test and full-pipeline check
- The self-test button also draws a 3000×2000 image in the browser and runs it through the real intake (decode + downscale), testing the browser-only code paths without any file or model. Verified in headless Chrome.
- "Check one image (full pipeline)" shows the complete Result record as text for any chosen image (nothing stored). This is the M3 in-browser acceptance check once the models are installed.

### D-037 · Models shipped as fp32 (int8 failed the accuracy rule) **[decided 2026-10-01: option 1]**
- **Colab result:** int8 (dynamic, MatMul/Gemm, per-tensor) changed P(AI) by up to 0.24 (ateeqq) and 0.11 (smogy), over the 0.05 limit, so fp32 was used per SPEC §6.2: **343 + 353 MB**.
- **Measured in Chrome:** exact parity (0.0000), ~1.05 s per check (well under 10 s), but the models add ~0.75 GB of memory (peak ~1.8–2.1 GB for all Chrome processes vs ~1.3 GB without models), above the ~1.5 GB target, and a ~700 MB first download. The project folder is also ~1.7 GB with `dist/` (the build copies the models; `dist/` can be deleted any time).
- **Options (owner to decide):**
  1. Keep fp32 (works, fast, exact; heavy download and memory).
  2. Re-run a notebook variant that tries gentler quantisation: per-channel int8 weights, and keeping the most sensitive layers (patch embedding, classifier head, attention projections) in fp32. Each candidate is accepted only if it passes the same 0.05 rule. Likely ~100–150 MB per model if it passes.
  3. fp16 weights: not recommended, because onnxruntime-web's CPU (WASM) backend has poor fp16 support.
- **Decision (project owner, 2026-10-01): option 1, keep fp32 for now.** Revisit option 2 before user studies on other devices or public hosting, where the ~700 MB first download and the memory use matter most. Hosting will also need the model files split into smaller, individually hashed pieces (some hosts limit single files to ~25 MB); tracked for M7/M8.

---

## M4: Check page (2026-10-01)

### D-038 · Check page behaviour
- **Models load when the page opens**, with a percentage. An image chosen meanwhile is queued and checked as soon as the models are ready (SPEC §8.1).
- **If any model fails its hash check, or fails to load, the page refuses to check** and shows the friendly message. It does not fall back to one model, because the "two architectures" safeguard would be silently lost.
- **After a worker crash**, the page reloads the models (the client allows one restart); a second crash leaves a friendly error.
- **The thumbnail's blob is typed by the file's magic bytes**, never by the browser-reported type, and is shown only for successful checks (never for rejected files).
- **Leaving the page (`pagehide`) clears the result and frees the image**, so the back button can't bring back someone's photo.
- **Files dropped outside the drop zone are ignored** (the browser would otherwise open them in the tab).
- **ERROR cards** show the friendly reason and "Check another image" only: no scores, no copy button.

### D-039 · URL parameters banned on the Check page by lint
- SPEC C9 says the public page ignores all URL parameters. ESLint now forbids `location.search`, `.hash`, `.searchParams` and `URLSearchParams` anywhere in `src/pages/check/`, so this can't regress.

### D-040 · Verdict icons differ by shape, not only colour
- "!" in a square (Signs), "?" in a circle (Can't tell), "i" in a circle (No signs), "×" for errors. Icons are hidden from screen readers; the headline text carries the meaning. No green is used for "No signs" (blue-grey instead), as the SPEC requires.

### D-041 · "detector score" wording
- Details show "SigLIP detector: detector score 0.82", the original and altered-copy scores, and the note "Scores are not exact probabilities." Template placeholders were renamed from `{ai}/{real}` to `{high}/{low}` so the banned-word test stays strict with no new exception.

---

## After M4: priorities from user testing (2026-10-01)

### D-042 · Milestone order changed: detection quality before M7 **[DEVIATION, approved by the project owner]**
- **Finding (owner's own test):** photos edited with ChatGPT (e.g. new hair colour) gave "No signs of AI found"; very realistic ChatGPT images gave "Can't tell". Partly AI-edited photos are out of scope for the detectors (SPEC §2.2), but users will try exactly this.
- **New order:** (1) wording fixes + reading the AI label inside Content Credentials (unverified claim) → (2) *verified* Content Credentials (SPEC M9 stretch, pulled forward; needs a new dependency, owner to approve after research) → (3) M5 Evaluate on the owner's images → (4) M7 security hardening (before any public hosting and well before the red-team competition) → M6 → M8.
- **Why:** M7 is mostly auditing and writing up controls that already exist and are tested (C1–C14); the red team only attacks after the course. Detection quality is what users notice now, and M5 gives the report real numbers.

### D-043 · Wording fixes from the first walkthrough **[DEVIATION from SPEC §11 subtext]**
- "No signs" subtext now also says photos only partly changed with AI (like a new hair colour) can go undetected, because users try exactly that and rarely read "How this works". Reviewed exception updated in the wording test.
- HEIC tip starts at Settings; first load says it "can take a minute"; error cards no longer say "This result is not proof" (nothing was checked) and use "Nothing was sent anywhere"; the "Result: …" live announcement stays for screen readers but is hidden visually (the card shows the same words).

### D-044 · AI label inside Content Credentials read as an unverified claim
- ChatGPT downloads carry Content Credentials (C2PA). The metadata reader now reassembles the C2PA box (JPEG APP11 segments joined by box instance and sequence number, repeated headers dropped; PNG `caBX`; WebP `C2PA`), keeps at most 8 MB, and looks for the IPTC source-type URIs `…/trainedAlgorithmicMedia` and `…/compositeWithTrainedAlgorithmicMedia`.
- Because the C2PA **signature is not checked** here, this is an **unverified** claim, exactly like an XMP label: it can turn "No signs" into "Can't tell" and add a reason, but never create "Signs". Verification is step B (D-042).
- Limits: stripped by WhatsApp, screenshots and many re-saves; compressed (Brotli) assertion boxes are not decompressed.

### D-045 · Content Credentials verified with the official c2pa-rs library **[new dependency, approved 2026-10-01]**
- **Dependency:** `@contentauth/c2pa-wasm` 0.13.2 (MIT, no sub-dependencies, ~9 MB WebAssembly), the official Content Authenticity Initiative build of c2pa-rs. Chosen over `@contentauth/c2pa-web`, which adds 4 packages and creates its own worker in a way our Trusted Types policy would block. It runs in **our** detector worker instead.
- **Offline:** remote manifests and online revocation checks are switched off (a revocation answer stapled inside the file is still used). The CSP would block any request anyway. The verifier file is served from `/c2pa/`, pinned by SHA-256 in `config/runtime.json` (checked when copied at build time and again before it is compiled), and **preloaded during "Getting the checker ready"**. The first version loaded it lazily; `browser-check` caught that as a network request during a check.
- **Trust:** the official C2PA Conformance trust lists (30 claim-signing roots + 22 time-stamp roots, retrieved 2026-10-01) are bundled from `config/c2pa/` (update guide there; fingerprints tested). Stored as `.pem.txt` because Vite refuses `.pem` files by default to protect private keys; that protection stays on. Allowed certificate purposes (EKUs) are the standard C2PA list.
- **Rule (SPEC §7.5 step 5):** only state "Trusted" (signature chains to the list, image hash unchanged) plus an AI source type in the active manifest sets **Signs** on its own. The reason names the signer and tool, and says when the detectors alone weren't sure. "Valid but untrusted" and "Invalid" (e.g. OpenAI's stamp copied onto another photo, or the image changed after signing) stay unverified labels (at most "Can't tell"). Errors never block a check.
- **Measured:** the owner's 6 ChatGPT downloads were all **Trusted** (signed by "OpenAI OpCo, LLC" via the Trufo C2PA CA) and now show "Signs of AI found"; the detectors alone were unsure on all 6. Tamper test: changing one image byte → "Invalid". ~50 ms per verification.
- **Limit:** WhatsApp, screenshots and many edits strip Content Credentials; then only the detectors decide.
- **Testing:** decision logic, report parsing (including hostile reports), settings, trust-list fingerprints and messages are unit-tested. The real library is exercised in Chrome by `C2PA_SAMPLE=/path/to/chatgpt.png npm run browser-check -- --full` (the owner's image is never committed).
