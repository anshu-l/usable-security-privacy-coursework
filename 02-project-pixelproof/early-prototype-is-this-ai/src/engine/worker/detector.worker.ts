/**
 * Detector Web Worker (SPEC §5.2, §6.3, §7.4). Runs all model work off the main thread and
 * never touches the DOM.
 *
 * Security properties:
 *   - Every incoming message is validated (protocol.ts); invalid ones are dropped.
 *   - Model files, hashes and preprocessing come from the bundled config, never from messages.
 *   - Models are loaded once per page lifetime, only after SHA-256 verification.
 *   - onnxruntime-web loads its WebAssembly runtime from our own /ort/ folder (no CDN).
 *   - Requests are handled strictly one at a time.
 */
import * as ort from 'onnxruntime-web/wasm';
import { MODELS_CONFIG, type ModelEntry } from '../config';
import {
  channelMeans,
  preprocess,
  PROBE_FRACTIONS,
  probeTensor,
  softmaxProbability,
} from '../preprocess';
import { SELFTEST_MODEL, selftestInput } from '../selftest';
import { AppError, toAppError } from '../../shared/errors';
import { devWarn } from '../../shared/log';
import { preloadVerifier, verifyProvenance } from './c2paVerifier';
import { fetchVerified, ModelIntegrityError } from './modelLoader';
import { installOrtWorkerPolicy } from './ortWorkerPolicy';
import {
  parseRequest,
  PROTOCOL_VERSION,
  type ModelLoadReport,
  type ModelScores,
  type RuntimeInfo,
  type WorkerRequest,
  type WorkerResponse,
} from './protocol';

/** The parts of DedicatedWorkerGlobalScope we use (the DOM and WebWorker libs can't be mixed). */
interface WorkerScope {
  postMessage(message: WorkerResponse): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown>) => void): void;
  readonly crossOriginIsolated: boolean;
  readonly location: { readonly origin: string };
  readonly navigator: { readonly hardwareConcurrency: number };
}
const scope = self as unknown as WorkerScope;
const ORIGIN = scope.location.origin;

/** SPEC §7.4 view 1: JPEG quality 85 at 85 % scale. */
export const JPEG_VIEW = { scale: 0.85, quality: 0.85 } as const;

// ---------------------------------------------------------------------------
// Runtime setup (once)
// ---------------------------------------------------------------------------

const NUM_THREADS = scope.crossOriginIsolated
  ? Math.max(1, Math.min(4, scope.navigator.hardwareConcurrency || 1))
  : 1;

const RUNTIME: RuntimeInfo = {
  ortVersion: ort.env.versions.web ?? 'unknown',
  crossOriginIsolated: scope.crossOriginIsolated,
  numThreads: NUM_THREADS,
  backend: 'wasm',
};

const ORT_RUNTIME_URL = new URL('/ort/ort-wasm-simd-threaded.mjs', ORIGIN).href;
// Must run before the first session is created (that is when threads start).
installOrtWorkerPolicy(ORT_RUNTIME_URL);

ort.env.wasm.wasmPaths = {
  mjs: ORT_RUNTIME_URL,
  wasm: new URL('/ort/ort-wasm-simd-threaded.wasm', ORIGIN).href,
};
ort.env.wasm.numThreads = NUM_THREADS;
ort.env.wasm.proxy = false;
ort.env.logLevel = 'error';

const SESSION_OPTIONS: ort.InferenceSession.SessionOptions = {
  executionProviders: ['wasm'],
  graphOptimizationLevel: 'all',
};

const sessions = new Map<string, ort.InferenceSession>();
let selftestSession: ort.InferenceSession | null = null;

function post(message: WorkerResponse): void {
  scope.postMessage(message);
}

// ---------------------------------------------------------------------------
// Model loading
// ---------------------------------------------------------------------------

