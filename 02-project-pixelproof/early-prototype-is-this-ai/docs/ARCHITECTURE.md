# Architecture

> Status: **M0 skeleton.** Expanded as each milestone lands; completed in M8.

## Overview

```
Browser (everything happens here; no server receives anything)
│
├── index.html  Check page (public)      main thread UI
│      File → intake validation → metadata + quality (bounded parsers)
│      Decoded pixels ──────────► Detector Web Worker (onnxruntime-web, WASM)
│      ◄──────────────── per-model, per-view scores
│      combine() → Result → render (text only, via el())
│
├── study.html  participant flow         same engine; scripted or live results; IndexedDB for answers
└── lab.html    researcher tools         Diagnostics · Evaluate · Make variants · Study manager
```

## Folders
| Folder | Contents |
|---|---|
| `config/` | Bundled at build time: `models.json`, `thresholds.json`, `app.json`, `securityHeaders.ts` |
| `src/shared/` | `el()` safe DOM helper, strings, CSV, hashing, errors, logging |
| `src/engine/` | Detection pipeline (intake, metadata, quality, preprocess, combine, worker) |
| `src/pages/` | One folder per page; `common/` for shared page parts |
| `src/styles/` | Plain CSS (no inline styles; CSP forbids them) |
| `tests/` | `unit/`, `security/`, fixtures and helpers |
| `scripts/` | Node scripts: dependency gate, headless-Chrome check, runtime copy, self-test model |

## Detector worker (M1)

```
Page (main thread)                         Detector worker (src/engine/worker/)
detectorClient.ts                          detector.worker.ts
  new Worker(TrustedScriptURL)  ────────►    installs "ort-policy" (only /ort/…mjs may start threads)
  init {modelIds}               ────────►    config.ts → modelLoader.fetchVerified (same-origin, size cap, SHA-256)
                                ◄────────    progress…, ready {runtime, per-model status + actual hash}
  check {ImageBitmap, views}    ────────►    OffscreenCanvas → RGBA → [view 1: JPEG q85 at 85 %]
                                              preprocess.ts (Pillow-exact resize, normalise, NCHW)
                                              onnxruntime-web (WASM, up to 4 threads) → logits → P(AI)
                                ◄────────    result {per model: per view P(AI), logits}
  every reply checked by protocol.parseResponse; one request at a time; 60 s timeout; 1 restart
```

- onnxruntime's runtime files are served from `/ort/` (copied by `scripts/copy-ort.mjs`).
- `public/selftest/selftest.onnx` is a 260-byte model for the runtime self-test.

## Intake, metadata and quality (M2)

```
File ─► intake.acceptFile      size ≤ 25 MB → magic bytes (JPEG/PNG/WebP; HEIC tip) → declared size
         (no decoding yet)      from the header: ≤ 12,000 px a side, ≤ 40 MP
      ├─► metadata.readMetadata   EXIF / XMP / PNG text / C2PA marker → findings (claim | note)
      ├─► quality.assessQuality   too small · heavily compressed (JPEG table) · likely screenshot
      └─► intake.decodeAccepted   createImageBitmap (15 s timeout) → size must match header
                                  → downscale to ≤ 2048 px → ImageBitmap for the worker
```
All three read the file through the bounded readers in `src/engine/formats/`.

## One check, end to end (M3)

`src/engine/pipeline.ts` → `runCheck(file, deps)`:
1. models loaded and verified? (else ERROR)
2. intake → metadata → quality (all on the file's bytes, in memory)
3. decode (≤ 2048 px) → worker: view 0 + view 1 (JPEG q85, 85 %) × each model → P(AI)
4. `combine()` (pure; SPEC §7.5) → verdict + reasons
5. `CheckResult` (`src/engine/result.ts`, schemaVersion 1): verdict, headline, subtext, reasons, next steps, metadata findings, quality, per-model scores, thresholds used and their version, app/model versions, time. No image data, no file name.

## Content Credentials (added 2026-10-01)
If the metadata reader finds a C2PA marker, the pipeline sends a copy of the file's bytes to the worker, where the official c2pa-rs verifier (WebAssembly, preloaded at startup, offline) checks the signature against the bundled C2PA trust list and that the image is unchanged. `provenance.ts` summarises the report; only "trusted + made/edited with AI" reaches `combine()` as `checkedCredentials`, which sets "Signs of AI found".

## Key rules
- All dynamic text reaches the page through `el()` / `setText()` (C2).
- Only the worker imports onnxruntime-web; only the model loader may call `fetch`.
- Config is imported at build time, never fetched at runtime (C6).
