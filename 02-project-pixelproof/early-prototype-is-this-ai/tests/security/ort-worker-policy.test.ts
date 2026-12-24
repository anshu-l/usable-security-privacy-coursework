/**
 * C1: inside the detector worker, onnxruntime may start threads only from its own runtime file.
 */
import { describe, expect, it } from 'vitest';
import { installOrtWorkerPolicy, ORT_POLICY_NAME } from '../../src/engine/worker/ortWorkerPolicy';

const ALLOWED = 'http://127.0.0.1:4173/ort/ort-wasm-simd-threaded.mjs';

function fakeScope(withTrustedTypes: boolean): {
  scope: typeof globalThis;
  created: { url: unknown; options: unknown }[];
  policies: string[];
} {
  const created: { url: unknown; options: unknown }[] = [];
  const policies: string[] = [];
  class FakeWorker {
    constructor(url: unknown, options?: unknown) {
      created.push({ url, options });
    }
    terminate(): void {
      /* nothing to stop */
    }
  }
  const scope: Record<string, unknown> = { Worker: FakeWorker };
  if (withTrustedTypes) {
    scope['trustedTypes'] = {
      createPolicy: (name: string, rules: { createScriptURL: (input: string) => string }) => {
        policies.push(name);
        return { createScriptURL: (input: string) => ({ trusted: rules.createScriptURL(input) }) };
      },
    };
  }
  return { scope: scope as unknown as typeof globalThis, created, policies };
}

describe('installOrtWorkerPolicy', () => {
  it('lets onnxruntime start threads from its own runtime file only', () => {
    const { scope, created, policies } = fakeScope(true);
    expect(installOrtWorkerPolicy(ALLOWED, scope)).toBe(true);
    expect(policies).toEqual([ORT_POLICY_NAME]);
    const PolicyWorker = scope.Worker;
    new PolicyWorker(new URL(ALLOWED), { type: 'module', name: 'em-pthread' });
    expect(created).toEqual([{ url: { trusted: ALLOWED }, options: { type: 'module', name: 'em-pthread' } }]);
  });

  it.each([
    'http://127.0.0.1:4173/ort/other.mjs',
    'https://evil.example/ort/ort-wasm-simd-threaded.mjs',
    'blob:http://127.0.0.1:4173/abc',
    'data:text/javascript,postMessage(1)',
    `${ALLOWED}?x=1`,
  ])('refuses %s', (url) => {
    const { scope, created } = fakeScope(true);
    installOrtWorkerPolicy(ALLOWED, scope);
    const PolicyWorker = scope.Worker;
    expect(() => new PolicyWorker(url)).toThrow(TypeError);
    expect(created).toHaveLength(0);
  });

  it('does nothing where Trusted Types are not supported', () => {
    const { scope } = fakeScope(false);
    const original = scope.Worker;
    expect(installOrtWorkerPolicy(ALLOWED, scope)).toBe(false);
    expect(scope.Worker).toBe(original);
  });
});
