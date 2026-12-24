/**
 * Downloads a model file from our own origin and verifies it (SPEC §6.3, control C6).
 *
 * This is the ONLY module allowed to call fetch() (ESLint rule). It:
 *   - accepts only same-origin paths under /models/ or /selftest/, or the pinned
 *     /c2pa/c2pa_bg.wasm verifier runtime (no redirects, no CORS),
 *   - refuses files larger than the size recorded in config (stops memory exhaustion),
 *   - computes SHA-256 with Web Crypto and refuses to return bytes that don't match.
 * The caller creates the inference session only from bytes this function returned.
 */
import { AppError } from '../../shared/errors';
import { hashMatches, sha256Hex } from '../../shared/hashing';

export class ModelIntegrityError extends AppError {
  /** SHA-256 of what was actually downloaded (shown in the lab Diagnostics). */
  readonly actualSha256: string | null;

  constructor(actualSha256: string | null) {
    super('model_integrity');
    this.name = 'ModelIntegrityError';
    this.actualSha256 = actualSha256;
  }
}

export interface ExpectedFile {
  /** Path relative to the site root, e.g. "models/ateeqq/model.onnx". */
  readonly file: string;
  readonly sha256: string;
  readonly bytes: number;
}

const ALLOWED_PATH = /^(?:(?:models\/[a-z0-9][a-z0-9-]{0,31}|selftest)\/[a-z0-9][a-z0-9._-]{0,63}\.onnx|c2pa\/c2pa_bg\.wasm)$/;

/** Absolute same-origin URL for a config path, or throws. */
export function modelUrl(file: string, origin: string): string {
  if (!ALLOWED_PATH.test(file)) throw new AppError('model_load_failed');
  const url = new URL(`/${file}`, origin);
  if (url.origin !== origin) throw new AppError('model_load_failed');
  return url.href;
}

export async function fetchVerified(
  expected: ExpectedFile,
  origin: string,
  onProgress: (loadedBytes: number, totalBytes: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  let response: Response;
  try {
    response = await fetch(modelUrl(expected.file, origin), {
      mode: 'same-origin',
      credentials: 'same-origin',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
  } catch (error) {
    throw error instanceof AppError ? error : new AppError('model_load_failed', { cause: error });
  }
  if (!response.ok || response.body === null) {
    throw new AppError('model_load_failed');
  }
  // Stream into a buffer of exactly the expected size; anything longer is refused.
  // (Content-Length is not trusted: a host may compress the transfer.)
  const bytes = new Uint8Array(expected.bytes);
  const reader = response.body.getReader();
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (loaded + value.length > expected.bytes) {
      await reader.cancel();
      throw new ModelIntegrityError(null);
    }
    bytes.set(value, loaded);
    loaded += value.length;
    onProgress(loaded, expected.bytes);
  }
  if (loaded !== expected.bytes) throw new ModelIntegrityError(null);

  const actual = await sha256Hex(bytes);
  if (!hashMatches(actual, expected.sha256)) throw new ModelIntegrityError(actual);
  return bytes;
}
