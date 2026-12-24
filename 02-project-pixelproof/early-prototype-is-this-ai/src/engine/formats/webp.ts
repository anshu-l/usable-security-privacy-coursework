/**
 * Bounded WebP (RIFF) reader: canvas size from VP8 / VP8L / VP8X, and metadata chunks.
 */
import { matchesAscii, u16le, u24le, u32le, u8 } from './bytes';

export const MAX_WEBP_CHUNKS = 10_000;

export interface RiffChunk {
  readonly type: string;
  readonly dataStart: number;
  readonly dataLength: number;
}

export interface WebpStructure {
  readonly chunks: readonly RiffChunk[];
  readonly status: 'complete' | 'truncated' | 'corrupt' | 'too_many_chunks';
}

export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP');
}

const FOURCC = /^[A-Za-z0-9 ]{4}$/;

export function readWebpStructure(bytes: Uint8Array): WebpStructure {
  const chunks: RiffChunk[] = [];
  if (!isWebp(bytes)) return { chunks, status: 'corrupt' };
  // The RIFF size may claim more than we have; never trust it beyond the buffer.
  const end = Math.min(bytes.length, 8 + u32le(bytes, 4));
  let pos = 12;
  while (chunks.length < MAX_WEBP_CHUNKS) {
    if (pos >= end) return { chunks, status: pos === end && end === bytes.length ? 'complete' : 'truncated' };
    if (pos + 8 > end) return { chunks, status: 'truncated' };
    const type = String.fromCharCode(...bytes.subarray(pos, pos + 4));
    if (!FOURCC.test(type)) return { chunks, status: 'corrupt' };
    const length = u32le(bytes, pos + 4);
    const dataStart = pos + 8;
    if (dataStart + length > end) return { chunks, status: 'truncated' };
    chunks.push({ type, dataStart, dataLength: length });
    pos = dataStart + length + (length % 2); // chunks are padded to even length
  }
  return { chunks, status: 'too_many_chunks' };
}

/** Canvas size from the first image chunk, or null. */
export function webpSize(bytes: Uint8Array, structure: WebpStructure): { width: number; height: number } | null {
  const first = structure.chunks[0];
  if (!first) return null;
  const d = first.dataStart;
  switch (first.type) {
    case 'VP8X':
      if (first.dataLength < 10) return null;
      return { width: u24le(bytes, d + 4) + 1, height: u24le(bytes, d + 7) + 1 };
    case 'VP8L': {
      if (first.dataLength < 5 || u8(bytes, d) !== 0x2f) return null;
      const bits = u32le(bytes, d + 1);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 'VP8 ': {
      // 3-byte frame tag, then start code 9D 01 2A, then 14-bit width and height.
      if (first.dataLength < 10 || u8(bytes, d + 3) !== 0x9d || u8(bytes, d + 4) !== 0x01 || u8(bytes, d + 5) !== 0x2a) {
        return null;
      }
      return { width: u16le(bytes, d + 6) & 0x3fff, height: u16le(bytes, d + 8) & 0x3fff };
    }
    default:
      return null;
  }
}
