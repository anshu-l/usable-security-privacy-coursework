/**
 * Lab → Diagnostics (SPEC §8.2 tab 1; M1 acceptance test).
 *
 *  - Runtime: onnxruntime-web version, cross-origin isolation, threads.
 *  - Runtime self-test with the tiny built-in model.
 *  - Model loading with expected vs actual SHA-256 (a mismatch is refused, never run).
 *  - Fixture parity: browser scores vs Python scores on the Colab test images (±0.05).
 *  - Timing benchmark: average ms per full check over 10 runs.
 *  - Intake self-test (real browser decoding/downscaling) and a full-pipeline check of any
 *    image, showing the complete result record as text.
 */
import { APP_CONFIG, enabledModels, MODELS_CONFIG, THRESHOLDS, type ModelEntry } from '../../engine/config';
import { runCheck } from '../../engine/pipeline';
import type { DetectorClient } from '../../engine/detectorClient';
import { SELFTEST_TOLERANCE, selftestExpectedLogits } from '../../engine/selftest';
import type { ModelLoadReport, RuntimeInfo } from '../../engine/worker/protocol';
import { el, replaceChildrenSafe, setText, type Child } from '../../shared/el';
import { isAppError, userMessage } from '../../shared/errors';
import { fill } from '../../shared/format';
import { STRINGS } from '../../shared/strings.en';
import { installedExpected, loadFixtureBitmap, PARITY_TOLERANCE, type ExpectedScores } from './fixtures';
import { runIntakeSelftest } from './intakeSelftest';

const S = STRINGS.lab.diagnostics;
const TIMING_RUNS = 10;

function section(heading: string, children: readonly Child[]): HTMLElement {
  return el('section', { class: 'lab-section' }, [el('h2', {}, [heading]), ...children]);
}

function statusLine(): HTMLParagraphElement {
  return el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
}

function table(headers: readonly string[], rows: readonly (readonly Child[])[]): HTMLTableElement {
  return el('table', { class: 'data-table' }, [
    el('thead', {}, [el('tr', {}, headers.map((h) => el('th', { scope: 'col' }, [h])))]),
    el('tbody', {}, rows.map((row) => el('tr', {}, row.map((cell) => el('td', {}, [cell]))))),
  ]);
}

function describeError(error: unknown): string {
  return fill(S.errorPrefix, { message: isAppError(error) ? userMessage(error.code) : userMessage('internal') });
}

const fmt = (n: number, digits = 4): string => n.toFixed(digits);
const mb = (bytes: number): string => (bytes / 1e6).toFixed(1);

