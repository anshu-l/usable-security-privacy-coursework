// @vitest-environment node
/**
 * SPEC §7.5: decision logic. Full branch coverage plus seeded property tests for the safety
 * rules in §10.5 ("Combine logic").
 */
import { describe, expect, it } from 'vitest';
import { combine, type CombineInput, type ModelInput } from '../../src/engine/combine';
import type { Thresholds } from '../../src/engine/config';
import { fill } from '../../src/shared/format';
import { STRINGS } from '../../src/shared/strings.en';
import { mulberry32 } from '../helpers/prng';

const THRESHOLDS: Thresholds = {
  version: 'test',
  ai: 0.7,
  real: 0.3,
  maxModelSpread: 0.5,
  maxViewSpread: 0.35,
  reducedReliabilityMargin: 0.1,
};
const R = STRINGS.reasons;

const model = (id: string, ...viewScores: number[]): ModelInput => ({ id, name: `Model ${id}`, viewScores });

function run(models: ModelInput[], overrides: Partial<CombineInput> = {}): ReturnType<typeof combine> {
  return combine({
    models,
    hasUnverifiedAiClaim: false,
    checkedCredentials: null,
    reliability: 'normal',
    qualityReasons: [],
    thresholds: THRESHOLDS,
    ...overrides,
  });
}

describe('valid scores', () => {
  it.each([
    ['no models', []],
    ['a model with no views', [model('a')]],
    ['NaN', [model('a', Number.NaN)]],
    ['Infinity', [model('a', Infinity)]],
    ['a score above 1', [model('a', 1.01)]],
    ['a negative score', [model('a', -0.01)]],
    ['one bad view among good ones', [model('a', 0.5, Number.NaN)]],
  ])('returns ERROR for %s', (_label, models) => {
    const out = run(models);
    expect(out.verdict).toBe('ERROR');
    expect(out.reasons).toEqual([R.noValidScores]);
    expect(out.mean).toBeNull();
    expect(out.modelSpread).toBeNull();
    expect(out.maxViewSpread).toBeNull();
    expect(out.models).toEqual([]);
    expect(out.nextSteps).toEqual(STRINGS.nextSteps);
  });

  it('ignores invalid models and keeps valid ones', () => {
    const out = run([model('bad', Number.NaN), model('good', 0.9, 0.8)]);
    expect(out.models.map((m) => m.id)).toEqual(['good']);
    expect(out.verdict).toBe('SIGNS');
  });

  it('reports per-model score, views and view spread', () => {
    const out = run([model('a', 0.8, 0.6), model('b', 0.9, 0.9)]);
    expect(out.models[0]).toEqual({ id: 'a', name: 'Model a', score: 0.7, viewScores: [0.8, 0.6], viewSpread: expect.closeTo(0.2, 10) as unknown });
    expect(out.mean).toBeCloseTo(0.8, 10);
    expect(out.modelSpread).toBeCloseTo(0.2, 10);
    expect(out.maxViewSpread).toBeCloseTo(0.2, 10);
  });
});

describe('detector verdict (in SPEC order)', () => {
  it('CANT_TELL when the models disagree, even if the mean is high', () => {
    const out = run([model('a', 0.95), model('b', 0.4)]);
    expect(out.verdict).toBe('CANT_TELL');
    expect(out.reasons).toEqual([R.modelsDisagree]);
  });

  it('checks disagreement before stability', () => {
    // Both rules apply (model spread 0.7, view spread 0.4); disagreement is reported.
    const out = run([model('a', 1.0, 0.6), model('b', 0.1)]);
    expect(out.maxViewSpread).toBeGreaterThan(THRESHOLDS.maxViewSpread);
    expect(out.reasons).toEqual([R.modelsDisagree]);
  });

  it('CANT_TELL when a result is unstable across views', () => {
    const out = run([model('a', 0.95, 0.55), model('b', 0.8, 0.8)]);
    expect(out.verdict).toBe('CANT_TELL');
    expect(out.reasons).toEqual([R.unstable]);
  });

  it('allows spreads exactly at the limits', () => {
    expect(run([model('a', 0.95), model('b', 0.45)]).reasons).not.toContain(R.modelsDisagree);
    expect(run([model('a', 0.9, 0.55)]).reasons).not.toContain(R.unstable);
  });

  it.each([
    [0.7, 'SIGNS', R.detectorsSigns],
    [0.99, 'SIGNS', R.detectorsSigns],
    [0.3, 'NO_SIGNS', R.detectorsNoSigns],
    [0.0, 'NO_SIGNS', R.detectorsNoSigns],
    [0.69, 'CANT_TELL', R.noClearSigns],
    [0.31, 'CANT_TELL', R.noClearSigns],
    [0.5, 'CANT_TELL', R.noClearSigns],
  ])('mean %f → %s', (score, verdict, reason) => {
    const out = run([model('a', score)]);
    expect(out.verdict).toBe(verdict);
    expect(out.reasons).toEqual([reason]);
  });
});

