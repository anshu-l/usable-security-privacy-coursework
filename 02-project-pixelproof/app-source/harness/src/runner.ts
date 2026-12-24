// Harness runner: embeds the corpus with wm-core, detects folders of
// (attacked) files and times the pipeline. Usage: see harness/README.md.
//
//   tsx src/runner.ts embed   --scheme B --split heldout --out out/marked/B [--protect | --rung 2] [--shard 0/4]
//   tsx src/runner.ts detect  --scheme B --root out/attacked/B --manifest out/marked/B/manifest.json --out out/results/B [--shard 0/4]
//   tsx src/runner.ts fp      --in data/fp --out out/results/fp [--shard 0/4]
//   tsx src/runner.ts timing  --out out/timing.json

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import {
  DEFAULT_WHATSAPP_SIM, LADDER_A, LADDER_B, dhash64, detect, detectDetailed, embed, photoIdFromBytes, protect, psnr, ssim,
  type Codec, type RgbaImage, type SchemeId,
} from '../../packages/wm-core/src';
import { makeCanvasKitCodec } from './codec';
import { syntheticPhoto } from './synthetic';

const HARNESS = resolve(__dirname, '..');
const DATA = join(HARNESS, 'data');
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);

function args(): Record<string, string> {
  const out: Record<string, string> = {};
  const a = process.argv.slice(3);
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) {
      const k = a[i].slice(2);
      const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : 'true';
      out[k] = v;
    }
  }
  return out;
}

function shardOf(list: string[], shard?: string): string[] {
  if (!shard) return list;
  const [i, n] = shard.split('/').map(Number);
  return list.filter((_, k) => k % n === i);
}

function listImages(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => IMAGE_EXT.has(extname(f).toLowerCase())).sort();
}

const stem = (f: string) => basename(f, extname(f));

/** Deterministic per-file Photo ID (harness only; the app uses a CSPRNG). */
function harnessPhotoId(name: string, scheme: string): string {
  const h = createHash('sha256').update(`pixelproof-harness:${scheme}:${name}`).digest();
  try {
    return photoIdFromBytes(h);
  } catch {
    return photoIdFromBytes(createHash('sha256').update(h).digest());
  }
}

function writeJson(path: string, data: unknown) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 1));
}

// ------------------------------------------------------------------ embed

interface EmbedRecord {
  file: string;
  out: string | null;
  photoId: string;
  ok: boolean;
  reason?: string;
  rung: number | null;
  rounds: number;
  width: number;
  height: number;
  /** Mark's own cost: marked JPEG vs unmarked JPEG at the same quality. */
  psnrCost: number | null;
  ssimCost: number | null;
  /** Marked JPEG vs the decoded source (includes JPEG loss). */
  psnrVsSource: number | null;
  dhash: string | null;
  ms: number;
  /** --verify (fixed-rung mode): what protect()'s two verify steps would see for this rung. */
  verify?: VerifyInfo;
}

interface VerifyInfo {
  exactOk: boolean;
  exactBer: number | null;
  simOk: boolean;
  simRung: number | null;
  simBer: number | null;
  simMinMargin: number | null;
  simMeanMargin: number | null;
}

/** Re-runs protect()'s verify on fixed-rung output so acceptance policies can be compared offline. */
async function verifyLikeProtect(codec: Codec, decoded: RgbaImage, scheme: SchemeId, id: string): Promise<VerifyInfo> {
  const exact = detectDetailed(decoded, scheme);
  const small = await codec.resizeLongEdge(decoded, DEFAULT_WHATSAPP_SIM.longEdge);
  const shared = await codec.decode(await codec.encodeJpeg(small, DEFAULT_WHATSAPP_SIM.quality));
  const sim = detectDetailed(shared, scheme);
  const w = sim.found ? sim.rungs[sim.rung as number] : null;
  return {
    exactOk: exact.found && exact.photoId === id, exactBer: exact.bitErrorRate,
    simOk: sim.found && sim.photoId === id, simRung: sim.rung, simBer: sim.bitErrorRate,
    simMinMargin: w ? w.minBitMargin : null, simMeanMargin: w ? w.meanBitMargin : null,
  };
}

