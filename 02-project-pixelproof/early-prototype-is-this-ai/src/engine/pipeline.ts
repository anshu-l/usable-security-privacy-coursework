/**
 * Runs one complete check (SPEC §5.1, §7): file → intake → metadata + quality → decode →
 * detector worker → combine → Result.
 *
 * - Never throws: every failure becomes a Result with verdict ERROR and a friendly reason
 *   chosen by error code (no file names, no stack traces; SPEC C13).
 * - The file's bytes live only in local variables of this function and are dropped when it
 *   returns. The decoded bitmap is transferred to the worker, which closes it.
 */
import { AppError, toAppError, userMessage, type ErrorCode } from '../shared/errors';
import { STRINGS } from '../shared/strings.en';
import type { Verdict } from '../shared/types';
import { combine } from './combine';
import type { AppConfig, Thresholds } from './config';
import type { ScoresResult } from './detectorClient';
import { acceptFile, decodeAccepted, defaultDecodeDeps, type DecodeDeps } from './intake';
import { readMetadata, type MetadataFinding } from './metadata';
import { isVerifiedAiClaim, NO_PROVENANCE, type ProvenanceSummary } from './provenance';
import { assessQuality } from './quality';
import { RESULT_SCHEMA_VERSION, type CheckResult } from './result';

export interface PipelineDeps {
  /** The detector worker client. `provenance` is optional (without it, credentials aren't checked). */
  readonly detector: {
    check(image: ImageBitmap, options: { modelIds: readonly string[]; views: 1 | 2 }): Promise<ScoresResult>;
    provenance?(bytes: Uint8Array, format: 'jpeg' | 'png' | 'webp'): Promise<ProvenanceSummary>;
  };
  /** Models that loaded and passed their hash check, in config order. */
  readonly models: readonly { readonly id: string; readonly name: string }[];
  readonly thresholds: Thresholds;
  readonly app: AppConfig;
  readonly modelsVersion: string;
  readonly decode?: DecodeDeps;
  readonly clock?: () => number;
  readonly now?: () => Date;
}

function headlineFor(verdict: Verdict): { headline: string; subtext: string } {
  return STRINGS.verdicts[verdict];
}

function baseFields(deps: PipelineDeps, started: number): Pick<
  CheckResult,
  'schemaVersion' | 'thresholdsVersion' | 'appVersion' | 'modelsVersion' | 'checkedAt' | 'durationMs'
> {
  const clock = deps.clock ?? (() => performance.now());
  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    thresholdsVersion: deps.thresholds.version,
    appVersion: deps.app.appVersion,
    modelsVersion: deps.modelsVersion,
    checkedAt: (deps.now ?? (() => new Date()))().toISOString(),
    durationMs: Math.max(0, Math.round(clock() - started)),
  };
}

/** A Result for a check that couldn't run. The subtext is the friendly message for `code`. */
export function errorResult(code: ErrorCode, deps: PipelineDeps, started: number): CheckResult {
  const { thresholds } = deps;
  return {
    ...baseFields(deps, started),
    verdict: 'ERROR',
    headline: STRINGS.verdicts.ERROR.headline,
    subtext: userMessage(code),
    reasons: [],
    nextSteps: [...STRINGS.nextSteps],
    metadataFindings: [],
    quality: { flags: [], reliability: 'normal', jpegQuality: null },
    models: [],
    checkedCredentials: null,
    mean: null,
    modelSpread: null,
    maxViewSpread: null,
    thresholdsUsed: {
      ai: thresholds.ai,
      real: thresholds.real,
      maxModelSpread: thresholds.maxModelSpread,
      maxViewSpread: thresholds.maxViewSpread,
    },
    errorCode: code,
  };
}

/**
 * Updates the Content Credentials finding with what verification found, and drops the
 * "unverified label" finding when the credentials were fully checked (it would be misleading).
 */
