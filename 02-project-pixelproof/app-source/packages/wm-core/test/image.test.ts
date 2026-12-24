import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { RgbaImage } from '../src/api';
import { applyOrientation, dhash64, hamming64, photoIdFromBytes, psnr, ssim } from '../src/image';
import { syntheticPhoto, vec } from './helpers';

test('dhash64 matches the Python reference vectors', () => {
  for (const c of vec('dhash.json').cases) {
    const img: RgbaImage = { width: c.width, height: c.height, data: new Uint8Array(Buffer.from(c.rgba_b64, 'base64')) };
    assert.equal(dhash64(img), c.dhash, `${c.width}x${c.height}`);
  }
});

test('dhash64 of a flat image is zero; gradient sets every bit', () => {
  const flat: RgbaImage = { width: 90, height: 80, data: new Uint8Array(90 * 80 * 4).fill(100) };
  assert.equal(dhash64(flat), '0000000000000000');
  const grad = new Uint8Array(90 * 80 * 4);
  for (let y = 0; y < 80; y++) for (let x = 0; x < 90; x++) grad.fill(255 - x * 2, (y * 90 + x) * 4, (y * 90 + x) * 4 + 3);
  assert.equal(dhash64({ width: 90, height: 80, data: grad }), 'ffffffffffffffff');
});

test('hamming64', () => {
  assert.equal(hamming64('0000000000000000', 'ffffffffffffffff'), 64);
  assert.equal(hamming64('0123456789abcdef', '0123456789abcdef'), 0);
  assert.equal(hamming64('8000000000000001', '0000000000000000'), 2);
  assert.equal(hamming64('00000000ffffffff', 'FFFFFFFF00000000'), 64);
  assert.throws(() => hamming64('xyz', '0000000000000000'));
});

test('photoIdFromBytes', () => {
  assert.equal(photoIdFromBytes(new Uint8Array([1, 35, 69, 103, 137, 171, 205, 239, 99])), '0123456789abcdef');
  assert.throws(() => photoIdFromBytes(new Uint8Array(8)));
  assert.throws(() => photoIdFromBytes(new Uint8Array(8).fill(255)));
  assert.throws(() => photoIdFromBytes(new Uint8Array(7)));
});

function tagged(w: number, h: number): RgbaImage {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = i;
    data[i * 4 + 1] = i % w;
    data[i * 4 + 2] = Math.floor(i / w);
    data[i * 4 + 3] = 200;
  }
  return { width: w, height: h, data };
}
const px = (img: RgbaImage, x: number, y: number) => Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));

test('applyOrientation implements all 8 EXIF orientations', () => {
  const src = tagged(4, 3); // pixel (x,y) has G=x, B=y
  const W = 4, H = 3;
  // Expected source coordinate of output (0,0) and output size per orientation.
  const expect: Record<number, { w: number; h: number; tl: [number, number]; tr: [number, number] }> = {
    1: { w: W, h: H, tl: [0, 0], tr: [W - 1, 0] },
    2: { w: W, h: H, tl: [W - 1, 0], tr: [0, 0] },
    3: { w: W, h: H, tl: [W - 1, H - 1], tr: [0, H - 1] },
    4: { w: W, h: H, tl: [0, H - 1], tr: [W - 1, H - 1] },
    5: { w: H, h: W, tl: [0, 0], tr: [0, H - 1] },
    6: { w: H, h: W, tl: [0, H - 1], tr: [0, 0] },
    7: { w: H, h: W, tl: [W - 1, H - 1], tr: [W - 1, 0] },
    8: { w: H, h: W, tl: [W - 1, 0], tr: [W - 1, H - 1] },
  };
  for (let o = 1; o <= 8; o++) {
    const out = applyOrientation(src, o);
    const e = expect[o];
    assert.equal(out.width, e.w, `o${o} w`);
    assert.equal(out.height, e.h, `o${o} h`);
    assert.deepEqual(px(out, 0, 0).slice(1, 3), e.tl, `o${o} top-left`);
    assert.deepEqual(px(out, out.width - 1, 0).slice(1, 3), e.tr, `o${o} top-right`);
    assert.equal(out.data[3], 200);
  }
  const inverse: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 8, 7: 7, 8: 6 };
  for (let o = 1; o <= 8; o++) assert.deepEqual(applyOrientation(applyOrientation(src, o), inverse[o]).data, src.data);
  assert.deepEqual(applyOrientation(src, 0).data, src.data);
  assert.deepEqual(applyOrientation(src, 42).data, src.data);
});

test('psnr and ssim', () => {
  const a = syntheticPhoto(64, 48, 1);
  assert.equal(psnr(a, a), Infinity);
  assert.ok(Math.abs(ssim(a, a) - 1) < 1e-12);
  const b = { ...a, data: a.data.slice() };
  for (let i = 0; i < b.data.length; i += 4) b.data[i] = Math.min(255, b.data[i] + 1) === b.data[i] ? b.data[i] - 1 : b.data[i] + 1;
  // One channel off by exactly 1 everywhere → MSE = 1/3.
  assert.ok(Math.abs(psnr(a, b) - 10 * Math.log10((255 * 255) / (1 / 3))) < 1e-9);
  assert.ok(ssim(a, b) < 1 && ssim(a, b) > 0.95);
  assert.throws(() => psnr(a, syntheticPhoto(10, 10, 1)));
});

import { flattenAlpha } from '../src/image';

test('flattenAlpha composites straight alpha over white and leaves opaque images untouched', () => {
  const opaque = { width: 2, height: 1, data: new Uint8Array([10, 20, 30, 255, 40, 50, 60, 255]) };
  assert.equal(flattenAlpha(opaque), opaque);
  const t = { width: 3, height: 1, data: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 128, 200, 100, 0, 255]) };
  const f = flattenAlpha(t);
  assert.deepEqual([...f.data], [255, 255, 255, 255, 127, 127, 127, 255, 200, 100, 0, 255]);
  assert.deepEqual([...flattenAlpha(t, [0, 0, 0]).data.subarray(0, 4)], [0, 0, 0, 255]);
});
