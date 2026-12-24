/**
 * Shared domain types. The full Result schema (SPEC §7.5) is added in M3.
 */

export const VERDICTS = ['SIGNS', 'CANT_TELL', 'NO_SIGNS', 'ERROR'] as const;
export type Verdict = (typeof VERDICTS)[number];
