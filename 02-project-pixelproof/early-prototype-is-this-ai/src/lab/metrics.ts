/**
 * Evaluation statistics for the lab (SPEC §8.2 tab 2). Pure functions, unit-tested.
 *
 * Definitions (also in docs/EVALUATION_GUIDE.md):
 *  - False-positive rate (headline number): real photos called "Signs of AI found".
 *  - Detection rate: AI images called "Signs of AI found".
 *  - Can't-tell rate: images called "Can't tell".
 *  - Accuracy: AI→Signs plus real→No signs, over all images ("Can't tell" counts as not correct).
 *  - AUC: probability that a random AI image scores higher than a random real one (0.5 = chance).
 *  - Intervals: 95 % Wilson score intervals.
 */
import { combine, type CombineInput } from '../engine/combine';
import type { Thresholds } from '../engine/config';
import type { Verdict } from '../shared/types';

export type Label = 'ai' | 'real';

export interface Interval {
  readonly k: number;
  readonly n: number;
  /** k / n, or null when n = 0. */
  readonly rate: number | null;
  readonly low: number | null;
  readonly high: number | null;
}

/** 95 % Wilson score interval for k successes out of n. */
export function wilson(k: number, n: number, z = 1.96): Interval {
  if (n === 0) return { k, n, rate: null, low: null, high: null };
  const p = k / n;
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { k, n, rate: p, low: Math.max(0, centre - margin), high: Math.min(1, centre + margin) };
}

/** Area under the ROC curve via the Mann–Whitney statistic (ties count half). Null if a class is empty. */
export function auc(items: readonly { readonly label: Label; readonly score: number }[]): number | null {
  const ai = items.filter((i) => i.label === 'ai').map((i) => i.score);
  const real = items.filter((i) => i.label === 'real').map((i) => i.score);
  if (ai.length === 0 || real.length === 0) return null;
  // Rank-based: O(n log n).
  const all = [...ai.map((s) => ({ s, ai: true })), ...real.map((s) => ({ s, ai: false }))].sort((a, b) => a.s - b.s);
  let rankSumAi = 0;
  for (let i = 0; i < all.length; ) {
    let j = i;
    while (j + 1 < all.length && all[j + 1]?.s === all[i]?.s) j++;
    const averageRank = (i + j + 2) / 2; // ranks are 1-based
    for (let t = i; t <= j; t++) if (all[t]?.ai) rankSumAi += averageRank;
    i = j + 1;
  }
  const u = rankSumAi - (ai.length * (ai.length + 1)) / 2;
  return u / (ai.length * real.length);
}

/** Verdict from one score and two thresholds (no stability rules). */
export function thresholdVerdict(score: number, ai: number, real: number): Verdict {
  if (score >= ai) return 'SIGNS';
  if (score <= real) return 'NO_SIGNS';
  return 'CANT_TELL';
}

/** Hard majority vote: each model votes AI at score ≥ 0.5; a tie is "Can't tell". */
export function majorityVerdict(scores: readonly number[]): Verdict {
  if (scores.length === 0) return 'ERROR';
  const aiVotes = scores.filter((s) => s >= 0.5).length;
  const realVotes = scores.length - aiVotes;
  if (aiVotes > realVotes) return 'SIGNS';
  if (realVotes > aiVotes) return 'NO_SIGNS';
  return 'CANT_TELL';
}

export interface Outcome {
  readonly label: Label;
  readonly verdict: Verdict;
}

export interface Rates {
  readonly total: number;
  readonly falsePositive: Interval;
  readonly detection: Interval;
  readonly realCantTell: Interval;
  readonly aiCantTell: Interval;
  readonly cantTell: Interval;
  readonly missed: Interval;
  readonly accuracy: Interval;
  readonly errors: number;
}

