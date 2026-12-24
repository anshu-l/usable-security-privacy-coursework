// Mutation fuzz of wm-core's byte parsers on REAL JPEG / PNG / WebP headers
// (plus a HEIC-shaped file built around the JPEG's EXIF block).
//   tsx src/fuzz-meta.ts [--iters 5000] [--dir out/exp/fuzz]
// Fails (exit 1) if any parser throws, returns an out-of-range value, or one
// call takes more than 250 ms (a hang). Deterministic: seeded xoshiro.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { estimateJpegQuality, readExifOrientation, readMetadata, xoshiro128ss } from '../../packages/wm-core/src';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.indexOf('--' + k) >= 0 ? argv[argv.indexOf('--' + k) + 1] : d);
const iters = Number(opt('iters', '5000'));
const dir = resolve(opt('dir', join(__dirname, '..', 'out', 'exp', 'fuzz')));

const seeds = readdirSync(dir).map((f) => ({ name: f, bytes: new Uint8Array(readFileSync(join(dir, f))) }));
const jpg = seeds.find((s) => s.name.endsWith('.jpg'));
if (jpg) {
  // HEIC-shaped: ftyp box + filler + "Exif\0\0" + the JPEG's TIFF block.
  const i = jpg.bytes.findIndex((_, k) => jpg.bytes[k] === 0x45 && jpg.bytes[k + 1] === 0x78 && jpg.bytes[k + 2] === 0x69 && jpg.bytes[k + 3] === 0x66);
  const tiff = jpg.bytes.subarray(i, i + 600);
  const ftyp = [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31, 0x68, 0x65, 0x69, 0x63];
  seeds.push({ name: 'd.heic', bytes: new Uint8Array([...ftyp, ...new Uint8Array(200), 0, 0, 0, 6, ...tiff]) });
}

const g = xoshiro128ss(0x5eed);
function mutate(src: Uint8Array): Uint8Array {
  let b = src.slice(0, Math.min(src.length, 70000));
  const n = 1 + g.below(6);
  for (let k = 0; k < n; k++) {
    const op = g.below(7);
    const at = g.below(Math.max(1, Math.min(b.length, 4096)));
    if (op === 0) b[at] = g.below(256);
    else if (op === 1) b[at] ^= 1 << g.below(8);
    else if (op === 2) b = b.slice(0, g.below(b.length + 1));
    else if (op === 3) { const x = new Uint8Array(b.length + 8); x.set(b.subarray(0, at)); for (let j = 0; j < 8; j++) x[at + j] = g.below(256); x.set(b.subarray(at), at + 8); b = x; }
    else if (op === 4 && b.length > 8) { const cut = Math.min(at, b.length - 4); const x = new Uint8Array(b.length - 4); x.set(b.subarray(0, cut)); x.set(b.subarray(cut + 4), cut); b = x; }
    else if (op === 5) { const v = [0, 1, 0xff, 0x7f, 0x80, 0xffff][g.below(6)]; b[at] = v & 255; if (at + 1 < b.length) b[at + 1] = (v >> 8) & 255; if (at + 3 < b.length) { b[at + 2] = 255; b[at + 3] = 255; } }
    else { const o = seeds[g.below(seeds.length)].bytes; const s = g.below(Math.min(o.length, 4096)); const piece = o.subarray(s, s + 32); if (piece.length <= b.length) b.set(piece, Math.max(0, Math.min(at, b.length - piece.length))); }
  }
  return b;
}

let calls = 0, worst = 0, bad = 0;
for (const s of seeds) {
  for (let i = 0; i < iters; i++) {
    const m = i === 0 ? s.bytes : mutate(s.bytes);
    const t = performance.now();
    try {
      const o = readExifOrientation(m);
      const md = readMetadata(m);
      const q = estimateJpegQuality(m);
      if (!(o >= 1 && o <= 8) || !['jpeg', 'png', 'webp', 'heic', 'unknown'].includes(md.format) || !(q === null || (q >= 1 && q <= 100))) throw new Error(`bad value ${o} ${md.format} ${q}`);
    } catch (e) {
      bad++;
      console.error('FAIL', s.name, i, e);
    }
    const dt = performance.now() - t;
    worst = Math.max(worst, dt);
    if (dt > 250) { bad++; console.error('SLOW', s.name, i, dt); }
    calls++;
  }
}
console.log(`fuzz: ${calls} mutated inputs over ${seeds.length} real seeds (${seeds.map((s) => s.name).join(', ')}), failures ${bad}, worst call ${worst.toFixed(2)} ms`);
process.exit(bad ? 1 : 0);
