// Stand-in for app/src/image/skiaCodec.ts (react-native-skia is a native
// module). Same exports, backed by the harness's CanvasKit codec, i.e. the
// same Skia library family compiled to WASM. Mapped in harness/tsconfig.json.
import { readExifOrientation, type Codec, type RgbaImage } from '@pixelproof/wm-core';

import { MAX_LONG_EDGE } from '@/config';
import { makeCanvasKitCodec } from './codec';

export class UnsupportedImageError extends Error {
  constructor() {
    super('This file could not be opened as a photo on this phone');
    this.name = 'UnsupportedImageError';
  }
}

export interface DecodeInfo {
  orientation: number;
  manuallyOriented: boolean;
  sourceWidth: number;
  sourceHeight: number;
}

let ck: ReturnType<typeof makeCanvasKitCodec> | null = null;
const codec = () => (ck ??= makeCanvasKitCodec());

export async function decodeWithInfo(bytes: Uint8Array, maxLongEdge = MAX_LONG_EDGE): Promise<{ img: RgbaImage; info: DecodeInfo }> {
  let img: RgbaImage;
  try {
    img = await (await codec()).decode(bytes);
  } catch {
    throw new UnsupportedImageError();
  }
  const info = { orientation: readExifOrientation(bytes), manuallyOriented: false, sourceWidth: img.width, sourceHeight: img.height };
  if (Math.max(img.width, img.height) > maxLongEdge) img = await (await codec()).resizeLongEdge(img, maxLongEdge);
  return { img, info };
}

export const skiaCodec: Codec = {
  decode: async (bytes) => (await decodeWithInfo(bytes)).img,
  encodeJpeg: async (img, quality) => (await codec()).encodeJpeg(img, quality),
  resizeLongEdge: async (img, longEdge) => (await codec()).resizeLongEdge(img, longEdge),
};
