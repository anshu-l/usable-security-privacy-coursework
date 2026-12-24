/**
 * Lab → Make variants (SPEC §8.2 tab 3): degraded copies of an evaluation folder, made in
 * the browser with a canvas and zipped (fflate) with the same folder structure.
 *
 *   jpeg_q70   same size, JPEG quality 70
 *   jpeg_q40   same size, JPEG quality 40
 *   resize_50  half the width and height (JPEG quality 95)
 *   crop_80    the central 80 % of width and height (JPEG quality 95)
 *
 * Canvas re-encoding drops all metadata (EXIF, XMP, Content Credentials), which matches what
 * messaging apps do. WhatsApp and screenshot copies must be made by hand (see the guide).
 */
import { Zip, ZipPassThrough } from 'fflate';
import { acceptFile } from '../engine/intake';
import { toCsv } from '../shared/csv';
import type { EvalItem } from './folder';

export interface VariantSpec {
  readonly id: 'jpeg_q70' | 'jpeg_q40' | 'resize_50' | 'crop_80';
  readonly quality: number;
  /** Output size as a fraction of the input (resize). */
  readonly scale: number;
  /** Fraction of width/height kept, centred (crop). */
  readonly keep: number;
}

export const VARIANTS: readonly VariantSpec[] = [
  { id: 'jpeg_q70', quality: 0.7, scale: 1, keep: 1 },
  { id: 'jpeg_q40', quality: 0.4, scale: 1, keep: 1 },
  { id: 'resize_50', quality: 0.95, scale: 0.5, keep: 1 },
  { id: 'crop_80', quality: 0.95, scale: 1, keep: 0.8 },
];

export interface Geometry {
  /** Source rectangle. */
  readonly sx: number;
  readonly sy: number;
  readonly sw: number;
  readonly sh: number;
  /** Output size. */
  readonly width: number;
  readonly height: number;
}

export function variantGeometry(width: number, height: number, spec: VariantSpec): Geometry {
  const sw = Math.max(1, Math.round(width * spec.keep));
  const sh = Math.max(1, Math.round(height * spec.keep));
  return {
    sx: Math.floor((width - sw) / 2),
    sy: Math.floor((height - sh) / 2),
    sw,
    sh,
    width: Math.max(1, Math.round(sw * spec.scale)),
    height: Math.max(1, Math.round(sh * spec.scale)),
  };
}

/** "ai/cat_01.png" → "jpeg_q40/ai/cat_01.jpg" */
export function variantPath(relPath: string, spec: VariantSpec): string {
  const withJpg = relPath.replace(/\.[A-Za-z0-9]+$/, '.jpg');
  return `${spec.id}/${withJpg}`;
}

/** manifest.csv for one variant folder (paths inside the variant folder). */
export function variantManifest(items: readonly EvalItem[], spec: VariantSpec): string {
  return toCsv(
    ['file', 'label', 'source', 'topic', 'original_id'],
    items.map((i) => [variantPath(i.relPath, spec).slice(spec.id.length + 1), i.label, i.source, i.topic, i.originalId]),
  );
}

/** Browser-only: one degraded JPEG copy. The file goes through intake checks first. */
export async function makeVariant(file: Blob, spec: VariantSpec): Promise<Blob> {
  const accepted = await acceptFile(file);
  const bitmap = await createImageBitmap(new Blob([accepted.bytes]), { imageOrientation: 'from-image' });
  try {
    const g = variantGeometry(bitmap.width, bitmap.height, spec);
    const canvas = new OffscreenCanvas(g.width, g.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, g.sx, g.sy, g.sw, g.sh, 0, 0, g.width, g.height);
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: spec.quality });
  } finally {
    bitmap.close();
  }
}

export interface VariantProgress {
  readonly done: number;
  readonly total: number;
  readonly skipped: readonly string[];
}

/**
 * Makes every variant of every item and returns one zip (stored, not re-compressed).
 * Stops early when `signal` is aborted (returns null). Unreadable images are skipped and listed.
 */
export async function makeVariantsZip(
  items: readonly EvalItem[],
  options: {
    signal?: AbortSignal;
    onProgress?: (p: VariantProgress) => void;
    make?: (file: Blob, spec: VariantSpec) => Promise<Blob>;
  } = {},
): Promise<{ zip: Blob; skipped: string[] } | null> {
  const make = options.make ?? makeVariant;
  const parts: BlobPart[] = [];
  const zipErrors: Error[] = [];
  const zip = new Zip((error, chunk) => {
    if (error) zipErrors.push(error);
    else parts.push(chunk.slice());
  });
  const add = async (path: string, data: Uint8Array): Promise<void> => {
    const entry = new ZipPassThrough(path);
    zip.add(entry);
    entry.push(data, true);
    await Promise.resolve();
  };

  const skipped: string[] = [];
  const total = items.length * VARIANTS.length;
  let done = 0;
  const ok = new Map<VariantSpec['id'], EvalItem[]>();
  for (const item of items) {
    for (const spec of VARIANTS) {
      if (options.signal?.aborted) {
        zip.terminate();
        return null;
      }
      try {
        const blob = await make(item.file, spec);
        await add(variantPath(item.relPath, spec), new Uint8Array(await blob.arrayBuffer()));
        ok.set(spec.id, [...(ok.get(spec.id) ?? []), item]);
      } catch {
        if (!skipped.includes(item.relPath)) skipped.push(item.relPath);
      }
      done += 1;
      options.onProgress?.({ done, total, skipped });
    }
  }
  for (const spec of VARIANTS) {
    await add(`${spec.id}/manifest.csv`, new TextEncoder().encode(variantManifest(ok.get(spec.id) ?? [], spec)));
  }
  zip.end();
  if (zipErrors[0]) throw zipErrors[0];
  return { zip: new Blob(parts, { type: 'application/zip' }), skipped };
}
