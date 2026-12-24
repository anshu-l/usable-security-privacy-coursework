/**
 * Check page behaviour (SPEC §8.1, §4.2) with a fake detector and a fake pipeline.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ModelEntry } from '../../src/engine/config';
import type { InitResult } from '../../src/engine/detectorClient';
import type { PipelineDeps } from '../../src/engine/pipeline';
import type { CheckResult } from '../../src/engine/result';
import { mountCheckPage, type CheckPage } from '../../src/pages/check/checkPage';
import { AppError } from '../../src/shared/errors';
import { revokeAllObjectUrls } from '../../src/shared/objectUrls';
import { STRINGS } from '../../src/shared/strings.en';
import { installFakeObjectUrls } from '../helpers/blobUrls';
import { buildPng } from '../helpers/imageBuilders';
import { XSS_PAYLOADS } from '../helpers/payloads';

const MODELS = [
  { id: 'ateeqq', displayName: 'SigLIP detector', bytes: 1000, source: { repo: 'A/a', license: 'Apache-2.0' } },
  { id: 'smogy', displayName: 'Swin detector', bytes: 3000, source: { repo: 'S/s', license: 'CC-BY-NC-4.0' } },
] as unknown as ModelEntry[];

function result(overrides: Partial<CheckResult> = {}): CheckResult {
  return {
    schemaVersion: 1,
    verdict: 'SIGNS',
    headline: STRINGS.verdicts.SIGNS.headline,
    subtext: STRINGS.verdicts.SIGNS.subtext,
    reasons: [STRINGS.reasons.detectorsSigns],
    nextSteps: [...STRINGS.nextSteps],
    metadataFindings: [
      { kind: 'camera', type: 'note', source: 'exif_camera', sentence: STRINGS.metadata.camera, rawValue: 'Apple iPhone 15' },
    ],
    quality: { flags: [], reliability: 'normal', jpegQuality: 88 },
    models: [
      { id: 'ateeqq', name: 'SigLIP detector', score: 0.82, viewScores: [0.84, 0.8], viewSpread: 0.04 },
      { id: 'smogy', name: 'Swin detector', score: 0.9, viewScores: [0.9, 0.9], viewSpread: 0 },
    ],
    checkedCredentials: null,
    mean: 0.86,
    modelSpread: 0.08,
    maxViewSpread: 0.04,
    thresholdsVersion: 't-1',
    thresholdsUsed: { ai: 0.7, real: 0.3, maxModelSpread: 0.5, maxViewSpread: 0.35 },
    appVersion: '0.4.0',
    modelsVersion: 'm-1',
    checkedAt: '2026-10-01T12:00:00.000Z',
    durationMs: 1234,
    errorCode: null,
    ...overrides,
  };
}

interface Harness {
  page: CheckPage;
  root: HTMLElement;
  init: Mock;
  runCheck: Mock<(file: Blob, deps: PipelineDeps) => Promise<CheckResult>>;
  clipboard: Mock<(text: string) => Promise<void>>;
  resolveInit: (value: InitResult) => void;
  rejectInit: (error: unknown) => void;
  progress: (modelId: string, bytes: number) => void;
}

const okInit = (): InitResult => ({
  runtime: { ortVersion: '1.30.0', crossOriginIsolated: true, numThreads: 4, backend: 'wasm' },
  models: MODELS.map((m) => ({ id: m.id, status: 'ok' as const, actualSha256: 'a'.repeat(64), loadMs: 1 })),
});

function mount(): Harness {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  let resolveInit: (value: InitResult) => void = () => undefined;
  let rejectInit: (error: unknown) => void = () => undefined;
  let progress: (modelId: string, bytes: number) => void = () => undefined;
  const init = vi.fn((_ids: readonly string[], onProgress?: (id: string, loaded: number, total: number) => void) => {
    progress = (id, bytes) => onProgress?.(id, bytes, 0);
    return new Promise<InitResult>((resolve, reject) => {
      resolveInit = resolve;
      rejectInit = reject;
    });
  });
  const runCheck = vi.fn<(file: Blob, deps: PipelineDeps) => Promise<CheckResult>>(() => Promise.resolve(result()));
  const clipboard = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
  const page = mountCheckPage(root, {
    client: { init, check: vi.fn() },
    models: MODELS,
    runCheck,
    writeClipboard: clipboard,
  });
  return {
    page,
    root,
    init,
    runCheck,
    clipboard,
    resolveInit: (v) => { resolveInit(v); },
    rejectInit: (e) => { rejectInit(e); },
    progress: (id, b) => { progress(id, b); },
  };
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const status = (root: HTMLElement): string => root.querySelector('#status')?.textContent ?? '';
const png = (name = 'holiday.png'): File => new File([buildPng({ width: 300, height: 300 })], name);

let revoke: ReturnType<typeof vi.fn>;
beforeEach(() => {
  revoke = installFakeObjectUrls().revoke;
  localStorage.clear();
});
afterEach(() => {
  revokeAllObjectUrls();
  vi.restoreAllMocks();
});

describe('first visit and loading', () => {
  it('shows the intro until dismissed, and remembers only that flag', () => {
    const { root } = mount();
    expect(root.querySelector('.intro')?.textContent).toContain(STRINGS.intro.lines[2]);
    root.querySelector<HTMLButtonElement>('.intro button')?.click();
    expect(root.querySelector('.intro')).toBeNull();
    expect(Object.keys(localStorage)).toEqual(['is-this-ai:intro-dismissed:v1']);
    const again = mount();
    expect(again.root.querySelector('.intro')).toBeNull();
  });

  it('shows download progress, then "ready"', async () => {
    const h = mount();
    expect(status(h.root)).toBe('Getting the checker ready… 0% (first time only; this can take a minute)');
    h.progress('ateeqq', 1000);
    expect(status(h.root)).toBe('Getting the checker ready… 25% (first time only; this can take a minute)');
    h.progress('smogy', 3000);
    expect(status(h.root)).toBe('Getting the checker ready… 99% (first time only; this can take a minute)');
    h.resolveInit(okInit());
    await h.page.ready;
    expect(status(h.root)).toBe(STRINGS.check.ready);
    expect(h.init).toHaveBeenCalledWith(['ateeqq', 'smogy'], expect.any(Function));
  });

  it('checks an image chosen during loading as soon as the models are ready', async () => {
    const h = mount();
    h.page.handlePick({ file: png() });
    expect(status(h.root)).toContain('Your image will be checked as soon as it is ready.');
    expect(h.runCheck).not.toHaveBeenCalled();
    h.resolveInit(okInit());
    await h.page.ready;
    await settle();
    expect(h.runCheck).toHaveBeenCalledTimes(1);
    expect(h.root.querySelector('.result-card')).not.toBeNull();
  });

  it('lists the detectors and the privacy explanation in "How this works"', () => {
    const { root } = mount();
    const how = root.querySelector('#how-this-works')?.textContent ?? '';
    expect(how).toContain('SigLIP detector, from A/a (licence: Apache-2.0)');
    expect(how).toContain(STRINGS.howItWorks.privacy[2]);
  });
});

describe('a check', () => {
  async function ready(): Promise<Harness> {
    const h = mount();
    h.resolveInit(okInit());
    await h.page.ready;
    return h;
  }

  it('shows the result card and moves focus to the headline', async () => {
    const h = await ready();
    h.page.handlePick({ file: png() });
    await settle();
    const card = h.root.querySelector('.result-card');
    expect(card?.classList.contains('verdict-signs')).toBe(true);
    const heading = h.root.querySelector<HTMLElement>('#result-heading');
    expect(heading?.textContent).toBe('Signs of AI found');
    expect(document.activeElement).toBe(heading);
    expect(card?.querySelector('.verdict-icon')?.getAttribute('aria-hidden')).toBe('true');
    expect(status(h.root)).toBe('Result: Signs of AI found');
    expect(h.root.querySelector('#status')?.classList.contains('visually-hidden')).toBe(true);
    const text = card?.textContent ?? '';
    expect(text).toContain(STRINGS.reasons.detectorsSigns);
    expect(text).toContain(STRINGS.nextSteps[0]);
    expect(text).toContain('SigLIP detector: detector score 0.82');
    expect(text).toContain('Original image 0.84, slightly altered copy 0.80');
    expect(text).toContain(STRINGS.check.scoreNote);
    expect(text).toContain('Settings version t-1');
    expect(text).toContain('Camera make and model: Apple iPhone 15');
    expect(text).toContain('Estimated JPEG quality: 88 out of 100.');
    expect(text).toContain('Checked in 1.2 seconds.');
    expect(text).toContain('Checked in your browser only. Nothing was uploaded.');
    expect(card?.querySelector('img.result-thumb')?.getAttribute('src')).toMatch(/^blob:/);
  });

  it('never shows the file name', async () => {
    const h = await ready();
    h.page.handlePick({ file: png('<img src=x onerror=alert(1)>secret-name.png') });
    await settle();
    expect(document.body.textContent).not.toContain('secret-name');
  });

  it.each(XSS_PAYLOADS.map((p) => [p]))('renders payload %j in reasons and metadata as text', async (payload) => {
    const h = await ready();
    h.runCheck.mockResolvedValueOnce(
      result({
        reasons: [payload],
        metadataFindings: [{ kind: 'ai_claim', type: 'claim', source: 'png_text', sentence: 'x', rawValue: payload }],
      }),
    );
    h.page.handlePick({ file: png() });
    await settle();
    const card = h.root.querySelector('.result-card');
    expect(card?.textContent).toContain(payload);
    expect(card?.querySelectorAll('script, iframe, svg, a, img:not(.result-thumb)')).toHaveLength(0);
  });

  it('shows ERROR results without scores, next steps or copy button', async () => {
    const h = await ready();
    h.runCheck.mockResolvedValueOnce(
      result({ verdict: 'ERROR', headline: STRINGS.verdicts.ERROR.headline, subtext: STRINGS.errors.heic, reasons: [], models: [], errorCode: 'heic' }),
    );
    h.page.handlePick({ file: png() });
    await settle();
    const card = h.root.querySelector('.result-card');
    expect(card?.classList.contains('verdict-error')).toBe(true);
    expect(card?.textContent).toContain(STRINGS.errors.heic);
    expect(card?.querySelector('details')).toBeNull();
    expect(card?.querySelector('img')).toBeNull();
    expect(card?.textContent).not.toContain('This result is not proof');
    expect(card?.textContent).toContain('Nothing was sent anywhere.');
    expect([...(card?.querySelectorAll('button') ?? [])].map((b) => b.textContent)).toEqual([STRINGS.check.checkAnother]);
  });

  it('copies a plain-text summary on click', async () => {
    const h = await ready();
    h.page.handlePick({ file: png() });
    await settle();
    const copy = [...h.root.querySelectorAll('button')].find((b) => b.textContent === STRINGS.check.copySummary);
    copy?.click();
    await settle();
    expect(h.clipboard).toHaveBeenCalledWith(expect.stringContaining('Is This AI? result: Signs of AI found'));
    expect(h.root.querySelector('.copy-status')?.textContent).toBe(STRINGS.check.copied);
    h.clipboard.mockRejectedValueOnce(new Error('denied'));
    copy?.click();
    await settle();
    expect(h.root.querySelector('.copy-status')?.textContent).toBe(STRINGS.check.copyFailed);
  });

  it('"Check another image" clears the result, frees the thumbnail and opens the picker', async () => {
    const h = await ready();
    const pickerClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    h.page.handlePick({ file: png() });
    await settle();
    const again = [...h.root.querySelectorAll('button')].find((b) => b.textContent === STRINGS.check.checkAnother);
    again?.click();
    expect(h.root.querySelector('.result-card')).toBeNull();
    expect(revoke).toHaveBeenCalled();
    expect(pickerClick).toHaveBeenCalled();
    expect(document.activeElement?.id).toBe('check-button');
  });

  it('runs one check at a time', async () => {
    const h = await ready();
    let finish: (r: CheckResult) => void = () => undefined;
    h.runCheck.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    h.page.handlePick({ file: png() });
    await settle();
    expect(h.root.querySelector<HTMLButtonElement>('#check-button')?.disabled).toBe(true);
    expect(status(h.root)).toBe(STRINGS.check.checking);
    h.page.handlePick({ file: png() });
    expect(status(h.root)).toBe(STRINGS.errors.busy);
    finish(result());
    await settle();
    expect(h.runCheck).toHaveBeenCalledTimes(1);
    expect(h.root.querySelector<HTMLButtonElement>('#check-button')?.disabled).toBe(false);
  });

  it('refuses several files at once with a friendly message', async () => {
    const h = await ready();
    const input = h.root.querySelector<HTMLInputElement>('#file-input');
    if (!input) throw new Error('no input');
    Object.defineProperty(input, 'files', { value: [png(), png()], configurable: true });
    input.dispatchEvent(new Event('change'));
    expect(h.root.querySelector('.result-card')?.textContent).toContain(STRINGS.errors.one_at_a_time);
    expect(h.runCheck).not.toHaveBeenCalled();
  });

  it('reloads the models after the worker crashed', async () => {
    const h = await ready();
    h.runCheck.mockResolvedValueOnce(result({ verdict: 'ERROR', errorCode: 'worker_crashed', reasons: [] }));
    h.page.handlePick({ file: png() });
    await settle();
    expect(h.init).toHaveBeenCalledTimes(2);
  });
});

describe('blocked models', () => {
  it('refuses to check when a model file was changed', async () => {
    const h = mount();
    h.resolveInit({ ...okInit(), models: [{ id: 'ateeqq', status: 'integrity', actualSha256: 'b'.repeat(64), loadMs: 1 }, { id: 'smogy', status: 'ok', actualSha256: null, loadMs: 1 }] });
    await h.page.ready;
    expect(status(h.root)).toBe(STRINGS.errors.model_integrity);
    h.page.handlePick({ file: png() });
    await settle();
    expect(h.runCheck).not.toHaveBeenCalled();
    expect(h.root.querySelector('.result-card')?.textContent).toContain(STRINGS.errors.model_integrity);
  });

  it('refuses to check when a model failed to load or the worker died', async () => {
    const failed = mount();
    failed.resolveInit({ ...okInit(), models: [{ id: 'ateeqq', status: 'failed', actualSha256: null, loadMs: 1 }] });
    await failed.page.ready;
    expect(status(failed.root)).toBe(STRINGS.errors.model_load_failed);
    const crashed = mount();
    crashed.rejectInit(new AppError('worker_crashed'));
    await crashed.page.ready;
    expect(status(crashed.root)).toBe(STRINGS.errors.worker_crashed);
  });
});

describe('paste, drag-and-drop and leaving the page', () => {
  async function ready(): Promise<Harness> {
    const h = mount();
    h.resolveInit(okInit());
    await h.page.ready;
    return h;
  }

  function pasteEvent(files: File[]): Event {
    const event = new Event('paste');
    Object.defineProperty(event, 'clipboardData', { value: { files, items: [] } });
    return event;
  }

  it('checks a pasted image, and explains when the paste has none', async () => {
    const h = await ready();
    window.dispatchEvent(pasteEvent([png()]));
    await settle();
    expect(h.runCheck).toHaveBeenCalledTimes(1);
    window.dispatchEvent(pasteEvent([]));
    expect(h.root.querySelector('.result-card')?.textContent).toContain(STRINGS.errors.no_image_in_paste);
  });

  it('checks a dropped image and shows drag feedback', async () => {
    const h = await ready();
    const zone = h.root.querySelector<HTMLElement>('.dropzone');
    if (!zone) throw new Error('no dropzone');
    zone.dispatchEvent(new Event('dragover', { cancelable: true }));
    expect(zone.classList.contains('is-dragging')).toBe(true);
    expect(zone.textContent).toContain(STRINGS.check.dropActive);
    zone.dispatchEvent(new Event('dragleave'));
    expect(zone.classList.contains('is-dragging')).toBe(false);
    const drop = new Event('drop', { cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [png()] } });
    zone.dispatchEvent(drop);
    await settle();
    expect(drop.defaultPrevented).toBe(true);
    expect(h.runCheck).toHaveBeenCalledTimes(1);
    const stray = new Event('drop', { cancelable: true });
    window.dispatchEvent(stray);
    expect(stray.defaultPrevented).toBe(true);
    const strayOver = new Event('dragover', { cancelable: true });
    window.dispatchEvent(strayOver);
    expect(strayOver.defaultPrevented).toBe(true);
  });

  it('the button opens the file picker', async () => {
    const h = await ready();
    const pickerClick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    h.root.querySelector<HTMLButtonElement>('#check-button')?.click();
    expect(pickerClick).toHaveBeenCalledTimes(1);
  });

  it('clears the result and frees the image when the page is hidden', async () => {
    const h = await ready();
    h.page.handlePick({ file: png() });
    await settle();
    window.dispatchEvent(new Event('pagehide'));
    expect(h.root.querySelector('.result-card')).toBeNull();
    expect(revoke).toHaveBeenCalled();
  });
});
