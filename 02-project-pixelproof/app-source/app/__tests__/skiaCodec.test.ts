// skiaCodec against a fake @shopify/react-native-skia that follows the
// installed 2.14.0 native code:
//  * Surface.MakeOffscreen → null when the JS thread has no GL context
//    (android OpenGLContext::MakeOffscreen, `_directContext == nullptr`);
//  * Surface.Make → CPU raster surface (JsiSkSurfaceFactory::Make);
//  * SkImage.makeNonTextureImage → throws "No GPU context available." without
//    a GL context (JsiSkImage::makeNonTextureImage);
//  * readPixels → Uint8Array, encodeToBytes → Uint8Array | null.
import * as fs from 'fs';
import * as path from 'path';

let mockGl = false;
let mockDecodable = true;
let mockEncodedSize = { w: 1200, h: 800 };
const mockLive = new Set<object>();
const mockCalls = { offscreen: 0, raster: 0, draws: [] as [number, number][] };

jest.mock('@shopify/react-native-skia', () => {
  class FakeImage {
    w: number;
    h: number;
    texture: boolean;
    constructor(width: number, height: number, texture: boolean) {
      this.w = width;
      this.h = height;
      this.texture = texture;
      mockLive.add(this);
    }
    width() {
      return this.w;
    }
    height() {
      return this.h;
    }
    readPixels(_x: number, _y: number, info: { width: number; height: number }) {
      const out = new Uint8Array(info.width * info.height * 4);
      for (let i = 0; i < out.length; i += 4) {
        const p = i / 4;
        out[i] = (p % info.width) & 255;
        out[i + 1] = Math.floor(p / info.width) & 255;
        out[i + 2] = 7;
        out[i + 3] = 255;
      }
      return out;
    }
    makeNonTextureImage() {
      if (!mockGl) throw new Error('No GPU context available.');
      return this.texture ? new FakeImage(this.w, this.h, false) : this;
    }
    encodeToBytes() {
      return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    }
    dispose() {
      mockLive.delete(this);
    }
  }
  class FakeSurface {
    w: number;
    h: number;
    gpu: boolean;
    constructor(width: number, height: number, gpu: boolean) {
      this.w = width;
      this.h = height;
      this.gpu = gpu;
      mockLive.add(this);
    }
    getCanvas() {
      return {
        clear: () => undefined,
        drawImageRectOptions: (_img: unknown, _src: unknown, dst: { width: number; height: number }) => {
          mockCalls.draws.push([dst.width, dst.height]);
        },
      };
    }
    flush() {}
    makeImageSnapshot() {
      return new FakeImage(this.w, this.h, this.gpu);
    }
    dispose() {
      mockLive.delete(this);
    }
  }
  return {
    AlphaType: { Unknown: 0, Opaque: 1, Premul: 2, Unpremul: 3 },
    ColorType: { RGBA_8888: 4 },
    FilterMode: { Nearest: 0, Linear: 1 },
    MipmapMode: { None: 0 },
    ImageFormat: { JPEG: 3, PNG: 4, WEBP: 6 },
    Skia: {
      Color: () => 0,
      XYWHRect: (x: number, y: number, width: number, height: number) => ({ x, y, width, height }),
      Data: { fromBytes: (b: Uint8Array) => ({ b, dispose: () => undefined }) },
      Surface: {
        Make: (width: number, height: number) => {
          mockCalls.raster++;
          return new FakeSurface(width, height, false);
        },
        MakeOffscreen: (width: number, height: number) => {
          mockCalls.offscreen++;
          return mockGl ? new FakeSurface(width, height, true) : null;
        },
      },
      Image: {
        MakeImageFromEncoded: () => (mockDecodable ? new FakeImage(mockEncodedSize.w, mockEncodedSize.h, false) : null),
        MakeImage: (info: { width: number; height: number }) => new FakeImage(info.width, info.height, false),
      },
    },
  };
});

import { decodeWithInfo, skiaCodec, UnsupportedImageError } from '@/image/skiaCodec';

const JPEG_STUB = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

beforeEach(() => {
  mockGl = false;
  mockDecodable = true;
  mockEncodedSize = { w: 1200, h: 800 };
  mockLive.clear();
  mockCalls.offscreen = 0;
  mockCalls.raster = 0;
  mockCalls.draws = [];
});

describe('skiaCodec on the installed RN Skia semantics', () => {
  test('decodes on a phone without a GL context on the JS thread (old code threw "No GPU context available.")', async () => {
    const { img } = await decodeWithInfo(JPEG_STUB);
    expect([img.width, img.height]).toEqual([1200, 800]);
    expect(img.data).toBeInstanceOf(Uint8Array);
  });

  test('uses the CPU raster surface even when a GPU is available (deterministic, no max-texture limit)', async () => {
    mockGl = true;
    await decodeWithInfo(JPEG_STUB);
    expect(mockCalls.raster).toBeGreaterThan(0);
    expect(mockCalls.offscreen).toBe(0);
  });

  test('caps a 50 MP photo at 4096 in halving steps and frees every native object', async () => {
    mockEncodedSize = { w: 8688, h: 5792 };
    const { img, info } = await decodeWithInfo(JPEG_STUB);
    expect([img.width, img.height]).toEqual([4096, 2731]);
    expect(mockCalls.draws).toEqual([
      [4344, 2896],
      [4096, 2731],
    ]);
    expect([info.sourceWidth, info.sourceHeight]).toEqual([8688, 5792]);
    expect(mockLive.size).toBe(0);
  });

  test('zero-byte and undecodable files are UnsupportedImageError, not a crash', async () => {
    await expect(decodeWithInfo(new Uint8Array(0))).rejects.toBeInstanceOf(UnsupportedImageError);
    mockDecodable = false;
    await expect(decodeWithInfo(JPEG_STUB)).rejects.toBeInstanceOf(UnsupportedImageError);
  });

  test('EXIF orientation 6 not applied by the decoder → rotated here, sizes swapped', async () => {
    const o6 = new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../assets/selftest/orient6.jpg')));
    // The decoder hands back the stored frame (not rotated).
    mockEncodedSize = { w: 768, h: 1024 };
    const { img, info } = await decodeWithInfo(o6);
    expect(info.orientation).toBe(6);
    expect(info.manuallyOriented).toBe(true);
    expect([img.width, img.height]).toEqual([1024, 768]);
    expect([info.sourceWidth, info.sourceHeight]).toEqual([1024, 768]);
  });

  test('EXIF orientation 6 already applied by the decoder → not rotated twice', async () => {
    const o6 = new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../assets/selftest/orient6.jpg')));
    mockEncodedSize = { w: 1024, h: 768 };
    const { img, info } = await decodeWithInfo(o6);
    expect(info.manuallyOriented).toBe(false);
    expect([img.width, img.height]).toEqual([1024, 768]);
  });

  test('resize and JPEG encode work without a GL context and free native objects', async () => {
    const src = { width: 2000, height: 1000, data: new Uint8Array(2000 * 1000 * 4) };
    const small = await skiaCodec.resizeLongEdge(src, 1600);
    expect([small.width, small.height]).toEqual([1600, 800]);
    const jpg = await skiaCodec.encodeJpeg(small, 92);
    expect(jpg[0]).toBe(0xff);
    expect(mockLive.size).toBe(0);
  });
});
