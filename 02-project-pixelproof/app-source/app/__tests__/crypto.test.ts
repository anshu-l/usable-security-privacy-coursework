import { buildRegMessage, buildRecMessage } from '@pixelproof/proto';

import { publicKeyFromSeed, signMessage, verifyMessage } from '@/crypto/ed25519';
import { sha256HexAsync, sha256HexSync } from '@/crypto/hash';
import { signRequest } from '@/crypto/requestSigning';
import { fromBase64, fromHex, toBase64, toBase64Url, toHex, utf8Bytes } from '@/lib/bytes';
import { vector } from './helpers';

const cryptoVec = vector('crypto.json');
const canonical = vector('canonical.json');
const seed = () => fromHex(cryptoVec.seed_hex);
interface VecCase {
  name: string;
  message: string;
  signature_b64: string;
}
const vectorCases: VecCase[] = cryptoVec.cases;
const caseNamed = (n: string) => cryptoVec.cases.find((c: { name: string }) => c.name === n);

describe('Ed25519 with the RFC 8032 vector seed', () => {
  test('public key matches', () => {
    expect(toBase64(publicKeyFromSeed(seed()))).toBe(cryptoVec.public_key_b64);
    expect(toHex(publicKeyFromSeed(seed()))).toBe(cryptoVec.public_key_hex);
  });

  test.each(vectorCases)('case $name: signature is deterministic and verifies', (c) => {
    expect(signMessage(seed(), c.message)).toBe(c.signature_b64);
    expect(verifyMessage(c.message, c.signature_b64, cryptoVec.public_key_b64)).toBe(true);
    expect(verifyMessage(c.message + 'x', c.signature_b64, cryptoVec.public_key_b64)).toBe(false);
  });

  test('REC messages built by proto sign to the vector signatures', () => {
    for (const r of canonical.rec) {
      const msg = buildRecMessage(r.fields);
      expect(msg).toBe(r.expected);
      const v = cryptoVec.cases.find((c: { message: string }) => c.message === msg);
      if (v) expect(signMessage(seed(), msg)).toBe(v.signature_b64);
    }
    expect(signMessage(seed(), caseNamed('rec').message)).toBe(caseNamed('rec').signature_b64);
    expect(signMessage(seed(), caseNamed('rec_no_phash').message)).toBe(caseNamed('rec_no_phash').signature_b64);
  });

  test('registration PoP: token hash and REG signature', () => {
    expect(sha256HexSync(canonical.reg.token)).toBe(canonical.reg.token_sha256);
    const msg = buildRegMessage(sha256HexSync(canonical.reg.token), toBase64(publicKeyFromSeed(seed())));
    expect(msg).toBe(caseNamed('reg').message);
    expect(signMessage(seed(), msg)).toBe(caseNamed('reg').signature_b64);
  });

  test('verify never throws on garbage', () => {
    expect(verifyMessage('m', 'not base64!', cryptoVec.public_key_b64)).toBe(false);
    expect(verifyMessage('m', toBase64(new Uint8Array(64)), 'AAAA')).toBe(false);
  });
});

describe('request signing (CONTRACTS 2.2)', () => {
  const pairs: [number, string][] = [
    [0, 'req_patch_me'],
    [1, 'req_list_records'],
  ];
  test.each(pairs)('canonical req[%i] produces the %s vector signature', (i, name) => {
    const r = canonical.req[i];
    const v = caseNamed(name);
    const { headers, message } = signRequest({
      method: r.method,
      path: r.path,
      query: r.query,
      body: r.body,
      keyId: 'KEY_8F2K9Q1ZP3TA',
      timestamp: Number(r.timestamp),
      nonce: r.nonce,
      sign: (m) => signMessage(seed(), m),
    });
    expect(message).toBe(v.message);
    expect(headers['X-PX-Signature']).toBe(v.signature_b64);
    expect(headers['X-PX-Timestamp']).toBe(r.timestamp);
    expect(headers['X-PX-Nonce']).toBe(r.nonce);
    expect(headers['X-PX-Key-Id']).toBe('KEY_8F2K9Q1ZP3TA');
  });

  test('object query is canonicalised the same way', () => {
    const { message } = signRequest({
      method: 'GET',
      path: '/v1/records',
      query: { limit: '20', cursor: 'abc d' },
      keyId: 'KEY_8F2K9Q1ZP3TA',
      timestamp: 1792321327,
      nonce: 'EBESExQVFhcYGRobHB0eHw',
      sign: (m) => signMessage(seed(), m),
    });
    expect(message).toBe(caseNamed('req_list_records').message);
  });
});

describe('encodings', () => {
  test('base64 round trip and nonce form', () => {
    for (let n = 0; n < 40; n++) {
      const b = new Uint8Array(n).map((_, i) => (i * 37 + n) & 255);
      expect(fromBase64(toBase64(b))).toEqual(b);
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect(fromBase64(toBase64Url(b))).toEqual(b);
    }
    const nonce = toBase64Url(new Uint8Array([...Array(16).keys()]));
    expect(nonce).toBe('AAECAwQFBgcICQoLDA0ODw');
    expect(nonce).toHaveLength(22);
  });

  test('sha256 async (expo-crypto) equals sync (noble)', async () => {
    const data = utf8Bytes('PixelProof');
    expect(await sha256HexAsync(data)).toBe(sha256HexSync(data));
  });
});
