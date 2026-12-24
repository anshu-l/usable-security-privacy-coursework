// Resampling used by the working plane, dHash and the embed upsampler.
//
// Area averaging treats every pixel as a unit square of constant value and
// gives each output pixel the mean over its footprint [o·s, (o+1)·s), s = in/out.
// It works for any ratio (including upscaling) and is applied separably,
// horizontal pass first, then vertical.

import type { RgbaImage } from './api';

/** Sparse 1-D resampling matrix in CSR form. */
export interface Weights1D {
  outLen: number;
  start: Int32Array; // row o uses entries start[o] .. start[o+1)
  index: Int32Array;
  weight: Float64Array;
}

const areaCache = new Map<string, Weights1D>();

export function areaWeights(inLen: number, outLen: number): Weights1D {
  const key = inLen + ':' + outLen;
  const cached = areaCache.get(key);
  if (cached) return cached;
  const w = areaWeightsRange(0, inLen, inLen, outLen);
  areaCache.set(key, w);
  return w;
}

/**
 * Area weights for the real-valued source interval [lo, hi) of an inLen-pixel
 * line, split into outLen equal output pixels (used to re-register a photo
 * inside a screenshot with sub-pixel edges). Samples outside [0, inLen) are
 * clamped away. With lo = 0, hi = inLen this is the plain area average.
 */
export function areaWeightsRange(lo: number, hi: number, inLen: number, outLen: number): Weights1D {
  const s = (hi - lo) / outLen;
  const start = new Int32Array(outLen + 1);
  const idx: number[] = [];
  const wts: number[] = [];
  for (let o = 0; o < outLen; o++) {
    start[o] = idx.length;
    const a = lo + o * s;
    const b = lo + (o + 1) * s;
    const i0 = Math.max(0, Math.floor(a));
    const i1 = Math.min(inLen - 1, Math.ceil(b) - 1);
    for (let i = i0; i <= i1; i++) {
      const w = Math.min(b, i + 1) - Math.max(a, i);
      if (w > 0) {
        idx.push(i);
        wts.push(w / s);
      }
    }
  }
  start[outLen] = idx.length;
  return { outLen, start, index: Int32Array.from(idx), weight: Float64Array.from(wts) };
}

/**
 * Area-average an RGBA image to ow×oh of one linear channel combination
 * cR·R + cG·G + cB·B (e.g. 1,0,0 for red, Rec. 601 weights for luma).
 */
export function areaPlane(
  img: RgbaImage, ow: number, oh: number, cR: number, cG: number, cB: number,
  region?: { x0: number; y0: number; x1: number; y1: number },
): Float64Array {
  const { width: w, height: h, data } = img;
  const wx = region ? areaWeightsRange(region.x0, region.x1, w, ow) : areaWeights(w, ow);
  const wy = region ? areaWeightsRange(region.y0, region.y1, h, oh) : areaWeights(h, oh);
  // Horizontal pass: only the rows the vertical pass reads.
  const rowLo = wy.index.length ? wy.index[0] : 0;
  const rowHi = wy.index.length ? wy.index[wy.index.length - 1] : -1;
  const tmp = new Float64Array(h * ow);
  const row = new Float64Array(w);
  for (let y = rowLo; y <= rowHi; y++) {
    let p = y * w * 4;
    for (let x = 0; x < w; x++, p += 4) row[x] = cR * data[p] + cG * data[p + 1] + cB * data[p + 2];
    const base = y * ow;
    for (let o = 0; o < ow; o++) {
      let acc = 0;
      for (let k = wx.start[o]; k < wx.start[o + 1]; k++) acc += wx.weight[k] * row[wx.index[k]];
      tmp[base + o] = acc;
    }
  }
  // Vertical pass.
  const out = new Float64Array(ow * oh);
  for (let o = 0; o < oh; o++) {
    const base = o * ow;
    for (let k = wy.start[o]; k < wy.start[o + 1]; k++) {
      const wgt = wy.weight[k];
      const src = wy.index[k] * ow;
      for (let x = 0; x < ow; x++) out[base + x] += wgt * tmp[src + x];
    }
  }
  return out;
}

/** Bilinear (half-pixel-centre, edge-clamped) taps for upsampling inLen → outLen. */
export interface BilinearTaps {
  i0: Int32Array;
  i1: Int32Array;
  f: Float64Array; // weight of i1
}

