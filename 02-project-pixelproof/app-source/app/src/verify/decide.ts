// The receiver's verdict (PRD 9). Pure: every input is passed in, including
// the signature verifier and the Hamming distance, so the table-driven tests
// can cover each branch. Decision order, first match wins:
//  1 detect → 2 look up → 3 check the record on this phone → 4 state 1 (hash)
//  → 5 state 2 / 5 (dHash + aspect) → 6 state 3 (proof file) → 7 state 4.
import {
  buildRecMessage,
  type DetectResultLike,
  type KeyPublicResponse,
  type ProofFile,
  type RecordPublic,
} from './types';

import { ASPECT_TOLERANCE, DHASH_TAU } from '@/config';

export type { DetectResultLike } from './types';

export type VerdictState = 1 | 2 | 3 | 4 | 5 | 'unreachable';

export type LookupOutcome =
  | { kind: 'ok'; record: RecordPublic }
  | { kind: 'cached'; record: RecordPublic }
  | { kind: 'not_found' }
  | { kind: 'network_error' };

export type KeyLookupOutcome = { kind: 'ok'; key: KeyPublicResponse } | { kind: 'not_found' } | { kind: 'network_error' };

export interface ReceivedFile {
  sha256: string;
  dhash: string | null;
  width: number;
  height: number;
}

export interface DecideInput {
  detect: DetectResultLike;
  /** Absent when no mark was found (no lookup happens). */
  lookup?: LookupOutcome;
  received: ReceivedFile;
  proof?: { file: ProofFile; keyLookup: KeyLookupOutcome };
}

export interface DecideDeps {
  verify: (message: string, signatureB64: string, publicKeyB64: string) => boolean;
  hamming: (aHex: string, bHex: string) => number;
  tau?: number;
}

export type NoteId =
  | 'using_saved_record'
  | 'record_failed_check'
  | 'record_id_mismatch'
  | 'key_not_valid_at_time'
  | 'record_not_found'
  | 'record_has_no_fingerprint'
  | 'proof_for_different_file'
  | 'proof_failed_check'
  | 'proof_key_replaced'
  | 'proof_key_not_found'
  | 'directory_unreachable';

export type EvidenceId =
  | 'mark'
  | 'record'
  | 'seal'
  | 'key'
  | 'same_file'
  | 'looks_same'
  | 'shape'
  | 'proof';

export type EvidenceStatus = 'pass' | 'fail' | 'skip';

export interface Evidence {
  id: EvidenceId;
  status: EvidenceStatus;
}

export interface CreatorShown {
  displayMode: 'named' | 'hidden';
  displayName: string | null;
  creatorCode: string;
}

export interface Technical {
  photoId: string | null;
  bitErrorRate: number | null;
  rung: number | null;
  scheme: string | null;
  receivedSha256: string;
  recordSha256: string | null;
  dhashDistance: number | null;
  receivedDhash: string | null;
  recordDhash: string | null;
  receivedSize: { width: number; height: number };
  recordSize: { width: number; height: number } | null;
  aspectDiff: number | null;
}

export interface Verdict {
  state: VerdictState;
  notes: NoteId[];
  evidence: Evidence[];
  creator: CreatorShown | null;
  /** Server receive time of the record ("Protected on"), or signed_at for a proof file. */
  protectedAt: string | null;
  usedSavedRecord: boolean;
  record: RecordPublic | null;
  technical: Technical;
}

function keyValidAt(key: { status: string; revoked_at: string | null }, at: string): boolean {
  if (key.status === 'active') return true;
  if (!key.revoked_at) return false;
  // ISO-8601 UTC second precision with Z compares correctly as strings, but
  // parse anyway so a malformed value fails closed.
  const r = Date.parse(key.revoked_at);
  const t = Date.parse(at);
  // A key revoked in the same second the record arrived still counts as valid.
  return Number.isFinite(r) && Number.isFinite(t) && r >= t;
}

export function aspectDiff(a: { width: number; height: number }, b: { width: number; height: number }): number {
  const ra = a.width / a.height;
  const rb = b.width / b.height;
  return Math.abs(ra - rb) / rb;
}

function creatorOf(c: { display_mode: 'named' | 'hidden'; display_name: string | null; creator_code: string }): CreatorShown {
  return { displayMode: c.display_mode, displayName: c.display_mode === 'named' ? c.display_name : null, creatorCode: c.creator_code };
}

