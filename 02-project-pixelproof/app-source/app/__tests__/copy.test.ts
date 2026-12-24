// PRD 6 copy rules, enforced on every string in copy.ts (functions are
// called with sample arguments so templates are scanned too).
import * as fs from 'fs';
import * as path from 'path';

import { copy } from '@/copy';

type Entry = { path: string; text: string };

function collect(node: unknown, p: string, out: Entry[]) {
  if (typeof node === 'string') out.push({ path: p, text: node });
  else if (typeof node === 'function') collect((node as (...a: unknown[]) => unknown)('Kabir Mehta', '18 Oct 2026', 1600, 1200, 1280, 960), p, out);
  else if (Array.isArray(node)) node.forEach((v, i) => collect(v, `${p}[${i}]`, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) collect(v, p ? `${p}.${k}` : k, out);
}

const entries: Entry[] = [];
collect(copy, '', entries);

const FORBIDDEN = /\b(fake|authentic|real|genuine)\b/i;
// The words may appear only to say what a result does NOT mean, or in the
// Welcome scope line ("does not ... label photos fake").
const ALLOWED_PATH = /(\.doesNotMean$|^welcome\.scopeLine$)/;
const NEGATION = /\b(not|NOT)\b/;

describe('copy.ts rules', () => {
  test('there is copy to scan', () => {
    expect(entries.length).toBeGreaterThan(150);
  });

  test.each(entries.map((e) => [e.path, e]))('%s avoids fake/authentic/real/genuine claims', (_p, e) => {
    if (!FORBIDDEN.test(e.text)) return;
    expect(e.path).toMatch(ALLOWED_PATH);
    expect(e.text).toMatch(NEGATION);
  });

  test('never "Verified creator" or "Created by"', () => {
    for (const e of entries) {
      expect(e.text).not.toMatch(/verified creator/i);
      expect(e.text).not.toMatch(/created by/i);
    }
  });

  test('every non-green state has a "does NOT mean" line', () => {
    for (const s of [2, 3, 4, 5] as const) {
      expect(copy.states[s].doesNotMean).toMatch(/does not/i);
    }
  });

  test('required phrases are present verbatim', () => {
    expect(copy.creator.nameSuffix).toBe('Name chosen by the creator · email confirmed');
    expect(copy.name.body).toContain(copy.creator.nameSuffix);
    expect(copy.badges.welcome).toBe('No internet needed · photos stay on this phone');
    expect(copy.badges.onPhone).toBe('On this phone · not uploaded');
    expect(copy.creator.hiddenName).toBe('A PixelProof creator (name hidden)');
    expect(copy.state2Headline.file_changed('Kabir')).toBe('From Kabir – file changed');
    expect(copy.state2Headline.quality_changed('Kabir')).toBe('From Kabir – quality changed');
    expect(copy.changed.limit).toBe("This version can't show where small edits are.");
    expect(copy.creator.protectedBy('Kabir')).toMatch(/^Protected by /);
  });

  test('no screen hard-codes user-facing English outside copy.ts', () => {
    // Heuristic: JSX text children that start with a capital letter and contain a space.
    const dir = path.resolve(__dirname, '../src/app');
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const f of fs.readdirSync(d)) {
        const full = path.join(d, f);
        if (fs.statSync(full).isDirectory()) walk(full);
        else if (f.endsWith('.tsx') && !full.includes(`${path.sep}dev${path.sep}`)) {
          const src = fs.readFileSync(full, 'utf8');
          const m = src.match(/>\s*[A-Z][a-z]+ [a-z][^<{]*</g);
          if (m) offenders.push(`${f}: ${m.join(' | ')}`);
        }
      }
    };
    walk(dir);
    expect(offenders).toEqual([]);
  });
});
