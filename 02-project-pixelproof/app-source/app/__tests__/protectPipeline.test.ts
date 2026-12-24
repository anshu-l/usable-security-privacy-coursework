// runProtect: retry and progress behaviour with the native edges mocked.
import { buildRecMessage, type RecordBody } from '@pixelproof/proto';

import { ApiError } from '@/api/client';
import { publicKeyFromSeed, signMessage, verifyMessage } from '@/crypto/ed25519';
import { fromHex, toBase64 } from '@/lib/bytes';
import { vector } from './helpers';

const mockSeed = fromHex(vector('crypto.json').seed_hex);
const KEY_ID = 'KEY_8F2K9Q1ZP3TA';

const mockProtect = jest.fn();
jest.mock('@pixelproof/wm-core', () => ({
  ...jest.requireActual('@pixelproof/wm-core'),
  protect: (...a: unknown[]) => mockProtect(...a),
  dhash64: () => 'a5f0c3d1e2b49687',
}));

jest.mock('@/image/skiaCodec', () => ({
  decodeWithInfo: async () => ({
    img: { width: 1600, height: 1200, data: new Uint8Array(4) },
    info: { orientation: 1, manuallyOriented: false, sourceWidth: 1600, sourceHeight: 1200 },
  }),
  skiaCodec: {
    encodeJpeg: async () => new Uint8Array([0xff, 0xd8, 1, 0xff, 0xd9]),
    resizeLongEdge: async (img: unknown) => img,
  },
}));

const mockPost = jest.fn();
jest.mock('@/api', () => {
  const { ApiError: E } = jest.requireActual('@/api/client');
  return {
    ApiError: E,
    api: { postRecord: (...a: unknown[]) => mockPost(...a), syncClock: async () => 0, getRecord: jest.fn() },
    client: { clockOffset: 0, serverNowS: () => 1_792_321_000 },
  };
});

let mockUnlocks = 0;
jest.mock('@/crypto/keys', () => ({
  withSigningKey: async (_r: string, fn: (s: { publicKeyB64: string; sign: (m: string) => string }) => unknown) => {
    mockUnlocks++;
    const { signMessage: sign } = jest.requireActual('@/crypto/ed25519');
    return fn({ publicKeyB64: '', sign: (m: string) => sign(mockSeed, m) });
  },
}));

const mockSaved: unknown[] = [];
jest.mock('@/db/local', () => ({ saveProtectedPhoto: async (p: unknown) => void mockSaved.push(p) }));
jest.mock('@/state/account', () => ({ account: { get: () => ({ keyId: 'KEY_8F2K9Q1ZP3TA', creatorCode: 'KM7F2A' }) } }));
jest.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;
    exists = false;
    constructor(_d: unknown, name: string) {
      this.uri = `file:///docs/protected/${name}`;
    }
    create() {}
    delete() {}
    write() {}
  }
  class FakeDir {
    exists = true;
    create() {}
  }
  return { File: FakeFile, Directory: FakeDir, Paths: { document: 'file:///docs', cache: 'file:///cache' } };
});

import { runProtect, type UiStage } from '@/protect/pipeline';

const PUB = toBase64(publicKeyFromSeed(mockSeed));
const okProtect = (_img: unknown, _id: string, _codec: unknown, o: { onProgress: (s: string, r: number) => void }) => {
  o.onProgress('embed', 1);
  o.onProgress('verify-whatsapp', 1);
  o.onProgress('done', 1); // wm-core says 'done' before seal/send
  return Promise.resolve({ ok: true, bytes: new Uint8Array([0xff, 0xd8, 9, 0xff, 0xd9]), width: 1600, height: 1200, rung: 0, rounds: 1, psnrDb: 45 });
};
const newImg = () => ({ width: 1600, height: 1200, data: new Uint8Array(1600 * 1200 * 4) });
const net = () => new ApiError(0, 'network_error', 'network request failed');

beforeEach(() => {
  mockProtect.mockReset().mockImplementation(okProtect);
  mockPost.mockReset();
  mockUnlocks = 0;
  mockSaved.length = 0;
});

