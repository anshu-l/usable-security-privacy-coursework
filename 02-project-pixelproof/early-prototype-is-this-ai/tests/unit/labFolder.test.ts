import { describe, expect, it } from 'vitest';
import { CsvError, parseCsv } from '../../src/lab/csvParse';
import { MAX_EVAL_FILES, scanFolder } from '../../src/lab/folder';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas, CRLF, LF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\nlast,\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['last', ''],
    ]);
  });

  it('keeps newlines inside quotes and skips blank lines', () => {
    expect(parseCsv('a\n\n"multi\nline"\n')).toEqual([['a'], ['multi\nline']]);
  });

  it('refuses unclosed quotes and oversized input', () => {
    expect(() => parseCsv('"open')).toThrow(CsvError);
    expect(() => parseCsv('x'.repeat(2_000_001))).toThrow(CsvError);
    expect(() => parseCsv(`${'a,'.repeat(40)}a`)).toThrow(CsvError);
    expect(() => parseCsv('a\n'.repeat(10_002))).toThrow(CsvError);
  });

  it('never evaluates formulas (they stay text)', () => {
    expect(parseCsv('=HYPERLINK("http://evil"),@SUM(1)')).toEqual([['=HYPERLINK("http://evil")', '@SUM(1)']]);
  });
});

function fileAt(path: string, content = 'x'): File {
  const file = new File([content], path.split('/').pop() ?? path);
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

describe('scanFolder', () => {
  it('labels by folder, ignores hidden and non-image files, and sorts', async () => {
    const scan = await scanFolder([
      fileAt('eval/real/b.jpg'),
      fileAt('eval/ai/a.png'),
      fileAt('eval/ai/.DS_Store'),
      fileAt('eval/.hidden/ai/x.jpg'),
      fileAt('eval/real/notes.txt'),
      fileAt('eval/misc/c.jpg'),
      fileAt('eval/clean/AI/d.webp'),
    ]);
    expect(scan.items.map((i) => [i.relPath, i.label, i.originalId])).toEqual([
      ['ai/a.png', 'ai', 'a'],
      ['clean/AI/d.webp', 'ai', 'd'],
      ['real/b.jpg', 'real', 'b'],
    ]);
    expect(scan.problems).toEqual(['misc/c.jpg: not inside an "ai" or "real" folder; skipped']);
    expect(scan.hasManifest).toBe(false);
  });

  it('applies manifest.csv values and reports contradictions and bad values', async () => {
    const manifest = [
      'file,label,source,topic,original_id',
      'ai/a.png,ai,dall-e-3,cat,cat_01',
      'real/b.jpg,ai,phone,cat,cat_02',
      'real/c.jpg,real,<script>,dog,=cmd()',
      'real/d.jpg,maybe,phone,dog,d',
    ].join('\n');
    const scan = await scanFolder([
      fileAt('eval/manifest.csv', manifest),
      fileAt('eval/ai/a.png'),
      fileAt('eval/real/b.jpg'),
      fileAt('eval/real/c.jpg'),
    ]);
    expect(scan.hasManifest).toBe(true);
    expect(scan.items.map((i) => [i.relPath, i.source, i.topic, i.originalId])).toEqual([
      ['ai/a.png', 'dall-e-3', 'cat', 'cat_01'],
      ['real/c.jpg', 'unknown', 'dog', 'c'],
    ]);
    expect(scan.problems).toEqual([
      'manifest.csv line 4: source has characters that aren\'t allowed; ignored',
      'manifest.csv line 4: original_id has characters that aren\'t allowed; ignored',
      'manifest.csv line 5: label must be "ai" or "real"',
      'real/b.jpg: manifest says "ai" but the folder says "real"; skipped',
    ]);
  });

  it('reports a wrong header or unreadable manifest and carries on', async () => {
    const wrong = await scanFolder([fileAt('eval/manifest.csv', 'name,kind\nx,y'), fileAt('eval/ai/a.png')]);
    expect(wrong.problems[0]).toContain('must start with the header');
    expect(wrong.items).toHaveLength(1);
    const broken = await scanFolder([fileAt('eval/manifest.csv', '"open'), fileAt('eval/ai/a.png')]);
    expect(broken.problems[0]).toContain('could not be read');
  });

  it('refuses folders over the file limit', async () => {
    const many = Array.from({ length: MAX_EVAL_FILES + 1 }, (_, i) => fileAt(`eval/ai/${String(i)}.jpg`));
    const scan = await scanFolder(many);
    expect(scan.items).toEqual([]);
    expect(scan.problems[0]).toContain('the limit is 5000');
  });

  it('works when files have no relative path', async () => {
    const plain = new File(['x'], 'a.jpg');
    const scan = await scanFolder([plain]);
    expect(scan.problems[0]).toContain('not inside');
  });
});
