# @pixelproof/wm-core

Watermark DSP, dHash and JPEG/EXIF parsing for PixelProof. Pure TypeScript on
typed arrays: no runtime dependencies, no React / Skia / Node built-ins in
`src/`, only erasable TS syntax, all PRNG work in 32-bit integers
(`Math.imul`), so the same code runs on Hermes and in Node bit-for-bit.

* Public API: [`src/api.ts`](src/api.ts) (types + re-exports). Import from
  `@pixelproof/wm-core` (→ `src/index.ts`), which adds harness/debug exports.
* Spec: `docs/PRD.md` §8, `spec/CONTRACTS.md` §4–5. Harness results:
  `harness/REPORT.md`.

## Commands

```sh
npm install
npm test            # node:test via tsx (tsx --test test/*.test.ts)
npx tsc --noEmit    # typecheck (also: npm run typecheck)
```

Tests use the built-in `node:test` runner (same as `packages/proto`). Reference
vectors live in `spec/vectors/dsp/` and are regenerated with
`harness/.venv/bin/python harness/py/gen_dsp_vectors.py` (SciPy, PyWavelets,
zlib and an independent Python port of the PRNG / area-average / dHash).

## Algorithm (wm_version 1)

Both schemes share everything except the channel and the modulation rule.

1. **Working plane.** Area-average the oriented sRGB image to 512×512 (each
   output pixel = exact mean over its fractional footprint, separable,
   horizontal pass first). Scheme A uses R, scheme B uses
   `Y = 0.299R + 0.587G + 0.114B`. `embed` / `protect` refuse short edge < 512.
2. **DCT.** Orthonormal 2-D DCT-II (`scipy.fft.dctn(x, norm="ortho")`), via
   Makhoul's N-point FFT reordering with cached twiddles; two real rows share
   one complex FFT. Only the top-left 256×256 block is computed / kept.
3. **DWT.** One level db4, periodization (`pywt.dwt2(x, "db4",
   mode="periodization")`): `a[i] = Σ_j lo[j]·x[(2i+4−j) mod N]`, axis 0 then
   axis 1; returns `cA, cH, cV, cD` (128×128 each) in pywt's order (cH =
   high-pass along rows index). The inverse is the exact transpose.
4. **Payload** (CONTRACTS §4). `version(4)=1 ‖ photo_id(64) ‖ crc32(32)`, CRC
   = zlib CRC-32 over the 68 bits left-aligned in 9 bytes; XOR with the first
   100 bits of the `WHITEN_SEED` stream.
5. **Slots.** A seeded Fisher–Yates permutation (`PERM_SEED`) of the 32,768
   coefficients of cH1 (index 0–16383, row-major) then cV1 (16384–32767).
   Slot `s = bit·64 + r` (R = 64 repetitions) uses coefficient `perm[s]`;
   6,400 slots are used.
6. **Modulation** at the rung's strength (below).
7. **Back to pixels.** The slot changes go through the inverse DWT and the
   inverse DCT of the zero-padded block, giving a 512×512 difference plane.
   It is **pre-compensated** (4 Richardson iterations against the exact
   `AreaDown(BilinearUp(·))` operator for this image size, which is banded and
   separable) so that the detector's area-average sees the intended change
   instead of a low-passed one, then upsampled bilinearly (half-pixel centres,
   edge clamp) and added to R (A) or equally to R, G, B (B), rounded and
   clamped to 0–255.
8. **Detect** (blind). Plane → DCT block → DWT once. For every rung, sum the
   soft values of each bit's 64 slots, take signs, unwhiten, parse. Accept iff
   CRC passes, version = 1 and the ID is not all-0/all-1. The first accepting
   rung fixes the ID; among rungs decoding that same ID the one with the lowest
   raw slot error rate is reported as `rung` / `bitErrorRate` (error rate of
   hard slot decisions vs the re-encoded whitened codeword).
