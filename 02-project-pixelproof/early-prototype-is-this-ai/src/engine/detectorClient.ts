/**
 * Page-side client for the detector worker (SPEC §6.3 step 5, controls C1, C5, C10).
 *
 * - The worker is created through a Trusted Types policy ("detector-worker") that accepts
 *   exactly one URL: our own bundled worker script. This is the only `new Worker` in the app.
 * - One request at a time; a second request while one is running is refused ("busy").
 * - Every response is validated against the request it answers (protocol.ts).
 * - If the worker crashes or hangs, it is restarted once; after that the client reports
 *   "worker_crashed" and the page shows a friendly error.
 */
import workerScriptUrl from './worker/detector.worker.ts?worker&url';
import { AppError } from '../shared/errors';
import type { ProvenanceSummary } from './provenance';
import { devWarn } from '../shared/log';
import {
  parseResponse,
  PROTOCOL_VERSION,
  type ModelLoadReport,
  type ModelScores,
  type PendingContext,
  type RuntimeInfo,
  type WorkerRequest,
  type WorkerResponse,
} from './worker/protocol';

export const TRUSTED_TYPES_POLICY = 'detector-worker';
const CHECK_TIMEOUT_MS = 60_000;
const SELFTEST_TIMEOUT_MS = 30_000;
const PROVENANCE_TIMEOUT_MS = 30_000;
const INIT_TIMEOUT_MS = 10 * 60_000;
const MAX_RESTARTS = 1;

interface TrustedScriptURLPolicy {
  createScriptURL(input: string): unknown;
}
interface TrustedTypesFactory {
  createPolicy(name: string, rules: { createScriptURL: (input: string) => string }): TrustedScriptURLPolicy;
}

let policy: TrustedScriptURLPolicy | null = null;

