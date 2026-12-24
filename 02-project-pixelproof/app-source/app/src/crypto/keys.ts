// Signing-key custody (PRD 7). The seed is read once per user action, used for
// every signature of that action, then zero-filled. Nothing keeps it in app
// state, and going to the background wipes it immediately.
import { AppState } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';

import { publicKeyFromSeed, signMessage } from '@/crypto/ed25519';
import { randomBytes } from '@/crypto/hash';
import { fromHex, toBase64, toHex, wipe } from '@/lib/bytes';

/** keystore-auth: Keystore key needs biometrics. app-lock: fallback gate in app logic (PIN allowed). */
export type KeyMode = 'keystore-auth' | 'app-lock';
export type KeyUnavailableReason = 'cancelled' | 'missing' | 'no_screen_lock' | 'backgrounded' | 'failed';

export class KeyUnavailableError extends Error {
  constructor(public reason: KeyUnavailableReason, message?: string) {
    super(message ?? `signing key unavailable: ${reason}`);
    this.name = 'KeyUnavailableError';
  }
}

export interface Signer {
  publicKeyB64: string;
  /** Signs the UTF-8 bytes of a canonical message; returns base64. */
  sign(message: string): string;
}

// Secure-store layout. Auth-required entries live under their own alias,
// because expo-secure-store cannot mix auth and non-auth items in one alias.
const AUTH_SERVICE = 'pxp_key_auth';
const PLAIN_SERVICE = 'pxp_key_plain';
const META_MODE = 'pxp_key_mode';
const META_SLOT = 'pxp_key_slot';
type Slot = 'a' | 'b';
const seedName = (slot: Slot) => `pxp_seed_${slot}`;

export interface LockState {
  hasScreenLock: boolean;
  biometricStrong: boolean;
  level: LocalAuthentication.SecurityLevel;
}

/** Precheck: never create an unprotected key (PRD 7). */
export async function getLockState(): Promise<LockState> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  return {
    level,
    hasScreenLock: level !== LocalAuthentication.SecurityLevel.NONE,
    biometricStrong: level === LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG,
  };
}

export async function getKeyMode(): Promise<KeyMode | null> {
  const m = await SecureStore.getItemAsync(META_MODE);
  return m === 'keystore-auth' || m === 'app-lock' ? m : null;
}

async function getActiveSlot(): Promise<Slot> {
  return (await SecureStore.getItemAsync(META_SLOT)) === 'b' ? 'b' : 'a';
}

export async function hasSigningKey(): Promise<boolean> {
  return (await getKeyMode()) !== null;
}

// --- one key operation at a time --------------------------------------------
// Android allows one auth prompt at a time (SecureStore's AuthenticationHelper
// throws "Authentication is already in progress"; LocalAuthentication returns
// app_cancel), and two creations must never race on the same slot. Every
// exported key operation runs through this queue. Never call one from inside
// another's callback: it would wait for itself.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(op: () => Promise<T>): Promise<T> {
  const run = queue.then(op, op);
  queue = run.catch(() => undefined);
  return run;
}

// --- live seed tracking: wipe on background --------------------------------

const liveSeeds = new Set<Uint8Array>();
let appStateHooked = false;
function hookAppState() {
  if (appStateHooked) return;
  appStateHooked = true;
  AppState.addEventListener('change', (s) => {
    if (s === 'background') {
      liveSeeds.forEach((seed) => wipe(seed));
      liveSeeds.clear();
    }
  });
}

function makeSigner(seed: Uint8Array): Signer {
  const publicKeyB64 = toBase64(publicKeyFromSeed(seed));
  return {
    publicKeyB64,
    sign(message: string) {
      if (!liveSeeds.has(seed)) throw new KeyUnavailableError('backgrounded');
      return signMessage(seed, message);
    },
  };
}

async function withLiveSeed<T>(seed: Uint8Array, fn: (signer: Signer) => Promise<T>): Promise<T> {
  hookAppState();
  liveSeeds.add(seed);
  try {
    return await fn(makeSigner(seed));
  } finally {
    liveSeeds.delete(seed);
    wipe(seed);
  }
}

