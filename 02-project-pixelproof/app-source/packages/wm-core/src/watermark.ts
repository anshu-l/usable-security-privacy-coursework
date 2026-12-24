// Embed and blind detect for schemes A (threshold on red) and B (dither QIM on
// luma). Both share plane → DCT block → DWT subbands, payload, permutation,
// repetition and the soft-decision ladder decoder. PRD section 8.

import type { DetectResult, EmbedOptions, RgbaImage, SchemeId } from './api';
import {
  A_MAX_MOVE, A_SOFT_CLIP, BLOCK_SIZE, DEFAULT_SCHEME, DITHER_SEED, F_RATIO, LADDER_A, LADDER_B, LUMA_B, LUMA_G, LUMA_R,
  RESYNC_RECTS, GAIN_COARSE_STRIDE, GAIN_GRID, GAIN_MAX_STEP, GAIN_MIN_SCORE, GAIN_MIN_STEP, GAIN_NOMINAL_TOL, GAIN_PEAKS, GAIN_SUPPRESS,
  MIN_SHORT_EDGE, PAYLOAD_BITS, PERM_SEED, REPETITION, SLOT_COUNT, SUBBAND_SIZE, USED_SLOTS, WM_VERSION, WORK_SIZE,
} from './constants';
import { dct2Block, idct2Padded } from './dct';
import { dwt2, idwt2, type Subbands } from './dwt';
import { buildCodeword, parseCodeword, whiten, whiteningBits } from './payload';
import { seededPermutation, xoshiro128ss } from './prng';
import { findPhotoRects, refineRect, type Rect } from './resync';
import { addUpsampled, applySeparable, areaPlane, toBanded, upDownOperator, type Banded } from './resample';

const SUB = SUBBAND_SIZE * SUBBAND_SIZE;

interface SlotTables {
  /** Coefficient index in cH1∪cV1 (0..32767) for slot s = bit·R + r. */
  coef: Int32Array;
  /** Dither fraction u ∈ [-0.5, 0.5) per slot; d = u·Δ. */
  dither: Float64Array;
}

let slots: SlotTables | null = null;

export function slotTables(): SlotTables {
  if (slots) return slots;
  const perm = seededPermutation(PERM_SEED, SLOT_COUNT);
  const coef = perm.slice(0, USED_SLOTS);
  const g = xoshiro128ss(DITHER_SEED);
  const dither = new Float64Array(USED_SLOTS);
  for (let s = 0; s < USED_SLOTS; s++) dither[s] = g.nextFloat() - 0.5;
  slots = { coef, dither };
  return slots;
}

export function ladder(scheme: SchemeId): readonly number[] {
  return scheme === 'A' ? LADDER_A : LADDER_B;
}

/** Working plane (WORK_SIZE²) of an image: red for A, Rec. 601 luma for B. */
export function workingPlane(img: RgbaImage, scheme: SchemeId, region?: Rect): Float64Array {
  return scheme === 'A'
    ? areaPlane(img, WORK_SIZE, WORK_SIZE, 1, 0, 0, region)
    : areaPlane(img, WORK_SIZE, WORK_SIZE, LUMA_R, LUMA_G, LUMA_B, region);
}

export function analyzePlane(plane: Float64Array): Subbands {
  return dwt2(dct2Block(plane, WORK_SIZE, BLOCK_SIZE), BLOCK_SIZE);
}

/** Slot values (USED_SLOTS) read from the subbands in slot order. */
export function readSlots(b: Subbands): Float64Array {
  const { coef } = slotTables();
  const out = new Float64Array(USED_SLOTS);
  for (let s = 0; s < USED_SLOTS; s++) {
    const k = coef[s];
    out[s] = k < SUB ? b.cH[k] : b.cV[k - SUB];
  }
  return out;
}

function qimLattice(c: number, d: number, bit: number, delta: number): number {
  const off = d + (bit * delta) / 2;
  return delta * Math.round((c - off) / delta) + off;
}

