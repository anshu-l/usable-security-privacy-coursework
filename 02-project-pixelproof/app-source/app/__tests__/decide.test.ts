// One row per branch of PRD 9's decision order. Records and proof files are
// really signed with the vector seed and verified with noble, so step 3 is
// exercised end to end; only the Hamming distance is a local helper.
import { buildRecMessage, type KeyPublicResponse, type ProofFile, type RecordPublic } from '@pixelproof/proto';

import { DHASH_TAU } from '@/config';
import { publicKeyFromSeed, signMessage, verifyMessage } from '@/crypto/ed25519';
import { fromHex, toBase64 } from '@/lib/bytes';
import { decide, type DecideInput, type DetectResultLike, type NoteId, type VerdictState } from '@/verify/decide';
import { vector } from './helpers';

const seed = fromHex(vector('crypto.json').seed_hex);
const otherSeed = new Uint8Array(32).fill(7);
const PUB = toBase64(publicKeyFromSeed(seed));
const OTHER_PUB = toBase64(publicKeyFromSeed(otherSeed));

const PHOTO_ID = '9f3a1c20b7d84e55';
const SHA = 'e1f3be3580dfe268f232f4be6ef2e770537d0e973a2f83f8471f10b5f02e126c';
const OTHER_SHA = 'aa'.repeat(32);
const DHASH = 'a5f0c3d1e2b49687';
const KEY_ID = 'KEY_8F2K9Q1ZP3TA';
const RECEIVED_AT = '2026-10-18T10:42:08Z';

