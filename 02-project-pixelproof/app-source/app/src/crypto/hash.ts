// SHA-256 and randomness. Photos go through expo-crypto (native speed for
// 5–10 MB files); small request bodies use noble so signing stays synchronous.
import * as ExpoCrypto from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';

import { toHex, utf8Bytes } from '@/lib/bytes';

export async function sha256HexAsync(bytes: Uint8Array): Promise<string> {
  const buf = await ExpoCrypto.digest(ExpoCrypto.CryptoDigestAlgorithm.SHA256, bytes as Uint8Array<ArrayBuffer>);
  return toHex(new Uint8Array(buf));
}

export function sha256HexSync(data: Uint8Array | string): string {
  return toHex(sha256(typeof data === 'string' ? utf8Bytes(data) : data));
}

/**
 * OS CSPRNG. Never Math.random for anything security-relevant.
 * Not ExpoCrypto.getRandomBytes: in __DEV__ it falls back to Math.random when
 * `global.nativeCallSyncHook` is missing, which is always the case on the
 * bridgeless RN 0.88 runtime, so every dev-build seed, Photo ID and nonce
 * would be predictable. getRandomValues always goes to SecureRandom.
 */
export function randomBytes(n: number): Uint8Array {
  return ExpoCrypto.getRandomValues(new Uint8Array(n));
}