function isCancel(e: unknown): boolean {
  const msg = e instanceof Error ? e.message.toLowerCase() : '';
  // SecureStore maps BiometricPrompt.ERROR_CANCELED (5, e.g. screen off or app
  // switched) to "Unknown error (code: 5)" plus a localized string.
  return msg.includes('cancel') || msg.includes('user_cancel') || msg.includes('authentication failed') || /code: 5\b/.test(msg);
}

/**
 * True only when this phone cannot hold an auth-bound Keystore key at all
 * (messages from expo-secure-store AuthenticationHelper.assertBiometricsSupport
 * and its keystore/encrypt exceptions). Lockout, timeout, "already in
 * progress" or "not in the foreground" are transient and must not silently
 * downgrade the key to the weaker app lock.
 */
function keystoreCannotBindAuth(e: unknown): boolean {
  const msg = e instanceof Error ? e.message.toLowerCase() : '';
  return [
    'no hardware available',
    'no biometrics are currently enrolled',
    'an update is required',
    'biometric authentication is unsupported',
    'status is unknown',
    'requires android api 23',
    'error occurred when accessing the keystore',
    'could not encrypt the value',
  ].some((m) => msg.includes(m));
}

async function appLockPrompt(reason: string): Promise<void> {
  const r = await LocalAuthentication.authenticateAsync({
    promptMessage: reason,
    disableDeviceFallback: false,
    cancelLabel: 'Not now',
  });
  if (!r.success) throw new KeyUnavailableError(r.error === 'user_cancel' || r.error === 'system_cancel' ? 'cancelled' : 'failed');
}

async function readSeed(mode: KeyMode, slot: Slot, reason: string): Promise<Uint8Array> {
  let hex: string | null;
  try {
    if (mode === 'keystore-auth') {
      hex = await SecureStore.getItemAsync(seedName(slot), {
        keychainService: AUTH_SERVICE,
        requireAuthentication: true,
        authenticationPrompt: reason,
      });
    } else {
      await appLockPrompt(reason);
      hex = await SecureStore.getItemAsync(seedName(slot), { keychainService: PLAIN_SERVICE });
    }
  } catch (e) {
    if (e instanceof KeyUnavailableError) throw e;
    throw new KeyUnavailableError(isCancel(e) ? 'cancelled' : 'failed');
  }
  if (!hex) throw new KeyUnavailableError('missing');
  return fromHex(hex);
}

async function writeSeed(mode: KeyMode, slot: Slot, seed: Uint8Array, reason: string): Promise<void> {
  if (mode === 'keystore-auth') {
    await SecureStore.setItemAsync(seedName(slot), toHex(seed), {
      keychainService: AUTH_SERVICE,
      requireAuthentication: true,
      authenticationPrompt: reason,
    });
  } else {
    await SecureStore.setItemAsync(seedName(slot), toHex(seed), { keychainService: PLAIN_SERVICE });
  }
}

async function deleteSeed(mode: KeyMode, slot: Slot): Promise<void> {
  const keychainService = mode === 'keystore-auth' ? AUTH_SERVICE : PLAIN_SERVICE;
  await SecureStore.deleteItemAsync(seedName(slot), { keychainService }).catch(() => undefined);
}

/**
 * One prompt per user action: unlock once, sign everything the action needs
 * (record + request headers) inside `fn`, then the seed is zero-filled.
 */
export function withSigningKey<T>(reason: string, fn: (signer: Signer) => Promise<T>): Promise<T> {
  return exclusive(async () => {
    const mode = await getKeyMode();
    if (!mode) throw new KeyUnavailableError('missing');
    const seed = await readSeed(mode, await getActiveSlot(), reason);
    return withLiveSeed(seed, fn);
  });
}

/**
 * Generates a fresh key, stores it (this is the one prompt on a biometric
 * phone), and runs `fn` with it, e.g. to register the public key. If `fn`
 * throws, the new key is deleted again so a retry starts clean.
 *
 * The new seed goes to the slot that is NOT active. Writing it over the active
 * slot would destroy a key the server already holds whenever this runs twice
 * (double tap, onboarding retried after a lost response): the second run
 * overwrote the seed, its `fn` failed on the used token, and the cleanup then
 * deleted the slot, leaving a registered account with no key.
 */