/** New slot value for one bit at one strength. */
export function modulate(scheme: SchemeId, c: number, bit: number, strength: number, ditherU: number): number {
  if (scheme === 'A') {
    const T = strength;
    const F = F_RATIO * T;
    const sign = c < 0 ? -1 : 1;
    const m = Math.abs(c);
    if (bit === 0) return m > T - F && m - (T - F) <= A_MAX_MOVE * T ? sign * (T - F) : c;
    return m < T + F ? sign * (T + F) : c;
  }
  return qimLattice(c, ditherU * strength, bit, strength);
}

/** Soft value of a slot: > 0 votes for bit 1. */
export function softValue(scheme: SchemeId, c: number, strength: number, ditherU: number): number {
  if (scheme === 'A') {
    const v = Math.abs(c) - strength;
    const clip = A_SOFT_CLIP * strength;
    return v > clip ? clip : v < -clip ? -clip : v;
  }
  // Position within the Δ-periodic lattice: 0 = lattice of bit 0, 0.5 = bit 1.
  const t0 = (c - ditherU * strength) / strength;
  const frac = t0 - Math.floor(t0);
  const dist0 = Math.min(frac, 1 - frac);
  const dist1 = Math.abs(frac - 0.5);
  return dist0 - dist1;
}

const compCache = new Map<string, { mx: Banded; my: Banded }>();

function compensator(w: number, h: number): { mx: Banded; my: Banded } {
  const key = w + 'x' + h;
  let c = compCache.get(key);
  if (!c) {
    c = { mx: toBanded(upDownOperator(WORK_SIZE, w), WORK_SIZE), my: toBanded(upDownOperator(WORK_SIZE, h), WORK_SIZE) };
    if (compCache.size > 8) compCache.clear();
    compCache.set(key, c);
  }
  return c;
}

/** Richardson iterations so that AreaDown(BilinearUp(d)) ≈ target. */
const COMPENSATION_ITERATIONS = 4;

function precompensate(target: Float64Array, w: number, h: number): Float64Array {
  const { mx, my } = compensator(w, h);
  const d = Float64Array.from(target);
  for (let it = 0; it < COMPENSATION_ITERATIONS; it++) {
    const seen = applySeparable(d, mx, my);
    for (let i = 0; i < d.length; i++) d[i] += target[i] - seen[i];
  }
  return d;
}

export class TooSmallError extends Error {
  constructor() {
    super('too-small');
    this.name = 'TooSmallError';
  }
}

export function embed(img: RgbaImage, photoId: string, opts: EmbedOptions): RgbaImage {
  const scheme = opts.scheme ?? DEFAULT_SCHEME;
  const lad = ladder(scheme);
  if (!(Number.isInteger(opts.rung) && opts.rung >= 0 && opts.rung < lad.length)) throw new RangeError('rung out of range');
  if (Math.min(img.width, img.height) < MIN_SHORT_EDGE) throw new TooSmallError();
  const strength = lad[opts.rung];
  const bits = whiten(buildCodeword(photoId, WM_VERSION));
  const { coef, dither } = slotTables();

  const plane = workingPlane(img, scheme);
  const bands = analyzePlane(plane);
  // Work on the change only: idwt and idct are linear.
  const delta: Subbands = {
    size: SUBBAND_SIZE,
    cA: new Float64Array(SUB),
    cH: new Float64Array(SUB),
    cV: new Float64Array(SUB),
    cD: new Float64Array(SUB),
  };
  for (let s = 0; s < USED_SLOTS; s++) {
    const k = coef[s];
    const bit = bits[(s / REPETITION) | 0];
    if (k < SUB) {
      const c = bands.cH[k];
      delta.cH[k] = modulate(scheme, c, bit, strength, dither[s]) - c;
    } else {
      const c = bands.cV[k - SUB];
      delta.cV[k - SUB] = modulate(scheme, c, bit, strength, dither[s]) - c;
    }
  }
  const target = idct2Padded(idwt2(delta), BLOCK_SIZE, WORK_SIZE);
  const diff = precompensate(target, img.width, img.height);
  return addUpsampled(img, diff, WORK_SIZE, WORK_SIZE, scheme === 'A' ? 1 : 7);
}

