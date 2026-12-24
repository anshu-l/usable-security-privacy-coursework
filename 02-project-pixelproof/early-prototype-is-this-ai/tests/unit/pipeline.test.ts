// @vitest-environment node
/**
 * The whole check with a fake detector and fake decoder: file → Result.
 */
import { describe, expect, it, vi, type Mock } from 'vitest';
import type { AppConfig, Thresholds } from '../../src/engine/config';
import type { ScoresResult } from '../../src/engine/detectorClient';
import type { DecodeDeps } from '../../src/engine/intake';
import { applyProvenance, errorResult, runCheck, type PipelineDeps } from '../../src/engine/pipeline';
import type { ProvenanceSummary } from '../../src/engine/provenance';
import { RESULT_SCHEMA_VERSION } from '../../src/engine/result';
import { AppError } from '../../src/shared/errors';
import { fill } from '../../src/shared/format';
import { STRINGS } from '../../src/shared/strings.en';
import { ascii, buildJpeg, buildPng } from '../helpers/imageBuilders';

const THRESHOLDS: Thresholds = { version: 't-1', ai: 0.7, real: 0.3, maxModelSpread: 0.5, maxViewSpread: 0.35, reducedReliabilityMargin: 0.1 };
const APP: AppConfig = { appVersion: '9.9.9', checkerUpdated: '2026-10-01', features: { views: 2, labWebGpu: false } };

function fakeDecode(width = 640, height = 480): DecodeDeps {
  return {
    createImageBitmap: () => Promise.resolve({ width, height, close: vi.fn() } as unknown as ImageBitmap),
    scale: (bitmap) => Promise.resolve(bitmap),
    timeoutMs: 1000,
  };
}

function detectorReturning(perModel: Record<string, number[]>): { check: Mock<PipelineDeps['detector']['check']> } {
  return {
    check: vi.fn((_image: ImageBitmap, options: { modelIds: readonly string[]; views: 1 | 2 }): Promise<ScoresResult> =>
      Promise.resolve({
        scores: options.modelIds.map((id) => ({
          modelId: id,
          views: (perModel[id] ?? []).map((pAi) => ({ pAi, logits: [0, 0] })),
          ms: 5,
          debug: null,
        })),
        ms: 12,
      }),
    ),
  };
}

function deps(detector: PipelineDeps['detector'], overrides: Partial<PipelineDeps> = {}): PipelineDeps {
  let t = 1000;
  return {
    detector,
    models: [
      { id: 'ateeqq', name: 'SigLIP detector' },
      { id: 'smogy', name: 'Swin detector' },
    ],
    thresholds: THRESHOLDS,
    app: APP,
    modelsVersion: 'm-1',
    decode: fakeDecode(),
    clock: () => (t += 250),
    now: () => new Date('2026-10-01T12:00:00Z'),
    ...overrides,
  };
}

const photo = (): File =>
  new File([buildJpeg({ width: 640, height: 480, quality: 92, exif: { make: 'Apple', model: 'iPhone 15' } })], 'IMG_0001.jpg');