async function loadModel(requestId: number, entry: ModelEntry): Promise<ModelLoadReport> {
  const started = performance.now();
  const report = (status: ModelLoadReport['status'], actualSha256: string | null): ModelLoadReport => ({
    id: entry.id,
    status,
    actualSha256,
    loadMs: performance.now() - started,
  });
  if (sessions.has(entry.id)) return report('ok', entry.sha256);
  try {
    const bytes = await fetchVerified(entry, ORIGIN, (loadedBytes, totalBytes) => {
      post({ v: PROTOCOL_VERSION, type: 'progress', id: requestId, modelId: entry.id, loadedBytes, totalBytes });
    });
    // The session is created only from bytes whose hash matched.
    const session = await ort.InferenceSession.create(bytes, SESSION_OPTIONS);
    if (!session.inputNames.includes(entry.input.name) || !session.outputNames.includes(entry.output.name)) {
      await session.release();
      return report('failed', entry.sha256);
    }
    sessions.set(entry.id, session);
    return report('ok', entry.sha256);
  } catch (error) {
    if (error instanceof ModelIntegrityError) return report('integrity', error.actualSha256);
    devWarn('model load failed', error);
    return report('failed', null);
  }
}

async function handleInit(request: Extract<WorkerRequest, { type: 'init' }>): Promise<void> {
  const reports: ModelLoadReport[] = [];
  // One at a time, to keep peak memory low.
  for (const id of request.modelIds) {
    const entry = MODELS_CONFIG.models.find((m) => m.id === id && m.enabled);
    reports.push(entry ? await loadModel(request.id, entry) : { id, status: 'failed', actualSha256: null, loadMs: 0 });
  }
  // The Content Credentials verifier is loaded now too, so checks need no network (SPEC P1).
  if (!(await preloadVerifier(ORIGIN))) devWarn('Content Credentials verifier could not be loaded');
  post({ v: PROTOCOL_VERSION, type: 'ready', id: request.id, runtime: RUNTIME, models: reports });
}

// ---------------------------------------------------------------------------
// Checking an image
// ---------------------------------------------------------------------------

interface Pixels {
  readonly rgba: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

function context2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new AppError('internal');
  return ctx;
}

function readPixels(source: ImageBitmap): { canvas: OffscreenCanvas; pixels: Pixels } {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const ctx = context2d(canvas);
  ctx.drawImage(source, 0, 0);
  const { data } = ctx.getImageData(0, 0, source.width, source.height);
  return { canvas, pixels: { rgba: data, width: source.width, height: source.height } };
}

/** View 1: the image slightly shrunk and re-compressed, to test the result's stability. */
async function jpegView(source: OffscreenCanvas): Promise<Pixels> {
  const width = Math.max(1, Math.round(source.width * JPEG_VIEW.scale));
  const height = Math.max(1, Math.round(source.height * JPEG_VIEW.scale));
  const scaled = new OffscreenCanvas(width, height);
  const ctx = context2d(scaled);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  const blob = await scaled.convertToBlob({ type: 'image/jpeg', quality: JPEG_VIEW.quality });
  const bitmap = await createImageBitmap(blob);
  try {
    return readPixels(bitmap).pixels;
  } finally {
    bitmap.close();
  }
}

async function scoreModel(entry: ModelEntry, views: readonly Pixels[], debug: boolean): Promise<ModelScores> {
  const session = sessions.get(entry.id);
  if (!session) throw new AppError('model_load_failed');
  const started = performance.now();
  const { width, height, name } = entry.input;
  const scores: { pAi: number; logits: number[] }[] = [];
  let debugInfo: ModelScores['debug'] = null;

  for (const [index, view] of views.entries()) {
    const tensor = preprocess(view.rgba, view.width, view.height, entry.input);
    if (debug && index === 0) {
      debugInfo = {
        pixelMean: channelMeans(tensor, width, height),
        probe: probeTensor(tensor, width, height, PROBE_FRACTIONS),
      };
    }
    const outputs = await session.run({ [name]: new ort.Tensor('float32', tensor, [1, 3, height, width]) });
    const data = outputs[entry.output.name]?.data;
    if (!(data instanceof Float32Array) || data.length !== entry.labels.length) throw new AppError('internal');
    const logits = Array.from(data);
    const pAi = softmaxProbability(logits, entry.aiIndex);
    if (!logits.every(Number.isFinite) || !Number.isFinite(pAi)) throw new AppError('internal');
    scores.push({ pAi, logits });
  }
  return { modelId: entry.id, views: scores, ms: performance.now() - started, debug: debugInfo };
}

