# Is This AI?

A private, in-browser checker for whether an image **may** be AI-generated.
Everything runs inside your browser, and **your image never leaves your device**. The browser's own security rules (Content-Security-Policy) block every outside request during a check.

It gives one of three honest answers:

| Answer | Meaning |
|---|---|
| **Signs of AI found** | Trusted Content Credentials say "made with AI", or both detectors agree strongly |
| **Can't tell** | The evidence is weak, mixed, or the image quality is too low to judge |
| **No signs of AI found** | Nothing suggests AI, which is **not** proof that the image is real |

---

## How it works

Each check combines three independent layers (details in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)):

1. **Content Credentials (C2PA).** Tools like ChatGPT sign their images with a "made by AI" label. We verify the signature offline with the official [`c2pa-rs`](https://github.com/contentauth/c2pa-rs) library (WebAssembly) against the official C2PA trust list.
2. **Metadata.** EXIF, XMP, IPTC and PNG text are read with bounded, fuzz-tested readers. Examples: AI-tool names, generation settings, camera info. These are treated as *unverified* hints only.
3. **Two AI-image detector models**, run locally with [`onnxruntime-web`](https://onnxruntime.ai/):
   - **SigLIP detector**: [`Ateeqq/ai-vs-human-image-detector`](https://huggingface.co/Ateeqq/ai-vs-human-image-detector) (Apache-2.0)
   - **Swin detector**: [`Smogy/SMOGY-Ai-images-detector`](https://huggingface.co/Smogy/SMOGY-Ai-images-detector) (CC-BY-NC-4.0, non-commercial)

   The two models use different architectures, so their mistakes are less likely to coincide. Strong disagreement between them gives "Can't tell". Each model file is checked by SHA-256 before use.

There is no server and no API: after the first load, the checker works with Wi-Fi turned off.

## Pages

| Page | Who it's for |
|---|---|
| `/` **Check** | Anyone: pick, drop or paste an image and get an answer with an explanation |
| `/study.html` | Participants in a user study |
| `/lab.html` | Researchers: diagnostics, evaluation on a folder of images, degraded variants. It isn't linked from the public page. |

---

## Setup

### 1. What you need

- **Node.js 24 LTS**. Check with `node -v`, which must print `v24.x`.
  ```sh
  brew install node@24
  brew link --overwrite --force node@24
  ```
  Or download the LTS installer from [nodejs.org](https://nodejs.org).
- Nothing else is needed: no Python, no Docker.

### 2. Install

```sh
git clone https://github.com/anshu-l/is_it.git
cd is_it
npm ci          # installs exactly the versions in package-lock.json (install scripts disabled in .npmrc)
```

### 3. Get the model files (not in git)

The two converted models are about 700 MB together, so they are **not** in this repository.

1. Open [`colab/convert_models.ipynb`](colab/convert_models.ipynb) in Google Colab and run it. Instructions are in its first cell.
2. Unzip `is-this-ai-models.zip` and copy `public/models/ateeqq/` and `public/models/smogy/` into `public/models/`.
3. Verify: run `npm run build && npm run preview`, open `/lab.html`, then use **Load and verify models** and **Run parity test**.

The app refuses to use a model file whose SHA-256 doesn't match [`config/models.json`](config/models.json). Full details are in [`docs/MODELS.md`](docs/MODELS.md).

### 4. Run

```sh
npm run dev     # open the address it prints, e.g. http://localhost:5173/
```

---

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm run check` | **Run before every commit.** Lint, type-check, tests with coverage, dependency gate and security audit |
| `npm test` | Unit and security tests (Vitest) |
| `npm run build` | Production build into `dist/`; stops if runtime file hashes don't match `config/runtime.json` |
| `npm run preview` | Serves `dist/` **with the real security headers**. Use this for privacy and security checks |
| `npm run browser-check` | With `preview` running: opens every page in headless Chrome and fails on any security error or outside request. `-- --full` also runs the models |
| `npm run deps:check` | Supply-chain gate: only allowed, exactly pinned dependencies from the npm registry |

## Project layout

| Path | What |
|---|---|
| `src/engine/` | The checker: intake, metadata, quality, detector worker, `combine()` decision logic, pipeline |
| `src/lab/` | Evaluation maths (rates, Wilson intervals, AUC, honest thresholds) and variant generation |
| `src/pages/` | Check, Study and Lab pages |
| `src/shared/` | Safe DOM helper `el()`, strings, CSV export, hashing, storage |
| `config/` | Models, thresholds, app version, security headers, runtime hashes, C2PA trust list |
| `tests/` | `unit/` and `security/` tests (polyglots, decompression bombs, XSS, fuzzing) |
| `colab/` | Notebook that converts the models to ONNX |
| `docs/` | All documentation (see below) |
| `SPEC.md` | The full build specification |

## Documentation

| Doc | Contents |
|---|---|
| [`docs/SUMMARY.md`](docs/SUMMARY.md) | One-page summary for teammates |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the pieces fit together |
| [`docs/MODELS.md`](docs/MODELS.md) | Model sources, licences, hashes, conversion results, known limitations |
| [`docs/EVALUATION_GUIDE.md`](docs/EVALUATION_GUIDE.md) | How to build a fair test set of AI and real images |
| [`docs/STUDY_GUIDE.md`](docs/STUDY_GUIDE.md) | Running a user study: ethics, consent, sessions, debrief |
| [`docs/PRIVACY_CHECK.md`](docs/PRIVACY_CHECK.md) | Verify for yourself that images never leave the device |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Threat model and security controls |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Every design decision and why |
| [`docs/CHANGELOG.md`](docs/CHANGELOG.md) | Version history |

---

## Status

| Milestone | State |
|---|---|
| M0 Setup · M1 Models · M2 Intake/metadata · M3 Pipeline · M4 Check page · Content Credentials | ✅ Done |
| M5 Lab: Evaluate + Make variants | 🚧 In progress. Evaluation logic and tests are done; lab tabs are still being wired up |
| M6 Study mode · M8 Docs and handoff | ⏳ To do |

**Next step:** collecting the evaluation set: about 40 fresh AI images (Gemini, ChatGPT, Meta AI, Microsoft Designer) matched by topic with about 40 of our own phone photos, plus WhatsApp and screenshot copies. See [`docs/EVALUATION_GUIDE.md`](docs/EVALUATION_GUIDE.md). Test images are never committed.

## Limitations

- Detectors are trained on specific generators. **Newer AI tools can go undetected**, and accuracy drops after compression (WhatsApp), resizing or screenshots.
- Not designed for partly AI-edited photos or digital art.
- Scores are not calibrated probabilities.
- Content Credentials are easily stripped (screenshots, messaging apps), so their absence proves nothing.

## Hosting

Use a host that can send security headers, such as **Netlify** or **Cloudflare Pages** (both read `public/_headers`). GitHub Pages can't send custom headers, so some protections would be missing. See [`docs/SECURITY.md`](docs/SECURITY.md).

## Licence

The code in this repository is released under the [MIT Licence](LICENSE).

The detector models are **not** included in this repository and keep their own licences:
- SigLIP detector (`Ateeqq/ai-vs-human-image-detector`): Apache-2.0
- Swin detector (`Smogy/SMOGY-Ai-images-detector`): **CC-BY-NC-4.0, non-commercial only**

If you use this project commercially, replace or remove the Swin detector.
