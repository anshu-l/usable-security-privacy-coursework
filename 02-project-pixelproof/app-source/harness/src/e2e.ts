// End-to-end check of every v1 flow against a live registry, driving the
// app's REAL modules: api/client.ts (signing, clock offset, retries, error
// parsing), crypto/keys.ts (one unlock per action, key slots), account/
// actions.ts (register, recovery, display name, replace key, restore list,
// delete), protect/pipeline.ts (runProtect, proof file writer),
// check/pipeline.ts (runCheck, lookups, saved records), verify/decide.ts and
// verify/proofFile.ts. Only the native edges are stand-ins (see e2e-native.ts
// and e2e-skia.ts): secure store, local auth, SQLite (node:sqlite), file
// system, expo-crypto (node:crypto) and Skia (CanvasKit WASM).
//
// Part 1 additionally talks to the registry with an independent signer
// (node:crypto) built from the same seed, so the server is checked against two
// Ed25519 implementations.
//
// "KNOWN" lines reproduce reported mismatches; they do not fail the run.
//
// Usage: tsx src/e2e.ts [--base-url http://127.0.0.1:8000]  (see e2e.sh)
import { baseUrl, limitsUrl } from './e2e-env';
import { net, rawFetch } from './e2e-net';
import * as native from './e2e-native';

import { createHash, createPrivateKey, createPublicKey, randomBytes, randomInt, sign, verify } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  buildRecMessage, buildRegMessage, buildReqMessage, EMPTY_SHA256, formatSignedAt, KEY_ID_RE,
  type CreatorMe, type OwnRecordsPage, type ProofFile, type RecordBody, type RecordCreated, type RecordPublic,
} from '@pixelproof/proto';

import { decide, type DecideDeps, type DetectResultLike, type Verdict } from '../../app/src/verify/decide';
import { detect, dhash64, embed, hamming64, photoIdFromBytes, protect, DEFAULT_SCHEME } from '../../packages/wm-core/src/index';
import { deleteAccount, messageFor, refreshProfile, registerWithToken, replaceKey, restoreList, unpublish, updateDisplay } from '../../app/src/account/actions';
import { api, client } from '../../app/src/api';
import { ApiClient, ApiError, type RequestSigner } from '../../app/src/api/client';
import { lookupRecord, runCheck } from '../../app/src/check/pipeline';
import { CLOCK_SKEW_NOTE_S } from '../../app/src/config';
import { copy, creatorDisplayName } from '../../app/src/copy';
import { verifyMessage } from '../../app/src/crypto/ed25519';
import { KeyUnavailableError, withSigningKey, type Signer } from '../../app/src/crypto/keys';
import { signRequest } from '../../app/src/crypto/requestSigning';
import { getProtectedPhoto, listProtectedPhotos, type ProtectedPhoto } from '../../app/src/db/local';
import { toBase64Url } from '../../app/src/lib/bytes';
import { validDisplayName } from '../../app/src/lib/validate';
import { buildProofFile, preparePhoto, runProtect, writeProofFile } from '../../app/src/protect/pipeline';
import { account, loadAccount } from '../../app/src/state/account';
import { parseProofFile } from '../../app/src/verify/proofFile';
import { makeCanvasKitCodec, readBytes } from './codec';
import { ALL_ERROR_CODES, conformance, statusOf } from './e2e-contract';
import { decodeWithInfo } from './e2e-skia';

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** CONTRACTS 7: first 6 Crockford chars of SHA-256(public key), MSB first. */
function creatorCodeOf(pubB64: string): string {
  const bits = [...createHash('sha256').update(Buffer.from(pubB64, 'base64')).digest()].map((b) => b.toString(2).padStart(8, '0')).join('');
  return Array.from({ length: 6 }, (_, i) => CROCKFORD[parseInt(bits.slice(i * 5, i * 5 + 5), 2)]).join('');
}

/** Independent Ed25519 (node:crypto) from a raw 32-byte seed. */
function nodeKey(seedHex: string) {
  const priv = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(seedHex, 'hex')]), format: 'der', type: 'pkcs8' });
  const der = createPublicKey(priv).export({ format: 'der', type: 'spki' }) as Buffer;
  return { pubB64: der.subarray(der.length - 32).toString('base64'), sign: (m: string) => sign(null, Buffer.from(m, 'utf8'), priv).toString('base64') };
}

const deps: DecideDeps = {
  verify: (message, sigB64, keyB64) => {
    const spki = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(keyB64, 'base64')]);
    try {
      return verify(null, Buffer.from(message, 'utf8'), createPublicKey({ key: spki, format: 'der', type: 'spki' }), Buffer.from(sigB64, 'base64'));
    } catch {
      return false;
    }
  },
  hamming: hamming64,
};

// --- Part 1 raw client (independent of the app's client) -----------------------
let keyId = '';
let indep: ReturnType<typeof nodeKey>;
let clockOffset = 0;
const now = () => Math.floor(Date.now() / 1000) + clockOffset;

