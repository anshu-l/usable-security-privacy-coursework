import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Codec, ProtectStage, RgbaImage } from '../src/api';
import { protect } from '../src/protect';
import { detect } from '../src/watermark';
import { areaPlane } from '../src/resample';
import { xoshiro128ss } from '../src/prng';
import { syntheticPhoto } from './helpers';

const ID = '0123456789abcdef';

/**
 * Pure-JS stand-in codec: "JPEG" = raw RGBA plus seeded noise whose size grows
 * as quality drops; resize = area average. Enough to exercise the loop.
 */
function fakeCodec(opts: { destroyOnResize?: boolean; shareNoise?: number } = {}): Codec & { calls: string[] } {
  const calls: string[] = [];
  let seed = 1;
  return {
    calls,
    async encodeJpeg(img, quality) {
      calls.push('encode' + quality);
      const g = xoshiro128ss(seed++);
      const amp = quality <= 60 && opts.shareNoise ? opts.shareNoise : (100 - quality) / 12;
      const out = new Uint8Array(8 + img.data.length);
      new DataView(out.buffer).setUint32(0, img.width);
      new DataView(out.buffer).setUint32(4, img.height);
      for (let i = 0; i < img.data.length; i++) {
        const v = (i & 3) === 3 ? img.data[i] : img.data[i] + Math.round((g.nextFloat() - 0.5) * 2 * amp);
        out[8 + i] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
      return out;
    },
    async decode(bytes) {
      calls.push('decode');
      const dv = new DataView(bytes.buffer, bytes.byteOffset);
      return { width: dv.getUint32(0), height: dv.getUint32(4), data: bytes.slice(8) };
    },
    async resizeLongEdge(img, longEdge) {
      calls.push('resize' + longEdge);
      const long = Math.max(img.width, img.height);
      if (long <= longEdge) return img;
      const s = longEdge / long;
      const w = Math.round(img.width * s), h = Math.round(img.height * s);
      const data = new Uint8Array(w * h * 4);
      const ch = [areaPlane(img, w, h, 1, 0, 0), areaPlane(img, w, h, 0, 1, 0), areaPlane(img, w, h, 0, 0, 1)];
      for (let i = 0; i < w * h; i++) {
        for (let c = 0; c < 3; c++) data[i * 4 + c] = opts.destroyOnResize ? 128 : Math.round(ch[c][i]);
        data[i * 4 + 3] = 255;
      }
      return { width: w, height: h, data };
    },
  };
}

test('protect succeeds, reports progress in order and the bytes carry the mark', async () => {
  const img = syntheticPhoto(2000, 1500, 21);
  const codec = fakeCodec();
  const stages: [ProtectStage, number][] = [];
  const r = await protect(img, ID, codec, { scheme: 'B', onProgress: (s, n) => stages.push([s, n]) });
  assert.equal(r.ok, true);
  assert.ok(r.bytes);
  assert.equal(r.width, 2000);
  assert.ok(r.rung !== null && r.rounds >= 1);
  assert.ok(r.psnrDb !== null && r.psnrDb >= 40);
  assert.deepEqual(stages[0], ['prepare', 0]);
  assert.deepEqual(stages[stages.length - 1], ['done', r.rounds]);
  const order = stages.slice(1, 5).map((s) => s[0]);
  assert.deepEqual(order, ['embed', 'encode', 'verify-exact', 'verify-whatsapp']);
  assert.ok(codec.calls.includes('resize1600') && codec.calls.includes('encode60') && codec.calls.includes('encode92'));
  const d = detect(await codec.decode(r.bytes as Uint8Array), 'B');
  assert.equal(d.photoId, ID);
});

test('protect works for scheme A too', async () => {
  const r = await protect(syntheticPhoto(1600, 1200, 22), ID, fakeCodec(), { scheme: 'A' });
  assert.equal(r.ok, true);
});

test('protect refuses images whose short edge is under 512', async () => {
  const r = await protect(syntheticPhoto(511, 900, 1), ID, fakeCodec());
  assert.deepEqual([r.ok, r.reason, r.rounds, r.bytes], [false, 'too-small', 0, null]);
});

test('protect caps the long edge', async () => {
  const r = await protect(syntheticPhoto(1400, 700, 2), ID, fakeCodec(), { maxLongEdge: 1100, scheme: 'B' });
  assert.equal(r.width, 1100);
  assert.equal(r.height, 550);
  const r2 = await protect(syntheticPhoto(3000, 600, 2), ID, fakeCodec(), { maxLongEdge: 2000 });
  assert.equal(r2.reason, 'too-small');
});

test('protect stops at the quality floor', async () => {
  const r = await protect(syntheticPhoto(1000, 800, 3), ID, fakeCodec(), { minPsnrDb: 99 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'quality-floor');
  assert.equal(r.rounds, 1);
  assert.ok(r.psnrDb !== null && r.psnrDb < 99);
});

test('protect gives up after maxRounds when the share simulation kills the mark', async () => {
  const r = await protect(syntheticPhoto(2000, 1200, 4), ID, fakeCodec({ destroyOnResize: true }), { maxRounds: 3 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not-detectable');
  assert.equal(r.rounds, 3);
});

test('protect rejects invalid photo ids', async () => {
  await assert.rejects(protect(syntheticPhoto(600, 600, 1), 'ffffffffffffffff', fakeCodec()));
});

test('protect yields to the event loop between stages', async () => {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 0);
  await protect(syntheticPhoto(1200, 900, 5), ID, fakeCodec(), { scheme: 'B' });
  clearInterval(timer);
  assert.ok(ticks > 0);
  void (null as unknown as RgbaImage);
});

test('when no rung clears the BER margin protect() keeps the lowest-BER one, not the weakest', async () => {
  // Share simulation noise strong enough that every rung decodes but with BER above the margin.
  const img = syntheticPhoto(1200, 900, 7);
  const r = await protect(img, ID, fakeCodec({ shareNoise: 16 }), { scheme: 'B' });
  assert.equal(r.ok, true);
  assert.equal(r.rounds, 4);
  assert.equal(r.rung, 3, `rung ${r.rung}`);
});

test('protect flattens transparent pixels onto white instead of exposing their hidden RGB', async () => {
  const img = syntheticPhoto(700, 600, 8);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 700; x++) {
    const p = (y * 700 + x) * 4;
    img.data[p] = img.data[p + 1] = img.data[p + 2] = 0; // hidden black under full transparency
    img.data[p + 3] = 0;
  }
  const codec = fakeCodec();
  const r = await protect(img, ID, codec, { scheme: 'B' });
  assert.equal(r.ok, true);
  const out = await codec.decode(r.bytes as Uint8Array);
  let sum = 0;
  for (let x = 0; x < 700; x++) sum += out.data[(50 * 700 + x) * 4];
  assert.ok(sum / 700 > 230, `transparent area averages ${sum / 700}`);
});
