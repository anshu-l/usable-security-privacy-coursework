// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { InputSpec } from '../../src/engine/config';
import {
  centerCrop,
  channelMeans,
  precomputeCoefficients,
  preprocess,
  PROBE_FRACTIONS,
  probeTensor,
  resizePillow,
  rgbaToRgb,
  shortestEdgeSize,
  softmaxProbability,
  toTensor,
  type RgbImage,
} from '../../src/engine/preprocess';

/** Grey image whose R=G=B values are given per pixel. */
function grey(width: number, height: number, values: readonly number[]): RgbImage {
  const data = new Uint8Array(width * height * 3);
  values.forEach((v, i) => data.fill(v, i * 3, i * 3 + 3));
  return { width, height, data };
}
const channel0 = (img: RgbImage): number[] => Array.from(img.data.filter((_, i) => i % 3 === 0));

describe('Pillow-compatible resize', () => {
  it('matches a hand-derived bilinear 4→2 downscale', () => {
    // scale 2 → support 2; output 0 weights inputs 0,1,2 by 3/7,3/7,1/7 → 0·3/7 + 70·3/7 + 140/7 = 50
    // output 1 weights inputs 1,2,3 by 1/7,3/7,3/7 → 70/7 + 140·3/7 + 210·3/7 = 160
    expect(channel0(resizePillow(grey(4, 1, [0, 70, 140, 210]), 2, 1, 'bilinear'))).toEqual([50, 160]);
  });

  it('matches a hand-derived bilinear 2→4 upscale', () => {
    // centres at 0.25, 0.75, 1.25, 1.75 → [0, 25, 75, 100] for input [0, 100]
    expect(channel0(resizePillow(grey(2, 1, [0, 100]), 4, 1, 'bilinear'))).toEqual([0, 25, 75, 100]);
  });

  it('keeps constant images constant (both filters, both directions)', () => {
    const flat = grey(7, 5, new Array<number>(35).fill(173));
    for (const filter of ['bilinear', 'bicubic'] as const) {
      for (const [w, h] of [[3, 2], [13, 11], [7, 5]]) {
        const out = resizePillow(flat, w ?? 1, h ?? 1, filter);
        expect(out.width).toBe(w);
        expect(out.height).toBe(h);
        expect(new Set(out.data)).toEqual(new Set([173]));
      }
    }
  });

  it('returns the same pixels when the size is unchanged', () => {
    const img = grey(3, 2, [1, 2, 3, 4, 5, 6]);
    expect(resizePillow(img, 3, 2, 'bicubic').data).toEqual(img.data);
  });

  it('clamps bicubic overshoot to 0–255', () => {
    const edge = grey(8, 1, [0, 0, 0, 0, 255, 255, 255, 255]);
    const out = resizePillow(edge, 16, 1, 'bicubic');
    expect(Math.min(...out.data)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...out.data)).toBeLessThanOrEqual(255);
  });

  it('builds fixed-point weights that sum to 1.0 (2^22) per output pixel', () => {
    for (const filter of ['bilinear', 'bicubic'] as const) {
      const { ksize, weights } = precomputeCoefficients(640, 224, filter);
      for (let xx = 0; xx < 224; xx++) {
        const sum = weights.slice(xx * ksize, (xx + 1) * ksize).reduce((a, b) => a + b, 0);
        expect(Math.abs(sum - 2 ** 22)).toBeLessThan(ksize);
      }
    }
  });

  it('rejects invalid sizes', () => {
    expect(() => resizePillow(grey(2, 2, [0, 0, 0, 0]), 0, 2, 'bilinear')).toThrow(RangeError);
    expect(() => resizePillow(grey(2, 2, [0, 0, 0, 0]), 1.5, 2, 'bilinear')).toThrow(RangeError);
  });
});

describe('other preprocessing steps', () => {
  it('drops alpha without compositing', () => {
    const rgb = rgbaToRgb(new Uint8Array([10, 20, 30, 0, 40, 50, 60, 255]), 2, 1);
    expect(Array.from(rgb.data)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(() => rgbaToRgb(new Uint8Array(7), 2, 1)).toThrow(RangeError);
  });

  it('computes Hugging Face shortest-edge sizes', () => {
    expect(shortestEdgeSize(640, 480, 256)).toEqual({ width: 341, height: 256 });
    expect(shortestEdgeSize(480, 640, 256)).toEqual({ width: 256, height: 341 });
  });

  it('centre-crops with offsets rounded down', () => {
    const img = grey(5, 1, [1, 2, 3, 4, 5]);
    expect(channel0(centerCrop(img, 2, 1))).toEqual([2, 3]);
    expect(() => centerCrop(img, 6, 1)).toThrow(RangeError);
  });

  it('rescales and normalises into planar NCHW', () => {
    const img: RgbImage = { width: 2, height: 1, data: new Uint8Array([0, 255, 51, 255, 0, 102]) };
    const t = toTensor(img, { rescaleFactor: 1 / 255, mean: [0.5, 0.5, 0.5], std: [0.5, 0.5, 0.5] });
    expect(Array.from(t).map((v) => Number(v.toFixed(4)))).toEqual([-1, 1, 1, -1, -0.6, -0.2]);
  });

  it('runs the whole chain to the model input size', () => {
    const spec: InputSpec = {
      name: 'pixel_values', width: 4, height: 4, resize: { mode: 'shortestEdge', size: 5 }, resample: 'bicubic',
      centerCrop: { width: 4, height: 4 }, rescaleFactor: 1 / 255, mean: [0, 0, 0], std: [1, 1, 1], layout: 'NCHW',
    };
    const rgba = new Uint8Array(10 * 8 * 4).fill(255);
    const tensor = preprocess(rgba, 10, 8, spec);
    expect(tensor).toHaveLength(3 * 4 * 4);
    expect(channelMeans(tensor, 4, 4).map((v) => Number(v.toFixed(5)))).toEqual([1, 1, 1]);
    expect(() => preprocess(rgba, 10, 8, { ...spec, width: 5 })).toThrow(RangeError);
  });

  it('probes the same positions as the Colab notebook', () => {
    const tensor = new Float32Array(3 * 224 * 224).map((_, i) => i);
    const probe = probeTensor(tensor, 224, 224, PROBE_FRACTIONS);
    expect(probe[0]).toEqual([0, 223, 111 * 224 + 111, 223 * 224, 223 * 224 + 223, 167 * 224 + 55]);
    expect(probe[1]?.[0]).toBe(224 * 224);
  });
});

describe('softmaxProbability', () => {
  it('matches the definition and is numerically stable', () => {
    expect(softmaxProbability([0, 0], 0)).toBeCloseTo(0.5);
    expect(softmaxProbability([2, 0], 0)).toBeCloseTo(Math.exp(2) / (Math.exp(2) + 1));
    expect(softmaxProbability([1000, 0], 0)).toBeCloseTo(1);
    expect(softmaxProbability([1, 2], 5)).toBeNaN();
  });
});