async function call(method: string, path: string, opts: { body?: unknown; bearer?: string; signed?: boolean } = {}) {
  const body = opts.body === undefined ? '' : JSON.stringify(opts.body);
  const headers: Record<string, string> = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
  if (opts.signed) {
    const [p, q] = path.split('?');
    const ts = String(now());
    const nonce = randomBytes(16).toString('base64url');
    const msg = buildReqMessage({ method, path: p, query: q ?? '', timestamp: ts, nonce, bodySha256Hex: body ? sha256(body) : EMPTY_SHA256 });
    Object.assign(headers, { 'X-PX-Key-Id': keyId, 'X-PX-Timestamp': ts, 'X-PX-Nonce': nonce, 'X-PX-Signature': indep.sign(msg) });
  }
  const res = await fetch(baseUrl + path, { method, headers, body: body || undefined });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

/** A signed request made with a seed the app no longer holds (old / revoked key). */
async function signedWithSeed(seedHex: string, kid: string, method: string, path: string) {
  const k = nodeKey(seedHex);
  const { headers } = signRequest({ method, path, keyId: kid, timestamp: client.serverNowS(), nonce: toBase64Url(native.getRandomBytes(16)), sign: k.sign });
  const res = await rawFetch(baseUrl + path, { method, headers: { ...headers } });
  const text = await res.text();
  return { status: res.status, code: text ? (JSON.parse(text).code as string | undefined) : undefined };
}

// --- results ------------------------------------------------------------------------
const results: { check: string; ok: boolean; detail: string }[] = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ check: name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const knowns: { id: string; reproduced: boolean }[] = [];
function info(id: string, title: string, detail = '') {
  console.log(`INFO  ${id} ${title}${detail ? `  (${detail})` : ''}`);
}
function known(id: string, title: string, reproduced: boolean, detail = '') {
  knowns.push({ id, reproduced });
  console.log(`${reproduced ? 'KNOWN' : 'GONE '} ${id} ${title}${detail ? `  (${detail})` : ''}${reproduced ? '' : '  <- no longer reproduces; re-check the report'}`);
}
function section(title: string) {
  console.log(`\n== ${title}`);
}

async function expectError(p: Promise<unknown>): Promise<ApiError | null> {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
}
const errStr = (e: ApiError | null) => (e ? `${e.status} ${e.code}${e.retryAfterS !== null ? `, Retry-After ${e.retryAfterS}` : ''}` : 'no error');

// --- phones -------------------------------------------------------------------------------
async function onPhone(name: string) {
  native.usePhone(name);
  return loadAccount();
}
const prompts = () => native.prompts.count;
function peekSeed(): string {
  const s = native.phone().secure;
  const slot = s.get('default/pxp_key_slot') === 'b' ? 'b' : 'a';
  const seed = s.get(`pxp_key_auth/pxp_seed_${slot}`);
  if (!seed) throw new Error('no seed on this phone');
  return seed;
}
const seedsOnPhone = () => [...native.phone().secure.keys()].filter((k) => k.includes('pxp_seed_'));
const reqSigner = (s: Signer): RequestSigner => ({ keyId: account.get().keyId!, sign: (m) => s.sign(m) });
const fileBytes = (uri: string | null) => new native.File(uri!).bytes();
const lastX = (method: string, path: string) => [...net.log].reverse().find((x) => x.method === method && x.path === path);

/** The server mails from a background outbox, so the code can take a moment. */
async function mailCode(email: string, base = ''): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const inbox = base ? { json: await (await rawFetch(`${base}/dev/mail`)).json() } : await call('GET', '/dev/mail');
    const code = inbox.json.messages.find((m: { email: string }) => m.email === email)?.code;
    if (code) return code;
    await sleep(100);
  }
  throw new Error('no mail arrived in the mock inbox');
}

const newEmail = (tag: string) => `e2e.${tag}${randomInt(0, 1e9)}@iiitd.ac.in`;

/** The app's resend flow honouring Retry-After from the client's ApiError. */
async function otpRequestWaiting(email: string) {
  try {
    return await api.otpRequest(email);
  } catch (e) {
    if (!(e instanceof ApiError && e.code === 'rate_limited' && e.retryAfterS)) throw e;
    console.log(`      OTP resend gap: waiting ${e.retryAfterS} s as told by Retry-After`);
    await sleep(e.retryAfterS * 1000 + 250);
    return api.otpRequest(email);
  }
}

async function appCheck(phoneName: string, label: string, bytes: Uint8Array, proof: ProofFile | null = null): Promise<Verdict> {
  await onPhone(phoneName);
  const { verdict: v } = await runCheck(bytes, proof, () => undefined);
  const who = v.creator ? `${creatorDisplayName(v.creator)} · ${v.creator.creatorCode}` : '-';
  console.log(`      [${phoneName}] ${label}: state ${v.state}, creator ${who}, notes [${v.notes.join(', ')}]`);
  return v;
}

function syntheticFields(signedAt: string) {
  return {
    photo_id: photoIdFromBytes(randomBytes(8)), image_sha256: sha256(randomBytes(32)), phash_alg: 'dhash64' as const,
    phash: randomBytes(8).toString('hex'), width: 1600, height: 1200, wm_version: 1, signed_at: signedAt,
  };
}

