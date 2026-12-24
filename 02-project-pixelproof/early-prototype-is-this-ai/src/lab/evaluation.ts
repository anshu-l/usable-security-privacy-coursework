/**
 * Lab → Evaluate (SPEC §8.2 tab 2): run a labelled folder through the real pipeline, measure
 * honestly, and export. Images are processed one at a time, in memory, and never stored:
 * only labels, scores and verdicts are kept.
 */
import type { Thresholds } from '../engine/config';
import { parseThresholds } from '../engine/config';
import type { CheckResult } from '../engine/result';
import { toCsv, type CsvCell } from '../shared/csv';
import type { ErrorCode } from '../shared/errors';
import type { Verdict } from '../shared/types';
import type { EvalItem } from './folder';
import {
  auc,
  chooseThresholds,
  majorityVerdict,
  rates,
  recombine,
  splitByGroup,
  thresholdVerdict,
  type Interval,
  type Label,
  type Rates,
  type ThresholdChoice,
} from './metrics';

export const CONDITIONS = ['clean', 'jpeg_q70', 'jpeg_q40', 'resize_50', 'crop_80', 'whatsapp', 'screenshot'] as const;
export type Condition = (typeof CONDITIONS)[number];

export interface EvalRow {
  readonly relPath: string;
  readonly label: Label;
  readonly source: string;
  readonly topic: string;
  readonly originalId: string;
  readonly verdict: Verdict;
  readonly errorCode: ErrorCode | null;
  readonly models: readonly { readonly id: string; readonly name: string; readonly viewScores: readonly number[]; readonly score: number }[];
  readonly mean: number | null;
  readonly modelSpread: number | null;
  readonly maxViewSpread: number | null;
  readonly hasUnverifiedAiClaim: boolean;
  readonly checkedCredentials: { readonly signer: string | null; readonly tool: string | null; readonly edited: boolean } | null;
  readonly reliability: 'normal' | 'reduced';
  readonly qualityFlags: readonly string[];
  readonly durationMs: number;
}

export interface EvalRun {
  readonly id: string;
  readonly condition: Condition;
  readonly createdAt: string;
  readonly appVersion: string;
  readonly modelsVersion: string;
  readonly thresholdsVersion: string;
  readonly rows: readonly EvalRow[];
}

export function rowFromResult(item: EvalItem, result: CheckResult): EvalRow {
  return {
    relPath: item.relPath,
    label: item.label,
    source: item.source,
    topic: item.topic,
    originalId: item.originalId,
    verdict: result.verdict,
    errorCode: result.errorCode,
    models: result.models.map((m) => ({ id: m.id, name: m.name, viewScores: [...m.viewScores], score: m.score })),
    mean: result.mean,
    modelSpread: result.modelSpread,
    maxViewSpread: result.maxViewSpread,
    hasUnverifiedAiClaim: result.metadataFindings.some((f) => f.type === 'claim'),
    checkedCredentials: result.checkedCredentials,
    reliability: result.quality.reliability,
    qualityFlags: result.quality.flags.map((f) => f.flag),
    durationMs: result.durationMs,
  };
}

/**
 * Checks each item in turn with the real pipeline. Stops early (keeping finished rows) when
 * `signal` is aborted. The pipeline never throws; a failed image becomes an ERROR row.
 */