async function cmdEmbed(a: Record<string, string>) {
  const scheme = (a.scheme ?? 'B') as SchemeId;
  const outDir = resolve(a.out);
  mkdirSync(outDir, { recursive: true });
  const split = JSON.parse(readFileSync(join(DATA, 'split.json'), 'utf8'));
  let files: string[] = a.split === 'all' ? [...split.tuning, ...split.heldout] : split[a.split ?? 'heldout'];
  if (a.limit) files = files.slice(0, Number(a.limit));
  files = shardOf(files, a.shard);
  const codec = await makeCanvasKitCodec();
  const quality = 92;
  const records: EmbedRecord[] = [];
  for (const f of files) {
    const t0 = Date.now();
    const src = await codec.decode(new Uint8Array(readFileSync(join(DATA, 'corpus', f))));
    const id = harnessPhotoId(f, scheme);
    let bytes: Uint8Array | null = null;
    let rec: EmbedRecord = {
      file: f, out: null, photoId: id, ok: false, rung: null, rounds: 0, width: src.width, height: src.height,
      psnrCost: null, ssimCost: null, psnrVsSource: null, dhash: null, ms: 0,
    };
    let base: RgbaImage = await codec.resizeLongEdge(src, 4096);
    if (a.rung !== undefined) {
      const rung = Number(a.rung);
      if (Math.min(base.width, base.height) >= 512) {
        bytes = await codec.encodeJpeg(embed(base, id, { scheme, rung }), quality);
        rec = { ...rec, ok: true, rung, rounds: 1 };
        if (a.verify) rec.verify = await verifyLikeProtect(codec, await codec.decode(bytes), scheme, id);
      } else rec.reason = 'too-small';
    } else {
      const r = await protect(src, id, codec, { scheme, outputQuality: quality });
      rec = { ...rec, ok: r.ok, reason: r.reason, rung: r.rung, rounds: r.rounds, width: r.width, height: r.height };
      bytes = r.bytes;
      if (!r.ok && r.reason === 'quality-floor') rec.psnrCost = r.psnrDb;
    }
    if (bytes) {
      const marked = await codec.decode(bytes);
      const reference = await codec.decode(await codec.encodeJpeg(base, quality));
      rec.psnrCost = psnr(marked, reference);
      rec.ssimCost = ssim(marked, reference);
      rec.psnrVsSource = psnr(marked, base);
      rec.dhash = dhash64(marked);
      rec.out = stem(f) + '.jpg';
      writeFileSync(join(outDir, rec.out), bytes);
    }
    rec.ms = Date.now() - t0;
    records.push(rec);
    console.log(
      `${scheme} ${f} ok=${rec.ok}${rec.reason ? ' ' + rec.reason : ''} rung=${rec.rung} rounds=${rec.rounds} ` +
        `psnr=${rec.psnrCost?.toFixed(2)} ssim=${rec.ssimCost?.toFixed(4)} ${rec.ms}ms`,
    );
  }
  const name = a.shard ? `manifest.${a.shard.replace('/', 'of')}.json` : 'manifest.json';
  writeJson(join(outDir, name), { scheme, mode: a.rung !== undefined ? `rung${a.rung}` : 'protect', records });
}

/** Merge manifest.*of*.json shards into manifest.json. */
function cmdMerge(a: Record<string, string>) {
  const dir = resolve(a.dir);
  const parts = readdirSync(dir).filter((f) => /^manifest\..+\.json$/.test(f) || /^results\..+\.json$/.test(f));
  const manifests = parts.filter((p) => p.startsWith('manifest.'));
  const results = parts.filter((p) => p.startsWith('results.'));
  if (manifests.length) {
    const all = manifests.map((p) => JSON.parse(readFileSync(join(dir, p), 'utf8')));
    const records = all.flatMap((m) => m.records).sort((x: EmbedRecord, y: EmbedRecord) => x.file.localeCompare(y.file));
    writeJson(join(dir, 'manifest.json'), { scheme: all[0].scheme, mode: all[0].mode, records });
  }
  if (results.length) {
    const all = results.map((p) => JSON.parse(readFileSync(join(dir, p), 'utf8')));
    const rows = all.flatMap((m) => m.rows);
    writeJson(join(dir, 'results.json'), { ...all[0], rows });
  }
}

// ------------------------------------------------------------------ detect

