import { unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import type { EvalItem } from '../../src/lab/folder';
import { parseCsv } from '../../src/lab/csvParse';
import { makeVariantsZip, variantGeometry, variantManifest, variantPath, VARIANTS } from '../../src/lab/variants';

const spec = (id: string) => VARIANTS.find((v) => v.id === id) ?? VARIANTS[0]!;

describe('variant geometry', () => {
  it('keeps size for JPEG re-encodes', () => {
    expect(variantGeometry(4000, 3000, spec('jpeg_q70'))).toEqual({ sx: 0, sy: 0, sw: 4000, sh: 3000, width: 4000, height: 3000 });
  });

  it('halves both sides for resize_50', () => {
    expect(variantGeometry(4001, 3000, spec('resize_50'))).toMatchObject({ width: 2001, height: 1500 });
  });

  it('keeps the central 80 % for crop_80', () => {
    expect(variantGeometry(1000, 500, spec('crop_80'))).toEqual({ sx: 100, sy: 50, sw: 800, sh: 400, width: 800, height: 400 });
  });

  it('never produces an empty image', () => {
    expect(variantGeometry(1, 1, spec('resize_50'))).toMatchObject({ width: 1, height: 1 });
  });
});

describe('variant paths and manifests', () => {
  const item = (relPath: string, label: 'ai' | 'real'): EvalItem => ({
    relPath, label, source: 'phone', topic: 'cat', originalId: 'cat_01', file: new File(['x'], 'x'),
  });

  it('mirrors the folder structure and switches to .jpg', () => {
    expect(variantPath('ai/cat_01.png', spec('jpeg_q40'))).toBe('jpeg_q40/ai/cat_01.jpg');
    expect(variantPath('real/sub/x.JPEG', spec('crop_80'))).toBe('crop_80/real/sub/x.jpg');
  });

  it('writes a manifest that keeps original ids (so copies stay grouped)', () => {
    const rows = parseCsv(variantManifest([item('real/cat_01.png', 'real')], spec('resize_50')));
    expect(rows).toEqual([
      ['file', 'label', 'source', 'topic', 'original_id'],
      ['real/cat_01.jpg', 'real', 'phone', 'cat', 'cat_01'],
    ]);
  });
});

describe('makeVariantsZip', () => {
  const items: EvalItem[] = [
    { relPath: 'ai/a.png', label: 'ai', source: 's', topic: 't', originalId: 'a', file: new File(['a'], 'a.png') },
    { relPath: 'real/b.jpg', label: 'real', source: 's', topic: 't', originalId: 'b', file: new File(['b'], 'b.jpg') },
  ];

  it('zips every variant of every image plus one manifest per variant', async () => {
    const make = vi.fn((file: Blob, s: { id: string }) => Promise.resolve(new Blob([`${s.id}:${String(file.size)}`])));
    const progress = vi.fn();
    const out = await makeVariantsZip(items, { make, onProgress: progress });
    expect(out).not.toBeNull();
    const files = unzipSync(new Uint8Array(await out!.zip.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual([
      'crop_80/ai/a.jpg', 'crop_80/manifest.csv', 'crop_80/real/b.jpg',
      'jpeg_q40/ai/a.jpg', 'jpeg_q40/manifest.csv', 'jpeg_q40/real/b.jpg',
      'jpeg_q70/ai/a.jpg', 'jpeg_q70/manifest.csv', 'jpeg_q70/real/b.jpg',
      'resize_50/ai/a.jpg', 'resize_50/manifest.csv', 'resize_50/real/b.jpg',
    ]);
    expect(new TextDecoder().decode(files['jpeg_q40/ai/a.jpg'])).toBe('jpeg_q40:1');
    expect(progress).toHaveBeenLastCalledWith({ done: 8, total: 8, skipped: [] });
  });

  it('skips images that cannot be converted and lists them', async () => {
    const make = vi.fn((file: Blob) => (file.size === 1 && (file as File).name === 'a.png' ? Promise.reject(new Error('bad')) : Promise.resolve(new Blob(['ok']))));
    const out = await makeVariantsZip(items, { make });
    expect(out?.skipped).toEqual(['ai/a.png']);
    const files = unzipSync(new Uint8Array(await out!.zip.arrayBuffer()));
    expect(Object.keys(files)).not.toContain('jpeg_q70/ai/a.jpg');
    expect(parseCsv(new TextDecoder().decode(files['jpeg_q70/manifest.csv']))).toHaveLength(2);
  });

  it('returns null when cancelled', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await makeVariantsZip(items, { signal: controller.signal, make: vi.fn() })).toBeNull();
  });
});
