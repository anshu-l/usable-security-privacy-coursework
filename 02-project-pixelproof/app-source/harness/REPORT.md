# Watermark harness report (S3, wm_version 1)

Measured by `harness/` on 2026-10-19, Node v24 (arm64), CanvasKit codec, Pillow attacks.
Raw numbers: `harness/out/{report.csv,report.html,summary.json}` (gitignored; regenerate with the README commands).

## Decision

**Scheme B (dither QIM on luma Y), `DEFAULT_SCHEME = 'B'`, ladder Δ = [12, 14, 16, 20], R = 64.**

PRD 8 rule: among schemes that meet the quality floor, higher held-out WhatsApp-like recovery wins.
B: 104/104 protected, 100.0% recovery, PSNR min 44.29 dB, SSIM min 0.9839 (floor met by all images).
A: 90.4% recovery but 2 images hit the quality floor, 6 were "not detectable", and 3 of 96 protected images fall below SSIM 0.98 (min 0.9742), so A does not meet the floor.
**G2 is met by B** (measured on synthetic/placeholder conditions, see caveats).

## Setup

* Corpus: 208 images = Kodak-24 (r0k.us), 160 picsum.photos photos (Unsplash License, 3000 px long edge), 24 procedural images. Split 50/50 by source, deterministic (SHA-256 of file name): 104 tuning, 104 held-out. The tuning set was used for calibration only.
* Embedding on held-out: real `protect()` loop (JPEG q92, max 4 rounds, WhatsApp-sim 1600 px + q60, floor 40 dB), CanvasKit codec.
* Attacks: Pillow/libjpeg (a different JPEG implementation from the verify codec). **WhatsApp-like = long edge 1600 (Lanczos) + JPEG q60 is a placeholder** until the field test.
* Recovery = correct Photo ID / all 104 held-out images (a protect failure counts as a miss).

## Calibration (tuning set, fixed rung, 104 images)

| Scheme | strength | PSNR med / min (dB) | SSIM min | WhatsApp-like | JPEG 70 | resize 1280 |
| --- | --- | --- | --- | --- | --- | --- |
| B | Δ=6 | 55.9 / 47.6 | 0.9954 | 72.1% | 86.5% | 95.2% |
| B | Δ=8 | 53.5 / 46.3 | 0.9936 | 86.5% | 92.3% | 99.0% |
| B | Δ=10 | 52.1 / 45.5 | 0.9922 | 90.4% | 99.0% | 100% |
| B | Δ=12 | 51.0 / 45.0 | 0.9909 | 98.1% | 100% | 100% |
| B | Δ=14 | 50.0 / 44.6 | 0.9889 | 99.0% | 100% | 100% |
| B | Δ=16 | 49.1 / 44.1 | 0.9865 | 100% | 100% | 100% |
| B | Δ=20 | 47.6 / 43.4 | 0.9813 | 100% | 100% | 100% |
| B | Δ=24 | 46.2 / 42.7 | 0.9759 | 100% | 100% | 100% |
| A | T=10 | 49.9 / 42.8 | 0.9890 | 0.0% | 8.7% | 10.6% |
| A | T=13 | 48.1 / 42.2 | 0.9878 | 1.0% | 53.8% | 48.1% |
| A | T=16 | 46.6 / 41.6 | 0.9867 | 8.7% | 73.1% | 68.3% |
| A | T=20 | 45.0 / 41.1 | 0.9855 | 31.7% | 82.7% | 79.8% |
| A | T=24 | 43.7 / 40.4 | 0.9842 | 57.7% | 85.6% | 89.4% |
| A | T=28 | 42.5 / 39.8 | 0.9811 | 73.1% | 90.4% | 92.3% |
| A | T=32 | 41.5 / 39.2 | 0.9768 | 78.8% | 91.4% | 93.3% |
| A | T=40 | 39.6 / 37.7 | 0.9680 | 90.4% | 94.2% | 97.1% |

(Exploration runs that led here: A with literal B3 moves gave ~36 dB PSNR at every T, hence `A_MAX_MOVE`; T below ~12 and Δ below ~4 give BER near 0.5 after WhatsApp-like. Channel matters: red-plane slot noise after WhatsApp-like is ~5x the luma noise because of 4:2:0 chroma and coarse chroma quantisation.)
Ladder values 10..40 (A) and 12..20 (B) were frozen; A needs T≈40 for 90% which already violates the 40 dB floor, so no A configuration found passes both. R was fixed at 64 and not varied.

## Held-out results (recovery % of all 104 held-out images)

