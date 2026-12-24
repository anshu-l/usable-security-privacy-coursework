/**
 * Content Credentials interpretation (pure parts). The fixture below has the exact shape of
 * the report c2pa-rs produced for a real ChatGPT download (signer and tool as in that file;
 * no image content).
 */
import { describe, expect, it } from 'vitest';
import claimTrustList from '../../config/c2pa/c2pa-trust-list.pem.txt?raw';
import tsaTrustList from '../../config/c2pa/c2pa-tsa-trust-list.pem.txt?raw';
import trustLists from '../../config/c2pa/trust-lists.json';
import runtime from '../../config/runtime.json';
import {
  C2PA_ALLOWED_EKUS,
  c2paSettings,
  isVerifiedAiClaim,
  summariseManifestStore,
} from '../../src/engine/provenance';
import { sha256HexOfText } from '../../src/shared/hashing';
import { XSS_PAYLOADS } from '../helpers/payloads';

function chatGptReport(state = 'Trusted', overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const label = 'urn:c2pa:b12a27ee-2b4a-4eb4-bfd2-0eef7b34a99e';
  return {
    active_manifest: label,
    manifests: {
      [label]: {
        claim_generator_info: [{ name: 'OpenAI Media Service API', specVersion: '2.2.0' }],
        title: 'image.png',
        assertions: [
          {
            label: 'c2pa.actions.v2',
            data: {
              actions: [
                {
                  action: 'c2pa.created',
                  softwareAgent: { name: 'ChatGPT', version: 'gpt-image' },
                  digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
                },
                { action: 'c2pa.converted' },
                { action: 'c2pa.watermarked.unbound' },
              ],
            },
          },
        ],
        signature_info: { alg: 'Es256', issuer: 'OpenAI OpCo, LLC', common_name: 'OpenAI Media Service' },
        ...overrides,
      },
    },
    validation_state: state,
  };
}

