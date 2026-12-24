/**
 * Typed, versioned messages between the page and the detector worker (SPEC control C5).
 *
 * - The worker validates every request with parseRequest(); invalid ones are dropped.
 * - The page validates every response with parseResponse(); numbers must be finite and
 *   probabilities within [0, 1]; lists must have the expected lengths.
 * - Requests carry model IDs only. The worker looks up files and hashes in its own bundled
 *   config, so a message can never point the worker at a different file or hash.
 */
import { ERROR_CODES, type ErrorCode } from '../../shared/errors';
import type { AiSourceType, ProvenanceState } from '../provenance';
import {
  asArray,
  asBoolean,
  asEnum,
  asNumber,
  asRecord,
  asString,
  ValidationError,
} from '../../shared/validate';

export const PROTOCOL_VERSION = 1;
export const MAX_VIEWS = 2;
/** Decoded images sent to the worker are downscaled to at most this side (SPEC §7.1). */
export const MAX_IMAGE_SIDE = 2048;
const MAX_LOGITS = 16;
const MAX_MODELS = 8;
const MODEL_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** Files sent for Content Credentials verification: same limit as intake (25 MB). */
export const MAX_PROVENANCE_BYTES = 25 * 1024 * 1024;
const PROVENANCE_STATES = ['trusted', 'untrusted', 'invalid', 'none', 'error'] as const satisfies readonly ProvenanceState[];
const AI_SOURCE_TYPES = ['trainedAlgorithmicMedia', 'compositeWithTrainedAlgorithmicMedia'] as const satisfies readonly AiSourceType[];
const PLAIN_TEXT = /^[^\u0000-\u001f\u007f<>]{1,100}$/;

// ---------------------------------------------------------------------------
// Page → worker
// ---------------------------------------------------------------------------

export type WorkerRequest =
  | { readonly v: 1; readonly type: 'init'; readonly id: number; readonly modelIds: readonly string[] }
  | {
      readonly v: 1;
      readonly type: 'check';
      readonly id: number;
      readonly image: ImageBitmap;
      readonly views: 1 | 2;
      readonly modelIds: readonly string[];
      /** Lab only: also return preprocessing probes for parity diagnostics. */
      readonly debug: boolean;
    }
  | { readonly v: 1; readonly type: 'selftest'; readonly id: number }
  | {
      readonly v: 1;
      readonly type: 'provenance';
      readonly id: number;
      /** A copy of the file's bytes (transferred), for Content Credentials verification. */
      readonly bytes: ArrayBuffer;
      readonly format: 'jpeg' | 'png' | 'webp';
    };

function parseModelIds(value: unknown, path: string): string[] {
  const ids = asArray(value, path, { maxLength: MAX_MODELS }).map((id, i) =>
    asString(id, `${path}[${String(i)}]`, { pattern: MODEL_ID }),
  );
  if (new Set(ids).size !== ids.length) throw new ValidationError(path, 'duplicate model id');
  return ids;
}

const requestId = (value: unknown): number =>
  asNumber(value, 'id', { min: 1, max: Number.MAX_SAFE_INTEGER, integer: true });

