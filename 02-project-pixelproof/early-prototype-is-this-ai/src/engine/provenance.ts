/**
 * Content Credentials (C2PA) verification: settings and interpretation (SPEC §7.5 step 5,
 * stretch goal pulled forward: DECISIONS D-042, D-045).
 *
 * The actual verification runs in the detector worker with the official c2pa-rs library
 * (@contentauth/c2pa-wasm). This module holds the pure parts, so they are unit-tested:
 *   - the verifier settings (fully offline; official trust list bundled at build time),
 *   - turning the verifier's JSON report into a small, validated summary.
 *
 * Only state "trusted" + an AI digital source type in the ACTIVE manifest counts as a
 * VERIFIED AI claim, which may set "Signs of AI found" on its own. Everything else (not on
 * the trust list, image changed after signing, no credentials, errors) is treated like any
 * unverified metadata.
 */
import { cleanRawValue } from './formats/bytes';

export type ProvenanceState = 'trusted' | 'untrusted' | 'invalid' | 'none' | 'error';
export type AiSourceType = 'trainedAlgorithmicMedia' | 'compositeWithTrainedAlgorithmicMedia';

export interface ProvenanceSummary {
  readonly state: ProvenanceState;
  /** AI digital source type declared in the active manifest's actions, or null. */
  readonly aiSourceType: AiSourceType | null;
  /** Organisation (or name) in the signing certificate, cleaned, or null. */
  readonly signer: string | null;
  /** The tool that made the image (software agent / claim generator), cleaned, or null. */
  readonly tool: string | null;
}

export const NO_PROVENANCE: ProvenanceSummary = { state: 'none', aiSourceType: null, signer: null, tool: null };

/**
 * Allowed purposes (EKUs) for signing certificates: the standard C2PA trust configuration
 * (email protection, document signing, time stamping, OCSP signing, Microsoft C2PA signing,
 * c2pa-kp-claimSigning).
 */
export const C2PA_ALLOWED_EKUS = [
  '1.3.6.1.5.5.7.3.4',
  '1.3.6.1.5.5.7.3.36',
  '1.3.6.1.5.5.7.3.8',
  '1.3.6.1.5.5.7.3.9',
  '1.3.6.1.4.1.311.76.59.1.9',
  '1.3.6.1.4.1.62558.2.1',
] as const;

/**
 * Verifier settings (c2pa-rs JSON). Verification is fully offline: no remote manifests, no
 * online revocation checks (a stapled OCSP response in the file is still used). Our CSP would
 * block any such request anyway (connect-src 'self').
 */
export function c2paSettings(trustAnchorsPem: string): string {
  return JSON.stringify({
    verify: {
      verify_trust: true,
      verify_after_reading: true,
      remote_manifest_fetch: false,
      ocsp_fetch: false,
    },
    trust: {
      trust_anchors: trustAnchorsPem,
      trust_config: C2PA_ALLOWED_EKUS.join('\n'),
    },
  });
}

const AI_TYPES: ReadonlySet<string> = new Set<AiSourceType>(['trainedAlgorithmicMedia', 'compositeWithTrainedAlgorithmicMedia']);
const MAX_ACTIONS = 200;
const MAX_ASSERTIONS = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = cleanRawValue(value).slice(0, 100);
  return cleaned.length > 0 ? cleaned : null;
}

function aiTypeOf(uri: unknown): AiSourceType | null {
  if (typeof uri !== 'string') return null;
  const code = uri.trim().split('/').pop() ?? '';
  return AI_TYPES.has(code) ? (code as AiSourceType) : null;
}

/**
 * Summarises the verifier's JSON report (`reader.json()`, parsed). Defensive: the report
 * describes a hostile file, so every field is checked and anything unexpected is ignored.
 */
export function summariseManifestStore(store: unknown): ProvenanceSummary {
  if (!isRecord(store)) return { ...NO_PROVENANCE, state: 'error' };
  const stateRaw = store['validation_state'];
  const state: ProvenanceState =
    stateRaw === 'Trusted' ? 'trusted' : stateRaw === 'Valid' ? 'untrusted' : stateRaw === 'Invalid' ? 'invalid' : 'error';

  const manifests = store['manifests'];
  const activeLabel = store['active_manifest'];
  const active = isRecord(manifests) && typeof activeLabel === 'string' ? manifests[activeLabel] : undefined;
  if (!isRecord(active)) return { state, aiSourceType: null, signer: null, tool: null };

  let aiSourceType: AiSourceType | null = null;
  let tool: string | null = null;
  const assertions = Array.isArray(active['assertions']) ? active['assertions'].slice(0, MAX_ASSERTIONS) : [];
  for (const assertion of assertions) {
    if (!isRecord(assertion) || typeof assertion['label'] !== 'string' || !assertion['label'].startsWith('c2pa.actions')) continue;
    const data = assertion['data'];
    const actions = isRecord(data) && Array.isArray(data['actions']) ? data['actions'].slice(0, MAX_ACTIONS) : [];
    for (const action of actions) {
      if (!isRecord(action)) continue;
      const parameters = isRecord(action['parameters']) ? action['parameters'] : {};
      const type = aiTypeOf(action['digitalSourceType']) ?? aiTypeOf(parameters['digitalSourceType']);
      if (type && !aiSourceType) {
        aiSourceType = type;
        const agent = action['softwareAgent'];
        tool = isRecord(agent) ? text(agent['name']) : text(agent);
      }
    }
  }

  const signature = active['signature_info'];
  const signer = isRecord(signature) ? (text(signature['issuer']) ?? text(signature['common_name'])) : null;
  if (tool === null) {
    const generators = active['claim_generator_info'];
    const first: unknown = Array.isArray(generators) ? generators[0] : undefined;
    tool = isRecord(first) ? text(first['name']) : text(active['claim_generator']);
  }
  return { state, aiSourceType, signer, tool };
}

/** A VERIFIED AI claim: trusted signature and an AI source type in the active manifest. */
export function isVerifiedAiClaim(summary: ProvenanceSummary): boolean {
  return summary.state === 'trusted' && summary.aiSourceType !== null;
}