describe('summariseManifestStore', () => {
  it('reads a trusted ChatGPT manifest as a checked AI claim', () => {
    const summary = summariseManifestStore(chatGptReport());
    expect(summary).toEqual({ state: 'trusted', aiSourceType: 'trainedAlgorithmicMedia', signer: 'OpenAI OpCo, LLC', tool: 'ChatGPT' });
    expect(isVerifiedAiClaim(summary)).toBe(true);
  });

  it.each([
    ['Valid', 'untrusted'],
    ['Invalid', 'invalid'],
    ['Weird', 'error'],
  ])('maps validation state %s to %s, which is never a checked claim', (state, expected) => {
    const summary = summariseManifestStore(chatGptReport(state));
    expect(summary.state).toBe(expected);
    expect(summary.aiSourceType).toBe('trainedAlgorithmicMedia');
    expect(isVerifiedAiClaim(summary)).toBe(false);
  });

  it('treats a report without a validation state as an error', () => {
    const report = chatGptReport();
    delete report['validation_state'];
    expect(summariseManifestStore(report).state).toBe('error');
  });

  it('recognises AI edits and parameters-style source types', () => {
    const edited = chatGptReport('Trusted', {
      assertions: [{ label: 'c2pa.actions', data: { actions: [{ action: 'c2pa.edited', parameters: { digitalSourceType: 'compositeWithTrainedAlgorithmicMedia' }, softwareAgent: 'Adobe Firefly' }] } }],
    });
    expect(summariseManifestStore(edited)).toMatchObject({ aiSourceType: 'compositeWithTrainedAlgorithmicMedia', tool: 'Adobe Firefly' });
  });

  it('does not treat camera captures or other types as AI', () => {
    const camera = chatGptReport('Trusted', {
      assertions: [{ label: 'c2pa.actions.v2', data: { actions: [{ action: 'c2pa.created', digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture' }] } }],
    });
    const summary = summariseManifestStore(camera);
    expect(summary.aiSourceType).toBeNull();
    expect(summary.tool).toBe('OpenAI Media Service API'); // falls back to the claim generator
    expect(isVerifiedAiClaim(summary)).toBe(false);
  });

  it('falls back to the certificate common name and legacy claim_generator', () => {
    const summary = summariseManifestStore(
      chatGptReport('Trusted', { signature_info: { common_name: 'Some CN' }, claim_generator_info: undefined, claim_generator: 'Gen/1.0', assertions: [] }),
    );
    expect(summary).toMatchObject({ signer: 'Some CN', tool: 'Gen/1.0', aiSourceType: null });
  });

  it.each([
    ['null', null],
    ['an array', []],
    ['no manifests', { validation_state: 'Trusted' }],
    ['an active label that does not exist', { validation_state: 'Trusted', active_manifest: 'x', manifests: {} }],
    ['garbage assertions', chatGptReport('Trusted', { assertions: [null, 5, { label: 7 }, { label: 'c2pa.actions', data: { actions: 'x' } }, { label: 'c2pa.actions', data: { actions: [null, 'x'] } }], signature_info: 'x' })],
  ])('survives %s', (_label, report) => {
    const summary = summariseManifestStore(report);
    expect(isVerifiedAiClaim(summary)).toBe(false);
  });

  it.each(XSS_PAYLOADS.map((p) => [p]))('cleans hostile text %j from signer and tool', (payload) => {
    const summary = summariseManifestStore(
      chatGptReport('Trusted', {
        signature_info: { issuer: payload + 'x'.repeat(500) },
        assertions: [{ label: 'c2pa.actions', data: { actions: [{ digitalSourceType: 'trainedAlgorithmicMedia', softwareAgent: { name: payload } }] } }],
      }),
    );
    expect((summary.signer ?? '').length).toBeLessThanOrEqual(100);
    expect(summary.signer).not.toMatch(/[\u0000-\u001f]/);
    expect((summary.tool ?? '').length).toBeLessThanOrEqual(100);
  });
});

describe('verifier settings', () => {
  it('are fully offline and use the bundled trust lists', () => {
    const settings = JSON.parse(c2paSettings('PEM')) as {
      verify: Record<string, boolean>;
      trust: { trust_anchors: string; trust_config: string };
    };
    expect(settings.verify).toEqual({ verify_trust: true, verify_after_reading: true, remote_manifest_fetch: false, ocsp_fetch: false });
    expect(settings.trust.trust_anchors).toBe('PEM');
    expect(settings.trust.trust_config.split('\n')).toEqual([...C2PA_ALLOWED_EKUS]);
    expect(C2PA_ALLOWED_EKUS).toContain('1.3.6.1.4.1.62558.2.1'); // c2pa-kp-claimSigning
  });
});

describe('bundled trust lists and pinned runtime', () => {
  it('match the fingerprints recorded in config/c2pa/trust-lists.json', async () => {
    const files = trustLists.files;
    expect(await sha256HexOfText(claimTrustList)).toBe(files['c2pa-trust-list.pem.txt'].sha256);
    expect(await sha256HexOfText(tsaTrustList)).toBe(files['c2pa-tsa-trust-list.pem.txt'].sha256);
    expect(claimTrustList.match(/BEGIN CERTIFICATE/g)).toHaveLength(files['c2pa-trust-list.pem.txt'].certificates);
    expect(tsaTrustList.match(/BEGIN CERTIFICATE/g)).toHaveLength(files['c2pa-tsa-trust-list.pem.txt'].certificates);
    expect(trustLists.source).toBe('https://github.com/c2pa-org/conformance-public/tree/main/trust-list');
  });

  it('pins every runtime file with a well-formed hash', () => {
    const wasm = runtime['@contentauth/c2pa-wasm'].files['c2pa/c2pa_bg.wasm'];
    expect(wasm.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(wasm.bytes).toBeGreaterThan(1_000_000);
    expect(runtime['onnxruntime-web'].files['ort/ort-wasm-simd-threaded.wasm'].sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
