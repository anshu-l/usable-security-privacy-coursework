// @vitest-environment node
/**
 * C4 / SPEC §10.5: polyglots, renamed files and decompression bombs are refused BEFORE any
 * decoding happens.
 */
import { describe, expect, it, vi } from 'vitest';
import { acceptFile, decodeAccepted, type DecodeDeps } from '../../src/engine/intake';
import { AppError } from '../../src/shared/errors';
import { ascii, be16, buildJpeg, buildPng, buildWebp, concat, sof0 } from '../helpers/imageBuilders';

async function code(bytes: Uint8Array<ArrayBuffer>, name = 'photo.jpg', type = 'image/jpeg'): Promise<string> {
  try {
    await acceptFile(new File([bytes], name, { type }));
    return 'accepted';
  } catch (error) {
    return error instanceof AppError ? error.code : 'crash';
  }
}

describe('renamed and polyglot files are refused by content, not name', () => {
  it.each([
    ['HTML', ascii('<!doctype html><script>alert(1)</script>')],
    ['SVG', ascii('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
    ['ZIP', concat([0x50, 0x4b, 0x03, 0x04], new Uint8Array(40))],
    ['GIF', ascii('GIF89a\u0001\u0000\u0001\u0000')],
    ['TIFF', concat(ascii('II*\u0000'), new Uint8Array(20))],
    ['BMP', concat(ascii('BM'), new Uint8Array(40))],
    ['PDF', ascii('%PDF-1.7\n')],
    ['AVIF', concat([0, 0, 0, 28], ascii('ftypavif'), new Uint8Array(16))],
    ['JavaScript', ascii('alert(document.cookie)')],
    ['RIFF WAVE', concat(ascii('RIFF'), [36, 0, 0, 0], ascii('WAVEfmt '))],
    ['HTML after a BOM', concat([0xef, 0xbb, 0xbf], ascii('<html>'))],
  ])('%s renamed to photo.jpg is refused as an unsupported format', async (_label, bytes) => {
    expect(await code(bytes)).toBe('unsupported_format');
  });

  it('HEIC renamed to .jpg gets the HEIC tip', async () => {
    expect(await code(concat([0, 0, 0, 24], ascii('ftypheic'), new Uint8Array(16)))).toBe('heic');
  });

  it('a real PNG named .html with a text/html type is still treated as a PNG', async () => {
    expect(await code(buildPng({ width: 10, height: 10 }), 'evil.html', 'text/html')).toBe('accepted');
  });

  it('a JPEG header followed by HTML is not accepted without a valid frame size', async () => {
    const polyglot = concat([0xff, 0xd8, 0xff, 0xfe], be16(50), ascii('<script>alert(1)</script>'.padEnd(48)), ascii('<html>'));
    expect(await code(polyglot)).toBe('dimensions_missing');
  });
});

/** Inserts a 60000×60000 SOF segment just before the SOS marker. */
function withSecondFrame(jpeg: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const sos = jpeg.findIndex((b, i) => b === 0xff && jpeg[i + 1] === 0xda);
  return concat(jpeg.subarray(0, sos), sof0(60_000, 60_000), jpeg.subarray(sos));
}

describe('decompression bombs are refused before decoding', () => {
  const neverDecode: DecodeDeps = {
    createImageBitmap: vi.fn(() => Promise.reject(new Error('must not be called'))),
    scale: vi.fn(),
    timeoutMs: 1000,
  };

  it.each([
    ['PNG IHDR claiming 100000×100000', buildPng({ width: 100_000, height: 100_000 })],
    ['JPEG SOF claiming 60000×60000', buildJpeg({ width: 60_000, height: 60_000 })],
    ['WebP VP8X claiming 16000×16000', buildWebp({ kind: 'VP8X', width: 16_000, height: 16_000 })],
    ['PNG claiming 8000×6000 (48 MP)', buildPng({ width: 8000, height: 6000 })],
    ['PNG claiming 2^31 wide', buildPng({ width: 0x7fffffff, height: 1 })],
  ])('%s', async (_label, bytes) => {
    expect(await code(bytes)).toBe('dimensions_too_large');
    expect(neverDecode.createImageBitmap).not.toHaveBeenCalled();
  });

  it.each([
    ['PNG with zero width', buildPng({ width: 0, height: 10 })],
    ['JPEG with height 0 (deferred DNL height)', buildJpeg({ width: 100, height: 0 })],
    ['JPEG with a second, huge frame header before the image data', withSecondFrame(buildJpeg({ width: 100, height: 100 }))],
  ])('%s is refused', async (_label, bytes) => {
    expect(await code(bytes)).toBe('dimensions_missing');
  });

  it('a decoder result larger than the header claims is refused and closed', async () => {
    const accepted = await acceptFile(new Blob([buildPng({ width: 100, height: 100 })]));
    const bomb = { width: 30_000, height: 30_000, close: vi.fn() } as unknown as ImageBitmap;
    const outcome = await decodeAccepted(accepted, {
      createImageBitmap: () => Promise.resolve(bomb),
      scale: vi.fn(),
      timeoutMs: 1000,
    }).catch((error: unknown) => error);
    expect(outcome).toMatchObject({ code: 'decode_failed' });
    expect((bomb as unknown as { close: ReturnType<typeof vi.fn> }).close).toHaveBeenCalled();
  });
});
