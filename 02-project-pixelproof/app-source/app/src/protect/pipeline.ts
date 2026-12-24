// Protect flow (PRD 8 + 9): existing-mark check, on-phone embed with the
// two-way verify loop, fingerprints, one unlock to sign the record and the
// request, POST /v1/records (re-draw the ID on 409 photo_exists), then save.
import { Directory, File, Paths } from 'expo-file-system';
import {
  dhash64,
  detect,
  MIN_SHORT_EDGE,
  photoIdFromBytes,
  protect,
  readMetadata,
  WM_VERSION,
  type ProtectStage,
  type RgbaImage,
} from '@pixelproof/wm-core';
import { buildRecMessage, formatSignedAt, type ProofFile, type RecordBody } from '@pixelproof/proto';

import { api, ApiError, client } from '@/api';
import { OUTPUT_QUALITY, THUMB_LONG_EDGE } from '@/config';
import { creatorDisplayName } from '@/copy';
import { randomBytes, sha256HexAsync } from '@/crypto/hash';
import { withSigningKey } from '@/crypto/keys';
import { saveProtectedPhoto, type ProtectedPhoto } from '@/db/local';
import { decodeWithInfo, skiaCodec } from '@/image/skiaCodec';
import { looksLikeScreenshot } from '@/image/screenshot';
import { account } from '@/state/account';
import type { ExistingMark, ProtectSession } from '@/state/sessions';

export type UiStage = ProtectStage | 'seal' | 'send';

export function newPhotoId(): string {
  for (let i = 0; i < 4; i++) {
    try {
      return photoIdFromBytes(randomBytes(8));
    } catch {
      // all-zero / all-one draw: astronomically rare, just draw again
    }
  }
  throw new Error('could not draw a Photo ID');
}

/** Screen 2.1: decode, metadata, screenshot rule, existing mark. */
export async function preparePhoto(bytes: Uint8Array, fileName: string | null): Promise<Partial<ProtectSession>> {
  const { img, info } = await decodeWithInfo(bytes);
  const metadata = readMetadata(bytes);
  const screenshot = looksLikeScreenshot({
    fileName,
    format: metadata.format,
    hasCameraExif: !!(metadata.make || metadata.model),
    width: info.sourceWidth,
    height: info.sourceHeight,
  });
  let existingMark: ExistingMark | null = null;
  const det = detect(img);
  if (det.found && det.photoId) {
    // Network errors propagate: the caller shows "Can't reach the creator directory".
    try {
      const rec = await api.getRecord(det.photoId);
      const own = rec.creator.creator_code === account.get().creatorCode;
      existingMark = {
        photoId: det.photoId,
        own,
        creatorName: creatorDisplayName({ displayMode: rec.creator.display_mode, displayName: rec.creator.display_name }),
      };
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'not_found') throw e;
    }
  }
  // The encoded original is not kept: nothing reads it again, and it can be 20 MB.
  return { image: img, decodeInfo: info, metadata, looksLikeScreenshot: screenshot, existingMark, sourceName: fileName };
}

export type ProtectOutcome =
  | { kind: 'ok'; photo: ProtectedPhoto }
  | { kind: 'hard'; reason: 'too-small' | 'not-detectable' | 'quality-floor' };

interface Sealed {
  photoId: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  sha256: string;
  dhash: string;
  thumb: Uint8Array | null;
}

async function makeCopy(
  img: RgbaImage,
  sealOnly: boolean,
  onStage: (s: UiStage, round: number) => void,
): Promise<Sealed | { hard: 'too-small' | 'not-detectable' | 'quality-floor' }> {
  const photoId = newPhotoId();
  let bytes: Uint8Array;
  if (sealOnly) {
    onStage('encode', 1);
    bytes = await skiaCodec.encodeJpeg(img, OUTPUT_QUALITY);
  } else {
    // protect() reports 'done' when the embed loop ends, but sealing and
    // sending are still ahead; forwarding it made the bar jump to 100 % and back.
    const r = await protect(img, photoId, skiaCodec, {
      outputQuality: OUTPUT_QUALITY,
      onProgress: (st, round) => {
        if (st !== 'done') onStage(st, round);
      },
    });
    if (!r.ok || !r.bytes) return { hard: r.reason ?? 'not-detectable' };
    bytes = r.bytes;
  }
  // Fingerprints of the file exactly as receivers will decode it. The thumbnail
  // is made now so this full-size decode is not held through unlock and network.
  const { img: final } = await decodeWithInfo(bytes);
  const sha256 = await sha256HexAsync(bytes);
  const dhash = dhash64(final);
  let thumb: Uint8Array | null = null;
  try {
    thumb = await skiaCodec.encodeJpeg(await skiaCodec.resizeLongEdge(final, THUMB_LONG_EDGE), 80);
  } catch {
    // A missing thumbnail must not lose a protected photo.
  }
  return { photoId, bytes, width: final.width, height: final.height, sha256, dhash, thumb };
}

/**
 * Work already done for one decoded source image. A retry (network failure,
 * lost response, unlock cancelled or backgrounded) reuses the same sealed copy
 * and, once signed, resends the exact same body: the server treats an
 * identical POST /v1/records as idempotent (200) before it checks the
 * signed_at window, so a record that did land is confirmed instead of
 * orphaned by a second Photo ID, and the 10 s embed is not repeated.
 */
interface Draft {
  sealOnly: boolean;
  sealed: Sealed;
  body: RecordBody | null;
}
const drafts = new WeakMap<RgbaImage, Draft>();

