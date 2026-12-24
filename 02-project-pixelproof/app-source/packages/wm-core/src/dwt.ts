// One-level 2-D Daubechies-4 DWT in periodization mode, equal to
// pywt.dwt2(x, "db4", mode="periodization") → (cA, (cH, cV, cD)), where cH is
// high-pass along axis 0 (rows index) and low-pass along axis 1.
// pywt periodization: a[i] = Σ_j lo[j] · x[(2i + F/2 − j) mod N].
// The transform is orthogonal, so the inverse is its exact transpose.

export const DB4_DEC_LO: readonly number[] = [
  -0.010597401785069032, 0.0328830116668852, 0.030841381835560764, -0.18703481171909309,
  -0.027983769416859854, 0.6308807679298589, 0.7148465705529157, 0.2303778133088965,
];
export const DB4_DEC_HI: readonly number[] = [
  -0.2303778133088965, 0.7148465705529157, -0.6308807679298589, -0.027983769416859854,
  0.18703481171909309, 0.030841381835560764, -0.0328830116668852, -0.010597401785069032,
];

const F = 8;
const OFF = F / 2;

/** 1-D analysis of n samples at src[o + k·s] into lo/hi halves (each n/2, unit stride). */
function analyze(src: Float64Array, o: number, s: number, n: number, lo: Float64Array, hi: Float64Array): void {
  const h = n >> 1;
  for (let i = 0; i < h; i++) {
    let a = 0;
    let d = 0;
    for (let j = 0; j < F; j++) {
      let m = (2 * i + OFF - j) % n;
      if (m < 0) m += n;
      const v = src[o + m * s];
      a += DB4_DEC_LO[j] * v;
      d += DB4_DEC_HI[j] * v;
    }
    lo[i] = a;
    hi[i] = d;
  }
}

/** Transpose of analyze: accumulates into dst[o + k·s] (dst must be zeroed). */
function synthesize(lo: Float64Array, hi: Float64Array, n: number, dst: Float64Array, o: number, s: number): void {
  const h = n >> 1;
  for (let i = 0; i < h; i++) {
    const a = lo[i];
    const d = hi[i];
    for (let j = 0; j < F; j++) {
      let m = (2 * i + OFF - j) % n;
      if (m < 0) m += n;
      dst[o + m * s] += DB4_DEC_LO[j] * a + DB4_DEC_HI[j] * d;
    }
  }
}

export interface Subbands {
  size: number; // side of each subband (n/2)
  cA: Float64Array;
  cH: Float64Array;
  cV: Float64Array;
  cD: Float64Array;
}

/** 1-D transform matching pywt.dwt(x, "db4", mode="periodization"). */
export function dwt1d(x: Float64Array): { cA: Float64Array; cD: Float64Array } {
  const h = x.length >> 1;
  const cA = new Float64Array(h);
  const cD = new Float64Array(h);
  analyze(x, 0, 1, x.length, cA, cD);
  return { cA, cD };
}

export function idwt1d(cA: Float64Array, cD: Float64Array): Float64Array {
  const out = new Float64Array(cA.length * 2);
  synthesize(cA, cD, out.length, out, 0, 1);
  return out;
}

export function dwt2(x: Float64Array, n: number): Subbands {
  if (x.length !== n * n || n % 2 !== 0) throw new RangeError('dwt2 size');
  const h = n >> 1;
  // Axis 0 (down each column) → L (h×n) and H (h×n).
  const L = new Float64Array(h * n);
  const H = new Float64Array(h * n);
  const lo = new Float64Array(h);
  const hi = new Float64Array(h);
  for (let c = 0; c < n; c++) {
    analyze(x, c, n, n, lo, hi);
    for (let i = 0; i < h; i++) {
      L[i * n + c] = lo[i];
      H[i * n + c] = hi[i];
    }
  }
  // Axis 1 (along each row).
  const cA = new Float64Array(h * h);
  const cV = new Float64Array(h * h);
  const cH = new Float64Array(h * h);
  const cD = new Float64Array(h * h);
  for (let r = 0; r < h; r++) {
    analyze(L, r * n, 1, n, lo, hi);
    cA.set(lo, r * h);
    cV.set(hi, r * h);
    analyze(H, r * n, 1, n, lo, hi);
    cH.set(lo, r * h);
    cD.set(hi, r * h);
  }
  return { size: h, cA, cH, cV, cD };
}

export function idwt2(b: Subbands): Float64Array {
  const h = b.size;
  const n = 2 * h;
  const L = new Float64Array(h * n);
  const H = new Float64Array(h * n);
  for (let r = 0; r < h; r++) {
    synthesize(b.cA.subarray(r * h, r * h + h), b.cV.subarray(r * h, r * h + h), n, L, r * n, 1);
    synthesize(b.cH.subarray(r * h, r * h + h), b.cD.subarray(r * h, r * h + h), n, H, r * n, 1);
  }
  const out = new Float64Array(n * n);
  const lo = new Float64Array(h);
  const hi = new Float64Array(h);
  for (let c = 0; c < n; c++) {
    for (let i = 0; i < h; i++) {
      lo[i] = L[i * n + c];
      hi[i] = H[i * n + c];
    }
    synthesize(lo, hi, n, out, c, n);
  }
  return out;
}
