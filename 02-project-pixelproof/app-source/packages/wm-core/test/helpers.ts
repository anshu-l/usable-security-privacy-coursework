import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RgbaImage } from '../src/api';
import { xoshiro128ss } from '../src/prng';

export const vec = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../spec/vectors/dsp', name), 'utf8'));

/** Same integer formula as harness/py/gen_dsp_vectors.py:plane_formula. */
export function planeFormula(n: number, salt: number): Float64Array {
  const out = new Float64Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let s = (r * 3 + c * 5 + salt) % 512;
      if (s > 255) s = 511 - s;
      const t = (r * 7919 + c * 104729 + ((r * c) % 65521) + salt * 31) % 61;
      out[r * n + c] = Math.floor((s * 3 + t * 2) / 4);
    }
  }
  return out;
}

/** Deterministic photo-like RGBA: gradients, a few hard-edged shapes, sensor-ish noise. */
export function syntheticPhoto(width: number, height: number, seed: number): RgbaImage {
  const g = xoshiro128ss(seed);
  const data = new Uint8Array(width * height * 4);
  const shapes = Array.from({ length: 6 }, () => ({
    cx: g.nextFloat() * width, cy: g.nextFloat() * height, r: (0.05 + 0.2 * g.nextFloat()) * Math.min(width, height),
    col: [g.nextFloat() * 200 + 20, g.nextFloat() * 200 + 20, g.nextFloat() * 200 + 20],
  }));
  const f1 = 2 + g.nextFloat() * 4, f2 = 1 + g.nextFloat() * 3, ph = g.nextFloat() * 6;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width, v = y / height;
      let r = 90 + 70 * Math.sin(f1 * u * Math.PI + ph) + 40 * v;
      let gg = 100 + 60 * Math.cos(f2 * v * Math.PI) + 30 * u;
      let b = 120 + 50 * Math.sin((u + v) * f2 * Math.PI);
      for (const s of shapes) {
        const d = Math.hypot(x - s.cx, y - s.cy);
        if (d < s.r) {
          const k = 0.7;
          r = r * (1 - k) + s.col[0] * k; gg = gg * (1 - k) + s.col[1] * k; b = b * (1 - k) + s.col[2] * k;
        }
      }
      const n = (g.nextFloat() - 0.5) * 12;
      const p = (y * width + x) * 4;
      data[p] = clamp(r + n); data[p + 1] = clamp(gg + n); data[p + 2] = clamp(b + n); data[p + 3] = 255;
    }
  }
  return { width, height, data };
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export function maxAbsDiff(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
}
