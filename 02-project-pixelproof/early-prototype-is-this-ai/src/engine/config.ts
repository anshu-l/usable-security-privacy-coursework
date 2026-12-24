/**
 * Build-time configuration, validated at load time (SPEC §6.5, §7.5, control C6).
 *
 * The JSON files are imported (bundled) at build time, never fetched at runtime, so model
 * hashes and thresholds can't be swapped without rebuilding. They are still validated
 * strictly here: a bad edit fails loudly instead of producing wrong verdicts.
 */
import rawApp from '../../config/app.json';
import rawModels from '../../config/models.json';
import rawThresholds from '../../config/thresholds.json';
import {
  asArray,
  asBoolean,
  asEnum,
  asNumber,
  asNumberTuple3,
  asRecord,
  asString,
  ValidationError,
} from '../shared/validate';
import { isSha256Hex } from '../shared/hashing';

// ---------------------------------------------------------------------------
// Models (config/models.json)
// ---------------------------------------------------------------------------

export type Resample = 'bilinear' | 'bicubic';

export type ResizeSpec =
  | { readonly mode: 'exact'; readonly width: number; readonly height: number }
  | { readonly mode: 'shortestEdge'; readonly size: number };

export interface InputSpec {
  readonly name: string;
  /** Final tensor width/height after resize and optional centre crop. */
  readonly width: number;
  readonly height: number;
  readonly resize: ResizeSpec;
  readonly resample: Resample;
  readonly centerCrop: { readonly width: number; readonly height: number } | null;
  readonly rescaleFactor: number;
  readonly mean: readonly [number, number, number];
  readonly std: readonly [number, number, number];
  readonly layout: 'NCHW';
}

export interface ModelEntry {
  readonly id: string;
  readonly displayName: string;
  /** Same-origin path relative to the site root, e.g. "models/ateeqq/model.onnx". */
  readonly file: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly variant: 'fp32' | 'int8';
  readonly labels: readonly string[];
  readonly aiIndex: number;
  readonly input: InputSpec;
  readonly output: { readonly name: string; readonly activation: 'softmax' };
  readonly source: {
    readonly repo: string;
    readonly revision: string;
    readonly license: string;
    readonly url: string;
  };
  readonly parity: {
    readonly maxDeltaFp32: number;
    readonly maxDeltaInt8: number;
    readonly argmaxMatchInt8: boolean;
  } | null;
  readonly enabled: boolean;
}

export interface ModelsConfig {
  readonly modelsVersion: string;
  readonly models: readonly ModelEntry[];
}

/** First words that mark the "AI" class (SPEC §6.5). */
export const AI_LABEL_WORDS: ReadonlySet<string> = new Set(['ai', 'artificial', 'fake', 'generated', 'synthetic']);

/**
 * Index of the label meaning "AI-generated": the only label whose first word (lower-cased,
 * split on non-letters) is an AI word. Throws if no label or several labels match.
 */
export function resolveAiIndex(labels: readonly string[]): number {
  const hits: number[] = [];
  labels.forEach((label, index) => {
    const first = label.toLowerCase().split(/[^a-z]+/).find((word) => word.length > 0);
    if (first !== undefined && AI_LABEL_WORDS.has(first)) hits.push(index);
  });
  if (hits.length !== 1 || hits[0] === undefined) {
    throw new ValidationError('labels', `can't tell which label means AI (${String(hits.length)} matches)`);
  }
  return hits[0];
}

const MODEL_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const MODEL_FILE = /^models\/[a-z0-9][a-z0-9-]{0,31}\/[a-z0-9][a-z0-9._-]{0,63}\.onnx$/;
const MAX_MODEL_BYTES = 600 * 1024 * 1024;
const TEXT = /^[^\u0000-\u001f\u007f<>]*$/;

