// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cleanRawValue, decodeText, indexOfAscii, ParseError, slice, u16be, u32le, u8 } from '../../src/engine/formats/bytes';
import { jpegFrameSize, jpegQuantTables, readJpegStructure } from '../../src/engine/formats/jpeg';
import { pngSize, readPngStructure } from '../../src/engine/formats/png';
import { parseExif } from '../../src/engine/formats/tiff';
import { readWebpStructure, webpSize } from '../../src/engine/formats/webp';
import { scanXmp } from '../../src/engine/formats/xmp';
import {
  ascii,
  buildJpeg,
  buildPng,
  buildTiff,
  buildWebp,
  concat,
  ijgLuminanceTable,
  toZigzag,
  xmpPacket,
} from '../helpers/imageBuilders';

describe('bounded byte reads', () => {
  it('reads within bounds and throws ParseError outside', () => {
    const b = new Uint8Array([1, 2, 3, 4]);
    expect(u8(b, 3)).toBe(4);
    expect(u16be(b, 0)).toBe(0x0102);
    expect(u32le(b, 0)).toBe(0x04030201);
    expect(() => u8(b, 4)).toThrow(ParseError);
    expect(() => u8(b, -1)).toThrow(ParseError);
    expect(() => u16be(b, 3)).toThrow(ParseError);
    expect(() => slice(b, 2, 3)).toThrow(ParseError);
    expect(() => slice(b, -1, 1)).toThrow(ParseError);
    expect(slice(b, 1, 2)).toEqual(new Uint8Array([2, 3]));
  });

  it('finds ASCII needles and decodes bounded text', () => {
    const b = concat(ascii('xxc2payy'));
    expect(indexOfAscii(b, 'c2pa')).toBe(2);
    expect(indexOfAscii(b, 'jumb')).toBe(-1);
    expect(decodeText(ascii('abcdef'), 'latin1', 3)).toBe('abc');
  });

  it('cleans raw values: controls and bidi overrides removed, cut to 200 characters', () => {
    const rtlOverride = String.fromCodePoint(0x202e);
    expect(cleanRawValue(`  Mid\u0000jour\nney ${rtlOverride}exe `)).toBe('Mid jour ney exe');
    const long = cleanRawValue('x'.repeat(5000));
    expect(Array.from(long)).toHaveLength(200);
    expect(long.endsWith('…')).toBe(true);
    expect(cleanRawValue('😀'.repeat(300)).length).toBeLessThanOrEqual(400);
  });
});

describe('JPEG structure', () => {
  it('walks segments to SOS and reads frame size and DQT', () => {
    const bytes = buildJpeg({ width: 1234, height: 567, quality: 75 });
    const structure = readJpegStructure(bytes);
    expect(structure.status).toBe('complete');
    expect(jpegFrameSize(bytes, structure)).toEqual({ width: 1234, height: 567, frames: 1 });
    expect(jpegQuantTables(bytes, structure).get(0)).toEqual(toZigzag(ijgLuminanceTable(75)));
  });

  it('reports truncated, corrupt and non-JPEG input without throwing', () => {
    const bytes = buildJpeg();
    expect(readJpegStructure(bytes.subarray(0, 30)).status).toBe('truncated');
    const corrupt = bytes.slice();
    corrupt[2 + 2 + 16] = 0x00; // SOI + APP0 marker + APP0 length/payload → next marker byte
    expect(readJpegStructure(corrupt).status).toBe('corrupt');
    expect(readJpegStructure(ascii('not a jpeg')).status).toBe('corrupt');
    expect(jpegFrameSize(bytes, { segments: [], status: 'complete' })).toBeNull();
  });

  it('skips fill bytes and standalone markers, and stops at EOI', () => {
    const bytes = concat([0xff, 0xd8, 0xff, 0xff, 0xff, 0xd0, 0xff, 0xd9]);
    const structure = readJpegStructure(bytes);
    expect(structure.status).toBe('complete');
    expect(structure.segments.map((s) => s.marker)).toEqual([0xd0, 0xd9]);
  });

  it('rejects a segment length below 2', () => {
    expect(readJpegStructure(concat([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x01])).status).toBe('corrupt');
  });

  it('reads 16-bit tables and ignores malformed ones', () => {
    const table16 = concat([0xff, 0xd8, 0xff, 0xdb], [0, 131, 0x11], new Uint8Array(128), [0xff, 0xd9]);
    expect(jpegQuantTables(table16, readJpegStructure(table16)).get(1)).toHaveLength(64);
    const bad = concat([0xff, 0xd8, 0xff, 0xdb, 0, 3, 0x25], [0xff, 0xd9]);
    expect(jpegQuantTables(bad, readJpegStructure(bad)).size).toBe(0);
  });
});

describe('PNG structure', () => {
  it('reads IHDR size and chunks to IEND', () => {
    const bytes = buildPng({ width: 300, height: 200, texts: [{ kind: 'tEXt', keyword: 'Title', text: 'x' }] });
    expect(pngSize(bytes)).toEqual({ width: 300, height: 200 });
    const structure = readPngStructure(bytes);
    expect(structure.status).toBe('complete');
    expect(structure.chunks.map((c) => c.type)).toEqual(['IHDR', 'tEXt', 'IDAT', 'IEND']);
  });

  it('handles truncation, bad chunk types and missing IHDR', () => {
    const bytes = buildPng();
    expect(readPngStructure(bytes.subarray(0, bytes.length - 6)).status).toBe('truncated');
    const badType = bytes.slice();
    badType[12] = 0x21; // '!' in the IHDR type
    expect(readPngStructure(badType).status).toBe('corrupt');
    expect(pngSize(badType)).toBeNull();
    expect(pngSize(bytes.subarray(0, 20))).toBeNull();
    expect(readPngStructure(ascii('GIF89a')).status).toBe('corrupt');
  });
});