export function bilinearTaps(inLen: number, outLen: number): BilinearTaps {
  const i0 = new Int32Array(outLen);
  const i1 = new Int32Array(outLen);
  const f = new Float64Array(outLen);
  const s = inLen / outLen;
  for (let x = 0; x < outLen; x++) {
    let u = (x + 0.5) * s - 0.5;
    if (u < 0) u = 0;
    if (u > inLen - 1) u = inLen - 1;
    const a = Math.floor(u);
    const b = a + 1 < inLen ? a + 1 : a;
    i0[x] = a;
    i1[x] = b;
    f[x] = u - a;
  }
  return { i0, i1, f };
}

/**
 * Adds a pw×ph difference plane, bilinearly upsampled to the image size, to
 * the channels selected by the mask (bit 0 = R, 1 = G, 2 = B). Rounds and
 * clamps to 0..255. Alpha is copied.
 */
export function addUpsampled(img: RgbaImage, diff: Float64Array, pw: number, ph: number, mask: number): RgbaImage {
  const { width: w, height: h, data } = img;
  const out = new Uint8Array(data.length);
  out.set(data);
  const tx = bilinearTaps(pw, w);
  const ty = bilinearTaps(ph, h);
  const line = new Float64Array(w);
  const doR = (mask & 1) !== 0, doG = (mask & 2) !== 0, doB = (mask & 4) !== 0;
  for (let y = 0; y < h; y++) {
    const r0 = ty.i0[y] * pw;
    const r1 = ty.i1[y] * pw;
    const fy = ty.f[y];
    for (let x = 0; x < w; x++) {
      const a = tx.i0[x], b = tx.i1[x], fx = tx.f[x];
      const top = diff[r0 + a] + fx * (diff[r0 + b] - diff[r0 + a]);
      const bot = diff[r1 + a] + fx * (diff[r1 + b] - diff[r1 + a]);
      line[x] = top + fy * (bot - top);
    }
    let p = y * w * 4;
    for (let x = 0; x < w; x++, p += 4) {
      const d = line[x];
      if (doR) out[p] = clampRound(data[p] + d);
      if (doG) out[p + 1] = clampRound(data[p + 1] + d);
      if (doB) out[p + 2] = clampRound(data[p + 2] + d);
    }
  }
  return { width: w, height: h, data: out };
}

function clampRound(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

/**
 * Dense 1-D operator M = AreaDown(full→p) · BilinearUp(p→full), p×p row-major.
 * It is what the detector "sees" of a plane-domain change after the embedder
 * upsamples it, so the embedder can pre-compensate the low-pass loss.
 */
export function upDownOperator(p: number, full: number): Float64Array {
  const down = areaWeights(full, p);
  const up = bilinearTaps(p, full);
  const m = new Float64Array(p * p);
  for (let o = 0; o < p; o++) {
    for (let k = down.start[o]; k < down.start[o + 1]; k++) {
      const x = down.index[k];
      const w = down.weight[k];
      m[o * p + up.i0[x]] += w * (1 - up.f[x]);
      m[o * p + up.i1[x]] += w * up.f[x];
    }
  }
  return m;
}

/** Banded view of a dense p×p operator (it is banded: up/down only mix neighbours). */
export interface Banded {
  p: number;
  lo: Int32Array;
  hi: Int32Array;
  m: Float64Array;
}

export function toBanded(m: Float64Array, p: number): Banded {
  const lo = new Int32Array(p);
  const hi = new Int32Array(p);
  for (let o = 0; o < p; o++) {
    let a = p, b = -1;
    for (let i = 0; i < p; i++) {
      if (m[o * p + i] !== 0) {
        if (i < a) a = i;
        b = i;
      }
    }
    lo[o] = b < 0 ? 0 : a;
    hi[o] = b < 0 ? -1 : b;
  }
  return { p, lo, hi, m };
}

/** out = My · x · Mxᵀ for a p×p plane x (rows use My, columns use Mx). */
export function applySeparable(x: Float64Array, mx: Banded, my: Banded): Float64Array {
  const p = mx.p;
  const tmp = new Float64Array(p * p);
  for (let r = 0; r < p; r++) {
    const base = r * p;
    for (let o = 0; o < p; o++) {
      let acc = 0;
      for (let i = mx.lo[o]; i <= mx.hi[o]; i++) acc += mx.m[o * p + i] * x[base + i];
      tmp[base + o] = acc;
    }
  }
  const out = new Float64Array(p * p);
  for (let o = 0; o < p; o++) {
    const base = o * p;
    for (let i = my.lo[o]; i <= my.hi[o]; i++) {
      const w = my.m[o * p + i];
      const src = i * p;
      for (let c = 0; c < p; c++) out[base + c] += w * tmp[src + c];
    }
  }
  return out;
}
