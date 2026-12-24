# Models

> Status: **M1 done (2026-10-01).** Models converted in Colab, installed, verified and parity-tested in Chrome. Safari parity still to be checked manually.

## 1. The detectors

| Id | Source (pinned commit) | Architecture | Labels (AI class) | Licence | Role |
|---|---|---|---|---|---|
| `ateeqq` | [`Ateeqq/ai-vs-human-image-detector`](https://huggingface.co/Ateeqq/ai-vs-human-image-detector) @ `60e82406916921b823616bee33397baab38af3f0` | SigLIP vision encoder + classifier (~93M params) | `ai` (0), `hum` (1) → **0** | Apache-2.0 | Primary |
| `smogy` | [`Smogy/SMOGY-Ai-images-detector`](https://huggingface.co/Smogy/SMOGY-Ai-images-detector) @ `fb9aadb85642d707f05b40191689d60f75b9a3e6` | Swin-Base (~87M params) | `artificial` (0), `human` (1) → **0** | CC-BY-NC-4.0 (non-commercial) | Primary |
| `lpx55-1` | `LPX55/detection-model-1-ONNX` | already ONNX, unvetted | — | see repo | Fallback only, not used |
| `lpx55-2` | `LPX55/detection-model-2-ONNX` | already ONNX, unvetted | — | see repo | Fallback only, not used |

The "AI" class is found automatically (SPEC §6.5): the label whose first word is one of *ai, artificial, fake, generated, synthetic*. The index is stored in `config/models.json` and checked again every time the app loads. Ambiguous labels fail loudly.

### Why two different architectures
Their mistakes are less likely to coincide. When they disagree strongly, the result is "Can't tell" rather than a confident wrong answer.

### Considered and rejected
- **`Bombek1/ai-image-detector-siglip-dinov2`**: loading it requires running the author's own Python code and a pickled checkpoint. Pickle files can run arbitrary code when loaded, and the conversion is too heavy for our constraints.

## 2. Preprocessing (from each model's `preprocessor_config.json`)

| | ateeqq | smogy |
|---|---|---|
| Resize | exactly 224 × 224, **bilinear** | exactly 224 × 224, **bicubic** |
| Centre crop | none | none |
| Rescale | × 1/255 | × 1/255 |
| Normalise | mean 0.5, std 0.5 (→ range −1…1) | ImageNet mean (0.485, 0.456, 0.406), std (0.229, 0.224, 0.225) |
| Tensor | float32, NCHW `[1, 3, 224, 224]`, input `pixel_values`, output `logits` | same |

The browser reproduces Pillow's resize maths exactly (`src/engine/preprocess.ts`, DECISIONS D-021).

## 3. How the files are made and checked

1. `colab/convert_models.ipynb` (run in Google Colab, not on the Mac) downloads each model at its pinned commit, exports it to ONNX (opset 17), makes an int8 version, and compares PyTorch vs ONNX on 8 generated test images:
   - fp32: max |ΔP(AI)| must be ≤ 0.02;
   - int8 is used only if max |ΔP| ≤ 0.05 **and** the top class matches on every image; otherwise fp32 is used (bigger file).
2. It writes `config/models.json` (with each file's SHA-256 and size), the test images and `expected.json`.
3. In the browser, the worker downloads each model from our own site, **checks the SHA-256 before using it**, and refuses a damaged or changed file ("The checker's files look damaged or changed. Please reinstall."). It never falls back silently.
4. Lab → Diagnostics runs the same 8 test images in the browser and compares with Python (allowed difference 0.05).

## 4. Installing the converted models

1. Run the notebook (step-by-step instructions are in its first cell).
2. Unzip `is-this-ai-models.zip` and copy the files as follows:

| In the zip | Goes to | In git? |
|---|---|---|
| `public/models/ateeqq/`, `public/models/smogy/` (model.onnx, config.json, preprocessor_config.json) | `public/models/` | **No** (large; ignored) |
| `tests/fixtures/models/` (8 PNGs + `expected.json`) | `tests/fixtures/models/` | Yes |
| `config/models.json` | `config/models.json` | Yes |
| `REPORT.txt` | numbers copied into §5 below | — |

3. Check: `npm run build`, `npm run preview`, open `/lab.html` → **Load and verify models** → **Run parity test** → **Run timing benchmark**. Or run `npm run browser-check -- --full`.

## 5. Conversion results

Colab run on 2026-09-30 (Python 3.13.15, torch 2.8.0+cpu, transformers 4.57.1, onnx 1.20.1, onnxruntime 1.30.0, Pillow 11.3.0). `modelsVersion` `2026-09-30-a`.

| Model | Variant used | Size | SHA-256 | PyTorch vs ONNX fp32 (max ΔP) | int8 max ΔP (limit 0.05) | Parity in Chrome 154 | Parity in Safari |
|---|---|---|---|---|---|---|---|
| ateeqq | **fp32** | 343.4 MB | `44ebf1b10cef8a899a67ad307440970d1ecb4e62f8f190a6a806bd364472b4a2` | 0.00000 ✅ | 0.23854 ❌ (top class matched) | ✅ max difference 0.0000 | to do (manual) |
| smogy | **fp32** | 353.5 MB | `55f235e5893a2085c0df97ca8fea98be36f38e8d5426d4d74f7eae7f86416ff7` | 0.00000 ✅ | 0.11371 ❌ (top class matched) | ✅ max difference 0.0000 | to do (manual) |

**In the browser** (headless Chrome 154, this MacBook, 4 threads, `npm run browser-check -- --full`):
- Both hashes verified before use; the parity test matches Python to 4 decimal places on all 8 test images, so the Pillow-exact preprocessing works.
- **About 1.05 s per full check** (2 models × 2 views; average of 10, range 1.02–1.11 s). The SPEC limit is 10 s.
- **Memory:** peak for all Chrome processes was about 1.8–2.1 GB with the models loaded versus about 1.3 GB for the same pages without them. Summing processes over-counts shared memory, so treat the absolute numbers as upper bounds; **the models add about 0.75 GB**, essentially their fp32 weights. That's above the SPEC's ~1.5 GB target.
- **Download:** about 700 MB the first time (then cached by the browser).

**Why fp32:** dynamic int8 quantisation of MatMul/Gemm changed P(AI) by up to 0.24 (ateeqq) and 0.11 (smogy), above the SPEC's 0.05 limit, so the notebook used fp32 as the SPEC requires. See DECISIONS D-037 for options to get the size down.

## 6. Known limitations (from the model cards and general evidence)

- Both models were trained on specific datasets and generators. **Newer AI tools can go undetected**, and accuracy drops on images that were compressed (WhatsApp), resized or screenshotted.
- Neither is designed for partly AI-edited photos or digital art.
- Scores are **not calibrated probabilities**. A score of 0.8 doesn't mean "80 % chance".
- `smogy` is licensed **non-commercial** (CC-BY-NC-4.0): fine for this course project, but not for a commercial product.
- Our own evaluation (M5) will measure false-positive rates on our test set; the model cards' accuracy claims are not our evidence.