9. **Gain search** (scheme B, detect only, no wire change). Because the dither is
   `d = u·Δ`, a global gain `g` on the plane maps the embedder's lattice for Δ
   onto the lattice of `gΔ` with the same `u`. When no ladder rung decodes,
   `gainCandidates` scores a log grid of effective steps 7..34 (1% apart) with
   the blind statistic `S(Δ') = mean cos(4π(c/Δ' − u))` over the 6,400 slots
   (1 for any marked slot, ≈0 for unmarked), refines the best `GAIN_PEAKS` = 3
   non-nominal peaks to 0.25%, and CRC-checks only those. Reported as
   `DetectResult.gain` (effective step / nearest ladder step).
10. **Resync** (scheme B, detect only). If the whole image does not decode,
    `findPhotoRects` proposes a letterbox rectangle (rows/columns whose central
    span is one colour are bars; edges snapped exactly when the bar is a
    perfect constant, as in lossless screenshots) and a texture-based one (photo
    in a UI). The letterbox rectangle is refined with the same `S` statistic
    (exhaustive ±1 or ±2 px on each edge pair, then ±0.5 / ±0.25 px) because the
    peak is narrower than a pixel; the plane is area-averaged over that real-
    valued rectangle (`areaPlane(..., region)`). The result carries
    `DetectDetail.resync` (the rectangle).

   **False-positive bound.** CRC is the only acceptance test; every statistic
   above only chooses *where* to attempt it. Attempts per image: whole image
   4 ladder + 3 gain peaks = 7; letterbox rectangle as found + refined = 14;
   one texture rectangle = 7; total ≤ 28 (35 with two letterbox candidates),
   i.e. ≤ 8.2 × 10⁻⁹ per image at 2⁻³² per attempt, plus the all-0/all-1 ID and
   version checks. Measured: 0 CRC passes in 5,200 unmarked images
   (harness/REPORT.md).

### PRNG

`xoshiro128**` seeded by four `splitmix32` outputs. Bits are taken MSB-first
from each 32-bit word; `below(n)` uses rejection sampling; floats are
`u32 / 2^32`. Seeds (`src/constants.ts`):

| Constant | Value | Use |
| --- | --- | --- |
| `WHITEN_SEED` | `0x50585731` ("PXW1") | 100 whitening bits |
| `PERM_SEED` | `0x50585031` ("PXP1") | slot → coefficient permutation |
| `DITHER_SEED` | `0x50584431` ("PXD1") | per-slot QIM dither `u ∈ [−0.5, 0.5)`, `d = u·Δ` |

### Scheme A — threshold on red (paper / B3)

* bit 1: if `|c| < T+F`, set `|c| = T+F` (sign kept, 0 → +).
* bit 0: if `|c| > T−F`, set `|c| = T−F` (sign kept) — **unless** that move
  would exceed `A_MAX_MOVE·T`, in which case the slot is left alone.
* soft value `clip(|c| − T, ±A_SOFT_CLIP·T)`.
* `F = F_RATIO·T = 0.25·T`.

Two deviations from a literal reading of B3, both for G1 sign-off:

1. **Scaling.** With the orthonormal DCT, slot magnitudes in cH1/cV1 of the
   low-frequency block run from ~0.5 (median ≈ 5) to several hundred near
   DC, so T is in orthonormal-DCT units of the 0–255 red plane, not the B3
   1–100 "strength" range. See the ladder table below.
2. **Capped moves.** Forcing every large bit-0 coefficient down to `T−F`
   costs about 36 dB PSNR at *any* T (the top ~1% of slots, near DC, dominate
   the error), which fails the 40 dB floor before robustness is even
   considered. Leaving moves larger than `A_MAX_MOVE·T` undone and clipping
   soft values lets the 64× repetition absorb those slot errors.

### Scheme B — dither QIM on luma

`c' = Δ·round((c − d − bΔ/2)/Δ) + d + bΔ/2`, `d = u·Δ`; change ≤ Δ/2. Soft
value: with `t = frac((c − d)/Δ)`, `min(t, 1−t) − |t − 0.5|` (> 0 → bit 1).

### Ladders and protect schedule

Calibrated on the **tuning half only** (harness/REPORT.md): each candidate
strength was embedded at a fixed rung on 104 images and attacked with
WhatsApp-like, JPEG 70 and resize 1280.

