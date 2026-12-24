/**
 * The tiny runtime self-test model (public/selftest/selftest.onnx, made by
 * scripts/make-selftest-model.mjs). It lets the lab check that onnxruntime-web works in this
 * browser (threads, CSP, Trusted Types) without the large detector models.
 *
 * Model: logits = mean over H,W of each channel · SELFTEST_WEIGHTS.
 */
export const SELFTEST_MODEL = {
  file: 'selftest/selftest.onnx',
  sha256: '267676fb37ce481c7d30923165735d05ce22e79c2adbd903a061cd9e4827571d',
  bytes: 260,
  width: 224,
  height: 224,
} as const;

/** Must match W in scripts/make-selftest-model.mjs. */
export const SELFTEST_WEIGHTS: readonly (readonly [number, number])[] = [
  [1.5, -0.5],
  [0.0, 0.25],
  [-1.0, 0.75],
];

/** Deterministic input: channel 0 = 0.2, channel 1 = -0.4, channel 2 alternates 0/1 (mean 0.5). */
export function selftestInput(): Float32Array {
  const plane = SELFTEST_MODEL.width * SELFTEST_MODEL.height;
  const data = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i++) {
    data[i] = 0.2;
    data[plane + i] = -0.4;
    data[2 * plane + i] = i % 2;
  }
  return data;
}

/** Logits the self-test model must produce for selftestInput(). */
export function selftestExpectedLogits(): [number, number] {
  const means = [0.2, -0.4, 0.5];
  const out: [number, number] = [0, 0];
  for (let j = 0; j < 2; j++) {
    let sum = 0;
    for (let c = 0; c < 3; c++) sum += (means[c] ?? 0) * (SELFTEST_WEIGHTS[c]?.[j] ?? 0);
    out[j] = sum;
  }
  return out;
}

/** float32 accumulation over 50k values differs slightly from exact maths. */
export const SELFTEST_TOLERANCE = 1e-3;