describe('runProtect', () => {
  test('the record body is signed over the canonical message and verifies', async () => {
    mockPost.mockResolvedValue({ photo_id: 'x', received_at: '2026-10-18T10:42:08Z' });
    const out = await runProtect(newImg(), { sealOnly: false, unlockReason: 'r', onStage: () => undefined });
    expect(out.kind).toBe('ok');
    const body = mockPost.mock.calls[0][1] as RecordBody;
    const msg = buildRecMessage({ ...body, key_id: KEY_ID });
    expect(verifyMessage(msg, body.signature, PUB)).toBe(true);
    expect(signMessage(mockSeed, msg)).toBe(body.signature);
    expect(mockUnlocks).toBe(1);
  });

  test("progress never shows wm-core's early 'done' before sealing and sending", async () => {
    mockPost.mockResolvedValue({ photo_id: 'x', received_at: '2026-10-18T10:42:08Z' });
    const stages: UiStage[] = [];
    await runProtect(newImg(), { sealOnly: false, unlockReason: 'r', onStage: (s) => stages.push(s) });
    expect(stages.indexOf('done')).toBe(stages.length - 1);
    expect(stages.slice(-3)).toEqual(['seal', 'send', 'done']);
  });

  test('a retry after a lost response resends the SAME body (idempotent on the server), without re-embedding', async () => {
    const img = newImg();
    mockPost.mockRejectedValueOnce(net());
    await expect(runProtect(img, { sealOnly: false, unlockReason: 'r', onStage: () => undefined })).rejects.toBeInstanceOf(ApiError);
    mockPost.mockResolvedValueOnce({ photo_id: 'x', received_at: '2026-10-18T10:42:08Z' });
    const out = await runProtect(img, { sealOnly: false, unlockReason: 'r', onStage: () => undefined });
    expect(out.kind).toBe('ok');
    expect(mockProtect).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(mockPost.mock.calls[1][1])).toBe(JSON.stringify(mockPost.mock.calls[0][1]));
  });

  test('a retried body whose signed_at left the server window is re-signed once, same Photo ID', async () => {
    const img = newImg();
    mockPost.mockRejectedValueOnce(net());
    await expect(runProtect(img, { sealOnly: false, unlockReason: 'r', onStage: () => undefined })).rejects.toBeInstanceOf(ApiError);
    mockPost
      .mockRejectedValueOnce(new ApiError(422, 'validation_error', 'signed_at: more than 10 minutes from server time'))
      .mockResolvedValueOnce({ photo_id: 'x', received_at: '2026-10-18T10:52:08Z' });
    const out = await runProtect(img, { sealOnly: false, unlockReason: 'r', onStage: () => undefined });
    expect(out.kind).toBe('ok');
    const [first, , third] = mockPost.mock.calls.map((c) => c[1] as RecordBody);
    expect(third.photo_id).toBe(first.photo_id);
    expect(mockProtect).toHaveBeenCalledTimes(1);
  });

  test('a fresh body rejected for signed_at is re-signed exactly once with the same Photo ID', async () => {
    mockPost
      .mockRejectedValueOnce(new ApiError(422, 'validation_error', 'signed_at: more than 10 minutes from server time'))
      .mockRejectedValueOnce(new ApiError(422, 'validation_error', 'signed_at: more than 10 minutes from server time'));
    await expect(runProtect(newImg(), { sealOnly: false, unlockReason: 'r', onStage: () => undefined })).rejects.toMatchObject({ code: 'validation_error' });
    expect(mockPost).toHaveBeenCalledTimes(2);
    const [a, b] = mockPost.mock.calls.map((c) => c[1] as RecordBody);
    expect(b.photo_id).toBe(a.photo_id);
    expect(mockProtect).toHaveBeenCalledTimes(1);
  });

  test('a fresh validation_error (not a stale retry) is not retried', async () => {
    mockPost.mockRejectedValue(new ApiError(422, 'validation_error', 'bad'));
    await expect(runProtect(newImg(), { sealOnly: false, unlockReason: 'r', onStage: () => undefined })).rejects.toMatchObject({
      code: 'validation_error',
    });
    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  test('photo_exists re-draws the ID and re-embeds, and gives up after 3 tries (loop terminates)', async () => {
    mockPost.mockRejectedValue(new ApiError(409, 'photo_exists', 'dup'));
    await expect(runProtect(newImg(), { sealOnly: false, unlockReason: 'r', onStage: () => undefined })).rejects.toMatchObject({
      code: 'photo_exists',
    });
    expect(mockPost).toHaveBeenCalledTimes(3);
    const ids = new Set(mockPost.mock.calls.map((c) => (c[1] as RecordBody).photo_id));
    expect(ids.size).toBe(3);
    expect(mockUnlocks).toBe(1);
  });

  test('choosing "Seal without hidden mark" after a failure starts a new copy', async () => {
    const img = newImg();
    mockPost.mockRejectedValueOnce(net()).mockResolvedValue({ photo_id: 'x', received_at: '2026-10-18T10:42:08Z' });
    await expect(runProtect(img, { sealOnly: false, unlockReason: 'r', onStage: () => undefined })).rejects.toBeInstanceOf(ApiError);
    await runProtect(img, { sealOnly: true, unlockReason: 'r', onStage: () => undefined });
    expect((mockPost.mock.calls[1][1] as RecordBody).photo_id).not.toBe((mockPost.mock.calls[0][1] as RecordBody).photo_id);
  });

  test('too-small photo is "hard to protect" before any unlock', async () => {
    const out = await runProtect({ width: 400, height: 300, data: new Uint8Array(4) }, { sealOnly: false, unlockReason: 'r', onStage: () => undefined });
    expect(out).toEqual({ kind: 'hard', reason: 'too-small' });
    expect(mockUnlocks).toBe(0);
  });
});
