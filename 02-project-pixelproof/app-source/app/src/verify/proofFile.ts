// Validates an imported *.proof.json before it reaches decide().
import { isValidPhotoId, KEY_ID_RE, SHA256_HEX_RE, SIGNED_AT_RE, PHASH_HEX_RE, type ProofFile } from '@pixelproof/proto';

export function parseProofFile(text: string): ProofFile | null {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object') return null;
  const o = j as Record<string, unknown>;
  const r = o.record as Record<string, unknown> | undefined;
  if (o.format !== 'pixelproof-proof' || o.version !== 1 || !r || typeof r !== 'object') return null;
  if (typeof o.public_key !== 'string' || typeof o.signature !== 'string') return null;
  const okPhash =
    (r.phash_alg === null && r.phash === null) || (r.phash_alg === 'dhash64' && typeof r.phash === 'string' && PHASH_HEX_RE.test(r.phash));
  const ok =
    typeof r.photo_id === 'string' &&
    isValidPhotoId(r.photo_id) &&
    typeof r.image_sha256 === 'string' &&
    SHA256_HEX_RE.test(r.image_sha256) &&
    okPhash &&
    Number.isInteger(r.width) &&
    Number.isInteger(r.height) &&
    Number.isInteger(r.wm_version) &&
    typeof r.signed_at === 'string' &&
    SIGNED_AT_RE.test(r.signed_at) &&
    typeof r.key_id === 'string' &&
    KEY_ID_RE.test(r.key_id);
  if (!ok) return null;
  return {
    format: 'pixelproof-proof',
    version: 1,
    record: {
      photo_id: r.photo_id as string,
      image_sha256: r.image_sha256 as string,
      phash_alg: r.phash_alg as 'dhash64' | null,
      phash: r.phash as string | null,
      width: r.width as number,
      height: r.height as number,
      wm_version: r.wm_version as number,
      signed_at: r.signed_at as string,
      key_id: r.key_id as string,
    },
    public_key: o.public_key,
    signature: o.signature,
  };
}
