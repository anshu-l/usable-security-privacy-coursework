// Re-registration of a watermarked photo inside a larger image (screenshots of
// a photo on a phone screen: letterbox bars, status bar, action bar, chat
// bubble). The v1 grid is anchored to the photo's own edges, so detect() must
// be given exactly the photo rectangle. This module proposes candidate
// rectangles blindly and refines their edges to sub-pixel accuracy with the
// blind lattice-fit statistic of scheme B (no CRC involved, so refinement does
// not add false-positive opportunities; only the final decode attempts do).

import type { RgbaImage } from './api';
import { LUMA_B, LUMA_G, LUMA_R } from './constants';

/** Real-valued rectangle in source pixels: [x0, x1) × [y0, y1). */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A proposed photo rectangle and how far to trust its edges. */
export interface PhotoRectCandidate {
  rect: Rect;
  /** 'flat': letterbox bars (refined); 'texture': busier UI (decoded as proposed only, its edges are too uncertain to search). */
  kind: 'flat' | 'texture';
  /** All four edges were snapped to a perfectly constant bar (lossless screenshot): ±1 px search suffices. */
  exact: boolean;
}

/** Minimum photo side in source pixels; smaller things are icons, not photos. */
export const RESYNC_MIN_SIDE = 192;
/** A pixel is "textured" when the luma step to its left or upper neighbour exceeds this. */
const TEXTURE_STEP = 2;
/** Row/column counts as photo content when this fraction of its pixels is textured. */
const TEXTURE_FRACTION = 0.12;
/** Gaps shorter than this inside a textured run (smooth sky rows, black bars in the photo) are bridged. */
const BRIDGE = 16;
/** Edge snapping window around the textured-run boundary. */
const SNAP = 12;

function lumaBytes(img: RgbaImage): Uint8Array {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  const d = img.data;
  for (let i = 0, p = 0; i < n; i++, p += 4) out[i] = (LUMA_R * d[p] + LUMA_G * d[p + 1] + LUMA_B * d[p + 2] + 0.5) | 0;
  return out;
}

interface Run {
  from: number;
  to: number; // exclusive
}

function runsOf(flags: Uint8Array, minLen: number): Run[] {
  const runs: Run[] = [];
  let start = -1;
  let lastOn = -1;
  for (let i = 0; i <= flags.length; i++) {
    const on = i < flags.length && flags[i] === 1;
    if (on) {
      if (start < 0) start = i;
      lastOn = i;
    } else if (start >= 0 && (i === flags.length || i - lastOn > BRIDGE)) {
      if (lastOn + 1 - start >= minLen) runs.push({ from: start, to: lastOn + 1 });
      start = -1;
    }
  }
  return runs;
}

/**
 * Mean absolute luma step across the edge between line k-1 and line k, over
 * the middle 60% of the perpendicular span. Peaks exactly at a pasted photo's
 * border (background colour → photo).
 */
function stepStrength(luma: Uint8Array, w: number, vertical: boolean, k: number, s0: number, s1: number): number {
  let acc = 0;
  let n = 0;
  const lo = s0 + Math.floor((s1 - s0) * 0.2);
  const hi = s1 - Math.floor((s1 - s0) * 0.2);
  for (let t = lo; t < hi; t++) {
    const a = vertical ? luma[(k - 1) * w + t] : luma[t * w + k - 1];
    const b = vertical ? luma[k * w + t] : luma[t * w + k];
    acc += Math.abs(a - b);
    n++;
  }
  return n ? acc / n : 0;
}

function snap(luma: Uint8Array, w: number, vertical: boolean, near: number, limit: number, s0: number, s1: number): number {
  let best = near;
  let bestV = -1;
  for (let k = Math.max(1, near - SNAP); k <= Math.min(limit - 1, near + SNAP); k++) {
    const v = stepStrength(luma, w, vertical, k, s0, s1);
    if (v > bestV) {
      bestV = v;
      best = k;
    }
  }
  return best;
}

/** Max-min luma range (central 60% of the line) up to which a row/column is background. */
const FLAT_TOL = 4;
const FLAT_BRIDGE = 8;

function flatRuns(range: Float64Array | Uint8Array, minLen: number): Run[] {
  const runs: Run[] = [];
  let start = -1;
  let lastOn = -1;
  for (let i = 0; i <= range.length; i++) {
    const on = i < range.length && range[i] > FLAT_TOL;
    if (on) {
      if (start < 0) start = i;
      lastOn = i;
    } else if (start >= 0 && (i === range.length || i - lastOn > FLAT_BRIDGE)) {
      if (lastOn + 1 - start >= minLen) runs.push({ from: start, to: lastOn + 1 });
      start = -1;
    }
  }
  return runs;
}

/**
 * Letterboxed photo: rows / columns whose central span is (almost) one colour
 * are bars. Exact at integer pixels because screenshots paste the photo at an
 * integer offset. Returns null when no bars exist.
 */
