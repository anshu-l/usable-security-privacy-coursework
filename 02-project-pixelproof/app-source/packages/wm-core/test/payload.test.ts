import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DITHER_SEED, PERM_SEED, SLOT_COUNT, USED_SLOTS, WHITEN_SEED } from '../src/constants';
import { crc32 } from '../src/crc32';
import { buildCodeword, isValidPhotoId, parseCodeword, whiten, whiteningBits } from '../src/payload';
import { prngBits, seededPermutation, xoshiro128ss } from '../src/prng';
import { slotTables } from '../src/watermark';
import { vec } from './helpers';

const P = vec('payload.json');
const bitsStr = (b: Uint8Array) => Array.from(b).join('');

test('seeds in constants match the vectors', () => {
  assert.equal(P.whiten_seed, WHITEN_SEED);
  assert.equal(P.perm_seed, PERM_SEED);
  assert.equal(P.dither_seed, DITHER_SEED);
});

test('xoshiro128** stream matches the Python port', () => {
  const g = xoshiro128ss(0x12345678);
  assert.deepEqual(Array.from({ length: 8 }, () => g.nextU32()), P.xoshiro_seed_0x12345678_first8);
});

test('below() is in range and deterministic', () => {
  const a = xoshiro128ss(7), b = xoshiro128ss(7);
  for (let i = 0; i < 1000; i++) {
    const n = 1 + (i * 7919) % 100000;
    const x = a.below(n);
    assert.equal(x, b.below(n));
    assert.ok(x >= 0 && x < n);
  }
  assert.throws(() => a.below(0));
});

test('whitening bits match vectors', () => {
  assert.equal(bitsStr(whiteningBits()), P.whitening_bits);
  assert.equal(bitsStr(prngBits(WHITEN_SEED, 100)), P.whitening_bits);
});

test('permutation is a deterministic bijection matching the Python port', () => {
  const p = seededPermutation(PERM_SEED, SLOT_COUNT);
  assert.deepEqual(Array.from(p.slice(0, 32)), P.perm_first32);
  const seen = new Uint8Array(SLOT_COUNT);
  for (const v of p) seen[v]++;
  assert.ok(seen.every((c) => c === 1));
  let sum = 0, weighted = 0;
  for (let i = 0; i < USED_SLOTS; i++) {
    sum += p[i];
    weighted = (weighted + (i + 1) * p[i]) % 1_000_000_007;
  }
  assert.equal(sum, P.perm_sum_first6400);
  assert.equal(weighted, P.perm_weighted_first6400);
  assert.deepEqual(Array.from(slotTables().coef.slice(0, 32)), P.perm_first32);
});

test('dither stream matches the Python port', () => {
  const d = slotTables().dither;
  P.dither_first16.forEach((v: number, i: number) => assert.equal(d[i], v));
});

test('crc32 equals zlib', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('codeword, CRC and whitening match vectors and parse back', () => {
  for (const c of P.cases) {
    const cw = buildCodeword(c.photo_id, 1);
    assert.equal(bitsStr(cw), c.codeword, c.photo_id);
    assert.equal(bitsStr(whiten(cw)), c.whitened, c.photo_id);
    assert.deepEqual(parseCodeword(cw), { version: 1, photoId: c.photo_id, crcOk: true });
    assert.deepEqual(parseCodeword(whiten(whiten(cw))).photoId, c.photo_id);
    const bad = cw.slice();
    bad[40] ^= 1;
    assert.equal(parseCodeword(bad).crcOk, false);
  }
});

test('photo id validation', () => {
  assert.ok(isValidPhotoId('0123456789abcdef'));
  assert.ok(!isValidPhotoId('0000000000000000'));
  assert.ok(!isValidPhotoId('ffffffffffffffff'));
  assert.ok(!isValidPhotoId('0123456789ABCDEF'));
  assert.throws(() => buildCodeword('xyz', 1));
});