export interface RungTrace {
  /** Ladder index (for a gain candidate: the nearest ladder rung). */
  rung: number;
  /** Δ (or T) actually used to decode; differs from the ladder value for gain candidates. */
  strength: number;
  /** strength / ladder[rung]; 1 for the nominal rungs. */
  gain: number;
  crcOk: boolean;
  version: number;
  photoId: string;
  accepted: boolean;
  /** Per-slot hard-decision error rate vs this rung's own re-encoded codeword. */
  bitErrorRate: number;
  /**
   * Soft margins vs the re-encoded codeword: per bit, the mean signed soft
   * value of its R slots (+0.5 = every slot exactly on the right lattice,
   * 0 = undecided). `minBitMargin` is the weakest bit, `meanBitMargin` the
   * average over the 100 bits.
   */
  minBitMargin: number;
  meanBitMargin: number;
}

export interface DetectDetail extends DetectResult {
  /** Estimated effective gain of the winning candidate (1 = nominal ladder). */
  gain: number | null;
  /** Photo rectangle (source pixels) the mark was found in when the whole image did not decode; null otherwise. */
  resync: Rect | null;
  rungs: RungTrace[];
  /** When expectedId is given: per-slot error rate at each rung against it. */
  expectedBer: number[] | null;
  /** When expectedId is given: weakest per-bit soft margin at each rung against it. */
  expectedMinMargin: number[] | null;
}

function decodeAt(scheme: SchemeId, slotVals: Float64Array, strength: number): { bits: Uint8Array; hard: Uint8Array; sums: Float64Array } {
  const { dither } = slotTables();
  const w = whiteningBits();
  const bits = new Uint8Array(PAYLOAD_BITS);
  const hard = new Uint8Array(USED_SLOTS);
  const sums = new Float64Array(PAYLOAD_BITS);
  for (let b = 0; b < PAYLOAD_BITS; b++) {
    let sum = 0;
    for (let r = 0; r < REPETITION; r++) {
      const s = b * REPETITION + r;
      const v = softValue(scheme, slotVals[s], strength, dither[s]);
      hard[s] = v > 0 ? 1 : 0;
      sum += v;
    }
    sums[b] = sum;
    bits[b] = (sum > 0 ? 1 : 0) ^ w[b];
  }
  return { bits, hard, sums };
}

/** Per-bit soft margins vs a whitened codeword (see RungTrace). */
function bitMargins(sums: Float64Array, whitenedCodeword: Uint8Array): { min: number; mean: number } {
  let min = Infinity;
  let total = 0;
  for (let b = 0; b < PAYLOAD_BITS; b++) {
    const m = (whitenedCodeword[b] ? sums[b] : -sums[b]) / REPETITION;
    if (m < min) min = m;
    total += m;
  }
  return { min, mean: total / PAYLOAD_BITS };
}

function slotBer(hard: Uint8Array, whitenedCodeword: Uint8Array): number {
  let err = 0;
  for (let s = 0; s < USED_SLOTS; s++) if (hard[s] !== whitenedCodeword[(s / REPETITION) | 0]) err++;
  return err / USED_SLOTS;
}

export interface DetectOptions {
  /** Scheme B only: also try the strongest lattice fits at a continuous Δ' (gain-invariance). Default true. */
  gainSearch?: boolean;
  /**
   * Scheme B only: when the whole image does not decode, look for a photo
   * rectangle inside it (letterboxed screenshot) and decode that. Default true.
   */
  resync?: boolean;
}

/**
 * Scheme B is exactly covariant under a global gain g on the working plane:
 * the dither is d = u·Δ, so g·(Δ(n + u + b/2)) = (gΔ)(n + u + b/2) is the
 * embedder's lattice for Δ' = gΔ with the SAME u. Brightness / contrast /
 * gamma-ish edits therefore only change the effective step. This scores every
 * Δ' on a log grid with the blind lattice-fit statistic
 * S(Δ') = mean cos(4π(c/Δ' − u)) (1 for any marked slot, bit-independent,
 * ≈0 for unmarked data) and returns the best GAIN_PEAKS distinct peaks that
 * are not already a ladder rung. CRC is only checked on those, so the false
 * positive bound is (ladder rungs + GAIN_PEAKS) · 2^-32 per image.
 */
