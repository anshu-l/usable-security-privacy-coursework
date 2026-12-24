/**
 * The result of one check (SPEC §7.5, schemaVersion 1).
 *
 * Contains NO image data, NO thumbnail and NO file name: only the verdict, plain-English
 * explanations, scores and the versions needed to interpret them later. It is never written
 * to storage by the Check page (SPEC P2).
 */
import type { ErrorCode } from '../shared/errors';
import type { Verdict } from '../shared/types';
import type { ModelResult, ThresholdsUsed } from './combine';
import type { MetadataFinding } from './metadata';
import type { QualityFlag } from './quality';

export const RESULT_SCHEMA_VERSION = 1;

export interface CheckResult {
  readonly schemaVersion: typeof RESULT_SCHEMA_VERSION;
  readonly verdict: Verdict;
  readonly headline: string;
  readonly subtext: string;
  readonly reasons: readonly string[];
  readonly nextSteps: readonly string[];
  readonly metadataFindings: readonly MetadataFinding[];
  readonly quality: {
    readonly flags: readonly { readonly flag: QualityFlag; readonly reason: string }[];
    readonly reliability: 'normal' | 'reduced';
    readonly jpegQuality: number | null;
  };
  readonly models: readonly ModelResult[];
  /** Content Credentials that were checked (trusted signer, unchanged image) and say AI; else null. */
  readonly checkedCredentials: { readonly signer: string | null; readonly tool: string | null; readonly edited: boolean } | null;
  readonly mean: number | null;
  readonly modelSpread: number | null;
  readonly maxViewSpread: number | null;
  readonly thresholdsVersion: string;
  readonly thresholdsUsed: ThresholdsUsed;
  readonly appVersion: string;
  readonly modelsVersion: string;
  /** ISO 8601 time the check finished. */
  readonly checkedAt: string;
  readonly durationMs: number;
  /** Why the check couldn't run (verdict ERROR), or null. */
  readonly errorCode: ErrorCode | null;
}