export async function runEvaluation(
  items: readonly EvalItem[],
  check: (file: Blob) => Promise<CheckResult>,
  options: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {},
): Promise<EvalRow[]> {
  const rows: EvalRow[] = [];
  for (const [index, item] of items.entries()) {
    if (options.signal?.aborted) break;
    rows.push(rowFromResult(item, await check(item.file)));
    options.onProgress?.(index + 1, items.length);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

export interface ReportOptions {
  readonly seed: number;
  /** Target for real photos called "Signs" on the calibration half (default 5 %). */
  readonly maxFalsePositive: number;
  /** Target for AI images called "No signs" on the calibration half (default 10 %). */
  readonly maxMissed: number;
}

export interface EvaluationReport {
  readonly counts: { readonly ai: number; readonly real: number; readonly errors: number };
  /** The product as shipped: full decision logic with config/thresholds.json. */
  readonly product: Rates;
  readonly ensemble: Rates;
  readonly majority: Rates;
  readonly ensembleAuc: number | null;
  readonly perModel: readonly { readonly id: string; readonly name: string; readonly rates: Rates; readonly auc: number | null }[];
  readonly perSource: readonly { readonly source: string; readonly detection: Interval }[];
  readonly perTopic: readonly { readonly topic: string; readonly falsePositive: Interval }[];
  readonly averageMs: number | null;
  readonly honest: {
    readonly seed: number;
    readonly calibrationImages: number;
    readonly testImages: number;
    readonly targets: { readonly maxFalsePositive: number; readonly maxMissed: number };
    readonly chosen: ThresholdChoice;
    /** Half B with the thresholds chosen on half A (the honest numbers). */
    readonly testWithChosen: Rates;
    /** Half B with the shipped thresholds, for comparison. */
    readonly testWithShipped: Rates;
  };
}

const scored = (rows: readonly EvalRow[]): EvalRow[] => rows.filter((r) => r.verdict !== 'ERROR' && r.mean !== null);

function recombineRow(row: EvalRow, thresholds: Thresholds): Verdict {
  if (row.verdict === 'ERROR' && row.models.length === 0 && row.checkedCredentials === null) return 'ERROR';
  return recombine(
    {
      models: row.models.map((m) => ({ id: m.id, name: m.name, viewScores: m.viewScores })),
      hasUnverifiedAiClaim: row.hasUnverifiedAiClaim,
      checkedCredentials: row.checkedCredentials,
      reliability: row.reliability,
      qualityReasons: [],
    },
    thresholds,
  );
}

function groupRates<K extends string>(
  rows: readonly EvalRow[],
  label: Label,
  keyOf: (r: EvalRow) => K,
  measure: (r: Rates) => Interval,
): { key: K; interval: Interval }[] {
  const keys = [...new Set(rows.filter((r) => r.label === label).map(keyOf))].sort();
  return keys.map((key) => ({
    key,
    interval: measure(rates(rows.filter((r) => r.label === label && keyOf(r) === key).map((r) => ({ label: r.label, verdict: r.verdict })))),
  }));
}

export function buildReport(rows: readonly EvalRow[], shipped: Thresholds, options: ReportOptions): EvaluationReport {
  const ok = scored(rows);
  const outcome = (verdictOf: (r: EvalRow) => Verdict) => rows.map((r) => ({ label: r.label, verdict: verdictOf(r) }));
  const modelIds = [...new Map(ok.flatMap((r) => r.models.map((m) => [m.id, m.name] as const))).entries()];

  const { a, b } = splitByGroup(ok, (r) => r.originalId, options.seed);
  const chosen = chooseThresholds(
    a.map((r) => ({ label: r.label, score: r.mean ?? 0 })),
    options.maxFalsePositive,
    options.maxMissed,
  );
  const chosenThresholds: Thresholds = { ...shipped, ai: chosen.ai, real: chosen.real };
  const durations = ok.map((r) => r.durationMs);

  return {
    counts: {
      ai: rows.filter((r) => r.label === 'ai').length,
      real: rows.filter((r) => r.label === 'real').length,
      errors: rows.filter((r) => r.verdict === 'ERROR').length,
    },
    product: rates(outcome((r) => r.verdict)),
    ensemble: rates(outcome((r) => (r.mean === null ? 'ERROR' : thresholdVerdict(r.mean, shipped.ai, shipped.real)))),
    majority: rates(outcome((r) => majorityVerdict(r.models.map((m) => m.score)))),
    ensembleAuc: auc(ok.map((r) => ({ label: r.label, score: r.mean ?? 0 }))),
    perModel: modelIds.map(([id, name]) => {
      const scoreOf = (r: EvalRow): number | undefined => r.models.find((m) => m.id === id)?.score;
      return {
        id,
        name,
        rates: rates(outcome((r) => {
          const s = scoreOf(r);
          return s === undefined ? 'ERROR' : thresholdVerdict(s, shipped.ai, shipped.real);
        })),
        auc: auc(ok.flatMap((r) => {
          const s = scoreOf(r);
          return s === undefined ? [] : [{ label: r.label, score: s }];
        })),
      };
    }),
    perSource: groupRates(rows, 'ai', (r) => r.source, (x) => x.detection).map(({ key, interval }) => ({ source: key, detection: interval })),
    perTopic: groupRates(rows, 'real', (r) => r.topic, (x) => x.falsePositive).map(({ key, interval }) => ({ topic: key, falsePositive: interval })),
    averageMs: durations.length === 0 ? null : durations.reduce((x, y) => x + y, 0) / durations.length,
    honest: {
      seed: options.seed,
      calibrationImages: a.length,
      testImages: b.length,
      targets: { maxFalsePositive: options.maxFalsePositive, maxMissed: options.maxMissed },
      chosen,
      testWithChosen: rates(b.map((r) => ({ label: r.label, verdict: recombineRow(r, chosenThresholds) }))),
      testWithShipped: rates(b.map((r) => ({ label: r.label, verdict: recombineRow(r, shipped) }))),
    },
  };
}

/** thresholds.json content from the chosen thresholds (validated like the shipped file). */
export function thresholdsFile(report: EvaluationReport, shipped: Thresholds, date: string): string {
  const next = parseThresholds({
    version: `${date}-eval-s${String(report.honest.seed)}`,
    ai: report.honest.chosen.ai,
    real: report.honest.chosen.real,
    maxModelSpread: shipped.maxModelSpread,
    maxViewSpread: shipped.maxViewSpread,
    reducedReliabilityMargin: shipped.reducedReliabilityMargin,
  });
  return `${JSON.stringify(next, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/** Per-image CSV (SPEC §8.2): formula-safe via toCsv. */
export function imageCsv(run: EvalRun): string {
  const modelIds = [...new Set(run.rows.flatMap((r) => r.models.map((m) => m.id)))];
  const header = [
    'file', 'label', 'source', 'topic', 'original_id', 'condition',
    ...modelIds.map((id) => `score_${id}`),
    'mean', 'model_spread', 'max_view_spread', 'verdict', 'error', 'metadata_ai_claim', 'checked_credentials',
    'quality_flags', 'duration_ms',
  ];
  const rows: CsvCell[][] = run.rows.map((r) => [
    r.relPath, r.label, r.source, r.topic, r.originalId, run.condition,
    ...modelIds.map((id) => r.models.find((m) => m.id === id)?.score ?? null),
    r.mean, r.modelSpread, r.maxViewSpread, r.verdict, r.errorCode ?? '', r.hasUnverifiedAiClaim,
    r.checkedCredentials !== null, r.qualityFlags.join(' '), r.durationMs,
  ]);
  return toCsv(header, rows);
}

export const percent = (i: Interval): string =>
  i.rate === null || i.low === null || i.high === null
    ? 'n/a'
    : `${(i.rate * 100).toFixed(1)} % (${(i.low * 100).toFixed(1)}–${(i.high * 100).toFixed(1)} %, ${String(i.k)}/${String(i.n)})`;

export interface RobustnessRow {
  readonly condition: Condition;
  readonly createdAt: string;
  readonly rates: Rates;
}

/** Latest run per condition, with the shipped decision logic. */
export function robustness(runs: readonly EvalRun[]): RobustnessRow[] {
  return CONDITIONS.flatMap((condition) => {
    const latest = runs.filter((r) => r.condition === condition).sort((x, y) => (x.createdAt < y.createdAt ? 1 : -1))[0];
    return latest
      ? [{ condition, createdAt: latest.createdAt, rates: rates(latest.rows.map((r) => ({ label: r.label, verdict: r.verdict }))) }]
      : [];
  });
}

const cell = (text: string): string => text.replace(/[|\n\r]/g, ' ');

export function summaryMarkdown(run: EvalRun, report: EvaluationReport, runs: readonly EvalRun[]): string {
  const h = report.honest;
  const rateRow = (name: string, r: Rates): string =>
    `| ${cell(name)} | ${percent(r.falsePositive)} | ${percent(r.detection)} | ${percent(r.cantTell)} | ${percent(r.accuracy)} |`;
  const lines = [
    `# Evaluation summary: ${run.condition}`,
    '',
    `Run ${run.createdAt} · app ${run.appVersion} · models ${run.modelsVersion} · thresholds ${run.thresholdsVersion}`,
    `Images: ${String(report.counts.ai)} AI, ${String(report.counts.real)} real, ${String(report.counts.errors)} could not be checked.`,
    report.averageMs === null ? '' : `Average time per image: ${(report.averageMs / 1000).toFixed(2)} s.`,
    '',
    'Intervals are 95 % Wilson intervals. "Real photos wrongly flagged" is the headline number.',
    '',
    '## All images, shipped thresholds',
    '',
    '| Method | Real photos wrongly flagged | AI caught | Can\'t tell | Accuracy |',
    '|---|---|---|---|---|',
    rateRow('Product (full decision logic)', report.product),
    rateRow('Ensemble mean', report.ensemble),
    rateRow('Majority vote (score ≥ 0.5)', report.majority),
    ...report.perModel.map((m) => rateRow(m.name, m.rates)),
    '',
    `AUC: ensemble ${report.ensembleAuc?.toFixed(3) ?? 'n/a'}; ${report.perModel.map((m) => `${cell(m.name)} ${m.auc?.toFixed(3) ?? 'n/a'}`).join('; ')}.`,
    '',
    '## Honest thresholds (chosen on half A, reported on half B)',
    '',
    `Split by original image, seed ${String(h.seed)}: ${String(h.calibrationImages)} images to choose, ${String(h.testImages)} to test.`,
    `Targets on half A: at most ${(h.targets.maxFalsePositive * 100).toFixed(0)} % real photos flagged, at most ${(h.targets.maxMissed * 100).toFixed(0)} % AI images called "No signs".`,
    `Chosen: Signs at ≥ ${h.chosen.ai.toFixed(3)}, No signs at ≤ ${h.chosen.real.toFixed(3)}.`,
    '',
    '| Half B | Real photos wrongly flagged | AI caught | Can\'t tell | Accuracy |',
    '|---|---|---|---|---|',
    rateRow('Chosen thresholds', h.testWithChosen),
    rateRow('Shipped thresholds', h.testWithShipped),
    '',
    '## By source (AI images caught)',
    '',
    ...report.perSource.map((s) => `- ${cell(s.source)}: ${percent(s.detection)}`),
    '',
    '## By topic (real photos wrongly flagged)',
    '',
    ...report.perTopic.map((t) => `- ${cell(t.topic)}: ${percent(t.falsePositive)}`),
    '',
    '## Robustness across conditions (latest run each, shipped thresholds)',
    '',
    '| Condition | Real photos wrongly flagged | AI caught | Can\'t tell |',
    '|---|---|---|---|',
    ...robustness(runs).map((r) => `| ${r.condition} | ${percent(r.rates.falsePositive)} | ${percent(r.rates.detection)} | ${percent(r.rates.cantTell)} |`),
    '',
  ];
  return lines.join('\n');
}
