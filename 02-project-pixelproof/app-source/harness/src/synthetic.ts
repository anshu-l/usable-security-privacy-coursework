// Deterministic photo-like RGBA used for timing (no corpus needed).
import type { RgbaImage } from '../../packages/wm-core/src';
import { xoshiro128ss } from '../../packages/wm-core/src';

export function syntheticPhoto(width: number, height: number, seed: number): RgbaImage {
  const g = xoshiro128ss(seed);
  const data = new Uint8Array(width * height * 4);
  const f1 = 2 + g.nextFloat() * 4, f2 = 1 + g.nextFloat() * 3, ph = g.nextFloat() * 6;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width, v = y / height;
      const n = (g.nextFloat() - 0.5) * 10;
      const p = (y * width + x) * 4;
      data[p] = clamp(90 + 70 * Math.sin(f1 * u * Math.PI + ph) + 40 * v + n);
      data[p + 1] = clamp(100 + 60 * Math.cos(f2 * v * Math.PI) + 30 * u + n);
      data[p + 2] = clamp(120 + 50 * Math.sin((u + v) * f2 * Math.PI) + n);
      data[p + 3] = 255;
    }
  }
  return { width, height, data };
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}