interface DetectRow {
  attack: string;
  file: string;
  scheme: SchemeId;
  expectedId: string | null;
  found: boolean;
  photoId: string | null;
  idCorrect: boolean;
  wrongId: boolean;
  rung: number | null;
  gain?: number | null;
  resync?: { x0: number; y0: number; x1: number; y1: number } | null;
  ber: number | null;
  /** Lowest per-slot error rate vs the expected codeword over all rungs. */
  berExpected: number | null;
  /** Best (over rungs) weakest-bit soft margin vs the expected codeword; > 0 means every bit decodes right. */
  marginExpected?: number | null;
  crcPassRungs: number[];
  dhash: string | null;
  width: number;
  height: number;
  ms: number;
  error?: string;
}

async function cmdDetect(a: Record<string, string>) {
  const scheme = (a.scheme ?? 'B') as SchemeId;
  const root = resolve(a.root);
  const manifest = JSON.parse(readFileSync(resolve(a.manifest), 'utf8'));
  const ids = new Map<string, string>();
  for (const r of manifest.records as EmbedRecord[]) if (r.ok) ids.set(stem(r.file), r.photoId);
  const attacks = a.attacks ? a.attacks.split(',') : readdirSync(root).filter((d) => statSync(join(root, d)).isDirectory()).sort();
  const jobs: [string, string][] = [];
  for (const at of attacks) for (const f of listImages(join(root, at))) jobs.push([at, f]);
  const mine = shardOf(jobs.map((j) => j.join('\u0000')), a.shard).map((s) => s.split('\u0000') as [string, string]);
  const codec = await makeCanvasKitCodec();
  const rows: DetectRow[] = [];
  let n = 0;
  for (const [attack, f] of mine) {
    const t0 = Date.now();
    const expectedId = ids.get(stem(f)) ?? null;
    try {
      const img = await codec.decode(new Uint8Array(readFileSync(join(root, attack, f))));
      const d = detectDetailed(img, scheme, expectedId ?? undefined, { gainSearch: a['no-gain'] === undefined, resync: a['no-resync'] === undefined });
      rows.push({
        attack, file: f, scheme, expectedId, found: d.found, photoId: d.photoId,
        idCorrect: d.found && d.photoId === expectedId,
        wrongId: d.found && d.photoId !== expectedId,
        rung: d.rung, gain: d.gain, resync: d.resync, ber: d.bitErrorRate,
        berExpected: d.expectedBer ? Math.min(...d.expectedBer) : null,
        marginExpected: d.expectedMinMargin ? Math.max(...d.expectedMinMargin) : null,
        crcPassRungs: d.rungs.filter((r) => r.accepted).map((r) => r.rung),
        dhash: dhash64(img), width: img.width, height: img.height, ms: Date.now() - t0,
      });
    } catch (e) {
      rows.push({
        attack, file: f, scheme, expectedId, found: false, photoId: null, idCorrect: false, wrongId: false, rung: null,
        ber: null, berExpected: null, crcPassRungs: [], dhash: null, width: 0, height: 0, ms: Date.now() - t0, error: String(e),
      });
    }
    if (++n % 100 === 0) console.log(`detect ${scheme} ${a.shard ?? ''} ${n}/${mine.length}`);
  }
  const out = resolve(a.out);
  const name = a.shard ? `results.${a.shard.replace('/', 'of')}.json` : 'results.json';
  writeJson(join(out, name), { scheme, root, rows });
}

/** False-positive run: both schemes on every unmarked image. */
async function cmdFp(a: Record<string, string>) {
  const dir = resolve(a.in);
  const files = shardOf(listImages(dir), a.shard);
  const codec = await makeCanvasKitCodec();
  const rows: DetectRow[] = [];
  let n = 0;
  for (const f of files) {
    const t0 = Date.now();
    let img: RgbaImage;
    try {
      img = await codec.decode(new Uint8Array(readFileSync(join(dir, f))));
    } catch (e) {
      console.log('decode failed', f, e);
      continue;
    }
    for (const scheme of ['A', 'B'] as SchemeId[]) {
      const d = detectDetailed(img, scheme);
      rows.push({
        attack: 'unmarked', file: f, scheme, expectedId: null, found: d.found, photoId: d.photoId, idCorrect: false,
        wrongId: d.found, rung: d.rung, ber: d.bitErrorRate, berExpected: null,
        crcPassRungs: d.rungs.filter((r) => r.crcOk).map((r) => r.rung), dhash: null,
        width: img.width, height: img.height, ms: Date.now() - t0,
      });
    }
    if (++n % 250 === 0) console.log(`fp ${a.shard ?? ''} ${n}/${files.length}`);
  }
  const out = resolve(a.out);
  const name = a.shard ? `results.${a.shard.replace('/', 'of')}.json` : 'results.json';
  writeJson(join(out, name), { scheme: 'AB', root: dir, rows });
}