async function handleCheck(request: Extract<WorkerRequest, { type: 'check' }>): Promise<void> {
  const started = performance.now();
  try {
    const entries = request.modelIds.map((id) => {
      const entry = MODELS_CONFIG.models.find((m) => m.id === id && m.enabled);
      if (!entry || !sessions.has(id)) throw new AppError('model_load_failed');
      return entry;
    });
    const { canvas, pixels } = readPixels(request.image);
    const views: Pixels[] = [pixels];
    if (request.views === 2) views.push(await jpegView(canvas));

    const scores: ModelScores[] = [];
    for (const entry of entries) scores.push(await scoreModel(entry, views, request.debug));
    post({ v: PROTOCOL_VERSION, type: 'result', id: request.id, scores, ms: performance.now() - started });
  } finally {
    // Drop the decoded image as soon as possible (SPEC §7.1 step 5).
    request.image.close();
  }
}

// ---------------------------------------------------------------------------
// Runtime self-test
// ---------------------------------------------------------------------------

async function handleSelftest(request: Extract<WorkerRequest, { type: 'selftest' }>): Promise<void> {
  const started = performance.now();
  if (!selftestSession) {
    const bytes = await fetchVerified(SELFTEST_MODEL, ORIGIN, () => undefined);
    selftestSession = await ort.InferenceSession.create(bytes, SESSION_OPTIONS);
  }
  const { width, height } = SELFTEST_MODEL;
  const outputs = await selftestSession.run({
    pixel_values: new ort.Tensor('float32', selftestInput(), [1, 3, height, width]),
  });
  const data = outputs['logits']?.data;
  if (!(data instanceof Float32Array)) throw new AppError('internal');
  post({
    v: PROTOCOL_VERSION,
    type: 'selftest-result',
    id: request.id,
    runtime: RUNTIME,
    logits: Array.from(data),
    ms: performance.now() - started,
  });
}

// ---------------------------------------------------------------------------
// Content Credentials verification
// ---------------------------------------------------------------------------

async function handleProvenance(request: Extract<WorkerRequest, { type: 'provenance' }>): Promise<void> {
  const summary = await verifyProvenance(new Uint8Array(request.bytes), request.format, ORIGIN);
  post({ v: PROTOCOL_VERSION, type: 'provenance-result', id: request.id, ...summary });
}

// ---------------------------------------------------------------------------
// Message loop: validate, then handle strictly one request at a time.
// ---------------------------------------------------------------------------

async function handle(request: WorkerRequest): Promise<void> {
  try {
    switch (request.type) {
      case 'init':
        await handleInit(request);
        return;
      case 'check':
        await handleCheck(request);
        return;
      case 'selftest':
        await handleSelftest(request);
        return;
      case 'provenance':
        await handleProvenance(request);
        return;
    }
  } catch (error) {
    devWarn(`worker ${request.type} failed`, error);
    post({ v: PROTOCOL_VERSION, type: 'error', id: request.id, code: toAppError(error).code });
  }
}

let queue: Promise<void> = Promise.resolve();

scope.addEventListener('message', (event) => {
  const request = parseRequest(event.data);
  if (request === null) {
    devWarn('dropped an invalid message');
    return;
  }
  queue = queue.then(() => handle(request));
});
