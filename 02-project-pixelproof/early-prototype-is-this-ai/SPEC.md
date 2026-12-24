# SPEC.md: "Is This AI?", a private, in-browser AI-image checker

This file is the complete specification and build instruction set for this project. The project is built from an empty folder by following it. Read the **whole file before writing any code**.

---

## 0. How you must work

**Rules for the builder:**

1. **Read everything first.** Then reply with:
   - a short plan (10 lines max)
   - anything in this spec you believe is technically wrong or impossible, with the closest safe alternative
   - Then start Milestone M0 immediately. Don't wait for approval unless something blocks you.
2. **This is the foundation of the final product, not a throwaway prototype.** The team will only improve this codebase from now on, never rewrite it. So:
   - Use clean architecture, strict typing, tests, and documentation from the start.
   - Take no shortcuts that you'd "fix later".
3. **Security is a top priority.** After the course, rival teams will get our code and try to break it (a red-team competition). Assume every input is hostile and every attacker has read our source code. Build security controls in from M0, not at the end.
4. **Usability must stay simple.**
   - The public page has one main action.
   - All wording is plain English that a non-technical person understands.
5. **You must never:**
   - weaken the Content-Security-Policy
   - use `innerHTML` (or similar) with dynamic data
   - add any network call to an external domain
   - add a dependency that isn't in the allowed list (§5.4) without first asking me and explaining why
   - silently deviate from this spec. If you must deviate, say so and record it in `docs/DECISIONS.md`.
6. **I am a first-time builder.**
   - Explain what you did in simple words after each milestone.
   - When I must do something physical (run a Colab notebook, collect images, test in a browser, check Wi-Fi-off behaviour), give me exact numbered steps.
7. **Before calling any milestone done:** run `npm run check` (lint + typecheck + tests + audit), fix everything, and commit to git with a clear message.
8. **Record every notable technical decision** in `docs/DECISIONS.md`: date, decision, why, and alternatives considered.

---

## 1. Context

- **Course:** Usable Security and Privacy (university group project). Each team member proposes one complete approach; the team picks the best one and develops it further. This is my approach.
- **The course grades the human side** more than raw detector accuracy:
  - whether people understand and appropriately trust uncertain results
  - whether the privacy promise is real and believable
  - evidence from user studies
- **The current phase** is "User Studies to evolve Requirements, Design, and Workflows". So the product must also include tools for running experiments: a detector evaluation page and a user-study mode.
- **The problem:** a person has an image of **unknown origin** (e.g. forwarded on WhatsApp) and wants to know whether it may be AI-generated, **without sending the image to anyone**.
- **Background facts the team already established:**
  - Google's SynthID cannot be used. Its verification is not available to run locally, and it only covers images from cooperating generators.
  - Watermark or signature schemes only work for images that were marked at creation. They can't handle arbitrary internet images.
  - Metadata (EXIF, C2PA) is usually stripped by WhatsApp, screenshots and social media, and it can be forged.
  - No detector reliably detects all AI images. Performance drops on new generators and compressed images. Our product must be honest about this.

---

## 2. Product goals and non-goals

### 2.1 Goals

- **G1:** A user opens any JPEG, PNG or WebP image and gets exactly one of three answers, each with plain-English reasons and next steps:
  - "Signs of AI found"
  - "Can't tell"
  - "No signs of AI found — this doesn't prove it's real"
- **G2:** All image processing happens **inside the user's browser**. No server ever receives an image. After first load, the app works with Wi-Fi off.
- **G3:** The privacy promise is **verifiable**: enforced by the browser (a strict CSP) and testable by any user (the Wi-Fi-off test).
- **G4:** Researcher tools to measure detector performance honestly on our own test images, including degraded copies.
- **G5:** A participant-facing study mode to run the course's user experiments (including scripted "Wizard of Oz" results), with local-only data storage and CSV export.
- **G6:** Security hardened enough to withstand a red-team exercise by other student teams. Known residual risks are documented honestly.

### 2.2 Non-goals (do not build; mention as future work)

- No backend server, accounts, login or cloud database.
- No training of our own model in this version (the architecture must make adding one easy later).
- No video, audio or text detection.
- No claim of robustness against a determined attacker who crafts adversarial images (see §10.4).
- No detection of partly AI-edited photos. That's out of scope and must be stated in the About page.
- Full C2PA signature verification is a **stretch goal** (M9), not required for the first delivery.

---

## 3. Hard constraints

**Developer machine:** MacBook, 8 GB RAM, 256 GB storage with little free space.
- **No Python, Docker, or other heavy tools on this machine.** Only Node.js (current LTS) + npm.
- Keep the total project size small. Target: `node_modules` under 300 MB, and the total project (excluding my test images) under 700 MB. Report sizes at the end of M0 and M8.

**Model conversion** (PyTorch → ONNX) happens **in Google Colab**, never on the Mac.

**Target browsers:** latest Chrome and Safari on macOS. Also Firefox if it's free to support. Mobile support is a bonus, not required.

**Performance:** one check must take **10 seconds or less** on an 8 GB M-series MacBook Air after models are loaded.
- If it's slower, reduce the number of views (see §7.4) through config, and report the timing.

**Memory:** peak browser memory for the check page should stay around 1.5 GB or less.

**Everything must work fully offline** once the app and models are loaded.

---

## 4. Users and usability principles

### 4.1 Users

| User | Where they work | What they need |
|---|---|---|
| **Public user** | Check page | Checks a suspicious image; non-technical |
| **Study participant** | Study page | Completes a guided study session run by a researcher |
| **Researcher** (our team) | Lab pages | Evaluates detectors, makes degraded image copies, manages studies, exports data |

