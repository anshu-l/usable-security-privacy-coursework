// Account actions. Each signed action unlocks the key exactly once (PRD 7).
import { Directory, Paths } from 'expo-file-system';
import { buildRegMessage, type DisplayMode, type OtpPurpose } from '@pixelproof/proto';

import { api, ApiError } from '@/api';
import { copy } from '@/copy';
import { sha256HexSync } from '@/crypto/hash';
import { createSigningKey, deleteAllKeys, KeyUnavailableError, replaceSigningKey, withSigningKey, type Signer } from '@/crypto/keys';
import { mergeRestoredPhoto, setPhotoStatus, wipeLocalData } from '@/db/local';
import { emailHint } from '@/lib/email';
import { account, loadAccount, saveAccount } from '@/state/account';
import { UnsupportedImageError } from '@/image/skiaCodec';

const reqSigner = (keyId: string, s: Signer) => ({ keyId, sign: (m: string) => s.sign(m) });

/**
 * Server answers that mean "this phone's key is no longer usable":
 *  * key_revoked (403): the key was replaced or the account deleted. Profile
 *    switches to its "Replaced" state.
 *  * unknown_key (401): the directory has never heard of the key id (e.g. the
 *    registry was reset). Same recovery path as a missing key.
 * Everything else passes through unchanged.
 */
export async function translateKeyError(e: unknown): Promise<unknown> {
  if (e instanceof ApiError && e.code === 'key_revoked') {
    await saveAccount({ keyStatus: 'revoked' }).catch(() => undefined);
    return e;
  }
  if (e instanceof ApiError && e.code === 'unknown_key') return new KeyUnavailableError('missing');
  return e;
}

async function guarded<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw await translateKeyError(e);
  }
}

function requireKeyId(): string {
  const k = account.get().keyId;
  if (!k) throw new KeyUnavailableError('missing');
  return k;
}

/** Screen 1.4: create the key and register it (or replace it on recovery). */
export async function registerWithToken(token: string, purpose: OtpPurpose, email: string | null) {
  // CONTRACTS 2.1: SHA-256 of the token string's ASCII bytes.
  const tokenHash = sha256HexSync(token);
  const { result, mode } = await createSigningKey(copy.setup.unlockReason, async (signer) => {
    const pop = signer.sign(buildRegMessage(tokenHash, signer.publicKeyB64));
    if (purpose === 'register') {
      const r = await api.createCreator(token, {
        alg: 'ed25519',
        public_key: signer.publicKeyB64,
        pop_signature: pop,
        display_mode: 'hidden',
        display_name: null,
      });
      return { keyId: r.key_id, creatorCode: r.creator_code, publicKey: signer.publicKeyB64 };
    }
    const r = await api.replaceKeyWithToken(token, { alg: 'ed25519', public_key: signer.publicKeyB64, pop_signature: pop });
    return { keyId: r.key_id, creatorCode: r.creator_code, publicKey: signer.publicKeyB64 };
  });
  await saveAccount({
    keyId: result.keyId,
    creatorCode: result.creatorCode,
    publicKey: result.publicKey,
    keyStatus: 'active',
    emailHint: email ? emailHint(email) : null,
    ...(purpose === 'register' && { displayMode: 'hidden' as DisplayMode, displayName: null }),
  });
  return { ...result, mode };
}

export async function updateDisplay(displayMode: DisplayMode, displayName: string | null) {
  const keyId = requireKeyId();
  const name = displayMode === 'named' ? (displayName ?? '').normalize('NFC').trim() : null;
  await guarded(() =>
    withSigningKey(copy.name.unlockReason, (s) => api.patchMe(reqSigner(keyId, s), { display_mode: displayMode, display_name: name })),
  );
  await saveAccount({ displayMode, displayName: name });
}

export async function refreshProfile() {
  const keyId = requireKeyId();
  const me = await guarded(() => withSigningKey(copy.profile.refreshReason, (s) => api.getMe(reqSigner(keyId, s))));
  await saveAccount({
    displayMode: me.display_mode,
    displayName: me.display_name,
    creatorCode: me.creator_code,
    emailHint: me.email_hint,
    keyStatus: me.key.status,
  });
  return me;
}

/**
 * Voluntary replacement from Profile, signed by the old key. CONTRACTS 2.1b:
 * the new key's proof of possession is PXP1-REG over sha256(X-PX-Nonce).
 */
export async function replaceKey() {
  const keyId = requireKeyId();
  const r = await guarded(() => replaceSigningKey(copy.profile.replaceKeyReason, async (oldSigner, newSigner) => {
    const res = await api.replaceKeySigned(reqSigner(keyId, oldSigner), (nonce) => ({
      alg: 'ed25519',
      public_key: newSigner.publicKeyB64,
      pop_signature: newSigner.sign(buildRegMessage(sha256HexSync(nonce), newSigner.publicKeyB64)),
    }));
    return { ...res, publicKey: newSigner.publicKeyB64 };
  }));
  await saveAccount({ keyId: r.key_id, creatorCode: r.creator_code, publicKey: r.publicKey, keyStatus: 'active' });
}

export async function unpublish(photoId: string) {
  const keyId = requireKeyId();
  await guarded(() =>
    withSigningKey(copy.profile.unpublishReason, async (s) => {
      try {
        await api.unpublishRecord(reqSigner(keyId, s), photoId);
      } catch (e) {
        // Already unpublished (or never ours): the outcome the user wanted.
        if (!(e instanceof ApiError && e.code === 'not_found')) throw e;
      }
    }),
  );
  await setPhotoStatus(photoId, 'unpublished');
}

/** "Restore my list" after recovery: one unlock for every page. */
export async function restoreList(): Promise<number> {
  const keyId = requireKeyId();
  return guarded(() => withSigningKey(copy.profile.restoreReason, async (s) => {
    let cursor: string | undefined;
    let n = 0;
    for (let page = 0; page < 100; page++) {
      const res = await api.listRecords(reqSigner(keyId, s), cursor);
      for (const it of res.items) {
        await mergeRestoredPhoto({
          photo_id: it.photo_id,
          file_uri: null,
          thumb_uri: null,
          width: it.width,
          height: it.height,
          received_at: it.received_at,
          status: it.status === 'unpublished' ? 'unpublished' : 'restored',
          image_sha256: it.image_sha256,
          phash: null,
          signed_at: null,
          signature: null,
          key_id: null,
          wm_version: 1,
          sealed_without_mark: 0,
        });
        n++;
      }
      if (!res.next_cursor) break;
      cursor = res.next_cursor;
    }
    return n;
  }));
}

export async function deleteAccount() {
  const keyId = requireKeyId();
  await guarded(() => withSigningKey(copy.profile.deleteReason, (s) => api.deleteMe(reqSigner(keyId, s))));
  await deleteAllKeys();
  await wipeLocalData();
  try {
    const d = new Directory(Paths.document, 'protected');
    if (d.exists) d.delete();
  } catch {
    // Files are app-private and go with uninstall anyway.
  }
  await loadAccount();
}

/** One place that turns any thrown error into calm copy. */
export function messageFor(e: unknown): string {
  if (e instanceof UnsupportedImageError) return copy.errors.unsupportedImage;
  if (e instanceof KeyUnavailableError) return copy.sheets.keyUnavailable[e.reason];
  if (e instanceof ApiError) {
    if (e.isNetwork) return copy.errors.network;
    const known = (copy.errors as Record<string, string>)[e.code];
    return known ?? copy.errors.generic;
  }
  return copy.errors.generic;
}