describe('reduced reliability', () => {
  const reduced = { reliability: 'reduced' as const, qualityReasons: [STRINGS.quality.heavily_compressed] };

  it('widens the can\'t-tell zone and explains why', () => {
    const out = run([model('a', 0.75)], reduced);
    expect(out.thresholdsUsed).toEqual({ ai: 0.8, real: 0.2, maxModelSpread: 0.5, maxViewSpread: 0.35 });
    expect(out.verdict).toBe('CANT_TELL');
    expect(out.reasons).toEqual([R.noClearSigns, STRINGS.quality.heavily_compressed, R.reducedReliability]);
    expect(run([model('a', 0.25)], reduced).verdict).toBe('CANT_TELL');
    expect(run([model('a', 0.85)], reduced).verdict).toBe('SIGNS');
    expect(run([model('a', 0.15)], reduced).verdict).toBe('NO_SIGNS');
  });

  it('keeps widened boundaries exact (no floating-point noise)', () => {
    expect(run([model('a', 0.2)], reduced).verdict).toBe('NO_SIGNS');
    expect(run([model('a', 0.8)], reduced).verdict).toBe('SIGNS');
  });

  it('clamps the widened thresholds to 0–1', () => {
    const out = run([model('a', 1)], { ...reduced, thresholds: { ...THRESHOLDS, ai: 0.95, real: 0.05 } });
    expect(out.thresholdsUsed.ai).toBe(1);
    expect(out.thresholdsUsed.real).toBe(0);
    expect(out.verdict).toBe('SIGNS');
  });

  it('uses the configured thresholds unchanged at normal reliability', () => {
    expect(run([model('a', 0.5)]).thresholdsUsed).toEqual({ ai: 0.7, real: 0.3, maxModelSpread: 0.5, maxViewSpread: 0.35 });
  });
});

describe('unverified AI claim in metadata', () => {
  const claim = { hasUnverifiedAiClaim: true };

  it('turns NO_SIGNS into CANT_TELL with the contradiction reason', () => {
    const out = run([model('a', 0.1)], claim);
    expect(out.verdict).toBe('CANT_TELL');
    expect(out.reasons).toEqual([R.claimContradicted]);
  });

  it('keeps SIGNS and adds a reason', () => {
    const out = run([model('a', 0.9)], claim);
    expect(out.verdict).toBe('SIGNS');
    expect(out.reasons).toEqual([R.detectorsSigns, R.claimAlsoPresent]);
  });

  it('keeps CANT_TELL and adds the claim as a reason', () => {
    const out = run([model('a', 0.5)], claim);
    expect(out.verdict).toBe('CANT_TELL');
    expect(out.reasons).toEqual([R.noClearSigns, R.claimUnconfirmed]);
    expect(run([model('a', 0.9), model('b', 0.1)], claim).reasons).toEqual([R.modelsDisagree, R.claimUnconfirmed]);
  });

  it('does not rescue an ERROR', () => {
    expect(run([], claim).verdict).toBe('ERROR');
  });
});