### 4.2 Usability principles (must follow)

1. **One primary action** on the public page: **"Check an image"**. Support a file picker, drag-and-drop, and paste.
2. **Result within 3 user steps or fewer.** No settings are needed to use the product.
3. **Plain English** at roughly school-leaver reading level. No jargon on the main card.
4. **Honest wording** (see §11). Never "real", "fake", "authentic", "verified", "safe", "100%" or "guaranteed". Never "Upload".
5. **Never rely on colour alone.** Use icon + text + colour.
   - Do **not** use green for "No signs of AI found" (green reads as "safe").
   - Use neutral colours: amber-ish for "Signs", grey for "Can't tell", blue-grey for "No signs".
6. **Accessibility:**
   - WCAG 2.1 AA contrast; fully keyboard usable; visible focus.
   - After a check, move focus to the result heading.
   - Use `aria-live="polite"` for progress messages; respect `prefers-reduced-motion`.
7. **First-visit intro:** a short, dismissible 3-line intro explaining what the tool does and doesn't do, and that images never leave the device. Remember the dismissal in `localStorage` (a non-sensitive flag only).
8. **All user-facing text** lives in one strings file (`src/shared/strings.en.ts`) so the team can later rewrite wording or add Hindi without touching logic.

---

## 5. Architecture

### 5.1 Overview

```
Browser (everything happens here)
│
├── index.html (Check page, public)   ── main thread UI
│      │  File → intake validation → metadata + quality (main thread, bounded parsers)
│      │  Decoded pixels ───────────────►  Detector Web Worker (ONNX Runtime Web, WASM)
│      │  ◄────────────── per-model, per-view scores
│      │  combine() → Result → render (textContent only)
│
├── study.html (participant flow)     ── same engine; scripted or live results; IndexedDB for answers
└── lab.html (researcher tools)       ── Evaluate · Make variants · Diagnostics · Study manager
```

### 5.2 Technology choices

- **Vite + TypeScript** (`strict: true`, `noUncheckedIndexedAccess: true`), with vanilla DOM and **no UI framework**.
  - Why: a smaller attack surface, fewer dependencies, and it's easy to read.
  - Write a tiny helper `el(tag, attrs, children)` that builds elements safely: text only via `textContent`, attributes via an allowlist.
- **onnxruntime-web** for inference. **Do not use Transformers.js**: it pulls server-side dependencies and defaults to loading remote models and WASM from CDNs.
  - Implement preprocessing yourself from each model's `preprocessor_config.json`.
- **Web Worker** for all model work, with a typed message protocol. The worker never touches the DOM.
- **IndexedDB** only for study responses and lab settings, **never** for images on the Check page.
- **Vitest + jsdom** for tests. **ESLint + typescript-eslint** for linting, with security rules (§10.3).

### 5.3 Repository structure (create exactly this, adding files as needed)

```
/
├─ SPEC.md                      (this file)
├─ README.md                    (setup and usage for beginners)
├─ package.json / package-lock.json / .npmrc / .nvmrc / tsconfig.json / vite.config.ts / eslint.config.js
├─ index.html  study.html  lab.html
├─ config/
│   ├─ models.json              (model list: id, display name, file path, sha256, input spec, ai label, licence, source repo)
│   ├─ thresholds.json          (versioned thresholds; see §7.5)
│   └─ app.json                 (app version, "checker updated" date, feature flags)
├─ public/
│   ├─ models/<model-id>/       (model.onnx, config.json, preprocessor_config.json; gitignored)
│   ├─ ort/                     (onnxruntime-web .wasm/.mjs files copied at build time)
│   └─ _headers                 (security headers for static hosts that support them)
├─ src/
│   ├─ shared/                  (types, strings.en.ts, el() helper, csv.ts, hashing.ts, errors.ts)
│   ├─ engine/
│   │   ├─ intake.ts            (magic bytes, size and dimension limits, safe decode)
│   │   ├─ metadata.ts          (EXIF/IPTC/XMP/PNG-text/C2PA-marker findings)
│   │   ├─ quality.ts           (size, JPEG quality estimate, screenshot heuristic)
│   │   ├─ preprocess.ts        (resize, normalise, tensor layout per preprocessor_config)
│   │   ├─ combine.ts           (decision logic; pure function)
│   │   ├─ pipeline.ts          (orchestrates one check → Result)
│   │   └─ worker/              (detector.worker.ts, protocol.ts, modelLoader.ts)
│   ├─ pages/check/  pages/study/  pages/lab/
│   └─ styles/                  (plain CSS files; no inline styles)
├─ colab/convert_models.ipynb
├─ tests/                       (unit, security, fuzz; fixtures/ with tiny synthetic files)
├─ docs/
│   ├─ ARCHITECTURE.md  SECURITY.md  PRIVACY_CHECK.md  MODELS.md
│   ├─ EVALUATION_GUIDE.md  STUDY_GUIDE.md  DECISIONS.md  SUMMARY.md  CHANGELOG.md
└─ study-packs/                 (gitignored; researcher's local study images + trials.json)
```

### 5.4 Dependency policy (supply-chain security)

**Allowed runtime dependencies:**
- `onnxruntime-web`
- `exifr`, or your own bounded parser if you judge it safer. Document the choice.
- `fflate` (for zip export in the lab)

**Allowed dev dependencies:**
- `vite`, `typescript`, `vitest`, `jsdom`
- `eslint`, `typescript-eslint`, `eslint-plugin-security` (optional)
- `@vitest/coverage-v8` (optional)

**Anything else:** ask me first.

