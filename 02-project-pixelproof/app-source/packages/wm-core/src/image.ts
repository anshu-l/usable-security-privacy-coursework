// dHash (CONTRACTS §5), PSNR/SSIM, EXIF orientation transforms and Photo IDs.

import type { RgbaImage } from './api';
import { LUMA_B, LUMA_G, LUMA_R } from './constants';
import { areaPlane } from './resample';

const HEX = '0123456789abcdef';

export function dhash64(img: RgbaImage): string {
  const y = areaPlane(img, 9, 8, LUMA_R, LUMA_G, LUMA_B);
  let hex = '';
  let nibble = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      nibble = (nibble << 1) | (y[r * 9 + c] > y[r * 9 + c + 1] ? 1 : 0);
      if ((c & 3) === 3) {
        hex += HEX[nibble];
        nibble = 0;
      }
    }
  }
  return hex;
}

function popcount32(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24);
}

const HEX16 = /^[0-9a-fA-F]{16}$/;

export function hamming64(aHex: string, bHex: string): number {
  if (!HEX16.test(aHex) || !HEX16.test(bHex)) throw new Error('hamming64: expected 16 hex chars');
  const hi = (parseInt(aHex.slice(0, 8), 16) ^ parseInt(bHex.slice(0, 8), 16)) >>> 0;
  const lo = (parseInt(aHex.slice(8), 16) ^ parseInt(bHex.slice(8), 16)) >>> 0;
  return popcount32(hi) + popcount32(lo);
}

export function photoIdFromBytes(bytes: Uint8Array): string {
  if (!bytes || bytes.length < 8) throw new Error('photoIdFromBytes: need 8 bytes');
  let hex = '';
  for (let i = 0; i < 8; i++) hex += HEX[bytes[i] >> 4] + HEX[bytes[i] & 15];
  if (hex === '0000000000000000' || hex === 'ffffffffffffffff') throw new Error('photoIdFromBytes: all-zero or all-one ID');
  return hex;
}

/** PSNR over R, G and B (alpha ignored). Infinity for identical images. */
export function psnr(a: RgbaImage, b: RgbaImage): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error('psnr: size mismatch');
  const n = a.width * a.height;
  let se = 0;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const dr = a.data[p] - b.data[p];
    const dg = a.data[p + 1] - b.data[p + 1];
    const db = a.data[p + 2] - b.data[p + 2];
    se += dr * dr + dg * dg + db * db;
  }
  if (se === 0) return Infinity;
  const mse = se / (3 * n);
  return 10 * Math.log10((255 * 255) / mse);
}

function lumaPlane(img: RgbaImage): Float64Array {
  const n = img.width * img.height;
  const out = new Float64Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) out[i] = LUMA_R * img.data[p] + LUMA_G * img.data[p + 1] + LUMA_B * img.data[p + 2];
  return out;
}

/** Separable Gaussian blur with edge clamping. */
function blur(src: Float64Array, w: number, h: number, k: Float64Array): Float64Array {
  const r = (k.length - 1) >> 1;
  const tmp = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    const base = y * w;
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let i = -r; i <= r; i++) {
        let xx = x + i;
        if (xx < 0) xx = 0; else if (xx >= w) xx = w - 1;
        acc += k[i + r] * src[base + xx];
      }
      tmp[base + x] = acc;
    }
  }
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let i = -r; i <= r; i++) {
      let yy = y + i;
      if (yy < 0) yy = 0; else if (yy >= h) yy = h - 1;
      const wgt = k[i + r];
      const s = yy * w;
      const d = y * w;
      for (let x = 0; x < w; x++) out[d + x] += wgt * tmp[s + x];
    }
  }
  return out;
}

/** Mean SSIM (Wang et al. 2004) on Rec. 601 luma, 11-tap Gaussian σ = 1.5. */
export function ssim(a: RgbaImage, b: RgbaImage): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error('ssim: size mismatch');
  const w = a.width, h = a.height;
  const k = new Float64Array(11);
  let ks = 0;
  for (let i = 0; i < 11; i++) {
    k[i] = Math.exp(-((i - 5) * (i - 5)) / (2 * 1.5 * 1.5));
    ks += k[i];
  }
  for (let i = 0; i < 11; i++) k[i] /= ks;
  const x = lumaPlane(a);
  const y = lumaPlane(b);
  const n = w * h;
  const xx = new Float64Array(n), yy = new Float64Array(n), xy = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    xx[i] = x[i] * x[i];
    yy[i] = y[i] * y[i];
    xy[i] = x[i] * y[i];
  }
  const mx = blur(x, w, h, k), my = blur(y, w, h, k);
  const sxx = blur(xx, w, h, k), syy = blur(yy, w, h, k), sxy = blur(xy, w, h, k);
  const c1 = (0.01 * 255) ** 2, c2 = (0.03 * 255) ** 2;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const vx = sxx[i] - mx[i] * mx[i];
    const vy = syy[i] - my[i] * my[i];
    const cxy = sxy[i] - mx[i] * my[i];
    sum += ((2 * mx[i] * my[i] + c1) * (2 * cxy + c2)) / ((mx[i] * mx[i] + my[i] * my[i] + c1) * (vx + vy + c2));
  }
  return sum / n;
}

/**
 * Rotate/flip so the image displays upright for EXIF orientation 1..8.
 * Unknown values return an unchanged copy.
 */
export function applyOrientation(img: RgbaImage, orientation: number): RgbaImage {
  const { width: w, height: h, data } = img;
  const o = Number.isInteger(orientation) && orientation >= 1 && orientation <= 8 ? orientation : 1;
  const swap = o >= 5;
  const ow = swap ? h : w;
  const oh = swap ? w : h;
  const out = new Uint8Array(ow * oh * 4);
  if (o === 1) {
    out.set(data.subarray(0, w * h * 4));
    return { width: w, height: h, data: out };
  }
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      let sx: number, sy: number;
      switch (o) {
        case 2: sx = w - 1 - x; sy = y; break;
        case 3: sx = w - 1 - x; sy = h - 1 - y; break;
        case 4: sx = x; sy = h - 1 - y; break;
        case 5: sx = y; sy = x; break;
        case 6: sx = y; sy = h - 1 - x; break;
        case 7: sx = w - 1 - y; sy = h - 1 - x; break;
        default: sx = w - 1 - y; sy = x; break; // 8
      }
      const s = (sy * w + sx) * 4;
      const d = (y * ow + x) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return { width: ow, height: oh, data: out };
}

/**
 * Composites straight-alpha RGBA over an opaque background (default white) and
 * returns an opaque copy; returns the input itself when it is already opaque.
 * The mark and the JPEG encoder ignore alpha, so without this the RGB hidden
 * under transparent pixels (usually black, or garbage) would become visible
 * in the protected JPEG.
 */
export function flattenAlpha(img: RgbaImage, bg: [number, number, number] = [255, 255, 255]): RgbaImage {
  const n = img.width * img.height;
  const d = img.data;
  let opaque = true;
  for (let i = 3; i < n * 4; i += 4) if (d[i] !== 255) { opaque = false; break; }
  if (opaque) return img;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n * 4; i += 4) {
    const a = d[i + 3];
    for (let c = 0; c < 3; c++) out[i + c] = a === 255 ? d[i + c] : Math.floor((d[i + c] * a + bg[c] * (255 - a)) / 255 + 0.5);
    out[i + 3] = 255;
  }
  return { width: img.width, height: img.height, data: out };
}
