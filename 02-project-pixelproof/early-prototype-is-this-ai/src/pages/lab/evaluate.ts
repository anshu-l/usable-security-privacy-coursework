/**
 * Lab → Evaluate tab (SPEC §8.2 tab 2). All numbers come from src/lab/evaluation.ts.
 */
import { APP_CONFIG, enabledModels, MODELS_CONFIG, THRESHOLDS, type ModelEntry } from '../../engine/config';
import type { DetectorClient } from '../../engine/detectorClient';
import { runCheck } from '../../engine/pipeline';
import type { CheckResult } from '../../engine/result';
import {
  buildReport,
  CONDITIONS,
  imageCsv,
  percent,
  robustness,
  runEvaluation,
  summaryMarkdown,
  thresholdsFile,
  type EvalRun,
  type EvaluationReport,
} from '../../lab/evaluation';
import { scanFolder, type EvalItem } from '../../lab/folder';
import type { Rates } from '../../lab/metrics';
import { exportFileName } from '../../shared/csv';
import { indexedDbStore, STORES, type RecordStore } from '../../shared/db';
import { el, replaceChildrenSafe, setText, type Child } from '../../shared/el';
import { fill } from '../../shared/format';
import { STRINGS } from '../../shared/strings.en';
import { downloadBlob, section, statusLine, table } from './ui';

const E = STRINGS.lab.evaluate;
const MAX_PROBLEMS_SHOWN = 20;

export interface EvaluateDeps {
  readonly client: Pick<DetectorClient, 'init' | 'check' | 'provenance'>;
  readonly store?: RecordStore<EvalRun>;
  readonly models?: readonly ModelEntry[];
  readonly check?: (file: Blob) => Promise<CheckResult>;
  readonly now?: () => Date;
}

function numberInput(id: string, value: number, min: number, max: number): HTMLInputElement {
  return el('input', { type: 'number', id, value, min, max, step: 1, class: 'number-input' });
}

function labelled(label: string, control: HTMLElement): HTMLElement {
  return el('p', {}, [el('label', { for: control.id }, [label]), ' ', control]);
}

function rateRow(name: string, r: Rates, aucValue?: number | null): Child[] {
  return [name, percent(r.falsePositive), percent(r.detection), percent(r.cantTell), percent(r.accuracy), aucValue === undefined ? '' : (aucValue?.toFixed(3) ?? 'n/a')];
}