export function decide(input: DecideInput, deps: DecideDeps): Verdict {
  const tau = deps.tau ?? DHASH_TAU;
  const { detect, received } = input;
  const notes: NoteId[] = [];
  const ev = new Map<EvidenceId, EvidenceStatus>();
  const technical: Technical = {
    photoId: detect.found ? detect.photoId : null,
    bitErrorRate: detect.bitErrorRate,
    rung: detect.rung,
    scheme: detect.scheme,
    receivedSha256: received.sha256,
    recordSha256: null,
    dhashDistance: null,
    receivedDhash: received.dhash,
    recordDhash: null,
    receivedSize: { width: received.width, height: received.height },
    recordSize: null,
    aspectDiff: null,
  };
  const out = (state: VerdictState, extra: Partial<Verdict> = {}): Verdict => ({
    state,
    notes,
    evidence: (['mark', 'record', 'seal', 'key', 'same_file', 'looks_same', 'shape', 'proof'] as EvidenceId[]).map((id) => ({
      id,
      status: ev.get(id) ?? 'skip',
    })),
    creator: null,
    protectedAt: null,
    usedSavedRecord: notes.includes('using_saved_record'),
    record: null,
    technical,
    ...extra,
  });

  // Step 1: detect.
  const markFound = detect.found && !!detect.photoId;
  ev.set('mark', markFound ? 'pass' : 'fail');

  // Steps 2–5 only when a mark was found.
  if (markFound) {
    const lookup = input.lookup ?? { kind: 'network_error' as const };
    if (lookup.kind === 'network_error') {
      notes.push('directory_unreachable');
      return out('unreachable');
    }
    if (lookup.kind === 'not_found') {
      ev.set('record', 'fail');
      notes.push('record_not_found');
    } else {
      if (lookup.kind === 'cached') notes.push('using_saved_record');
      ev.set('record', 'pass');
      const rec = lookup.record;
      technical.recordSha256 = rec.image_sha256;
      technical.recordDhash = rec.phash;
      technical.recordSize = { width: rec.width, height: rec.height };

      // Step 3: rebuild the canonical message and verify it with the returned key.
      const idMatches = rec.photo_id === detect.photoId;
      const sigOk =
        rec.key.alg === 'ed25519' &&
        deps.verify(
          buildRecMessage({
            photo_id: rec.photo_id,
            image_sha256: rec.image_sha256,
            phash_alg: rec.phash_alg,
            phash: rec.phash,
            width: rec.width,
            height: rec.height,
            wm_version: rec.wm_version,
            signed_at: rec.signed_at,
            key_id: rec.key.key_id,
          }),
          rec.signature,
          rec.key.public_key,
        );
      const keyOk = keyValidAt(rec.key, rec.received_at);
      ev.set('seal', sigOk && idMatches ? 'pass' : 'fail');
      ev.set('key', keyOk ? 'pass' : 'fail');

      if (!idMatches) {
        notes.push('record_id_mismatch', 'record_failed_check');
      } else if (!sigOk) {
        notes.push('record_failed_check');
      } else if (!keyOk) {
        notes.push('key_not_valid_at_time', 'record_failed_check');
      } else {
        const shown = { creator: creatorOf(rec.creator), protectedAt: rec.received_at, record: rec };
        // Step 4: byte-identical file.
        if (received.sha256 === rec.image_sha256) {
          ev.set('same_file', 'pass');
          return out(1, shown);
        }
        ev.set('same_file', 'fail');

        // Step 5: same picture after resize / re-compression, or not.
        const ad = aspectDiff(received, rec);
        technical.aspectDiff = ad;
        const shapeOk = ad <= ASPECT_TOLERANCE;
        ev.set('shape', shapeOk ? 'pass' : 'fail');
        let looksSame = false;
        if (rec.phash_alg === 'dhash64' && rec.phash && received.dhash) {
          const d = deps.hamming(received.dhash, rec.phash);
          technical.dhashDistance = d;
          looksSame = d <= tau;
          ev.set('looks_same', looksSame ? 'pass' : 'fail');
        } else {
          notes.push('record_has_no_fingerprint');
          ev.set('looks_same', 'fail');
        }
        return out(looksSame && shapeOk ? 2 : 5, shown);
      }
    }
  }

  // Step 6: proof file.
  if (input.proof) {
    const { file, keyLookup } = input.proof;
    const r = file.record;
    const sameFile = r.image_sha256 === received.sha256;
    if (!sameFile) {
      // Decidable on this phone: no key lookup can turn a proof for another
      // file into state 3, so an offline directory must not hide this answer.
      notes.push('proof_for_different_file');
      ev.set('proof', 'fail');
      ev.set('same_file', 'fail');
      return out(4);
    }
    if (keyLookup.kind === 'network_error') {
      notes.push('directory_unreachable');
      return out('unreachable');
    }
    const sigOk = deps.verify(
      buildRecMessage({
        photo_id: r.photo_id,
        image_sha256: r.image_sha256,
        phash_alg: r.phash_alg,
        phash: r.phash,
        width: r.width,
        height: r.height,
        wm_version: r.wm_version,
        signed_at: r.signed_at,
        key_id: r.key_id,
      }),
      file.signature,
      file.public_key,
    );
    let keyOk = false;
    let replaced = false;
    if (keyLookup.kind === 'not_found') {
      notes.push('proof_key_not_found');
    } else {
      const k = keyLookup.key;
      const sameKey = k.key_id === r.key_id && k.public_key === file.public_key && k.alg === 'ed25519';
      // signed_at is chosen by the creator's phone, so it cannot anchor key
      // validity for a proof file (no server receive time exists): the key must
      // be active now. A replaced key or deleted account ends in state 4.
      keyOk = sameKey && k.status === 'active';
      replaced = sigOk && sameKey && k.status !== 'active';
    }
    const proofOk = sigOk && keyOk;
    ev.set('proof', proofOk ? 'pass' : 'fail');
    if (!proofOk) {
      notes.push(replaced ? 'proof_key_replaced' : 'proof_failed_check');
    } else if (keyLookup.kind === 'ok') {
      ev.set('same_file', 'pass');
      return out(3, { creator: creatorOf(keyLookup.key.creator), protectedAt: r.signed_at });
    }
  }

  // Step 7.
  return out(4);
}