export function renderDiagnostics(client: DetectorClient): HTMLElement {
  const models = enabledModels();
  const expected: ExpectedScores | null = installedExpected();
  let loadedIds: string[] = [];

  // --- Runtime ---------------------------------------------------------------
  const runtimeBody = el('div');
  function showRuntime(info: RuntimeInfo | null): void {
    const unknown = S.notYetKnown;
    const yesNo = (value: boolean): string => (value ? S.yes : S.no);
    const trustedTypes = 'trustedTypes' in window;
    replaceChildrenSafe(runtimeBody, [
      table(
        ['', ''],
        [
          [S.ortVersion, info?.ortVersion ?? unknown],
          [S.isolated, yesNo(window.crossOriginIsolated)],
          [S.threads, info ? String(info.numThreads) : unknown],
          [S.backend, info?.backend ?? unknown],
          [S.wasmPath, '/ort/'],
          [S.trustedTypes, yesNo(trustedTypes)],
        ],
      ),
    ]);
  }
  showRuntime(null);

  // --- Self-test -----------------------------------------------------------------
  const selftestStatus = statusLine();
  const selftestButton = el('button', { type: 'button', class: 'button' }, [S.selftestButton]);
  selftestButton.addEventListener('click', () => {
    selftestButton.disabled = true;
    setText(selftestStatus, S.selftestRunning);
    const expectedLogits = selftestExpectedLogits();
    client
      .selftest()
      .then((result) => {
        showRuntime(result.runtime);
        const ok =
          result.logits.length === expectedLogits.length &&
          result.logits.every((l, i) => Math.abs(l - (expectedLogits[i] ?? Number.NaN)) <= SELFTEST_TOLERANCE);
        const values = {
          actual: result.logits.map((l) => fmt(l)).join(', '),
          expected: expectedLogits.map((l) => fmt(l)).join(', '),
          ms: Math.round(result.ms),
        };
        const runtimeText = fill(ok ? S.selftestPass : S.selftestFail, values);
        setText(selftestStatus, runtimeText);
        return runIntakeSelftest().then(
          (intake) => {
            setText(selftestStatus, `${runtimeText} ${fill(S.intakePass, { ...intake })}`);
          },
          (error: unknown) => {
            const message = error instanceof Error ? error.name : 'unknown';
            setText(selftestStatus, `${runtimeText} ${fill(S.intakeFail, { message })}`);
          },
        );
      })
      .catch((error: unknown) => {
        setText(selftestStatus, describeError(error));
      })
      .finally(() => {
        selftestButton.disabled = false;
      });
  });

  // --- Models ---------------------------------------------------------------------
  const modelsStatus = statusLine();
  const modelsTable = el('div');
  function showModels(reports: readonly ModelLoadReport[]): void {
    const byId = new Map(reports.map((r) => [r.id, r]));
    const statusText = (r: ModelLoadReport | undefined): string =>
      r === undefined ? S.notLoaded
      : r.status === 'ok' ? S.statusOk
      : r.status === 'integrity' ? S.statusIntegrity
      : S.statusFailed;
    replaceChildrenSafe(modelsTable, [
      table(
        [S.colModel, S.colVariant, S.colSize, S.colExpectedHash, S.colActualHash, S.colStatus, S.colLoadTime],
        models.map((m: ModelEntry) => {
          const r = byId.get(m.id);
          return [
            m.displayName,
            m.variant,
            `${mb(m.bytes)} MB`,
            el('code', { class: 'hash' }, [m.sha256]),
            el('code', { class: 'hash' }, [r?.actualSha256 ?? '—']),
            el('strong', { class: r?.status === 'ok' ? 'ok' : r ? 'bad' : '' }, [statusText(r)]),
            r ? `${String(Math.round(r.loadMs))} ms` : '—',
          ];
        }),
      ),
    ]);
  }
  const loadButton = el('button', { type: 'button', class: 'button' }, [S.loadButton]);
  loadButton.addEventListener('click', () => {
    loadButton.disabled = true;
    const names = new Map(models.map((m) => [m.id, m.displayName]));
    client
      .init(
        models.map((m) => m.id),
        (modelId, loaded, total) => {
          setText(modelsStatus, fill(S.loading, { model: names.get(modelId) ?? modelId, loaded: mb(loaded), total: mb(total) }));
        },
      )
      .then((result) => {
        showRuntime(result.runtime);
        showModels(result.models);
        loadedIds = result.models.filter((r) => r.status === 'ok').map((r) => r.id);
        setText(modelsStatus, S.loadDone);
      })
      .catch((error: unknown) => {
        setText(modelsStatus, describeError(error));
      })
      .finally(() => {
        loadButton.disabled = false;
      });
  });
  showModels([]);

  // --- Parity ---------------------------------------------------------------------
  const parityStatus = statusLine();
  const parityResults = el('div');
  const parityButton = el('button', { type: 'button', class: 'button' }, [S.parityButton]);
  parityButton.addEventListener('click', () => {
    if (!expected) return;
    if (loadedIds.length === 0) {
      setText(parityStatus, S.parityNeedsModels);
      return;
    }
    parityButton.disabled = true;
    runParity(client, expected, loadedIds, parityStatus)
      .then((nodes) => {
        replaceChildrenSafe(parityResults, nodes);
      })
      .catch((error: unknown) => {
        setText(parityStatus, describeError(error));
      })
      .finally(() => {
        parityButton.disabled = false;
      });
  });

  // --- Timing ---------------------------------------------------------------------
  const timingStatus = statusLine();
  const timingButton = el('button', { type: 'button', class: 'button' }, [S.timingButton]);
  timingButton.addEventListener('click', () => {
    const fixture = expected?.fixtures.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
    if (!fixture || loadedIds.length === 0) {
      setText(timingStatus, S.timingNeeds);
      return;
    }
    timingButton.disabled = true;
    runTiming(client, fixture.file, loadedIds, timingStatus)
      .catch((error: unknown) => {
        setText(timingStatus, describeError(error));
      })
      .finally(() => {
        timingButton.disabled = false;
      });
  });

  // --- Full pipeline on one image -------------------------------------------
  const pipelineStatus = statusLine();
  const pipelineOutput = el('pre', { class: 'result-json' });
  const pipelineInput = el('input', { type: 'file', id: 'pipeline-file', accept: 'image/jpeg,image/png,image/webp' });
  pipelineInput.addEventListener('change', () => {
    const file = pipelineInput.files?.[0];
    pipelineInput.value = '';
    if (!file) return;
    if (loadedIds.length === 0) {
      setText(pipelineStatus, S.pipelineNeedsModels);
      return;
    }
    setText(pipelineStatus, S.pipelineRunning);
    setText(pipelineOutput, '');
    runCheck(file, {
      detector: client,
      models: models.filter((m) => loadedIds.includes(m.id)).map((m) => ({ id: m.id, name: m.displayName })),
      thresholds: THRESHOLDS,
      app: APP_CONFIG,
      modelsVersion: MODELS_CONFIG.modelsVersion,
    })
      .then((result) => {
        setText(pipelineStatus, fill(S.pipelineDone, { headline: result.headline, ms: result.durationMs }));
        setText(pipelineOutput, JSON.stringify(result, null, 2));
      })
      .catch((error: unknown) => {
        setText(pipelineStatus, describeError(error));
      });
  });

  return el('div', { class: 'diagnostics' }, [
    section(S.runtimeHeading, [runtimeBody]),
    section(S.selftestHeading, [el('p', {}, [S.selftestIntro]), selftestButton, selftestStatus]),
    section(
      S.modelsHeading,
      models.length === 0 ? [el('p', {}, [S.noModels])] : [loadButton, modelsStatus, modelsTable],
    ),
    section(S.parityHeading, [
      el('p', {}, [fill(S.parityIntro, { tolerance: PARITY_TOLERANCE })]),
      expected ? parityButton : el('p', {}, [S.noFixtures]),
      parityStatus,
      parityResults,
    ]),
    section(S.pipelineHeading, [
      el('p', {}, [S.pipelineIntro]),
      el('label', { for: 'pipeline-file' }, [S.pipelineChoose]),
      ' ',
      pipelineInput,
      pipelineStatus,
      pipelineOutput,
    ]),
    section(S.timingHeading, [
      el('p', {}, [fill(S.timingIntro, { runs: TIMING_RUNS, views: APP_CONFIG.features.views })]),
      timingButton,
      timingStatus,
    ]),
  ]);
}

