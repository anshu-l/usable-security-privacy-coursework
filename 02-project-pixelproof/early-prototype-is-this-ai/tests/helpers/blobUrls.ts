import { vi } from 'vitest';

/**
 * jsdom does not implement URL.createObjectURL/revokeObjectURL. Installs deterministic fakes
 * that return blob: URLs on the current origin, as a real browser would.
 */
export function installFakeObjectUrls(): { revoke: ReturnType<typeof vi.fn> } {
  let counter = 0;
  const create = vi.fn(() => `blob:${window.location.origin}/fake-${String(++counter)}`);
  const revoke = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { value: create, configurable: true, writable: true });
  Object.defineProperty(URL, 'revokeObjectURL', { value: revoke, configurable: true, writable: true });
  return { revoke };
}