// ------------------------------------------------------------------ timing

async function cmdTiming(a: Record<string, string>) {
  const codec = await makeCanvasKitCodec();
  const img = syntheticPhoto(4000, 3000, 7);
  const id = '0123456789abcdef';
  const res: Record<string, unknown> = { image: '4000x3000 synthetic', node: process.version, cpu: process.arch };
  const time = async <T>(f: () => Promise<T> | T, reps = 3): Promise<[number, T]> => {
    let best = Infinity;
    let v!: T;
    for (let i = 0; i < reps; i++) {
      const t = performance.now();
      v = await f();
      best = Math.min(best, performance.now() - t);
    }
    return [Math.round(best), v];
  };
  for (const scheme of ['A', 'B'] as SchemeId[]) {
    const [tEmbed, marked] = await time(() => embed(img, id, { scheme, rung: 0 }));
    const bytes = await codec.encodeJpeg(marked, 92);
    const [tDecode, dec] = await time(() => codec.decode(bytes));
    const [tDetect, d] = await time(() => detect(dec, scheme));
    const [tProtect, p] = await time(() => protect(img, id, codec, { scheme }), 1);
    res[scheme] = { embedMs: tEmbed, decodeMs: tDecode, detectMs: tDetect, checkMs: tDecode + tDetect, protectMs: tProtect, found: d.found, protectOk: p.ok, rounds: p.rounds };
  }
  const [tHash] = await time(() => dhash64(img));
  res.dhashMs = tHash;
  console.log(JSON.stringify(res, null, 1));
  if (a.out) writeJson(resolve(a.out), res);
}

const commands: Record<string, (a: Record<string, string>) => Promise<void> | void> = {
  embed: cmdEmbed, detect: cmdDetect, fp: cmdFp, timing: cmdTiming, merge: cmdMerge,
};

/** --jobs N: re-run this command as N shard processes, then merge their outputs. */
async function fanOut(cmd: string, a: Record<string, string>): Promise<void> {
  const n = Number(a.jobs);
  const base = process.argv.slice(2).filter((_, i, arr) => !(arr[i] === '--jobs' || arr[i - 1] === '--jobs'));
  const runs = Array.from({ length: n }, (_, i) =>
    new Promise<void>((res, rej) => {
      const child = spawn(process.execPath, [...process.execArgv, __filename, ...base, '--shard', `${i}/${n}`], { stdio: 'inherit' });
      child.on('exit', (code) => (code === 0 ? res() : rej(new Error(`shard ${i} exited ${code}`))));
    }),
  );
  await Promise.all(runs);
  cmdMerge({ dir: a.out });
  for (const f of readdirSync(resolve(a.out))) if (/^(manifest|results)\..+of.+\.json$/.test(f)) unlinkSync(join(resolve(a.out), f));
}

/**
 * Calibration only: --ladderA / --ladderB replace the frozen ladders in this
 * process so candidate strengths can be scanned without editing wm-core.
 */
function applyLadderOverride(a: Record<string, string>) {
  for (const [k, arr] of [['ladderA', LADDER_A], ['ladderB', LADDER_B]] as const) {
    if (!a[k]) continue;
    const v = a[k].split(',').map(Number);
    (arr as number[]).splice(0, arr.length, ...v);
    console.log(`ladder override ${k}=${v.join(',')}`);
  }
}

const cmd = process.argv[2];
if (!commands[cmd]) {
  console.error('usage: runner.ts embed|detect|fp|timing|merge [--options]');
  process.exit(2);
}
const parsed = args();
applyLadderOverride(parsed);
const run = parsed.jobs && !parsed.shard && ['embed', 'detect', 'fp'].includes(cmd) ? fanOut(cmd, parsed) : commands[cmd](parsed);
Promise.resolve(run).catch((e) => {
  console.error(e);
  process.exit(1);
});
