/**
 * Image preprocessing that reproduces Hugging Face's Pillow-based image processors
 * (SPEC §6.4): resize → optional centre crop → rescale → normalise → float32 NCHW.
 *
 * Resizing is a port of Pillow's `Image.resize()` for 8-bit RGB images (libImaging/Resample.c):
 * a separable two-pass convolution (horizontal, then vertical) with the filter support
 * widened by the downscale factor (i.e. antialiased), 22-bit fixed-point weights, and
 * rounding/clamping to 8 bits after each pass. Browsers' canvas scaling uses different
 * filters, so we never use it for model input.
 *
 * Pure functions only: no DOM, safe to run in the worker and in unit tests.
 *
 * Hot loops read typed arrays with `as number` instead of `?? 0`: every index is within
 * bounds by construction (sizes are checked on entry), and this runs millions of times per check.
 */
import type { InputSpec, Resample } from './config';

/** Interleaved 8-bit RGB pixels (3 bytes per pixel, row-major). */
export interface RgbImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** Drops the alpha channel, as Pillow's convert('RGB') does (no compositing). */
export function rgbaToRgb(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): RgbImage {
  if (rgba.length !== width * height * 4) throw new RangeError('RGBA buffer size does not match dimensions');
  const data = new Uint8Array(width * height * 3);
  for (let src = 0, dst = 0; src < rgba.length; src += 4, dst += 3) {
    data[dst] = rgba[src] as number;
    data[dst + 1] = rgba[src + 1] as number;
    data[dst + 2] = rgba[src + 2] as number;
  }
  return { width, height, data };
}

// --- Pillow resampling --------------------------------------------------------

interface Filter {
  readonly support: number;
  readonly weight: (x: number) => number;
}

const FILTERS: Readonly<Record<Resample, Filter>> = {
  bilinear: {
    support: 1,
    weight: (x) => {
      const ax = Math.abs(x);
      return ax < 1 ? 1 - ax : 0;
    },
  },
  bicubic: {
    // Keys cubic with a = -0.5, as in Pillow.
    support: 2,
    weight: (x) => {
      const a = -0.5;
      const ax = Math.abs(x);
      if (ax < 1) return ((a + 2) * ax - (a + 3)) * ax * ax + 1;
      if (ax < 2) return (((ax - 5) * ax + 8) * ax - 4) * a;
      return 0;
    },
  },
};

const PRECISION_BITS = 32 - 8 - 2;
const ROUNDING = 1 << (PRECISION_BITS - 1);

interface Coefficients {
  readonly ksize: number;
  /** [xmin, count] per output pixel. */
  readonly bounds: Int32Array;
  /** Fixed-point weights, ksize per output pixel. */
  readonly weights: Int32Array;
}

/** Port of Pillow's precompute_coeffs + normalize_coeffs_8bpc (full-image box). */
export function precomputeCoefficients(inSize: number, outSize: number, resample: Resample): Coefficients {
  const filter = FILTERS[resample];
  const scale = inSize / outSize;
  const filterScale = Math.max(scale, 1);
  const support = filter.support * filterScale;
  const ksize = Math.ceil(support) * 2 + 1;
  const bounds = new Int32Array(outSize * 2);
  const weights = new Int32Array(outSize * ksize);
  const k = new Float64Array(ksize);
  const invScale = 1 / filterScale;

  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    // C casts to int truncate toward zero; Math.trunc matches.
    const xmin = Math.max(Math.trunc(center - support + 0.5), 0);
    const count = Math.min(Math.trunc(center + support + 0.5), inSize) - xmin;
    let total = 0;
    k.fill(0);
    for (let x = 0; x < count; x++) {
      const w = filter.weight((x + xmin - center + 0.5) * invScale);
      k[x] = w;
      total += w;
    }
    for (let x = 0; x < ksize; x++) {
      const w = x < count && total !== 0 ? (k[x] as number) / total : 0;
      const scaled = w * (1 << PRECISION_BITS);
      weights[xx * ksize + x] = w < 0 ? Math.trunc(-0.5 + scaled) : Math.trunc(0.5 + scaled);
    }
    bounds[xx * 2] = xmin;
    bounds[xx * 2 + 1] = count;
  }
  return { ksize, bounds, weights };
}

