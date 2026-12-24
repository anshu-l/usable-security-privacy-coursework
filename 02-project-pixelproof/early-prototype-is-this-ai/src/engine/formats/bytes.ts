/**
 * Bounds-checked byte access for parsers of untrusted files (SPEC §7.2, control C4).
 *
 * Every read checks the buffer end and throws ParseError instead of returning garbage.
 * Parsers catch ParseError and report "couldn't read", never crash. No parser recurses;
 * every loop has a hard iteration cap.
 */

export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}

export function u8(bytes: Uint8Array, offset: number): number {
  if (!Number.isInteger(offset) || offset < 0 || offset >= bytes.length) throw new ParseError('read past end');
  return bytes[offset] as number;
}

export function u16be(bytes: Uint8Array, offset: number): number {
  return (u8(bytes, offset) << 8) | u8(bytes, offset + 1);
}

export function u16le(bytes: Uint8Array, offset: number): number {
  return u8(bytes, offset) | (u8(bytes, offset + 1) << 8);
}

export function u24le(bytes: Uint8Array, offset: number): number {
  return u8(bytes, offset) | (u8(bytes, offset + 1) << 8) | (u8(bytes, offset + 2) << 16);
}

export function u32be(bytes: Uint8Array, offset: number): number {
  return ((u8(bytes, offset) << 24) >>> 0) + (u8(bytes, offset + 1) << 16) + (u8(bytes, offset + 2) << 8) + u8(bytes, offset + 3);
}

export function u32le(bytes: Uint8Array, offset: number): number {
  return u8(bytes, offset) + (u8(bytes, offset + 1) << 8) + (u8(bytes, offset + 2) << 16) + ((u8(bytes, offset + 3) << 24) >>> 0);
}

/** A checked sub-range [start, start + length). Throws if it doesn't fit. */
export function slice(bytes: Uint8Array, start: number, length: number): Uint8Array {
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length < 0 || start + length > bytes.length) {
    throw new ParseError('range past end');
  }
  return bytes.subarray(start, start + length);
}

/** True if `bytes` at `offset` equal the ASCII text `text` (no throw). */
export function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset < 0 || offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

/** Index of an ASCII needle inside `bytes`, or -1. Bounded by the buffer length. */
export function indexOfAscii(bytes: Uint8Array, needle: string, from = 0): number {
  const first = needle.charCodeAt(0);
  const last = bytes.length - needle.length;
  for (let i = Math.max(0, from); i <= last; i++) {
    if (bytes[i] === first && matchesAscii(bytes, i, needle)) return i;
  }
  return -1;
}

const LATIN1 = new TextDecoder('latin1');
const UTF8 = new TextDecoder('utf-8', { fatal: false });

/** Decodes bytes as Latin-1 (PNG tEXt) or UTF-8 (XMP, iTXt), at most `maxBytes`. */
export function decodeText(bytes: Uint8Array, encoding: 'latin1' | 'utf-8', maxBytes: number): string {
  const part = bytes.subarray(0, Math.min(bytes.length, maxBytes));
  return (encoding === 'latin1' ? LATIN1 : UTF8).decode(part);
}

/** Longest raw value kept for Details (SPEC §7.2). */
export const MAX_RAW_VALUE = 200;

/** Control, zero-width, bidi-override and BOM characters (by code point). */
function isInvisibleOrControl(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069) ||
    code === 0xfeff
  );
}

/**
 * Makes a raw metadata value safe to keep: control characters (including bidi overrides)
 * become spaces, whitespace is collapsed, and the result is cut to 200 characters.
 * The value is still only ever rendered as text.
 */
export function cleanRawValue(value: string): string {
  let visible = '';
  // Only the start can survive the 200-character cut; bound the work on huge inputs.
  for (const char of value.slice(0, MAX_RAW_VALUE * 10)) {
    visible += isInvisibleOrControl(char.codePointAt(0) ?? 0) ? ' ' : char;
  }
  const chars = Array.from(visible.replace(/\s+/g, ' ').trim());
  return chars.length > MAX_RAW_VALUE ? `${chars.slice(0, MAX_RAW_VALUE - 1).join('')}…` : chars.join('');
}
