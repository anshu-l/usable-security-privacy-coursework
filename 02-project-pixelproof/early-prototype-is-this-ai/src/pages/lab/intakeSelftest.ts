/**
 * Intake self-test (lab Diagnostics): exercises the browser-only parts of intake (real
 * createImageBitmap decoding and OffscreenCanvas downscaling) on an image drawn in the
 * browser, so no test file or model is needed.
 */
import { acceptFile, decodeAccepted, INTAKE_LIMITS } from '../../engine/intake';
import { readMetadata } from '../../engine/metadata';
import { assessQuality } from '../../engine/quality';

export interface IntakeSelftestResult {
  readonly width: number;
  readonly height: number;
  readonly outWidth: number;
  readonly outHeight: number;
  readonly ms: number;
}

export const SELFTEST_IMAGE = { width: 3000, height: 2000 } as const;

/** Draws a gradient test image and encodes it as PNG (in memory only). */
async function makeTestPng(): Promise<Blob> {
  const canvas = new OffscreenCanvas(SELFTEST_IMAGE.width, SELFTEST_IMAGE.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas');
  const gradient = ctx.createLinearGradient(0, 0, SELFTEST_IMAGE.width, SELFTEST_IMAGE.height);
  gradient.addColorStop(0, '#1a4fb8');
  gradient.addColorStop(1, '#f4a300');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, SELFTEST_IMAGE.width, SELFTEST_IMAGE.height);
  return canvas.convertToBlob({ type: 'image/png' });
}

export async function runIntakeSelftest(): Promise<IntakeSelftestResult> {
  const started = performance.now();
  const accepted = await acceptFile(await makeTestPng());
  readMetadata(accepted.bytes, accepted.format);
  assessQuality({ ...accepted.declared, bytes: accepted.bytes, format: accepted.format, hasCameraExif: false });
  const bitmap = await decodeAccepted(accepted);
  const result = {
    width: accepted.declared.width,
    height: accepted.declared.height,
    outWidth: bitmap.width,
    outHeight: bitmap.height,
    ms: Math.round(performance.now() - started),
  };
  bitmap.close();
  const longest = Math.max(result.outWidth, result.outHeight);
  if (longest !== INTAKE_LIMITS.processingMaxSide) throw new Error(`unexpected size ${String(longest)}`);
  return result;
}
