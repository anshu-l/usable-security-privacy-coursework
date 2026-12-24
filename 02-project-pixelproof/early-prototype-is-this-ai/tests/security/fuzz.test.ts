// @vitest-environment node
/**
 * SPEC §10.5 fuzzing: 2,000 seeded random, truncated and mutated buffers built from valid
 * files go through every parser (format sniffing, header-dimension readers, metadata,
 * quality). None may throw (except the intended AppError from the size check), and each
 * call must finish within its time budget.
 */
import { describe, expect, it } from 'vitest';
import { checkDeclaredSize, readDeclaredSize, sniffFormat } from '../../src/engine/intake';
import { METADATA_TIME_BUDGET_MS, readMetadata } from '../../src/engine/metadata';
import { assessQuality } from '../../src/engine/quality';
import { AppError } from '../../src/shared/errors';
import { buildJpeg, buildPng, buildWebp, xmpPacket } from '../helpers/imageBuilders';
import { mulberry32, randomInt } from '../helpers/prng';

const SEED = 20261001;
const CASES = 2000;

const SEEDS: readonly Uint8Array[] = [
  buildJpeg({
    exif: { make: 'Apple', model: 'iPhone', software: 'Midjourney', userComment: 'Steps: 1, Seed: 2' },
    xmp: xmpPacket({ sourceType: 'trainedAlgorithmicMedia', creatorTool: 'Firefly' }),
    c2paSourceType: 'trainedAlgorithmicMedia',
    c2paSplit: true,
    quality: 70,
  }),
  buildJpeg({ quality: 20 }),
  buildPng({
    texts: [
      { kind: 'tEXt', keyword: 'parameters', text: 'a cat, Steps: 20' },
      { kind: 'zTXt', keyword: 'prompt', text: '' },
      { kind: 'iTXt', keyword: 'Software', text: 'ComfyUI' },
    ],
    exif: { make: 'Google', model: 'Pixel', littleEndian: false },
    xmp: xmpPacket({ sourceType: 'digitalCapture', elementForm: true }),
    c2pa: true,
  }),
  buildWebp({ kind: 'VP8X', exif: { software: 'DALL-E' }, exifHeader: true, xmp: xmpPacket({ creatorTool: 'x' }), c2pa: true }),
  buildWebp({ kind: 'VP8' }),
  buildWebp({ kind: 'VP8L' }),
];

const EXTREMES = [0x00, 0xff, 0x7f, 0x80, 0x01, 0xfe];

/** One mutated buffer: truncate, flip, insert, overwrite length-like fields, or pure noise. */
function mutate(random: () => number): Uint8Array {
  const seed = SEEDS[randomInt(random, SEEDS.length)] ?? new Uint8Array(0);
  let bytes = seed.slice();
  const operations = 1 + randomInt(random, 4);
  for (let op = 0; op < operations; op++) {
    switch (randomInt(random, 6)) {
      case 0: // truncate
        bytes = bytes.slice(0, randomInt(random, bytes.length + 1));
        break;
      case 1: // flip random bytes
        for (let i = 0, n = 1 + randomInt(random, 16); i < n && bytes.length > 0; i++) {
          bytes[randomInt(random, bytes.length)] = randomInt(random, 256);
        }
        break;
      case 2: { // overwrite a run with extreme values (hits length fields)
        const at = randomInt(random, Math.max(1, bytes.length));
        const value = EXTREMES[randomInt(random, EXTREMES.length)] ?? 0;
        for (let i = at; i < Math.min(bytes.length, at + 1 + randomInt(random, 4)); i++) bytes[i] = value;
        break;
      }
      case 3: { // insert random bytes
        const at = randomInt(random, bytes.length + 1);
        const insert = Uint8Array.from({ length: 1 + randomInt(random, 32) }, () => randomInt(random, 256));
        const next = new Uint8Array(bytes.length + insert.length);
        next.set(bytes.subarray(0, at));
        next.set(insert, at);
        next.set(bytes.subarray(at), at + insert.length);
        bytes = next;
        break;
      }
      case 4: { // duplicate a slice (repeated segments/chunks)
        const at = randomInt(random, Math.max(1, bytes.length));
        const piece = bytes.slice(at, at + 1 + randomInt(random, 64));
        const next = new Uint8Array(bytes.length + piece.length);
        next.set(bytes);
        next.set(piece, bytes.length);
        bytes = next;
        break;
      }
      default: // keep the magic bytes, randomise the rest
        for (let i = 12; i < bytes.length; i++) bytes[i] = randomInt(random, 256);
    }
  }
  return bytes;
}