describe('checked Content Credentials (SPEC §7.5 step 5)', () => {
  const openai = { checkedCredentials: { signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT', edited: false } };
  const madeWith = fill(R.credentialsMadeWithAi, { signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT' });

  it('set SIGNS on their own, even when the detectors say no signs', () => {
    const out = run([model('a', 0.05), model('b', 0.1)], openai);
    expect(out.verdict).toBe('SIGNS');
    expect(out.reasons).toEqual([madeWith, R.credentialsOnly]);
    expect(out.mean).toBeCloseTo(0.075, 10);
  });

  it('keep the detector reasons when the detectors agree', () => {
    expect(run([model('a', 0.9)], openai).reasons).toEqual([madeWith, R.detectorsSigns]);
  });

  it('override disagreement, instability, reduced quality and unverified labels', () => {
    for (const models of [[model('a', 0.95), model('b', 0.1)], [model('a', 0.95, 0.4)]]) {
      const out = run(models, { ...openai, hasUnverifiedAiClaim: true, reliability: 'reduced', qualityReasons: ['q'] });
      expect(out.verdict).toBe('SIGNS');
      expect(out.reasons).toEqual([madeWith, R.credentialsOnly]);
    }
  });

  it('still answer when the detectors produced nothing usable', () => {
    const out = run([], openai);
    expect(out.verdict).toBe('SIGNS');
    expect(out.reasons).toEqual([madeWith, R.credentialsOnly]);
    expect(out.mean).toBeNull();
  });

  it('say "edited" for AI-edited photos and cope with unknown signer or tool', () => {
    const out = run([model('a', 0.1)], { checkedCredentials: { signer: null, tool: null, edited: true } });
    expect(out.reasons[0]).toBe(fill(R.credentialsEditedWithAi, { signer: R.unknownSigner, tool: R.unknownTool }));
  });
});

describe('safety properties (seeded, 5,000 random inputs)', () => {
  const random = mulberry32(7);
  const randomScore = (): number => {
    const r = random();
    // Mostly valid scores, sometimes invalid, and often exactly on a boundary.
    if (r < 0.03) return Number.NaN;
    if (r < 0.05) return 1.5;
    if (r < 0.15) return [0, 0.2, 0.3, 0.7, 0.8, 1][Math.floor(random() * 6)] ?? 0;
    return random();
  };
  const cases = Array.from({ length: 5000 }, () => {
    const models = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i) =>
      model(`m${String(i)}`, ...Array.from({ length: 1 + Math.floor(random() * 2) }, randomScore)),
    );
    return { models, reliability: random() < 0.3 ? ('reduced' as const) : ('normal' as const) };
  });

  it('an unverified claim never produces SIGNS or NO_SIGNS by itself', () => {
    for (const { models, reliability } of cases) {
      const without = run(models, { reliability }).verdict;
      const withClaim = run(models, { reliability, hasUnverifiedAiClaim: true }).verdict;
      if (withClaim === 'SIGNS') expect(without).toBe('SIGNS');
      expect(withClaim).not.toBe('NO_SIGNS');
      if (without === 'NO_SIGNS') expect(withClaim).toBe('CANT_TELL');
      if (without !== 'NO_SIGNS') expect(withClaim).toBe(without);
    }
  });

  it('unstable views or disagreeing models always give CANT_TELL', () => {
    for (const { models, reliability } of cases) {
      const out = run(models, { reliability });
      if (out.verdict === 'ERROR') continue;
      if ((out.modelSpread ?? 0) > THRESHOLDS.maxModelSpread || (out.maxViewSpread ?? 0) > THRESHOLDS.maxViewSpread) {
        expect(out.verdict).toBe('CANT_TELL');
      }
    }
  });

  it('reduced reliability never makes a confident verdict more likely', () => {
    for (const { models } of cases) {
      const normal = run(models).verdict;
      const reduced = run(models, { reliability: 'reduced' }).verdict;
      if (reduced === 'SIGNS' || reduced === 'NO_SIGNS') expect(normal).toBe(reduced);
    }
  });

  it('checked credentials always give SIGNS; without them an unverified label never does', () => {
    for (const { models, reliability } of cases) {
      const credentials = { signer: 'S', tool: 'T', edited: random() < 0.5 };
      expect(run(models, { reliability, checkedCredentials: credentials }).verdict).toBe('SIGNS');
      const withLabelOnly = run(models, { reliability, hasUnverifiedAiClaim: true }).verdict;
      if (withLabelOnly === 'SIGNS') expect(run(models, { reliability }).verdict).toBe('SIGNS');
    }
  });

  it('is pure: same input, same output, input untouched', () => {
    for (const { models, reliability } of cases.slice(0, 500)) {
      const snapshot = JSON.stringify(models);
      const a = run(models, { reliability });
      const b = run(models, { reliability });
      expect(b).toEqual(a);
      expect(JSON.stringify(models)).toBe(snapshot);
      expect(a.nextSteps).toEqual(STRINGS.nextSteps);
    }
  });
});