**npm settings:**
- `.npmrc` contains:
  - `save-exact=true`
  - `ignore-scripts=true`
  - `engine-strict=true`
  - `fund=false`
  - `audit=true`
- If a tool genuinely needs its install script, run it explicitly for that one package only, and record it in `DECISIONS.md`.

**Versions and installs:**
- Pin exact versions and commit `package-lock.json`.
- Install with `npm ci` after the first install.
- Pin the Node version in `.nvmrc` and in `engines`.

**`npm run check` must include:**
- `npm audit --audit-level=high`
- a script that fails if any dependency is not in the allowed list

**After installing,** tell me to run `npm cache clean --force` to free disk space.

---

## 6. Models

### 6.1 Selection

**Primary detectors** (two different architectures, so their errors differ):
- **`ateeqq`**: `Ateeqq/ai-vs-human-image-detector` (SigLIP, ~93M params, labels `ai` / `hum`, Apache-2.0).
- **`smogy`**: `Smogy/SMOGY-Ai-images-detector` (Swin, ~87M params, CC-BY-NC-4.0, which is fine for a course project). Read its labels from `config.json`.

**Fallbacks** (already ONNX, but unvetted; use only if a primary fails, and document it):
- `LPX55/detection-model-1-ONNX`
- `LPX55/detection-model-2-ONNX`

**Do not use** `Bombek1/ai-image-detector-siglip-dinov2`. It requires executing the author's Python code and loading a pickled checkpoint, which is too heavy and unsafe for our constraints. Mention it in `MODELS.md` as considered and rejected.

### 6.2 Conversion (Colab notebook `colab/convert_models.ipynb`)

The notebook must:

1. Install `optimum[exporters]`, `onnx` and `onnxruntime`.
2. Pin each source model to a specific Hugging Face commit hash, and print the hash.
3. Export each model with task `image-classification` to ONNX (opset 17 or the latest opset supported by the exporter and onnxruntime-web; document which).
4. Create an **int8 dynamic-quantized** version.
5. Generate **8 deterministic synthetic fixture images** (seeded NumPy: gradients, noise, shapes; 3 sizes; saved as PNG). Run the original PyTorch model and both ONNX versions on them, and save `expected.json` with P(AI) per model, per variant, per fixture.
6. Report:
   - max |ΔP| between PyTorch and ONNX fp32 (must be ≤ 0.02)
   - max |ΔP| for int8, and whether the argmax class matches on all fixtures
   - **Rule:** use int8 if max |ΔP| ≤ 0.05 and all argmax values match; otherwise use fp32 and warn me about the size.
7. Compute the **SHA-256** of each final `.onnx` file and print a ready-to-paste `models.json` entry.
8. Zip the final model files + `config.json` + `preprocessor_config.json` + fixtures + `expected.json` for me to download.

The notebook must also contain **simple instructions in its markdown cells**, telling me exactly what to click, step by step. In chat, tell me where to put the unzipped files: `public/models/<id>/` and `tests/fixtures/models/`.

### 6.3 Loading and integrity (in the worker)

1. Fetch each model file from the same origin. Show download progress.
2. **Verify SHA-256 with `crypto.subtle.digest`** against `config/models.json` **before** creating the inference session. On mismatch: refuse to run, and show "The checker's files look damaged or changed. Please reinstall." Never fall back silently.
3. Configure `ort.env.wasm.wasmPaths` to local `/ort/` files. **Verify in DevTools that no request goes to any CDN.**
4. Threads: `numThreads = crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency) : 1`. Execution provider: WASM by default. WebGPU only behind a lab-only flag.
5. Load each model once per page lifetime. Handle worker crashes: restart the worker once, then show a friendly error.

### 6.4 Preprocessing parity

- Implement resize, rescale, normalise and crop **exactly** as each model's `preprocessor_config.json` specifies (size, resample, rescale_factor, image_mean, image_std, do_center_crop / crop_size, channel order NCHW, float32).
- Browser image decoding differs slightly from PIL, so accept |ΔP| ≤ 0.05 against `expected.json`.
- The lab **Diagnostics** page must run all fixtures and show pass/fail per model. This is the acceptance test for M1.

### 6.5 Determining the "AI" class

Read `id2label`. The AI class is the label whose first word (lowercased, split on non-letters) is in {`ai`, `artificial`, `fake`, `generated`, `synthetic`}.

Store the resolved index in `models.json` and **assert it at load time**. If it's ambiguous, fail loudly in Diagnostics.

---

## 7. Detection pipeline (exact behaviour)

### 7.1 Intake (`intake.ts`), the first line of defence

1. **Reject files over 25 MB.**
2. **Identify the type by magic bytes only**, never by extension or `file.type`:
   - JPEG: `FF D8 FF`
   - PNG: `89 50 4E 47 0D 0A 1A 0A`
   - WebP: `RIFF....WEBP`
   - Everything else is rejected with a friendly message. This includes SVG, HTML, GIF, HEIC, AVIF and TIFF.
   - HEIC gets a specific tip: "iPhone photos: set Camera → Formats → Most Compatible, or export as JPEG".
3. **Read the declared dimensions from the header before decoding** (JPEG SOFn, PNG IHDR, WebP VP8/VP8L/VP8X).
   - Reject if width or height is > 12,000 or total pixels > 40 million (decompression-bomb protection).
   - Reject if dimensions are missing or zero.
4. **Decode with `createImageBitmap`**, using a timeout (15 s). Downscale to a longest side of 2048 px for processing (models use far smaller inputs).
5. Keep the original bytes **only in memory** for metadata and quality parsing. Release all references and revoke all object URLs after the check.

### 7.2 Metadata (`metadata.ts`)

