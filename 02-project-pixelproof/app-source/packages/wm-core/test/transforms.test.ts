import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { dct1d, dct2, dct2Block, idct1d, idct2, idct2Padded } from '../src/dct';
import { dwt1d, dwt2, idwt1d, idwt2, type Subbands } from '../src/dwt';
import { maxAbsDiff, planeFormula, vec } from './helpers';

const V = vec('transforms.json');

interface Stats { sum: number; sumsq: number; weighted: number }

function stats(a: Float64Array): Stats {
  let sum = 0, sumsq = 0, weighted = 0;
  for (let i = 0; i < a.length; i++) {
    sum += a[i];
    sumsq += a[i] * a[i];
    weighted += a[i] * ((i % 97) + 1); // index r·w + c, as in the generator
  }
  return { sum, sumsq, weighted };
}

function close(actual: number, expected: number, rel: number, what: string) {
  const tol = rel * Math.max(1, Math.abs(expected));
  assert.ok(Math.abs(actual - expected) <= tol, `${what}: ${actual} vs ${expected}`);
}

function checkStats(a: Float64Array, _w: number, s: Stats, what: string) {
  const got = stats(a);
  close(got.sum, s.sum, 1e-10, what + ' sum');
  close(got.sumsq, s.sumsq, 1e-10, what + ' sumsq');
  close(got.weighted, s.weighted, 1e-10, what + ' weighted');
}

function checkSamples(a: Float64Array, w: number, samples: { r: number; c: number; v: number }[], what: string) {
  for (const s of samples) close(a[s.r * w + s.c], s.v, 1e-9, `${what}[${s.r},${s.c}]`);
}

test('1-D DCT matches scipy ortho and inverts', () => {
  const x = Float64Array.from(V.dct1d16.input as number[]);
  const y = dct1d(x);
  assert.ok(maxAbsDiff(y, V.dct1d16.output) < 1e-12);
  assert.ok(maxAbsDiff(idct1d(y), x) < 1e-12);
});

test('2-D DCT 16x16 matches scipy dctn ortho', () => {
  const x = Float64Array.from((V.dct2d16.input as number[][]).flat());
  const y = dct2(x, 16);
  assert.ok(maxAbsDiff(y, (V.dct2d16.output as number[][]).flat()) < 1e-10);
  assert.ok(maxAbsDiff(idct2(y, 16), x) < 1e-10);
});

test('512x512 DCT top-left 256 block matches scipy', () => {
  const p = planeFormula(512, V.dct512.salt);
  const block = dct2Block(p, 512, 256);
  checkStats(block, 256, V.dct512.block256_stats, 'block');
  checkSamples(block, 256, V.dct512.block256_samples, 'block');
  const full = dct2(p, 512);
  checkStats(full, 512, V.dct512.full_stats, 'full');
});

test('idct2Padded inverts a zero-padded block', () => {
  const p = planeFormula(512, 3);
  const block = dct2Block(p, 512, 256);
  const back = idct2Padded(block, 256, 512);
  const again = dct2Block(back, 512, 256);
  assert.ok(maxAbsDiff(again, block) < 1e-8);
  const full = dct2(p, 512);
  assert.ok(maxAbsDiff(idct2(full, 512), p) < 1e-9);
});

test('1-D and 8x8 DWT match pywt periodization', () => {
  const x = Float64Array.from(V.dwt1d16.input as number[]);
  const { cA, cD } = dwt1d(x);
  assert.ok(maxAbsDiff(cA, V.dwt1d16.cA) < 1e-12);
  assert.ok(maxAbsDiff(cD, V.dwt1d16.cD) < 1e-12);
  assert.ok(maxAbsDiff(idwt1d(cA, cD), x) < 1e-12);
  const s = dwt2(Float64Array.from((V.dwt8x8.input as number[][]).flat()), 8);
  for (const k of ['cA', 'cH', 'cV', 'cD'] as const) assert.ok(maxAbsDiff(s[k], (V.dwt8x8[k] as number[][]).flat()) < 1e-12, k);
});

test('DWT of the DCT block and of a 256 plane match pywt', () => {
  const block = dct2Block(planeFormula(512, 0), 512, 256);
  const b = dwt2(block, 256);
  for (const k of ['cA', 'cH', 'cV', 'cD'] as const) {
    checkStats(b[k], 128, V.dwt_of_dct_block[k].stats, 'dctblock ' + k);
    checkSamples(b[k], 128, V.dwt_of_dct_block[k].samples, 'dctblock ' + k);
  }
  const p = planeFormula(256, V.dwt256.salt);
  const c: Subbands = dwt2(p, 256);
  for (const k of ['cA', 'cH', 'cV', 'cD'] as const) {
    checkStats(c[k], 128, V.dwt256[k].stats, 'p256 ' + k);
    checkSamples(c[k], 128, V.dwt256[k].samples, 'p256 ' + k);
  }
  assert.ok(maxAbsDiff(idwt2(c), p) < 1e-9);
});
