// Generates public/selftest/selftest.onnx: a tiny, fully deterministic ONNX model used by the
// lab Diagnostics "runtime self-test" to check that onnxruntime-web works in this browser
// (threads, CSP, Trusted Types) independently of the large detector models.
//
// The model has the same interface as the real detectors:
//   pixel_values float32 [1,3,224,224]
//     → ReduceMean over H,W (keepdims=0)      → [1,3]   (mean of each colour channel)
//     → MatMul with fixed weights W [3,2]     → logits [1,2]
// so logits = channelMeans · W can be checked exactly in JavaScript.
//
// The file is hand-encoded protobuf (ONNX ModelProto), so no Python or extra npm package is
// needed. Run: node scripts/make-selftest-model.mjs   (the output is committed to git)
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Must match SELFTEST_WEIGHTS in src/engine/selftest.ts.
const W = [
  [1.5, -0.5],
  [0.0, 0.25],
  [-1.0, 0.75],
];

// --- minimal protobuf writer ------------------------------------------------
function varint(value) {
  const bytes = [];
  let v = BigInt(value);
  do {
    let byte = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) byte |= 0x80;
    bytes.push(byte);
  } while (v > 0n);
  return Buffer.from(bytes);
}
const key = (field, wire) => varint((field << 3) | wire);
const int = (field, value) => Buffer.concat([key(field, 0), varint(value)]);
const bytes = (field, buf) => Buffer.concat([key(field, 2), varint(buf.length), buf]);
const str = (field, text) => bytes(field, Buffer.from(text, 'utf8'));
const msg = (field, ...parts) => bytes(field, Buffer.concat(parts));

// TensorShapeProto / TypeProto for a float tensor with fixed dims
const floatType = (field, dims) =>
  msg(field, msg(1, int(1, 1), msg(2, ...dims.map((d) => msg(1, int(1, d))))));
const valueInfo = (field, name, dims) => msg(field, str(1, name), floatType(2, dims));

const weights = Buffer.alloc(6 * 4);
W.flat().forEach((v, i) => weights.writeFloatLE(v, i * 4));

const graph = Buffer.concat([
  // node: ReduceMean(pixel_values) -> means, axes=[2,3], keepdims=0  (opset 17 attribute form)
  msg(
    1,
    str(1, 'pixel_values'),
    str(2, 'means'),
    str(3, 'reduce'),
    str(4, 'ReduceMean'),
    msg(5, str(1, 'axes'), int(8, 2), int(8, 3), int(20, 7)),
    msg(5, str(1, 'keepdims'), int(3, 0), int(20, 2)),
  ),
  // node: MatMul(means, W) -> logits
  msg(1, str(1, 'means'), str(1, 'W'), str(2, 'logits'), str(3, 'matmul'), str(4, 'MatMul')),
  str(2, 'is-this-ai-selftest'),
  // initializer W: dims [3,2], FLOAT, raw_data
  msg(5, int(1, 3), int(1, 2), int(2, 1), str(8, 'W'), bytes(9, weights)),
  valueInfo(11, 'pixel_values', [1, 3, 224, 224]),
  valueInfo(12, 'logits', [1, 2]),
]);

const model = Buffer.concat([
  int(1, 8), // ir_version 8
  str(2, 'is-this-ai'),
  bytes(7, graph),
  msg(8, str(1, ''), int(2, 17)), // opset 17
]);

mkdirSync('public/selftest', { recursive: true });
writeFileSync('public/selftest/selftest.onnx', model);
const sha256 = createHash('sha256').update(model).digest('hex');
console.log(`Wrote public/selftest/selftest.onnx (${model.length} bytes)`);
console.log(`sha256: ${sha256}`);
