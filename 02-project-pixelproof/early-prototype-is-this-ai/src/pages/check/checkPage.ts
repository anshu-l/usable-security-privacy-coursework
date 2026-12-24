/**
 * Check page controller (SPEC §8.1, §4.2).
 *
 *  - Loads and verifies the detectors on page load, showing progress. The user may choose an
 *    image meanwhile; it is checked as soon as the models are ready.
 *  - One primary action: "Check an image" (file picker), plus drag-and-drop and paste.
 *  - One check at a time; the button is disabled while checking.
 *  - After a check, focus moves to the result heading; progress is announced politely.
 *  - Privacy: nothing is stored; the thumbnail's blob: URL is revoked when replaced or when
 *    the page is hidden, and the result is cleared on page hide. URL parameters are ignored.
 */
import { APP_CONFIG, enabledModels, MODELS_CONFIG, THRESHOLDS, type ModelEntry } from '../../engine/config';
import type { DetectorClient } from '../../engine/detectorClient';
import { sniffFormat, MIME_TYPES } from '../../engine/intake';
import { errorResult, runCheck, type PipelineDeps } from '../../engine/pipeline';
import type { CheckResult } from '../../engine/result';
import { el, replaceChildrenSafe, setText } from '../../shared/el';
import { toAppError, type ErrorCode } from '../../shared/errors';
import { fill } from '../../shared/format';
import { createObjectUrl, revokeAllObjectUrls, revokeObjectUrl } from '../../shared/objectUrls';
import { dismissIntro, isIntroDismissed } from '../../shared/prefs';
import { STRINGS } from '../../shared/strings.en';
import { pickFromClipboard, pickFromList, type FilePick } from './fileSources';
import { formatCheckedDate, resultSummaryText } from './summary';
import { renderHowItWorks, renderIntro, renderResultCard } from './view';

const C = STRINGS.check;

type ModelState =
  | { readonly kind: 'loading'; readonly percent: number }
  | { readonly kind: 'ready'; readonly models: readonly { readonly id: string; readonly name: string }[] }
  | { readonly kind: 'blocked'; readonly code: ErrorCode };

export interface CheckPageDeps {
  readonly client: Pick<DetectorClient, 'init' | 'check'>;
  readonly models?: readonly ModelEntry[];
  readonly runCheck?: (file: Blob, deps: PipelineDeps) => Promise<CheckResult>;
  readonly writeClipboard?: (text: string) => Promise<void>;
  /** Where page-level listeners (paste, drop, pagehide) are attached. */
  readonly target?: Window;
}

export interface CheckPage {
  /** Checks a file as if the user had chosen it (used by the UI and by tests). */
  handlePick(pick: FilePick | null): void;
  /** Resolves when the model loading attempt has finished. */
  readonly ready: Promise<void>;
}

/** Makes a thumbnail Blob typed by the file's magic bytes, or null if it isn't a supported image. */
async function thumbnailBlob(file: Blob): Promise<Blob | null> {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const format = sniffFormat(head);
  if (format === null || format === 'heic') return null;
  return new Blob([file], { type: MIME_TYPES[format] });
}

