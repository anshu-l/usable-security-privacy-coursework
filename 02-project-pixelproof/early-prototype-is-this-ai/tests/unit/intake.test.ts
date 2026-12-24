// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  acceptFile,
  checkDeclaredSize,
  decodeAccepted,
  INTAKE_LIMITS,
  processingSize,
  readDeclaredSize,
  sniffFormat,
  type AcceptedFile,
  type DecodeDeps,
} from '../../src/engine/intake';
import { AppError } from '../../src/shared/errors';
import { ascii, buildJpeg, buildPng, buildWebp, concat } from '../helpers/imageBuilders';

const codeOf = async (promise: Promise<unknown>): Promise<string> =>
  promise.then(
    () => 'no error',
    (error: unknown) => (error instanceof AppError ? error.code : 'not an AppError'),
  );

describe('sniffFormat (magic bytes only)', () => {
  it('recognises JPEG, PNG and WebP', () => {
    expect(sniffFormat(buildJpeg())).toBe('jpeg');
    expect(sniffFormat(buildPng())).toBe('png');
    expect(sniffFormat(buildWebp())).toBe('webp');
  });

  it('recognises HEIC (for the tip) but not AVIF', () => {
    const ftyp = (brand: string, compat = ''): Uint8Array => concat([0, 0, 0, 24], ascii(`ftyp${brand}`), [0, 0, 0, 0], ascii(compat));
    expect(sniffFormat(ftyp('heic'))).toBe('heic');
    expect(sniffFormat(ftyp('mif1', 'mif1heic'))).toBe('heic');
    expect(sniffFormat(ftyp('mif1', 'mif1avif'))).toBeNull();
    expect(sniffFormat(ftyp('avif'))).toBeNull();
  });

  it('returns null for everything else', () => {
    expect(sniffFormat(new Uint8Array(0))).toBeNull();
    expect(sniffFormat(ascii('GIF89a'))).toBeNull();
    expect(sniffFormat(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe('declared size (before decoding)', () => {
  it('reads each format', () => {
    expect(readDeclaredSize(buildJpeg({ width: 10, height: 20 }), 'jpeg')).toEqual({ width: 10, height: 20 });
    expect(readDeclaredSize(buildPng({ width: 11, height: 21 }), 'png')).toEqual({ width: 11, height: 21 });
    expect(readDeclaredSize(buildWebp({ kind: 'VP8L', width: 12, height: 22 }), 'webp')).toEqual({ width: 12, height: 22 });
  });

  it('refuses JPEGs without exactly one frame header', () => {
    expect(readDeclaredSize(buildJpeg({ extraFrames: 1 }), 'jpeg')).toBeNull();
    const noFrame = concat([0xff, 0xd8, 0xff, 0xd9]);
    expect(readDeclaredSize(noFrame, 'jpeg')).toBeNull();
  });

  it('applies the limits', () => {
    expect(checkDeclaredSize({ width: 12_000, height: 3000 })).toEqual({ width: 12_000, height: 3000 });
    const code = (size: { width: number; height: number } | null): string => {
      try {
        checkDeclaredSize(size);
        return 'ok';
      } catch (error) {
        return (error as AppError).code;
      }
    };
    expect(code(null)).toBe('dimensions_missing');
    expect(code({ width: 0, height: 10 })).toBe('dimensions_missing');
    expect(code({ width: 12_001, height: 10 })).toBe('dimensions_too_large');
    expect(code({ width: 10, height: 12_001 })).toBe('dimensions_too_large');
    expect(code({ width: 8000, height: 5001 })).toBe('dimensions_too_large'); // 40,008,000 pixels
  });
});

describe('acceptFile', () => {
  it('accepts a valid image and never looks at the name or type', async () => {
    const file = new File([buildPng({ width: 50, height: 60 })], '<img src=x onerror=alert(1)>.exe', { type: 'text/html' });
    const accepted = await acceptFile(file);
    expect(accepted.format).toBe('png');
    expect(accepted.declared).toEqual({ width: 50, height: 60 });
    expect(JSON.stringify(Object.keys(accepted))).not.toContain('name');
  });

  it('refuses empty, oversized, HEIC and unknown files with friendly codes', async () => {
    expect(await codeOf(acceptFile(new Blob([])))).toBe('empty_file');
    const read = vi.fn();
    const huge = { size: INTAKE_LIMITS.maxBytes + 1, arrayBuffer: read } as unknown as Blob;
    expect(await codeOf(acceptFile(huge))).toBe('too_large');
    expect(read).not.toHaveBeenCalled();
    expect(await codeOf(acceptFile(new Blob([concat([0, 0, 0, 24], ascii('ftypheic'), new Uint8Array(12))])))).toBe('heic');
    expect(await codeOf(acceptFile(new Blob([ascii('hello')])))).toBe('unsupported_format');
  });

  it('re-checks the real byte length', async () => {
    const lying = { size: 10, arrayBuffer: () => Promise.resolve(new ArrayBuffer(INTAKE_LIMITS.maxBytes + 1)) } as unknown as Blob;
    expect(await codeOf(acceptFile(lying))).toBe('too_large');
    const empty = { size: 10, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) } as unknown as Blob;
    expect(await codeOf(acceptFile(empty))).toBe('empty_file');
  });
});

describe('decodeAccepted', () => {
  const accepted: AcceptedFile = { bytes: buildPng({ width: 4000, height: 3000 }), format: 'png', declared: { width: 4000, height: 3000 } };

  interface FakeBitmap {
    readonly bitmap: ImageBitmap;
    readonly close: ReturnType<typeof vi.fn>;
  }
  function fake(width: number, height: number): FakeBitmap {
    const close = vi.fn();
    const bitmap: ImageBitmap = { width, height, close };
    return { bitmap, close };
  }
  const bitmap = (width: number, height: number): ImageBitmap => fake(width, height).bitmap;

  function deps(overrides: Partial<DecodeDeps>): DecodeDeps {
    return {
      createImageBitmap: () => Promise.resolve(bitmap(4000, 3000)),
      scale: (_b, w, h) => Promise.resolve(bitmap(w, h)),
      timeoutMs: 1000,
      ...overrides,
    };
  }

  it('decodes with the sniffed type and downscales to 2048 px', async () => {
    const original = fake(4000, 3000);
    const seen: ImageBitmapSource[] = [];
    const create = (source: ImageBitmapSource): Promise<ImageBitmap> => {
      seen.push(source);
      return Promise.resolve(original.bitmap);
    };
    const result = await decodeAccepted(accepted, deps({ createImageBitmap: create }));
    expect(result.width).toBe(2048);
    expect(result.height).toBe(1536);
    expect(original.close).toHaveBeenCalled();
    expect(seen[0]).toBeInstanceOf(Blob);
    expect((seen[0] as Blob).type).toBe('image/png');
  });

  it('keeps small images as they are, and accepts EXIF-rotated sizes', async () => {
    const small: AcceptedFile = { ...accepted, declared: { width: 300, height: 200 } };
    const rotated = bitmap(200, 300);
    expect(await decodeAccepted(small, deps({ createImageBitmap: () => Promise.resolve(rotated) }))).toBe(rotated);
  });

  it('refuses a decoded size that disagrees with the header', async () => {
    const liar = fake(20_000, 20_000);
    expect(await codeOf(decodeAccepted(accepted, deps({ createImageBitmap: () => Promise.resolve(liar.bitmap) })))).toBe('decode_failed');
    expect(liar.close).toHaveBeenCalled();
  });

  it('reports decode failures', async () => {
    expect(await codeOf(decodeAccepted(accepted, deps({ createImageBitmap: () => Promise.reject(new Error('bad')) })))).toBe('decode_failed');
  });

  it('times out, and closes the late result', async () => {
    vi.useFakeTimers();
    const late = fake(4000, 3000);
    let resolveLate: (b: ImageBitmap) => void = () => undefined;
    const pending = decodeAccepted(accepted, deps({ createImageBitmap: () => new Promise((resolve) => { resolveLate = resolve; }) }));
    const outcome = codeOf(pending);
    await vi.advanceTimersByTimeAsync(1001);
    expect(await outcome).toBe('decode_timeout');
    resolveLate(late.bitmap);
    await vi.runAllTimersAsync();
    expect(late.close).toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('processingSize', () => {
  it('limits the longest side without upscaling', () => {
    expect(processingSize(4000, 3000)).toEqual({ width: 2048, height: 1536 });
    expect(processingSize(3000, 4000)).toEqual({ width: 1536, height: 2048 });
    expect(processingSize(100, 50)).toEqual({ width: 100, height: 50 });
    expect(processingSize(12_000, 1)).toEqual({ width: 2048, height: 1 });
  });
});