function flatRect(luma: Uint8Array, w: number, h: number): { rect: Rect; exact: boolean } | null {
  const x0 = Math.floor(w * 0.2), x1 = Math.ceil(w * 0.8);
  const rowRange = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    let lo = 255, hi = 0;
    for (let x = x0; x < x1; x++) {
      const v = luma[y * w + x];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    rowRange[y] = hi - lo;
  }
  const rr = flatRuns(rowRange, RESYNC_MIN_SIDE).sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  if (!rr) return null;
  const y0 = rr.from + Math.floor((rr.to - rr.from) * 0.2), y1 = rr.to - Math.floor((rr.to - rr.from) * 0.2);
  const colRange = new Uint8Array(w);
  for (let x = 0; x < w; x++) {
    let lo = 255, hi = 0;
    for (let y = y0; y < y1; y++) {
      const v = luma[y * w + x];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    colRange[x] = hi - lo;
  }
  const cr = flatRuns(colRange, RESYNC_MIN_SIDE).sort((a, b) => b.to - b.from - (a.to - a.from))[0];
  if (!cr) return null;
  if (cr.from === 0 && rr.from === 0 && cr.to === w && rr.to === h) return null;
  return exactEdges(luma, w, h, { x0: cr.from, y0: rr.from, x1: cr.to, y1: rr.to });
}

/** Mean |luma − c| over the central 60% of line k (a row when `row`, else a column), within [s0, s1). */
function lineDeviation(luma: Uint8Array, w: number, row: boolean, k: number, s0: number, s1: number, c: number): number {
  const lo = s0 + Math.floor((s1 - s0) * 0.2), hi = s1 - Math.floor((s1 - s0) * 0.2);
  let acc = 0;
  for (let t = lo; t < hi; t++) acc += Math.abs((row ? luma[k * w + t] : luma[t * w + k]) - c);
  return acc / Math.max(1, hi - lo);
}

/**
 * The tolerant bar test (FLAT_TOL) is off by a few pixels when the photo's
 * first/last line is dark and close to the bar colour. If the bar is a perfect
 * constant (lossless screenshot), move every edge to the first line that
 * deviates from that constant, however far (smooth sky at the top of a photo).
 * Lossy bars have no perfectly constant line and are left alone; refineRect covers them.
 */
function exactEdges(luma: Uint8Array, w: number, h: number, r: Rect): { rect: Rect; exact: boolean } {
  const out = { ...r };
  let exact = true;
  const edges: { key: keyof Rect; row: boolean; outward: number }[] = [
    { key: 'y0', row: true, outward: -1 }, { key: 'y1', row: true, outward: 1 },
    { key: 'x0', row: false, outward: -1 }, { key: 'x1', row: false, outward: 1 },
  ];
  for (const e of edges) {
    const pos = r[e.key];
    const limit = e.row ? h : w;
    const s0 = e.row ? r.x0 : r.y0, s1 = e.row ? r.x1 : r.y1;
    const mid = (s0 + s1) >> 1;
    // Reference = first perfectly constant line walking outwards (up to EXACT_REACH lines), i.e. a bar line.
    let ref = -1;
    let c = 0;
    for (let i = 1; i <= EXACT_REACH; i++) {
      const k = e.outward < 0 ? pos - i : pos - 1 + i;
      if (k < 0 || k >= limit) break;
      const v = e.row ? luma[k * w + mid] : luma[mid * w + k];
      if (lineDeviation(luma, w, e.row, k, s0, s1, v) === 0) {
        ref = k;
        c = v;
        break;
      }
    }
    if (ref < 0) {
      // Edges on the image border have nothing outside them and are exact by construction.
      if (pos > 0 && pos < limit) exact = false;
      continue;
    }
    // First photo line = first line walking inwards from the reference that deviates from c.
    const inward = -e.outward;
    let k = ref;
    while (k + inward >= 0 && k + inward < limit) {
      k += inward;
      if (lineDeviation(luma, w, e.row, k, s0, s1, c) > 0.2) break;
    }
    // k is the first deviating line; the exclusive edge is k (north/west) or k + 1 (south/east).
    out[e.key] = e.outward < 0 ? k : k + 1;
  }
  return { rect: out, exact };
}

const EXACT_REACH = 400;

/**
 * Up to `max` candidate photo rectangles (integer edges), largest first: first
 * the letterbox (flat bar) rectangle, then texture-based ones (photo inside a
 * chat bubble or a busier UI). The full image is never proposed (the caller
 * already tried it). Cheap: a few passes over a luma copy.
 */
export function findPhotoRects(img: RgbaImage, max: number): PhotoRectCandidate[] {
  const w = img.width, h = img.height;
  if (w < RESYNC_MIN_SIDE || h < RESYNC_MIN_SIDE || w * h > 64e6) return [];
  const luma = lumaBytes(img);
  const out: PhotoRectCandidate[] = [];
  const flat = flatRect(luma, w, h);
  if (flat) out.push({ rect: flat.rect, kind: 'flat', exact: flat.exact });
  const rowTex = new Uint8Array(h);
  for (let y = 1; y < h; y++) {
    let c = 0;
    const b = y * w;
    for (let x = 1; x < w; x++) {
      const v = luma[b + x];
      if (Math.abs(v - luma[b + x - 1]) > TEXTURE_STEP || Math.abs(v - luma[b - w + x]) > TEXTURE_STEP) c++;
    }
    rowTex[y] = c >= TEXTURE_FRACTION * w ? 1 : 0;
  }
  rowTex[0] = rowTex[1];
  const rowRuns = runsOf(rowTex, RESYNC_MIN_SIDE).sort((a, b) => b.to - b.from - (a.to - a.from));
  for (const rr of rowRuns.slice(0, max)) {
    const colTex = new Uint8Array(w);
    for (let x = 1; x < w; x++) {
      let c = 0;
      for (let y = rr.from + 1; y < rr.to; y++) {
        const v = luma[y * w + x];
        if (Math.abs(v - luma[y * w + x - 1]) > TEXTURE_STEP || Math.abs(v - luma[(y - 1) * w + x]) > TEXTURE_STEP) c++;
      }
      colTex[x] = c >= TEXTURE_FRACTION * (rr.to - rr.from) ? 1 : 0;
    }
    colTex[0] = colTex[1];
    const colRuns = runsOf(colTex, RESYNC_MIN_SIDE).sort((a, b) => b.to - b.from - (a.to - a.from));
    if (!colRuns.length) continue;
    const cr = colRuns[0];
    // Snap each edge to the strongest step nearby, measured on the middle of the other axis.
    const y0 = rr.from === 0 ? 0 : snap(luma, w, true, rr.from, h, cr.from, cr.to);
    const y1 = rr.to >= h ? h : snap(luma, w, true, rr.to, h, cr.from, cr.to);
    const x0 = cr.from === 0 ? 0 : snap(luma, w, false, cr.from, w, y0, y1);
    const x1 = cr.to >= w ? w : snap(luma, w, false, cr.to, w, y0, y1);
    if (x1 - x0 < RESYNC_MIN_SIDE || y1 - y0 < RESYNC_MIN_SIDE) continue;
    if (x0 === 0 && y0 === 0 && x1 === w && y1 === h) continue;
    if (out.some((o) => Math.abs(o.rect.x0 - x0) + Math.abs(o.rect.x1 - x1) + Math.abs(o.rect.y0 - y0) + Math.abs(o.rect.y1 - y1) < 8)) continue;
    out.push({ rect: { x0, y0, x1, y1 }, kind: 'texture', exact: false });
  }
  return out.slice(0, max);
}

/**
 * Maximises a CRC-free registration score (higher is better). The score peak
 * is narrower than a screen pixel, so a gradient search from a 1 px error sees
 * nothing: the edge pairs (y0,y1) and (x0,x1) are searched exhaustively over
 * ±radius integer pixels (25 evaluations a pair at radius 2, alternating twice), then every
 * free edge is polished with ±0.5 and ±0.25 coordinate steps. Edges on the
 * image boundary are not moved.
 */
export function refineRect(start: Rect, bounds: { w: number; h: number }, score: (r: Rect) => number, radius = 2): { rect: Rect; score: number } {
  let best = { ...start };
  let bestS = score(best);
  const free = {
    x0: start.x0 > 0, x1: start.x1 < bounds.w, y0: start.y0 > 0, y1: start.y1 < bounds.h,
  };
  const valid = (r: Rect) =>
    r.x0 >= 0 && r.y0 >= 0 && r.x1 <= bounds.w && r.y1 <= bounds.h && r.x1 - r.x0 >= RESYNC_MIN_SIDE && r.y1 - r.y0 >= RESYNC_MIN_SIDE;
  const pairs: [keyof Rect, keyof Rect][] = [['y0', 'y1'], ['x0', 'x1']];
  for (let round = 0; round < 2; round++) {
    let moved = false;
    for (const [ka, kb] of pairs) {
      const base = { ...best };
      for (let da = free[ka] ? -radius : 0; da <= (free[ka] ? radius : 0); da++) {
        for (let db = free[kb] ? -radius : 0; db <= (free[kb] ? radius : 0); db++) {
          if (da === 0 && db === 0) continue;
          const cand = { ...base, [ka]: base[ka] + da, [kb]: base[kb] + db };
          if (!valid(cand)) continue;
          const sc = score(cand);
          if (sc > bestS) {
            best = cand;
            bestS = sc;
            moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }
  const keys: (keyof Rect)[] = ['x0', 'x1', 'y0', 'y1'];
  for (const st of [0.5, 0.25]) {
    for (const k of keys) {
      if (!free[k]) continue;
      for (const dir of [-st, st]) {
        const cand = { ...best, [k]: best[k] + dir };
        if (!valid(cand)) continue;
        const sc = score(cand);
        if (sc > bestS) {
          best = cand;
          bestS = sc;
        }
      }
    }
  }
  return { rect: best, score: bestS };
}
