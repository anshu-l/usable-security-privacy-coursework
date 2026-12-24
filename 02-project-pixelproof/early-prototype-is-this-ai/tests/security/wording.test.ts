/**
 * C12: honest wording. Fails if any user-facing string uses a banned word (SPEC §11).
 *
 * Reviewed exceptions are listed by path AND exact text. If someone edits an excepted
 * sentence, this test fails until the new wording is reviewed and the exception updated.
 */
import { describe, expect, it } from 'vitest';
import { STRINGS } from '../../src/shared/strings.en';
import indexHtml from '../../index.html?raw';
import studyHtml from '../../study.html?raw';
import labHtml from '../../lab.html?raw';

const BANNED: readonly (readonly [string, RegExp])[] = [
  ['real', /\breal\b/i],
  ['fake', /\bfakes?\b/i],
  ['authentic', /\bauthentic(?:ity)?\b/i],
  ['verified', /\bverified\b/i],
  ['safe', /\bsafe(?:ly|ty)?\b/i],
  ['guaranteed', /\bguarantee[ds]?\b/i],
  ['100%', /\b100\s*%/],
  ['upload', /\bupload/i],
];

/** Words the researcher-only `lab` section may use as dataset label names. */
const LAB_ALLOWED = new Set(['real', 'fake']);

/** Reviewed exceptions: path → exact approved text, and why. */
const EXCEPTIONS: Readonly<Record<string, { text: string; why: string }>> = {
  'verdicts.NO_SIGNS.subtext': {
    text: "This doesn't prove the image is real. Newer AI tools, and photos only partly changed with AI (like a new hair colour), can go undetected.",
    why: 'SPEC §11 wording; "real" is used only in a negation that warns against over-trust.',
  },
  'metadata.camera': {
    text: "The file contains camera information. This can be added by anyone; it's not evidence the photo is real.",
    why: 'SPEC §7.2 caveat; "real" is used only to say camera data is NOT evidence.',
  },
  'check.footer': {
    text: 'Checked in your browser only. Nothing was uploaded. Checker version {version} · updated {date} · This result is not proof.',
    why: 'SPEC §8.1 footer; "uploaded" is used only to state that nothing was sent.',
  },
};

function collect(value: unknown, path: string, out: [string, string][]): void {
  if (typeof value === 'string') {
    out.push([path, value]);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      collect(item, `${path}[${String(index)}]`, out);
    });
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      collect(child, path === '' ? key : `${path}.${key}`, out);
    }
  }
}

const ALL: [string, string][] = [];
collect(STRINGS, '', ALL);

function violations(path: string, text: string): string[] {
  const inLab = path === 'lab' || path.startsWith('lab.');
  return BANNED.filter(([word, pattern]) => !(inLab && LAB_ALLOWED.has(word)) && pattern.test(text)).map(
    ([word]) => word,
  );
}

describe('strings.en.ts', () => {
  it('has strings to scan', () => {
    expect(ALL.length).toBeGreaterThan(20);
  });

  it.each(ALL)('%s uses no banned words (unless a reviewed exception)', (path, text) => {
    const found = violations(path, text);
    const exception = EXCEPTIONS[path];
    if (found.length === 0) return;
    expect(exception, `"${text}" uses banned word(s): ${found.join(', ')}`).toBeDefined();
    expect(text, `Exception for ${path} was reviewed for different text; review the new wording`).toBe(
      exception?.text,
    );
  });

  it('has no stale exceptions', () => {
    const paths = new Map(ALL);
    for (const [path, exception] of Object.entries(EXCEPTIONS)) {
      expect(paths.get(path), `exception path ${path} no longer exists`).toBe(exception.text);
    }
  });

  it('catches banned words (self-test)', () => {
    expect(violations('check.x', 'This image is Real')).toEqual(['real']);
    expect(violations('check.x', 'Upload your photo')).toEqual(['upload']);
    expect(violations('check.x', '100 % sure and safe')).toEqual(['safe', '100%']);
    expect(violations('check.x', 'Detected as fake')).toEqual(['fake']);
    expect(violations('lab.x', 'real photos wrongly flagged')).toEqual([]);
    expect(violations('lab.x', 'guaranteed')).toEqual(['guaranteed']);
    expect(violations('check.x', 'really realistic, unverified, unsafe')).toEqual([]);
  });
});

describe('HTML shells', () => {
  it.each([
    ['index.html', indexHtml],
    ['study.html', studyHtml],
    ['lab.html', labHtml],
  ])('%s title and noscript text use no banned words', (_name, html) => {
    const visible = [...html.matchAll(/<(title|noscript)>([^<]*)<\/\1>/g)].map((m) => m[2] ?? '');
    expect(visible.length).toBeGreaterThanOrEqual(2);
    for (const text of visible) {
      expect(violations('html', text)).toEqual([]);
    }
  });
});
