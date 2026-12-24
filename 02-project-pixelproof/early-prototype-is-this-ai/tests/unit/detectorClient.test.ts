/**
 * C5 / C10 / SPEC §6.3 step 5: the page-side worker client (busy guard, validation of worker
 * replies, one restart after a crash, hang timeout).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DetectorClient } from '../../src/engine/detectorClient';
import { AppError } from '../../src/shared/errors';

class FakeWorker {
  static instances: FakeWorker[] = [];
  readonly posted: { message: Record<string, unknown>; transfer: unknown[] }[] = [];
  terminated = false;
  private readonly listeners = new Map<string, ((event: unknown) => void)[]>();

  constructor(
    readonly url: unknown,
    readonly options: unknown,
  ) {
    FakeWorker.instances.push(this);
  }
  addEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  postMessage(message: Record<string, unknown>, transfer: unknown[] = []): void {
    this.posted.push({ message, transfer });
  }
  terminate(): void {
    this.terminated = true;
  }
  /** Simulates the worker sending a message. */
  reply(data: unknown): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data });
  }
  crash(): void {
    for (const listener of this.listeners.get('error') ?? []) listener({ preventDefault: () => undefined });
  }
  lastId(): number {
    return this.posted.at(-1)?.message['id'] as number;
  }
}

const runtime = { ortVersion: '1.30.0', crossOriginIsolated: true, numThreads: 4, backend: 'wasm' };
const latest = (): FakeWorker => {
  const worker = FakeWorker.instances.at(-1);
  if (!worker) throw new Error('no worker');
  return worker;
};

beforeEach(() => {
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('DetectorClient', () => {
  it('loads models, reports progress and ignores invalid replies', async () => {
    const client = new DetectorClient();
    const progress = vi.fn();
    const done = client.init(['ateeqq'], progress);
    const worker = latest();
    expect(worker.options).toEqual({ type: 'module', name: 'detector' });
    const id = worker.lastId();
    worker.reply({ v: 1, type: 'progress', id, modelId: 'ateeqq', loadedBytes: 5, totalBytes: 10 });
    worker.reply({ v: 1, type: 'ready', id: id + 1, runtime, models: [] }); // wrong id: dropped
    worker.reply('<img src=x onerror=alert(1)>'); // garbage: dropped
    worker.reply({ v: 1, type: 'ready', id, runtime, models: [{ id: 'ateeqq', status: 'ok', actualSha256: 'a'.repeat(64), loadMs: 3 }] });
    await expect(done).resolves.toMatchObject({ runtime: { numThreads: 4 } });
    expect(progress).toHaveBeenCalledWith('ateeqq', 5, 10);
  });

  it('refuses a second request while one is running', async () => {
    const client = new DetectorClient();
    const first = client.selftest();
    await expect(client.selftest()).rejects.toMatchObject({ code: 'busy' });
    const worker = latest();
    worker.reply({ v: 1, type: 'selftest-result', id: worker.lastId(), runtime, logits: [0, 1], ms: 1 });
    await expect(first).resolves.toMatchObject({ logits: [0, 1] });
  });

  it('turns worker error replies into AppErrors', async () => {
    const client = new DetectorClient();
    const pending = client.selftest();
    latest().reply({ v: 1, type: 'error', id: latest().lastId(), code: 'model_integrity' });
    await expect(pending).rejects.toEqual(new AppError('model_integrity'));
  });

  it('transfers the image to the worker', async () => {
    const client = new DetectorClient();
    const image = { width: 10, height: 10, close: vi.fn() } as unknown as ImageBitmap;
    const pending = client.check(image, { modelIds: ['ateeqq'], views: 1 });
    const worker = latest();
    expect(worker.posted[0]?.transfer).toEqual([image]);
    const scores = [{ modelId: 'ateeqq', views: [{ pAi: 0.9, logits: [2, -1] }], ms: 5, debug: null }];
    worker.reply({ v: 1, type: 'result', id: worker.lastId(), scores, ms: 6 });
    await expect(pending).resolves.toMatchObject({ scores: [{ modelId: 'ateeqq' }] });
  });

  it('restarts the worker once after a crash, then reports a friendly error', async () => {
    const client = new DetectorClient();
    const first = client.selftest();
    latest().crash();
    await expect(first).rejects.toMatchObject({ code: 'worker_crashed' });
    expect(FakeWorker.instances[0]?.terminated).toBe(true);

    const second = client.selftest();
    expect(FakeWorker.instances).toHaveLength(2);
    latest().crash();
    await expect(second).rejects.toMatchObject({ code: 'worker_crashed' });

    await expect(client.selftest()).rejects.toMatchObject({ code: 'worker_crashed' });
    expect(FakeWorker.instances).toHaveLength(2);
  });

  it('treats a hung check as a crash', async () => {
    vi.useFakeTimers();
    const client = new DetectorClient();
    const image = { width: 10, height: 10, close: vi.fn() } as unknown as ImageBitmap;
    const pending = client.check(image, { modelIds: ['ateeqq'], views: 2 });
    const assertion = expect(pending).rejects.toMatchObject({ code: 'worker_crashed' });
    vi.advanceTimersByTime(60_001);
    await assertion;
    expect(latest().terminated).toBe(true);
  });

  it('creates the worker through the "detector-worker" Trusted Types policy', async () => {
    const policies: { name: string; createScriptURL: (input: string) => string }[] = [];
    vi.stubGlobal('trustedTypes', {
      createPolicy: (name: string, rules: { createScriptURL: (input: string) => string }) => {
        policies.push({ name, ...rules });
        return { createScriptURL: (input: string) => ({ trusted: rules.createScriptURL(input) }) };
      },
    });
    const client = new DetectorClient();
    const pending = client.selftest();
    expect(policies.map((p) => p.name)).toEqual(['detector-worker']);
    expect(latest().url).toEqual({ trusted: expect.stringContaining('detector.worker') as unknown });
    expect(() => policies[0]?.createScriptURL('https://evil.example/x.js')).toThrow(TypeError);
    latest().reply({ v: 1, type: 'selftest-result', id: latest().lastId(), runtime, logits: [0, 1], ms: 1 });
    await pending;
  });

  it('treats an undeliverable message as a crash', async () => {
    const client = new DetectorClient();
    const pending = client.selftest();
    const worker = latest() as unknown as { listeners: Map<string, ((e: unknown) => void)[]> };
    for (const listener of worker.listeners.get('messageerror') ?? []) listener({});
    await expect(pending).rejects.toMatchObject({ code: 'worker_crashed' });
  });

  it('sends a copy of the file for Content Credentials verification', async () => {
    const client = new DetectorClient();
    const bytes = new Uint8Array([1, 2, 3]);
    const pending = client.provenance(bytes, 'png');
    const worker = latest();
    const sent = worker.posted[0];
    expect(sent?.message['type']).toBe('provenance');
    expect(sent?.transfer[0]).toBeInstanceOf(ArrayBuffer);
    expect(sent?.transfer[0]).not.toBe(bytes.buffer);
    expect(bytes).toEqual(new Uint8Array([1, 2, 3]));
    worker.reply({ v: 1, type: 'provenance-result', id: worker.lastId(), state: 'trusted', aiSourceType: 'trainedAlgorithmicMedia', signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT' });
    await expect(pending).resolves.toEqual({ state: 'trusted', aiSourceType: 'trainedAlgorithmicMedia', signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT' });
  });

  it('rejects the pending request on terminate', async () => {
    const client = new DetectorClient();
    const pending = client.selftest();
    client.terminate();
    await expect(pending).rejects.toBeInstanceOf(AppError);
  });
});