describe('WebP structure', () => {
  it.each(['VP8', 'VP8L', 'VP8X'] as const)('reads the size from a %s image', (kind) => {
    const bytes = buildWebp({ kind, width: 777, height: 333 });
    const structure = readWebpStructure(bytes);
    expect(structure.status).toBe('complete');
    expect(webpSize(bytes, structure)).toEqual({ width: 777, height: 333 });
  });

  it('never trusts the RIFF size beyond the buffer', () => {
    const bytes = buildWebp({ kind: 'VP8X', exif: { make: 'X' } });
    const lying = bytes.slice();
    lying.set([0xff, 0xff, 0xff, 0x7f], 4);
    expect(readWebpStructure(lying).chunks.length).toBeGreaterThan(0);
    expect(readWebpStructure(bytes.subarray(0, 40)).status).toBe('truncated');
  });

  it('returns null for unknown or damaged first chunks', () => {
    const bytes = buildWebp({ kind: 'VP8' });
    const broken = bytes.slice();
    broken[23] = 0; // start code
    expect(webpSize(broken, readWebpStructure(broken))).toBeNull();
    const lossless = buildWebp({ kind: 'VP8L' });
    const badSig = lossless.slice();
    badSig[20] = 0;
    expect(webpSize(badSig, readWebpStructure(badSig))).toBeNull();
    const weird = concat(ascii('RIFF'), [12, 0, 0, 0], ascii('WEBPABCD'), [0, 0, 0, 0]);
    expect(webpSize(weird, readWebpStructure(weird))).toBeNull();
    expect(readWebpStructure(concat(ascii('RIFF'), [12, 0, 0, 0], ascii('WEBP!!!!'), [0, 0, 0, 0])).status).toBe('corrupt');
  });
});

describe('EXIF (TIFF) reader', () => {
  it.each([true, false])('reads fields (little-endian: %s)', (littleEndian) => {
    const fields = parseExif(
      buildTiff({ littleEndian, make: 'Apple', model: 'iPhone 15', software: 'Midjourney v6', userComment: 'Steps: 20' }),
    );
    expect(fields).toMatchObject({ make: 'Apple', model: 'iPhone 15', software: 'Midjourney v6', userComment: 'Steps: 20' });
  });

  it('reads short inline values and the Exif header form', () => {
    const block = concat(ascii('Exif\u0000\u0000'), buildTiff({ make: 'LG' }));
    expect(parseExif(block).make).toBe('LG');
  });

  it('rejects bad headers and survives bad offsets', () => {
    expect(() => parseExif(ascii('XX*\u0000'))).toThrow(ParseError);
    expect(() => parseExif(concat(ascii('II'), [43, 0, 8, 0, 0, 0]))).toThrow(ParseError);
    const tiff = buildTiff({ software: 'A long software name here' });
    const badOffset = tiff.slice();
    badOffset.set([0xff, 0xff, 0xff, 0x0f], 8 + 2 + 8); // value offset of the first entry
    expect(parseExif(badOffset).software).toBeUndefined();
  });

  it('refuses directories with too many entries', () => {
    const tiff = concat(ascii('II'), [42, 0, 8, 0, 0, 0], [0xff, 0xff]);
    expect(() => parseExif(tiff)).toThrow(ParseError);
  });

  it('decodes UTF-16 user comments', () => {
    const raw = concat(ascii('UNICODE\u0000'), [0x48, 0, 0x69, 0]);
    expect(parseExif(buildTiff({ userCommentBytes: raw })).userComment).toBe('Hi');
    const rawBe = concat(ascii('UNICODE\u0000'), [0, 0x48, 0, 0x69]);
    expect(parseExif(buildTiff({ littleEndian: false, userCommentBytes: rawBe })).userComment).toBe('Hi');
  });
});

describe('XMP scan', () => {
  it('finds attribute and element forms', () => {
    expect(scanXmp(xmpPacket({ sourceType: 'trainedAlgorithmicMedia' })).digitalSourceType).toMatch(/trainedAlgorithmicMedia$/);
    expect(scanXmp(xmpPacket({ sourceType: 'digitalCapture', elementForm: true })).digitalSourceType).toMatch(/digitalCapture$/);
    expect(scanXmp(xmpPacket({ creatorTool: 'Adobe Firefly' })).creatorTool).toBe('Adobe Firefly');
    expect(scanXmp(xmpPacket({ extra: '<dcterms:provenance>self#jumbf=c2pa</dcterms:provenance>' })).mentionsC2pa).toBe(true);
    expect(scanXmp('')).toEqual({ digitalSourceType: null, creatorTool: null, mentionsC2pa: false });
  });

  it('stays bounded on huge text', () => {
    const started = performance.now();
    scanXmp('DigitalSourceType='.repeat(100_000));
    expect(performance.now() - started).toBeLessThan(200);
  });
});
