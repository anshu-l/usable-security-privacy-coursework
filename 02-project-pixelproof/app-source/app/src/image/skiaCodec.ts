// wm-core Codec on Skia (PRD 5, 8 step 1). Decodes onto a CPU surface,
// applies EXIF orientation when Skia did not, caps the long edge, reads
// unpremultiplied RGBA 8888, and encodes JPEG without metadata.
//
// Colour: RN Skia 2.14 surfaces and ImageInfo carry no colour space
// (JsiSkImageInfo.h "color space not supported yet"; Surface.Make is
// MakeN32Premul without one), so pixels are NOT converted to sRGB. A Display
// P3 original keeps its raw values and loses its ICC profile in the protected
// copy. Protect and check see the same values, so verdicts are unaffected.
import {
  AlphaType,
  ColorType,
  FilterMode,
  ImageFormat,
  MipmapMode,
  Skia,
  type SkImage,
  type SkSurface,
} from '@shopify/react-native-skia';
import { applyOrientation, readExifOrientation, type Codec, type RgbaImage } from '@pixelproof/wm-core';

import { MAX_LONG_EDGE, SKIA_APPLIES_EXIF_ORIENTATION } from '@/config';
import { fitLongEdge } from '@/image/fitLongEdge';
import { jpegFrameSize, needsManualOrientation, orientationSwapsAxes } from '@/image/jpegFrame';

export class UnsupportedImageError extends Error {
  constructor() {
    super('This file could not be opened as a photo on this phone');
    this.name = 'UnsupportedImageError';
  }
}

/**
 * CPU raster first: deterministic across GPUs, no GL_MAX_TEXTURE_SIZE limit,
 * and no dependence on the JS thread's GL context. The GPU surface is only a
 * fallback when the raster allocation fails.
 */
function makeSurface(width: number, height: number): { surface: SkSurface; gpu: boolean } {
  const raster = Skia.Surface.Make(width, height);
  if (raster) return { surface: raster, gpu: false };
  const gpu = Skia.Surface.MakeOffscreen(width, height);
  if (gpu) return { surface: gpu, gpu: true };
  throw new Error(`could not allocate a ${width}x${height} surface`);
}

/**
 * Draws `img` at width×height onto a fresh sRGB surface. Large reductions go
 * in halving steps with linear filtering, which approximates an area average
 * and avoids the aliasing of one big bilinear step. Disposes intermediates
 * but never `img` itself.
 */
function drawScaled(img: SkImage, width: number, height: number): SkImage {
  let cur = img;
  let cw = img.width();
  let ch = img.height();
  const owned: SkImage[] = [];
  try {
    for (;;) {
      const nw = cw / 2 >= width ? Math.round(cw / 2) : width;
      const nh = ch / 2 >= height ? Math.round(ch / 2) : height;
      const { surface, gpu } = makeSurface(nw, nh);
      const canvas = surface.getCanvas();
      canvas.clear(Skia.Color('white')); // flatten transparency for JPEG
      canvas.drawImageRectOptions(
        cur,
        Skia.XYWHRect(0, 0, cw, ch),
        Skia.XYWHRect(0, 0, nw, nh),
        FilterMode.Linear,
        MipmapMode.None,
        null,
      );
      surface.flush();
      const snap = surface.makeImageSnapshot();
      surface.dispose();
      // Only a GPU snapshot needs copying to CPU memory. makeNonTextureImage
      // throws "No GPU context available." when the thread has no GL context
      // (JsiSkImage.h), which is exactly when the raster path is in use.
      const next = gpu ? (snap.makeNonTextureImage() ?? snap) : snap;
      if (next !== snap) snap.dispose();
      owned.push(next);
      cur = next;
      cw = nw;
      ch = nh;
      if (nw === width && nh === height) break;
    }
    owned.pop(); // the result is handed to the caller
    return cur;
  } finally {
    owned.forEach((o) => o.dispose());
  }
}

function readRgba(img: SkImage): RgbaImage {
  const width = img.width();
  const height = img.height();
  const px = img.readPixels(0, 0, { width, height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Unpremul });
  if (!(px instanceof Uint8Array) || px.length !== width * height * 4) {
    throw new Error('readPixels returned no RGBA data');
  }
  return { width, height, data: px };
}

function imageFromRgba(img: RgbaImage): SkImage {
  const data = Skia.Data.fromBytes(img.data);
  const sk = Skia.Image.MakeImage(
    { width: img.width, height: img.height, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Opaque },
    data,
    img.width * 4,
  );
  data.dispose();
  if (!sk) throw new Error('MakeImage failed');
  return sk;
}

export interface DecodeInfo {
  orientation: number;
  manuallyOriented: boolean;
  sourceWidth: number;
  sourceHeight: number;
}

export async function decodeWithInfo(bytes: Uint8Array, maxLongEdge = MAX_LONG_EDGE): Promise<{ img: RgbaImage; info: DecodeInfo }> {
  if (bytes.length === 0) throw new UnsupportedImageError();
  const data = Skia.Data.fromBytes(bytes);
  const encoded = Skia.Image.MakeImageFromEncoded(data);
  data.dispose();
  if (!encoded) throw new UnsupportedImageError();
  try {
    const sw = encoded.width();
    const sh = encoded.height();
    const orientation = readExifOrientation(bytes);
    const manual = needsManualOrientation(orientation, { width: sw, height: sh }, jpegFrameSize(bytes), SKIA_APPLIES_EXIF_ORIENTATION);
    // Cap first (fewer pixels to rotate); the cap is symmetric so order is safe.
    const target = fitLongEdge(sw, sh, maxLongEdge);
    const drawn = drawScaled(encoded, target.width, target.height);
    let rgba: RgbaImage;
    try {
      rgba = readRgba(drawn);
    } finally {
      drawn.dispose();
    }
    if (manual) rgba = applyOrientation(rgba, orientation);
    const swapped = manual && orientationSwapsAxes(orientation);
    return {
      img: rgba,
      info: { orientation, manuallyOriented: manual, sourceWidth: swapped ? sh : sw, sourceHeight: swapped ? sw : sh },
    };
  } finally {
    encoded.dispose();
  }
}

export const skiaCodec: Codec = {
  async decode(bytes) {
    return (await decodeWithInfo(bytes)).img;
  },
  async encodeJpeg(img, quality) {
    const sk = imageFromRgba(img);
    try {
      const out = sk.encodeToBytes(ImageFormat.JPEG, Math.max(1, Math.min(100, Math.round(quality))));
      if (!out || out.length === 0) throw new Error('JPEG encode failed');
      return out;
    } finally {
      sk.dispose();
    }
  },
  async resizeLongEdge(img, longEdge) {
    const target = fitLongEdge(img.width, img.height, longEdge);
    if (target.width === img.width && target.height === img.height) return img;
    const sk = imageFromRgba(img);
    try {
      const scaled = drawScaled(sk, target.width, target.height);
      try {
        return readRgba(scaled);
      } finally {
        scaled.dispose();
      }
    } finally {
      sk.dispose();
    }
  },
};
