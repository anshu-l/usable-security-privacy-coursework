// Key custody (PRD 7) against fakes that follow the installed native modules:
// expo-secure-store AuthenticationHelper.kt (one prompt at a time, auth on
// every read/write of a requireAuthentication item, null for an invalidated
// key) and expo-local-authentication (app_cancel for a second prompt).

type Item = { value: string; auth: boolean };
const mockStore = new Map<string, Item>();
let mockAuthInProgress = false;
let mockPrompts = 0;
let mockNextAuthError: string | null = null;
let mockLevel = 3;

const mockKeyOf = (key: string, o?: { keychainService?: string }) => `${o?.keychainService ?? 'default'}/${key}`;

async function mockPrompt() {
  if (mockAuthInProgress) throw new Error('Could not authenticate the user: Authentication is already in progress');
  mockAuthInProgress = true;
  mockPrompts++;
  try {
    await new Promise((r) => setTimeout(r, 5));
    if (mockNextAuthError) {
      const m = mockNextAuthError;
      mockNextAuthError = null;
      throw new Error(m);
    }
  } finally {
    mockAuthInProgress = false;
  }
}

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string, o?: { keychainService?: string; requireAuthentication?: boolean }) => {
    const it = mockStore.get(mockKeyOf(key, o));
    if (!it) return null;
    if (it.auth) await mockPrompt();
    return it.value;
  }),
  setItemAsync: jest.fn(async (key: string, value: string, o?: { keychainService?: string; requireAuthentication?: boolean }) => {
    if (o?.requireAuthentication) await mockPrompt();
    mockStore.set(mockKeyOf(key, o), { value, auth: !!o?.requireAuthentication });
  }),
  deleteItemAsync: jest.fn(async (key: string, o?: { keychainService?: string }) => {
    mockStore.delete(mockKeyOf(key, o));
  }),
}));

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: jest.fn(async () => mockLevel),
  authenticateAsync: jest.fn(async () => {
    try {
      await mockPrompt();
      return { success: true };
    } catch {
      return { success: false, error: 'app_cancel' };
    }
  }),
}));

const mockAppStateListeners: ((s: string) => void)[] = [];
jest.mock('react-native', () => ({
  AppState: { addEventListener: (_: string, fn: (s: string) => void) => mockAppStateListeners.push(fn) },
}));

import * as ExpoCrypto from 'expo-crypto';

import { randomBytes } from '@/crypto/hash';
import { createSigningKey, getKeyMode, KeyUnavailableError, withSigningKey, type Signer } from '@/crypto/keys';
import { verifyMessage } from '@/crypto/ed25519';

const activeSeedHex = () => {
  const slot = mockStore.get('default/pxp_key_slot')?.value === 'b' ? 'b' : 'a';
  const mode = mockStore.get('default/pxp_key_mode')?.value;
  const svc = mode === 'keystore-auth' ? 'pxp_key_auth' : 'pxp_key_plain';
  return mockStore.get(`${svc}/pxp_seed_${slot}`)?.value ?? null;
};

beforeEach(() => {
  mockStore.clear();
  mockAuthInProgress = false;
  mockPrompts = 0;
  mockNextAuthError = null;
  mockLevel = 3;
});