**Bounded parsers only:**
- every length field is validated against the buffer end
- loops have hard iteration caps
- total parse time is capped (e.g. 200 ms)
- a parse failure is a finding ("couldn't read metadata"), never a crash

**Findings:**

| Finding | Type | Detail |
|---|---|---|
| **AI claim (unverified)** | `claim` | Any of: IPTC digital source type `trainedAlgorithmicMedia` or `compositeWithTrainedAlgorithmicMedia` (XMP/IPTC); PNG text chunks `parameters`, `prompt`, `workflow`; EXIF Software naming an AI tool (DALL-E, Midjourney, Stable Diffusion, Firefly, Imagen, Gemini, ChatGPT, OpenAI, Flux, Ideogram, Leonardo, NovelAI, ComfyUI) |
| **Content Credentials present (not verified)** | `note` | C2PA/JUMBF marker detected |
| **Camera information present** | `note` | Make/Model EXIF present. Always add the caveat: "can be added by anyone; not evidence the photo is real" |
| **No metadata** | `note` | Always explained as: "normal for images shared through apps like WhatsApp; this proves nothing either way" |

**Output:** a list of findings, each with a type, a plain-English sentence, and the raw value for Details.
- Raw values are **truncated to 200 characters**, and **always rendered as text**.

### 7.3 Quality (`quality.ts`)

| Flag | Condition |
|---|---|
| `too_small` | shorter side < 256 px |
| `heavily_compressed` | JPEG only: estimate quality from the DQT luminance table against the standard IJG table (document the method); flag if < 60 |
| `likely_screenshot` | no camera EXIF **and** (dimensions match a list of common phone or Mac screen resolutions, allowing for portrait or landscape, **or** PNG with no camera EXIF and an exact screen aspect ratio) |

**Reliability** = `"reduced"` if any flag is set, else `"normal"`. Each flag has a plain-English reason.

### 7.4 Detectors (worker)

For each enabled model, run **N views** (from `config/app.json`, default 2):

- **View 0:** the decoded image, preprocessed as the model specifies.
- **View 1:** the image re-encoded as JPEG quality 85 at 85% scale (in the worker with `OffscreenCanvas`, or on the main thread if unavailable), then preprocessed.

**Outputs:**
- **Per-view P(AI)** = softmax over logits at the AI index (or sigmoid for single-logit models).
- **Per-model score** = mean over views.
- **Per-model view spread** = max − min over views.
- **Why views matter:** a small, deliberate perturbation that flips the model on one view but not another is a sign of an unstable or manipulated input. Such inputs go to "Can't tell" (§7.5). Document this in `SECURITY.md` as a mitigation, not a defence.

### 7.5 Combine (`combine.ts`, a pure function with 100% test coverage)

**`config/thresholds.json`** (versioned, e.g. `"version": "2026-10-01-a"`):

```json
{ "version": "...", "ai": 0.70, "real": 0.30, "maxModelSpread": 0.50,
  "maxViewSpread": 0.35, "reducedReliabilityMargin": 0.10 }
```

**Algorithm:**

1. Keep only models that returned valid scores. If none did, return verdict **ERROR** ("Couldn't check this image").
2. Compute:
   - `mean` = average of the per-model scores
   - `modelSpread` = max − min of the per-model scores
   - `maxView` = the largest per-model view spread
3. Set `ai` and `real` from config. If reliability is `"reduced"`, set:
   - `ai = min(1, ai + margin)`
   - `real = max(0, real − margin)`
4. **Detector verdict:**
   - if `modelSpread > maxModelSpread` → **CANT_TELL** (reason: "The checks disagree with each other.")
   - else if `maxView > maxViewSpread` → **CANT_TELL** (reason: "The result changed when the image was slightly altered, so it isn't stable enough to trust.")
   - else if `mean ≥ ai` → **SIGNS**
   - else if `mean ≤ real` → **NO_SIGNS**
   - else → **CANT_TELL** (reason: "The checks found no clear signs either way.")
5. **Metadata adjustment.** Unverified metadata can be forged by anyone, including red teams trying to frame a real photo:
   - Metadata **never** produces NO_SIGNS.
   - An unverified AI claim **never** turns CANT_TELL or NO_SIGNS into SIGNS.
   - If there is an unverified AI claim and the detector verdict is NO_SIGNS → **CANT_TELL** (reason: "The file contains a label saying it was made by AI, but such labels can be added by anyone, and our image checks disagree.")
   - If there is an unverified AI claim and the detector verdict is SIGNS → keep SIGNS and add the reason "The file also contains a label saying it was made by AI (unverified)."
   - If there is an unverified AI claim and the detector verdict is CANT_TELL → keep CANT_TELL and add the claim as a reason.
   - Only a **cryptographically verified** C2PA manifest with an AI-generation assertion (stretch goal, M9) may set SIGNS on its own.
6. **Camera EXIF never pushes toward NO_SIGNS.** It's shown only as a note.
7. **Next steps** (always present, all verdicts):
   - "Ask the person who sent it where it came from."
   - "Look for the original post or a news report about it."
   - "Don't forward it as fact until you know more."

**Result object** (versioned `schemaVersion: 1`, fully typed):

```
verdict, headline, subtext, reasons[], nextSteps[], metadataFindings[], quality { flags[], reliability },
models[{ id, name, score, viewScores[], viewSpread }], mean, modelSpread, thresholdsVersion,
thresholdsUsed, appVersion, modelsVersion, checkedAt (ISO), durationMs
```

The result contains **no image data** and **no file name**.

---

## 8. Pages

### 8.1 `index.html`: Check page (public)

