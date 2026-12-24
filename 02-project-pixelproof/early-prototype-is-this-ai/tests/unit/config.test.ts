import { describe, expect, it } from 'vitest';
import {
  APP_CONFIG,
  enabledModels,
  MODELS_CONFIG,
  parseAppConfig,
  parseModelsConfig,
  parseThresholds,
  resolveAiIndex,
  THRESHOLDS,
} from '../../src/engine/config';
import { ValidationError } from '../../src/shared/validate';

export function validModel(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ateeqq',
    displayName: 'SigLIP detector (Ateeqq)',
    file: 'models/ateeqq/model.onnx',
    sha256: 'a'.repeat(64),
    bytes: 95_000_000,
    variant: 'int8',
    labels: ['ai', 'hum'],
    aiIndex: 0,
    input: {
      name: 'pixel_values',
      width: 224,
      height: 224,
      resize: { mode: 'exact', width: 224, height: 224 },
      resample: 'bilinear',
      centerCrop: null,
      rescaleFactor: 1 / 255,
      mean: [0.5, 0.5, 0.5],
      std: [0.5, 0.5, 0.5],
      layout: 'NCHW',
    },
    output: { name: 'logits', activation: 'softmax' },
    source: {
      repo: 'Ateeqq/ai-vs-human-image-detector',
      revision: '60e82406916921b823616bee33397baab38af3f0',
      license: 'Apache-2.0',
      url: 'https://huggingface.co/Ateeqq/ai-vs-human-image-detector/tree/60e82406916921b823616bee33397baab38af3f0',
    },
    parity: { maxDeltaFp32: 0.001, maxDeltaInt8: 0.02, argmaxMatchInt8: true },
    enabled: true,
    ...overrides,
  };
}

const withModels = (...models: unknown[]): unknown => ({ modelsVersion: '2026-10-01-a', models });

describe('resolveAiIndex (SPEC §6.5)', () => {
  it.each([
    [['ai', 'hum'], 0],
    [['artificial', 'human'], 0],
    [['human', 'AI-generated'], 1],
    [['real', 'fake'], 1],
    [['Synthetic image', 'photo'], 0],
    [['natural', 'generated_by_model'], 1],
  ])('%j → %i', (labels, index) => {
    expect(resolveAiIndex(labels)).toBe(index);
  });

  it.each([[['LABEL_0', 'LABEL_1']], [['human', 'photo']], [['ai', 'fake']], [['not ai', 'human']], [[]]])(
    'fails loudly for ambiguous labels %j',
    (labels) => {
      expect(() => resolveAiIndex(labels)).toThrow(ValidationError);
    },
  );
});

describe('models.json validation (C6)', () => {
  it('accepts a valid entry', () => {
    const config = parseModelsConfig(withModels(validModel()));
    expect(config.models[0]?.aiIndex).toBe(0);
    expect(config.models[0]?.input.resample).toBe('bilinear');
  });

  it('accepts an entry without parity numbers and with a centre crop', () => {
    const model = validModel({
      input: {
        ...(validModel()['input'] as object),
        resize: { mode: 'shortestEdge', size: 256 },
        centerCrop: { width: 224, height: 224 },
      },
    });
    delete model['parity'];
    expect(parseModelsConfig(withModels(model)).models[0]?.parity).toBeNull();
  });

  it.each([
    ['an unknown field', validModel({ extra: 1 })],
    ['a stored AI index that breaks the rule', validModel({ aiIndex: 1 })],
    ['ambiguous labels', validModel({ labels: ['LABEL_0', 'LABEL_1'] })],
    ['a malformed hash', validModel({ sha256: 'A'.repeat(64) })],
    ['a short hash', validModel({ sha256: 'abc' })],
    ['path traversal', validModel({ file: 'models/ateeqq/../../evil.onnx' })],
    ['an absolute URL', validModel({ file: 'https://evil.example/model.onnx' })],
    ['a file in another model folder', validModel({ file: 'models/smogy/model.onnx' })],
    ['a huge size', validModel({ bytes: 10 ** 12 })],
    ['a non-HF source URL', validModel({ source: { ...(validModel()['source'] as object), url: 'https://evil.example/x' } })],
    ['a label with markup', validModel({ labels: ['<img src=x>', 'ai'] })],
    ['a shortest-edge resize without crop', validModel({ input: { ...(validModel()['input'] as object), resize: { mode: 'shortestEdge', size: 224 } } })],
    ['mismatched input size', validModel({ input: { ...(validModel()['input'] as object), width: 256 } })],
    ['zero std', validModel({ input: { ...(validModel()['input'] as object), std: [0, 0.5, 0.5] } })],
    ['an unsupported filter', validModel({ input: { ...(validModel()['input'] as object), resample: 'lanczos' } })],
  ])('rejects %s', (_label, model) => {
    expect(() => parseModelsConfig(withModels(model))).toThrow(ValidationError);
  });

  it('rejects duplicate ids and prototype tricks', () => {
    expect(() => parseModelsConfig(withModels(validModel(), validModel()))).toThrow(ValidationError);
    expect(() => parseModelsConfig(JSON.parse('{"modelsVersion":"x","models":[],"__proto__":{"a":1}}'))).toThrow(
      ValidationError,
    );
  });

  it('lists only enabled models', () => {
    const config = parseModelsConfig(withModels(validModel(), validModel({ id: 'smogy', file: 'models/smogy/model.onnx', enabled: false })));
    expect(enabledModels(config).map((m) => m.id)).toEqual(['ateeqq']);
  });
});

describe('thresholds.json validation (C6)', () => {
  const valid = { version: 'v1', ai: 0.7, real: 0.3, maxModelSpread: 0.5, maxViewSpread: 0.35, reducedReliabilityMargin: 0.1 };

  it('accepts valid thresholds', () => {
    expect(parseThresholds(valid).ai).toBe(0.7);
  });

  it.each([
    ['ai equal to real', { ...valid, ai: 0.5, real: 0.5 }],
    ['ai below real', { ...valid, ai: 0.2 }],
    ['a value above 1', { ...valid, maxViewSpread: 1.5 }],
    ['a negative value', { ...valid, real: -0.1 }],
    ['a string number', { ...valid, ai: '0.7' }],
    ['a missing field', { ...valid, version: undefined }],
  ])('rejects %s', (_label, value) => {
    expect(() => parseThresholds(JSON.parse(JSON.stringify(value)))).toThrow(ValidationError);
  });
});

describe('app.json validation', () => {
  it('rejects unsupported view counts', () => {
    expect(() =>
      parseAppConfig({ appVersion: '1.0.0', checkerUpdated: '2026-10-01', features: { views: 3, labWebGpu: false } }),
    ).toThrow(ValidationError);
  });
});

describe('shipped config files', () => {
  it('are valid', () => {
    expect(THRESHOLDS.ai).toBeGreaterThan(THRESHOLDS.real);
    expect([1, 2]).toContain(APP_CONFIG.features.views);
    expect(Array.isArray(MODELS_CONFIG.models)).toBe(true);
  });
});