export function gainCandidates(slotVals: Float64Array): { strength: number; score: number }[] {
  const { dither } = slotTables();
  const lo = Math.log(GAIN_MIN_STEP), hi = Math.log(GAIN_MAX_STEP);
  const n = Math.round((hi - lo) / GAIN_GRID) + 1;
  const score = new Float64Array(n);
  const four = 4 * Math.PI;
  const stride = GAIN_COARSE_STRIDE;
  for (let k = 0; k < n; k++) {
    const inv = 1 / Math.exp(lo + k * GAIN_GRID);
    let acc = 0;
    let cnt = 0;
    for (let s = 0; s < USED_SLOTS; s += stride) {
      acc += Math.cos(four * (slotVals[s] * inv - dither[s]));
      cnt++;
    }
    score[k] = acc / cnt;
  }
  const lad = LADDER_B;
  const out: { strength: number; score: number }[] = [];
  const taken = new Uint8Array(n);
  for (let pick = 0; pick < GAIN_PEAKS + lad.length; pick++) {
    let best = -1;
    for (let k = 0; k < n; k++) if (!taken[k] && (best < 0 || score[k] > score[best])) best = k;
    if (best < 0 || score[best] < GAIN_MIN_SCORE) break;
    for (let k = Math.max(0, best - GAIN_SUPPRESS); k <= Math.min(n - 1, best + GAIN_SUPPRESS); k++) taken[k] = 1;
    // Refine on all slots around the coarse peak.
    let bs = -Infinity, bk = best;
    for (let f = -GAIN_SUPPRESS * 4; f <= GAIN_SUPPRESS * 4; f++) {
      const st = Math.exp(lo + best * GAIN_GRID + f * (GAIN_GRID / 4));
      let acc = 0;
      for (let s = 0; s < USED_SLOTS; s++) acc += Math.cos(four * (slotVals[s] / st - dither[s]));
      acc /= USED_SLOTS;
      if (acc > bs) { bs = acc; bk = f; }
    }
    const strength = Math.exp(lo + best * GAIN_GRID + bk * (GAIN_GRID / 4));
    // Skip peaks that are just a nominal rung (already decoded) .
    if (lad.some((d) => Math.abs(strength / d - 1) < GAIN_NOMINAL_TOL)) continue;
    out.push({ strength, score: bs });
    if (out.length >= GAIN_PEAKS) break;
  }
  return out;
}

/** Lattice-fit registration score at the nominal rungs (no CRC): max over ladder of mean cos(4π(c/Δ − u)). */
function registrationScore(slotVals: Float64Array): number {
  const { dither } = slotTables();
  const four = 4 * Math.PI;
  let best = -1;
  for (const d of LADDER_B) {
    const inv = 1 / d;
    let acc = 0;
    let n = 0;
    for (let s = 0; s < USED_SLOTS; s += 2) {
      acc += Math.cos(four * (slotVals[s] * inv - dither[s]));
      n++;
    }
    if (acc / n > best) best = acc / n;
  }
  return best;
}

interface Scan {
  traces: RungTrace[];
  winner: RungTrace | null;
}

/** Decodes one slot vector at every candidate strength (nominal ladder, then gain peaks). */
function scanSlots(
  scheme: SchemeId, slotVals: Float64Array, gainSearch: boolean,
  expectedWord: Uint8Array | null, expectedBer: number[] | null, expectedMinMargin: number[] | null,
): Scan {
  const lad = ladder(scheme);
  const traces: RungTrace[] = [];
  let winner: RungTrace | null = null;
  const tryCands = (cands: { strength: number; rung: number; gain: number }[]) => {
    for (const cand of cands) {
      const { bits, hard, sums } = decodeAt(scheme, slotVals, cand.strength);
      const parsed = parseCodeword(bits);
      const accepted =
        parsed.crcOk && parsed.version === WM_VERSION &&
        parsed.photoId !== '0000000000000000' && parsed.photoId !== 'ffffffffffffffff';
      const reenc = whiten(buildCodeword(parsed.photoId, parsed.version));
      const m = bitMargins(sums, reenc);
      const trace: RungTrace = {
        rung: cand.rung, strength: cand.strength, gain: cand.gain, crcOk: parsed.crcOk, version: parsed.version, photoId: parsed.photoId, accepted,
        bitErrorRate: slotBer(hard, reenc), minBitMargin: m.min, meanBitMargin: m.mean,
      };
      traces.push(trace);
      if (expectedWord && expectedBer && expectedMinMargin) {
        expectedBer.push(slotBer(hard, expectedWord));
        expectedMinMargin.push(bitMargins(sums, expectedWord).min);
      }
      // The first passing candidate fixes the ID. Neighbouring ones often decode
      // the same mark too; report the one with the lowest raw error rate, which
      // is the embedding rung in practice and what protect()'s margin should see.
      if (accepted && (!winner || (parsed.photoId === winner.photoId && trace.bitErrorRate < winner.bitErrorRate))) winner = trace;
    }
  };
  tryCands(lad.map((d, i) => ({ strength: d, rung: i, gain: 1 })));
  // The gain scan (~1.3 M cosines) only runs when the nominal ladder failed.
  if (!winner && scheme === 'B' && gainSearch) {
    tryCands(gainCandidates(slotVals).map((c) => {
      let near = 0;
      for (let i = 1; i < lad.length; i++) if (Math.abs(Math.log(c.strength / lad[i])) < Math.abs(Math.log(c.strength / lad[near]))) near = i;
      return { strength: c.strength, rung: near, gain: c.strength / lad[near] };
    }));
  }
  return { traces, winner };
}