async function main() {
  const codec = await makeCanvasKitCodec();
  const t = await call('GET', '/v1/time');
  clockOffset = t.json.unix - Math.floor(Date.now() / 1000);
  const health = await call('GET', '/v1/health');
  check('GET /v1/health -> ok', health.status === 200 && health.json.status === 'ok');

  const corpus = resolve(__dirname, '../data/corpus');
  const files = readdirSync(corpus).filter((f) => f.startsWith('picsum') || f.startsWith('kodak')).sort();

  // =====================================================================================
  section('Onboarding on phone A (app: api.otp*, registerWithToken)');
  await onPhone('A');
  const emailA = newEmail('a');
  const otp = await api.otpRequest(emailA);
  check('OTP request accepted', lastX('POST', '/v1/otp/request')?.status === 202 && otp.resend_after_s === 30 && otp.expires_in_s === 600,
    `HTTP 202, resend ${otp.resend_after_s} s, expires ${otp.expires_in_s} s`);
  const code = await mailCode(emailA);
  const wrong = await expectError(api.otpVerify(otp.otp_id, String((Number(code) + 1) % 1e6).padStart(6, '0')));
  check('wrong code -> 400 otp_invalid, shown with the code copy', wrong?.code === 'otp_invalid' && wrong.status === 400 && messageFor(wrong) === copy.errors.otp_invalid, errStr(wrong));
  const ver = await api.otpVerify(otp.otp_id, code);
  check('OTP verified, register token issued', ver.purpose === 'register' && /^[0-9a-f]{64}$/.test(ver.onboarding_token) && ver.expires_in_s === 900);

  let p0 = prompts();
  const reg = await registerWithToken(ver.onboarding_token, ver.purpose, emailA);
  const acctA = account.get();
  check('creator registered (2.1 PoP), one unlock, code = CONTRACTS 7',
    KEY_ID_RE.test(reg.keyId) && reg.creatorCode === creatorCodeOf(reg.publicKey) && acctA.registered && acctA.keyMode === 'keystore-auth' && acctA.displayMode === 'hidden' && prompts() - p0 === 1,
    `${reg.keyId} ${reg.creatorCode}, ${prompts() - p0} prompt(s)`);
  keyId = reg.keyId;
  const seedA1 = peekSeed();
  indep = nodeKey(seedA1);
  check('noble (app) and node:crypto derive the same public key from the seed', indep.pubB64 === reg.publicKey);
  const other = nodeKey(randomBytes(32).toString('hex'));
  const reuse = await expectError(api.createCreator(ver.onboarding_token, {
    alg: 'ed25519', public_key: other.pubB64, pop_signature: other.sign(buildRegMessage(sha256(ver.onboarding_token), other.pubB64)), display_mode: 'hidden', display_name: null,
  }));
  check('onboarding token is single use', reuse?.code === 'invalid_token' && reuse.status === 401 && messageFor(reuse) === copy.errors.invalid_token, errStr(reuse));

  // =====================================================================================
  section('Part 1: protocol with an independent signer (wm-core + node:crypto)');
  // Photos for different roles must not be near-duplicates of each other (dHash
  // distance > 20), or the registry's already_protected rule (tau 11) could fire
  // between creators and make the run depend on corpus order.
  const cand: { f: string; h: string }[] = [];
  for (const f of files.slice(0, 24)) cand.push({ f, h: dhash64(await codec.decode(readBytes(join(corpus, f)))) });
  const picks: typeof cand = [];
  for (const c of cand) if (picks.every((q) => hamming64(q.h, c.h) > 20)) picks.push(c);
  if (picks.length < 5) throw new Error(`corpus has only ${picks.length} mutually dissimilar photos`);
  const pick = picks.map((c) => c.f);
  console.log(`INFO  corpus picks (pairwise dHash distance > 20): ${pick.slice(0, 5).join(', ')}`);
  const original = await codec.decode(readBytes(join(corpus, pick[0])));
  const photoId = photoIdFromBytes(randomBytes(8));
  const t0 = Date.now();
  const prot = await protect(original, photoId, codec);
  check('protect() produced a verified file', prot.ok && prot.bytes !== null, `${pick[0]} ${prot.width}x${prot.height}, rung ${prot.rung}, ${prot.rounds} round(s), PSNR ${prot.psnrDb?.toFixed(1)} dB, ${Date.now() - t0} ms`);
  const protectedBytes = prot.bytes!;
  const protectedImg = await codec.decode(protectedBytes);

  const signedAt = formatSignedAt(new Date(now() * 1000));
  const fields = {
    photo_id: photoId, image_sha256: sha256(protectedBytes), phash_alg: 'dhash64' as const, phash: dhash64(protectedImg),
    width: protectedImg.width, height: protectedImg.height, wm_version: 1, signed_at: signedAt,
  };
  const body: RecordBody = { ...fields, signature: indep.sign(buildRecMessage({ ...fields, key_id: keyId })) };
  const created = await call('POST', '/v1/records', { body, signed: true });
  check('signed record stored', created.status === 201, `HTTP ${created.status} ${created.json?.code ?? ''}`);
  const retry = await call('POST', '/v1/records', { body, signed: true });
  check('retrying the same record is idempotent', retry.status === 200 && retry.json.received_at === created.json.received_at, `HTTP ${retry.status}`);

  async function receive(label: string, bytes: Uint8Array): Promise<Verdict> {
    const img = await codec.decode(bytes);
    const det = detect(img);
    let lookup;
    if (det.found && det.photoId) {
      const r = await call('GET', `/v1/records/${det.photoId}`);
      lookup = r.status === 200 ? { kind: 'ok' as const, record: r.json as RecordPublic } : { kind: 'not_found' as const };
    }
    const v = decide({ detect: det, lookup, received: { sha256: sha256(bytes), dhash: dhash64(img), width: img.width, height: img.height } }, deps);
    console.log(`      ${label}: state ${v.state}, BER ${det.bitErrorRate?.toFixed(3) ?? '-'}, dHash distance ${v.technical.dhashDistance ?? '-'}, notes [${v.notes.join(', ')}]`);
    return v;
  }

  const v1 = await receive('exact copy', protectedBytes);
  check('exact copy -> state 1 Verified original', v1.state === 1 && v1.creator?.creatorCode === reg.creatorCode);
  const wa = await codec.encodeJpeg(await codec.resizeLongEdge(protectedImg, 1600), 60);
  const v2 = await receive('WhatsApp-like copy (1600 px, q60)', wa);
  check('WhatsApp-like copy -> state 2 From creator, file changed', v2.state === 2);
  const wa2 = await codec.encodeJpeg(await codec.decode(wa), 50);
  // Reported, not gated (PRD 14): a harsher second pass can lose marks that
  // only just passed protect's verify step (BER close to VERIFY_MAX_BER).
  const v2b = await receive('double re-compression (q60 then q50)', wa2);
  console.log(`INFO  double re-compression -> state ${v2b.state} (reported, not gated)`);
  const otherImg = await codec.decode(readBytes(join(corpus, pick[4])));
  const copied = await codec.encodeJpeg(embed(otherImg, photoId, { scheme: DEFAULT_SCHEME, rung: 3 }), 92);
  const v5 = await receive('mark copied onto a different photo', copied);
  check('copied mark -> state 5 content does not match', v5.state === 5);
  const plain = await codec.encodeJpeg(otherImg, 92);
  const v4 = await receive('unprotected photo', plain);
  check('unprotected photo -> state 4 No protection found', v4.state === 4 && v4.technical.photoId === null);
  const strangerId = photoIdFromBytes(randomBytes(8));
  const stranger = await codec.encodeJpeg(embed(otherImg, strangerId, { scheme: DEFAULT_SCHEME, rung: 3 }), 92);
  const v4b = await receive('mark with an unregistered Photo ID', stranger);
  check('unknown Photo ID -> state 4', v4b.state === 4 && v4b.notes.includes('record_not_found'));
  // A directory that alters a stored hash cannot produce a verdict: the phone re-checks the seal.
  const real = (await call('GET', `/v1/records/${photoId}`)).json as RecordPublic;
  const forgedRec = { ...real, image_sha256: sha256(randomBytes(8)) };
  const vf = decide({ detect: detect(protectedImg), lookup: { kind: 'ok', record: forgedRec }, received: { sha256: forgedRec.image_sha256, dhash: real.phash, width: real.width, height: real.height } }, deps);
  check('record altered by the directory -> rejected on the phone', vf.state === 4 && vf.notes.includes('record_failed_check'));
  const vn = decide({ detect: detect(protectedImg), lookup: { kind: 'network_error' }, received: { sha256: real.image_sha256, dhash: real.phash, width: real.width, height: real.height } }, deps);
  check('directory unreachable -> "can\'t reach" sheet, never state 4', vn.state === 'unreachable');
  const me = await call('GET', '/v1/creators/me', { signed: true });
  check('signed GET /creators/me', me.status === 200 && me.json.record_count === 1 && me.json.email_hint === `e***@iiitd.ac.in`, `HTTP ${me.status}`);
  const list = await call('GET', '/v1/records?limit=10', { signed: true });
  check('signed list with query string', list.status === 200 && list.json.items.length === 1, `HTTP ${list.status}`);
  const del = await call('DELETE', `/v1/records/${photoId}`, { signed: true });
  check('unpublish own record', del.status === 204, `HTTP ${del.status}`);
  const gone = await call('GET', `/v1/records/${photoId}`);
  check('unpublished record looks unknown to receivers', gone.status === 404);
  const vAfter = await receive('original after unpublish', protectedBytes);
  check('after unpublish -> state 4', vAfter.state === 4);

  // =====================================================================================
  section('Part 2: protect on phone A, receivers R / R2 (app: runProtect, runCheck)');
  const srcP = readBytes(join(corpus, pick[1]));
  const prepP = await preparePhoto(srcP, pick[1]);
  check('protect: an unprotected photo shows no existing mark', prepP.existingMark === null && prepP.looksLikeScreenshot === false);
  const decP = await decodeWithInfo(srcP);
  let mark = net.log.length;
  p0 = prompts();
  const outP = await runProtect(decP.img, { sealOnly: false, unlockReason: 'Protect', onStage: () => undefined });
  if (outP.kind !== 'ok') throw new Error(`runProtect failed: ${outP.reason}`);
  const photoP: ProtectedPhoto = outP.photo;
  const postP = net.log.slice(mark).find((x) => x.method === 'POST' && x.path === '/v1/records');
  check('runProtect: one unlock, POST /records 201, saved in "My protected photos"',
    prompts() - p0 === 1 && postP?.status === 201 && (await getProtectedPhoto(photoP.photo_id))?.received_at === photoP.received_at && photoP.signature !== null,
    `${pick[1]} -> ${photoP.width}x${photoP.height}, ${prompts() - p0} prompt(s)`);
  const bytesP = fileBytes(photoP.file_uri);
  const prepAgain = await preparePhoto(bytesP, `PixelProof_${photoP.photo_id}.jpg`);
  check('protect again: the existing mark is found and recognised as own', prepAgain.existingMark?.own === true && prepAgain.existingMark.photoId === photoP.photo_id);

  const vHidden = await appCheck('R', 'exact copy, creator hidden', bytesP);
  check('hidden creator -> state 1, receiver sees null name + creator code',
    vHidden.state === 1 && vHidden.creator?.displayMode === 'hidden' && vHidden.creator.displayName === null && vHidden.creator.creatorCode === reg.creatorCode &&
      creatorDisplayName(vHidden.creator) === copy.creator.hiddenName && vHidden.protectedAt === photoP.received_at && vHidden.record?.signature === photoP.signature);

  await onPhone('A');
  p0 = prompts();
  await updateDisplay('named', 'E2E Tester');
  const patch1 = lastX('PATCH', '/v1/creators/me');
  check('PATCH /creators/me (named): one unlock, 200', patch1?.status === 200 && prompts() - p0 === 1 && account.get().displayName === 'E2E Tester');
  const waP = await codec.encodeJpeg(await codec.resizeLongEdge(await codec.decode(bytesP), 1600), 60);
  const vNamed = await appCheck('R', 'WhatsApp-like copy after naming', waP);
  check('receiver sees the chosen name -> state 2', vNamed.state === 2 && vNamed.creator?.displayName === 'E2E Tester' && vNamed.creator.creatorCode === reg.creatorCode);

  await onPhone('A');
  const newName = 'Kabir Mehtā';
  await updateDisplay('named', newName);
  const meA = await refreshProfile();
  const vRenamed = await appCheck('R', 'exact copy after renaming', bytesP);
  check('PATCH name (non-ASCII body) then receiver sees the new name', meA.display_name === newName && vRenamed.state === 1 && vRenamed.creator?.displayName === newName);
  const kA = await api.getKey(reg.keyId);
  check('GET /keys/{id} shows the same creator display info', kA.status === 'active' && kA.revoked_at === null && kA.creator.display_name === newName && kA.public_key === reg.publicKey);

  await onPhone('A');
  const zwj = 'Priya 👩‍💻';
  const eZwj = await expectError(updateDisplay('named', zwj));
  check('display name the server rejects (ZWJ / Cf) is rejected by the app first, never sent (M-04)', !validDisplayName(zwj) && eZwj !== null, `validDisplayName=${validDisplayName(zwj)}, ${errStr(eZwj)}`);
  check('display names the server accepts (emoji, NFC accents) are accepted by the app', validDisplayName('Priya 🙂') && validDisplayName('Ana Pérez'));

  const rowP = (await getProtectedPhoto(photoP.photo_id))!;
  const bodyP: RecordBody = {
    photo_id: rowP.photo_id, image_sha256: rowP.image_sha256, phash_alg: 'dhash64', phash: rowP.phash, width: rowP.width, height: rowP.height,
    wm_version: rowP.wm_version, signed_at: rowP.signed_at!, signature: rowP.signature!,
  };
  await withSigningKey('dupes', async (s) => {
    const signer = reqSigner(s);
    const again = await api.postRecord(signer, bodyP);
    check('app retry of the same record -> 200, same received_at (idempotent)', lastX('POST', '/v1/records')?.status === 200 && again.received_at === photoP.received_at);
    const f2 = { ...bodyP, photo_id: photoIdFromBytes(randomBytes(8)), signed_at: formatSignedAt(new Date(client.serverNowS() * 1000)) };
    const { signature: _s, ...f2fields } = f2;
    const eHash = await expectError(api.postRecord(signer, { ...f2, signature: s.sign(buildRecMessage({ ...f2fields, key_id: signer.keyId })) }));
    check('same file under a new Photo ID -> 409 hash_exists with its own copy', eHash?.code === 'hash_exists' && messageFor(eHash) === copy.errors.hash_exists, errStr(eHash));
    const ePid = await expectError(api.postRecord(signer, { ...bodyP, image_sha256: sha256(randomBytes(8)) }));
    check('Photo ID collision -> 409 photo_exists (protect re-draws the ID)', ePid?.code === 'photo_exists', errStr(ePid));
  });

  // --- seal without hidden mark + proof file (state 3)
  const srcS = readBytes(join(corpus, pick[2]));
  const outS = await runProtect((await decodeWithInfo(srcS)).img, { sealOnly: true, unlockReason: 'Seal', onStage: () => undefined });
  if (outS.kind !== 'ok') throw new Error('seal-only failed');
  const photoS = outS.photo;
  const bytesS = fileBytes(photoS.file_uri);
  check('seal-only protect: record stored, file carries no mark', photoS.sealed_without_mark === 1 && !detect(await codec.decode(bytesS)).found);
  const proofUri = writeProofFile(buildProofFile((await getProtectedPhoto(photoS.photo_id))!, account.get().publicKey!));
  const proofText = new native.File(proofUri).text();
  const proof = parseProofFile(proofText)!;
  const proofJson = JSON.parse(proofText);
  check('proof file: app writer -> app reader round trip, *.proof.json, PRD 9 fields',
    proof !== null && proofUri.endsWith(`PixelProof_${photoS.photo_id}.proof.json`) && JSON.stringify(proof) === JSON.stringify(proofJson) &&
      Object.keys(proofJson).sort().join() === 'format,public_key,record,signature,version' &&
      Object.keys(proofJson.record).sort().join() === 'height,image_sha256,key_id,phash,phash_alg,photo_id,signed_at,width,wm_version');
  const srvS = await api.getRecord(photoS.photo_id);
  check('proof file agrees with the registry record field by field',
    srvS.signature === proof.signature && srvS.key.public_key === proof.public_key && srvS.key.key_id === proof.record.key_id &&
      (['photo_id', 'image_sha256', 'phash_alg', 'phash', 'width', 'height', 'wm_version', 'signed_at'] as const).every((k) => srvS[k] === proof.record[k]));
  console.log(`INFO  seal-only record carries wm_version ${srvS.wm_version} although the file has no mark (spec question S-03)`);

  const vS4 = await appCheck('R', 'seal-only photo, no proof file', bytesS);
  check('seal-only photo without proof -> state 4 (no mark)', vS4.state === 4 && vS4.technical.photoId === null);
  const vS3 = await appCheck('R', 'seal-only photo + proof file', bytesS, proof);
  check('seal-only photo + proof file -> state 3 Exact match, creator shown',
    vS3.state === 3 && vS3.creator?.displayName === newName && vS3.creator.creatorCode === reg.creatorCode && vS3.protectedAt === proof.record.signed_at &&
      vS3.evidence.find((e) => e.id === 'proof')?.status === 'pass');
  const waS = await codec.encodeJpeg(await codec.resizeLongEdge(await codec.decode(bytesS), 1600), 60);
  const vSdiff = await appCheck('R', 'WhatsApp copy of the seal-only photo + proof file', waS, proof);
  check('proof for a different file -> state 4 + "The proof file is for a different file"', vSdiff.state === 4 && vSdiff.notes.includes('proof_for_different_file') && copy.notes.proof_for_different_file === 'The proof file is for a different file.');
  const tampered: ProofFile = { ...proof, record: { ...proof.record, width: proof.record.width + 1 } };
  const vTam = await appCheck('R', 'edited proof file', bytesS, tampered);
  check('edited proof file -> state 4, proof failed its check', vTam.state === 4 && vTam.notes.includes('proof_failed_check'));

  // --- unlock hygiene, replay, offline
  let wipedOnBackground = false;
  await onPhone('A');
  await withSigningKey('bg', async (s) => {
    native.emitAppState('background');
    try {
      s.sign('x');
    } catch (e) {
      wipedOnBackground = e instanceof KeyUnavailableError && e.reason === 'backgrounded';
    }
  });
  check('going to the background wipes the seed mid-action (PRD 7)', wipedOnBackground);

  const replay = async (x: typeof postP) => {
    const r = await rawFetch(baseUrl + x!.path + (x!.query ? `?${x!.query}` : ''), { method: x!.method, headers: x!.headers, body: x!.body });
    return { status: r.status, code: (await r.json()).code as string };
  };
  const rpPost = await replay(postP);
  check('replayed signed POST /records (same nonce) -> 401 replayed_nonce', rpPost.status === 401 && rpPost.code === 'replayed_nonce', `${rpPost.status} ${rpPost.code}`);
  const rpGet = await replay(lastX('GET', '/v1/creators/me'));
  check('replayed signed GET /creators/me -> 401 replayed_nonce', rpGet.status === 401 && rpGet.code === 'replayed_nonce', `${rpGet.status} ${rpGet.code}`);

  net.mode = 'offline';
  const vOff = await appCheck('R', 'exact copy, directory offline', bytesP);
  const vOff2 = await appCheck('R2', 'exact copy, offline, nothing saved', bytesP);
  const vOff3 = await appCheck('R2', 'seal-only + proof, offline', bytesS, proof);
  net.mode = 'online';
  check('offline with a saved record -> state 1 "using a saved record"', vOff.state === 1 && vOff.usedSavedRecord && vOff.notes.includes('using_saved_record'));
  check('offline without a saved record -> "can\'t reach" sheet, never state 4', vOff2.state === 'unreachable' && vOff3.state === 'unreachable');

  // --- clock-skewed phone (app ApiClient, phone clock 2 h ahead)
  await onPhone('A');
  let skewMs = 2 * 3600_000 + 37_000;
  let skewPhotoId = '';
  const skewed = new ApiClient({ baseUrl, randomBytes: native.getRandomBytes, nowMs: () => Date.now() + skewMs });
  await withSigningKey('skew', async (s) => {
    const signer = reqSigner(s);
    const naive = signRequest({ method: 'GET', path: '/v1/creators/me', keyId: signer.keyId, timestamp: Math.floor((Date.now() + skewMs) / 1000), nonce: toBase64Url(native.getRandomBytes(16)), sign: signer.sign });
    const rn = await rawFetch(`${baseUrl}/v1/creators/me`, { headers: { ...naive.headers } });
    const rnCode = (await rn.json()).code;
    const meSk = await skewed.request<CreatorMe>('GET', '/v1/creators/me', { signer });
    const off = skewed.clockOffset ?? 0;
    check('skewed phone: raw phone time -> stale_timestamp, app client corrects via /v1/time and succeeds',
      rn.status === 401 && rnCode === 'stale_timestamp' && meSk.creator_code === reg.creatorCode && Math.abs(off + skewMs / 1000) <= 2,
      `offset ${off} s`);
    check('skew above 10 min would show the Profile clock note', Math.abs(off) > CLOCK_SKEW_NOTE_S);
    const sf = syntheticFields(formatSignedAt(new Date(skewed.serverNowS() * 1000)));
    const rc = await skewed.request<RecordCreated>('POST', '/v1/records', { signer, body: { ...sf, signature: s.sign(buildRecMessage({ ...sf, key_id: signer.keyId })) } });
    check('skewed phone: record signed_at from corrected clock is accepted', Math.abs(Date.parse(rc.received_at) - Date.parse(sf.signed_at)) <= 5000, `signed_at ${sf.signed_at}, received_at ${rc.received_at}`);
    skewPhotoId = sf.photo_id;
    mark = net.log.length;
    skewMs += 15 * 60_000;
    const meJump = await skewed.request<CreatorMe>('GET', '/v1/creators/me', { signer });
    const seq = net.log.slice(mark).map((x) => `${x.method} ${x.path} ${x.status}`);
    check('phone clock jumps mid-session: one stale_timestamp, resync, retry with a fresh nonce succeeds',
      !!meJump && seq.join(' | ') === 'GET /v1/creators/me 401 | GET /v1/time 200 | GET /v1/creators/me 200' &&
        net.log[mark].headers['X-PX-Nonce'] !== net.log[mark + 2].headers['X-PX-Nonce'],
      seq.join(' | '));
  });
  p0 = prompts();
  await unpublish(skewPhotoId);
  const delRec = lastX('DELETE', `/v1/records/${skewPhotoId}`);
  const eUnp = await expectError(api.getRecord(skewPhotoId));
  check('app unpublish(): one unlock, DELETE /records/{id} 204, receivers get 404', delRec?.status === 204 && prompts() - p0 === 1 && eUnp?.code === 'not_found');

  // Same jump while protecting: runProtect signs signed_at before the request,
  // and the client's resync-and-retry resends that stale signed_at.
  const realNow = Date.now;
  Date.now = () => realNow() + 15 * 60_000;
  let jumpErr: unknown = null;
  try {
    await runProtect((await decodeWithInfo(readBytes(join(corpus, pick[3])))).img, { sealOnly: true, unlockReason: 'Protect', onStage: () => undefined });
  } catch (e) {
    jumpErr = e;
  } finally {
    Date.now = realNow;
  }
  await api.syncClock();
  check('phone clock jumps 15 min during protect: record is re-signed with corrected signed_at and lands (M-05)', jumpErr === null, jumpErr instanceof ApiError ? errStr(jumpErr) : String(jumpErr));

  // --- rate limits visible to the client
  const tmpEmail = newEmail('tmp');
  await api.otpRequest(tmpEmail);
  const eResend = await expectError(api.otpRequest(tmpEmail));
  check('OTP resend inside 30 s -> 429 rate_limited, Retry-After parsed by the app client, calm copy',
    eResend?.code === 'rate_limited' && eResend.status === 429 && eResend.retryAfterS !== null && eResend.retryAfterS >= 1 && eResend.retryAfterS <= 30 &&
      messageFor(eResend) === copy.errors.rate_limited, errStr(eResend));

  const generic = ALL_ERROR_CODES.filter((c) => messageFor(new ApiError(statusOf(c), c, '')) === copy.errors.generic);
  console.log(`INFO  server error codes the app shows as the generic message: ${generic.join(', ')}`);

  // =====================================================================================
  section('Part 3: lost phone -> recovery on phone B');
  await onPhone('B');
  check('new phone starts unregistered', !account.get().registered && account.get().keyId === null);
  const otpB = await otpRequestWaiting(emailA);
  const verB = await api.otpVerify(otpB.otp_id, await mailCode(emailA));
  check('known number -> recovery token', verB.purpose === 'recovery');
  p0 = prompts();
  const rec = await registerWithToken(verB.onboarding_token, verB.purpose, emailA);
  const replaceX = lastX('POST', '/v1/keys/replace')!;
  const replaceRes = JSON.parse(replaceX.resText);
  check('recovery: POST /keys/replace (Bearer + 2.1 PoP) -> new key, same creator code, one unlock',
    replaceX.status === 201 && rec.creatorCode === reg.creatorCode && rec.keyId !== reg.keyId && replaceRes.revoked_key_ids.join() === reg.keyId && prompts() - p0 === 1 && account.get().registered,
    `${reg.keyId} -> ${rec.keyId}`);
  const kA1 = await api.getKey(reg.keyId);
  const kB1 = await api.getKey(rec.keyId);
  check('old key revoked at server time, new key active', kA1.status === 'revoked' && !!kA1.revoked_at && Math.abs(Date.parse(kA1.revoked_at) / 1000 - client.serverNowS()) < 30 && kB1.status === 'active');

  const vRec1 = await appCheck('R', 'exact copy after recovery', bytesP);
  check('records received before revoked_at still verify -> state 1',
    vRec1.state === 1 && vRec1.record?.key.status === 'revoked' && Date.parse(vRec1.record.received_at) < Date.parse(vRec1.record.key.revoked_at!) && vRec1.evidence.find((e) => e.id === 'key')?.status === 'pass');
  const vRec2 = await appCheck('R', 'WhatsApp-like copy after recovery', waP);
  check('... and their WhatsApp copies -> state 2', vRec2.state === 2);
  const vRec3 = await appCheck('R', 'seal-only + proof after recovery', bytesS, proof);
  check('proof file of a replaced key -> state 4 + proof_key_replaced (state 3 needs an active key)', vRec3.state === 4 && vRec3.notes.includes('proof_key_replaced') && vRec3.creator === null, `state ${vRec3.state}, notes [${vRec3.notes.join(', ')}]`);

  await onPhone('A');
  const eOldMe = await expectError(refreshProfile());
  check('old phone: signed request -> 403 key_revoked with its copy', eOldMe?.code === 'key_revoked' && eOldMe.status === 403 && messageFor(eOldMe) === copy.errors.key_revoked, errStr(eOldMe));
  check('old phone records key_revoked: keyStatus becomes "revoked" for Profile (M-06)', account.get().keyStatus === 'revoked', `keyStatus=${account.get().keyStatus}`);
  const eOldProtect = await expectError(runProtect((await decodeWithInfo(readBytes(join(corpus, pick[3])))).img, { sealOnly: true, unlockReason: 'Protect', onStage: () => undefined }));
  check('old key can no longer insert records', eOldProtect?.code === 'key_revoked', errStr(eOldProtect));

  // A thief with the revoked key signs a proof for any file and backdates signed_at.
  const thief = nodeKey(seedA1);
  const plainImg = await codec.decode(plain);
  const fr = {
    photo_id: photoIdFromBytes(randomBytes(8)), image_sha256: sha256(plain), phash_alg: 'dhash64' as const, phash: dhash64(plainImg), width: plainImg.width, height: plainImg.height,
    wm_version: 1, signed_at: formatSignedAt(new Date(Date.parse(kA1.revoked_at!) - 3600_000)), key_id: reg.keyId,
  };
  const forgedProof: ProofFile = { format: 'pixelproof-proof', version: 1, record: fr, public_key: reg.publicKey, signature: thief.sign(buildRecMessage(fr)) };
  const vForge = await appCheck('R', 'proof made AFTER revocation with the stolen old key, signed_at backdated', plain, forgedProof);
  check('backdated proof made with a stolen revoked key -> state 4, no creator shown (M-01)', vForge.state === 4 && vForge.creator === null && vForge.notes.includes('proof_key_replaced'), `state ${vForge.state}, notes [${vForge.notes.join(', ')}]`);

  const recP = vRec1.record!;
  const det: DetectResultLike = { found: true, photoId: recP.photo_id, version: 1, scheme: 'B', rung: 3, bitErrorRate: 0 };
  const sameSecond = decide(
    { detect: det, lookup: { kind: 'ok', record: { ...recP, key: { ...recP.key, status: 'revoked', revoked_at: recP.received_at } } }, received: { sha256: recP.image_sha256, dhash: recP.phash, width: recP.width, height: recP.height } },
    { verify: verifyMessage, hamming: hamming64 },
  );
  check('record received in the same second as revocation is still valid, revoked_at >= received_at (M-02)', sameSecond.state === 1, `state ${sameSecond.state}, notes [${sameSecond.notes.join(', ')}]`);

  // --- paging + restore on phone B
  await onPhone('B');
  let pages: OwnRecordsPage[] = [];
  await withSigningKey('paging', async (s) => {
    const signer = reqSigner(s);
    const sf = syntheticFields(formatSignedAt(new Date(client.serverNowS() * 1000)));
    await api.postRecord(signer, { ...sf, signature: s.sign(buildRecMessage({ ...sf, key_id: signer.keyId })) });
    let cursor: string | undefined;
    for (let i = 0; i < 20; i++) {
      const pg = await client.request<OwnRecordsPage>('GET', '/v1/records', { signer, query: cursor ? { cursor, limit: '2' } : { limit: '2' } });
      pages.push(pg);
      if (!pg.next_cursor) break;
      cursor = pg.next_cursor;
    }
    const eq = await expectError(client.request('GET', '/v1/records', { signer, query: { cursor: "a b+c/é=&?~*'()!", limit: '2' } }));
    check('special chars in the signed query (space + / = & ? \' é) -> signature accepted, cursor rejected 422', eq?.code === 'validation_error', errStr(eq));
    const eEmpty = await expectError(client.request('GET', '/v1/records', { signer, query: { cursor: '', limit: '2' } }));
    check('empty query value: the signed query is the one on the wire (fixed M-03 stays fixed)', eEmpty === null, errStr(eEmpty));
  });
  const items = pages.flatMap((p) => p.items);
  const ids = items.map((i) => i.photo_id);
  const ordered = items.every((it, i) => i === 0 || Date.parse(items[i - 1].received_at) >= Date.parse(it.received_at));
  check('list paging: limit 2 with cursors covers every own record once, newest first',
    pages.length >= 3 && pages.every((p) => p.items.length <= 2) && pages.at(-1)!.next_cursor === null && new Set(ids).size === ids.length && ordered &&
      [photoId, photoP.photo_id, photoS.photo_id].every((id) => ids.includes(id)) && items.find((i) => i.photo_id === photoId)?.status === 'unpublished',
    `${items.length} records over ${pages.length} pages`);
  p0 = prompts();
  const restored = await restoreList();
  const local = await listProtectedPhotos();
  check('"Restore my list": one unlock for every page, statuses kept',
    prompts() - p0 === 1 && restored === items.length && local.length === items.length &&
      local.find((r) => r.photo_id === photoId)?.status === 'unpublished' && local.find((r) => r.photo_id === photoP.photo_id)?.status === 'restored',
    `${restored} restored`);

  // --- voluntary replacement on phone B (CONTRACTS 2.1b)
  const seedB1 = peekSeed();
  const synthB1 = items[0];
  mark = net.log.length;
  p0 = prompts();
  await replaceKey();
  const promptsReplace = prompts() - p0;
  const volX = net.log.slice(mark).find((x) => x.path === '/v1/keys/replace')!;
  const volBody = JSON.parse(volX.body!);
  const volRes = JSON.parse(volX.resText);
  const popOk = deps.verify(buildRegMessage(sha256(volX.headers['X-PX-Nonce']), volBody.public_key), volBody.pop_signature, volBody.public_key);
  check('voluntary replace: signed by the old key, new-key PoP over sha256(X-PX-Nonce) (2.1b) -> 201',
    volX.status === 201 && volX.headers['X-PX-Key-Id'] === rec.keyId && !volX.headers.Authorization && popOk &&
      volRes.revoked_key_ids.join() === rec.keyId && volRes.creator_code === reg.creatorCode && account.get().keyId === volRes.key_id);
  const kB1after = await api.getKey(rec.keyId);
  const store = native.phone().secure;
  check('old key revoked; phone switched to the new key slot and deleted the old seed',
    kB1after.status === 'revoked' && store.get('default/pxp_key_slot') === 'b' && !store.has('pxp_key_auth/pxp_seed_a') && store.has('pxp_key_auth/pxp_seed_b'));
  info('M-07', 'replace key needs 2 unlocks on Android (read old seed, write new seed); by design', `${promptsReplace} prompts`);
  const rOld = await signedWithSeed(seedB1, rec.keyId, 'GET', '/v1/creators/me');
  check('replaced key -> 403 key_revoked', rOld.status === 403 && rOld.code === 'key_revoked', `${rOld.status} ${rOld.code}`);
  const recB1 = await api.getRecord(synthB1.photo_id);
  const vB1 = decide({ detect: { ...det, photoId: recB1.photo_id }, lookup: { kind: 'ok', record: recB1 }, received: { sha256: recB1.image_sha256, dhash: recB1.phash, width: recB1.width, height: recB1.height } }, { verify: verifyMessage, hamming: hamming64 });
  check('record signed by the replaced key still verifies (state 1)', recB1.key.key_id === rec.keyId && recB1.key.status === 'revoked' && vB1.state === 1);
  const keyB2 = account.get().keyId!;
  await withSigningKey('neg', async (sg) => {
    const k = nodeKey(randomBytes(32).toString('hex'));
    const ePop = await expectError(client.request('POST', '/v1/keys/replace', {
      signer: reqSigner(sg),
      bodyFor: () => ({ alg: 'ed25519', public_key: k.pubB64, pop_signature: k.sign(buildRegMessage(sha256(toBase64Url(native.getRandomBytes(16))), k.pubB64)) }),
    }));
    check('2.1b PoP bound to another nonce -> 401 invalid_signature, key unchanged', ePop?.code === 'invalid_signature' && (await api.getKey(keyB2)).status === 'active', errStr(ePop));
  });

  // =====================================================================================
  section('Part 4: delete account on phone B');
  const seedB2 = peekSeed();
  p0 = prompts();
  await deleteAccount();
  const delX = lastX('DELETE', '/v1/creators/me');
  check('DELETE /creators/me: one unlock, 204, phone wiped (keys, list, profile)',
    delX?.status === 204 && prompts() - p0 === 1 && (await listProtectedPhotos()).length === 0 && !account.get().registered && seedsOnPhone().length === 0);
  const after = await Promise.all([photoP.photo_id, photoS.photo_id, synthB1.photo_id].map((id) => expectError(api.getRecord(id))));
  check('after deletion every record is 404 not_found', after.every((e) => e?.code === 'not_found'));
  const kB2 = await api.getKey(keyB2);
  check('after deletion the key is revoked and the creator is hidden', kB2.status === 'revoked' && !!kB2.revoked_at && kB2.creator.display_mode === 'hidden' && kB2.creator.display_name === null && kB2.creator.creator_code === reg.creatorCode);
  const rDel = await signedWithSeed(seedB2, keyB2, 'GET', '/v1/creators/me');
  check('deleted account key -> 403 key_revoked', rDel.status === 403 && rDel.code === 'key_revoked', `${rDel.status} ${rDel.code}`);
  const vDel = await appCheck('R', 'exact copy after account deletion', bytesP);
  net.mode = 'offline';
  const vDelOff = await appCheck('R', 'same, offline', bytesP);
  net.mode = 'online';
  check('after deletion -> state 4, and the saved record is dropped (offline -> "can\'t reach", not state 1)', vDel.state === 4 && vDel.notes.includes('record_not_found') && vDelOff.state === 'unreachable');
  const vDelProof = await appCheck('R', 'seal-only + proof after account deletion', bytesS, proof);
  check('proof file of a deleted account -> state 4 + proof_key_replaced', vDelProof.state === 4 && vDelProof.notes.includes('proof_key_replaced') && vDelProof.creator === null, `state ${vDelProof.state}, notes [${vDelProof.notes.join(', ')}]`);

  // =====================================================================================
  section('Rate limits on a second registry with the default (strict) profile');
  if (!limitsUrl) {
    console.log('SKIP  no --limits-url given; rate-limit checks need the strict-profile registry (e2e.sh starts it)');
  } else {
    const real = (client as unknown as { deps: { baseUrl: string } }).deps;
    const mainUrl = real.baseUrl;
    real.baseUrl = limitsUrl;
    try {
      await onPhone('L');
      const lp = newEmail('limits');
      const lo = await api.otpRequest(lp);
      const lv = await api.otpVerify(lo.otp_id, await mailCode(lp, limitsUrl));
      await registerWithToken(lv.onboarding_token, lv.purpose, lp);
      let lid = '';
      await withSigningKey('limits', async (s) => {
        const sf = syntheticFields(formatSignedAt(new Date(client.serverNowS() * 1000)));
        lid = sf.photo_id;
        await api.postRecord(reqSigner(s), { ...sf, signature: s.sign(buildRecMessage({ ...sf, key_id: account.get().keyId! })) });
      });
      net.pace = false;
      const first = await lookupRecord(lid);
      let burst = 0;
      for (; burst < 60; burst++) if ((await rawFetch(`${limitsUrl}/v1/records/${lid}`)).status === 429) break;
      const eLook = await expectError(api.getRecord(lid));
      const lk = await lookupRecord(lid);
      net.pace = true;
      check('lookup burst -> 429 rate_limited + Retry-After parsed by the app client (PRD 13: burst 20)',
        eLook?.code === 'rate_limited' && (eLook.retryAfterS ?? 0) >= 1 && burst >= 15 && burst <= 25, `after ${burst} lookups: ${errStr(eLook)}`);
      check('a rate-limited lookup is never "No protection found" (saved record used)', first.kind === 'ok' && lk.kind === 'cached');
      // POST /creators + /keys/replace share 5 per hour per IP; registration above used one.
      let n = 1;
      let eOn: ApiError | null = null;
      for (; n < 10 && !eOn; n++) {
        eOn = await expectError(api.replaceKeyWithToken('0'.repeat(64), { alg: 'ed25519', public_key: other.pubB64, pop_signature: other.sign('x') }));
        if (eOn?.code === 'invalid_token') eOn = null;
      }
      check('6th onboarding call in an hour -> 429 rate_limited + Retry-After (PRD 13: 5/hour/IP)', eOn?.code === 'rate_limited' && n === 6 && (eOn.retryAfterS ?? 0) > 60, `429 on call ${n}: ${errStr(eOn)}`);
    } finally {
      real.baseUrl = mainUrl;
      net.pace = true;
    }
  }

  // =====================================================================================
  section('Contract conformance of every response seen');
  const routeOf = (x: { method: string; path: string }) => `${x.method} ${x.path.replace(/^\/v1\/records\/[^/]+$/, '/v1/records/{id}').replace(/^\/v1\/keys\/KEY_[^/]+$/, '/v1/keys/{id}')}`;
  const problems = net.log.flatMap(conformance);
  check('every response matches proto api.ts (fields, formats, error shape, Retry-After, headers)', problems.length === 0,
    problems.length ? problems.slice(0, 4).join(' | ') : `${net.log.length} responses`);
  const want = [
    'POST /v1/otp/request', 'POST /v1/otp/verify', 'POST /v1/creators', 'POST /v1/keys/replace', 'GET /v1/creators/me', 'PATCH /v1/creators/me',
    'DELETE /v1/creators/me', 'POST /v1/records', 'GET /v1/records', 'GET /v1/records/{id}', 'DELETE /v1/records/{id}', 'GET /v1/keys/{id}',
    'GET /v1/time', 'GET /v1/health', 'GET /dev/mail',
  ];
  const seen = new Set(net.log.filter((x) => x.status < 400).map(routeOf));
  const missing = want.filter((r) => !seen.has(r));
  check('all 14 endpoints + /dev/mail exercised with a success response', missing.length === 0, missing.join(', '));
  const codesSeen = [...new Set(net.log.filter((x) => x.status >= 400).map((x) => JSON.parse(x.resText).code as string))].sort();
  console.log(`INFO  error codes observed live: ${codesSeen.join(', ')}`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${knowns.length ? `; ${knowns.filter((k) => k.reproduced).length}/${knowns.length} known mismatches reproduced` : ''}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