function hamming(a: string, b: string): number {
  let x = BigInt('0x' + a) ^ BigInt('0x' + b);
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

/** Flip the lowest `bits` bits of a 64-bit hex value. */
function flip(hex: string, bits: number): string {
  const mask = bits === 0 ? 0n : (1n << BigInt(bits)) - 1n;
  return (BigInt('0x' + hex) ^ mask).toString(16).padStart(16, '0');
}

function record(over: Partial<RecordPublic> = {}, opts: { signWith?: Uint8Array; keyOver?: Partial<RecordPublic['key']> } = {}): RecordPublic {
  const base = {
    photo_id: PHOTO_ID,
    image_sha256: SHA,
    phash_alg: 'dhash64' as const,
    phash: DHASH,
    width: 1600,
    height: 1200,
    wm_version: 1,
    signed_at: '2026-10-18T10:42:07Z',
  };
  const fields = { ...base, ...over };
  const signature = signMessage(opts.signWith ?? seed, buildRecMessage({ ...fields, key_id: KEY_ID }));
  return {
    ...fields,
    signature,
    received_at: RECEIVED_AT,
    key: { key_id: KEY_ID, alg: 'ed25519', public_key: PUB, status: 'active', revoked_at: null, ...opts.keyOver },
    creator: { display_mode: 'named', display_name: 'Kabir Mehta', creator_code: 'KM7F2A' },
  };
}

function proofFile(over: Partial<ProofFile['record']> = {}, signWith = seed, publicKey = PUB): ProofFile {
  const r = {
    photo_id: PHOTO_ID,
    image_sha256: SHA,
    phash_alg: null,
    phash: null,
    width: 1600,
    height: 1200,
    wm_version: 1,
    signed_at: '2026-10-18T10:42:07Z',
    key_id: KEY_ID,
    ...over,
  };
  return { format: 'pixelproof-proof', version: 1, record: r, public_key: publicKey, signature: signMessage(signWith, buildRecMessage(r)) };
}

const keyInfo = (over: Partial<KeyPublicResponse> = {}): KeyPublicResponse => ({
  key_id: KEY_ID,
  alg: 'ed25519',
  public_key: PUB,
  status: 'active',
  revoked_at: null,
  creator: { display_mode: 'hidden', display_name: null, creator_code: 'KM7F2A' },
  ...over,
});

const MARK: DetectResultLike = { found: true, photoId: PHOTO_ID, version: 1, scheme: 'A', rung: 2, bitErrorRate: 0.04 };
const NO_MARK: DetectResultLike = { found: false, photoId: null, version: null, scheme: null, rung: null, bitErrorRate: null };
const exact = { sha256: SHA, dhash: DHASH, width: 1600, height: 1200 };
const resized = (bits: number, w = 1280, h = 960) => ({ sha256: OTHER_SHA, dhash: flip(DHASH, bits), width: w, height: h });

interface Row {
  name: string;
  input: DecideInput;
  state: VerdictState;
  notes?: NoteId[];
  noNotes?: NoteId[];
}

const rows: Row[] = [
  // Step 1 → 7: nothing found.
  { name: 'no mark, no proof → 4', input: { detect: NO_MARK, received: exact }, state: 4 },
  {
    name: 'found flag without an ID counts as no mark → 4',
    input: { detect: { ...MARK, photoId: null }, received: exact, lookup: { kind: 'ok', record: record() } },
    state: 4,
  },
  // Step 2: lookup outcomes.
  {
    name: 'mark + network error, nothing cached → unreachable (never 4)',
    input: { detect: MARK, received: exact, lookup: { kind: 'network_error' } },
    state: 'unreachable',
    notes: ['directory_unreachable'],
  },
  {
    name: 'mark + network error even with a proof file → unreachable',
    input: { detect: MARK, received: exact, lookup: { kind: 'network_error' }, proof: { file: proofFile(), keyLookup: { kind: 'ok', key: keyInfo() } } },
    state: 'unreachable',
  },
  {
    name: 'mark + cached record, same bytes → 1 using a saved record',
    input: { detect: MARK, received: exact, lookup: { kind: 'cached', record: record() } },
    state: 1,
    notes: ['using_saved_record'],
  },
  {
    name: 'mark + 404 → 4 (treated as no mark)',
    input: { detect: MARK, received: exact, lookup: { kind: 'not_found' } },
    state: 4,
    notes: ['record_not_found'],
  },
  // Step 3: record check on the phone.
  {
    name: 'record signature fails → 4 with technical note',
    input: { detect: MARK, received: exact, lookup: { kind: 'ok', record: record({}, { signWith: otherSeed }) } },
    state: 4,
    notes: ['record_failed_check'],
  },
  {
    name: 'server altered the hash after signing → 4',
    input: { detect: MARK, received: { ...exact, sha256: OTHER_SHA }, lookup: { kind: 'ok', record: { ...record(), image_sha256: OTHER_SHA } } },
    state: 4,
    notes: ['record_failed_check'],
  },
  {
    name: 'record for a different Photo ID → 4',
    input: { detect: { ...MARK, photoId: '0123456789abcdef' }, received: exact, lookup: { kind: 'ok', record: record() } },
    state: 4,
    notes: ['record_id_mismatch', 'record_failed_check'],
  },
  {
    name: 'key swapped by the server → 4',
    input: { detect: MARK, received: exact, lookup: { kind: 'ok', record: record({}, { keyOver: { public_key: OTHER_PUB } }) } },
    state: 4,
    notes: ['record_failed_check'],
  },
  {
    name: 'key revoked before the record arrived → 4',
    input: {
      detect: MARK,
      received: exact,
      lookup: { kind: 'ok', record: record({}, { keyOver: { status: 'revoked', revoked_at: '2026-10-18T10:00:00Z' } }) },
    },
    state: 4,
    notes: ['key_not_valid_at_time', 'record_failed_check'],
  },
  {
    name: 'key revoked with no revoked_at → fails closed → 4',
    input: { detect: MARK, received: exact, lookup: { kind: 'ok', record: record({}, { keyOver: { status: 'revoked', revoked_at: null } }) } },
    state: 4,
    notes: ['key_not_valid_at_time'],
  },
  {
    name: 'key revoked after the record arrived → still valid → 1',
    input: {
      detect: MARK,
      received: exact,
      lookup: { kind: 'ok', record: record({}, { keyOver: { status: 'revoked', revoked_at: '2026-11-01T00:00:00Z' } }) },
    },
    state: 1,
  },
  {
    name: 'non-ed25519 key alg → 4',
    input: { detect: MARK, received: exact, lookup: { kind: 'ok', record: record({}, { keyOver: { alg: 'p256' as 'ed25519' } }) } },
    state: 4,
    notes: ['record_failed_check'],
  },
  // Step 4.
  { name: 'identical bytes → 1', input: { detect: MARK, received: exact, lookup: { kind: 'ok', record: record() } }, state: 1, noNotes: ['using_saved_record'] },
  // Step 5.
  { name: 'resized, dHash 0 bits → 2', input: { detect: MARK, received: resized(0), lookup: { kind: 'ok', record: record() } }, state: 2 },
  { name: `resized, dHash exactly τ=${DHASH_TAU} → 2`, input: { detect: MARK, received: resized(DHASH_TAU), lookup: { kind: 'ok', record: record() } }, state: 2 },
  { name: 'resized, dHash τ+1 → 5', input: { detect: MARK, received: resized(DHASH_TAU + 1), lookup: { kind: 'ok', record: record() } }, state: 5 },
  {
    name: 'aspect within 2% (1.5%) → 2',
    input: { detect: MARK, received: resized(2, 1624, 1200), lookup: { kind: 'ok', record: record() } },
    state: 2,
  },
  {
    name: 'aspect off by 3% (crop) → 5',
    input: { detect: MARK, received: resized(2, 1648, 1200), lookup: { kind: 'ok', record: record() } },
    state: 5,
  },
  {
    name: 'record without a visual fingerprint → 5',
    input: { detect: MARK, received: resized(0), lookup: { kind: 'ok', record: record({ phash_alg: null, phash: null }) } },
    state: 5,
    notes: ['record_has_no_fingerprint'],
  },
  {
    name: 'saved record + resized copy → 2 using a saved record',
    input: { detect: MARK, received: resized(3), lookup: { kind: 'cached', record: record() } },
    state: 2,
    notes: ['using_saved_record'],
  },
  {
    name: 'first match wins: valid record beats a proof file',
    input: { detect: MARK, received: resized(1), lookup: { kind: 'ok', record: record() }, proof: { file: proofFile({ image_sha256: OTHER_SHA }), keyLookup: { kind: 'ok', key: keyInfo() } } },
    state: 2,
  },
  // Step 6: proof file.
  {
    name: 'no mark + valid proof for these bytes → 3',
    input: { detect: NO_MARK, received: exact, proof: { file: proofFile(), keyLookup: { kind: 'ok', key: keyInfo() } } },
    state: 3,
  },
  {
    name: 'mark → 404, then valid proof → 3',
    input: { detect: MARK, received: exact, lookup: { kind: 'not_found' }, proof: { file: proofFile(), keyLookup: { kind: 'ok', key: keyInfo() } } },
    state: 3,
    notes: ['record_not_found'],
  },
  {
    name: 'record fails its check, then valid proof → 3 with the technical note',
    input: {
      detect: MARK,
      received: exact,
      lookup: { kind: 'ok', record: record({}, { signWith: otherSeed }) },
      proof: { file: proofFile(), keyLookup: { kind: 'ok', key: keyInfo() } },
    },
    state: 3,
    notes: ['record_failed_check'],
  },
  {
    name: 'proof for a different file → 4 with note',
    input: { detect: NO_MARK, received: { ...exact, sha256: OTHER_SHA }, proof: { file: proofFile(), keyLookup: { kind: 'ok', key: keyInfo() } } },
    state: 4,
    notes: ['proof_for_different_file'],
  },
  {
    name: 'proof signature fails → 4',
    input: { detect: NO_MARK, received: exact, proof: { file: proofFile({}, otherSeed), keyLookup: { kind: 'ok', key: keyInfo() } } },
    state: 4,
    notes: ['proof_failed_check'],
  },
  {
    name: 'proof key unknown to the directory → 4',
    input: { detect: NO_MARK, received: exact, proof: { file: proofFile(), keyLookup: { kind: 'not_found' } } },
    state: 4,
    notes: ['proof_key_not_found'],
  },
  {
    name: 'proof for a different file while the directory is offline → 4 with note (decidable on the phone)',
    input: { detect: NO_MARK, received: { ...exact, sha256: OTHER_SHA }, proof: { file: proofFile(), keyLookup: { kind: 'network_error' } } },
    state: 4,
    notes: ['proof_for_different_file'],
    noNotes: ['directory_unreachable'],
  },
  {
    name: 'proof key lookup network error → unreachable',
    input: { detect: NO_MARK, received: exact, proof: { file: proofFile(), keyLookup: { kind: 'network_error' } } },
    state: 'unreachable',
  },
  {
    name: 'directory key differs from the proof file key → 4',
    input: { detect: NO_MARK, received: exact, proof: { file: proofFile({}, otherSeed, OTHER_PUB), keyLookup: { kind: 'ok', key: keyInfo() } } },
    state: 4,
    notes: ['proof_failed_check'],
  },
  {
    name: 'proof key revoked before signing → 4',
    input: {
      detect: NO_MARK,
      received: exact,
      proof: { file: proofFile(), keyLookup: { kind: 'ok', key: keyInfo({ status: 'revoked', revoked_at: '2026-10-01T00:00:00Z' }) } },
    },
    state: 4,
    notes: ['proof_key_replaced'],
  },
  {
    name: 'proof key revoked AFTER signing (client-chosen signed_at cannot anchor validity) → 4, replaced note',
    input: {
      detect: NO_MARK,
      received: exact,
      proof: { file: proofFile(), keyLookup: { kind: 'ok', key: keyInfo({ status: 'revoked', revoked_at: '2026-11-01T00:00:00Z' }) } },
    },
    state: 4,
    notes: ['proof_key_replaced'],
    noNotes: ['proof_failed_check'],
  },
  {
    name: 'key revoked in the same second the record arrived → still valid → 1',
    input: {
      detect: MARK,
      received: exact,
      lookup: { kind: 'ok', record: record({}, { keyOver: { status: 'revoked', revoked_at: RECEIVED_AT } }) },
    },
    state: 1,
  },
];

const deps = { verify: verifyMessage, hamming };

describe('decide() – PRD 9 decision order', () => {
  test.each(rows.map((r) => [r.name, r] as const))('%s', (_name, row) => {
    const v = decide(row.input, deps);
    expect(v.state).toBe(row.state);
    for (const n of row.notes ?? []) expect(v.notes).toContain(n);
    for (const n of row.noNotes ?? []) expect(v.notes).not.toContain(n);
  });

  test('state 1 carries creator, receive time and evidence', () => {
    const v = decide({ detect: MARK, received: exact, lookup: { kind: 'ok', record: record() } }, deps);
    expect(v.creator).toEqual({ displayMode: 'named', displayName: 'Kabir Mehta', creatorCode: 'KM7F2A' });
    expect(v.protectedAt).toBe(RECEIVED_AT);
    const ev = Object.fromEntries(v.evidence.map((e) => [e.id, e.status]));
    expect(ev).toMatchObject({ mark: 'pass', record: 'pass', seal: 'pass', key: 'pass', same_file: 'pass' });
  });

  test('state 2 reports the dHash distance and BER for "Why this result?"', () => {
    const v = decide({ detect: MARK, received: resized(4), lookup: { kind: 'ok', record: record() } }, deps);
    expect(v.technical.dhashDistance).toBe(4);
    expect(v.technical.bitErrorRate).toBe(0.04);
    expect(v.technical.recordSize).toEqual({ width: 1600, height: 1200 });
  });

  test('hidden creator never exposes a name', () => {
    const rec = { ...record(), creator: { display_mode: 'hidden' as const, display_name: 'leak', creator_code: 'KM7F2A' } };
    const v = decide({ detect: MARK, received: exact, lookup: { kind: 'ok', record: rec } }, deps);
    expect(v.creator).toEqual({ displayMode: 'hidden', displayName: null, creatorCode: 'KM7F2A' });
  });

  test('state 4 shows no creator', () => {
    expect(decide({ detect: NO_MARK, received: exact }, deps).creator).toBeNull();
  });

  test('τ comes from config and can be overridden', () => {
    const input: DecideInput = { detect: MARK, received: resized(12), lookup: { kind: 'ok', record: record() } };
    expect(decide(input, deps).state).toBe(5);
    expect(decide(input, { ...deps, tau: 12 }).state).toBe(2);
  });
});