**Header:**
- product name "Is This AI?"
- badge: "Runs in your browser. Your image never leaves this device."
- link to "How this works"

**Main area:**
- one large drop zone with the button **"Check an image"**, plus "or drag an image here, or paste it"
- supported formats listed

**First load:** a progress line "Getting the checker ready… (first time only)" with a percentage. The user can choose an image while models load; the check starts when they're ready.

**During a check:** a progress message ("Checking…") in an `aria-live` region; the button is disabled.

**Result card:**
1. a small thumbnail (object URL, revoked when replaced or on page hide)
2. icon + headline verdict
3. one-line subtext
4. **"Why"**: bullet reasons
5. **"What you can do"**: next steps
6. collapsible **"See details"**:
   - each model's score shown as "detector score 0.82" with the note "Scores are not exact probabilities."
   - thresholds and their version
   - quality flags
   - metadata findings with raw values (as text)
   - timing
7. **footer (always visible):** "Checked in your browser only. Nothing was uploaded. Checker version X · updated <date> · This result is not proof."
8. buttons:
   - **"Check another image"**
   - **"Copy result summary"**: plain text including the verdict, reasons, caveat, date and versions, so it keeps its context if shared. Uses `navigator.clipboard.writeText` on a user click.

**"How this works" section or page:**
- the three layers in simple words
- what it can't do:
  - not built to stop deliberate manipulation
  - new AI tools may be missed
  - AI-edited photos and digital art are out of scope
  - heavily compressed or screenshotted images are less reliable
- the privacy explanation
- the invitation: "Try it: turn off your Wi-Fi and check an image. It still works."
- the models used, with credits and licences

**No analytics, no cookies, no external resources.**

### 8.2 `lab.html`: researcher tools (not linked from the public page)

- At the top, a notice: "Researcher tools. Not access-controlled, by design: there's no server and no secret data. Anyone with the code can open this page."
- **Never pretend a client-side password is security.**

**Tab 1: Diagnostics**
- model load status, file hashes (expected vs actual)
- ONNX runtime settings, `crossOriginIsolated` status, thread count
- fixture parity test against `expected.json` (pass/fail per model)
- a timing benchmark (average ms per check over 10 runs)

**Tab 2: Evaluate**
- **Input:** choose a folder (`<input webkitdirectory>`) containing `ai/` and `real/` subfolders. Optional `manifest.csv` with columns `file,label,source,topic,original_id`. `original_id` ties variants of the same original together.
- **Processing:** every image goes through the same pipeline, with a progress bar and a cancel button. Images are processed in memory, one at a time, and never stored.
- **Metrics:**
  - per model, for the ensemble mean, and for hard majority vote
  - accuracy, **false-positive rate on real images (the headline number)**, detection rate on AI images, can't-tell rate, AUC
  - 95% **Wilson** confidence intervals
  - per-source detection rate and per-topic false-positive rate
  - average time per image
- **Honest thresholds:**
  - split by `original_id` (or filename stem) 50/50 with a fixed seed shown in the UI
  - on half A, pick the `ai` threshold such that real images called SIGNS are ≤ 5%, and pick the `real` threshold symmetrically so that AI images called NO_SIGNS are ≤ 10% (make both targets editable)
  - report all metrics **on half B only**
  - offer "Download thresholds.json", with instructions: "Replace config/thresholds.json with this file and rebuild."
  - The public page only ever uses the shipped config.
- **Condition tag:** the researcher labels each run with a condition (clean, jpeg_q70, jpeg_q40, resize_50, crop_80, whatsapp, screenshot). Runs are kept in IndexedDB (scores only, never images), and a **robustness table** is built across conditions.
- **Exports:**
  - per-image CSV: file path relative to the chosen folder, label, source, topic, condition, per-model scores, mean, spreads, verdict, metadata-claim flag, quality flags, duration
  - `summary.md` with the robustness table: rows = conditions; columns = real photos wrongly flagged, AI caught, can't-tell rate, each with a CI

**Tab 3: Make variants**
- From an `ai/` + `real/` folder, generate in the browser (canvas):
  - `jpeg_q70`
  - `jpeg_q40`
  - `resize_50`
  - `crop_80`
- Download as a zip (fflate) with the same folder structure.
- Explain that the WhatsApp and screenshot variants must be made manually:
  - **WhatsApp:** send each image to yourself as a normal photo (not as a document), then download it back.
  - **Screenshot:** open each image full-screen on a phone and take a screenshot.
- Note that canvas re-encoding strips metadata, which matches real-world sharing.

**Tab 4: Study manager**
- **Load a study pack:** choose a folder containing `trials.json` + images. It's loaded into memory for the session and not persisted.
- **Validate `trials.json`** against a schema and show errors clearly.
- **Participants:**
  - generate participant IDs (random, e.g. `P-7F3K`; never names)
  - start a session: opens `study.html` with the pack in the same tab session
- **Data:**
  - view the list of completed sessions
  - analysis view (§8.3)
  - export all responses as CSV (with CSV-injection protection, §10.3)
  - "Delete all study data", with a typed confirmation

### 8.3 `study.html`: participant flow

**Order:** welcome → consent → instructions → practice trial → trials → short questionnaire → debrief → thank-you.

**Consent and debrief:**
- Text comes from `study-packs/<pack>/consent.md` and `debrief.md`.
- Render them as **plain text with paragraphs only**. No Markdown-to-HTML, no links.
- Participants must tick "I agree" to continue, or can choose "I don't want to take part", which ends the session with no data kept.

**`trials.json` schema:**