/** The worker URL, wrapped as a TrustedScriptURL where Trusted Types are supported. */
function trustedWorkerUrl(): string | URL {
  const allowed = new URL(workerScriptUrl, window.location.href).href;
  const factory = (window as unknown as { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  if (!factory) return allowed;
  policy ??= factory.createPolicy(TRUSTED_TYPES_POLICY, {
    createScriptURL: (input) => {
      if (input !== allowed) throw new TypeError('Refused worker script URL');
      return input;
    },
  });
  // A TrustedScriptURL is accepted by the Worker constructor in place of a string.
  return policy.createScriptURL(allowed) as string;
}

export interface InitResult {
  readonly runtime: RuntimeInfo;
  readonly models: readonly ModelLoadReport[];
}

export interface ScoresResult {
  readonly scores: readonly ModelScores[];
  readonly ms: number;
}

export interface SelftestResult {
  readonly runtime: RuntimeInfo;
  readonly logits: readonly number[];
  readonly ms: number;
}

type Progress = (modelId: string, loadedBytes: number, totalBytes: number) => void;

interface Pending {
  readonly context: PendingContext;
  readonly resolve: (response: WorkerResponse) => void;
  readonly reject: (error: AppError) => void;
  readonly onProgress: Progress | undefined;
  readonly timer: number;
}

export class DetectorClient {
  private worker: Worker | null = null;
  private pending: Pending | null = null;
  private nextId = 1;
  private restarts = 0;
  private crashed = false;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (this.crashed) throw new AppError('worker_crashed');
    const worker = new Worker(trustedWorkerUrl(), { type: 'module', name: 'detector' });
    worker.addEventListener('message', (event: MessageEvent<unknown>) => {
      this.onMessage(event.data);
    });
    worker.addEventListener('error', (event) => {
      event.preventDefault();
      this.onCrash();
    });
    worker.addEventListener('messageerror', () => {
      this.onCrash();
    });
    this.worker = worker;
    return worker;
  }

  private onMessage(data: unknown): void {
    const pending = this.pending;
    if (!pending) return;
    const response = parseResponse(data, pending.context);
    if (response === null) {
      devWarn('dropped an invalid worker message');
      return;
    }
    if (response.type === 'progress') {
      pending.onProgress?.(response.modelId, response.loadedBytes, response.totalBytes);
      return;
    }
    this.finish();
    if (response.type === 'error') pending.reject(new AppError(response.code));
    else pending.resolve(response);
  }

  private finish(): void {
    if (this.pending) window.clearTimeout(this.pending.timer);
    this.pending = null;
  }

  /** Worker died or hung: drop it, fail the current request, allow one restart. */
  private onCrash(): void {
    const pending = this.pending;
    this.finish();
    this.worker?.terminate();
    this.worker = null;
    if (this.restarts >= MAX_RESTARTS) {
      this.crashed = true;
    } else {
      this.restarts += 1;
    }
    pending?.reject(new AppError('worker_crashed'));
  }

  private send(
    request: WorkerRequest,
    context: PendingContext,
    timeoutMs: number,
    transfer: Transferable[] = [],
    onProgress?: Progress,
  ): Promise<WorkerResponse> {
    if (this.pending) return Promise.reject(new AppError('busy'));
    let worker: Worker;
    try {
      worker = this.ensureWorker();
    } catch (error) {
      return Promise.reject(error instanceof AppError ? error : new AppError('worker_crashed', { cause: error }));
    }
    return new Promise<WorkerResponse>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.onCrash();
      }, timeoutMs);
      this.pending = { context, resolve, reject, onProgress, timer };
      worker.postMessage(request, transfer);
    });
  }

  /** Downloads, verifies and loads the given models (once per page lifetime). */
  async init(modelIds: readonly string[], onProgress?: Progress): Promise<InitResult> {
    const id = this.nextId++;
    const response = await this.send(
      { v: PROTOCOL_VERSION, type: 'init', id, modelIds },
      { id, type: 'init', modelIds, views: 0 },
      INIT_TIMEOUT_MS,
      [],
      onProgress,
    );
    if (response.type !== 'ready') throw new AppError('internal');
    return { runtime: response.runtime, models: response.models };
  }

  /**
   * Scores a decoded image with each model. The ImageBitmap is transferred to the worker
   * (it can't be used here afterwards) and closed there after use.
   */
  async check(
    image: ImageBitmap,
    options: { modelIds: readonly string[]; views: 1 | 2; debug?: boolean },
  ): Promise<ScoresResult> {
    const id = this.nextId++;
    const response = await this.send(
      { v: PROTOCOL_VERSION, type: 'check', id, image, views: options.views, modelIds: options.modelIds, debug: options.debug ?? false },
      { id, type: 'check', modelIds: options.modelIds, views: options.views },
      CHECK_TIMEOUT_MS,
      [image],
    );
    if (response.type !== 'result') throw new AppError('internal');
    return { scores: response.scores, ms: response.ms };
  }

  /** Runs the tiny built-in model to test the runtime itself. */
  async selftest(): Promise<SelftestResult> {
    const id = this.nextId++;
    const response = await this.send(
      { v: PROTOCOL_VERSION, type: 'selftest', id },
      { id, type: 'selftest', modelIds: [], views: 0 },
      SELFTEST_TIMEOUT_MS,
    );
    if (response.type !== 'selftest-result') throw new AppError('internal');
    return { runtime: response.runtime, logits: response.logits, ms: response.ms };
  }

  /**
   * Checks Content Credentials in a file. A copy of the bytes is transferred to the worker
   * (the caller keeps its own).
   */
  async provenance(bytes: Uint8Array, format: 'jpeg' | 'png' | 'webp'): Promise<ProvenanceSummary> {
    const id = this.nextId++;
    const copy = bytes.slice().buffer;
    const response = await this.send(
      { v: PROTOCOL_VERSION, type: 'provenance', id, bytes: copy, format },
      { id, type: 'provenance', modelIds: [], views: 0 },
      PROVENANCE_TIMEOUT_MS,
      [copy],
    );
    if (response.type !== 'provenance-result') throw new AppError('internal');
    return { state: response.state, aiSourceType: response.aiSourceType, signer: response.signer, tool: response.tool };
  }

  terminate(): void {
    const pending = this.pending;
    this.finish();
    this.worker?.terminate();
    this.worker = null;
    pending?.reject(new AppError('internal'));
  }
}
