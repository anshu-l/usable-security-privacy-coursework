/**
 * Plain-text summary for "Copy result summary" (SPEC §8.1): verdict, reasons, next steps,
 * the caveat, the date and all versions, so the result keeps its context when shared.
 * Contains no scores, image data or file name.
 */
import type { CheckResult } from '../../engine/result';
import { fill } from '../../shared/format';
import { STRINGS } from '../../shared/strings.en';

export function formatCheckedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

export function resultSummaryText(result: CheckResult): string {
  const S = STRINGS.summary;
  const lines: string[] = [fill(S.title, { headline: result.headline }), result.subtext];
  if (result.reasons.length > 0) {
    lines.push('', S.why, ...result.reasons.map((r) => `- ${r}`));
  }
  if (result.verdict !== 'ERROR') {
    lines.push('', S.nextSteps, ...result.nextSteps.map((s) => `- ${s}`));
  }
  lines.push(
    '',
    S.caveat,
    fill(S.versions, {
      date: formatCheckedDate(result.checkedAt),
      version: result.appVersion,
      thresholds: result.thresholdsVersion,
      models: result.modelsVersion,
    }),
  );
  return lines.join('\n');
}
