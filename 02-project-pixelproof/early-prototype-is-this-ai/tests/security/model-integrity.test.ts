// @vitest-environment node
/**
 * C6 / SPEC §6.3: a model whose hash doesn't match is refused before it can be used.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchVerified, ModelIntegrityError, modelUrl } from '../../src/engine/worker/modelLoader';
import { AppError } from '../../src/shared/errors';
import { sha256Hex } from '../../src/shared/hashing';

const ORIGIN = 'http://127.0.0.1:4173';
const BYTES = new Uint8Array(Array.from({ length: 300 }, (_, i) => (i * 7) % 256));

/** A streaming Response delivering `body` in chunks of `chunk` bytes. */
function streamResponse(body: Uint8Array, chunk = 64, status = 200): Response {
  let offset = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= body.length) {
        controller.close();
        return;
      }
      controller.enqueue(body.slice(offset, offset + chunk));
      offset += chunk;
    },
  });
  return new Response(stream, { status });
}

function mockFetch(response: () => Response): ReturnType<typeof vi.fn> {
  const fn = vi.fn(() => Promise.resolve(response()));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchVerified', () => {
  it('returns the bytes when size and hash match, reporting progress', async () => {
    const fetchSpy = mockFetch(() => streamResponse(BYTES));
    const progress = vi.fn();
    const sha256 = await sha256Hex(BYTES);
    const bytes = await fetchVerified({ file: 'models/ateeqq/model.onnx', sha256, bytes: BYTES.length }, ORIGIN, progress);
    expect(Array.from(bytes)).toEqual(Array.from(BYTES));
    expect(progress).toHaveBeenLastCalledWith(300, 300);
    expect(fetchSpy).toHaveBeenCalledWith(`${ORIGIN}/models/ateeqq/model.onnx`, {
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  });

  it('refuses a file whose hash does not match, reporting the actual hash', async () => {
    const tampered = BYTES.slice();
    tampered[100] = (tampered[100] ?? 0) ^ 1;
    mockFetch(() => streamResponse(tampered));
    const expected = await sha256Hex(BYTES);
    const error = await fetchVerified({ file: 'models/ateeqq/model.onnx', sha256: expected, bytes: 300 }, ORIGIN, vi.fn()).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ModelIntegrityError);
    expect((error as ModelIntegrityError).code).toBe('model_integrity');
    expect((error as ModelIntegrityError).actualSha256).toBe(await sha256Hex(tampered));
  });

  it('stops downloading a file larger than expected', async () => {
    mockFetch(() => streamResponse(new Uint8Array(10_000)));
    await expect(
      fetchVerified({ file: 'models/ateeqq/model.onnx', sha256: 'a'.repeat(64), bytes: 300 }, ORIGIN, vi.fn()),
    ).rejects.toBeInstanceOf(ModelIntegrityError);
  });

  it('refuses a truncated file', async () => {
    mockFetch(() => streamResponse(BYTES.slice(0, 200)));
    await expect(
      fetchVerified({ file: 'models/ateeqq/model.onnx', sha256: await sha256Hex(BYTES), bytes: 300 }, ORIGIN, vi.fn()),
    ).rejects.toBeInstanceOf(ModelIntegrityError);
  });

  it('refuses a malformed expected hash even if bytes arrive', async () => {
    mockFetch(() => streamResponse(BYTES));
    await expect(
      fetchVerified({ file: 'models/ateeqq/model.onnx', sha256: '', bytes: 300 }, ORIGIN, vi.fn()),
    ).rejects.toBeInstanceOf(ModelIntegrityError);
  });

  it('reports HTTP errors and network failures as load failures', async () => {
    mockFetch(() => streamResponse(BYTES, 64, 404));
    await expect(
      fetchVerified({ file: 'models/ateeqq/model.onnx', sha256: 'a'.repeat(64), bytes: 300 }, ORIGIN, vi.fn()),
    ).rejects.toMatchObject({ code: 'model_load_failed' });
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    await expect(
      fetchVerified({ file: 'models/ateeqq/model.onnx', sha256: 'a'.repeat(64), bytes: 300 }, ORIGIN, vi.fn()),
    ).rejects.toMatchObject({ code: 'model_load_failed' });
  });
});

describe('modelUrl', () => {
  it.each(['models/ateeqq/model.onnx', 'selftest/selftest.onnx', 'c2pa/c2pa_bg.wasm'])('allows %s on our origin', (file) => {
    expect(modelUrl(file, ORIGIN)).toBe(`${ORIGIN}/${file}`);
  });

  it.each([
    'https://evil.example/model.onnx',
    '//evil.example/model.onnx',
    'models/../../etc/passwd',
    'models/ateeqq/../../x.onnx',
    'models/ateeqq/model.onnx?x=1',
    'models/ateeqq/model.bin',
    'config/models.json',
    'models/Ateeqq/model.onnx',
    'c2pa/other.wasm',
    'c2pa/c2pa_bg.wasm?x',
    'ort/ort-wasm-simd-threaded.wasm',
  ])('refuses %s before any request', (file) => {
    const fetchSpy = mockFetch(() => streamResponse(BYTES));
    expect(() => modelUrl(file, ORIGIN)).toThrow(AppError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
