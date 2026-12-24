/**
 * Lab Diagnostics UI with a fake detector client: self-test, model loading (including a
 * refused hash), parity pass/fail logic and the timing benchmark.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ScoresResult, DetectorClient, InitResult, SelftestResult } from '../../src/engine/detectorClient';
import { AppError } from '../../src/shared/errors';

const MODEL = {
  id: 'ateeqq',
  displayName: 'SigLIP detector (Ateeqq)',
  file: 'models/ateeqq/model.onnx',
  sha256: 'a'.repeat(64),
  bytes: 1_000_000,
  variant: 'int8',
  labels: ['ai', 'hum'],
  aiIndex: 0,
  source: { repo: 'x/y', revision: '1'.repeat(40), license: 'MIT', url: 'https://huggingface.co/x/y' },
  enabled: true,
};

vi.mock('../../src/engine/config', () => ({
  APP_CONFIG: { appVersion: '0.1.0', checkerUpdated: '2026-10-01', features: { views: 2, labWebGpu: false } },
  MODELS_CONFIG: { modelsVersion: 'test', models: [MODEL] },
  THRESHOLDS: { version: 't', ai: 0.7, real: 0.3, maxModelSpread: 0.5, maxViewSpread: 0.35, reducedReliabilityMargin: 0.1 },
  enabledModels: () => [MODEL],
}));

const FIXTURES = [
  { file: 'fx01_a_224x224.png', width: 224, height: 224 },
  { file: 'fx02_b_512x384.png', width: 512, height: 384 },
];
vi.mock('../../src/pages/lab/fixtures', () => ({
  PARITY_TOLERANCE: 0.05,
  installedExpected: () => ({
    generatedAt: 'now',
    fixtures: FIXTURES,
    models: new Map([
      [
        'ateeqq',
        {
          revision: '1'.repeat(40),
          aiIndex: 0,
          chosenVariant: 'onnx_int8',
          results: new Map([
            ['fx01_a_224x224.png', { pytorch: 0.2, onnx_fp32: 0.2, onnx_int8: 0.21, pixelMean: [0, 0, 0], probe: [] }],
            ['fx02_b_512x384.png', { pytorch: 0.8, onnx_fp32: 0.8, onnx_int8: 0.8, pixelMean: [0, 0, 0], probe: [] }],
          ]),
        },
      ],
    ]),
  }),
  loadFixtureBitmap: vi.fn(() => Promise.resolve({ width: 1, height: 1, close: () => undefined })),
}));

const intakeSelftest = vi.fn(() => Promise.resolve({ width: 3000, height: 2000, outWidth: 2048, outHeight: 1365, ms: 40 }));
vi.mock('../../src/pages/lab/intakeSelftest', () => ({ runIntakeSelftest: () => intakeSelftest() }));

const runCheckMock = vi.fn();
vi.mock('../../src/engine/pipeline', () => ({ runCheck: (...args: unknown[]) => runCheckMock(...args) as unknown }));

const { renderDiagnostics } = await import('../../src/pages/lab/diagnostics');

const runtime = { ortVersion: '1.30.0', crossOriginIsolated: true, numThreads: 4, backend: 'wasm' as const };

interface FakeClient {
  selftest: Mock<() => Promise<SelftestResult>>;
  init: Mock<(ids: readonly string[], onProgress?: (id: string, a: number, b: number) => void) => Promise<InitResult>>;
  check: Mock<(image: unknown, options: unknown) => Promise<ScoresResult>>;
}
const asClient = (fake: FakeClient): DetectorClient => fake as unknown as DetectorClient;

function fakeClient(browserScores: readonly number[]): FakeClient {
  let call = 0;
  return {
    selftest: vi.fn(() => Promise.resolve({ runtime, logits: [-0.2, 0.175], ms: 12 })),
    init: vi.fn((_ids: readonly string[], onProgress?: (id: string, a: number, b: number) => void) => {
      onProgress?.('ateeqq', 500_000, 1_000_000);
      return Promise.resolve({
        runtime,
        models: [{ id: 'ateeqq', status: 'ok' as const, actualSha256: 'a'.repeat(64), loadMs: 40 }],
      });
    }),
    check: vi.fn(() => {
      const pAi = browserScores[call++ % browserScores.length] ?? 0;
      return Promise.resolve({
        scores: [{ modelId: 'ateeqq', views: [{ pAi, logits: [1, 0] }], ms: 5, debug: { pixelMean: [0.1, 0.2, 0.3] as const, probe: [] } }],
        ms: 6,
      });
    }),
  };
}

const button = (root: HTMLElement, text: string): HTMLButtonElement => {
  const found = [...root.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`button ${text} not found`);
  return found;
};
const statusAfter = (b: HTMLElement): string => {
  let node = b.nextElementSibling;
  while (node && !node.classList.contains('status')) node = node.nextElementSibling;
  return node?.textContent ?? '';
};
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

let root: HTMLElement;
beforeEach(() => {
  document.body.replaceChildren();
});
afterEach(() => {
  root.remove();
});

describe('Diagnostics', () => {
  it('runs the self-test and shows the runtime', async () => {
    const client = fakeClient([0.2]);
    root = renderDiagnostics(asClient(client));
    document.body.append(root);
    const run = button(root, 'Run self-test');
    run.click();
    expect(run.disabled).toBe(true);
    await settle();
    expect(statusAfter(run)).toMatch(/^Passed: logits -0\.2000, 0\.1750/);
    expect(statusAfter(run)).toContain('Intake self-test passed: a 3000×2000 test image was checked, opened and resized to 2048×1365');
    expect(root.textContent).toContain('1.30.0');
    expect(run.disabled).toBe(false);
  });

  it('reports a failing intake self-test without details', async () => {
    intakeSelftest.mockRejectedValueOnce(new TypeError('secret detail'));
    root = renderDiagnostics(asClient(fakeClient([0.2])));
    const run = button(root, 'Run self-test');
    run.click();
    await settle();
    expect(statusAfter(run)).toContain('Intake self-test failed: TypeError');
    expect(statusAfter(run)).not.toContain('secret');
    intakeSelftest.mockRejectedValueOnce('odd');
    run.click();
    await settle();
    expect(statusAfter(run)).toContain('Intake self-test failed: unknown');
  });

  it('runs the full pipeline on a chosen image and shows the result as text', async () => {
    const client = fakeClient([0.2]);
    root = renderDiagnostics(asClient(client));
    document.body.append(root);
    const input = root.querySelector<HTMLInputElement>('#pipeline-file');
    if (!input) throw new Error('no input');
    const choose = (): void => {
      Object.defineProperty(input, 'files', { value: [new File(['x'], 'photo.jpg')], configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    const status = (): string => root.querySelector('#pipeline-file')?.nextElementSibling?.textContent ?? '';
    choose();
    expect(status()).toBe('Load the models first.');
    button(root, 'Load and verify models').click();
    await settle();
    runCheckMock.mockResolvedValueOnce({ headline: 'Signs of AI found', durationMs: 42, verdict: 'SIGNS', reasons: ['<img src=x onerror=alert(1)>'] });
    choose();
    await settle();
    expect(status()).toBe('Signs of AI found (42 ms)');
    expect(root.querySelector('pre')?.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(root.querySelector('pre img')).toBeNull();
    expect(runCheckMock).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ models: [{ id: 'ateeqq', name: 'SigLIP detector (Ateeqq)' }], modelsVersion: 'test' }));
    runCheckMock.mockRejectedValueOnce(new AppError('busy'));
    choose();
    await settle();
    expect(status()).toContain('Please wait for the current check to finish.');
    Object.defineProperty(input, 'files', { value: [], configurable: true });
    input.dispatchEvent(new Event('change'));
  });

  it('reports a failing or crashing self-test', async () => {
    const client = fakeClient([0.2]);
    client.selftest.mockResolvedValueOnce({ runtime, logits: [1, 1], ms: 1 });
    client.selftest.mockRejectedValueOnce(new AppError('worker_crashed'));
    root = renderDiagnostics(asClient(client));
    const run = button(root, 'Run self-test');
    run.click();
    await settle();
    expect(statusAfter(run)).toMatch(/^Failed/);
    run.click();
    await settle();
    expect(statusAfter(run)).toContain('Something went wrong while checking');
  });

  it('shows expected and actual hashes, including a refused model', async () => {
    const client = fakeClient([0.2]);
    client.init.mockResolvedValueOnce({
      runtime,
      models: [{ id: 'ateeqq', status: 'integrity' as const, actualSha256: 'b'.repeat(64), loadMs: 40 }],
    });
    root = renderDiagnostics(asClient(client));
    button(root, 'Load and verify models').click();
    await settle();
    expect(root.textContent).toContain('REFUSED: file damaged or changed');
    expect(root.textContent).toContain('b'.repeat(64));
    // Nothing loaded, so parity needs models first.
    const parity = button(root, 'Run parity test');
    parity.click();
    expect(statusAfter(parity)).toBe('Load the models first.');
  });

  it('passes parity when browser scores are within 0.05', async () => {
    const client = fakeClient([0.23, 0.79]);
    root = renderDiagnostics(asClient(client));
    button(root, 'Load and verify models').click();
    await settle();
    expect(root.textContent).toContain('OK, hash matches');
    const parity = button(root, 'Run parity test');
    parity.click();
    await settle();
    expect(statusAfter(parity)).toBe('SigLIP detector (Ateeqq): PASS (largest difference 0.0200)');
    expect(client.check).toHaveBeenCalledWith(expect.anything(), { modelIds: ['ateeqq'], views: 1, debug: true });
  });

  it('fails parity when a score is off by more than 0.05', async () => {
    const client = fakeClient([0.21, 0.6]);
    root = renderDiagnostics(asClient(client));
    button(root, 'Load and verify models').click();
    await settle();
    const parity = button(root, 'Run parity test');
    parity.click();
    await settle();
    expect(statusAfter(parity)).toBe('SigLIP detector (Ateeqq): FAIL (largest difference 0.2000)');
    expect(root.textContent).toContain('FAIL (pixel mean');
  });

  it('runs the timing benchmark on the largest test image', async () => {
    const client = fakeClient([0.5]);
    root = renderDiagnostics(asClient(client));
    const timing = button(root, 'Run timing benchmark');
    timing.click();
    expect(statusAfter(timing)).toBe('Needs loaded models and installed test images.');
    button(root, 'Load and verify models').click();
    await settle();
    timing.click();
    for (let i = 0; i < 15; i++) await settle();
    expect(statusAfter(timing)).toMatch(/^Average \d+ ms per check/);
    expect(client.check).toHaveBeenCalledTimes(11); // 1 warm-up + 10 timed
    expect(client.check).toHaveBeenLastCalledWith(expect.anything(), { modelIds: ['ateeqq'], views: 2 });
  });
});