export function createSigningKey<T>(reason: string, fn: (signer: Signer) => Promise<T>): Promise<{ result: T; mode: KeyMode }> {
  return exclusive(async () => {
    const lock = await getLockState();
    if (!lock.hasScreenLock) throw new KeyUnavailableError('no_screen_lock');
    const prevMode = await getKeyMode();
    const prevSlot = prevMode ? await getActiveSlot() : null;
    const slot: Slot = prevSlot === 'a' ? 'b' : 'a';
    const seed = randomBytes(32);
    let mode: KeyMode = lock.biometricStrong ? 'keystore-auth' : 'app-lock';
    try {
      if (mode === 'app-lock') await appLockPrompt(reason);
      await writeSeed(mode, slot, seed, reason);
    } catch (e) {
      if (mode === 'keystore-auth' && !(e instanceof KeyUnavailableError) && keystoreCannotBindAuth(e)) {
        // Keystore cannot hold an auth-bound key here: fall back to the app
        // lock, which still needs the user once (PRD 7: never an unprotected key).
        mode = 'app-lock';
        try {
          await appLockPrompt(reason);
          await writeSeed(mode, slot, seed, reason);
        } catch (e2) {
          wipe(seed);
          throw e2 instanceof KeyUnavailableError ? e2 : new KeyUnavailableError('failed');
        }
      } else {
        wipe(seed);
        if (e instanceof KeyUnavailableError) throw e;
        throw new KeyUnavailableError(isCancel(e) ? 'cancelled' : 'failed');
      }
    }
    try {
      const result = await withLiveSeed(seed, fn);
      await SecureStore.setItemAsync(META_MODE, mode);
      await SecureStore.setItemAsync(META_SLOT, slot);
      if (prevMode && prevSlot) await deleteSeed(prevMode, prevSlot);
      return { result, mode };
    } catch (e) {
      await deleteSeed(mode, slot);
      throw e;
    }
  });
}

/**
 * Voluntary key replacement: the old key signs the request, the new key signs
 * its proof of possession. Two prompts on a biometric phone (read old, store
 * new), because Android asks for auth on every Keystore write. The new seed
 * goes to the spare slot and becomes active only after the server accepts it.
 */
export function replaceSigningKey<T>(
  reason: string,
  fn: (oldSigner: Signer, newSigner: Signer) => Promise<T>,
): Promise<T> {
  return exclusive(() => replaceSigningKeyNow(reason, fn));
}

async function replaceSigningKeyNow<T>(
  reason: string,
  fn: (oldSigner: Signer, newSigner: Signer) => Promise<T>,
): Promise<T> {
  const mode = await getKeyMode();
  if (!mode) throw new KeyUnavailableError('missing');
  const oldSlot = await getActiveSlot();
  const newSlot: Slot = oldSlot === 'a' ? 'b' : 'a';
  const oldSeed = await readSeed(mode, oldSlot, reason);
  const newSeed = randomBytes(32);
  try {
    await writeSeed(mode, newSlot, newSeed, reason);
  } catch (e) {
    wipe(oldSeed);
    wipe(newSeed);
    throw new KeyUnavailableError(isCancel(e) ? 'cancelled' : 'failed');
  }
  try {
    const result = await withLiveSeed(oldSeed, (oldSigner) => withLiveSeed(newSeed, (newSigner) => fn(oldSigner, newSigner)));
    await SecureStore.setItemAsync(META_SLOT, newSlot);
    await deleteSeed(mode, oldSlot);
    return result;
  } catch (e) {
    await deleteSeed(mode, newSlot);
    throw e;
  }
}

/** Account deletion or a fresh start: remove every key entry. */
export function deleteAllKeys(): Promise<void> {
  return exclusive(async () => {
    for (const mode of ['keystore-auth', 'app-lock'] as const) {
      await deleteSeed(mode, 'a');
      await deleteSeed(mode, 'b');
    }
    await SecureStore.deleteItemAsync(META_MODE).catch(() => undefined);
    await SecureStore.deleteItemAsync(META_SLOT).catch(() => undefined);
  });
}