describe('randomness', () => {
  test('randomBytes uses getRandomValues, never getRandomBytes (Math.random in __DEV__ on bridgeless RN)', () => {
    const spy = jest.spyOn(Math, 'random');
    const values = jest.spyOn(ExpoCrypto, 'getRandomValues');
    const b = randomBytes(32);
    expect(b).toHaveLength(32);
    expect(values).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('createSigningKey', () => {
  test('one prompt on a biometric phone; the stored key signs', async () => {
    let pub = '';
    const { mode } = await createSigningKey('r', async (s) => {
      pub = s.publicKeyB64;
      return null;
    });
    expect(mode).toBe('keystore-auth');
    expect(mockPrompts).toBe(1);
    const sig = await withSigningKey('r', async (s) => s.sign('hello'));
    expect(verifyMessage('hello', sig, pub)).toBe(true);
  });

  test('a second creation that fails never destroys the key the server already accepted', async () => {
    let firstPub = '';
    await createSigningKey('r', async (s) => {
      firstPub = s.publicKeyB64;
    });
    const before = activeSeedHex();
    await expect(
      createSigningKey('r', async () => {
        throw new Error('invalid_token');
      }),
    ).rejects.toThrow('invalid_token');
    expect(activeSeedHex()).toBe(before);
    const sig = await withSigningKey('r', async (s) => s.sign('m'));
    expect(verifyMessage('m', sig, firstPub)).toBe(true);
  });

  test('double tap: two concurrent creations both prompt in turn, and the surviving key is the one registered', async () => {
    let registered = '';
    const tokenUsed = { v: false };
    const register = async (s: Signer) => {
      if (tokenUsed.v) throw new Error('invalid_token');
      tokenUsed.v = true;
      registered = s.publicKeyB64;
    };
    const [a, b] = await Promise.allSettled([createSigningKey('r', register), createSigningKey('r', register)]);
    expect(a.status).toBe('fulfilled');
    expect(b.status).toBe('rejected');
    const sig = await withSigningKey('r', async (s) => s.sign('m'));
    expect(verifyMessage('m', sig, registered)).toBe(true);
  });

  test('a successful re-creation (recovery) replaces the old slot and deletes it', async () => {
    await createSigningKey('r', async () => undefined);
    const old = activeSeedHex();
    let pub = '';
    await createSigningKey('r', async (s) => {
      pub = s.publicKeyB64;
    });
    expect(activeSeedHex()).not.toBe(old);
    expect([...mockStore.values()].filter((i) => i.value === old)).toHaveLength(0);
    const sig = await withSigningKey('r', async (s) => s.sign('m'));
    expect(verifyMessage('m', sig, pub)).toBe(true);
  });

  test.each([
    'Could not authenticate the user: Lockout. Too many attempts',
    'Could not authenticate the user: Authentication is already in progress',
    'Could not authenticate the user: Cannot display biometric prompt when the app is not in the foreground',
    'Could not authenticate the user: Timeout. Try again',
  ])('transient Keystore error "%s" does not downgrade to the app lock', async (msg) => {
    mockNextAuthError = msg;
    await expect(createSigningKey('r', async () => undefined)).rejects.toBeInstanceOf(KeyUnavailableError);
    expect(await getKeyMode()).toBeNull();
    expect(mockStore.size).toBe(0);
  });

  test('screen-off cancel (BiometricPrompt ERROR_CANCELED, localized text) is reported as cancelled', async () => {
    mockNextAuthError = 'Could not authenticate the user: Unknown error (code: 5). फ़िंगरप्रिंट कार्रवाई रद्द की गई';
    await expect(createSigningKey('r', async () => undefined)).rejects.toMatchObject({ reason: 'cancelled' });
  });

  test('no auth-bound key possible → app lock, still behind one successful prompt', async () => {
    mockNextAuthError = 'Could not authenticate the user: No biometrics are currently enrolled';
    const { mode } = await createSigningKey('r', async () => undefined);
    expect(mode).toBe('app-lock');
    // The failed Keystore attempt + the app-lock prompt that gated the write.
    expect(mockPrompts).toBe(2);
  });

  test('no screen lock: no key is created', async () => {
    mockLevel = 0;
    await expect(createSigningKey('r', async () => undefined)).rejects.toMatchObject({ reason: 'no_screen_lock' });
    expect(mockStore.size).toBe(0);
  });
});

describe('withSigningKey', () => {
  beforeEach(async () => {
    await createSigningKey('r', async () => undefined);
    mockPrompts = 0;
  });

  test('two signing actions at once are serialized: both succeed, one prompt each, never overlapping', async () => {
    const [a, b] = await Promise.all([withSigningKey('r', async (s) => s.sign('a')), withSigningKey('r', async (s) => s.sign('b'))]);
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(mockPrompts).toBe(2);
  });

  test('the seed is zero-filled after the action and a retained signer stops working', async () => {
    let kept: Signer | null = null;
    await withSigningKey('r', async (s) => {
      kept = s;
    });
    expect(() => kept!.sign('late')).toThrow(KeyUnavailableError);
  });

  test('going to the background wipes the seed mid-action', async () => {
    await expect(
      withSigningKey('r', async (s) => {
        s.sign('before');
        mockAppStateListeners.forEach((l) => l('background'));
        return s.sign('after');
      }),
    ).rejects.toMatchObject({ reason: 'backgrounded' });
  });

  test('an invalidated key (biometrics changed → getItemAsync resolves null) is "missing", which offers recovery', async () => {
    for (const k of [...mockStore.keys()]) if (k.startsWith('pxp_key_auth/')) mockStore.delete(k);
    await expect(withSigningKey('r', async () => undefined)).rejects.toMatchObject({ reason: 'missing' });
  });

  test('a failing action does not leave the queue stuck', async () => {
    await expect(
      withSigningKey('r', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    await expect(withSigningKey('r', async () => 'ok')).resolves.toBe('ok');
  });
});
