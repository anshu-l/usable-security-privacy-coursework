/**
 * C5: malformed worker messages are dropped, in both directions.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRequest, parseResponse, type PendingContext } from '../../src/engine/worker/protocol';

class FakeImageBitmap {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  close(): void {
    /* nothing to release */
  }
}

beforeEach(() => {
  vi.stubGlobal('ImageBitmap', FakeImageBitmap);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const check = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  v: 1,
  type: 'check',
  id: 7,
  image: new FakeImageBitmap(640, 480),
  views: 2,
  modelIds: ['ateeqq', 'smogy'],
  debug: false,
  ...overrides,
});

describe('worker: incoming requests', () => {
  it('accepts well-formed requests', () => {
    expect(parseRequest({ v: 1, type: 'init', id: 1, modelIds: ['ateeqq'] })?.type).toBe('init');
    expect(parseRequest({ v: 1, type: 'selftest', id: 2 })?.type).toBe('selftest');
    expect(parseRequest(check())?.type).toBe('check');
  });

  it.each([
    ['null', null],
    ['a string', 'init'],
    ['an array', [1, 2]],
    ['a wrong version', { v: 2, type: 'selftest', id: 1 }],
    ['an unknown type', { v: 1, type: 'eval', id: 1 }],
    ['a zero id', { v: 1, type: 'selftest', id: 0 }],
    ['a fractional id', { v: 1, type: 'selftest', id: 1.5 }],
    ['a string id', { v: 1, type: 'selftest', id: '1' }],
    ['an extra field', { v: 1, type: 'selftest', id: 1, url: 'https://evil.example/model.onnx' }],
    ['a field from another type', { v: 1, type: 'init', id: 1, modelIds: [], views: 1 }],
    ['a model URL instead of an id', { v: 1, type: 'init', id: 1, modelIds: ['../../evil'] }],
    ['duplicate model ids', { v: 1, type: 'init', id: 1, modelIds: ['a', 'a'] }],
    ['too many model ids', { v: 1, type: 'init', id: 1, modelIds: Array.from({ length: 9 }, (_, i) => `m${String(i)}`) }],
    ['three views', check({ views: 3 })],
    ['zero views', check({ views: 0 })],
    ['a non-bitmap image', check({ image: { width: 10, height: 10 } })],
    ['an oversized image', check({ image: new FakeImageBitmap(5000, 10) })],
    ['an empty image', check({ image: new FakeImageBitmap(0, 10) })],
    ['a non-boolean debug flag', check({ debug: 'yes' })],
  ])('drops %s', (_label, message) => {
    expect(parseRequest(message)).toBeNull();
  });

  it('validates Content Credentials requests', () => {
    const ok = { v: 1, type: 'provenance', id: 3, bytes: new ArrayBuffer(10), format: 'png' };
    expect(parseRequest(ok)?.type).toBe('provenance');
    expect(parseRequest({ ...ok, bytes: new ArrayBuffer(0) })).toBeNull();
    expect(parseRequest({ ...ok, bytes: new Uint8Array(10) })).toBeNull();
    expect(parseRequest({ ...ok, bytes: new ArrayBuffer(25 * 1024 * 1024 + 1) })).toBeNull();
    expect(parseRequest({ ...ok, format: 'gif' })).toBeNull();
    expect(parseRequest({ ...ok, url: 'https://evil.example' })).toBeNull();
  });

  it('drops prototype-pollution attempts', () => {
    expect(parseRequest(JSON.parse('{"v":1,"type":"selftest","id":1,"__proto__":{"admin":true}}'))).toBeNull();
  });
});