function parseInput(value: unknown, path: string): InputSpec {
  const raw = asRecord(value, path, [
    'name', 'width', 'height', 'resize', 'resample', 'centerCrop', 'rescaleFactor', 'mean', 'std', 'layout',
  ]);
  const dimension = { min: 16, max: 1024, integer: true };
  const resizeRaw = asRecord(raw['resize'], `${path}.resize`, ['mode', 'width', 'height', 'size'], ['mode']);
  const mode = asEnum(resizeRaw['mode'], `${path}.resize.mode`, ['exact', 'shortestEdge'] as const);
  const resize: ResizeSpec =
    mode === 'exact'
      ? {
          mode,
          width: asNumber(resizeRaw['width'], `${path}.resize.width`, dimension),
          height: asNumber(resizeRaw['height'], `${path}.resize.height`, dimension),
        }
      : { mode, size: asNumber(resizeRaw['size'], `${path}.resize.size`, dimension) };

  let centerCrop: InputSpec['centerCrop'] = null;
  if (raw['centerCrop'] !== null) {
    const crop = asRecord(raw['centerCrop'], `${path}.centerCrop`, ['width', 'height']);
    centerCrop = {
      width: asNumber(crop['width'], `${path}.centerCrop.width`, dimension),
      height: asNumber(crop['height'], `${path}.centerCrop.height`, dimension),
    };
  }
  const width = asNumber(raw['width'], `${path}.width`, dimension);
  const height = asNumber(raw['height'], `${path}.height`, dimension);
  const finalSize = centerCrop ?? (resize.mode === 'exact' ? resize : null);
  if (finalSize === null) {
    throw new ValidationError(`${path}.resize`, 'shortest-edge resize needs a centre crop (fixed input size)');
  }
  if (finalSize.width !== width || finalSize.height !== height) {
    throw new ValidationError(path, 'width/height do not match the resize/crop settings');
  }
  const std = asNumberTuple3(raw['std'], `${path}.std`, { min: 1e-6, max: 1000 });
  return {
    name: asString(raw['name'], `${path}.name`, { pattern: /^[A-Za-z_][A-Za-z0-9_]{0,63}$/ }),
    width,
    height,
    resize,
    resample: asEnum(raw['resample'], `${path}.resample`, ['bilinear', 'bicubic'] as const),
    centerCrop,
    rescaleFactor: asNumber(raw['rescaleFactor'], `${path}.rescaleFactor`, { min: 1e-6, max: 1 }),
    mean: asNumberTuple3(raw['mean'], `${path}.mean`, { min: -1000, max: 1000 }),
    std,
    layout: asEnum(raw['layout'], `${path}.layout`, ['NCHW'] as const),
  };
}

function parseModel(value: unknown, path: string): ModelEntry {
  const raw = asRecord(
    value,
    path,
    ['id', 'displayName', 'file', 'sha256', 'bytes', 'variant', 'labels', 'aiIndex', 'input', 'output', 'source', 'parity', 'enabled'],
    ['id', 'displayName', 'file', 'sha256', 'bytes', 'variant', 'labels', 'aiIndex', 'input', 'output', 'source', 'enabled'],
  );
  const id = asString(raw['id'], `${path}.id`, { pattern: MODEL_ID });
  const file = asString(raw['file'], `${path}.file`, { pattern: MODEL_FILE });
  if (!file.startsWith(`models/${id}/`)) throw new ValidationError(`${path}.file`, 'must be inside models/<id>/');
  const sha256 = asString(raw['sha256'], `${path}.sha256`);
  if (!isSha256Hex(sha256)) throw new ValidationError(`${path}.sha256`, 'must be 64 lower-case hex characters');

  const labels = asArray(raw['labels'], `${path}.labels`, { minLength: 2, maxLength: 16 }).map((label, i) =>
    asString(label, `${path}.labels[${String(i)}]`, { minLength: 1, maxLength: 60, pattern: TEXT }),
  );
  const aiIndex = asNumber(raw['aiIndex'], `${path}.aiIndex`, { min: 0, max: labels.length - 1, integer: true });
  // SPEC §6.5: assert the stored AI index at load time.
  if (resolveAiIndex(labels) !== aiIndex) {
    throw new ValidationError(`${path}.aiIndex`, 'does not match the AI label rule');
  }

  const output = asRecord(raw['output'], `${path}.output`, ['name', 'activation']);
  const source = asRecord(raw['source'], `${path}.source`, ['repo', 'revision', 'license', 'url']);
  let parity: ModelEntry['parity'] = null;
  if (raw['parity'] !== undefined) {
    const p = asRecord(raw['parity'], `${path}.parity`, ['maxDeltaFp32', 'maxDeltaInt8', 'argmaxMatchInt8']);
    parity = {
      maxDeltaFp32: asNumber(p['maxDeltaFp32'], `${path}.parity.maxDeltaFp32`, { min: 0, max: 1 }),
      maxDeltaInt8: asNumber(p['maxDeltaInt8'], `${path}.parity.maxDeltaInt8`, { min: 0, max: 1 }),
      argmaxMatchInt8: asBoolean(p['argmaxMatchInt8'], `${path}.parity.argmaxMatchInt8`),
    };
  }
  return {
    id,
    displayName: asString(raw['displayName'], `${path}.displayName`, { minLength: 1, maxLength: 80, pattern: TEXT }),
    file,
    sha256,
    bytes: asNumber(raw['bytes'], `${path}.bytes`, { min: 1, max: MAX_MODEL_BYTES, integer: true }),
    variant: asEnum(raw['variant'], `${path}.variant`, ['fp32', 'int8'] as const),
    labels,
    aiIndex,
    input: parseInput(raw['input'], `${path}.input`),
    output: {
      name: asString(output['name'], `${path}.output.name`, { pattern: /^[A-Za-z_][A-Za-z0-9_]{0,63}$/ }),
      activation: asEnum(output['activation'], `${path}.output.activation`, ['softmax'] as const),
    },
    source: {
      repo: asString(source['repo'], `${path}.source.repo`, { pattern: /^[A-Za-z0-9._-]{1,96}\/[A-Za-z0-9._-]{1,96}$/ }),
      revision: asString(source['revision'], `${path}.source.revision`, { pattern: /^[0-9a-f]{40}$/ }),
      license: asString(source['license'], `${path}.source.license`, { minLength: 1, maxLength: 40, pattern: TEXT }),
      url: asString(source['url'], `${path}.source.url`, { pattern: /^https:\/\/huggingface\.co\/[A-Za-z0-9._\/-]{1,300}$/ }),
    },
    parity,
    enabled: asBoolean(raw['enabled'], `${path}.enabled`),
  };
}