/**
 * Detect with a per-rung trace; the harness uses this, the app uses detect().
 *
 * CRC attempts per image (false-positive bound = attempts · 2^-32):
 * whole image: |ladder| + GAIN_PEAKS = 7; the letterbox rectangle: as found
 * and refined, 7 each; one more texture rectangle as found, 7. That is
 * 7 + 14 + 7 = 28 attempts (at most 35 with RESYNC_RECTS = 2 flat ones),
 * ≤ 8.2e-9 per image, and the extra ones only run when the whole image failed
 * and a candidate rectangle was found.
 */
export function detectDetailed(img: RgbaImage, scheme: SchemeId = DEFAULT_SCHEME, expectedId?: string, opts: DetectOptions = {}): DetectDetail {
  const gainSearch = scheme === 'B' && (opts.gainSearch ?? true);
  const expectedWord = expectedId ? whiten(buildCodeword(expectedId, WM_VERSION)) : null;
  const expectedBer: number[] | null = expectedWord ? [] : null;
  const expectedMinMargin: number[] | null = expectedWord ? [] : null;
  const full = scanSlots(scheme, readSlots(analyzePlane(workingPlane(img, scheme))), gainSearch, expectedWord, expectedBer, expectedMinMargin);
  let { winner } = full;
  const rungs = full.traces;
  let resync: Rect | null = null;
  if (!winner && scheme === 'B' && (opts.resync ?? true)) {
    for (const cand of findPhotoRects(img, RESYNC_RECTS)) {
      const r0 = cand.rect;
      const slotsAt = (r: Rect) => readSlots(analyzePlane(workingPlane(img, scheme, r)));
      let scan = scanSlots(scheme, slotsAt(r0), gainSearch, expectedWord, expectedBer, expectedMinMargin);
      let rect = r0;
      if (!scan.winner && cand.kind === 'flat') {
        const refined = refineRect(r0, { w: img.width, h: img.height }, (r) => registrationScore(slotsAt(r)), cand.exact ? 1 : 2);
        rect = refined.rect;
        scan = scanSlots(scheme, slotsAt(rect), gainSearch, expectedWord, expectedBer, expectedMinMargin);
      }
      if (scan.winner) {
        winner = scan.winner;
        resync = rect;
        break;
      }
    }
  }
  if (winner) {
    return {
      found: true, photoId: winner.photoId, version: winner.version, scheme, rung: winner.rung,
      bitErrorRate: winner.bitErrorRate, gain: winner.gain, resync, rungs, expectedBer, expectedMinMargin,
    };
  }
  return { found: false, photoId: null, version: null, scheme, rung: null, bitErrorRate: null, gain: null, resync: null, rungs, expectedBer, expectedMinMargin };
}

export function detect(img: RgbaImage, scheme: SchemeId = DEFAULT_SCHEME): DetectResult {
  const d = detectDetailed(img, scheme);
  return { found: d.found, photoId: d.photoId, version: d.version, scheme: d.scheme, rung: d.rung, bitErrorRate: d.bitErrorRate, gain: d.gain };
}
