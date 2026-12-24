/**
 * The decision logic (SPEC §7.5). A pure function: same input, same output; no I/O.
 *
 *  1. Keep only models with valid scores (every view finite and within 0–1). None → ERROR.
 *  2. mean = average per-model score; modelSpread = max − min of per-model scores;
 *     maxView = largest per-model view spread.
 *  3. Reduced image quality widens the "can't tell" zone by the configured margin.
 *  4. Detector verdict, in this order:
 *       modelSpread > maxModelSpread → CANT_TELL (the checks disagree)
 *       maxView > maxViewSpread      → CANT_TELL (unstable when slightly altered)
 *       mean ≥ ai                    → SIGNS
 *       mean ≤ real                  → NO_SIGNS
 *       otherwise                    → CANT_TELL
 *  5. Unverified metadata can never create SIGNS or NO_SIGNS. An unverified AI claim only
 *     turns NO_SIGNS into CANT_TELL, or adds a reason.
 *     The ONE exception (SPEC §7.5 step 5): Content Credentials whose signature chains to the
 *     official C2PA trust list, whose image hash still matches, and which say "made/edited
 *     with AI" (`checkedCredentials`) set SIGNS on their own. The pipeline only passes them
 *     when the verifier reported state "trusted" (provenance.isVerifiedAiClaim).
 *  6. Camera EXIF is not an input at all, so it can't push towards NO_SIGNS.
 *  7. Next steps are always the same three.
 */
import type { Thresholds } from './config';
import { fill } from '../shared/format';
import { STRINGS } from '../shared/strings.en';
import type { Verdict } from '../shared/types';

export interface ModelInput {
  readonly id: string;
  readonly name: string;
  /** P(AI) per view, as reported by the worker. */
  readonly viewScores: readonly number[];
}

export interface CombineInput {
  readonly models: readonly ModelInput[];
  /** True if metadata contains an UNVERIFIED label saying the image was made by AI. */
  readonly hasUnverifiedAiClaim: boolean;
  /**
   * Content Credentials CHECKED against the official trust list (valid signature, unchanged
   * image) that say the image was made or edited with AI; null otherwise.
   */
  readonly checkedCredentials: {
    readonly signer: string | null;
    readonly tool: string | null;
    readonly edited: boolean;
  } | null;
  readonly reliability: 'normal' | 'reduced';
  /** Plain-English reasons for each quality flag (shown when reliability is reduced). */
  readonly qualityReasons: readonly string[];
  readonly thresholds: Thresholds;
}

export interface ModelResult {
  readonly id: string;
  readonly name: string;
  /** Mean of the view scores. */
  readonly score: number;
  readonly viewScores: readonly number[];
  readonly viewSpread: number;
}

export interface ThresholdsUsed {
  readonly ai: number;
  readonly real: number;
  readonly maxModelSpread: number;
  readonly maxViewSpread: number;
}

export interface CombineOutput {
  readonly verdict: Verdict;
  readonly reasons: readonly string[];
  readonly nextSteps: readonly string[];
  readonly models: readonly ModelResult[];
  readonly mean: number | null;
  readonly modelSpread: number | null;
  readonly maxViewSpread: number | null;
  readonly thresholdsUsed: ThresholdsUsed;
}

const R = STRINGS.reasons;

function isValidScore(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function spread(values: readonly number[]): number {
  return Math.max(...values) - Math.min(...values);
}

/** Removes floating-point noise (0.7 + 0.1 = 0.7999999999999999) so boundaries are exact. */
function tidy(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function average(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function combine(input: CombineInput): CombineOutput {
  const { thresholds } = input;
  const margin = input.reliability === 'reduced' ? thresholds.reducedReliabilityMargin : 0;
  const thresholdsUsed: ThresholdsUsed = {
    ai: Math.min(1, tidy(thresholds.ai + margin)),
    real: Math.max(0, tidy(thresholds.real - margin)),
    maxModelSpread: thresholds.maxModelSpread,
    maxViewSpread: thresholds.maxViewSpread,
  };
  const nextSteps = [...STRINGS.nextSteps];

  // 1. Valid models only.
  const models: ModelResult[] = input.models
    .filter((m) => m.viewScores.length > 0 && m.viewScores.every(isValidScore))
    .map((m) => ({
      id: m.id,
      name: m.name,
      score: average(m.viewScores),
      viewScores: [...m.viewScores],
      viewSpread: spread(m.viewScores),
    }));

  const credentials = input.checkedCredentials;
  const credentialsReason =
    credentials === null
      ? null
      : fill(credentials.edited ? R.credentialsEditedWithAi : R.credentialsMadeWithAi, {
          signer: credentials.signer ?? R.unknownSigner,
          tool: credentials.tool ?? R.unknownTool,
        });

  if (models.length === 0) {
    return {
      verdict: credentialsReason === null ? 'ERROR' : 'SIGNS',
      reasons: credentialsReason === null ? [R.noValidScores] : [credentialsReason, R.credentialsOnly],
      nextSteps,
      models,
      mean: null,
      modelSpread: null,
      maxViewSpread: null,
      thresholdsUsed,
    };
  }

  // 2. Summary numbers.
  const scores = models.map((m) => m.score);
  const mean = average(scores);
  const modelSpread = spread(scores);
  const maxViewSpread = Math.max(...models.map((m) => m.viewSpread));

  // 4. Detector verdict.
  let verdict: Verdict;
  const reasons: string[] = [];
  if (modelSpread > thresholdsUsed.maxModelSpread) {
    verdict = 'CANT_TELL';
    reasons.push(R.modelsDisagree);
  } else if (maxViewSpread > thresholdsUsed.maxViewSpread) {
    verdict = 'CANT_TELL';
    reasons.push(R.unstable);
  } else if (mean >= thresholdsUsed.ai) {
    verdict = 'SIGNS';
    reasons.push(R.detectorsSigns);
  } else if (mean <= thresholdsUsed.real) {
    verdict = 'NO_SIGNS';
    reasons.push(R.detectorsNoSigns);
  } else {
    verdict = 'CANT_TELL';
    reasons.push(R.noClearSigns);
  }

  // 5a. Checked Content Credentials decide on their own.
  if (credentialsReason !== null) {
    const agrees = verdict === 'SIGNS';
    return {
      verdict: 'SIGNS',
      reasons: [credentialsReason, ...(agrees ? reasons : [R.credentialsOnly])],
      nextSteps,
      models,
      mean,
      modelSpread,
      maxViewSpread,
      thresholdsUsed,
    };
  }

  // 5b. Unverified metadata: can only move towards CANT_TELL or add a reason.
  if (input.hasUnverifiedAiClaim) {
    if (verdict === 'NO_SIGNS') {
      verdict = 'CANT_TELL';
      reasons.splice(0, reasons.length, R.claimContradicted);
    } else if (verdict === 'SIGNS') {
      reasons.push(R.claimAlsoPresent);
    } else {
      reasons.push(R.claimUnconfirmed);
    }
  }

  // 3. (explained) Reduced reliability widened the thresholds; say so and why.
  if (input.reliability === 'reduced') {
    reasons.push(...input.qualityReasons, R.reducedReliability);
  }

  return { verdict, reasons, nextSteps, models, mean, modelSpread, maxViewSpread, thresholdsUsed };
}