export function mountCheckPage(root: HTMLElement, deps: CheckPageDeps): CheckPage {
  const models = deps.models ?? enabledModels();
  const run = deps.runCheck ?? runCheck;
  const win = deps.target ?? window;
  const writeClipboard =
    deps.writeClipboard ?? ((text: string): Promise<void> => navigator.clipboard.writeText(text));

  let modelState: ModelState = { kind: 'loading', percent: 0 };
  let busy = false;
  let pending: File | null = null;
  let thumbnailUrl: string | null = null;

  // --- Layout -------------------------------------------------------------------
  const fileInput = el('input', {
    type: 'file',
    id: 'file-input',
    class: 'visually-hidden',
    accept: 'image/jpeg,image/png,image/webp',
    'aria-label': C.fileInputLabel,
    // Reached through the visible button; kept out of the tab order.
    tabindex: -1,
  });
  const primary = el('button', { type: 'button', class: 'button button-primary', id: 'check-button' }, [C.primaryButton]);
  const hint = el('p', { class: 'drop-hint' }, [C.dropHint]);
  const dropzone = el('div', { class: 'dropzone' }, [primary, fileInput, hint, el('p', { class: 'muted' }, [C.formats])]);
  const status = el('p', { class: 'status-line', id: 'status', role: 'status', 'aria-live': 'polite' });
  const resultArea = el('div', { class: 'result-area' });

  const main = el('main', { id: 'main', class: 'page-main' }, [
    isIntroDismissed() ? null : renderIntro(dismissIntro),
    el('section', { class: 'checker', 'aria-labelledby': 'check-heading' }, [
      el('h1', { id: 'check-heading' }, [C.heading]),
      dropzone,
      status,
      resultArea,
    ]),
    renderHowItWorks(models),
  ]);
  root.append(main);

  // --- State updates --------------------------------------------------------------
  function refreshControls(): void {
    primary.disabled = busy;
    dropzone.classList.toggle('is-busy', busy);
  }

  function showStatus(): void {
    if (modelState.kind === 'loading') {
      setStatus(fill(pending ? C.preparingWithImage : C.preparing, { percent: modelState.percent }), true);
    } else if (busy) {
      setStatus(C.checking, true);
    }
  }

  function clearResult(): void {
    if (thumbnailUrl !== null) revokeObjectUrl(thumbnailUrl);
    thumbnailUrl = null;
    replaceChildrenSafe(resultArea, []);
  }

  function footerText(verdict: CheckResult['verdict']): string {
    const values = { version: APP_CONFIG.appVersion, date: formatCheckedDate(`${APP_CONFIG.checkerUpdated}T00:00:00Z`) };
    return fill(verdict === 'ERROR' ? C.footerError : C.footer, values);
  }

  /** The status line is always read out; once the result card shows the same words, it is hidden visually. */
  function setStatus(text: string, visible: boolean): void {
    setText(status, text);
    status.classList.toggle('visually-hidden', !visible);
  }

  function showResult(result: CheckResult, thumbnail: string | null): void {
    clearResult();
    thumbnailUrl = thumbnail;
    const parts = renderResultCard(result, { thumbnailUrl: thumbnail, footer: footerText(result.verdict) });
    parts.checkAnother.addEventListener('click', () => {
      clearResult();
      setStatus('', true);
      primary.focus();
      fileInput.click();
    });
    parts.copy?.addEventListener('click', () => {
      writeClipboard(resultSummaryText(result)).then(
        () => {
          setText(parts.copyStatus, C.copied);
        },
        () => {
          setText(parts.copyStatus, C.copyFailed);
        },
      );
    });
    resultArea.append(parts.card);
    setStatus(fill(C.resultAnnouncement, { headline: result.headline }), false);
    parts.heading.focus();
  }

  function pipelineDeps(ready: Extract<ModelState, { kind: 'ready' }>): PipelineDeps {
    return {
      detector: deps.client,
      models: ready.models,
      thresholds: THRESHOLDS,
      app: APP_CONFIG,
      modelsVersion: MODELS_CONFIG.modelsVersion,
    };
  }

  async function checkFile(file: File): Promise<void> {
    if (modelState.kind === 'blocked') {
      showResult(errorResult(modelState.code, pipelineDeps({ kind: 'ready', models: [] }), performance.now()), null);
      return;
    }
    if (modelState.kind === 'loading') {
      pending = file;
      clearResult();
      showStatus();
      return;
    }
    busy = true;
    refreshControls();
    clearResult();
    showStatus();
    try {
      const result = await run(file, pipelineDeps(modelState));
      const thumb = result.verdict === 'ERROR' ? null : await thumbnailBlob(file);
      showResult(result, thumb ? createObjectUrl(thumb) : null);
      if (result.errorCode === 'worker_crashed') void loadModels();
    } finally {
      busy = false;
      refreshControls();
    }
  }

  function handlePick(pick: FilePick | null): void {
    if (pick === null) return;
    if (busy) {
      setStatus(STRINGS.errors.busy, true);
      return;
    }
    if ('error' in pick) {
      clearResult();
      showResult(errorResult(pick.error, pipelineDeps({ kind: 'ready', models: [] }), performance.now()), null);
      return;
    }
    void checkFile(pick.file);
  }

  // --- Model loading ------------------------------------------------------------------
  async function loadModels(): Promise<void> {
    modelState = { kind: 'loading', percent: 0 };
    showStatus();
    const totalBytes = models.reduce((sum, m) => sum + m.bytes, 0);
    const loaded = new Map<string, number>();
    try {
      const init = await deps.client.init(
        models.map((m) => m.id),
        (modelId, bytes) => {
          loaded.set(modelId, bytes);
          const sum = [...loaded.values()].reduce((a, b) => a + b, 0);
          modelState = { kind: 'loading', percent: totalBytes > 0 ? Math.min(99, Math.floor((sum / totalBytes) * 100)) : 0 };
          showStatus();
        },
      );
      const integrity = init.models.some((r) => r.status === 'integrity');
      const failed = init.models.length === 0 || init.models.some((r) => r.status !== 'ok');
      modelState = integrity
        ? { kind: 'blocked', code: 'model_integrity' }
        : failed
          ? { kind: 'blocked', code: 'model_load_failed' }
          : { kind: 'ready', models: models.map((m) => ({ id: m.id, name: m.displayName })) };
    } catch (error) {
      modelState = { kind: 'blocked', code: toAppError(error).code };
    }
    if (modelState.kind === 'blocked') {
      setStatus(STRINGS.errors[modelState.code], true);
    } else if (!pending) {
      setStatus(C.ready, true);
    }
    const queued = pending;
    pending = null;
    if (queued) await checkFile(queued);
  }

  // --- Events -----------------------------------------------------------------------------
  primary.addEventListener('click', () => {
    fileInput.click();
  });
  fileInput.addEventListener('change', () => {
    const pick = pickFromList(fileInput.files);
    fileInput.value = '';
    handlePick(pick);
  });
  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    dropzone.classList.add('is-dragging');
    setText(hint, C.dropActive);
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('is-dragging');
    setText(hint, C.dropHint);
  });
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    dropzone.classList.remove('is-dragging');
    setText(hint, C.dropHint);
    handlePick(pickFromList(event.dataTransfer?.files));
  });
  // Dropping outside the zone must not make the browser open the file in the tab.
  win.addEventListener('dragover', (event) => {
    event.preventDefault();
  });
  win.addEventListener('drop', (event) => {
    event.preventDefault();
  });
  // Paste: only the files in the paste event are read (SPEC C14).
  win.addEventListener('paste', (event) => {
    handlePick(pickFromClipboard(event.clipboardData));
  });
  // Leaving the page: drop the image from memory (SPEC P2).
  win.addEventListener('pagehide', () => {
    clearResult();
    revokeAllObjectUrls();
    pending = null;
  });

  refreshControls();
  const ready = loadModels();
  return { handlePick, ready };
}