describe('page: responses from the worker', () => {
  const pendingCheck: PendingContext = { id: 7, type: 'check', modelIds: ['ateeqq', 'smogy'], views: 2 };
  const view = (pAi: number): Record<string, unknown> => ({ pAi, logits: [0.1, -0.2] });
  const scores = (a: unknown = view(0.8), b: unknown = view(0.7)): unknown[] => [
    { modelId: 'ateeqq', views: [a, b], ms: 10, debug: null },
    { modelId: 'smogy', views: [b, a], ms: 12, debug: null },
  ];
  const result = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
    v: 1, type: 'result', id: 7, scores: scores(), ms: 30, ...overrides,
  });

  it('accepts a valid result', () => {
    const parsed = parseResponse(result(), pendingCheck);
    expect(parsed?.type).toBe('result');
  });

  it.each([
    ['a probability above 1', result({ scores: scores(view(1.5)) })],
    ['a negative probability', result({ scores: scores(view(-0.1)) })],
    ['NaN', result({ scores: scores(view(Number.NaN)) })],
    ['Infinity in logits', result({ scores: scores({ pAi: 0.5, logits: [Infinity, 0] }) })],
    ['too many logits', result({ scores: scores({ pAi: 0.5, logits: new Array<number>(17).fill(0) }) })],
    ['a wrong id', result({ id: 8 })],
    ['a missing model', result({ scores: scores().slice(0, 1) })],
    ['models in the wrong order', result({ scores: scores().reverse() })],
    ['the wrong number of views', result({ scores: [{ modelId: 'ateeqq', views: [view(0.5)], ms: 1, debug: null }, { modelId: 'smogy', views: [view(0.5)], ms: 1, debug: null }] })],
    ['an extra field', result({ html: '<img src=x onerror=alert(1)>' })],
    ['a negative duration', result({ ms: -1 })],
    ['a result for another request type', { v: 1, type: 'selftest-result', id: 7, runtime: {}, logits: [0], ms: 1 }],
    ['progress for a check', { v: 1, type: 'progress', id: 7, modelId: 'ateeqq', loadedBytes: 1, totalBytes: 2 }],
    ['an unknown error code', { v: 1, type: 'error', id: 7, code: 'pwned' }],
  ])('drops %s', (_label, message) => {
    expect(parseResponse(message, pendingCheck)).toBeNull();
  });

  const pendingInit: PendingContext = { id: 3, type: 'init', modelIds: ['ateeqq'], views: 0 };
  const runtime = { ortVersion: '1.30.0', crossOriginIsolated: true, numThreads: 4, backend: 'wasm' };

  it('validates progress and ready messages for init', () => {
    expect(parseResponse({ v: 1, type: 'progress', id: 3, modelId: 'ateeqq', loadedBytes: 5, totalBytes: 10 }, pendingInit)?.type).toBe('progress');
    expect(parseResponse({ v: 1, type: 'progress', id: 3, modelId: 'ateeqq', loadedBytes: 11, totalBytes: 10 }, pendingInit)).toBeNull();
    expect(parseResponse({ v: 1, type: 'progress', id: 3, modelId: 'other', loadedBytes: 1, totalBytes: 10 }, pendingInit)).toBeNull();
    const ready = { v: 1, type: 'ready', id: 3, runtime, models: [{ id: 'ateeqq', status: 'integrity', actualSha256: 'b'.repeat(64), loadMs: 5 }] };
    expect(parseResponse(ready, pendingInit)?.type).toBe('ready');
    expect(parseResponse({ ...ready, models: [{ ...ready.models[0], actualSha256: 'not-a-hash' }] }, pendingInit)).toBeNull();
    expect(parseResponse({ ...ready, runtime: { ...runtime, backend: 'webgl' } }, pendingInit)).toBeNull();
    expect(parseResponse({ v: 1, type: 'error', id: 3, code: 'model_integrity' }, pendingInit)?.type).toBe('error');
  });

  it('validates lab debug probes', () => {
    const debug = { pixelMean: [0.1, 0.2, 0.3], probe: [[1, 2], [3, 4], [5, 6]] };
    const withDebug = (d: unknown): Record<string, unknown> =>
      result({ scores: scores().map((s) => ({ ...(s as object), debug: d })) });
    expect(parseResponse(withDebug(debug), pendingCheck)?.type).toBe('result');
    expect(parseResponse(withDebug({ ...debug, pixelMean: [0.1, 0.2] }), pendingCheck)).toBeNull();
    expect(parseResponse(withDebug({ ...debug, probe: [[1], [2]] }), pendingCheck)).toBeNull();
    expect(parseResponse(withDebug({ ...debug, extra: 1 }), pendingCheck)).toBeNull();
  });

  it('drops check requests where ImageBitmap does not exist', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('ImageBitmap', undefined);
    expect(parseRequest(check())).toBeNull();
  });

  it('validates Content Credentials results', () => {
    const pending: PendingContext = { id: 9, type: 'provenance', modelIds: [], views: 0 };
    const ok = { v: 1, type: 'provenance-result', id: 9, state: 'trusted', aiSourceType: 'trainedAlgorithmicMedia', signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT' };
    expect(parseResponse(ok, pending)?.type).toBe('provenance-result');
    expect(parseResponse({ ...ok, signer: null, tool: null, aiSourceType: null, state: 'none' }, pending)?.type).toBe('provenance-result');
    expect(parseResponse({ ...ok, state: 'verified' }, pending)).toBeNull();
    expect(parseResponse({ ...ok, aiSourceType: 'digitalCapture' }, pending)).toBeNull();
    expect(parseResponse({ ...ok, signer: '<img src=x onerror=alert(1)>' }, pending)).toBeNull();
    expect(parseResponse({ ...ok, tool: 'x'.repeat(101) }, pending)).toBeNull();
    expect(parseResponse(ok, pendingCheck)).toBeNull();
  });

  it('validates self-test results', () => {
    const pending: PendingContext = { id: 4, type: 'selftest', modelIds: [], views: 0 };
    expect(parseResponse({ v: 1, type: 'selftest-result', id: 4, runtime, logits: [-0.2, 0.175], ms: 3 }, pending)?.type).toBe('selftest-result');
    expect(parseResponse({ v: 1, type: 'selftest-result', id: 4, runtime, logits: [1, 2, 3], ms: 3 }, pending)).toBeNull();
  });
});