| Scheme | Ladder (orthonormal-DCT units) | Plane | `protect()` rounds use rungs |
| --- | --- | --- | --- |
| A | T = 10, 13, 16, 20, 24, 28, 32, 40 (F = 0.25 T) | red | 3, 5, 6, 7 (T = 20, 28, 32, 40) |
| B | Δ = 12, 14, 16, 20 | luma | 0, 1, 2, 3 |

Why not B3's 1–100: slot magnitudes are ~0.5–5 for most coefficients and up to
several hundred near DC, so a T of 1–5 is below the JPEG noise floor (slot
noise after WhatsApp-like is ~1.6 rms for luma and ~8 rms for red) and 1–100
spans both "invisible and useless" and "visible". The useful band, found
empirically, is T = 20–40 for A (and A still needs `A_MAX_MOVE`) and Δ = 12–20
for B. B's Δ=24 was dropped because it pushed SSIM below 0.98 on a tuning
image; Δ<12 is below 90% recovery.

**Chosen scheme: B** (`DEFAULT_SCHEME = 'B'`). A cannot meet the 40 dB floor and
90% WhatsApp-like recovery together on this corpus.

### `protect()`

1. Refuse short edge < 512; cap the long edge at 4096 with `codec.resizeLongEdge`.
2. Reference = decode(encodeJpeg(unmarked, 92)).
3. For each round (≤ 4) at the next rung of `PROTECT_RUNGS_*`:
   embed → JPEG 92 → decode; **mark cost** = PSNR(marked JPEG, reference);
   below `minPsnrDb` (40) ends the loop (`quality-floor`, stronger rungs only
   cost more); detect on the exact bytes; simulate WhatsApp
   (`resizeLongEdge(1600)` → JPEG 60 → decode) and detect again. Both must
   return the same Photo ID. A round passes outright only if the simulated
   copy's raw BER ≤ `VERIFY_MAX_BER`; if no round does, the passing round with
   the **lowest** simulated-copy BER is returned (the first version kept the
   weakest one, which made a stricter margin lower recovery, see REPORT).
   Transparent pixels are flattened onto white first (`flattenAlpha`).
4. `await` a `setTimeout(0)` between stages; `onProgress(stage, round)`.

## Other exports

| Function | Notes |
| --- | --- |
| `dhash64(img)` | CONTRACTS §5: luma, area-average to 9×8, `Y[r][c] > Y[r][c+1]`, row-major, MSB first, 16 hex |
| `hamming64(a, b)` | popcount of XOR, throws on non-hex |
| `estimateJpegQuality(bytes)` | luma DQT (Tq = 0, 8- or 16-bit) vs IJG Annex K scaled for q = 1..100, nearest in L1; `null` without a JPEG luma table |
| `readExifOrientation(bytes)` | JPEG APP1, PNG `eXIf`, WebP `EXIF`, HEIC (scan for `Exif\0\0` + TIFF in the first 1 MB); 1 when absent |
| `readMetadata(bytes)` | format sniffing (JPEG / PNG / WebP / HEIF brands; AVIF → unknown), EXIF present, GPS IFD present and non-empty, Make, Model |
| `applyOrientation(img, o)` | all 8 EXIF orientations; unknown values → copy |
| `photoIdFromBytes(bytes)` | first 8 bytes → hex; throws on short input or all-0/all-1 |
| `psnr(a, b)` | over R, G, B; `Infinity` when identical |
| `ssim(a, b)` (extra) | mean SSIM on Rec. 601 luma, 11-tap Gaussian σ = 1.5 |
| `detectDetailed(img, scheme, expectedId?)` (extra) | per-rung trace and BER vs a known ID, for the harness / "Why this result?" |

All byte parsers wrap their work in `try/catch`, bound every offset and loop,
and return defaults on malformed input (fuzzed in `test/meta.test.ts`).

## Known limits

Crops, rotations and flips move the grid and fail (a known-geometry crop
experiment recovered nothing, REPORT.md). Screenshots recover only when the
photo is a letterboxed rectangle (bars, status/action bars); photos inside a
chat bubble or with an arbitrary UI do not. Global gain / contrast / gamma-like
edits are handled by the gain search; clipping (brightness above ~+20%) and
histogram equalisation are not. See PRD §8.