export function applyProvenance(findings: readonly MetadataFinding[], summary: ProvenanceSummary): MetadataFinding[] {
  const M = STRINGS.metadata;
  const verified = isVerifiedAiClaim(summary);
  return findings
    .filter((f) => !(verified && f.source === 'c2pa_digital_source_type'))
    .map((f) => {
      if (f.kind !== 'content_credentials') return f;
      const detail = [summary.signer, summary.tool].filter((v): v is string => v !== null).join(' · ');
      const rawValue = detail.length > 0 ? detail : null;
      switch (summary.state) {
        case 'trusted':
          return { ...f, sentence: M.credentialsTrusted, rawValue };
        case 'untrusted':
          return { ...f, sentence: M.credentialsUntrusted, rawValue };
        case 'invalid':
          return { ...f, sentence: M.credentialsInvalid, rawValue };
        case 'none':
        case 'error':
          return f;
      }
    });
}

export async function runCheck(file: Blob, deps: PipelineDeps): Promise<CheckResult> {
  const clock = deps.clock ?? (() => performance.now());
  const started = clock();
  try {
    if (deps.models.length === 0) throw new AppError('model_load_failed');

    // Steps 1–3 of intake: size, type, declared dimensions (no decoding yet).
    const accepted = await acceptFile(file);
    const metadata = readMetadata(accepted.bytes, accepted.format);
    const quality = assessQuality({
      bytes: accepted.bytes,
      format: accepted.format,
      width: accepted.declared.width,
      height: accepted.declared.height,
      hasCameraExif: metadata.hasCameraExif,
    });

    // Content Credentials: only if the metadata reader found a marker. Never blocks the check.
    let provenance: ProvenanceSummary = NO_PROVENANCE;
    if (metadata.hasContentCredentials && deps.detector.provenance) {
      provenance = await deps.detector.provenance(accepted.bytes, accepted.format).catch(
        (): ProvenanceSummary => ({ ...NO_PROVENANCE, state: 'error' }),
      );
    }

    // Step 4: decode (with timeout) and downscale, then score in the worker.
    const bitmap = await decodeAccepted(accepted, deps.decode ?? defaultDecodeDeps());
    const modelIds = deps.models.map((m) => m.id);
    const scores = await deps.detector.check(bitmap, { modelIds, views: deps.app.features.views });

    const names = new Map(deps.models.map((m) => [m.id, m.name]));
    const checkedCredentials = isVerifiedAiClaim(provenance)
      ? { signer: provenance.signer, tool: provenance.tool, edited: provenance.aiSourceType === 'compositeWithTrainedAlgorithmicMedia' }
      : null;
    const combined = combine({
      models: scores.scores.map((s) => ({
        id: s.modelId,
        name: names.get(s.modelId) ?? s.modelId,
        viewScores: s.views.map((v) => v.pAi),
      })),
      hasUnverifiedAiClaim: metadata.hasAiClaim,
      checkedCredentials,
      reliability: quality.reliability,
      qualityReasons: quality.flags.map((f) => f.reason),
      thresholds: deps.thresholds,
    });

    const { headline, subtext } = headlineFor(combined.verdict);
    return {
      ...baseFields(deps, started),
      verdict: combined.verdict,
      headline,
      subtext: combined.verdict === 'ERROR' ? userMessage('internal') : subtext,
      reasons: combined.reasons,
      nextSteps: combined.nextSteps,
      metadataFindings: applyProvenance(metadata.findings, provenance),
      quality: { flags: quality.flags, reliability: quality.reliability, jpegQuality: quality.jpegQuality },
      models: combined.models,
      checkedCredentials,
      mean: combined.mean,
      modelSpread: combined.modelSpread,
      maxViewSpread: combined.maxViewSpread,
      thresholdsUsed: combined.thresholdsUsed,
      errorCode: combined.verdict === 'ERROR' ? 'internal' : null,
    };
  } catch (error) {
    return errorResult(toAppError(error).code, deps, started);
  }
}