export function renderEvaluate(deps: EvaluateDeps): HTMLElement {
  const models = deps.models ?? enabledModels();
  const store = deps.store ?? indexedDbStore<EvalRun>(STORES.evaluationRuns);
  const now = deps.now ?? (() => new Date());
  const check =
    deps.check ??
    ((file: Blob) =>
      runCheck(file, {
        detector: deps.client,
        models: models.map((m) => ({ id: m.id, name: m.displayName })),
        thresholds: THRESHOLDS,
        app: APP_CONFIG,
        modelsVersion: MODELS_CONFIG.modelsVersion,
      }));

  let items: readonly EvalItem[] = [];
  let controller: AbortController | null = null;

  // --- Controls ---------------------------------------------------------------------
  const folderInput = el('input', { type: 'file', id: 'eval-folder', webkitdirectory: true, multiple: true });
  const scanInfo = el('div');
  const condition = el(
    'select',
    { id: 'eval-condition' },
    CONDITIONS.map((c) => el('option', { value: c }, [c])),
  );
  const seed = numberInput('eval-seed', 20261001, 0, 2_147_483_647);
  const targetFp = numberInput('eval-target-fp', 5, 0, 100);
  const targetMiss = numberInput('eval-target-miss', 10, 0, 100);
  const start = el('button', { type: 'button', class: 'button', disabled: true }, [E.start]);
  const cancel = el('button', { type: 'button', class: 'button', hidden: true }, [E.cancel]);
  const progress = el('progress', { max: 1, value: 0, hidden: true, class: 'eval-progress' });
  const status = statusLine();
  const results = el('div');
  const runsArea = el('div');

  folderInput.addEventListener('change', () => {
    const files = folderInput.files;
    if (!files) return;
    void scanFolder(files).then((scan) => {
      items = scan.items;
      const counts = { ai: items.filter((i) => i.label === 'ai').length, real: items.filter((i) => i.label === 'real').length };
      const shown = scan.problems.slice(0, MAX_PROBLEMS_SHOWN);
      replaceChildrenSafe(scanInfo, [
        el('p', {}, [fill(E.found, { ...counts, manifest: scan.hasManifest ? STRINGS.lab.diagnostics.yes : STRINGS.lab.diagnostics.no })]),
        scan.problems.length === 0
          ? null
          : el('details', {}, [
              el('summary', {}, [E.problemsHeading]),
              el('ul', {}, shown.map((p) => el('li', {}, [p]))),
              scan.problems.length > shown.length
                ? el('p', {}, [fill(E.moreProblems, { count: scan.problems.length - shown.length })])
                : null,
            ]),
      ]);
      start.disabled = items.length === 0;
    });
  });

  // --- Saved runs and robustness -------------------------------------------------------
  async function showRuns(): Promise<EvalRun[]> {
    let runs: EvalRun[];
    try {
      runs = await store.list();
    } catch {
      replaceChildrenSafe(runsArea, [el('p', {}, [E.storageUnavailable])]);
      return [];
    }
    const sorted = [...runs].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const deleteAll = el('button', { type: 'button', class: 'button' }, [E.deleteRuns]);
    deleteAll.addEventListener('click', () => {
      void store.clear().then(async () => {
        await showRuns();
        setText(status, E.runsDeleted);
      });
    });
    const table2 = robustness(runs);
    replaceChildrenSafe(runsArea, [
      section(E.runsHeading, [
        sorted.length === 0
          ? el('p', {}, [E.noRuns])
          : el('ul', {}, sorted.map((r) => el('li', {}, [fill(E.runLine, { condition: r.condition, count: r.rows.length, date: r.createdAt })]))),
        sorted.length === 0 ? null : deleteAll,
      ]),
      table2.length === 0
        ? null
        : section(E.robustnessHeading, [
            table(
              [E.colCondition, E.colFalsePositive, E.colDetection, E.colCantTell],
              table2.map((r) => [r.condition, percent(r.rates.falsePositive), percent(r.rates.detection), percent(r.rates.cantTell)]),
            ),
          ]),
    ]);
    return runs;
  }

  // --- Results --------------------------------------------------------------------------
  function showResults(run: EvalRun, report: EvaluationReport, runs: readonly EvalRun[]): void {
    const h = report.honest;
    const date = run.createdAt.slice(0, 10);
    const stamp = now();
    const button = (label: string, action: () => void): HTMLButtonElement => {
      const b = el('button', { type: 'button', class: 'button' }, [label]);
      b.addEventListener('click', action);
      return b;
    };
    const headers = [E.colMethod, E.colFalsePositive, E.colDetection, E.colCantTell, E.colAccuracy, E.colAuc];
    replaceChildrenSafe(results, [
      section(E.resultsHeading, [
        table(headers, [
          rateRow(E.product, report.product),
          rateRow(E.ensemble, report.ensemble, report.ensembleAuc),
          rateRow(E.majority, report.majority),
          ...report.perModel.map((m) => rateRow(m.name, m.rates, m.auc)),
        ]),
        el('p', {}, [
          fill(E.averageTime, { seconds: ((report.averageMs ?? 0) / 1000).toFixed(2), errors: report.counts.errors }),
        ]),
      ]),
      section(E.honestHeading, [
        el('p', {}, [
          fill(E.honestText, { seed: h.seed, a: h.calibrationImages, b: h.testImages, ai: h.chosen.ai.toFixed(3), real: h.chosen.real.toFixed(3) }),
        ]),
        table(headers.slice(0, 5), [rateRow(E.chosenRow, h.testWithChosen).slice(0, 5), rateRow(E.shippedRow, h.testWithShipped).slice(0, 5)]),
      ]),
      section(E.bySourceHeading, [el('ul', {}, report.perSource.map((s) => el('li', {}, [`${s.source}: ${percent(s.detection)}`])))]),
      section(E.byTopicHeading, [el('ul', {}, report.perTopic.map((t) => el('li', {}, [`${t.topic}: ${percent(t.falsePositive)}`])))]),
      section(E.downloadsHeading, [
        el('div', { class: 'button-row' }, [
          button(E.downloadCsv, () => {
            downloadBlob(new Blob([imageCsv(run)], { type: 'text/csv' }), exportFileName(`evaluation-${run.condition.replace(/_/g, '-')}`, 'csv', stamp));
          }),
          button(E.downloadSummary, () => {
            downloadBlob(new Blob([summaryMarkdown(run, report, runs)], { type: 'text/markdown' }), exportFileName('summary', 'md', stamp));
          }),
          button(E.downloadThresholds, () => {
            downloadBlob(new Blob([thresholdsFile(report, THRESHOLDS, date)], { type: 'application/json' }), 'thresholds.json');
          }),
        ]),
        el('p', { class: 'muted' }, [E.thresholdsHelp]),
      ]),
    ]);
  }

  // --- Running ---------------------------------------------------------------------------
  function setRunning(running: boolean): void {
    start.disabled = running || items.length === 0;
    folderInput.disabled = running;
    cancel.hidden = !running;
    progress.hidden = !running;
  }

  start.addEventListener('click', () => {
    const selected = items;
    const chosenCondition = CONDITIONS.find((c) => c === condition.value) ?? 'clean';
    const options = {
      seed: Math.max(0, Math.trunc(Number(seed.value) || 0)),
      maxFalsePositive: Math.min(1, Math.max(0, (Number(targetFp.value) || 0) / 100)),
      maxMissed: Math.min(1, Math.max(0, (Number(targetMiss.value) || 0) / 100)),
    };
    controller = new AbortController();
    const signal = controller.signal;
    setRunning(true);
    setText(status, E.loadingModels);
    const startedAt = performance.now();
    void (async () => {
      try {
        const init = await deps.client.init(models.map((m) => m.id));
        if (init.models.some((m) => m.status !== 'ok')) {
          setText(status, E.modelsFailed);
          return;
        }
        progress.max = selected.length;
        const rows = await runEvaluation(selected, check, {
          signal,
          onProgress: (done, total) => {
            progress.value = done;
            setText(status, fill(E.progress, { done, total }));
          },
        });
        const run: EvalRun = {
          id: `${chosenCondition}-${now().toISOString()}`,
          condition: chosenCondition,
          createdAt: now().toISOString(),
          appVersion: APP_CONFIG.appVersion,
          modelsVersion: MODELS_CONFIG.modelsVersion,
          thresholdsVersion: THRESHOLDS.version,
          rows,
        };
        await store.put(run).catch(() => undefined);
        const runs = await showRuns();
        showResults(run, buildReport(rows, THRESHOLDS, options), runs.length > 0 ? runs : [run]);
        setText(
          status,
          signal.aborted
            ? fill(E.cancelled, { done: rows.length })
            : fill(E.finished, { total: rows.length, minutes: ((performance.now() - startedAt) / 60_000).toFixed(1) }),
        );
      } catch {
        setText(status, E.modelsFailed);
      } finally {
        controller = null;
        setRunning(false);
      }
    })();
  });
  cancel.addEventListener('click', () => {
    controller?.abort();
  });

  void showRuns();

  return el('div', { class: 'evaluate' }, [
    el('p', {}, [E.intro]),
    labelled(E.folderLabel, folderInput),
    scanInfo,
    labelled(E.conditionLabel, condition),
    labelled(E.seedLabel, seed),
    labelled(E.targetFpLabel, targetFp),
    labelled(E.targetMissLabel, targetMiss),
    el('div', { class: 'button-row' }, [start, cancel]),
    progress,
    status,
    results,
    runsArea,
  ]);
}