async function runParity(
  client: DetectorClient,
  expected: ExpectedScores,
  modelIds: readonly string[],
  status: HTMLElement,
): Promise<Child[]> {
  const browser = new Map<string, Map<string, { pAi: number; pixelMean: readonly number[] }>>();
  for (const id of modelIds) browser.set(id, new Map());

  for (const [index, fixture] of expected.fixtures.entries()) {
    setText(status, fill(S.parityRunning, { index: index + 1, count: expected.fixtures.length }));
    const bitmap = await loadFixtureBitmap(fixture.file);
    const result = await client.check(bitmap, { modelIds, views: 1, debug: true });
    for (const score of result.scores) {
      const view = score.views[0];
      if (view) browser.get(score.modelId)?.set(fixture.file, { pAi: view.pAi, pixelMean: score.debug?.pixelMean ?? [] });
    }
  }

  const summaries: string[] = [];
  const tables: Child[] = [];
  for (const id of modelIds) {
    const entry = MODELS_CONFIG.models.find((m) => m.id === id);
    const name = entry?.displayName ?? id;
    const exp = expected.models.get(id);
    if (!exp) {
      summaries.push(fill(S.parityMissingModel, { model: name }));
      continue;
    }
    if (entry && exp.revision !== entry.source.revision) {
      summaries.push(fill(S.parityRevisionMismatch, { model: name }));
    }
    let maxDelta = 0;
    const failures: string[] = [];
    const rows = expected.fixtures.map((fixture) => {
      const want = exp.results.get(fixture.file);
      const got = browser.get(id)?.get(fixture.file);
      if (!want || !got) {
        failures.push(fixture.file);
        return [fixture.file, '—', '—', '—', S.fail];
      }
      const expectedP = want[exp.chosenVariant];
      const delta = Math.abs(got.pAi - expectedP);
      const pass = delta <= PARITY_TOLERANCE;
      maxDelta = Math.max(maxDelta, delta);
      if (!pass) failures.push(fixture.file);
      const detail = pass
        ? S.pass
        : `${S.fail} (pixel mean ${got.pixelMean.map((v) => fmt(v, 3)).join('/')} vs ${want.pixelMean.map((v) => fmt(v, 3)).join('/')})`;
      return [fixture.file, fmt(expectedP), fmt(got.pAi), fmt(delta), detail];
    });
    summaries.push(fill(failures.length === 0 ? S.parityModelPass : S.parityModelFail, { model: name, delta: fmt(maxDelta) }));
    tables.push(
      el('h3', {}, [name]),
      table([S.colFixture, S.colExpected, S.colBrowser, S.colDelta, S.colResult], rows),
    );
  }
  setText(status, summaries.join(' · '));
  return [el('ul', {}, summaries.map((s) => el('li', {}, [s]))), ...tables];
}

async function runTiming(
  client: DetectorClient,
  file: string,
  modelIds: readonly string[],
  status: HTMLElement,
): Promise<void> {
  const views = APP_CONFIG.features.views;
  // One untimed warm-up run.
  await client.check(await loadFixtureBitmap(file), { modelIds, views });
  const times: number[] = [];
  for (let i = 0; i < TIMING_RUNS; i++) {
    setText(status, fill(S.timingRunning, { index: i + 1, runs: TIMING_RUNS }));
    const bitmap = await loadFixtureBitmap(file);
    const started = performance.now();
    await client.check(bitmap, { modelIds, views });
    times.push(performance.now() - started);
  }
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  setText(
    status,
    fill(S.timingResult, {
      avg: Math.round(avg),
      min: Math.round(Math.min(...times)),
      max: Math.round(Math.max(...times)),
      runs: TIMING_RUNS,
    }),
  );
}
