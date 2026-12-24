// Key-error handling in account actions (M-06, unknown_key).
import { ApiError } from '@/api/client';
import { KeyUnavailableError } from '@/crypto/keys';

const mockSave = jest.fn(async (_v: unknown) => undefined);
const mockGetMe = jest.fn();
jest.mock('@/api', () => {
  const { ApiError: E } = jest.requireActual('@/api/client');
  return { ApiError: E, api: { getMe: (...a: unknown[]) => mockGetMe(...a) } };
});
jest.mock('@/state/account', () => ({
  account: { get: () => ({ keyId: 'KEY_8F2K9Q1ZP3TA' }) },
  loadAccount: jest.fn(),
  saveAccount: (v: unknown) => mockSave(v),
}));
jest.mock('@/db/local', () => ({ mergeRestoredPhoto: jest.fn(), setPhotoStatus: jest.fn(), wipeLocalData: jest.fn() }));
jest.mock('@/crypto/keys', () => {
  const actual = jest.requireActual('@/crypto/keys');
  return {
    ...actual,
    withSigningKey: async (_r: string, fn: (s: { sign: (m: string) => string }) => unknown) => fn({ sign: () => 'sig' }),
  };
});
jest.mock('@/image/skiaCodec', () => ({ UnsupportedImageError: class extends Error {} }));
jest.mock('expo-file-system', () => ({ Directory: class {}, Paths: {} }));

import { messageFor, refreshProfile, translateKeyError } from '@/account/actions';
import { copy } from '@/copy';

beforeEach(() => {
  mockSave.mockClear();
  mockGetMe.mockReset();
});

test('403 key_revoked on refresh marks the key Replaced locally and keeps a calm message', async () => {
  mockGetMe.mockRejectedValue(new ApiError(403, 'key_revoked', 'revoked'));
  const err = await refreshProfile().catch((e) => e);
  expect(mockSave).toHaveBeenCalledWith({ keyStatus: 'revoked' });
  expect(messageFor(err)).toBe(copy.errors.key_revoked);
});

test('401 unknown_key becomes the "Signing key unavailable" recovery path', async () => {
  mockGetMe.mockRejectedValue(new ApiError(401, 'unknown_key', 'x'));
  const err = await refreshProfile().catch((e) => e);
  expect(err).toBeInstanceOf(KeyUnavailableError);
  expect(err.reason).toBe('missing');
});

test('other errors pass through untouched', async () => {
  const e = new ApiError(429, 'rate_limited', 'x');
  expect(await translateKeyError(e)).toBe(e);
  expect(mockSave).not.toHaveBeenCalled();
});