function timed<T>(fn: () => T): { value: T; ms: number } {
  const started = performance.now();
  const value = fn();
  return { value, ms: performance.now() - started };
}

describe(`fuzzing (${String(CASES)} cases, seed ${String(SEED)})`, () => {
  it('no parser throws or exceeds its time budget', () => {
    const random = mulberry32(SEED);
    let slowest = { sniff: 0, size: 0, metadata: 0, quality: 0 };
    let accepted = 0;
    for (let i = 0; i < CASES; i++) {
      const bytes = mutate(random);
      const context = `case ${String(i)} (${String(bytes.length)} bytes)`;

      const sniffed = timed(() => sniffFormat(bytes));
      slowest.sniff = Math.max(slowest.sniff, sniffed.ms);
      const format = sniffed.value;
      if (format === null || format === 'heic') continue;

      const size = timed(() => readDeclaredSize(bytes, format));
      slowest.size = Math.max(slowest.size, size.ms);
      try {
        checkDeclaredSize(size.value);
        accepted++;
      } catch (error) {
        expect(error, context).toBeInstanceOf(AppError);
      }

      const metadata = timed(() => readMetadata(bytes, format));
      slowest.metadata = Math.max(slowest.metadata, metadata.ms);
      for (const finding of metadata.value.findings) {
        expect(Array.from(finding.rawValue ?? '').length, context).toBeLessThanOrEqual(200);
      }

      const quality = timed(() =>
        assessQuality({ bytes, format, width: size.value?.width ?? 0, height: size.value?.height ?? 0, hasCameraExif: metadata.value.hasCameraExif }),
      );
      slowest.quality = Math.max(slowest.quality, quality.ms);
      expect(['normal', 'reduced'], context).toContain(quality.value.reliability);
    }
    // Budgets: metadata has its own 200 ms cap (+ margin for a slow CI machine); the others are tiny.
    expect(slowest.metadata).toBeLessThan(METADATA_TIME_BUDGET_MS + 50);
    expect(slowest.sniff).toBeLessThan(50);
    expect(slowest.size).toBeLessThan(50);
    expect(slowest.quality).toBeLessThan(100);
    // Sanity: the fuzzer produced a mix of acceptable and broken files.
    expect(accepted).toBeGreaterThan(100);
    expect(accepted).toBeLessThan(CASES);
    slowest = { sniff: 0, size: 0, metadata: 0, quality: 0 };
  });

  it('large hostile buffers stay fast', () => {
    const cases: [string, Uint8Array][] = [
      ['25 MB of JPEG fill bytes', Uint8Array.from({ length: 25 * 1024 * 1024 }, (_, i) => (i < 2 ? [0xff, 0xd8][i] ?? 0 : 0xff))],
      ['PNG with 100k tiny chunks', buildManyChunkPng(100_050)],
      ['WebP with a huge declared chunk', Uint8Array.from([...buildWebp({ kind: 'VP8' }).subarray(0, 12), 0x45, 0x58, 0x49, 0x46, 0xff, 0xff, 0xff, 0x7f])],
    ];
    for (const [label, bytes] of cases) {
      const format = sniffFormat(bytes);
      expect(format, label).not.toBeNull();
      if (format === null || format === 'heic') continue;
      const all = timed(() => {
        readDeclaredSize(bytes, format);
        readMetadata(bytes, format);
        assessQuality({ bytes, format, width: 1, height: 1, hasCameraExif: false });
      });
      expect(all.ms, label).toBeLessThan(1500);
    }
  });
});

/** A PNG made of `count` empty ancillary chunks (tests the chunk cap). */
function buildManyChunkPng(count: number): Uint8Array {
  const head = buildPng({ width: 10, height: 10 }).subarray(0, 33);
  const chunk = Uint8Array.from([0, 0, 0, 0, 0x74, 0x45, 0x53, 0x74, 0, 0, 0, 0]); // "tESt", empty
  const out = new Uint8Array(head.length + chunk.length * count);
  out.set(head);
  for (let i = 0; i < count; i++) out.set(chunk, head.length + i * chunk.length);
  return out;
}