export async function runProtect(
  img: RgbaImage,
  opts: { sealOnly: boolean; unlockReason: string; onStage: (s: UiStage, round: number) => void },
): Promise<ProtectOutcome> {
  const acct = account.get();
  if (!acct.keyId) throw new Error('not registered');
  if (Math.min(img.width, img.height) < MIN_SHORT_EDGE) return { kind: 'hard', reason: 'too-small' };

  let draft = drafts.get(img);
  if (!draft || draft.sealOnly !== opts.sealOnly) {
    opts.onStage('prepare', 1);
    const sealed = await makeCopy(img, opts.sealOnly, opts.onStage);
    if ('hard' in sealed) return { kind: 'hard', reason: sealed.hard };
    draft = { sealOnly: opts.sealOnly, sealed, body: null };
    drafts.set(img, draft);
  }
  const d = draft;

  // Correct the clock before the prompt so the unlock is not wasted on a network failure.
  if (client.clockOffset === null) await api.syncClock();

  opts.onStage('seal', 1);
  const keyId = acct.keyId;
  const created = await withSigningKey(opts.unlockReason, async (signer) => {
    let resigned = false;
    for (let attempt = 0; ; attempt++) {
      if (!d.body) {
        const s = d.sealed;
        const fields = {
          photo_id: s.photoId,
          image_sha256: s.sha256,
          phash_alg: 'dhash64' as const,
          phash: s.dhash,
          width: s.width,
          height: s.height,
          // Record/mark format version (not "a mark is present"): seal-only
          // records keep 1 so the signed message stays the same shape.
          wm_version: WM_VERSION,
          signed_at: formatSignedAt(new Date(client.serverNowS() * 1000)),
        };
        const signature = signer.sign(buildRecMessage({ ...fields, key_id: keyId }));
        d.body = { ...fields, signature };
      }
      const body = d.body;
      opts.onStage('send', 1);
      try {
        const res = await api.postRecord({ keyId, sign: (m) => signer.sign(m) }, body);
        return { sealed: d.sealed, body, receivedAt: res.received_at };
      } catch (e) {
        if (!(e instanceof ApiError) || attempt >= 2) throw e;
        if (e.code === 'photo_exists') {
          // A Photo ID collision: draw a new ID and embed again, same unlock.
          const again = await makeCopy(img, opts.sealOnly, opts.onStage);
          if ('hard' in again) throw e;
          d.sealed = again;
          d.body = null;
          continue;
        }
        if (e.code === 'validation_error' && /signed_at/.test(e.detail) && !resigned) {
          // signed_at is outside the server's 10-minute window (a wrong phone
          // clock, or a body that waited through a failed send): correct the
          // clock and sign again, once. Same Photo ID and bytes, so a record
          // that did land is still confirmed idempotently.
          resigned = true;
          await api.syncClock().catch(() => undefined);
          d.body = null;
          continue;
        }
        throw e;
      }
    }
  });

  drafts.delete(img);
  const photo = await savePhoto(created.sealed, created.body, created.receivedAt, keyId, opts.sealOnly);
  opts.onStage('done', 1);
  return { kind: 'ok', photo };
}

function protectedDir(): Directory {
  const d = new Directory(Paths.document, 'protected');
  if (!d.exists) d.create({ intermediates: true });
  return d;
}

async function savePhoto(s: Sealed, body: RecordBody, receivedAt: string, keyId: string, sealOnly: boolean): Promise<ProtectedPhoto> {
  const dir = protectedDir();
  const file = new File(dir, `PixelProof_${s.photoId}.jpg`);
  if (file.exists) file.delete();
  file.create();
  file.write(s.bytes);
  let thumbUri: string | null = null;
  if (s.thumb) {
    try {
      const thumb = new File(dir, `thumb_${s.photoId}.jpg`);
      if (thumb.exists) thumb.delete();
      thumb.create();
      thumb.write(s.thumb);
      thumbUri = thumb.uri;
    } catch {
      // A missing thumbnail must not lose a protected photo.
    }
  }
  const photo: ProtectedPhoto = {
    photo_id: s.photoId,
    file_uri: file.uri,
    thumb_uri: thumbUri,
    width: s.width,
    height: s.height,
    received_at: receivedAt,
    status: 'active',
    image_sha256: s.sha256,
    phash: body.phash,
    signed_at: body.signed_at,
    signature: body.signature,
    key_id: keyId,
    wm_version: body.wm_version,
    sealed_without_mark: sealOnly ? 1 : 0,
  };
  await saveProtectedPhoto(photo);
  return photo;
}

export function buildProofFile(p: ProtectedPhoto, publicKeyB64: string): ProofFile {
  if (!p.signature || !p.signed_at || !p.key_id) throw new Error('this photo has no local seal to export');
  return {
    format: 'pixelproof-proof',
    version: 1,
    record: {
      photo_id: p.photo_id,
      image_sha256: p.image_sha256,
      phash_alg: p.phash ? 'dhash64' : null,
      phash: p.phash,
      width: p.width,
      height: p.height,
      wm_version: p.wm_version,
      signed_at: p.signed_at,
      key_id: p.key_id,
    },
    public_key: publicKeyB64,
    signature: p.signature,
  };
}

export function writeProofFile(proof: ProofFile): string {
  const f = new File(Paths.cache, `PixelProof_${proof.record.photo_id}.proof.json`);
  if (f.exists) f.delete();
  f.create();
  f.write(JSON.stringify(proof, null, 2));
  return f.uri;
}
