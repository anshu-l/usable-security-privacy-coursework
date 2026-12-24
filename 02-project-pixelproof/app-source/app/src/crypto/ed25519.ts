// Pure Ed25519 helpers (RFC 8032, no prehash) over the canonical messages.
import { ed25519 } from '@noble/curves/ed25519.js';

import { fromBase64, toBase64, utf8Bytes } from '@/lib/bytes';

export function publicKeyFromSeed(seed: Uint8Array): Uint8Array {
  return ed25519.getPublicKey(seed);
}

/** Signs the UTF-8 bytes of a canonical message; returns standard base64. */
export function signMessage(seed: Uint8Array, message: string): string {
  return toBase64(ed25519.sign(utf8Bytes(message), seed));
}

/** Never throws: malformed keys or signatures simply fail. */
export function verifyMessage(message: string, signatureB64: string, publicKeyB64: string): boolean {
  try {
    const sig = fromBase64(signatureB64);
    const pub = fromBase64(publicKeyB64);
    if (sig.length !== 64 || pub.length !== 32) return false;
    // Strict RFC 8032 (not ZIP-215) so the phone agrees with the server's `cryptography`.
    return ed25519.verify(sig, utf8Bytes(message), pub, { zip215: false });
  } catch {
    return false;
  }
}
