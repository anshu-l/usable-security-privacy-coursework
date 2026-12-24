/**
 * Strict validation helpers for untrusted or security-relevant data (config files, worker
 * messages, study packs). Unknown fields are rejected, not ignored, so nothing unexpected can
 * ride along (SPEC C5, C6, C8).
 */

export class ValidationError extends Error {
  readonly path: string;

  constructor(path: string, problem: string) {
    super(`${path}: ${problem}`);
    this.name = 'ValidationError';
    this.path = path;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * A plain object whose keys are all in `allowed`, and which has every key in `required`
 * (default: all allowed keys are required).
 */
export function asRecord(
  value: unknown,
  path: string,
  allowed: readonly string[],
  required: readonly string[] = allowed,
): Record<string, unknown> {
  if (!isPlainObject(value)) throw new ValidationError(path, 'must be an object');
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new ValidationError(`${path}.${key}`, 'unknown field');
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) throw new ValidationError(`${path}.${key}`, 'is missing');
  }
  return value;
}

export function asString(
  value: unknown,
  path: string,
  options: { pattern?: RegExp; maxLength?: number; minLength?: number } = {},
): string {
  const { pattern, maxLength = 1000, minLength = 0 } = options;
  if (typeof value !== 'string') throw new ValidationError(path, 'must be text');
  if (value.length < minLength || value.length > maxLength) {
    throw new ValidationError(path, `length must be ${String(minLength)}–${String(maxLength)}`);
  }
  if (pattern && !pattern.test(value)) throw new ValidationError(path, 'has an invalid format');
  return value;
}

export function asNumber(
  value: unknown,
  path: string,
  options: { min?: number; max?: number; integer?: boolean } = {},
): number {
  const { min = -Infinity, max = Infinity, integer = false } = options;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(path, 'must be a finite number');
  }
  if (integer && !Number.isInteger(value)) throw new ValidationError(path, 'must be a whole number');
  if (value < min || value > max) {
    throw new ValidationError(path, `must be between ${String(min)} and ${String(max)}`);
  }
  return value;
}

export function asBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') throw new ValidationError(path, 'must be true or false');
  return value;
}

export function asArray(
  value: unknown,
  path: string,
  options: { minLength?: number; maxLength: number },
): readonly unknown[] {
  if (!Array.isArray(value)) throw new ValidationError(path, 'must be a list');
  const { minLength = 0, maxLength } = options;
  if (value.length < minLength || value.length > maxLength) {
    throw new ValidationError(path, `must have ${String(minLength)}–${String(maxLength)} items`);
  }
  return value;
}

export function asEnum<T extends string>(value: unknown, path: string, options: readonly T[]): T {
  if (typeof value !== 'string' || !(options as readonly string[]).includes(value)) {
    throw new ValidationError(path, `must be one of: ${options.join(', ')}`);
  }
  return value as T;
}

/** Validates a fixed-length list of numbers, e.g. RGB mean/std. */
export function asNumberTuple3(
  value: unknown,
  path: string,
  options: { min?: number; max?: number } = {},
): [number, number, number] {
  const list = asArray(value, path, { minLength: 3, maxLength: 3 });
  return [
    asNumber(list[0], `${path}[0]`, options),
    asNumber(list[1], `${path}[1]`, options),
    asNumber(list[2], `${path}[2]`, options),
  ];
}
