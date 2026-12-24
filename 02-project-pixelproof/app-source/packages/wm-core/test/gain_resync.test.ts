import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { RgbaImage } from '../src/api';
import { GAIN_PEAKS, LADDER_B, REPETITION } from '../src/constants';
import { buildCodeword, whiten } from '../src/payload';
import { areaPlane } from '../src/resample';
import { findPhotoRects, refineRect } from '../src/resync';
import { detect, detectDetailed, embed, gainCandidates, slotTables } from '../src/watermark';
import { maxAbsDiff, syntheticPhoto, vec } from './helpers';

const ID = '0123456789abcdef';

function gain(img: RgbaImage, g: number, offset = 0): RgbaImage {
  const d = new Uint8Array(img.data);
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round(d[i + c] * g + offset)));
  return { width: img.width, height: img.height, data: d };
}

test('scheme B survives global gain: the lattice at gΔ is found and decodes (no wire change)', () => {
  const img = syntheticPhoto(900, 700, 31);
  const marked = embed(img, ID, { scheme: 'B', rung: 1 });
  for (const g of [0.6, 0.7, 0.8, 0.9, 1.15]) {
    const d = detect(gain(marked, g), 'B');
    assert.equal(d.photoId, ID, `gain ${g}`);
    // Mild gains often still decode on a neighbouring nominal rung (repetition absorbs the mismatch, gain 1); when the search decides, it reports the gain.
    if (d.gain !== 1) assert.ok(Math.abs((d.gain as number) * LADDER_B[d.rung as number] - g * LADDER_B[1]) / (g * LADDER_B[1]) < 0.03, `estimated ${d.gain} for ${g}`);
  }
});

test('gain search adds at most GAIN_PEAKS candidates and none on a nominal rung', () => {
  const img = syntheticPhoto(700, 600, 32);
  const d = detectDetailed(img, 'B');
  assert.ok(d.rungs.length <= LADDER_B.length + GAIN_PEAKS);
  for (const t of d.rungs.slice(LADDER_B.length)) assert.ok(LADDER_B.every((l) => Math.abs(t.strength / l - 1) >= 0.004));
});

test('gain vector: slots built by the independent Python port yield the expected peak', () => {
  const V = vec('gain.json');
  const { dither } = slotTables();
  const word = whiten(buildCodeword(V.photo_id, 1));
  const slots = new Float64Array(dither.length);
  for (let s = 0; s < slots.length; s++) {
    const n = ((s * V.n_mult) % V.n_mod) - V.n_off;
    const bit = word[(s / REPETITION) | 0];
    slots[s] = V.effective_step * (n + dither[s] + bit / 2);
  }
  const peaks = gainCandidates(slots);
  assert.ok(peaks.length >= 1);
  assert.ok(Math.abs(peaks[0].strength - V.effective_step) / V.effective_step < 0.003, `${peaks[0].strength} vs ${V.effective_step}`);
  assert.ok(peaks[0].score > 0.95, `score ${peaks[0].score}`);
  const four = 4 * Math.PI;
  for (const c of V.scores as { step: number; score: number }[]) {
    let a = 0;
    for (let s = 0; s < slots.length; s++) a += Math.cos(four * (slots[s] / c.step - dither[s]));
    assert.ok(Math.abs(a / slots.length - c.score) < 1e-9, `S(${c.step})`);
  }
  assert.ok(maxAbsDiff([peaks[0].strength], [V.expected_refined_peak]) < 1e-9);
});

/** Pastes a photo (optionally area-downscaled) on a black phone screen with glyph rows above and below. */
function screenshot(photo: RgbaImage, sw: number, sh: number, x0: number, y0: number, scale = 1): { img: RgbaImage; rect: [number, number, number, number] } {
  let p = photo;
  if (scale !== 1) {
    const w = Math.round(photo.width * scale), h = Math.round(photo.height * scale);
    const ch = [areaPlane(photo, w, h, 1, 0, 0), areaPlane(photo, w, h, 0, 1, 0), areaPlane(photo, w, h, 0, 0, 1)];
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(ch[c][i]);
      data[i * 4 + 3] = 255;
    }
    p = { width: w, height: h, data };
  }
  const data = new Uint8Array(sw * sh * 4);
  for (let i = 0; i < sw * sh; i++) data[i * 4 + 3] = 255;
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
    const s = (y * p.width + x) * 4, d = ((y + y0) * sw + x + x0) * 4;
    data[d] = p.data[s]; data[d + 1] = p.data[s + 1]; data[d + 2] = p.data[s + 2];
  }
  // status-bar / toolbar glyphs
  for (const gy of [20, sh - 80]) for (let gx = 30; gx < sw - 30; gx += 47) for (let y = gy; y < gy + 24; y++) for (let x = gx; x < gx + 18; x++) {
    const d = (y * sw + x) * 4;
    data[d] = data[d + 1] = data[d + 2] = 235;
  }
  return { img: { width: sw, height: sh, data }, rect: [x0, y0, x0 + p.width, y0 + p.height] };
}

test('a letterboxed screenshot of a protected photo is found by resync, whole-image detect alone fails', () => {
  const photo = embed(syntheticPhoto(1000, 700, 33), ID, { scheme: 'B', rung: 2 });
  for (const scale of [1, 0.8]) {
    const { img, rect } = screenshot(photo, 1000, 1500, Math.round((1000 - 1000 * scale) / 2), 380, scale);
    assert.equal(detectDetailed(img, 'B', undefined, { resync: false }).found, false, 'no resync');
    const d = detectDetailed(img, 'B');
    assert.equal(d.photoId, ID, `scale ${scale}`);
    assert.ok(d.resync);
    const r = d.resync as { x0: number; y0: number; x1: number; y1: number };
    assert.ok(Math.abs(r.y0 - rect[1]) <= 1 && Math.abs(r.y1 - rect[3]) <= 1 && Math.abs(r.x0 - rect[0]) <= 1, JSON.stringify(r));
  }
});

test('findPhotoRects: exact letterbox edges; nothing for a plain photo; refineRect finds a sub-pixel peak', () => {
  const photo = syntheticPhoto(700, 500, 34);
  const { img, rect } = screenshot(photo, 700, 1200, 0, 300);
  const found = findPhotoRects(img, 2);
  assert.ok(found.length >= 1);
  assert.deepEqual([found[0].rect.x0, found[0].rect.y0, found[0].rect.x1, found[0].rect.y1], rect);
  assert.equal(found[0].exact, true);
  assert.equal(findPhotoRects({ width: 100, height: 100, data: new Uint8Array(40000).fill(9) }, 2).length, 0);
  // Score with a narrow peak at (y0, y1) = (302, 697.5): the pair search plus polish lands on it.
  const peak = (r: { y0: number; y1: number; x0: number; x1: number }) => -Math.abs(r.y0 - 302) * 1 - Math.abs(r.y1 - 697.5);
  const r = refineRect({ x0: 0, y0: 300, x1: 700, y1: 700 }, { w: 700, h: 1200 }, peak, 2);
  assert.deepEqual([r.rect.y0, r.rect.y1], [302, 697.5]);
});

test('resync never fires on plain unmarked images and never invents an ID', () => {
  for (let s = 0; s < 4; s++) {
    const { img } = screenshot(syntheticPhoto(700, 520, 200 + s), 760, 1300, 0, 350);
    const d = detectDetailed(img, 'B');
    assert.equal(d.found, false);
    assert.equal(d.photoId, null);
  }
});
