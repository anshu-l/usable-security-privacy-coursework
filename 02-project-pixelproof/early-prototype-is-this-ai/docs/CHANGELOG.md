# Changelog

## 0.6.0: Checked Content Credentials (2026-10-01)
- Content Credentials (C2PA) are checked offline with the official c2pa-rs library against the official C2PA trust list. Trusted credentials saying "made/edited with AI" give "Signs of AI found", with the signer and tool named (e.g. OpenAI / ChatGPT). Untrusted or broken credentials remain unverified labels.
- Verifier preloaded during "Getting the checker ready", so checks still make zero network requests.
- Runtime files (onnxruntime-web, c2pa-wasm) are pinned by SHA-256 in `config/runtime.json`; the build stops if they don't match.
- New dependency: `@contentauth/c2pa-wasm` 0.13.2 (approved).

## 0.5.1: Content Credentials label + wording (2026-10-01)
- Reads the "made by AI" source type inside Content Credentials (C2PA) in JPEG, PNG and WebP as an unverified claim, so a ChatGPT image with intact metadata can no longer get "No signs of AI found".
- Wording: "No signs" mentions AI-edited photos; clearer HEIC tip; first-load note; error cards without "not proof"; duplicate result line hidden visually (still announced).

## 0.5.0: M4 Check page (2026-10-01)
- Public Check page: "Check an image" (file picker, drag-and-drop, paste), model loading with progress, one check at a time, result card (icon + headline + subtext, Why, What you can do, See details, footer), Check another image, Copy result summary.
- "How this works": three layers, limits, privacy, Wi-Fi-off invitation, detector credits and licences.
- First-visit intro (dismissal remembered in localStorage, nothing else stored).
- Accessibility: focus moves to the result, polite live announcements, keyboard-usable, visible focus, reduced motion, icon + text + colour.
- `docs/PRIVACY_CHECK.md`: full step-by-step verification guide.
- `browser-check --full` uses the Check page and fails on any network request during a check (0 measured).

## 0.4.0: M3 views, combine, pipeline (2026-10-01)
- `combine()`: SPEC §7.5 decision logic, 100 % test coverage (enforced), 5,000-case property tests of the metadata safety rules.
- `runCheck()`: the whole check from file to Result; every failure becomes a friendly ERROR result.
- Result record (schemaVersion 1) with no image data or file name.
- Lab: intake self-test (real browser decoding) and "Check one image (full pipeline)".

## 0.3.0: M2 intake, metadata, quality (2026-10-01)
- Intake: 25 MB limit, magic-byte typing (JPEG/PNG/WebP; HEIC tip), header size limits before decoding, 15 s decode timeout, decoded-size check, 2048 px downscale.
- Metadata findings: unverified AI claims (EXIF Software, generation settings, IPTC digital source type, XMP creator tool, PNG generator text), Content Credentials marker, camera info, no metadata, unreadable.
- Quality flags: too small, heavily compressed (best-match JPEG quality estimate), likely screenshot.
- Bounded readers for JPEG, PNG, WebP, EXIF and XMP.
- Security tests: polyglots and renamed files, decompression bombs, XSS in metadata, 2,000-case seeded fuzzing.

## 0.2.0: M1 models (2026-10-01)
- Colab notebook `colab/convert_models.ipynb`: pinned models and tools, ONNX export, int8 rule, 8 generated test images, `expected.json`, ready-made `models.json`, zip download.
- Detector Web Worker with onnxruntime-web (WASM, multi-threaded), runtime served from our own `/ort/`.
- Model files verified by size and SHA-256 before use; damaged files are refused.
- Pillow-exact preprocessing in TypeScript.
- Trusted Types policies for the detector worker and onnxruntime's threads; `worker-src` narrowed to `'self'`.
- Lab page with tabs; Diagnostics tab (runtime, self-test, model hashes, parity test, timing).
- `npm run browser-check`: headless Chrome check of pages and workers.

## 0.1.0: M0 setup (2026-09-30)
- Project tooling: Vite + TypeScript (strict), Vitest + jsdom, ESLint with security bans.
- Content-Security-Policy on all pages from one source of truth; security headers for `vite preview` and static hosts.
- Safe DOM helper `el()`, strings file with the banned-word test, CSV export helper with formula-injection protection, SHA-256 helpers.
- Supply-chain gate (`npm run deps:check`): allowed dependencies, exact versions, `.npmrc` settings, lockfile source and integrity.
- Empty Check, Study and Lab pages; docs skeleton.
