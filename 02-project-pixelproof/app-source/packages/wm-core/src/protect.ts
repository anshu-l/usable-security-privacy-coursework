// protect(): embed → encode → verify on the exact bytes and on a simulated
// WhatsApp pass, escalating the strength rung (PRD 8, steps 1–10).

import type { Codec, ProtectOptions, ProtectResult, RgbaImage } from './api';
import {
  DEFAULT_MAX_LONG_EDGE, DEFAULT_MAX_ROUNDS, DEFAULT_MIN_PSNR_DB, DEFAULT_OUTPUT_QUALITY, DEFAULT_SCHEME,
  DEFAULT_WHATSAPP_SIM, MIN_SHORT_EDGE, PROTECT_RUNGS_A, PROTECT_RUNGS_B, VERIFY_MAX_BER,
} from './constants';
import { flattenAlpha, psnr } from './image';
import { isValidPhotoId } from './payload';
import { detect, embed } from './watermark';

/** Lets the JS thread paint the progress UI between heavy stages. */
const yieldToUi = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export async function protect(img: RgbaImage, photoId: string, codec: Codec, opts: ProtectOptions = {}): Promise<ProtectResult> {
  const scheme = opts.scheme ?? DEFAULT_SCHEME;
  const quality = opts.outputQuality ?? DEFAULT_OUTPUT_QUALITY;
  const schedule = scheme === 'A' ? PROTECT_RUNGS_A : PROTECT_RUNGS_B;
  const maxRounds = Math.max(1, Math.min(opts.maxRounds ?? DEFAULT_MAX_ROUNDS, schedule.length));
  const wa = opts.whatsappSim ?? DEFAULT_WHATSAPP_SIM;
  const maxLongEdge = opts.maxLongEdge ?? DEFAULT_MAX_LONG_EDGE;
  const minPsnr = opts.minPsnrDb ?? DEFAULT_MIN_PSNR_DB;
  const progress = opts.onProgress ?? (() => undefined);
  if (!isValidPhotoId(photoId)) throw new Error('protect: invalid photo id');

  progress('prepare', 0);
  const fail = (w: number, h: number, rounds: number, reason: ProtectResult['reason'], rung: number | null = null, psnrDb: number | null = null): ProtectResult =>
    ({ ok: false, bytes: null, width: w, height: h, rung, rounds, psnrDb, reason });

  if (Math.min(img.width, img.height) < MIN_SHORT_EDGE) return fail(img.width, img.height, 0, 'too-small');
  // Transparent pixels would otherwise expose whatever RGB hides under them.
  let base = flattenAlpha(img);
  if (Math.max(img.width, img.height) > maxLongEdge) {
    await yieldToUi();
    base = await codec.resizeLongEdge(base, maxLongEdge);
    if (Math.min(base.width, base.height) < MIN_SHORT_EDGE) return fail(base.width, base.height, 0, 'too-small');
  }
  const { width, height } = base;

  // The mark's own cost is measured against the same picture at the same
  // quality without a mark, so JPEG loss is not charged to the watermark.
  await yieldToUi();
  const reference = await codec.decode(await codec.encodeJpeg(base, quality));

  let rounds = 0;
  // Rounds whose both verifies passed but with BER above VERIFY_MAX_BER. If no
  // round clears the margin, the one with the LOWEST simulated-share BER wins
  // (not the first: keeping the weakest rung left the hardest images at BER
  // ~0.3, and a stricter margin then made recovery worse, harness/REPORT.md).
  let weak: ProtectResult | null = null;
  let weakBer = Infinity;
  for (let round = 1; round <= maxRounds; round++) {
    const rung = schedule[round - 1];
    rounds = round;

    await yieldToUi();
    progress('embed', round);
    let marked: RgbaImage | null = embed(base, photoId, { scheme, rung });

    await yieldToUi();
    progress('encode', round);
    const bytes = await codec.encodeJpeg(marked, quality);
    marked = null; // one full-size RGBA less alive during decode/verify (peak memory on 12 MP photos)
    const decoded = await codec.decode(bytes);
    const cost = psnr(decoded, reference);
    // Stronger rungs only cost more, so a floor miss ends the loop.
    if (cost < minPsnr) {
      if (weak) break;
      progress('done', round);
      return fail(width, height, rounds, 'quality-floor', rung, cost);
    }

    await yieldToUi();
    progress('verify-exact', round);
    const exact = detect(decoded, scheme);
    if (!exact.found || exact.photoId !== photoId) continue;

    await yieldToUi();
    progress('verify-whatsapp', round);
    const small = await codec.resizeLongEdge(decoded, wa.longEdge);
    const shared = await codec.decode(await codec.encodeJpeg(small, wa.quality));
    await yieldToUi();
    const sim = detect(shared, scheme);
    if (!sim.found || sim.photoId !== photoId) continue;

    const result: ProtectResult = { ok: true, bytes, width, height, rung, rounds, psnrDb: cost };
    const simBer = sim.bitErrorRate ?? 1;
    if (simBer > VERIFY_MAX_BER) {
      if (simBer < weakBer) {
        weak = result;
        weakBer = simBer;
      }
      continue;
    }
    progress('done', round);
    return result;
  }
  progress('done', rounds);
  if (weak) return { ...weak, rounds };
  return fail(width, height, rounds, 'not-detectable');
}
