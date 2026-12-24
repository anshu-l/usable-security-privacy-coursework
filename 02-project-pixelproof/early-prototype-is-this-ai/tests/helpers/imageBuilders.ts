/**
 * Builds small, synthetic image files byte by byte for parser tests (no real photos needed).
 * The structures are valid enough for header/metadata parsing; pixel data is dummy.
 */

export type Bytes = Uint8Array | readonly number[];

export function concat(...parts: Bytes[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export const ascii = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
export const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
export const be16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
export const le16 = (n: number): number[] => [n & 0xff, (n >> 8) & 0xff];
export const be32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
export const le32 = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

// ---------------------------------------------------------------------------
// EXIF / TIFF
// ---------------------------------------------------------------------------

export interface TiffOptions {
  readonly littleEndian?: boolean;
  readonly make?: string;
  readonly model?: string;
  readonly software?: string;
  readonly imageDescription?: string;
  readonly artist?: string;
  /** Stored with the "ASCII\0\0\0" character code in the Exif IFD. */
  readonly userComment?: string;
  /** Raw UserComment bytes (including the 8-byte character code), overriding userComment. */
  readonly userCommentBytes?: Uint8Array;
}

export function buildTiff(options: TiffOptions): Uint8Array<ArrayBuffer> {
  const le = options.littleEndian ?? true;
  const w16 = le ? le16 : be16;
  const w32 = le ? le32 : be32;
  const asciiTags: [number, string | undefined][] = [
    [0x010e, options.imageDescription],
    [0x010f, options.make],
    [0x0110, options.model],
    [0x0131, options.software],
    [0x013b, options.artist],
  ];
  const present = asciiTags.filter((t): t is [number, string] => t[1] !== undefined);
  const hasExifIfd = options.userComment !== undefined || options.userCommentBytes !== undefined;
  const count0 = present.length + (hasExifIfd ? 1 : 0);
  const ifd0Size = 2 + count0 * 12 + 4;
  let valueOffset = 8 + ifd0Size;
  const values: Bytes[] = [];
  const entries: Bytes[] = [];

  for (const [tag, text] of present) {
    const data = concat(utf8(text), [0]);
    if (data.length <= 4) {
      const inline = new Uint8Array(4);
      inline.set(data);
      entries.push([...w16(tag), ...w16(2), ...w32(data.length), ...inline]);
    } else {
      entries.push([...w16(tag), ...w16(2), ...w32(data.length), ...w32(valueOffset)]);
      values.push(data);
      valueOffset += data.length;
    }
  }
  let exifIfd: Uint8Array = new Uint8Array(0);
  if (hasExifIfd) {
    const exifIfdOffset = valueOffset;
    entries.push([...w16(0x8769), ...w16(4), ...w32(1), ...w32(exifIfdOffset)]);
    const comment = options.userCommentBytes ?? concat(ascii('ASCII\u0000\u0000\u0000'), utf8(options.userComment ?? ''));
    const commentOffset = exifIfdOffset + 2 + 12 + 4;
    exifIfd = concat(w16(1), [...w16(0x9286), ...w16(7), ...w32(comment.length), ...w32(commentOffset)], w32(0), comment);
  }
  const header = le ? [0x49, 0x49, ...w16(42), ...w32(8)] : [0x4d, 0x4d, ...w16(42), ...w32(8)];
  return concat(header, w16(count0), ...entries, w32(0), ...values, exifIfd);
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

const JPEG_BASE_LUMINANCE = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51,
  87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
];

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55,
  62, 63,
];

/** Reorders a natural-order 8×8 table into the zigzag order JPEG files use. */
export const toZigzag = (natural: readonly number[]): number[] => ZIGZAG.map((n) => natural[n] ?? 0);

/** The luminance table libjpeg makes for quality q, in natural order (jcparam.c, baseline). */
export function ijgLuminanceTable(quality: number): number[] {
  const q = Math.min(100, Math.max(1, quality));
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - q * 2;
  return JPEG_BASE_LUMINANCE.map((v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

const segment = (marker: number, payload: Bytes): Uint8Array<ArrayBuffer> => concat([0xff, marker], be16(payload.length + 2), payload);

/**
 * A minimal C2PA manifest store box (JUMBF "jumb" with a "c2pa" description). With a source
 * type, it contains the IPTC URI as CBOR-style text, like a c2pa.actions assertion.
 */
export function c2paJumbf(sourceType?: string): Uint8Array<ArrayBuffer> {
  const description = concat(be32(24), ascii('jumdc2pa'), new Uint8Array(12));
  const assertion =
    sourceType === undefined
      ? new Uint8Array(0)
      : concat([0x71], ascii('digitalSourceType'), [0x78, 0x40], ascii(`http://cv.iptc.org/newscodes/digitalsourcetype/${sourceType}`));
  return concat(be32(8 + description.length + assertion.length), ascii('jumb'), description, assertion);
}

/** APP11 segments carrying a JUMBF box; with split, the box is cut in two in the middle of the text. */
function app11Segments(box: Uint8Array, split: boolean): Uint8Array<ArrayBuffer>[] {
  const header = (sequence: number): number[] => [...ascii('JP'), 0, 1, ...be32(sequence)];
  if (!split) return [segment(0xeb, concat(header(1), box))];
  const cut = box.length - 20; // inside the source-type URI
  return [
    segment(0xeb, concat(header(1), box.subarray(0, cut))),
    // Continuation segments repeat the box's 8-byte header (LBox + TBox).
    segment(0xeb, concat(header(2), box.subarray(0, 8), box.subarray(cut))),
  ];
}

export interface JpegOptions {
  readonly width?: number;
  readonly height?: number;
  readonly exif?: TiffOptions;
  readonly xmp?: string;
  readonly c2pa?: boolean;
  /** IPTC source type written inside the C2PA manifest (implies c2pa). */
  readonly c2paSourceType?: string;
  /** Split the C2PA box across two APP11 segments. */
  readonly c2paSplit?: boolean;
  /** IJG quality used for the DQT table (null = no DQT). */
  readonly quality?: number | null;
  /** Extra SOF segments (hierarchical JPEG). */
  readonly extraFrames?: number;
}

export function sof0(width: number, height: number): Uint8Array<ArrayBuffer> {
  return segment(0xc0, [8, ...be16(height), ...be16(width), 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
}

export function buildJpeg(options: JpegOptions = {}): Uint8Array<ArrayBuffer> {
  const parts: Bytes[] = [[0xff, 0xd8], segment(0xe0, concat(ascii('JFIF\u0000'), [1, 2, 0, 0, 1, 0, 1, 0, 0]))];
  if (options.exif) parts.push(segment(0xe1, concat(ascii('Exif\u0000\u0000'), buildTiff(options.exif))));
  if (options.xmp !== undefined) parts.push(segment(0xe1, concat(ascii('http://ns.adobe.com/xap/1.0/\u0000'), utf8(options.xmp))));
  if (options.c2pa || options.c2paSourceType !== undefined) parts.push(...app11Segments(c2paJumbf(options.c2paSourceType), options.c2paSplit ?? false));
  const quality = options.quality === undefined ? 90 : options.quality;
  if (quality !== null) parts.push(segment(0xdb, [0x00, ...toZigzag(ijgLuminanceTable(quality))]));
  const frame = sof0(options.width ?? 640, options.height ?? 480);
  parts.push(frame);
  for (let i = 0; i < (options.extraFrames ?? 0); i++) parts.push(frame);
  parts.push(segment(0xda, [3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]), [0x12, 0x34, 0x56], [0xff, 0xd9]);
  return concat(...parts);
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function pngChunk(type: string, data: Bytes): Uint8Array<ArrayBuffer> {
  const typeAndData = concat(ascii(type), data);
  return concat(be32(data.length), typeAndData, be32(crc32(typeAndData)));
}

export interface PngTextChunk {
  readonly kind: 'tEXt' | 'zTXt' | 'iTXt';
  readonly keyword: string;
  readonly text: string;
}

export interface PngOptions {
  readonly width?: number;
  readonly height?: number;
  readonly texts?: readonly PngTextChunk[];
  readonly exif?: TiffOptions;
  readonly xmp?: string;
  readonly c2pa?: boolean;
  readonly c2paSourceType?: string;
}

export const PNG_SIGNATURE_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function buildPng(options: PngOptions = {}): Uint8Array<ArrayBuffer> {
  const parts: Bytes[] = [PNG_SIGNATURE_BYTES, pngChunk('IHDR', [...be32(options.width ?? 640), ...be32(options.height ?? 480), 8, 2, 0, 0, 0])];
  for (const t of options.texts ?? []) {
    if (t.kind === 'tEXt') parts.push(pngChunk('tEXt', concat(ascii(t.keyword), [0], ascii(t.text))));
    else if (t.kind === 'zTXt') parts.push(pngChunk('zTXt', concat(ascii(t.keyword), [0, 0], [0x78, 0x9c, 1, 2, 3])));
    else parts.push(pngChunk('iTXt', concat(ascii(t.keyword), [0, 0, 0], ascii('en'), [0], [0], utf8(t.text))));
  }
  if (options.xmp !== undefined) parts.push(pngChunk('iTXt', concat(ascii('XML:com.adobe.xmp'), [0, 0, 0, 0, 0], utf8(options.xmp))));
  if (options.exif) parts.push(pngChunk('eXIf', buildTiff(options.exif)));
  if (options.c2pa || options.c2paSourceType !== undefined) parts.push(pngChunk('caBX', c2paJumbf(options.c2paSourceType)));
  parts.push(pngChunk('IDAT', [0x78, 0x9c, 0x63, 0, 0, 0, 1, 0, 1]), pngChunk('IEND', []));
  return concat(...parts);
}

// ---------------------------------------------------------------------------
// WebP
// ---------------------------------------------------------------------------

export interface WebpOptions {
  readonly kind?: 'VP8' | 'VP8L' | 'VP8X';
  readonly width?: number;
  readonly height?: number;
  readonly exif?: TiffOptions;
  /** Prefix the EXIF chunk with "Exif\0\0" (some encoders do). */
  readonly exifHeader?: boolean;
  readonly xmp?: string;
  readonly c2pa?: boolean;
  readonly c2paSourceType?: string;
}

function riffChunk(type: string, data: Bytes): Uint8Array<ArrayBuffer> {
  return concat(ascii(type), le32(data.length), data, data.length % 2 ? [0] : []);
}

export function buildWebp(options: WebpOptions = {}): Uint8Array<ArrayBuffer> {
  const width = options.width ?? 640;
  const height = options.height ?? 480;
  const kind = options.kind ?? 'VP8X';
  const chunks: Bytes[] = [];
  const vp8 = riffChunk('VP8 ', [0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, ...le16(width), ...le16(height), 0, 0]);
  if (kind === 'VP8') chunks.push(vp8);
  else if (kind === 'VP8L') {
    const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
    chunks.push(riffChunk('VP8L', [0x2f, ...le32(bits >>> 0), 0, 0, 0]));
  } else {
    const w = width - 1;
    const h = height - 1;
    const flags = (options.exif ? 0x08 : 0) | (options.xmp !== undefined ? 0x04 : 0);
    chunks.push(riffChunk('VP8X', [flags, 0, 0, 0, w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff]), vp8);
  }
  if (options.exif) {
    const tiff = buildTiff(options.exif);
    chunks.push(riffChunk('EXIF', options.exifHeader ? concat(ascii('Exif\u0000\u0000'), tiff) : tiff));
  }
  if (options.xmp !== undefined) chunks.push(riffChunk('XMP ', utf8(options.xmp)));
  if (options.c2pa || options.c2paSourceType !== undefined) chunks.push(riffChunk('C2PA', c2paJumbf(options.c2paSourceType)));
  const body = concat(ascii('WEBP'), ...chunks);
  return concat(ascii('RIFF'), le32(body.length), body);
}

/** An XMP packet with an IPTC digital source type and/or creator tool. */
export function xmpPacket(options: { sourceType?: string; creatorTool?: string; elementForm?: boolean; extra?: string }): string {
  const attrs: string[] = [];
  const elements: string[] = [];
  if (options.sourceType !== undefined) {
    const uri = `http://cv.iptc.org/newscodes/digitalsourcetype/${options.sourceType}`;
    if (options.elementForm) elements.push(`<Iptc4xmpExt:DigitalSourceType>${uri}</Iptc4xmpExt:DigitalSourceType>`);
    else attrs.push(`Iptc4xmpExt:DigitalSourceType="${uri}"`);
  }
  if (options.creatorTool !== undefined) attrs.push(`xmp:CreatorTool="${options.creatorTool}"`);
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description ${attrs.join(' ')}>${elements.join('')}${options.extra ?? ''}</rdf:Description></rdf:RDF></x:xmpmeta>`;
}
