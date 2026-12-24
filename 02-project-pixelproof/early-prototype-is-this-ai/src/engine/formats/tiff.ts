/**
 * Minimal, bounded EXIF (TIFF structure) reader. Reads only the fields we use:
 *   IFD0: ImageDescription, Make, Model, Software, Artist
 *   Exif IFD (one hop via tag 0x8769): UserComment
 * No recursion, no following of IFD chains, at most 512 entries per directory, and every
 * offset is checked against the buffer end.
 */
import { decodeText, matchesAscii, ParseError, slice, u16be, u16le, u32be, u32le } from './bytes';

export interface ExifFields {
  imageDescription?: string;
  make?: string;
  model?: string;
  software?: string;
  artist?: string;
  userComment?: string;
}

const MAX_ENTRIES = 512;
const MAX_STRING_BYTES = 4096;
const TYPE_ASCII = 2;
const TYPE_LONG = 4;
const TYPE_UNDEFINED = 7;
const IFD0_TAGS: Readonly<Record<number, keyof ExifFields>> = {
  0x010e: 'imageDescription',
  0x010f: 'make',
  0x0110: 'model',
  0x0131: 'software',
  0x013b: 'artist',
};
const EXIF_IFD_POINTER = 0x8769;
const USER_COMMENT = 0x9286;

function cleanString(text: string): string {
  const nul = text.indexOf('\u0000');
  return (nul === -1 ? text : text.slice(0, nul)).trim();
}

/** Decodes an EXIF UserComment (8-byte character-code prefix, then text). */
function decodeUserComment(bytes: Uint8Array, littleEndian: boolean): string {
  if (bytes.length <= 8) return '';
  const body = bytes.subarray(8, 8 + MAX_STRING_BYTES);
  if (matchesAscii(bytes, 0, 'UNICODE\u0000')) {
    return new TextDecoder(littleEndian ? 'utf-16le' : 'utf-16be').decode(body.subarray(0, body.length - (body.length % 2)));
  }
  return decodeText(body, 'utf-8', MAX_STRING_BYTES);
}

/**
 * Parses a TIFF/EXIF block. `block` may start with the "Exif\0\0" header (JPEG APP1, some
 * WebP files). Throws ParseError for a malformed header; bad individual entries are skipped.
 */
export function parseExif(block: Uint8Array): ExifFields {
  const tiff = matchesAscii(block, 0, 'Exif\u0000\u0000') ? block.subarray(6) : block;
  let le: boolean;
  if (matchesAscii(tiff, 0, 'II')) le = true;
  else if (matchesAscii(tiff, 0, 'MM')) le = false;
  else throw new ParseError('not a TIFF header');
  const read16 = (o: number): number => (le ? u16le(tiff, o) : u16be(tiff, o));
  const read32 = (o: number): number => (le ? u32le(tiff, o) : u32be(tiff, o));
  if (read16(2) !== 42) throw new ParseError('bad TIFF magic');

  const fields: ExifFields = {};

  /** Returns the bytes of an entry's value (inline if ≤ 4 bytes, else at its offset). */
  const valueBytes = (entry: number, count: number): Uint8Array => {
    const length = Math.min(count, MAX_STRING_BYTES);
    return count <= 4 ? slice(tiff, entry + 8, length) : slice(tiff, read32(entry + 8), length);
  };

  const readIfd = (offset: number, exifIfd: boolean): number | null => {
    const count = read16(offset);
    if (count > MAX_ENTRIES) throw new ParseError('too many IFD entries');
    let exifPointer: number | null = null;
    for (let i = 0; i < count; i++) {
      const entry = offset + 2 + i * 12;
      try {
        const tag = read16(entry);
        const type = read16(entry + 2);
        const n = read32(entry + 4);
        if (!exifIfd && tag === EXIF_IFD_POINTER && type === TYPE_LONG && n === 1) {
          exifPointer = read32(entry + 8);
        } else if (!exifIfd && type === TYPE_ASCII && tag in IFD0_TAGS) {
          const key = IFD0_TAGS[tag];
          if (key) fields[key] = cleanString(decodeText(valueBytes(entry, n), 'utf-8', MAX_STRING_BYTES));
        } else if (exifIfd && tag === USER_COMMENT && type === TYPE_UNDEFINED) {
          fields.userComment = cleanString(decodeUserComment(valueBytes(entry, n), le));
        }
      } catch (error) {
        if (!(error instanceof ParseError)) throw error;
        // Skip a malformed entry, keep the rest.
      }
    }
    return exifPointer;
  };

  const exifPointer = readIfd(read32(4), false);
  if (exifPointer !== null) {
    try {
      readIfd(exifPointer, true);
    } catch (error) {
      if (!(error instanceof ParseError)) throw error;
    }
  }
  return fields;
}
