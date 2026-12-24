// Orthonormal DCT-II / DCT-III (= scipy.fft.dct(x, norm="ortho") and idct),
// computed with Makhoul's N-point FFT reordering. Two real sequences share one
// complex FFT, halving the work on the phone.

import { fft, fftPlan, type FftPlan } from './fft';

interface DctPlan {
  n: number;
  fft: FftPlan;
  cos: Float64Array; // cos(πk/2N)
  sin: Float64Array; // sin(πk/2N)
  scale: Float64Array; // ortho factor per k
  re: Float64Array;
  im: Float64Array;
}

const dctPlans = new Map<number, DctPlan>();

function dctPlan(n: number): DctPlan {
  const cached = dctPlans.get(n);
  if (cached) return cached;
  const cos = new Float64Array(n);
  const sin = new Float64Array(n);
  const scale = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    cos[k] = Math.cos((Math.PI * k) / (2 * n));
    sin[k] = Math.sin((Math.PI * k) / (2 * n));
    scale[k] = k === 0 ? Math.sqrt(1 / n) : Math.sqrt(2 / n);
  }
  const plan = { n, fft: fftPlan(n), cos, sin, scale, re: new Float64Array(n), im: new Float64Array(n) };
  dctPlans.set(n, plan);
  return plan;
}

/**
 * DCT-II of two length-N sequences at once. x1/x2 are read with stride
 * `inStride` from offsets o1/o2; the first `keep` outputs are written with
 * `outStride` from offsets p1/p2.
 */
function dctPair(
  plan: DctPlan,
  src: Float64Array, o1: number, o2: number, inStride: number,
  dst: Float64Array, p1: number, p2: number, outStride: number, keep: number,
): void {
  const { n, re, im, cos, sin, scale } = plan;
  const half = n >> 1;
  for (let i = 0; i < half; i++) {
    const e = 2 * i * inStride;
    const od = e + inStride;
    re[i] = src[o1 + e];
    im[i] = src[o2 + e];
    re[n - 1 - i] = src[o1 + od];
    im[n - 1 - i] = src[o2 + od];
  }
  fft(plan.fft, re, im);
  for (let k = 0; k < keep; k++) {
    const nk = k === 0 ? 0 : n - k;
    const a = re[k], b = im[k], c = re[nk], d = im[nk];
    const v1r = (a + c) / 2, v1i = (b - d) / 2;
    const v2r = (b + d) / 2, v2i = (c - a) / 2;
    dst[p1 + k * outStride] = scale[k] * (v1r * cos[k] + v1i * sin[k]);
    dst[p2 + k * outStride] = scale[k] * (v2r * cos[k] + v2i * sin[k]);
  }
}

/**
 * Inverse (DCT-III, ortho) of two sequences whose first `len` coefficients are
 * given (the rest are zero). Writes N outputs each.
 */
function idctPair(
  plan: DctPlan,
  src: Float64Array, o1: number, o2: number, inStride: number, len: number,
  dst: Float64Array, p1: number, p2: number, outStride: number,
): void {
  const { n, re, im, cos, sin, scale } = plan;
  const coef = (o: number, k: number): number => (k < len ? src[o + k * inStride] / scale[k] : 0);
  for (let k = 0; k < n; k++) {
    let v1r: number, v1i: number, v2r: number, v2i: number;
    if (k === 0) {
      v1r = coef(o1, 0); v1i = 0;
      v2r = coef(o2, 0); v2i = 0;
    } else {
      const a1 = coef(o1, k), b1 = coef(o1, n - k);
      const a2 = coef(o2, k), b2 = coef(o2, n - k);
      v1r = a1 * cos[k] + b1 * sin[k]; v1i = a1 * sin[k] - b1 * cos[k];
      v2r = a2 * cos[k] + b2 * sin[k]; v2i = a2 * sin[k] - b2 * cos[k];
    }
    // Z = V1 + i·V2, inverse FFT via conjugation.
    re[k] = v1r - v2i;
    im[k] = -(v1i + v2r);
  }
  fft(plan.fft, re, im);
  const half = n >> 1;
  for (let i = 0; i < half; i++) {
    // conj and 1/N: real part = v1, imag part = v2
    dst[p1 + 2 * i * outStride] = re[i] / n;
    dst[p2 + 2 * i * outStride] = -im[i] / n;
    dst[p1 + (2 * i + 1) * outStride] = re[n - 1 - i] / n;
    dst[p2 + (2 * i + 1) * outStride] = -im[n - 1 - i] / n;
  }
}

/** 1-D ortho DCT-II of a whole array (length must be a power of two ≥ 2). */
export function dct1d(x: Float64Array): Float64Array {
  const n = x.length;
  const out = new Float64Array(n);
  const tmp = new Float64Array(n);
  dctPair(dctPlan(n), x, 0, 0, 1, tmp, 0, 0, 1, n);
  out.set(tmp);
  return out;
}

/** 1-D ortho DCT-III (inverse of dct1d). */
export function idct1d(x: Float64Array): Float64Array {
  const n = x.length;
  const out = new Float64Array(n);
  const tmp = new Float64Array(n);
  idctPair(dctPlan(n), x, 0, 0, 1, n, tmp, 0, 0, 1);
  out.set(tmp);
  return out;
}

/**
 * 2-D ortho DCT-II of an N×N row-major plane, returning only the top-left
 * keep×keep block (scipy.fft.dctn(x, norm="ortho")[:keep, :keep]).
 */
export function dct2Block(plane: Float64Array, n: number, keep: number): Float64Array {
  if (plane.length !== n * n || n % 2 !== 0 || keep > n) throw new RangeError('dct2Block size');
  const plan = dctPlan(n);
  // Rows: N rows → N×keep.
  const rows = new Float64Array(n * keep);
  for (let r = 0; r < n; r += 2) dctPair(plan, plane, r * n, (r + 1) * n, 1, rows, r * keep, (r + 1) * keep, 1, keep);
  // Columns: keep columns of length N → keep×keep.
  const out = new Float64Array(keep * keep);
  for (let c = 0; c < keep; c += 2) {
    const c2 = c + 1 < keep ? c + 1 : c;
    dctPair(plan, rows, c, c2, keep, out, c, c2, keep, keep);
  }
  return out;
}

/** Full 2-D ortho DCT-II of an N×N plane. */
export function dct2(plane: Float64Array, n: number): Float64Array {
  return dct2Block(plane, n, n);
}

/**
 * Inverse 2-D DCT of an N×N spectrum that is zero outside its top-left
 * keep×keep block (given row-major as keep×keep).
 */
export function idct2Padded(block: Float64Array, keep: number, n: number): Float64Array {
  if (block.length !== keep * keep || keep > n) throw new RangeError('idct2Padded size');
  const plan = dctPlan(n);
  // Columns: keep columns, keep coefficients each → N×keep.
  const cols = new Float64Array(n * keep);
  for (let c = 0; c < keep; c += 2) {
    const c2 = c + 1 < keep ? c + 1 : c;
    idctPair(plan, block, c, c2, keep, keep, cols, c, c2, keep);
  }
  // Rows: N rows, keep coefficients each → N×N.
  const out = new Float64Array(n * n);
  for (let r = 0; r < n; r += 2) idctPair(plan, cols, r * keep, (r + 1) * keep, 1, keep, out, r * n, (r + 1) * n, 1);
  return out;
}

export function idct2(spec: Float64Array, n: number): Float64Array {
  return idct2Padded(spec, n, n);
}