describe('runCheck', () => {
  it('produces a complete SIGNS result', async () => {
    const detector = detectorReturning({ ateeqq: [0.9, 0.85], smogy: [0.8, 0.82] });
    const result = await runCheck(photo(), deps(detector));
    expect(result).toMatchObject({
      schemaVersion: RESULT_SCHEMA_VERSION,
      verdict: 'SIGNS',
      headline: STRINGS.verdicts.SIGNS.headline,
      subtext: STRINGS.verdicts.SIGNS.subtext,
      reasons: [STRINGS.reasons.detectorsSigns],
      nextSteps: STRINGS.nextSteps,
      thresholdsVersion: 't-1',
      thresholdsUsed: { ai: 0.7, real: 0.3 },
      appVersion: '9.9.9',
      modelsVersion: 'm-1',
      checkedAt: '2026-10-01T12:00:00.000Z',
      durationMs: 250,
      errorCode: null,
      quality: { reliability: 'normal', jpegQuality: 92 },
    });
    expect(result.models.map((m) => [m.name, m.score])).toEqual([
      ['SigLIP detector', 0.875],
      ['Swin detector', 0.81],
    ]);
    expect(result.metadataFindings.map((f) => f.kind)).toEqual(['camera']);
    expect(detector.check).toHaveBeenCalledWith(expect.anything(), { modelIds: ['ateeqq', 'smogy'], views: 2 });
  });

  it('contains no image data and no file name', async () => {
    const result = await runCheck(photo(), deps(detectorReturning({ ateeqq: [0.1, 0.1], smogy: [0.2, 0.2] })));
    const json = JSON.stringify(result);
    expect(json).not.toContain('IMG_0001');
    expect(json).not.toMatch(/data:|blob:|base64/);
    expect(result.verdict).toBe('NO_SIGNS');
    expect(result.subtext).toBe(STRINGS.verdicts.NO_SIGNS.subtext);
  });

  it('uses the metadata claim and quality flags', async () => {
    const file = new File([buildPng({ width: 200, height: 200, texts: [{ kind: 'tEXt', keyword: 'parameters', text: 'cat' }] })], 'x.png');
    const result = await runCheck(file, deps(detectorReturning({ ateeqq: [0.1, 0.1], smogy: [0.1, 0.12] }), { decode: fakeDecode(200, 200) }));
    expect(result.verdict).toBe('CANT_TELL');
    expect(result.reasons).toEqual([STRINGS.reasons.claimContradicted, STRINGS.quality.too_small, STRINGS.reasons.reducedReliability]);
    expect(result.quality.reliability).toBe('reduced');
    expect(result.thresholdsUsed.ai).toBe(0.8);
  });

  it('a ChatGPT-style PNG with an AI label in Content Credentials is never "No signs"', async () => {
    const file = new File([buildPng({ width: 1024, height: 1536, c2paSourceType: 'compositeWithTrainedAlgorithmicMedia' })], 'edited.png');
    // 1024×1536: a typical ChatGPT portrait size.
    const result = await runCheck(file, deps(detectorReturning({ ateeqq: [0.05, 0.06], smogy: [0.1, 0.1] }), { decode: fakeDecode(1024, 1536) }));
    expect(result.verdict).toBe('CANT_TELL');
    expect(result.reasons).toEqual([STRINGS.reasons.claimContradicted]);
    expect(result.metadataFindings.map((f) => f.source)).toEqual(['c2pa_digital_source_type', 'c2pa_marker']);
  });

  describe('Content Credentials', () => {
    const chatGptFile = (): File =>
      new File([buildPng({ width: 1024, height: 1536, c2paSourceType: 'trainedAlgorithmicMedia' })], 'image.png');
    const provenanceCalls = vi.fn();
    const withProvenance = (summary: ProvenanceSummary | Error): PipelineDeps => {
      const detector = detectorReturning({ ateeqq: [0.1, 0.1], smogy: [0.2, 0.2] });
      const provenance = (): Promise<ProvenanceSummary> => {
        provenanceCalls();
        return summary instanceof Error ? Promise.reject(summary) : Promise.resolve(summary);
      };
      return deps({ ...detector, provenance }, { decode: fakeDecode(1024, 1536) });
    };
    const trusted: ProvenanceSummary = { state: 'trusted', aiSourceType: 'trainedAlgorithmicMedia', signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT' };

    it('trusted credentials saying "made with AI" give SIGNS, with the signer and tool', async () => {
      const result = await runCheck(chatGptFile(), withProvenance(trusted));
      expect(result.verdict).toBe('SIGNS');
      expect(result.reasons[0]).toBe(fill(STRINGS.reasons.credentialsMadeWithAi, { signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT' }));
      expect(result.metadataFindings).toEqual([
        expect.objectContaining({ kind: 'content_credentials', sentence: STRINGS.metadata.credentialsTrusted, rawValue: 'OpenAI OpCo, LLC · ChatGPT' }),
      ]);
    });

    it.each([
      ['untrusted', STRINGS.metadata.credentialsUntrusted],
      ['invalid', STRINGS.metadata.credentialsInvalid],
    ] as const)('%s credentials stay an unverified label (at most "Can\'t tell")', async (state, sentence) => {
      const result = await runCheck(chatGptFile(), withProvenance({ ...trusted, state }));
      expect(result.verdict).toBe('CANT_TELL');
      expect(result.metadataFindings.map((f) => f.sentence)).toContain(sentence);
      expect(result.metadataFindings.map((f) => f.source)).toContain('c2pa_digital_source_type');
    });

    it('a failing verifier never blocks the check', async () => {
      const result = await runCheck(chatGptFile(), withProvenance(new Error('boom')));
      expect(result.verdict).toBe('CANT_TELL');
      expect(result.errorCode).toBeNull();
    });

    it('is only asked when the file has a Content Credentials marker', async () => {
      provenanceCalls.mockClear();
      await runCheck(photo(), withProvenance(trusted));
      expect(provenanceCalls).not.toHaveBeenCalled();
      await runCheck(chatGptFile(), withProvenance(trusted));
      expect(provenanceCalls).toHaveBeenCalledTimes(1);
    });

    it('applyProvenance leaves other findings and unknown states alone', () => {
      const note = { kind: 'content_credentials', type: 'note', source: 'c2pa_marker', sentence: 's', rawValue: null } as const;
      const camera = { kind: 'camera', type: 'note', source: 'exif_camera', sentence: 'c', rawValue: 'x' } as const;
      expect(applyProvenance([note, camera], { state: 'none', aiSourceType: null, signer: null, tool: null })).toEqual([note, camera]);
      expect(applyProvenance([note], { state: 'error', aiSourceType: null, signer: null, tool: null })).toEqual([note]);
      expect(applyProvenance([note], { state: 'untrusted', aiSourceType: null, signer: null, tool: null })[0]?.rawValue).toBeNull();
    });
  });

  it.each([
    ['an unsupported file', new File([ascii('<svg onload=alert(1)>')], 'a.jpg'), 'unsupported_format'],
    ['a decompression bomb', new File([buildPng({ width: 100_000, height: 100_000 })], 'a.png'), 'dimensions_too_large'],
    ['an empty file', new File([], 'a.png'), 'empty_file'],
  ])('returns a friendly ERROR result for %s', async (_label, file, code) => {
    const detector = detectorReturning({});
    const result = await runCheck(file, deps(detector));
    expect(result.verdict).toBe('ERROR');
    expect(result.errorCode).toBe(code);
    expect(result.headline).toBe(STRINGS.verdicts.ERROR.headline);
    expect(result.subtext).toBe(STRINGS.errors[code as keyof typeof STRINGS.errors]);
    expect(result.nextSteps).toEqual(STRINGS.nextSteps);
    expect(detector.check).not.toHaveBeenCalled();
  });

  it('reports detector failures by code, never by message', async () => {
    const detector = { check: vi.fn(() => Promise.reject(new AppError('worker_crashed', { cause: new Error('/Users/x/secret.jpg') }))) };
    const result = await runCheck(photo(), deps(detector));
    expect(result.errorCode).toBe('worker_crashed');
    expect(JSON.stringify(result)).not.toContain('secret');
    const unexpected = await runCheck(photo(), deps({ check: vi.fn(() => Promise.reject(new TypeError('boom'))) }));
    expect(unexpected.errorCode).toBe('internal');
  });

  it('refuses to run without verified models', async () => {
    const result = await runCheck(photo(), deps(detectorReturning({}), { models: [] }));
    expect(result.errorCode).toBe('model_load_failed');
  });

  it('turns unusable detector output into an ERROR result', async () => {
    const result = await runCheck(photo(), deps(detectorReturning({ ateeqq: [], smogy: [] })));
    expect(result.verdict).toBe('ERROR');
    expect(result.errorCode).toBe('internal');
    expect(result.reasons).toEqual([STRINGS.reasons.noValidScores]);
  });

  it('uses the real clock and date by default', async () => {
    const d = deps(detectorReturning({ ateeqq: [0.5, 0.5], smogy: [0.5, 0.5] }));
    const result = await runCheck(photo(), { ...d, clock: undefined, now: undefined } as unknown as PipelineDeps);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(Date.parse(result.checkedAt)).not.toBeNaN();
    expect(errorResult('busy', { ...d, clock: undefined, now: undefined } as unknown as PipelineDeps, performance.now()).errorCode).toBe('busy');
  });
});