export function parseModelsConfig(value: unknown): ModelsConfig {
  const raw = asRecord(value, 'models.json', ['modelsVersion', 'models']);
  const models = asArray(raw['models'], 'models.json.models', { maxLength: 8 }).map((m, i) =>
    parseModel(m, `models.json.models[${String(i)}]`),
  );
  const ids = new Set(models.map((m) => m.id));
  if (ids.size !== models.length) throw new ValidationError('models.json.models', 'duplicate model id');
  return {
    modelsVersion: asString(raw['modelsVersion'], 'models.json.modelsVersion', { pattern: /^[A-Za-z0-9._-]{1,40}$/ }),
    models,
  };
}

// ---------------------------------------------------------------------------
// Thresholds (config/thresholds.json)
// ---------------------------------------------------------------------------

export interface Thresholds {
  readonly version: string;
  readonly ai: number;
  readonly real: number;
  readonly maxModelSpread: number;
  readonly maxViewSpread: number;
  readonly reducedReliabilityMargin: number;
}

export function parseThresholds(value: unknown): Thresholds {
  const raw = asRecord(value, 'thresholds.json', ['version', 'ai', 'real', 'maxModelSpread', 'maxViewSpread', 'reducedReliabilityMargin']);
  const unit = { min: 0, max: 1 };
  const thresholds: Thresholds = {
    version: asString(raw['version'], 'thresholds.json.version', { pattern: /^[A-Za-z0-9._-]{1,40}$/ }),
    ai: asNumber(raw['ai'], 'thresholds.json.ai', unit),
    real: asNumber(raw['real'], 'thresholds.json.real', unit),
    maxModelSpread: asNumber(raw['maxModelSpread'], 'thresholds.json.maxModelSpread', unit),
    maxViewSpread: asNumber(raw['maxViewSpread'], 'thresholds.json.maxViewSpread', unit),
    reducedReliabilityMargin: asNumber(raw['reducedReliabilityMargin'], 'thresholds.json.reducedReliabilityMargin', unit),
  };
  if (!(thresholds.ai > thresholds.real)) {
    throw new ValidationError('thresholds.json', '"ai" must be greater than "real"');
  }
  return thresholds;
}

// ---------------------------------------------------------------------------
// App (config/app.json)
// ---------------------------------------------------------------------------

export interface AppConfig {
  readonly appVersion: string;
  readonly checkerUpdated: string;
  readonly features: { readonly views: 1 | 2; readonly labWebGpu: boolean };
}

export function parseAppConfig(value: unknown): AppConfig {
  const raw = asRecord(value, 'app.json', ['appVersion', 'checkerUpdated', 'features']);
  const features = asRecord(raw['features'], 'app.json.features', ['views', 'labWebGpu']);
  const views = asNumber(features['views'], 'app.json.features.views', { min: 1, max: 2, integer: true });
  return {
    appVersion: asString(raw['appVersion'], 'app.json.appVersion', { pattern: /^\d+\.\d+\.\d+$/ }),
    checkerUpdated: asString(raw['checkerUpdated'], 'app.json.checkerUpdated', { pattern: /^\d{4}-\d{2}-\d{2}$/ }),
    features: { views: views === 1 ? 1 : 2, labWebGpu: asBoolean(features['labWebGpu'], 'app.json.features.labWebGpu') },
  };
}

// ---------------------------------------------------------------------------
// Bundled, validated instances. Importing this module throws if any file is invalid.
// ---------------------------------------------------------------------------

export const MODELS_CONFIG: ModelsConfig = parseModelsConfig(rawModels);
export const THRESHOLDS: Thresholds = parseThresholds(rawThresholds);
export const APP_CONFIG: AppConfig = parseAppConfig(rawApp);

/** Enabled models, in config order. */
export function enabledModels(config: ModelsConfig = MODELS_CONFIG): readonly ModelEntry[] {
  return config.models.filter((m) => m.enabled);
}
