// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Thresholds } from '../../src/engine/config';
import {
  auc,
  chooseThresholds,
  fileStem,
  majorityVerdict,
  rates,
  recombine,
  splitByGroup,
  thresholdVerdict,
  wilson,
  type Outcome,
} from '../../src/lab/metrics';

describe('wilson', () => {
  it('matches textbook values', () => {
    const half = wilson(5, 10);
    expect(half.rate).toBe(0.5);
    expect(half.low).toBeCloseTo(0.2366, 4);
    expect(half.high).toBeCloseTo(0.7634, 4);
    const none = wilson(0, 20);
    expect(none.low).toBe(0);
    expect(none.high).toBeCloseTo(0.1611, 4);
    const all = wilson(40, 40);
    expect(all.high).toBe(1);
    expect(all.low).toBeCloseTo(0.9124, 4);
  });

  it('is empty for n = 0', () => {
    expect(wilson(0, 0)).toEqual({ k: 0, n: 0, rate: null, low: null, high: null });
  });
});

describe('auc', () => {
  const item = (label: 'ai' | 'real', score: number) => ({ label, score });

  it('is 1 for perfect separation, 0 when reversed, 0.5 for ties', () => {
    expect(auc([item('ai', 0.9), item('ai', 0.8), item('real', 0.1), item('real', 0.2)])).toBe(1);
    expect(auc([item('ai', 0.1), item('real', 0.9)])).toBe(0);
    expect(auc([item('ai', 0.5), item('real', 0.5)])).toBe(0.5);
  });

  it('matches the pairwise definition', () => {
    const items = [item('ai', 0.9), item('ai', 0.4), item('ai', 0.4), item('real', 0.4), item('real', 0.2), item('real', 0.6)];
    // pairs (ai > real) + 0.5 * ties, over 3 × 3
    let wins = 0;
    for (const a of items.filter((i) => i.label === 'ai')) {
      for (const r of items.filter((i) => i.label === 'real')) wins += a.score > r.score ? 1 : a.score === r.score ? 0.5 : 0;
    }
    expect(auc(items)).toBeCloseTo(wins / 9, 10);
  });

  it('is null when a class is missing', () => {
    expect(auc([item('ai', 0.5)])).toBeNull();
  });
});

describe('verdict helpers', () => {
  it('thresholdVerdict', () => {
    expect(thresholdVerdict(0.7, 0.7, 0.3)).toBe('SIGNS');
    expect(thresholdVerdict(0.3, 0.7, 0.3)).toBe('NO_SIGNS');
    expect(thresholdVerdict(0.5, 0.7, 0.3)).toBe('CANT_TELL');
  });

  it('majorityVerdict', () => {
    expect(majorityVerdict([0.9, 0.6])).toBe('SIGNS');
    expect(majorityVerdict([0.1, 0.4])).toBe('NO_SIGNS');
    expect(majorityVerdict([0.9, 0.1])).toBe('CANT_TELL');
    expect(majorityVerdict([0.9, 0.9, 0.1])).toBe('SIGNS');
    expect(majorityVerdict([])).toBe('ERROR');
  });
});

describe('rates', () => {
  it('counts the headline rates with intervals and ignores errors', () => {
    const outcomes: Outcome[] = [
      { label: 'real', verdict: 'SIGNS' },
      { label: 'real', verdict: 'NO_SIGNS' },
      { label: 'real', verdict: 'NO_SIGNS' },
      { label: 'real', verdict: 'CANT_TELL' },
      { label: 'ai', verdict: 'SIGNS' },
      { label: 'ai', verdict: 'SIGNS' },
      { label: 'ai', verdict: 'CANT_TELL' },
      { label: 'ai', verdict: 'NO_SIGNS' },
      { label: 'ai', verdict: 'ERROR' },
    ];
    const r = rates(outcomes);
    expect(r.total).toBe(8);
    expect(r.errors).toBe(1);
    expect(r.falsePositive).toMatchObject({ k: 1, n: 4, rate: 0.25 });
    expect(r.detection).toMatchObject({ k: 2, n: 4, rate: 0.5 });
    expect(r.missed).toMatchObject({ k: 1, n: 4 });
    expect(r.realCantTell).toMatchObject({ k: 1, n: 4 });
    expect(r.aiCantTell).toMatchObject({ k: 1, n: 4 });
    expect(r.cantTell).toMatchObject({ k: 2, n: 8 });
    expect(r.accuracy).toMatchObject({ k: 4, n: 8, rate: 0.5 });
  });
});

