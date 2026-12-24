import { strict as assert } from 'node:assert';
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { buildRecMessage, buildRegMessage, buildReqMessage, canonicalQuery, formatSignedAt, isValidPhotoId } from '../src/canonical';

const vec = (n: string) => JSON.parse(readFileSync(resolve(__dirname, '../../../spec/vectors', n), 'utf8'));

test('canonical builders match vectors', () => {
  const c = vec('canonical.json');
  assert.equal(buildRegMessage(c.reg.token_sha256, c.reg.public_key_b64), c.reg.expected);
  for (const r of c.req) {
    const { createHash } = require('node:crypto');
    const bodySha = createHash('sha256').update(r.body).digest('hex');
    assert.equal(buildReqMessage({ ...r, bodySha256Hex: bodySha }), r.expected);
  }
  for (const q of c.query) assert.equal(canonicalQuery(q.input), q.expected);
  for (const r of c.rec) assert.equal(buildRecMessage(r.fields), r.expected);
});

test('signatures verify with the vector public key', () => {
  const c = vec('crypto.json');
  const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(c.public_key_hex, 'hex')]);
  const key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
  for (const k of c.cases) {
    assert.ok(verify(null, Buffer.from(k.message, 'utf8'), key, Buffer.from(k.signature_b64, 'base64')), k.name);
  }
});

test('query canonicalisation sorts and re-encodes', () => {
  assert.equal(canonicalQuery('b=2&a=1'), 'a=1&b=2');
  assert.equal(canonicalQuery({ limit: '20', cursor: 'abc d' }), 'cursor=abc%20d&limit=20');
  assert.equal(canonicalQuery(''), '');
});

test('helpers', () => {
  assert.equal(formatSignedAt(new Date(Date.UTC(2026, 9, 18, 10, 42, 7, 123))), '2026-10-18T10:42:07Z');
  assert.ok(isValidPhotoId('9f3a1c20b7d84e55'));
  assert.ok(!isValidPhotoId('0000000000000000'));
  assert.ok(!isValidPhotoId('9F3A1C20B7D84E55'));
});
