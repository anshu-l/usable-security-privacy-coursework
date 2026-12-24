/**
 * Bounded PNG chunk reader. Chunk CRCs are not checked (the browser's decoder does that);
 * we only need sizes and ancillary metadata chunks.
 */
import { matchesAscii, u32be } from './bytes';

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
export const MAX_PNG_CHUNKS = 100_000;

export interface PngChunk {
  readonly type: string;
  readonly dataStart: number;
  readonly dataLength: number;
}

export interface PngStructure {
  readonly chunks: readonly PngChunk[];
  readonly status: 'complete' | 'truncated' | 'corrupt' | 'too_many_chunks';
}

export function isPng(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

const CHUNK_TYPE = /^[A-Za-z]{4}$/;

export function readPngStructure(bytes: Uint8Array): PngStructure {
  const chunks: PngChunk[] = [];
  if (!isPng(bytes)) return { chunks, status: 'corrupt' };
  let pos = 8;
  while (chunks.length < MAX_PNG_CHUNKS) {
    if (pos === bytes.length) return { chunks, status: 'truncated' };
    if (pos + 12 > bytes.length) return { chunks, status: 'truncated' };
    const length = u32be(bytes, pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (!CHUNK_TYPE.test(type) || length > 0x7fffffff) return { chunks, status: 'corrupt' };
    const dataStart = pos + 8;
    if (dataStart + length + 4 > bytes.length) return { chunks, status: 'truncated' };
    chunks.push({ type, dataStart, dataLength: length });
    pos = dataStart + length + 4; // + CRC
    if (type === 'IEND') return { chunks, status: 'complete' };
  }
  return { chunks, status: 'too_many_chunks' };
}

/** Width/height from IHDR, which must be the first chunk (13 bytes). */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (!isPng(bytes) || bytes.length < 33 || u32be(bytes, 8) !== 13 || !matchesAscii(bytes, 12, 'IHDR')) return null;
  return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
}
