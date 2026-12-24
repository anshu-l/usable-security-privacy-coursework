import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { RgbaImage, SchemeId } from '../src/api';
import { F_RATIO, GAIN_PEAKS, LADDER_A, LADDER_B, PROTECT_RUNGS_A, PROTECT_RUNGS_B, USED_SLOTS } from '../src/constants';
import { TooSmallError, detect, detectDetailed, embed, modulate, softValue } from '../src/watermark';
import { psnr } from '../src/image';
import { xoshiro128ss } from '../src/prng';
import { syntheticPhoto } from './helpers';

const ID = 'deadbeefcafef00d';
const schemes: SchemeId[] = ['A', 'B'];

test('QIM modulation lands on the bit lattice, moves at most Δ/2, and soft-decodes to the bit', () => {
  const g = xoshiro128ss(1);
  for (let i = 0; i < 2000; i++) {
    const delta = LADDER_B[i % LADDER_B.length];
    const c = (g.nextFloat() - 0.5) * 400;
    const u = g.nextFloat() - 0.5;
    const bit = i & 1;
    const m = modulate('B', c, bit, delta, u);
    assert.ok(Math.abs(m - c) <= delta / 2 + 1e-9);
    const v = softValue('B', m, delta, u);
    assert.ok(bit ? v > 0.49 : v < -0.49, `soft ${v} bit ${bit}`);
  }
});

test('threshold modulation obeys T ± F and keeps the sign', () => {
  const g = xoshiro128ss(2);
  for (let i = 0; i < 2000; i++) {
    const T = LADDER_A[i % LADDER_A.length];
    const F = F_RATIO * T;
    const c = (g.nextFloat() - 0.5) * 6 * T;
    const bit = i & 1;
    const m = modulate('A', c, bit, T, 0);
    if (m !== 0 && c !== 0) assert.equal(Math.sign(m), Math.sign(c));
    if (bit === 1) assert.ok(Math.abs(m) >= T + F - 1e-9);
    else assert.ok(Math.abs(m) <= T - F + 1e-9 || m === c, 'bit 0 is either below T-F or a skipped large slot');
    if (bit === 1 || Math.abs(m) <= T - F + 1e-9) assert.ok(bit ? softValue('A', m, T, 0) > 0 : softValue('A', m, T, 0) < 0);
  }
});

for (const scheme of schemes) {
  const rungs = scheme === 'A' ? PROTECT_RUNGS_A : PROTECT_RUNGS_B;
  test(`scheme ${scheme}: embed → detect round trip without attack`, () => {
    const sizes: [number, number][] = [[800, 600], [600, 900], [1024, 1024]];
    sizes.forEach(([w, h], k) => {
      const img = syntheticPhoto(w, h, 10 + k);
      for (const rung of [rungs[0], rungs[rungs.length - 1]]) {
        const marked = embed(img, ID, { scheme, rung });
        assert.equal(marked.width, w);
        assert.equal(marked.height, h);
        const d = detect(marked, scheme);
        assert.equal(d.found, true, `${scheme} ${w}x${h} rung ${rung}`);
        assert.equal(d.photoId, ID);
        assert.equal(d.version, 1);
        assert.equal(d.scheme, scheme);
        // A leaves large bit-0 slots alone (A_MAX_MOVE), which shows up as raw slot errors.
        assert.ok(d.bitErrorRate !== null && d.bitErrorRate < (scheme === 'A' ? 0.3 : 0.05), `ber ${d.bitErrorRate}`);
        assert.ok(psnr(img, marked) > 35);
      }
    });
  });

  test(`scheme ${scheme}: unmarked images are not detected`, () => {
    for (let s = 0; s < 6; s++) {
      const d = detectDetailed(syntheticPhoto(700, 520, 100 + s), scheme);
      assert.equal(d.found, false);
      assert.equal(d.photoId, null);
      const nominal = (scheme === 'A' ? LADDER_A : LADDER_B).length;
      assert.ok(d.rungs.length >= nominal && d.rungs.length <= nominal + (scheme === 'B' ? GAIN_PEAKS : 0));
      assert.ok(d.rungs.slice(0, nominal).every((t, i) => t.rung === i && t.gain === 1));
    }
  });

  test(`scheme ${scheme}: mild pixel noise is survived`, () => {
    const img = syntheticPhoto(900, 700, 3);
    const marked = embed(img, ID, { scheme, rung: rungs[1] });
    const g = xoshiro128ss(9);
    const noisy = new Uint8Array(marked.data);
    for (let i = 0; i < noisy.length; i++) if ((i & 3) !== 3) noisy[i] = Math.max(0, Math.min(255, noisy[i] + Math.round((g.nextFloat() - 0.5) * 6)));
    const d = detect({ ...marked, data: noisy }, scheme);
    assert.equal(d.photoId, ID);
  });
}

test('embed is deterministic and only touches the scheme channels', () => {
  const img = syntheticPhoto(640, 512, 4);
  const a = embed(img, ID, { scheme: 'A', rung: 0 });
  const b = embed(img, ID, { scheme: 'A', rung: 0 });
  assert.deepEqual(a.data, b.data);
  for (let p = 0; p < img.data.length; p += 4) {
    assert.equal(a.data[p + 1], img.data[p + 1]);
    assert.equal(a.data[p + 2], img.data[p + 2]);
    assert.equal(a.data[p + 3], img.data[p + 3]);
  }
  const m = embed(img, ID, { scheme: 'B', rung: 0 });
  for (let p = 0; p < img.data.length; p += 4) assert.equal(m.data[p + 3], img.data[p + 3]);
});

test('a mark is scheme specific', () => {
  const img = syntheticPhoto(800, 600, 5);
  assert.equal(detect(embed(img, ID, { scheme: 'B', rung: 1 }), 'A').found, false);
  assert.equal(detect(embed(img, ID, { scheme: 'A', rung: 4 }), 'B').found, false);
});

test('expected-ID BER trace has one entry per rung', () => {
  const img = syntheticPhoto(800, 600, 6);
  const marked = embed(img, ID, { scheme: 'B', rung: 2 });
  const d = detectDetailed(marked, 'B', ID);
  assert.ok((d.expectedBer?.length ?? 0) >= LADDER_B.length);
  assert.ok(Math.min(...(d.expectedBer as number[])) < 0.01);
  assert.equal(USED_SLOTS, 6400);
});

test('input validation', () => {
  const small: RgbaImage = syntheticPhoto(511, 800, 1);
  assert.throws(() => embed(small, ID, { scheme: 'B', rung: 0 }), TooSmallError);
  const img = syntheticPhoto(600, 600, 1);
  assert.throws(() => embed(img, ID, { scheme: 'B', rung: 99 }), RangeError);
  assert.throws(() => embed(img, 'nothex', { scheme: 'B', rung: 0 }));
  // Detection never throws on odd sizes.
  for (const [w, h] of [[0, 0], [1, 1], [9, 700], [300, 200]]) {
    const d = detect({ width: w, height: h, data: new Uint8Array(w * h * 4).fill(77) }, 'B');
    assert.equal(d.found, false);
  }
});
