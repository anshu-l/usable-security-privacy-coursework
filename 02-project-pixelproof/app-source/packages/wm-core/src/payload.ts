// Payload of CONTRACTS §4: version(4) ‖ photo_id(64) ‖ crc32(32), MSB first,
// XOR-whitened with the WHITEN_SEED stream. Bits are stored one per byte (0/1).

import { CRC_BITS, ID_BITS, PAYLOAD_BITS, VERSION_BITS, WHITEN_SEED } from './constants';
import { crc32 } from './crc32';
import { prngBits } from './prng';

const PHOTO_ID_RE = /^[0-9a-f]{16}$/;

export function isValidPhotoId(id: string): boolean {
  return PHOTO_ID_RE.test(id) && id !== '0000000000000000' && id !== 'ffffffffffffffff';
}

let whitening: Uint8Array | null = null;
export function whiteningBits(): Uint8Array {
  if (!whitening) whitening = prngBits(WHITEN_SEED, PAYLOAD_BITS);
  return whitening;
}

function pushBits(out: Uint8Array, pos: number, value: number, n: number): number {
  for (let i = n - 1; i >= 0; i--) out[pos++] = (value >>> i) & 1;
  return pos;
}

function readBits(bits: Uint8Array, pos: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 2 + bits[pos + i];
  return v;
}

/** CRC over version‖id left-aligned in 9 bytes (72 bits, 4 trailing zero bits). */
function payloadCrc(head: Uint8Array): number {
  const bytes = new Uint8Array(9);
  for (let i = 0; i < VERSION_BITS + ID_BITS; i++) {
    if (head[i]) bytes[i >> 3] |= 0x80 >>> (i & 7);
  }
  return crc32(bytes);
}

/** Unwhitened 100-bit codeword. */
export function buildCodeword(photoId: string, version: number): Uint8Array {
  if (!PHOTO_ID_RE.test(photoId)) throw new Error('invalid photo id');
  if (!(version >= 0 && version < 16)) throw new Error('invalid version');
  const bits = new Uint8Array(PAYLOAD_BITS);
  let p = pushBits(bits, 0, version, VERSION_BITS);
  for (let i = 0; i < 16; i++) p = pushBits(bits, p, parseInt(photoId[i], 16), 4);
  const crc = payloadCrc(bits);
  pushBits(bits, p, crc, CRC_BITS);
  return bits;
}

export function whiten(bits: Uint8Array): Uint8Array {
  const w = whiteningBits();
  const out = new Uint8Array(PAYLOAD_BITS);
  for (let i = 0; i < PAYLOAD_BITS; i++) out[i] = bits[i] ^ w[i];
  return out;
}

export interface ParsedCodeword {
  version: number;
  photoId: string;
  crcOk: boolean;
}

/** Parse an unwhitened codeword. */
export function parseCodeword(bits: Uint8Array): ParsedCodeword {
  const version = readBits(bits, 0, VERSION_BITS);
  let photoId = '';
  for (let i = 0; i < 16; i++) photoId += readBits(bits, VERSION_BITS + 4 * i, 4).toString(16);
  const crc = readBits(bits, VERSION_BITS + ID_BITS, CRC_BITS);
  return { version, photoId, crcOk: crc === payloadCrc(bits) };
}
