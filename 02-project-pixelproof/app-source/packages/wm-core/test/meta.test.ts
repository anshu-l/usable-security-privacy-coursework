import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { estimateJpegQuality, readExifOrientation, readMetadata } from '../src/meta';
import { xoshiro128ss } from '../src/prng';

// ---- byte builders --------------------------------------------------------

const STD_LUMA_ZIGZAG = [
  16, 11, 12, 14, 12, 10, 16, 14, 13, 14, 18, 17, 16, 19, 24, 40, 26, 24, 22, 22, 24, 49, 35, 37, 29, 40, 58, 51, 61, 60,
  57, 51, 56, 55, 64, 72, 92, 78, 64, 68, 87, 69, 55, 56, 80, 109, 81, 87, 95, 98, 103, 104, 103, 62, 77, 113, 121, 112,
  100, 120, 92, 101, 103, 99,
];

/** libjpeg jpeg_quality_scaling + jpeg_add_quant_table (force_baseline). */
function ijg(q: number, baseline = true): number[] {
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  return STD_LUMA_ZIGZAG.map((v) => Math.min(baseline ? 255 : 32767, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

const seg = (marker: number, payload: number[]) => [0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload];

function tiff(le: boolean, entries: { tag: number; type: number; count: number; value: number[] }[], gpsEntries = 1): number[] {
  const u16 = (v: number) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = (v: number) => (le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  const head = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8)];
  const ifdSize = 2 + entries.length * 12 + 4;
  let extra: number[] = [];
  const body: number[] = [...u16(entries.length)];
  for (const e of entries) {
    body.push(...u16(e.tag), ...u16(e.type), ...u32(e.count));
    if (e.tag === 0x8825) {
      body.push(...u32(8 + ifdSize + extra.length));
      extra = extra.concat([...u16(gpsEntries), ...Array(12 * gpsEntries).fill(0), 0, 0, 0, 0]);
    } else if (e.value.length <= 4) {
      body.push(...e.value, ...Array(4 - e.value.length).fill(0));
    } else {
      body.push(...u32(8 + ifdSize + extra.length));
      extra = extra.concat(e.value);
    }
  }
  body.push(0, 0, 0, 0);
  return [...head, ...body, ...extra];
}

const asciiBytes = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat([0]);

function exifEntries(le: boolean, orientation: number, gps: boolean) {
  const o = le ? [orientation, 0] : [0, orientation];
  const e = [
    { tag: 0x010f, type: 2, count: 7, value: asciiBytes('Google') },
    { tag: 0x0110, type: 2, count: 8, value: asciiBytes('Pixel 8') },
    { tag: 0x0112, type: 3, count: 1, value: o },
  ];
  if (gps) e.push({ tag: 0x8825, type: 4, count: 1, value: [] });
  return e;
}

const EXIF = [0x45, 0x78, 0x69, 0x66, 0, 0];

function jpeg(opts: { q?: number; orientation?: number; le?: boolean; gps?: boolean; dqt16?: boolean } = {}): Uint8Array {
  const parts: number[] = [0xff, 0xd8];
  if (opts.orientation) parts.push(...seg(0xe1, [...EXIF, ...tiff(!!opts.le, exifEntries(!!opts.le, opts.orientation, !!opts.gps))]));
  const q = opts.q ?? 75;
  if (opts.dqt16) {
    const t = ijg(q, false);
    parts.push(...seg(0xdb, [0x10, ...t.flatMap((v) => [v >> 8, v & 255])]));
  } else {
    // Chroma table first to check table-id handling.
    parts.push(...seg(0xdb, [0x01, ...Array(64).fill(99), 0x00, ...ijg(q)]));
  }
  parts.push(...seg(0xc0, [8, 0, 16, 0, 16, 1, 1, 0x11, 0]));
  parts.push(...seg(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0x34, 0xff, 0xd9);
  return new Uint8Array(parts);
}

function png(withExif: number | null): Uint8Array {
  const chunk = (type: string, data: number[]) => {
    const n = data.length;
    return [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255, ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  };
  const parts = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', Array(13).fill(0))];
  if (withExif) parts.push(...chunk('eXIf', tiff(false, exifEntries(false, withExif, true))));
  parts.push(...chunk('IEND', []));
  return new Uint8Array(parts);
}

function webp(withExif: number | null): Uint8Array {
  const chunk = (type: string, data: number[]) => {
    const n = data.length;
    return [...[...type].map((c) => c.charCodeAt(0)), n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24, ...data, ...(n & 1 ? [0] : [])];
  };
  const body = [...chunk('VP8X', Array(10).fill(0))];
  if (withExif) body.push(...chunk('EXIF', tiff(true, exifEntries(true, withExif, false))));
  const n = body.length + 4;
  return new Uint8Array([0x52, 0x49, 0x46, 0x46, n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24, 0x57, 0x45, 0x42, 0x50, ...body]);
}

function heic(brand: string, withExif: number | null): Uint8Array {
  const ftyp = [0, 0, 0, 24, ...[...'ftyp'].map((c) => c.charCodeAt(0)), ...[...brand].map((c) => c.charCodeAt(0)), 0, 0, 0, 0,
    ...[...'mif1'].map((c) => c.charCodeAt(0)), ...[...brand].map((c) => c.charCodeAt(0))];
  const rest = withExif ? [0, 0, 0, 6, ...EXIF, ...tiff(false, exifEntries(false, withExif, true))] : [];
  return new Uint8Array([...ftyp, ...Array(40).fill(0), ...rest]);
}

// ---- tests ----------------------------------------------------------------

test('estimateJpegQuality inverts IJG scaling', () => {
  for (const q of [5, 10, 25, 40, 50, 60, 70, 75, 85, 90, 92, 95, 100]) {
    assert.equal(estimateJpegQuality(jpeg({ q })), q, `q${q}`);
  }
  assert.equal(estimateJpegQuality(jpeg({ q: 20, dqt16: true })), 20);
  assert.equal(estimateJpegQuality(png(null)), null);
  assert.equal(estimateJpegQuality(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), null);
});

test('readExifOrientation reads big- and little-endian EXIF', () => {
  for (let o = 1; o <= 8; o++) {
    assert.equal(readExifOrientation(jpeg({ orientation: o })), o);
    assert.equal(readExifOrientation(jpeg({ orientation: o, le: true })), o);
  }
  assert.equal(readExifOrientation(jpeg()), 1);
  assert.equal(readExifOrientation(png(6)), 6);
  assert.equal(readExifOrientation(webp(8)), 8);
  assert.equal(readExifOrientation(heic('heic', 3)), 3);
});

test('readMetadata reports format, make, model and GPS presence', () => {
  assert.deepEqual(readMetadata(jpeg({ orientation: 6, gps: true })), { format: 'jpeg', hasExif: true, hasGps: true, make: 'Google', model: 'Pixel 8' });
  assert.deepEqual(readMetadata(jpeg({ orientation: 1, le: true })), { format: 'jpeg', hasExif: true, hasGps: false, make: 'Google', model: 'Pixel 8' });
  assert.deepEqual(readMetadata(jpeg()), { format: 'jpeg', hasExif: false, hasGps: false, make: null, model: null });
  assert.deepEqual(readMetadata(png(1)), { format: 'png', hasExif: true, hasGps: true, make: 'Google', model: 'Pixel 8' });
  assert.equal(readMetadata(png(null)).hasExif, false);
  assert.deepEqual(readMetadata(webp(1)), { format: 'webp', hasExif: true, hasGps: false, make: 'Google', model: 'Pixel 8' });
  assert.equal(readMetadata(heic('heic', null)).format, 'heic');
  assert.equal(readMetadata(heic('mif1', 1)).hasGps, true);
  assert.equal(readMetadata(heic('avif', null)).format, 'unknown');
  assert.equal(readMetadata(new Uint8Array([1, 2, 3])).format, 'unknown');
});

test('GPS pointer to an empty or out-of-range IFD does not count', () => {
  const p: number[] = [0xff, 0xd8, ...seg(0xe1, [...EXIF, ...tiff(false, exifEntries(false, 1, true), 0)]), 0xff, 0xd9];
  assert.equal(readMetadata(new Uint8Array(p)).hasGps, false);
});

test('parsers never throw on garbage or truncated input', () => {
  const g = xoshiro128ss(42);
  const samples = [jpeg({ orientation: 6, gps: true }), png(3), webp(5), heic('heic', 2), jpeg({ dqt16: true, q: 30 })];
  const check = (b: Uint8Array) => {
    const o = readExifOrientation(b);
    assert.ok(o >= 1 && o <= 8);
    const m = readMetadata(b);
    assert.ok(['jpeg', 'png', 'webp', 'heic', 'unknown'].includes(m.format));
    const q = estimateJpegQuality(b);
    assert.ok(q === null || (q >= 1 && q <= 100));
  };
  for (const s of samples) {
    for (let n = 0; n <= s.length; n++) check(s.subarray(0, n));
    for (let k = 0; k < 300; k++) {
      const m = s.slice();
      for (let j = 0; j < 4; j++) m[g.below(m.length)] = g.below(256);
      check(m);
    }
  }
  for (let k = 0; k < 300; k++) {
    const r = new Uint8Array(g.below(200));
    for (let i = 0; i < r.length; i++) r[i] = g.below(256);
    if (k % 3 === 0 && r.length > 2) { r[0] = 0xff; r[1] = 0xd8; }
    check(r);
  }
  check(new Uint8Array(0));
  check(null as unknown as Uint8Array);
});
