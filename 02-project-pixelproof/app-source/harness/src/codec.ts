// Node Codec for wm-core backed by CanvasKit (Skia compiled to WASM), so
// decode / JPEG encode / resize go through the same library family the phone
// uses (react-native-skia). Differences from the phone: CPU raster backend,
// CanvasKit's bundled libjpeg-turbo build, and no GPU resampling.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Codec, RgbaImage } from '../../packages/wm-core/src';
import { applyOrientation, readExifOrientation } from '../../packages/wm-core/src';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CK = any;

const CK_DIR = join(__dirname, '..', 'node_modules', 'canvaskit-wasm', 'bin', 'full');
let ckPromise: Promise<CK> | null = null;

export function canvasKit(): Promise<CK> {
  if (!ckPromise) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const init = require(join(CK_DIR, 'canvaskit.js'));
    ckPromise = init({ locateFile: (f: string) => join(CK_DIR, f) });
  }
  return ckPromise as Promise<CK>;
}

function info(CK: CK, w: number, h: number) {
  return { width: w, height: h, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB };
}

function toSkImage(CK: CK, img: RgbaImage) {
  const sk = CK.MakeImage(info(CK, img.width, img.height), img.data, img.width * 4);
  if (!sk) throw new Error('CanvasKit MakeImage failed');
  return sk;
}

function readRgba(CK: CK, sk: CK): RgbaImage {
  const w = sk.width(), h = sk.height();
  const px = sk.readPixels(0, 0, info(CK, w, h));
  if (!px) throw new Error('CanvasKit readPixels failed');
  return { width: w, height: h, data: new Uint8Array(px.buffer, px.byteOffset, px.byteLength).slice() };
}

/** Whether CanvasKit's decoder already applies EXIF orientation (probed once). */
let ckAppliesOrientation: boolean | null = null;

export async function makeCanvasKitCodec(): Promise<Codec & { encodePng(img: RgbaImage): Promise<Uint8Array> }> {
  const CK = await canvasKit();

  const decodeRaw = (bytes: Uint8Array): RgbaImage => {
    const sk = CK.MakeImageFromEncoded(bytes);
    if (!sk) throw new Error('decode failed');
    try {
      return readRgba(CK, sk);
    } finally {
      sk.delete();
    }
  };

  const codec = {
    async decode(bytes: Uint8Array): Promise<RgbaImage> {
      const img = decodeRaw(bytes);
      const o = readExifOrientation(bytes);
      if (o === 1) return img;
      if (ckAppliesOrientation === null) ckAppliesOrientation = await probeOrientation(CK, codec.encodeJpeg);
      return ckAppliesOrientation ? img : applyOrientation(img, o);
    },
    async encodeJpeg(img: RgbaImage, quality: number): Promise<Uint8Array> {
      const sk = toSkImage(CK, img);
      try {
        const out = sk.encodeToBytes(CK.ImageFormat.JPEG, Math.max(1, Math.min(100, Math.round(quality))));
        if (!out) throw new Error('JPEG encode failed');
        return new Uint8Array(out);
      } finally {
        sk.delete();
      }
    },
    async encodePng(img: RgbaImage): Promise<Uint8Array> {
      const sk = toSkImage(CK, img);
      try {
        return new Uint8Array(sk.encodeToBytes(CK.ImageFormat.PNG, 100));
      } finally {
        sk.delete();
      }
    },
    async resizeLongEdge(img: RgbaImage, longEdge: number): Promise<RgbaImage> {
      const long = Math.max(img.width, img.height);
      if (long <= longEdge) return img;
      const s = longEdge / long;
      const w = Math.max(1, Math.round(img.width * s));
      const h = Math.max(1, Math.round(img.height * s));
      const src = toSkImage(CK, img);
      // Mipmapped trilinear sampling: what Skia does for a high-quality downscale.
      const mip = src.makeCopyWithDefaultMipmaps();
      const surface = CK.MakeSurface(w, h);
      try {
        const canvas = surface.getCanvas();
        canvas.drawImageRectOptions(mip, CK.XYWHRect(0, 0, img.width, img.height), CK.XYWHRect(0, 0, w, h), CK.FilterMode.Linear, CK.MipmapMode.Linear, null);
        surface.flush();
        const px = canvas.readPixels(0, 0, info(CK, w, h));
        return { width: w, height: h, data: new Uint8Array(px.buffer, px.byteOffset, px.byteLength).slice() };
      } finally {
        surface.delete();
        mip.delete();
        src.delete();
      }
    },
  };
  return codec;
}

/** Encode a 2x1 image, splice in an EXIF APP1 with orientation 6 and see if decode rotates it. */
async function probeOrientation(CK: CK, enc: (i: RgbaImage, q: number) => Promise<Uint8Array>): Promise<boolean> {
  const jpg = await enc({ width: 16, height: 8, data: new Uint8Array(16 * 8 * 4).fill(128) }, 90);
  const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0];
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = [0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 255, ...payload];
  const spliced = new Uint8Array([0xff, 0xd8, ...app1, ...jpg.subarray(2)]);
  const sk = CK.MakeImageFromEncoded(spliced);
  const rotated = sk.width() === 8;
  sk.delete();
  return rotated;
}

export function readBytes(path: string): Uint8Array {
  return new Uint8Array(readFileSync(path));
}
