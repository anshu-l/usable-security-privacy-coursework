// Defensive byte parsers. Every function here must return a default instead of
// throwing on truncated or hostile input, because they run on whatever file a
// receiver picks.

import type { MetadataSummary } from './api';

type Bytes = Uint8Array;

function u16be(b: Bytes, o: number): number {
  return (b[o] << 8) | b[o + 1];
}
function u32be(b: Bytes, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function ascii(b: Bytes, o: number, n: number): string {
  let s = '';
  for (let i = 0; i < n && o + i < b.length; i++) s += String.fromCharCode(b[o + i]);
  return s;
}

// ---------------------------------------------------------------- JPEG

interface JpegSegment {
  marker: number;
  start: number; // payload start (after the 2-byte length)
  length: number; // payload length
}

/** Marker segments up to SOS / EOI. Stops quietly on malformed data. */
function jpegSegments(b: Bytes): JpegSegment[] {
  const out: JpegSegment[] = [];
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return out;
  let p = 2;
  while (p + 4 <= b.length && out.length < 4096) {
    if (b[p] !== 0xff) return out;
    let marker = b[p + 1];
    while (marker === 0xff && p + 2 < b.length) {
      p++;
      marker = b[p + 1];
    }
    p += 2;
    if (marker === 0xd9) return out;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (p + 2 > b.length) return out;
    const len = u16be(b, p);
    if (len < 2 || p + len > b.length) return out;
    out.push({ marker, start: p + 2, length: len - 2 });
    if (marker === 0xda) return out;
    p += len;
  }
  return out;
}

export function isJpeg(b: Bytes): boolean {
  return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

// IJG Annex K luminance table in zigzag order (as stored in DQT).
const STD_LUMA_ZIGZAG = [
  16, 11, 12, 14, 12, 10, 16, 14, 13, 14, 18, 17, 16, 19, 24, 40, 26, 24, 22, 22, 24, 49, 35, 37, 29, 40, 58, 51, 61, 60,
  57, 51, 56, 55, 64, 72, 92, 78, 64, 68, 87, 69, 55, 56, 80, 109, 81, 87, 95, 98, 103, 104, 103, 62, 77, 113, 121, 112,
  100, 120, 92, 101, 103, 99,
];

function ijgTable(q: number, maxVal: number): number[] {
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - 2 * q;
  return STD_LUMA_ZIGZAG.map((v) => {
    const t = Math.floor((v * scale + 50) / 100);
    return t < 1 ? 1 : t > maxVal ? maxVal : t;
  });
}

/** Luma quantisation table (Tq = 0), zigzag order, or null. */
export function jpegLumaTable(b: Bytes): { table: number[]; precision16: boolean } | null {
  for (const seg of jpegSegments(b)) {
    if (seg.marker !== 0xdb) continue;
    let p = seg.start;
    const end = seg.start + seg.length;
    while (p < end) {
      const pq = b[p] >> 4;
      const tq = b[p] & 15;
      const size = pq ? 128 : 64;
      if (p + 1 + size > end) break;
      if (tq === 0) {
        const table: number[] = [];
        for (let i = 0; i < 64; i++) table.push(pq ? u16be(b, p + 1 + 2 * i) : b[p + 1 + i]);
        return { table, precision16: pq === 1 };
      }
      p += 1 + size;
    }
  }
  return null;
}

/**
 * IJG quality 1..100 whose scaled Annex K luma table is closest (L1) to the
 * file's luma table. Non-IJG encoders (phone cameras) get the nearest match.
 */
export function estimateJpegQuality(bytes: Uint8Array): number | null {
  try {
    if (!isJpeg(bytes)) return null;
    const t = jpegLumaTable(bytes);
    if (!t) return null;
    let best = -1;
    let bestErr = Infinity;
    for (let q = 1; q <= 100; q++) {
      const ref = ijgTable(q, t.precision16 ? 32767 : 255);
      let err = 0;
      for (let i = 0; i < 64; i++) err += Math.abs(ref[i] - t.table[i]);
      if (err < bestErr) {
        bestErr = err;
        best = q;
      }
    }
    return best;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- TIFF / EXIF

export interface ExifSummary {
  orientation: number;
  make: string | null;
  model: string | null;
  hasGps: boolean;
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

/** Parse IFD0 of a TIFF structure starting at `base`. Returns null if the header is invalid. */
export function parseTiff(b: Bytes, base: number, end: number): ExifSummary | null {
  if (end > b.length) end = b.length;
  if (base < 0 || base + 8 > end) return null;
  let le: boolean;
  if (b[base] === 0x49 && b[base + 1] === 0x49) le = true;
  else if (b[base] === 0x4d && b[base + 1] === 0x4d) le = false;
  else return null;
  const r16 = (o: number) => (le ? b[o] | (b[o + 1] << 8) : u16be(b, o));
  const r32 = (o: number) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : u32be(b, o));
  if (r16(base + 2) !== 42) return null;
  const ifd = base + r32(base + 4);
  const res: ExifSummary = { orientation: 1, make: null, model: null, hasGps: false };
  if (ifd + 2 > end || ifd < base + 8) return res;
  const count = Math.min(r16(ifd), 512);
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + 12 * i;
    if (e + 12 > end) break;
    const tag = r16(e);
    const type = r16(e + 2);
    const n = r32(e + 4);
    const size = (TYPE_SIZE[type] ?? 0) * n;
    const valOff = size <= 4 ? e + 8 : base + r32(e + 8);
    if (tag === 0x0112 && type === 3 && n >= 1) {
      const v = r16(e + 8);
      if (v >= 1 && v <= 8) res.orientation = v;
    } else if ((tag === 0x010f || tag === 0x0110) && type === 2 && n > 0 && valOff + Math.min(n, 256) <= end) {
      let s = ascii(b, valOff, Math.min(n, 256));
      const z = s.indexOf('\0');
      if (z >= 0) s = s.slice(0, z);
      s = s.trim();
      if (tag === 0x010f) res.make = s || null;
      else res.model = s || null;
    } else if (tag === 0x8825 && n >= 1) {
      const gps = base + r32(e + 8);
      if (gps + 2 <= end && gps >= base + 8 && r16(gps) > 0) res.hasGps = true;
    }
  }
  return res;
}

const EXIF_HDR = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"

function hasExifHeader(b: Bytes, o: number): boolean {
  if (o + 6 > b.length) return false;
  for (let i = 0; i < 6; i++) if (b[o + i] !== EXIF_HDR[i]) return false;
  return true;
}

function jpegExif(b: Bytes): ExifSummary | null {
  for (const seg of jpegSegments(b)) {
    if (seg.marker === 0xe1 && seg.length >= 14 && hasExifHeader(b, seg.start)) {
      const r = parseTiff(b, seg.start + 6, seg.start + seg.length);
      if (r) return r;
    }
  }
  return null;
}

function isPng(b: Bytes): boolean {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length < 8) return false;
  for (let i = 0; i < 8; i++) if (b[i] !== sig[i]) return false;
  return true;
}

function pngExif(b: Bytes): ExifSummary | null {
  let p = 8;
  for (let guard = 0; guard < 10000 && p + 8 <= b.length; guard++) {
    const len = u32be(b, p);
    const type = ascii(b, p + 4, 4);
    const start = p + 8;
    if (start + len > b.length) return null;
    if (type === 'eXIf') {
      const off = hasExifHeader(b, start) ? start + 6 : start;
      return parseTiff(b, off, start + len);
    }
    if (type === 'IEND') return null;
    p = start + len + 4;
  }
  return null;
}

function isWebp(b: Bytes): boolean {
  return b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP';
}

function webpExif(b: Bytes): ExifSummary | null {
  let p = 12;
  for (let guard = 0; guard < 10000 && p + 8 <= b.length; guard++) {
    const type = ascii(b, p, 4);
    const len = (b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0;
    const start = p + 8;
    if (start + len > b.length) return null;
    if (type === 'EXIF') {
      const off = hasExifHeader(b, start) ? start + 6 : start;
      return parseTiff(b, off, start + len);
    }
    p = start + len + (len & 1);
  }
  return null;
}

const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];

function isHeic(b: Bytes): boolean {
  if (b.length < 12 || ascii(b, 4, 4) !== 'ftyp') return false;
  const boxLen = Math.min(u32be(b, 0), b.length, 256);
  if (ascii(b, 8, 4) === 'avif' || ascii(b, 8, 4) === 'avis') return false;
  for (let o = 8; o + 4 <= boxLen; o += 4) {
    if (o === 12) continue; // minor version
    if (HEIF_BRANDS.indexOf(ascii(b, o, 4)) >= 0) return true;
  }
  return false;
}

/**
 * HEIF stores EXIF as an item located through iloc; instead of a full box
 * parser we look for the "Exif\0\0" + TIFF header pattern in the first 1 MB,
 * which is where Android and iOS writers put it.
 */
function heicExif(b: Bytes): ExifSummary | null {
  const lim = Math.min(b.length - 14, 1 << 20);
  for (let o = 0; o < lim; o++) {
    if (b[o] === 0x45 && hasExifHeader(b, o)) {
      const r = parseTiff(b, o + 6, b.length);
      if (r) return r;
    }
  }
  return null;
}

function exifFor(b: Bytes): { format: MetadataSummary['format']; exif: ExifSummary | null } {
  if (isJpeg(b)) return { format: 'jpeg', exif: jpegExif(b) };
  if (isPng(b)) return { format: 'png', exif: pngExif(b) };
  if (isWebp(b)) return { format: 'webp', exif: webpExif(b) };
  if (isHeic(b)) return { format: 'heic', exif: heicExif(b) };
  return { format: 'unknown', exif: null };
}

export function readExifOrientation(bytes: Uint8Array): number {
  try {
    return exifFor(bytes).exif?.orientation ?? 1;
  } catch {
    return 1;
  }
}

export function readMetadata(bytes: Uint8Array): MetadataSummary {
  try {
    const { format, exif } = exifFor(bytes);
    return { format, hasExif: exif !== null, hasGps: exif?.hasGps ?? false, make: exif?.make ?? null, model: exif?.model ?? null };
  } catch {
    return { format: 'unknown', hasExif: false, hasGps: false, make: null, model: null };
  }
}
