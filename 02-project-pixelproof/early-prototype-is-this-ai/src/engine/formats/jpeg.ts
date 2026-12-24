/**
 * Bounded JPEG structure reader: walks marker segments from SOI up to the first SOS
 * (start of image data). Metadata (APPn), frame size (SOFn) and quantisation tables (DQT)
 * all live before SOS. Never reads past the buffer; hard caps on every loop.
 */
import { u16be, u8 } from './bytes';

export interface JpegSegment {
  readonly marker: number;
  /** Offset of the segment payload (after the 2-byte length). */
  readonly dataStart: number;
  readonly dataLength: number;
}

export interface JpegStructure {
  readonly segments: readonly JpegSegment[];
  /** 'complete' = reached SOS or EOI; otherwise the walk stopped early. */
  readonly status: 'complete' | 'truncated' | 'corrupt' | 'too_many_segments';
}

export const MAX_JPEG_SEGMENTS = 4096;
const MAX_FILL_BYTES = 65_536;

const SOF_MARKERS: ReadonlySet<number> = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

export function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

export function readJpegStructure(bytes: Uint8Array): JpegStructure {
  const segments: JpegSegment[] = [];
  if (!isJpeg(bytes)) return { segments, status: 'corrupt' };
  let pos = 2;
  while (segments.length < MAX_JPEG_SEGMENTS) {
    if (pos >= bytes.length) return { segments, status: 'truncated' };
    if (bytes[pos] !== 0xff) return { segments, status: 'corrupt' };
    // Skip fill bytes (0xFF 0xFF …), with a cap.
    let fill = 0;
    while (bytes[pos] === 0xff) {
      pos += 1;
      if (++fill > MAX_FILL_BYTES) return { segments, status: 'corrupt' };
    }
    if (pos >= bytes.length) return { segments, status: 'truncated' };
    const marker = u8(bytes, pos);
    pos += 1;
    if (marker === 0x00 || marker === 0xd8) return { segments, status: 'corrupt' };
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      segments.push({ marker, dataStart: pos, dataLength: 0 });
      continue;
    }
    if (marker === 0xd9) {
      segments.push({ marker, dataStart: pos, dataLength: 0 });
      return { segments, status: 'complete' };
    }
    if (pos + 2 > bytes.length) return { segments, status: 'truncated' };
    const length = u16be(bytes, pos);
    if (length < 2) return { segments, status: 'corrupt' };
    const dataStart = pos + 2;
    const dataLength = length - 2;
    if (dataStart + dataLength > bytes.length) return { segments, status: 'truncated' };
    segments.push({ marker, dataStart, dataLength });
    pos = dataStart + dataLength;
    if (marker === 0xda) return { segments, status: 'complete' };
  }
  return { segments, status: 'too_many_segments' };
}

export interface JpegFrameSize {
  readonly width: number;
  readonly height: number;
  /** Number of SOF segments seen (normally 1). */
  readonly frames: number;
}

/** Frame size from the SOFn segment(s), or null if there is none. */
export function jpegFrameSize(bytes: Uint8Array, structure: JpegStructure): JpegFrameSize | null {
  const frames = structure.segments.filter((s) => SOF_MARKERS.has(s.marker) && s.dataLength >= 5);
  const first = frames[0];
  if (!first) return null;
  return {
    height: u16be(bytes, first.dataStart + 1),
    width: u16be(bytes, first.dataStart + 3),
    frames: frames.length,
  };
}

/**
 * Quantisation tables by id (0 = usually luminance), 64 values each, in file (zigzag) order.
 * Malformed tables are skipped.
 */
export function jpegQuantTables(bytes: Uint8Array, structure: JpegStructure): Map<number, number[]> {
  const tables = new Map<number, number[]>();
  for (const segment of structure.segments) {
    if (segment.marker !== 0xdb) continue;
    let offset = segment.dataStart;
    const end = segment.dataStart + segment.dataLength;
    for (let guard = 0; guard < 8 && offset < end; guard++) {
      const info = u8(bytes, offset);
      const precision = info >> 4;
      const id = info & 0x0f;
      const size = precision === 0 ? 64 : 128;
      if (precision > 1 || id > 3 || offset + 1 + size > end) break;
      const values: number[] = [];
      for (let i = 0; i < 64; i++) {
        values.push(precision === 0 ? u8(bytes, offset + 1 + i) : u16be(bytes, offset + 1 + i * 2));
      }
      tables.set(id, values);
      offset += 1 + size;
    }
  }
  return tables;
}
