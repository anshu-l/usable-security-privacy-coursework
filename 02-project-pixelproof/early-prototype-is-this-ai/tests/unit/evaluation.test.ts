// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { Thresholds } from '../../src/engine/config';
import type { CheckResult } from '../../src/engine/result';
import {
  buildReport,
  imageCsv,
  percent,
  robustness,
  rowFromResult,
  runEvaluation,
  summaryMarkdown,
  thresholdsFile,
  type EvalRow,
  type EvalRun,
} from '../../src/lab/evaluation';
import type { EvalItem } from '../../src/lab/folder';
import { wilson } from '../../src/lab/metrics';
import { CSV_BOM } from '../../src/shared/csv';
import { mulberry32 } from '../helpers/prng';

const SHIPPED: Thresholds = { version: 'ship-1', ai: 0.7, real: 0.3, maxModelSpread: 0.5, maxViewSpread: 0.35, reducedReliabilityMargin: 0.1 };

function row(label: 'ai' | 'real', score: number, overrides: Partial<EvalRow> = {}): EvalRow {
  const verdict = score >= 0.7 ? 'SIGNS' : score <= 0.3 ? 'NO_SIGNS' : 'CANT_TELL';
  return {
    relPath: `${label}/x.jpg`,
    label,
    source: label === 'ai' ? 'dall-e-3' : 'phone',
    topic: 'cat',
    originalId: `${label}-${String(score)}`,
    verdict,
    errorCode: null,
    models: [
      { id: 'a', name: 'Model A', viewScores: [score, score], score },
      { id: 'b', name: 'Model B', viewScores: [score, score], score },
    ],
    mean: score,
    modelSpread: 0,
    maxViewSpread: 0,
    hasUnverifiedAiClaim: false,
    checkedCredentials: null,
    reliability: 'normal',
    qualityFlags: [],
    durationMs: 1000,
    ...overrides,
  };
}

/** 40 AI + 40 real rows with overlapping score distributions (seeded). */
function dataset(): EvalRow[] {
  const random = mulberry32(3);
  return [
    ...Array.from({ length: 40 }, (_, i) => row('ai', Math.min(1, 0.35 + random() * 0.65), { originalId: `ai${String(i)}`, source: i % 2 ? 'midjourney' : 'dall-e-3' })),
    ...Array.from({ length: 40 }, (_, i) => row('real', Math.max(0, random() * 0.75), { originalId: `real${String(i)}`, topic: i % 2 ? 'dog' : 'cat' })),
  ];
}

const run = (rows: EvalRow[], condition: EvalRun['condition'] = 'clean', createdAt = '2026-10-01T10:00:00Z'): EvalRun => ({
  id: `${condition}-${createdAt}`,
  condition,
  createdAt,
  appVersion: '0.6.0',
  modelsVersion: 'm',
  thresholdsVersion: 'ship-1',
  rows,
});

describe('runEvaluation', () => {
  const item = (i: number): EvalItem => ({ relPath: `ai/${String(i)}.jpg`, label: 'ai', source: 's', topic: 't', originalId: String(i), file: new File(['x'], `${String(i)}.jpg`) });
  const result = { verdict: 'SIGNS', errorCode: null, models: [{ id: 'a', name: 'A', score: 0.9, viewScores: [0.9, 0.9], viewSpread: 0 }], mean: 0.9, modelSpread: 0, maxViewSpread: 0, metadataFindings: [{ type: 'claim' }], checkedCredentials: null, quality: { reliability: 'normal', flags: [{ flag: 'too_small' }] }, durationMs: 5 } as unknown as CheckResult;

  it('checks items one at a time, reports progress and keeps only scores', async () => {
    const check = vi.fn(() => Promise.resolve(result));
    const progress = vi.fn();
    const rows = await runEvaluation([item(1), item(2)], check, { onProgress: progress });
    expect(rows).toHaveLength(2);
    expect(progress).toHaveBeenLastCalledWith(2, 2);
    expect(rows[0]).toMatchObject({ relPath: 'ai/1.jpg', verdict: 'SIGNS', hasUnverifiedAiClaim: true, qualityFlags: ['too_small'] });
    expect(JSON.stringify(rows)).not.toMatch(/blob:|data:/);
  });

  it('stops when cancelled, keeping finished rows', async () => {
    const controller = new AbortController();
    const check = vi.fn(() => {
      controller.abort();
      return Promise.resolve(result);
    });
    const rows = await runEvaluation([item(1), item(2), item(3)], check, { signal: controller.signal });
    expect(rows).toHaveLength(1);
  });

  it('rowFromResult copies the credentials outcome', () => {
    const r = rowFromResult(item(1), { ...result, checkedCredentials: { signer: 'S', tool: 'T', edited: false } });
    expect(r.checkedCredentials).toEqual({ signer: 'S', tool: 'T', edited: false });
  });
});

