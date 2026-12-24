/**
 * Test images and expected scores produced by colab/convert_models.ipynb, used by the
 * Diagnostics parity test (SPEC §6.4). They live in tests/fixtures/models/ and are bundled into
 * the lab page at build time (no runtime fetch). If they are not installed yet, the lists are
 * simply empty and the page says so.
 */
import {
  asArray,
  asEnum,
  asNumber,
  asRecord,
  asString,
  ValidationError,
} from '../../shared/validate';

const pngLoaders = import.meta.glob<string>('/tests/fixtures/models/*.png', { query: '?inline', import: 'default' });
const expectedFiles = import.meta.glob<unknown>('/tests/fixtures/models/expected.json', { eager: true, import: 'default' });

const FIXTURE_FILE = /^fx\d{2}_[a-z0-9_]{1,60}\.png$/;
const MODEL_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;

export interface ExpectedRow {
  readonly pytorch: number;
  readonly onnx_fp32: number;
  readonly onnx_int8: number;
  readonly pixelMean: readonly number[];
  readonly probe: readonly (readonly number[])[];
}

export interface ExpectedModel {
  readonly revision: string;
  readonly aiIndex: number;
  readonly chosenVariant: 'onnx_fp32' | 'onnx_int8';
  readonly results: ReadonlyMap<string, ExpectedRow>;
}

export interface ExpectedScores {
  readonly generatedAt: string;
  readonly fixtures: readonly { readonly file: string; readonly width: number; readonly height: number }[];
  readonly models: ReadonlyMap<string, ExpectedModel>;
}

const unit = (value: unknown, path: string): number => asNumber(value, path, { min: 0, max: 1 });
const numbers = (value: unknown, path: string, length: number): number[] =>
  asArray(value, path, { minLength: length, maxLength: length }).map((n, i) =>
    asNumber(n, `${path}[${String(i)}]`, { min: -1e6, max: 1e6 }),
  );

function entries(value: unknown, path: string): [string, unknown][] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError(path, 'must be an object');
  }
  return Object.entries(value);
}

/** Strictly validates expected.json. */
export function parseExpected(value: unknown): ExpectedScores {
  const raw = asRecord(value, 'expected', ['schema', 'generatedAt', 'environment', 'probeFractions', 'fixtures', 'models']);
  if (raw['schema'] !== 1) throw new ValidationError('expected.schema', 'unsupported version');
  const fixtures = asArray(raw['fixtures'], 'expected.fixtures', { minLength: 1, maxLength: 32 }).map((f, i) => {
    const fx = asRecord(f, `expected.fixtures[${String(i)}]`, ['file', 'width', 'height']);
    const size = { min: 1, max: 4096, integer: true };
    return {
      file: asString(fx['file'], `expected.fixtures[${String(i)}].file`, { pattern: FIXTURE_FILE }),
      width: asNumber(fx['width'], `expected.fixtures[${String(i)}].width`, size),
      height: asNumber(fx['height'], `expected.fixtures[${String(i)}].height`, size),
    };
  });
  const fixtureNames = new Set(fixtures.map((f) => f.file));
  const models = new Map<string, ExpectedModel>();
  for (const [id, m] of entries(raw['models'], 'expected.models')) {
    const path = `expected.models.${id}`;
    asString(id, path, { pattern: MODEL_ID });
    const model = asRecord(m, path, [
      'repo', 'revision', 'labels', 'aiIndex', 'chosenVariant', 'maxDeltaFp32', 'maxDeltaInt8', 'argmaxMatchInt8', 'results',
    ]);
    const results = new Map<string, ExpectedRow>();
    for (const [file, r] of entries(model['results'], `${path}.results`)) {
      if (!fixtureNames.has(file)) throw new ValidationError(`${path}.results.${file}`, 'unknown test image');
      const row = asRecord(r, `${path}.results.${file}`, ['pytorch', 'onnx_fp32', 'onnx_int8', 'pixelMean', 'probe']);
      results.set(file, {
        pytorch: unit(row['pytorch'], `${path}.results.${file}.pytorch`),
        onnx_fp32: unit(row['onnx_fp32'], `${path}.results.${file}.onnx_fp32`),
        onnx_int8: unit(row['onnx_int8'], `${path}.results.${file}.onnx_int8`),
        pixelMean: numbers(row['pixelMean'], `${path}.results.${file}.pixelMean`, 3),
        probe: asArray(row['probe'], `${path}.results.${file}.probe`, { minLength: 3, maxLength: 3 }).map((c, i) =>
          asArray(c, `${path}.results.${file}.probe[${String(i)}]`, { maxLength: 16 }).map((n) =>
            asNumber(n, `${path}.results.${file}.probe`, { min: -1e6, max: 1e6 }),
          ),
        ),
      });
    }
    models.set(id, {
      revision: asString(model['revision'], `${path}.revision`, { pattern: /^[0-9a-f]{40}$/ }),
      aiIndex: asNumber(model['aiIndex'], `${path}.aiIndex`, { min: 0, max: 15, integer: true }),
      chosenVariant: asEnum(model['chosenVariant'], `${path}.chosenVariant`, ['onnx_fp32', 'onnx_int8'] as const),
      results,
    });
  }
  return {
    generatedAt: asString(raw['generatedAt'], 'expected.generatedAt', { maxLength: 40 }),
    fixtures,
    models,
  };
}

/** The installed expected scores, or null if not installed. Throws if the file is invalid. */
export function installedExpected(): ExpectedScores | null {
  const raw = Object.values(expectedFiles)[0];
  return raw === undefined ? null : parseExpected(raw);
}

/** Decodes a bundled test image exactly like a user's file: bytes → Blob → createImageBitmap. */
export async function loadFixtureBitmap(file: string): Promise<ImageBitmap> {
  if (!FIXTURE_FILE.test(file)) throw new Error('Invalid test image name');
  const loader = pngLoaders[`/tests/fixtures/models/${file}`];
  if (!loader) throw new Error('Test image not installed');
  const dataUrl = await loader();
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match?.[1]) throw new Error('Unexpected test image encoding');
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return createImageBitmap(new Blob([bytes], { type: 'image/png' }), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
}

/** Parity tolerance, SPEC §6.4. */
export const PARITY_TOLERANCE = 0.05;
