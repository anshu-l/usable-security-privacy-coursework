/**
 * Content Credentials (C2PA) verification inside the detector worker, with the official
 * c2pa-rs library compiled to WebAssembly (@contentauth/c2pa-wasm). DECISIONS D-045.
 *
 *  - The WebAssembly file is fetched from our own origin (/c2pa/c2pa_bg.wasm) and checked
 *    against the SHA-256 pinned in config/runtime.json before it is compiled.
 *  - The official C2PA trust lists are bundled at build time (config/c2pa/*.pem).
 *  - Verification is fully offline (settings in ../provenance.ts; the CSP also blocks any
 *    network request).
 *  - The file is parsed by memory-safe Rust code, in this worker, only when the metadata reader
 *    already found a Content Credentials marker. Any failure means "no usable credentials";
 *    it never blocks a check.
 */
import initC2pa, { WasmReader } from '@contentauth/c2pa-wasm';
import runtime from '../../../config/runtime.json';
import claimTrustList from '../../../config/c2pa/c2pa-trust-list.pem.txt?raw';
import tsaTrustList from '../../../config/c2pa/c2pa-tsa-trust-list.pem.txt?raw';
import { c2paSettings, NO_PROVENANCE, summariseManifestStore, type ProvenanceSummary } from '../provenance';
import { fetchVerified, type ExpectedFile } from './modelLoader';

const C2PA_WASM: ExpectedFile = {
  file: 'c2pa/c2pa_bg.wasm',
  sha256: runtime['@contentauth/c2pa-wasm'].files['c2pa/c2pa_bg.wasm'].sha256,
  bytes: runtime['@contentauth/c2pa-wasm'].files['c2pa/c2pa_bg.wasm'].bytes,
};

const SETTINGS = c2paSettings(`${claimTrustList}\n${tsaTrustList}`);
const MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

let ready: Promise<void> | null = null;

/** Loads and compiles the verifier once (hash-checked). */
function ensureReady(origin: string): Promise<void> {
  ready ??= fetchVerified(C2PA_WASM, origin, () => undefined).then(async (bytes) => {
    await initC2pa({ module_or_path: bytes });
  });
  // If loading failed, allow a later retry.
  ready.catch(() => {
    ready = null;
  });
  return ready;
}

/**
 * Loads the verifier ahead of time (called during "Getting the checker ready"), so that no
 * network request happens during a check and it works offline afterwards. A failure here
 * doesn't block the checker: credentials simply can't be checked.
 */
export async function preloadVerifier(origin: string): Promise<boolean> {
  try {
    await ensureReady(origin);
    return true;
  } catch {
    return false;
  }
}

export async function verifyProvenance(
  bytes: Uint8Array,
  format: keyof typeof MIME,
  origin: string,
): Promise<ProvenanceSummary> {
  await ensureReady(origin);
  let reader: WasmReader | null = null;
  try {
    reader = await WasmReader.fromBytes(MIME[format], bytes, SETTINGS);
    return summariseManifestStore(JSON.parse(reader.json()) as unknown);
  } catch (error) {
    // The library throws plain strings such as "C2pa(JumbfNotFound)".
    const message = String(error);
    if (message.includes('JumbfNotFound') || message.includes('ProvenanceMissing')) return NO_PROVENANCE;
    return { ...NO_PROVENANCE, state: 'error' };
  } finally {
    reader?.free();
  }
}