| Attack | Treatment | A | B |
| --- | --- | --- | --- |
| none (q92) | gate | 92.3 | 100 |
| JPEG 90 / 80 / 70 | gate | 92.3 / 92.3 / 91.3 | 100 / 100 / 100 |
| JPEG 60 / 50 | report | 92.3 / 90.4 | 100 / 100 |
| resize 2048 / 1600 / 1280 | gate | 92.3 / 92.3 / 92.3 | 100 / 100 / 100 |
| resize 1024, scale 0.75, scale 0.5 | report | 92.3, 91.3, 87.5 | 100, 100, 99.0 |
| **WhatsApp-like SD (G2)** | **gate** | **90.4** | **100** |
| WhatsApp HD-like | report | 92.3 | 100 |
| Instagram-like (1080 px, q75) | report | 66.3 | 100 |
| Double WhatsApp-like | report | 90.4 | 100 |
| PNG / WebP 80 | report | 92.3 / 88.5 | 100 / 100 |
| noise σ 2 / 5 / 10 | report | 92.3 / 92.3 / 92.3 | 100 / 100 / 87.5 |
| blur 0.5 / 1.0 | report | 91.3 / 90.4 | 100 / 97.1 |
| brightness ±10% | report | 91.3 / 92.3 | 100 / 100 |
| contrast ±10% | report | 92.3 / 92.3 | 100 / 100 |
| screenshot, crop 5/10%, rotate 1/5°, flip | expected fail | 0 | 0 |

Wrong IDs: 0 for both schemes under every attack. Median raw slot BER after WhatsApp-like: B 0.048, A 0.295.

## Mark cost and protect loop (held-out)

| | A | B |
| --- | --- | --- |
| protected | 96/104 (6 not-detectable, 2 quality-floor) | 104/104 |
| PSNR min / p5 / median (dB) | 40.06 / 40.48 / 42.50 | 44.29 / 45.15 / 51.06 |
| SSIM min / p5 / median | 0.9742 / 0.9827 / 0.9954 | 0.9839 / 0.9883 / 0.9975 |
| rung chosen | T=20: 18, 28: 54, 32: 17, 40: 7 | Δ=12: 87, 14: 1, 16: 11, 20: 5 |
| mean rounds | 3.6 | 1.37 |

Cost is measured as marked-JPEG vs unmarked-JPEG at q92.

## False positives

5,200 unmarked images (`harness/data/fp`), both schemes, all rungs: **0 detections, 0 CRC passes, 0 wrong IDs** (A and B).
**This set is synthetic, not a licensed public photo set:** 70% are random crops (35-100%), rescales (512-2000 px), flips/rotations, brightness/contrast jitter and JPEG/PNG/WebP re-encodes of the corpus photos (so correlated), 30% are procedural textures. It supports "no CRC pass in 5,200 trials", consistent with the 2^-32 per-rung design bound; it is weaker evidence than 5,000 independent photos.

## dHash threshold

Hamming distance between the dHash of the protected file and its WhatsApp-like copy (A and B pooled, n=200 held-out copies): median 0, 99% within **tau = 11**, max 13 (0:169, 1:23, 2:2, 3:1, 9:1, 10:1, 11:1, 13:2). Recommended tau = 11 for the app's "same picture" test on WhatsApp-like copies; the long tail (9-13) is 5 of 200 copies (cause not investigated). Unrelated-image distances were not measured here, so the false-match side of tau is untested; re-measure after the real field test.

## Timing (Node, 4000x3000 synthetic, best of 3, one core)

| | A | B |
| --- | --- | --- |
| embed | 187 ms | 216 ms |
| decode (CanvasKit) | 133 ms | 133 ms |
| detect | 62 ms | 46 ms |
| check (decode + detect) | 195 ms | 179 ms |
| full protect() | 1.8 s (not ok, 2 rounds) | 1.2 s (ok, 1 round) |
| dHash | 31 ms | |

Rough proxy only: V8 on an M-series Mac with Skia WASM; Hermes on a mid-range Android will be several times slower (PRD target check <= 5 s, protect <= 10 s must be re-measured on a phone).

## Caveats

1. Photos are Kodak/picsum (already-compressed web images, several only 768x512) and procedural images, not phone shots; Display P3, night and portrait phone captures are not covered.
2. WhatsApp parameters are a placeholder (1600 px, q60, Lanczos, Pillow). Real WhatsApp may differ (resampler, quality, chroma, metadata); the margin is Δ=12 giving BER 0.05 vs the ~0.2 verify threshold, but the field test decides. Re-run calibration after it.
3. Node CanvasKit codec is not the phone's Skia build; parity must be checked by the on-phone self-test.
4. The tuning/held-out split is by source group; images from the same source share content statistics.
5. The false-positive set is synthetic and correlated (see above).
6. B is weak against heavy noise (sigma 10: 87.5%) and mildly against blur 1.0; A's 90.4% is borderline on the same gate. Neither survives geometric attacks (expected).
7. DCT/DWT/CRC/PRNG/dHash are verified against SciPy/PyWavelets/zlib/Python ports (`spec/vectors/dsp/`), but not on Hermes.

---

# Deep review (S3 review): findings and changes

All numbers: held-out split (104 images), scheme B, `VERIFY_MAX_BER = 0.12`, same delta ladder, wire format unchanged (`WM_VERSION` stays 1). Photos are Kodak, picsum and procedural (no phone shots) and the WhatsApp parameters are still placeholders: re-run everything after the real field test.