describe('splitByGroup', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({ id: `img${String(i)}`, group: `orig${String(Math.floor(i / 2))}` }));

  it('keeps all copies of one original in the same half, 50/50 by group', () => {
    const { a, b } = splitByGroup(items, (x) => x.group, 42);
    expect(a.length + b.length).toBe(40);
    const groupsA = new Set(a.map((x) => x.group));
    const groupsB = new Set(b.map((x) => x.group));
    expect([...groupsA].some((g) => groupsB.has(g))).toBe(false);
    expect(groupsA.size).toBe(10);
    expect(groupsB.size).toBe(10);
  });

  it('is deterministic for a seed and changes with the seed', () => {
    const one = splitByGroup(items, (x) => x.group, 42).a.map((x) => x.id);
    expect(splitByGroup(items, (x) => x.group, 42).a.map((x) => x.id)).toEqual(one);
    expect(splitByGroup(items, (x) => x.group, 7).a.map((x) => x.id)).not.toEqual(one);
  });

  it('uses file stems as groups by default', () => {
    expect(fileStem('real/cat_01.jpg')).toBe('cat_01');
    expect(fileStem('whatsapp/ai/x.y.png')).toBe('x.y');
    expect(fileStem('noext')).toBe('noext');
  });
});

describe('chooseThresholds', () => {
  const real = [0.02, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.9].map((score) => ({ label: 'real' as const, score }));
  const ai = [0.1, 0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 0.97, 0.99].map((score) => ({ label: 'ai' as const, score }));

  it('keeps false positives and misses within the targets on the calibration data', () => {
    const t = chooseThresholds([...real, ...ai], 0.1, 0.1);
    expect(t.calibrationFalsePositive).toBeLessThanOrEqual(0.1);
    expect(t.calibrationMissed).toBeLessThanOrEqual(0.1);
    expect(t.ai).toBeGreaterThan(t.real);
    // lowest ai threshold with ≤ 10 % of real at or above it: just above 0.4
    expect(t.ai).toBeCloseTo(0.401, 3);
    // The highest "real" threshold within 10 % misses would be just under 0.5, which overlaps
    // the ai threshold, so it is pulled down to keep a "Can't tell" zone: 0.401 − 0.01.
    expect(t.real).toBeCloseTo(0.391, 3);
  });

  it('always leaves a can\'t-tell zone', () => {
    const overlap = [{ label: 'real' as const, score: 0.5 }, { label: 'ai' as const, score: 0.5 }];
    const t = chooseThresholds(overlap, 1, 1);
    expect(t.ai).toBeGreaterThan(0);
    expect(t.real).toBeLessThan(t.ai);
  });

  it('copes with one class missing', () => {
    const t = chooseThresholds(ai, 0.05, 0.1);
    expect(t.calibrationFalsePositive).toBeNull();
    expect(chooseThresholds(real, 0.05, 0.1).calibrationMissed).toBeNull();
  });
});

describe('recombine', () => {
  it('re-applies the product logic with other thresholds', () => {
    const base = { version: 'x', ai: 0.7, real: 0.3, maxModelSpread: 0.5, maxViewSpread: 0.35, reducedReliabilityMargin: 0.1 } satisfies Thresholds;
    const input = {
      models: [{ id: 'a', name: 'A', viewScores: [0.6, 0.62] }],
      hasUnverifiedAiClaim: false,
      checkedCredentials: null,
      reliability: 'normal' as const,
      qualityReasons: [],
    };
    expect(recombine(input, base)).toBe('CANT_TELL');
    expect(recombine(input, { ...base, ai: 0.55 })).toBe('SIGNS');
  });
});