/** Validates a request received by the worker. Returns null (drop) if invalid. */
export function parseRequest(data: unknown): WorkerRequest | null {
  try {
    const head = asRecord(data, 'request', ['v', 'type', 'id', 'modelIds', 'image', 'views', 'debug', 'bytes', 'format'], ['v', 'type', 'id']);
    if (head['v'] !== PROTOCOL_VERSION) return null;
    const type = asEnum(head['type'], 'type', ['init', 'check', 'selftest', 'provenance'] as const);
    const id = requestId(head['id']);
    switch (type) {
      case 'init': {
        asRecord(data, 'init', ['v', 'type', 'id', 'modelIds']);
        return { v: 1, type, id, modelIds: parseModelIds(head['modelIds'], 'modelIds') };
      }
      case 'check': {
        asRecord(data, 'check', ['v', 'type', 'id', 'modelIds', 'image', 'views', 'debug']);
        const image = head['image'];
        if (typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)) return null;
        if (image.width < 1 || image.height < 1 || image.width > MAX_IMAGE_SIDE || image.height > MAX_IMAGE_SIDE) {
          return null;
        }
        const views = asNumber(head['views'], 'views', { min: 1, max: MAX_VIEWS, integer: true });
        return {
          v: 1,
          type,
          id,
          image,
          views: views === 1 ? 1 : 2,
          modelIds: parseModelIds(head['modelIds'], 'modelIds'),
          debug: asBoolean(head['debug'], 'debug'),
        };
      }
      case 'selftest': {
        asRecord(data, 'selftest', ['v', 'type', 'id']);
        return { v: 1, type, id };
      }
      case 'provenance': {
        asRecord(data, 'provenance', ['v', 'type', 'id', 'bytes', 'format']);
        const bytes = head['bytes'];
        if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 1 || bytes.byteLength > MAX_PROVENANCE_BYTES) return null;
        return { v: 1, type, id, bytes, format: asEnum(head['format'], 'format', ['jpeg', 'png', 'webp'] as const) };
      }
    }
  } catch (error) {
    if (error instanceof ValidationError) return null;
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Worker → page
// ---------------------------------------------------------------------------

export interface RuntimeInfo {
  readonly ortVersion: string;
  readonly crossOriginIsolated: boolean;
  readonly numThreads: number;
  readonly backend: 'wasm';
}

export type ModelLoadStatus = 'ok' | 'integrity' | 'failed';

export interface ModelLoadReport {
  readonly id: string;
  readonly status: ModelLoadStatus;
  /** Actual SHA-256 of the downloaded file, when it could be computed. */
  readonly actualSha256: string | null;
  readonly loadMs: number;
}

export interface ViewScore {
  /** P(AI) from softmax over the logits, in [0, 1]. */
  readonly pAi: number;
  readonly logits: readonly number[];
}

export interface ModelDebug {
  readonly pixelMean: readonly [number, number, number];
  readonly probe: readonly (readonly number[])[];
}

export interface ModelScores {
  readonly modelId: string;
  readonly views: readonly ViewScore[];
  readonly ms: number;
  readonly debug: ModelDebug | null;
}

export type WorkerResponse =
  | {
      readonly v: 1;
      readonly type: 'progress';
      readonly id: number;
      readonly modelId: string;
      readonly loadedBytes: number;
      readonly totalBytes: number;
    }
  | {
      readonly v: 1;
      readonly type: 'ready';
      readonly id: number;
      readonly runtime: RuntimeInfo;
      readonly models: readonly ModelLoadReport[];
    }
  | { readonly v: 1; readonly type: 'result'; readonly id: number; readonly scores: readonly ModelScores[]; readonly ms: number }
  | {
      readonly v: 1;
      readonly type: 'selftest-result';
      readonly id: number;
      readonly runtime: RuntimeInfo;
      readonly logits: readonly number[];
      readonly ms: number;
    }
  | {
      readonly v: 1;
      readonly type: 'provenance-result';
      readonly id: number;
      readonly state: ProvenanceState;
      readonly aiSourceType: AiSourceType | null;
      readonly signer: string | null;
      readonly tool: string | null;
    }
  | { readonly v: 1; readonly type: 'error'; readonly id: number; readonly code: ErrorCode };

/** What the page asked for, so the response can be checked against it. */
export interface PendingContext {
  readonly id: number;
  readonly type: WorkerRequest['type'];
  readonly modelIds: readonly string[];
  readonly views: number;
}

const finite = (value: unknown, path: string, min = -1e6, max = 1e6): number => asNumber(value, path, { min, max });
const probability = (value: unknown, path: string): number => asNumber(value, path, { min: 0, max: 1 });
const duration = (value: unknown, path: string): number => asNumber(value, path, { min: 0, max: 3_600_000 });

function parseLogits(value: unknown, path: string, max = MAX_LOGITS): number[] {
  return asArray(value, path, { minLength: 1, maxLength: max }).map((l, i) => finite(l, `${path}[${String(i)}]`));
}

function parseRuntime(value: unknown): RuntimeInfo {
  const raw = asRecord(value, 'runtime', ['ortVersion', 'crossOriginIsolated', 'numThreads', 'backend']);
  return {
    ortVersion: asString(raw['ortVersion'], 'runtime.ortVersion', { pattern: /^[0-9A-Za-z.+-]{1,40}$/ }),
    crossOriginIsolated: asBoolean(raw['crossOriginIsolated'], 'runtime.crossOriginIsolated'),
    numThreads: asNumber(raw['numThreads'], 'runtime.numThreads', { min: 1, max: 64, integer: true }),
    backend: asEnum(raw['backend'], 'runtime.backend', ['wasm'] as const),
  };
}

function parseModelScores(value: unknown, path: string, views: number): ModelScores {
  const raw = asRecord(value, path, ['modelId', 'views', 'ms', 'debug']);
  const viewList = asArray(raw['views'], `${path}.views`, { minLength: views, maxLength: views }).map((v, i) => {
    const view = asRecord(v, `${path}.views[${String(i)}]`, ['pAi', 'logits']);
    return {
      pAi: probability(view['pAi'], `${path}.views[${String(i)}].pAi`),
      logits: parseLogits(view['logits'], `${path}.views[${String(i)}].logits`),
    };
  });
  let debug: ModelDebug | null = null;
  if (raw['debug'] !== null) {
    const d = asRecord(raw['debug'], `${path}.debug`, ['pixelMean', 'probe']);
    const mean = parseLogits(d['pixelMean'], `${path}.debug.pixelMean`, 3);
    if (mean.length !== 3) throw new ValidationError(`${path}.debug.pixelMean`, 'must have 3 values');
    debug = {
      pixelMean: [mean[0] ?? 0, mean[1] ?? 0, mean[2] ?? 0],
      probe: asArray(d['probe'], `${path}.debug.probe`, { minLength: 3, maxLength: 3 }).map((row, c) =>
        parseLogits(row, `${path}.debug.probe[${String(c)}]`),
      ),
    };
  }
  return {
    modelId: asString(raw['modelId'], `${path}.modelId`, { pattern: MODEL_ID }),
    views: viewList,
    ms: duration(raw['ms'], `${path}.ms`),
    debug,
  };
}

/**
 * Validates a message received from the worker against the request it answers.
 * Returns null (drop) if the message is malformed or doesn't match the pending request.
 */
export function parseResponse(data: unknown, pending: PendingContext): WorkerResponse | null {
  try {
    const head = asRecord(
      data,
      'response',
      ['v', 'type', 'id', 'modelId', 'loadedBytes', 'totalBytes', 'runtime', 'models', 'scores', 'ms', 'logits', 'code', 'state', 'aiSourceType', 'signer', 'tool'],
      ['v', 'type', 'id'],
    );
    if (head['v'] !== PROTOCOL_VERSION || head['id'] !== pending.id) return null;
    const type = asEnum(head['type'], 'type', ['progress', 'ready', 'result', 'selftest-result', 'provenance-result', 'error'] as const);
    const id = pending.id;
    switch (type) {
      case 'error': {
        asRecord(data, 'error', ['v', 'type', 'id', 'code']);
        return { v: 1, type, id, code: asEnum(head['code'], 'code', ERROR_CODES) };
      }
      case 'progress': {
        if (pending.type !== 'init') return null;
        asRecord(data, 'progress', ['v', 'type', 'id', 'modelId', 'loadedBytes', 'totalBytes']);
        const modelId = asString(head['modelId'], 'modelId', { pattern: MODEL_ID });
        if (!pending.modelIds.includes(modelId)) return null;
        const totalBytes = asNumber(head['totalBytes'], 'totalBytes', { min: 0, max: 2 ** 32, integer: true });
        return {
          v: 1,
          type,
          id,
          modelId,
          totalBytes,
          loadedBytes: asNumber(head['loadedBytes'], 'loadedBytes', { min: 0, max: totalBytes, integer: true }),
        };
      }
      case 'ready': {
        if (pending.type !== 'init') return null;
        asRecord(data, 'ready', ['v', 'type', 'id', 'runtime', 'models']);
        const models = asArray(head['models'], 'models', {
          minLength: pending.modelIds.length,
          maxLength: pending.modelIds.length,
        }).map((m, i) => {
          const raw = asRecord(m, `models[${String(i)}]`, ['id', 'status', 'actualSha256', 'loadMs']);
          const modelId = asString(raw['id'], `models[${String(i)}].id`, { pattern: MODEL_ID });
          if (modelId !== pending.modelIds[i]) throw new ValidationError(`models[${String(i)}].id`, 'unexpected model');
          const sha = raw['actualSha256'];
          return {
            id: modelId,
            status: asEnum(raw['status'], `models[${String(i)}].status`, ['ok', 'integrity', 'failed'] as const),
            actualSha256: sha === null ? null : asString(sha, `models[${String(i)}].actualSha256`, { pattern: SHA256 }),
            loadMs: duration(raw['loadMs'], `models[${String(i)}].loadMs`),
          };
        });
        return { v: 1, type, id, runtime: parseRuntime(head['runtime']), models };
      }
      case 'result': {
        if (pending.type !== 'check') return null;
        asRecord(data, 'result', ['v', 'type', 'id', 'scores', 'ms']);
        const scores = asArray(head['scores'], 'scores', {
          minLength: pending.modelIds.length,
          maxLength: pending.modelIds.length,
        }).map((s, i) => {
          const parsed = parseModelScores(s, `scores[${String(i)}]`, pending.views);
          if (parsed.modelId !== pending.modelIds[i]) throw new ValidationError(`scores[${String(i)}]`, 'unexpected model');
          return parsed;
        });
        return { v: 1, type, id, scores, ms: duration(head['ms'], 'ms') };
      }
      case 'provenance-result': {
        if (pending.type !== 'provenance') return null;
        asRecord(data, 'provenance-result', ['v', 'type', 'id', 'state', 'aiSourceType', 'signer', 'tool']);
        const optionalText = (value: unknown, path: string): string | null =>
          value === null ? null : asString(value, path, { pattern: PLAIN_TEXT });
        return {
          v: 1,
          type,
          id,
          state: asEnum(head['state'], 'state', PROVENANCE_STATES),
          aiSourceType: head['aiSourceType'] === null ? null : asEnum(head['aiSourceType'], 'aiSourceType', AI_SOURCE_TYPES),
          signer: optionalText(head['signer'], 'signer'),
          tool: optionalText(head['tool'], 'tool'),
        };
      }
      case 'selftest-result': {
        if (pending.type !== 'selftest') return null;
        asRecord(data, 'selftest-result', ['v', 'type', 'id', 'runtime', 'logits', 'ms']);
        return {
          v: 1,
          type,
          id,
          runtime: parseRuntime(head['runtime']),
          logits: parseLogits(head['logits'], 'logits', 2),
          ms: duration(head['ms'], 'ms'),
        };
      }
    }
  } catch (error) {
    if (error instanceof ValidationError) return null;
    throw error;
  }
}
