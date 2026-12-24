# PixelProof watermark harness

One DSP implementation (`packages/wm-core`), attacked by Python, judged by
pytest (PRD section 14). Results and decisions: [`REPORT.md`](REPORT.md).

```
harness/
  src/codec.ts        Node Codec for wm-core on CanvasKit (Skia WASM): decode, JPEG encode, mipmapped resize
  src/runner.ts       embed | detect | fp | timing | merge  (--jobs N forks shards and merges)
  src/synthetic.ts    deterministic 12 MP test image for timing
  py/fetch_corpus.py  Kodak-24 + picsum (Unsplash License) photos + procedural images, 50/50 split
  py/procedural.py    seeded photo-like generators (sky, text, night, shapes, landscape)
  py/attacks.py       every attack in the PRD 14 table (Pillow + NumPy)
  py/fp_set.py        synthetic >= 5,000-image unmarked set
  py/pipeline.py      orchestration: calib | eval | fp | timing
  py/report.py        aggregation -> out/report.csv, out/report.html, out/summary.json
  py/gen_dsp_vectors.py  SciPy / PyWavelets / zlib reference vectors -> spec/vectors/dsp/
  tests/test_gates.py pytest judge (G2 + gated attacks + quality floor + FP)
  data/  out/         corpus, FP set and every output (gitignored)
```

## Setup

```sh
cd harness
npm install                       # tsx, typescript, canvaskit-wasm, sharp (sharp is unused unless you swap the codec)
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python numpy scipy pywavelets pillow pytest
```

## Run everything

```sh
.venv/bin/python -I py/fetch_corpus.py            # ~200 images into data/corpus, data/split.json
.venv/bin/python -I py/pipeline.py calib --ladderA 10,13,16,20,24,28,32,40 --ladderB 6,8,10,12,14,16,20,24
.venv/bin/python -I py/pipeline.py eval           # protect() held-out set with A and B, all attacks, detect
.venv/bin/python -I py/pipeline.py fp             # build data/fp (5,200 unmarked) and detect with A and B
.venv/bin/python -I py/pipeline.py timing         # 12 MP synthetic, Node
.venv/bin/python -m pytest tests -q               # judge; writes out/report.{csv,html}, out/summary.json
```

`calib` embeds the *tuning* half at fixed rungs (ladder override flags only
affect that process) and attacks with WhatsApp-like, JPEG 70 and resize 1280;
`eval` runs the real `protect()` loop on the *held-out* half with the frozen
constants from `packages/wm-core/src/constants.ts`. `--jobs` defaults to
CPU count − 2.

Analysis helpers added with the S3 review:

```sh
.venv/bin/python -I py/pipeline.py matrix        # every image at every rung (+ protect's verify outcome) -> out/matrix; replay acceptance policies offline
npx tsx src/runner.ts detect ... --no-gain --no-resync   # ablate the detect-side gain search / screenshot resync
(.venv/bin/python -I py/make_fuzz_seeds.py; npx tsx src/fuzz-meta.ts --iters 5000)   # mutation fuzz of readMetadata / estimateJpegQuality / readExifOrientation on real headers
```

Single commands (from `harness/`):

```sh
npx tsx src/runner.ts embed  --scheme B --split heldout --protect --out out/marked/B --jobs 6
npx tsx src/runner.ts embed  --scheme A --split tuning --rung 3 --out out/x --ladderA 10,13,16,20,24,28,32,40
.venv/bin/python -I py/attacks.py --in out/marked/B --out out/attacked/B [--only whatsapp,jpeg70]
npx tsx src/runner.ts detect --scheme B --root out/attacked/B --manifest out/marked/B/manifest.json --out out/results/B --jobs 6
npx tsx src/runner.ts fp     --in data/fp --out out/results/fp --jobs 6
npx tsx src/runner.ts timing --out out/timing.json
```

Detect output (`out/results/<scheme>/results.json`, one row per file):
`attack, file, found, photoId, idCorrect, wrongId, rung, ber` (raw slot error
rate vs the re-encoded codeword), `berExpected` (lowest slot error rate vs the
true codeword over all rungs), `crcPassRungs`, `dhash`, `ms`.

## Notes

* **Codec.** CanvasKit's `full` build decodes and encodes JPEG in Node, so the
  harness uses Skia like the phone. EXIF orientation: the codec probes whether
  CanvasKit applied it and otherwise applies it with `wm-core`'s
  `applyOrientation`. Resize = mipmapped trilinear `drawImageRect`. It is still
  not the phone: CPU raster backend, a different libjpeg build, no Display P3.
* **Attacks** use Pillow (libjpeg, Lanczos), deliberately a *different* codec
  from the one `protect()` verifies with, as real WhatsApp will be.
* **WhatsApp-like = long edge 1600 + JPEG q60 is a placeholder** until the
  S3 field test; change `WHATSAPP_*` in `py/attacks.py` and
  `DEFAULT_WHATSAPP_SIM` in `wm-core/src/constants.ts` together.
* **DSP vectors.** `py/gen_dsp_vectors.py` writes `spec/vectors/dsp/*.json`;
  `packages/wm-core` tests load them.

## End-to-end check (live registry)

`./e2e.sh` starts two throwaway registries on temp databases and runs
`src/e2e.ts` (expected: `86/86 checks passed`, exit 0, then
`PASS server log contains no Photo ID`):

* **main** (`RATE_LIMIT_PROFILE=demo`): every flow. The demo profile multiplies
  the per-IP limits by 5, because one machine plays several phones.
* **limits** (default profile): only the explicit rate-limit checks (lookup
  burst of 20, the 5-per-hour onboarding limit), passed as `--limits-url`.

**What is real.** The check drives the app's own modules in Node: `api/client.ts`
(signing, `/v1/time` offset, retries, `Retry-After`), `crypto/keys.ts`,
`account/actions.ts`, `protect/pipeline.ts`, `check/pipeline.ts`,
`verify/decide.ts`, `verify/proofFile.ts`, `db/local.ts`. Only the native edges
are stand-ins, mapped in `tsconfig.json` paths: `src/e2e-native.ts`
(secure store, local auth, expo-crypto, SQLite via `node:sqlite`, file system,
AppState; several simulated phones A, B, L plus receivers R, R2) and
`src/e2e-skia.ts` (CanvasKit instead of react-native-skia). `src/e2e-net.ts`
wraps `fetch` to record exchanges and to simulate offline; `src/e2e-contract.ts`
checks every recorded response against `packages/proto/src/api.ts`.

**Flows covered.** Onboarding, protect, seal-only plus proof file (state 3 and
the "different file" note), hidden/named display and rename, replay, offline and
saved records, clock skew and a mid-session clock jump, recovery on a new phone,
voluntary key replace (CONTRACTS 2.1b), list paging and "Restore my list",
account deletion, rate limits. Proof files reach state 3 only when the key is
active now; a replaced or deleted key gives state 4 with `proof_key_replaced`.

**Determinism.** Corpus photos for different roles are chosen greedily so their
dHash distance is above 20, so `already_protected` cannot fire between creators.

**Semantics of the output.** `PASS`/`FAIL` lines are gated checks. `INFO` lines
are reported, not gated (double re-compression, M-07 two unlocks on key replace
which is by design, error codes the app shows generically). `KNOWN` lines (via
`known()` in `e2e.ts`) reproduce an open mismatch without failing the run, and
turn into `GONE` once it is fixed; when that happens convert the line into a
permanent `check()` regression test. There are currently none.