```json
{ "packVersion": "1", "commitFirst": true, "variants": ["A","B","C"],
  "trials": [ { "id": "t1", "image": "img01.jpg", "trueLabel": "ai|real",
               "mode": "live|scripted", "scriptedVerdict": "SIGNS|CANT_TELL|NO_SIGNS",
               "scriptedScore": 0.0, "scenario": "Your aunt forwarded this…" } ] }
```

**Display variants** (same underlying result, different presentation):
- **A:** "AI-generated: YES / NO" (threshold 0.5 on the score)
- **B:** "AI likelihood: NN%" plus a bar
- **C:** the full three-level card from the Check page (without the Copy button)

**Counterbalancing:** assign the variant order by participant ID using a Latin square. Also randomise the trial order, seeded by participant ID. **Record the actual order.**

**Each trial:**
1. Show the scenario text and the image.
2. If `commitFirst`: ask "Do you think this image was made by AI?" (AI / Not AI / Not sure) + confidence 1–5.
3. Show the result in the assigned variant. Scripted mode shows the scripted result; live mode runs the real pipeline.
4. Ask:
   - "Would you forward this image to your friends?" (Forward / Don't forward) + confidence 1–5
   - optional free text: "In your own words, what did the checker tell you?" (max 500 characters, with a note: "Please don't write your name or personal details.")

**After the trials:**
- 5 short trust items (1–7 scale)
- **SUS** (standard 10 items)
- "Where do you think your image went while it was being checked?" (multiple choice + other)

**Storage:**
- Store responses in IndexedDB with timestamps and durations.
- No images, no names, no device fingerprinting.

**Sample pack:**
- Include a sample pack `study-packs/sample/` with 8 trials: 2 deliberately wrong (one false alarm, one miss), 3 per display variant.
- Use placeholder images generated as simple shapes. Tell me to replace them with real ones.

**Analysis view (in the lab):**
- accuracy before vs after seeing the result
- **over-reliance:** followed a wrong result
- **under-reliance:** ignored a correct result
- comprehension free-text list (for manual coding)
- SUS scores
- all of the above broken down per display variant

---

## 9. Privacy requirements

| # | Requirement |
|---|---|
| P1 | No image, image-derived data, or file name ever leaves the device. There is no code path that sends data anywhere. |
| P2 | Check page: never write images, thumbnails, tensors or results to any storage. Keep them in memory only; revoke object URLs; drop references after use. |
| P3 | No analytics, telemetry, cookies, external fonts, CDNs or third-party resources. |
| P4 | The service worker (if added in M9) caches only a versioned list of app files and model files. It never caches user files, `blob:` URLs, or anything not on the list. |
| P5 | No `console.log` of user data in production builds (strip debug logging via a build flag). |
| P6 | Study data is pseudonymous, stored only in the browser on the researcher's machine, exportable, and deletable. |
| P7 | **`docs/PRIVACY_CHECK.md`:** a step-by-step manual verification I can screenshot for the report. |

**P7 details. `PRIVACY_CHECK.md` must cover:**
1. The DevTools Network tab shows **zero** requests during a check, and only same-origin requests during first load.
2. The **Wi-Fi-off test** passes.
3. The Application tab shows no stored images after a check.
4. The Console shows no CSP violations.
5. How to run a macOS network monitor (optional: LuLu, which is free).

---

## 10. Security requirements (red-team ready)

### 10.1 Threat model (write it fully in `docs/SECURITY.md`)

**Assets:**
- users' images and privacy
- the integrity and honesty of verdicts
- study data (confidentiality and integrity)
- app code and model files (supply chain)
- availability (the app shouldn't hang or crash)

**Adversaries:**
- **Rival teams** with full source-code access, trying to:
  - run script in our pages (XSS)
  - make images leak
  - crash or hang the app
  - forge or poison verdicts, e.g. framing a real photo as AI, or making AI images pass
  - tamper with models or config
  - corrupt study data or exports
  - exploit our CSV exports
  - find overclaims in our wording
- **Malicious image files** (crafted headers, metadata, decompression bombs, polyglots)
- **Malicious or compromised npm packages**
- **Curious local users** of a shared computer

**Out of scope (state honestly):**
- a compromised operating system or browser
- malicious browser extensions (they can read any page)
- physical access
- a determined white-box adversarial-example attacker (see §10.4)

### 10.2 Attack surfaces

- file intake (bytes, headers, metadata)
- rendering of any dynamic text (metadata values, file names, study free text, trials.json content, consent/debrief text)
- worker messages
- model and config loading
- IndexedDB contents
- CSV and zip exports
- clipboard copy
- URL parameters
- the study-pack folder
- the build and dependency chain
- hosting headers

### 10.3 Required controls (each must map to a test or a manual check in `SECURITY.md`)

#### C1: Content-Security-Policy

Set via `<meta http-equiv="Content-Security-Policy">` in all three HTML files, **and** as an HTTP header in `vite preview` and in `public/_headers`.

Production policy:
```
default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:;
connect-src 'self'; img-src 'self' blob: data:; style-src 'self'; font-src 'self';
manifest-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none';
require-trusted-types-for 'script'; trusted-types ort-policy
```
(Only via headers: `frame-ancestors 'none'`.)

- Explain every directive in a comment.
- If ONNX Runtime needs something extra (e.g. a `blob:` worker or a Trusted Types policy for its worker URL), add the **narrowest possible** exception. Never add a permissive default policy, and document the exception in `DECISIONS.md`.
- **Verify zero CSP violations in Chrome and Safari consoles.**
- Dev mode may need Vite's HMR (`ws:`); keep any relaxation **dev-only** and clearly separated.

#### C2: No HTML injection

- All dynamic content goes through `textContent` or the `el()` helper.
- ESLint must **ban**:
  - `innerHTML`, `outerHTML`, `insertAdjacentHTML`
  - `document.write`
  - `eval`, `new Function`
  - string arguments to `setTimeout` / `setInterval`
  - `javascript:` URLs
- Attributes are set only from an allowlist. `href` and `src` accept only same-origin paths or `blob:` URLs we created.

#### C3: Other security headers

In `vite preview` config and `public/_headers`:
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), usb=(), payment=(), interest-cohort=()`
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `Cross-Origin-Resource-Policy: same-origin`
- `frame-ancestors 'none'` (in the CSP header)

Document that GitHub Pages cannot set headers, so recommend Netlify or Cloudflare Pages if we host.

#### C4: Intake hardening

- magic-byte typing
- size, dimension and pixel limits checked **before** decode
- decode timeout
- bounded parsers with iteration and time caps
- no recursion on untrusted structures

#### C5: Worker protocol

- A typed, versioned message schema.
- The worker validates every incoming message (type, fields, sizes).
- The main thread validates every outgoing result: numbers must be finite and within [0, 1], arrays within expected lengths.
- Invalid messages are dropped and logged in dev only.

#### C6: Model and config integrity

- SHA-256 verification of model files (§6.3).
- Config files are imported at build time (bundled), not fetched at runtime. So thresholds and model hashes can't be swapped without rebuilding.
- **Runtime validation of config:** `ai > real`, all values within [0, 1], and models present.

#### C7: CSV and export safety

- Escape every cell: wrap in quotes, double internal quotes.
- **Formula-injection protection:** prefix a `'` if a cell starts with `=`, `+`, `-`, `@`, tab, or carriage return.
- Add a UTF-8 BOM.
- File names in exports come from a safe pattern, not from user input.

#### C8: Study-data integrity

- Each exported session includes the pack version, the order seed, and a SHA-256 of the session's JSON. That way, tampering after export is detectable by recomputing the hash. Document the limits: the local browser user can still alter data before export.
- **Consent/debrief/scenario text is rendered as plain text only.**
- `trials.json` is validated against a strict schema; unknown fields are rejected.

#### C9: URL parameters

- Ignore all URL parameters on the public page.
- In study and lab pages, accept only an allowlisted set with strict validation.

#### C10: Resource exhaustion

- One check at a time.
- Cancel buttons for long lab jobs.
- Evaluate processes images sequentially and releases memory between images.
- Hard caps on folder size (e.g. 5,000 files) with a clear message.

#### C11: Supply chain

- Dependency policy (§5.4), lockfile, `npm ci`, `ignore-scripts`.
- An allowed-dependency check script.
- `npm audit` in `npm run check`.
- No postinstall scripts.
- Record each dependency's purpose in `DECISIONS.md`.

#### C12: Honest claims

- Wording rules (§11) enforced by a unit test. The test scans `strings.en.ts` for banned words (real, fake, authentic, verified, safe, guaranteed, 100%, upload) and fails if found, apart from explicit, reviewed exceptions such as "doesn't prove it's real".

#### C13: Error handling

- User-facing errors never include stack traces, file contents or file names.
- Every error path returns the page to a usable state.

#### C14: Clipboard

- Only write text on an explicit user click.
- Never read the clipboard, except when the user pastes into the drop zone (the paste event).

### 10.4 Adversarial ML (honest position)

- Our models run client-side, so an attacker has white-box access and can craft images to flip verdicts. **We do not claim robustness against this.**
- **Mitigations (they raise the effort needed; they are not guarantees):**
  - two different architectures
  - multi-view stability check routing unstable inputs to CANT_TELL
  - thresholds with a can't-tell zone
  - unverified metadata can't create SIGNS or NO_SIGNS on its own
- The lab Evaluate page supports measuring the **flip rate** under simple perturbations, using the variants pages. Report these results in `SECURITY.md` as known limitations.

### 10.5 Security tests (automated, in `tests/security/`)

**XSS payloads rendered as text:** payloads such as `<img src=x onerror=alert(1)>`, `"><script>alert(1)</script>` and `javascript:alert(1)` must show as plain text, with no element created. Put them into:
- EXIF Software
- PNG text chunks
- XMP
- file names
- study free text
- `trials.json` scenario text
- consent text

**Fuzzing:** metadata, quality and intake parsers, and header-dimension readers get 2,000 seeded random, truncated and mutated buffers built from valid fixtures. They must never throw an uncaught error, and each must finish within its time budget.

**Specific cases:**
- **Polyglots and renamed files:** an HTML file, an SVG and a ZIP renamed to `.jpg` are all rejected.
- **Decompression bombs:** a PNG IHDR claiming 100000×100000, and a JPEG SOF claiming 60000×60000, are both rejected before decode.
- **CSV injection:** cells starting with `=`, `+`, `-`, `@` are escaped.
- **Combine logic:**
  - an unverified metadata claim can never produce SIGNS unless the detector verdict is SIGNS
  - metadata can never produce NO_SIGNS
  - unstable views give CANT_TELL
- **Integrity:** a model hash mismatch refuses to load (mock `fetch`); invalid config is rejected.
- **Worker protocol:** malformed messages are dropped.
- **Wording:** the banned-words test (C12).

**Manual checklist** (in `SECURITY.md` → "Pre-competition self red-team"), with steps and expected results for:
- CSP violations
- Network tab
- Wi-Fi off
- oversized and malformed files
- headers check (e.g. `curl -I` against `vite preview`)
- dependency audit
- storage inspection after checks
- clickjacking attempt (iframe embed blocked when headers are served)

---

## 11. Wording (put in `strings.en.ts`; product copy must follow this)

| Situation | Headline | Subtext |
|---|---|---|
| SIGNS | **Signs of AI found** | Our checks found signs that this image may have been made by AI. This is not proof. |
| CANT_TELL | **Can't tell** | We couldn't find reliable signs either way. |
| NO_SIGNS | **No signs of AI found** | This doesn't prove the image is real. Newer AI tools can go undetected. |
| ERROR | **Couldn't check this image** | (specific friendly reason, e.g. unsupported format, too large) |

**Use:** "Check an image", "Check another image", "See details", "How this works", "Runs in your browser".

**Never use:** "Upload", "Real", "Fake", "Authentic", "Verified", "Safe", "100%", "Guaranteed", "Detected as fake".

**Scores appear only in Details,** labelled "detector score (not an exact probability)".

---

## 12. Testing strategy

**Unit tests:**
- intake, metadata, quality, preprocess (with small known arrays), combine (full branch coverage), csv, hashing, the strings wording test
- Wilson intervals, threshold selection and the split-by-original function
- Latin square counterbalancing and the seeded shuffle
- trials schema validation

**Security tests:** §10.5.

**Model parity:** the Diagnostics page (manual, in-browser), because onnxruntime-web isn't run under Node in CI.

**`npm run check`** = eslint + `tsc --noEmit` + vitest + allowed-deps check + `npm audit --audit-level=high`.

**Coverage targets:**
- `combine.ts`: 100%
- `engine/`: ≥ 85%
- overall: ≥ 70%

---

## 13. Milestones and acceptance criteria

**Order of work:** M0 → M1 → M2 → M3 → M4 → M7 → M5 → M6 → M8 → (M9 stretch). Security controls C1–C2 and C11 are built in M0, not later.

| # | Milestone | Done when |
|---|---|---|
| M0 | **Setup:** repo, tooling, `.npmrc`, tsconfig strict, ESLint security bans, CSP meta tags, `el()` helper, strings file, allowed-deps script, empty pages, `docs/` skeleton | `npm run check` passes; a CSP-violation-free empty page loads in Chrome and Safari; `node_modules` size reported |
| M1 | **Models:** Colab notebook; I run it; files placed; `models.json` with hashes; worker loads models with hash verification; Diagnostics tab | All fixtures pass parity in Chrome and Safari; hash-mismatch test passes; timing reported |
| M2 | **Intake + metadata + quality** with unit, security and fuzz tests | All tests pass; bombs and polyglots rejected |
| M3 | **Views + combine + pipeline + result schema** | `combine.ts` at 100% coverage; one image goes through the whole pipeline in the browser |
| M4 | **Check page + How-this-works** complete, accessible, with final wording | Manual walkthrough by me; keyboard-only use works; ≤ 10 s per check reported; zero network requests during a check |
| M7 | **Security hardening pass:** headers in preview and `_headers`, Trusted Types, `SECURITY.md` full threat model, self red-team checklist executed and results recorded, audit clean | Checklist all green, or exceptions documented |
| M5 | **Lab:** Evaluate (with honest thresholds and robustness table) + Make variants | I can run a folder of 80 images and download the CSV, `summary.md` and `thresholds.json` |
| M6 | **Study mode + Study manager** with sample pack and analysis view | A full mock session completes; export CSV opens correctly in Excel/Sheets with no formula execution; analysis numbers are correct on the sample data |
| M8 | **Docs and handoff:** README (beginner setup, run, build, preview, host), ARCHITECTURE, MODELS (sources, licences, hashes, known limitations from the model cards), EVALUATION_GUIDE (how to build a fair test set: matched topics, fresh AI images from several tools, own phone photos, WhatsApp and screenshot variants, `manifest.csv` format), STUDY_GUIDE (ethics and consent reminders, how to run a session, debrief), PRIVACY_CHECK, SUMMARY (1 page for teammates: what it is, design decisions, how to run experiments, limitations, results placeholders), CHANGELOG; final size report | A teammate can set it up from README alone |
| M9 | **Stretch (only after M8):** full C2PA verification using the official Content Authenticity JS SDK, bundled locally (ask me before adding the dependency); a strictly scoped service worker for offline use when hosted; Hindi strings | Each stretch item has its own tests and docs |

**If time runs short,** protect M0–M4 and M7 first. Report clearly what is unfinished. Never ship a half-done security control that looks complete.

---

## 14. What I (the human) will do in parallel

- Run the Colab notebook when you tell me to.
- Collect **~40 AI images** (Gemini, ChatGPT, Meta AI, Microsoft Designer; freshly generated; topics matched to my photos) and **~40 of my own phone photos** (JPEG; no identifiable people without consent).
- Make **WhatsApp round-trip copies** and **screenshots** of all of them.
- Test in Chrome and Safari, and do the Wi-Fi-off test.

**Tell me early** the exact folder layout and `manifest.csv` format you expect (§8.2), so I can organise images while you build.

---

## 15. Definition of done (for this delivery)

1. The Check page gives honest three-way verdicts in 10 seconds or less, fully offline after first load, with zero network requests during checks and zero CSP violations in Chrome and Safari.
2. Lab Evaluate, Make variants, Diagnostics and Study manager work. Study mode runs a complete session and exports safe CSVs.
3. `npm run check` passes. Security tests and the fuzzing suite pass. `SECURITY.md` contains the threat model, the controls-to-tests map, the self red-team results, and the known limitations.
4. All docs in `docs/` are written for beginners. `SUMMARY.md` is ready to share with my team.
5. Final size report: `node_modules`, `public/models`, total project.

Start now: reply with your short plan and any spec concerns, then begin M0.