export function rates(outcomes: readonly Outcome[]): Rates {
  const valid = outcomes.filter((o) => o.verdict !== 'ERROR');
  const real = valid.filter((o) => o.label === 'real');
  const ai = valid.filter((o) => o.label === 'ai');
  const count = (list: readonly Outcome[], verdict: Verdict): number => list.filter((o) => o.verdict === verdict).length;
  const correct = count(ai, 'SIGNS') + count(real, 'NO_SIGNS');
  return {
    total: valid.length,
    falsePositive: wilson(count(real, 'SIGNS'), real.length),
    detection: wilson(count(ai, 'SIGNS'), ai.length),
    realCantTell: wilson(count(real, 'CANT_TELL'), real.length),
    aiCantTell: wilson(count(ai, 'CANT_TELL'), ai.length),
    cantTell: wilson(count(valid, 'CANT_TELL'), valid.length),
    missed: wilson(count(ai, 'NO_SIGNS'), ai.length),
    accuracy: wilson(correct, valid.length),
    errors: outcomes.length - valid.length,
  };
}

// ---------------------------------------------------------------------------
// Split by original image, and threshold selection
// ---------------------------------------------------------------------------

/** Deterministic 32-bit hash (FNV-1a) of a string, mixed with a seed. */
function hash(text: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Splits items 50/50 by group (original_id, or the file-name stem), so all copies of one
 * original land in the same half. Deterministic for a given seed.
 */
export function splitByGroup<T>(items: readonly T[], groupOf: (item: T) => string, seed: number): { a: T[]; b: T[] } {
  const groups = [...new Set(items.map(groupOf))].sort((x, y) => hash(x, seed) - hash(y, seed) || (x < y ? -1 : 1));
  const inA = new Set(groups.slice(0, Math.ceil(groups.length / 2)));
  return {
    a: items.filter((item) => inA.has(groupOf(item))),
    b: items.filter((item) => !inA.has(groupOf(item))),
  };
}

/** File-name stem without folder and extension: "real/cat_01.jpg" → "cat_01". */
export function fileStem(path: string): string {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export interface ThresholdChoice {
  readonly ai: number;
  readonly real: number;
  /** False-positive and miss rates achieved on the calibration half. */
  readonly calibrationFalsePositive: number | null;
  readonly calibrationMissed: number | null;
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Chooses thresholds on calibration data (SPEC §8.2):
 *  - ai: the lowest threshold at which at most `maxFalsePositive` of real images score ≥ it;
 *  - real: the highest threshold at which at most `maxMissed` of AI images score ≤ it;
 *  - real is kept below ai (a "Can't tell" zone always remains).
 */
export function chooseThresholds(
  items: readonly { readonly label: Label; readonly score: number }[],
  maxFalsePositive: number,
  maxMissed: number,
): ThresholdChoice {
  const real = items.filter((i) => i.label === 'real').map((i) => i.score);
  const ai = items.filter((i) => i.label === 'ai').map((i) => i.score);
  const candidates = [...new Set([0, 1, ...items.map((i) => round3(i.score)), ...items.map((i) => round3(i.score + 0.001))])]
    .filter((c) => c >= 0 && c <= 1)
    .sort((x, y) => x - y);
  const fpAt = (t: number): number | null => (real.length === 0 ? null : real.filter((s) => s >= t).length / real.length);
  const missAt = (t: number): number | null => (ai.length === 0 ? null : ai.filter((s) => s <= t).length / ai.length);

  // Never 0: a threshold of 0 would call everything AI and leave no "Can't tell" zone.
  const aiThreshold = Math.max(0.01, candidates.find((t) => (fpAt(t) ?? 0) <= maxFalsePositive) ?? 1);
  const realCandidates = candidates.filter((t) => (missAt(t) ?? 0) <= maxMissed);
  let realThreshold = realCandidates.length > 0 ? (realCandidates.at(-1) ?? 0) : 0;
  if (realThreshold >= aiThreshold) realThreshold = Math.max(0, round3(aiThreshold - 0.01));
  return {
    ai: aiThreshold,
    real: realThreshold,
    calibrationFalsePositive: fpAt(aiThreshold),
    calibrationMissed: missAt(realThreshold),
  };
}

/** Re-runs the product's decision logic with other thresholds (for honest half-B reporting). */
export function recombine(input: Omit<CombineInput, 'thresholds'>, thresholds: Thresholds): Verdict {
  return combine({ ...input, thresholds }).verdict;
}
