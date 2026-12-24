/**
 * Lets onnxruntime-web start its helper threads under Trusted Types (SPEC C1, DECISIONS D-018).
 *
 * The CSP header requires Trusted Types in workers too. onnxruntime's WebAssembly glue starts
 * each thread with `new Worker(new URL(import.meta.url))`, passing a plain URL, which the browser
 * blocks. We can't change that code, and a permissive "default" policy is forbidden. So,
 * inside the detector worker only, the global Worker constructor is wrapped: every URL is
 * passed through the named policy "ort-policy", which accepts exactly one URL, onnxruntime's
 * own runtime file on our origin, and throws for anything else.
 */

interface TrustedScriptURLPolicy {
  createScriptURL(input: string): unknown;
}
interface TrustedTypesFactory {
  createPolicy(name: string, rules: { createScriptURL: (input: string) => string }): TrustedScriptURLPolicy;
}

export const ORT_POLICY_NAME = 'ort-policy';

/** Installs the wrapper. Returns false where Trusted Types aren't supported (nothing to do). */
export function installOrtWorkerPolicy(allowedUrl: string, scope: typeof globalThis = globalThis): boolean {
  const factory = (scope as { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  if (!factory) return false;
  const policy = factory.createPolicy(ORT_POLICY_NAME, {
    createScriptURL: (input) => {
      if (input !== allowedUrl) throw new TypeError('Refused worker script URL');
      return input;
    },
  });
  const NativeWorker = scope.Worker;
  class PolicyWorker extends NativeWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      // A TrustedScriptURL is accepted by the Worker constructor in place of a string.
      super(policy.createScriptURL(String(url)) as string, options);
    }
  }
  Object.defineProperty(scope, 'Worker', { value: PolicyWorker, configurable: true, writable: true });
  return true;
}
