/**
 * Application errors (SPEC §10.3, control C13).
 *
 * User-facing messages are chosen from a fixed list by error CODE. They never include
 * stack traces, file contents or file names, whatever the underlying cause was.
 */
import { STRINGS } from './strings.en';

export const ERROR_CODES = [
  'unsupported_format',
  'heic',
  'too_large',
  'empty_file',
  'dimensions_too_large',
  'dimensions_missing',
  'decode_failed',
  'decode_timeout',
  'model_integrity',
  'model_load_failed',
  'worker_crashed',
  'busy',
  'no_image_in_paste',
  'one_at_a_time',
  'internal',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, options?: { cause?: unknown }) {
    // The message is the code only; any detail stays in `cause` and is never displayed.
    super(code, options);
    this.name = 'AppError';
    this.code = code;
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

/** Normalises anything thrown into an AppError; unknown failures become 'internal'. */
export function toAppError(value: unknown): AppError {
  return isAppError(value) ? value : new AppError('internal', { cause: value });
}

/** The plain-English message shown to the user for an error code. */
export function userMessage(code: ErrorCode): string {
  return STRINGS.errors[code];
}