describe('buildReport', () => {
  const rows = dataset();
  const report = buildReport(rows, SHIPPED, { seed: 20261001, maxFalsePositive: 0.05, maxMissed: 0.1 });

  it('counts images and computes product, ensemble, majority and per-model rates', () => {
    expect(report.counts).toEqual({ ai: 40, real: 40, errors: 0 });
    expect(report.product.falsePositive.n).toBe(40);
    expect(report.product.detection.n).toBe(40);
    expect(report.ensemble.detection.k).toBe(report.product.detection.k); // same thresholds, no spread
    expect(report.perModel.map((m) => m.name)).toEqual(['Model A', 'Model B']);
    expect(report.ensembleAuc).toBeGreaterThan(0.7);
    expect(report.majority.total).toBe(80);
    expect(report.averageMs).toBe(1000);
  });

  it('breaks down detection by source and false positives by topic', () => {
    expect(report.perSource.map((s) => s.source)).toEqual(['dall-e-3', 'midjourney']);
    expect(report.perTopic.map((t) => t.topic)).toEqual(['cat', 'dog']);
    expect(report.perSource.reduce((n, s) => n + s.detection.n, 0)).toBe(40);
  });

  it('chooses thresholds on half A and reports half B only', () => {
    const h = report.honest;
    expect(h.calibrationImages + h.testImages).toBe(80);
    expect(h.calibrationImages).toBe(40);
    expect(h.chosen.calibrationFalsePositive).toBeLessThanOrEqual(0.05);
    expect(h.chosen.ai).toBeGreaterThan(h.chosen.real);
    expect(h.testWithChosen.total).toBe(h.testImages);
    expect(h.testWithShipped.total).toBe(h.testImages);
  });

  it('is deterministic for a seed', () => {
    const again = buildReport(rows, SHIPPED, { seed: 20261001, maxFalsePositive: 0.05, maxMissed: 0.1 });
    expect(again.honest).toEqual(report.honest);
  });

  it('excludes images that could not be checked', () => {
    const withError = [...rows, row('ai', 0, { verdict: 'ERROR', errorCode: 'heic', models: [], mean: null })];
    const r = buildReport(withError, SHIPPED, { seed: 1, maxFalsePositive: 0.05, maxMissed: 0.1 });
    expect(r.counts.errors).toBe(1);
    expect(r.product.errors).toBe(1);
    expect(r.honest.calibrationImages + r.honest.testImages).toBe(80);
  });

  it('produces a valid thresholds.json', () => {
    const json = JSON.parse(thresholdsFile(report, SHIPPED, '2026-10-01')) as Thresholds;
    expect(json.version).toBe('2026-10-01-eval-s20261001');
    expect(json.ai).toBe(report.honest.chosen.ai);
    expect(json.maxModelSpread).toBe(SHIPPED.maxModelSpread);
  });

  it('handles an empty run', () => {
    const empty = buildReport([], SHIPPED, { seed: 1, maxFalsePositive: 0.05, maxMissed: 0.1 });
    expect(empty.averageMs).toBeNull();
    expect(empty.ensembleAuc).toBeNull();
    expect(empty.perModel).toEqual([]);
  });
});

describe('exports', () => {
  it('per-image CSV is formula-safe and has one column per model', () => {
    const hostile = row('real', 0.1, { relPath: 'real/=HYPERLINK("x").jpg', source: '@evil' });
    const csv = imageCsv(run([hostile]));
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    const [header, line] = csv.slice(1).split('\r\n');
    expect(header).toContain('"score_a","score_b"');
    // A formula can only start at the beginning of a cell; this one starts with "real/", so it is safe as-is.
    expect(line?.startsWith('"real/=HYPERLINK(""x"").jpg"')).toBe(true);
    expect(line).toContain(`"'@evil"`);
  });

  it('formats percentages with intervals', () => {
    expect(percent(wilson(1, 4))).toMatch(/^25\.0 % \(\d+\.\d–\d+\.\d %, 1\/4\)$/);
    expect(percent(wilson(0, 0))).toBe('n/a');
  });

  it('robustness uses the latest run per condition, in the standard order', () => {
    const runs = [
      run([row('real', 0.9)], 'jpeg_q40', '2026-10-01T09:00:00Z'),
      run([row('real', 0.1)], 'jpeg_q40', '2026-10-01T11:00:00Z'),
      run([row('ai', 0.9)], 'clean'),
    ];
    const table = robustness(runs);
    expect(table.map((r) => r.condition)).toEqual(['clean', 'jpeg_q40']);
    expect(table[1]?.rates.falsePositive.k).toBe(0);
  });

  it('summary.md contains the headline tables and escapes table breakers', () => {
    const rows = [...dataset(), row('ai', 0.9, { source: 'a|b' })];
    const r = run(rows);
    const md = summaryMarkdown(r, buildReport(rows, SHIPPED, { seed: 5, maxFalsePositive: 0.05, maxMissed: 0.1 }), [r]);
    expect(md).toContain('# Evaluation summary: clean');
    expect(md).toContain('Real photos wrongly flagged');
    expect(md).toContain('Honest thresholds');
    expect(md).toContain('| clean |');
    expect(md).toContain('- a b:');
  });
});
