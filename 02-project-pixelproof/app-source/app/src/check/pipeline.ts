// Check flow (PRD 9): decode the exact received bytes, detect, look up,
// verify on this phone, decide. Only the Photo ID (and a key ID for proof
// files) leaves the phone.
import { detect, dhash64, estimateJpegQuality, hamming64, readMetadata } from '@pixelproof/wm-core';
import type { ProofFile } from '@pixelproof/proto';

import { api, ApiError } from '@/api';
import { verifyMessage } from '@/crypto/ed25519';
import { sha256HexAsync } from '@/crypto/hash';
import { cacheRecord, dropCachedRecord, getCachedRecord } from '@/db/local';
import { decodeWithInfo } from '@/image/skiaCodec';
import type { CheckExtras } from '@/state/sessions';
import { decide, type KeyLookupOutcome, type LookupOutcome, type Verdict } from '@/verify/decide';
import { parseProofFile } from '@/verify/proofFile';

export type CheckStep = 'open' | 'mark' | 'record' | 'compare' | 'seal';

export async function lookupRecord(photoId: string): Promise<LookupOutcome> {
  try {
    const record = await api.getRecord(photoId);
    await cacheRecord(record).catch(() => undefined);
    return { kind: 'ok', record };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'not_found') {
      await dropCachedRecord(photoId).catch(() => undefined);
      return { kind: 'not_found' };
    }
    // Network failures, rate limits and server errors are never "No protection found".
    const cached = await getCachedRecord(photoId).catch(() => null);
    return cached ? { kind: 'cached', record: cached } : { kind: 'network_error' };
  }
}

export async function lookupKey(keyId: string): Promise<KeyLookupOutcome> {
  try {
    return { kind: 'ok', key: await api.getKey(keyId) };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'not_found') return { kind: 'not_found' };
    return { kind: 'network_error' };
  }
}

export async function runCheck(
  bytes: Uint8Array,
  proof: ProofFile | null,
  onStep: (s: CheckStep) => void,
): Promise<{ verdict: Verdict; extras: CheckExtras }> {
  onStep('open');
  const [{ img, info }, sha256] = await Promise.all([decodeWithInfo(bytes), sha256HexAsync(bytes)]);
  onStep('mark');
  const det = detect(img);
  const dhash = dhash64(img);
  let lookup: LookupOutcome | undefined;
  if (det.found && det.photoId) {
    onStep('record');
    lookup = await lookupRecord(det.photoId);
  }
  let proofInput: { file: ProofFile; keyLookup: KeyLookupOutcome } | undefined;
  if (proof) proofInput = { file: proof, keyLookup: await lookupKey(proof.record.key_id) };
  onStep('compare');
  onStep('seal');
  const verdict = decide(
    { detect: det, lookup, received: { sha256, dhash, width: info.sourceWidth, height: info.sourceHeight }, proof: proofInput },
    { verify: verifyMessage, hamming: hamming64 },
  );
  let metadata = null;
  let estimatedQuality: number | null = null;
  try {
    metadata = readMetadata(bytes);
    estimatedQuality = estimateJpegQuality(bytes);
  } catch {
    // "What changed?" degrades gracefully; the verdict does not depend on it.
  }
  return { verdict, extras: { metadata, estimatedQuality } };
}

export { parseProofFile };
