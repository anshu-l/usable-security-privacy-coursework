/**
 * SHA-256 helpers (SPEC §6.3 model integrity, C6; C8 study-export fingerprints).
 * Uses the browser's built-in Web Crypto; no dependency.
 */

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function isSha256Hex(value: string): boolean {
  return SHA256_HEX.test(value);
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** Lower-case hex SHA-256 of the given bytes. */
export async function sha256Hex(data: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

/** SHA-256 of a string's UTF-8 bytes. */
export async function sha256HexOfText(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(text));
}

/**
 * Compares an actual hash with an expected one from config. The expected value must be a
 * well-formed lower-case hex digest; a malformed expectation never matches.
 */
export function hashMatches(actual: string, expected: string): boolean {
  return isSha256Hex(expected) && isSha256Hex(actual) && actual === expected;
}