function clip8(sum: number): number {
  const v = sum >> PRECISION_BITS;
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

function resampleHorizontal(img: RgbImage, outWidth: number, resample: Resample): RgbImage {
  const { ksize, bounds, weights } = precomputeCoefficients(img.width, outWidth, resample);
  const out = new Uint8Array(outWidth * img.height * 3);
  const src = img.data;
  for (let y = 0; y < img.height; y++) {
    const rowIn = y * img.width * 3;
    const rowOut = y * outWidth * 3;
    for (let xx = 0; xx < outWidth; xx++) {
      const xmin = bounds[xx * 2] as number;
      const count = bounds[xx * 2 + 1] as number;
      let r = ROUNDING;
      let g = ROUNDING;
      let b = ROUNDING;
      for (let x = 0; x < count; x++) {
        const w = weights[xx * ksize + x] as number;
        const p = rowIn + (xmin + x) * 3;
        r += (src[p] as number) * w;
        g += (src[p + 1] as number) * w;
        b += (src[p + 2] as number) * w;
      }
      const o = rowOut + xx * 3;
      out[o] = clip8(r);
      out[o + 1] = clip8(g);
      out[o + 2] = clip8(b);
    }
  }
  return { width: outWidth, height: img.height, data: out };
}

function resampleVertical(img: RgbImage, outHeight: number, resample: Resample): RgbImage {
  const { ksize, bounds, weights } = precomputeCoefficients(img.height, outHeight, resample);
  const rowBytes = img.width * 3;
  const out = new Uint8Array(rowBytes * outHeight);
  const src = img.data;
  for (let yy = 0; yy < outHeight; yy++) {
    const ymin = bounds[yy * 2] as number;
    const count = bounds[yy * 2 + 1] as number;
    for (let i = 0; i < rowBytes; i++) {
      let sum = ROUNDING;
      for (let y = 0; y < count; y++) {
        sum += (src[(ymin + y) * rowBytes + i] as number) * (weights[yy * ksize + y] as number);
      }
      out[yy * rowBytes + i] = clip8(sum);
    }
  }
  return { width: img.width, height: outHeight, data: out };
}

/** Pillow-compatible `image.resize((width, height), resample)` for RGB images. */
export function resizePillow(img: RgbImage, width: number, height: number, resample: Resample): RgbImage {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError('Invalid target size');
  }
  let result = img;
  if (width !== img.width) result = resampleHorizontal(result, width, resample);
  if (height !== img.height) result = resampleVertical(result, height, resample);
  return result;
}

/** Hugging Face's size for {"shortest_edge": n}: shorter side becomes n, aspect kept (truncated). */
export function shortestEdgeSize(width: number, height: number, size: number): { width: number; height: number } {
  if (width <= height) return { width: size, height: Math.trunc((size * height) / width) };
  return { width: Math.trunc((size * width) / height), height: size };
}

/** Hugging Face centre crop (top/left offsets rounded down). Crop must fit inside the image. */
export function centerCrop(img: RgbImage, width: number, height: number): RgbImage {
  if (width > img.width || height > img.height) throw new RangeError('Crop larger than image');
  const top = Math.floor((img.height - height) / 2);
  const left = Math.floor((img.width - width) / 2);
  const out = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const start = ((top + y) * img.width + left) * 3;
    out.set(img.data.subarray(start, start + width * 3), y * width * 3);
  }
  return { width, height, data: out };
}

/** Rescale and normalise into a float32 NCHW tensor of shape [1, 3, H, W]. */
export function toTensor(img: RgbImage, spec: Pick<InputSpec, 'rescaleFactor' | 'mean' | 'std'>): Float32Array {
  const plane = img.width * img.height;
  const out = new Float32Array(plane * 3);
  for (let c = 0; c < 3; c++) {
    const mean = spec.mean[c] as number;
    const std = spec.std[c] as number;
    for (let i = 0; i < plane; i++) {
      out[c * plane + i] = ((img.data[i * 3 + c] as number) * spec.rescaleFactor - mean) / std;
    }
  }
  return out;
}

/** Full preprocessing for one model, from decoded RGBA pixels. */
export function preprocess(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  spec: InputSpec,
): Float32Array {
  let img = rgbaToRgb(rgba, width, height);
  const target =
    spec.resize.mode === 'exact' ? spec.resize : shortestEdgeSize(img.width, img.height, spec.resize.size);
  img = resizePillow(img, target.width, target.height, spec.resample);
  if (spec.centerCrop) img = centerCrop(img, spec.centerCrop.width, spec.centerCrop.height);
  if (img.width !== spec.width || img.height !== spec.height) {
    throw new RangeError('Preprocessed size does not match the model input');
  }
  return toTensor(img, spec);
}

/** Probe positions, identical to PROBE_FRACTIONS in colab/convert_models.ipynb. */
export const PROBE_FRACTIONS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 0],
  [0.5, 0.5],
  [0, 1],
  [1, 1],
  [0.25, 0.75],
];

/**
 * Pixel values at fixed fractional positions (x = floor(fx * (W - 1))), per channel.
 * Same definition as the Colab notebook, so the lab can show where a mismatch comes from.
 */
export function probeTensor(
  tensor: Float32Array,
  width: number,
  height: number,
  fractions: readonly (readonly [number, number])[],
): number[][] {
  const plane = width * height;
  return [0, 1, 2].map((c) =>
    fractions.map(([fx, fy]) => {
      const x = Math.floor(fx * (width - 1));
      const y = Math.floor(fy * (height - 1));
      return tensor[c * plane + y * width + x] ?? Number.NaN;
    }),
  );
}

/** Mean of each channel of an NCHW tensor. */
export function channelMeans(tensor: Float32Array, width: number, height: number): [number, number, number] {
  const plane = width * height;
  const means: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let sum = 0;
    for (let i = 0; i < plane; i++) sum += tensor[c * plane + i] as number;
    means[c] = sum / plane;
  }
  return means;
}

/** Numerically stable softmax probability of one class. */
export function softmaxProbability(logits: readonly number[], index: number): number {
  const max = Math.max(...logits);
  let total = 0;
  for (const l of logits) total += Math.exp(l - max);
  const target = logits[index];
  if (target === undefined || total === 0) return Number.NaN;
  return Math.exp(target - max) / total;
}