## Final G2
| Gate | Result |
| --- | --- |
| WhatsApp-like recovery (>= 90%) | 104/104 = 100% (Wilson 95% CI 96.4-100) |
| Gated attacks (none, JPEG 90/80/70, resize 2048/1600/1280) | 100% each |
| False positives (0 in >= 5,200) | 0 detections, 0 CRC passes, 0 wrong IDs, with gain search and resync active |
| Wrong IDs under any attack | 0 |
| PSNR (>= 40 dB) | min 43.67, p5 44.54 |
| SSIM (>= 0.98) | min 0.9817, p5 0.9861 |
Scheme A is unchanged (WhatsApp 91.3%, min SSIM 0.9733: still fails the SSIM floor), so B stays the default.

## 1. VERIFY_MAX_BER anomaly
A stricter margin lowered JPEG50/blur recovery because of protect()'s fallback: when no rung met the margin it kept the FIRST passing round (the weakest rung). Seven noisy images then fell back to rung 0 (simulated-copy BER 0.30) instead of rung 2-3. Ruled out: rung aliasing (detected rung = embedded rung in 416/416 cases) and noise (paired, deterministic replay; reproduces both earlier runs exactly). Fix: protect() now returns the passing round with the LOWEST simulated-copy BER.

| Policy (rungs 0/1/2/3 chosen) | JPEG50 | blur 1.0 | noise10 |
| --- | --- | --- | --- |
| BER <= 0.20, old fallback (baseline) 87/1/11/5 | 104 | 101 | 91 |
| BER <= 0.12, old fallback (regression) 87/6/1/10 | 99 | 97 | 92 |
| **BER <= 0.12, new fallback (shipped) 80/6/1/17** | 104 | 103 | 94 |
| BER <= 0.08 / 0.15, new fallback | 104 / 104 | 103 / 103 | 94 / 92 |
Soft-margin criteria pick the same images as raw BER. Decision: keep 0.12. Cost: more images at the strongest rung (17 vs 5 of 104). protect() gates PSNR only; SSIM is checked only by the harness.

## 2. Gain sensitivity (fixed, detect-side only)
The dither is d = u*delta, so a global gain g maps the embedder's lattice onto the lattice of g*delta with the same u. When the ladder fails, detect scans a log grid of steps 7-34 with the blind statistic S = mean cos(4*pi*(c/step - u)), refines the best 3 non-nominal peaks and CRC-checks only those (false-positive bound 7 x 2^-32 per image).
Held-out (recovered of 104, reported only): brightness -20/-30: 104/104; +20/+30: 99/86; contrast -20/-30: 104/104; +20/+30: 104/102; gamma 0.8/1.2: 104/104; Instagram-like clarendon/warm/fade: 104 each; saturation +-30 and grayscale: 104; auto-contrast 103; equalize 24 (fails).
Still fails: brightness above ~+20% and contrast +30% (clipping destroys information) and histogram equalisation (non-linear). Rejected: rational dither modulation (changes wire format and every existing mark), DC/cA1 gain estimate (broken by clipping).

## 3. Screenshots
New `src/resync.ts` (scheme B, runs only after whole-image detect fails): finds the letterbox rectangle, snaps edges, refines +-1-2 px then 0.25 px with the same CRC-free statistic (at most 28 CRC attempts x 2^-32 per image; measured 0 CRC passes in 5,200).
Held-out: screenshot 103/104, screenshot_ui (status bar + action bar) 103/104, screenshot forwarded through WhatsApp 26/104, screenshot inside a chat (bubble) 0/104. Cost ~0.5 s in Node per screenshot, ~2 s for a failing letterboxed image. Screenshots with fractional or GPU-filtered edges are untested; the screenshot simulations are synthetic.

## 4. Crop and rotation
Not achievable with this design: lattice score at the true crop geometry is 0.00-0.05 (noise) because the global DCT depends on the removed content. Only tiling the mark could fix it. Crop, rotate and flip stay at 0%.

## 5. Code review
Memory at 4096x3072: no full-size Float64 buffers; protect() peak ~155 MB above baseline (~3 RGBA copies) after freeing `marked` early. Alpha PNGs are now flattened onto white (the RGB under transparent pixels used to leak into the JPEG). Clamping on pure white/black still decodes. Parser fuzz (`src/fuzz-meta.ts`, 20,000 mutated JPEG/PNG/WebP/HEIC inputs): 0 throws. Hermes parity of the new Math.cos/exp paths is untested; `spec/vectors/dsp/gain.json` pins a Python reference.

## API additions (additive)
`DetectResult.gain?: number | null` (1 = unedited); extra exports `flattenAlpha`, `gainCandidates`, `findPhotoRects`, `refineRect`. Detect on a failing photo is slower on Hermes (about +50 ms gain scan in Node, +0.5-2 s when a letterbox is found): the checking spinner must tolerate several seconds on slow phones. Pooled dHash tau is now 12 on the new run (app and server use 11).
