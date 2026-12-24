// Generates spec/vectors/crypto.json and spec/vectors/canonical.json using
// node:crypto (Ed25519 is deterministic, so noble and Python cryptography must
// produce identical signatures). Run: npm run gen-vectors (in packages/proto).
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildRecMessage, buildRegMessage, buildReqMessage, canonicalQuery, EMPTY_SHA256 } from '../src/canonical';

const out = resolve(__dirname, '../../../spec/vectors');
const SEED_HEX = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60'; // RFC 8032 test 1

const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(SEED_HEX, 'hex')]);
const priv = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
const pubDer = createPublicKey(priv).export({ format: 'der', type: 'spki' }) as Buffer;
const pub = pubDer.subarray(pubDer.length - 32);
const pubB64 = pub.toString('base64');
const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const sig = (m: string) => sign(null, Buffer.from(m, 'utf8'), priv).toString('base64');

const token = 'a3f1c2d4e5b60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const reg = buildRegMessage(sha256(token), pubB64);

const body = JSON.stringify({ display_mode: 'named', display_name: 'Kabir Mehta' });
const reqPatch = buildReqMessage({
  method: 'patch', path: '/v1/creators/me', timestamp: '1792321327',
  nonce: 'AAECAwQFBgcICQoLDA0ODw', bodySha256Hex: sha256(body),
});
const reqList = buildReqMessage({
  method: 'GET', path: '/v1/records', query: 'limit=20&cursor=abc%20d',
  timestamp: '1792321327', nonce: 'EBESExQVFhcYGRobHB0eHw', bodySha256Hex: EMPTY_SHA256,
});

const rec = {
  photo_id: '9f3a1c20b7d84e55',
  image_sha256: sha256('example protected file bytes'),
  phash_alg: 'dhash64', phash: 'a5f0c3d1e2b49687',
  width: 1600, height: 1200, wm_version: 1,
  signed_at: '2026-10-18T10:42:07Z', key_id: 'KEY_8F2K9Q1ZP3TA',
};
const recMsg = buildRecMessage(rec);
const recNoPhash = { ...rec, photo_id: '0123456789abcdef', phash_alg: null, phash: null };
const recNoPhashMsg = buildRecMessage(recNoPhash);

writeFileSync(resolve(out, 'crypto.json'), JSON.stringify({
  description: 'Ed25519 (RFC 8032) vectors over the PixelProof canonical messages.',
  seed_hex: SEED_HEX,
  public_key_b64: pubB64,
  public_key_hex: pub.toString('hex'),
  cases: [
    { name: 'reg', message: reg, signature_b64: sig(reg) },
    { name: 'req_patch_me', message: reqPatch, signature_b64: sig(reqPatch), body },
    { name: 'req_list_records', message: reqList, signature_b64: sig(reqList) },
    { name: 'rec', message: recMsg, signature_b64: sig(recMsg) },
    { name: 'rec_no_phash', message: recNoPhashMsg, signature_b64: sig(recNoPhashMsg) },
  ],
}, null, 2) + '\n');

writeFileSync(resolve(out, 'canonical.json'), JSON.stringify({
  description: 'Inputs and expected canonical strings (spec/CONTRACTS.md section 2).',
  reg: { token, token_sha256: sha256(token), public_key_b64: pubB64, expected: reg },
  req: [
    { method: 'patch', path: '/v1/creators/me', query: '', timestamp: '1792321327', nonce: 'AAECAwQFBgcICQoLDA0ODw', body, expected: reqPatch },
    { method: 'GET', path: '/v1/records', query: 'limit=20&cursor=abc%20d', timestamp: '1792321327', nonce: 'EBESExQVFhcYGRobHB0eHw', body: '', expected: reqList },
  ],
  query: [
    { input: '', expected: '' },
    { input: 'b=2&a=1', expected: canonicalQuery('b=2&a=1') },
    { input: 'cursor=abc%20d&limit=20', expected: canonicalQuery('cursor=abc%20d&limit=20') },
    { input: 'x=a+b&x=%21', expected: canonicalQuery('x=a+b&x=%21') },
    { input: "q=%27%28%29*~", expected: canonicalQuery("q=%27%28%29*~") },
  ],
  rec: [
    { fields: rec, expected: recMsg },
    { fields: recNoPhash, expected: recNoPhashMsg },
  ],
  empty_sha256: EMPTY_SHA256,
}, null, 2) + '\n');

console.log('wrote', out);
