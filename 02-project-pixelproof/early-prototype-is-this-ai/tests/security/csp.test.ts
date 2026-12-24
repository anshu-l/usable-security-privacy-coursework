/**
 * C1 / C3: the CSP and security headers are identical everywhere they appear, contain no
 * dangerous sources, and pages load no external or inline code.
 */
import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import studyHtml from '../../study.html?raw';
import labHtml from '../../lab.html?raw';
import headersFile from '../../public/_headers?raw';
import viteConfig from '../../vite.config';
import {
  CSP_DEV,
  CSP_DIRECTIVES,
  CSP_HEADER,
  CSP_META,
  CSP_META_TAG,
  SECURITY_HEADERS,
} from '../../config/securityHeaders';

const PAGES = { 'index.html': indexHtml, 'study.html': studyHtml, 'lab.html': labHtml } as const;

function directiveMap(policy: string): Map<string, string> {
  return new Map(
    policy
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map((part) => {
        const [name = '', ...values] = part.split(/\s+/);
        return [name, values.join(' ')];
      }),
  );
}

describe.each(Object.entries(PAGES))('%s', (_name, html) => {
  it('contains the exact production CSP meta tag once', () => {
    expect(html.split(CSP_META_TAG)).toHaveLength(2);
  });

  it('puts the CSP right after the charset, before any script, style or link', () => {
    const cspAt = html.indexOf(CSP_META_TAG);
    expect(html.indexOf('<meta charset="utf-8" />')).toBeLessThan(cspAt);
    for (const tag of ['<script', '<link', '<style']) {
      const at = html.indexOf(tag);
      if (at !== -1) expect(cspAt).toBeLessThan(at);
    }
  });

  it('loads nothing from other origins', () => {
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/(?:src|href)\s*=\s*["']?\/\//i);
  });

  it('has no inline scripts, inline styles or event-handler attributes', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
    expect(html).not.toMatch(/<style/i);
    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it('does not contain the dev-only policy', () => {
    expect(html).not.toContain(CSP_DEV);
  });
});

describe('production policy', () => {
  const meta = directiveMap(CSP_META);

  it('denies by default and blocks plugins, base and form targets', () => {
    expect(meta.get('default-src')).toBe("'none'");
    expect(meta.get('object-src')).toBe("'none'");
    expect(meta.get('base-uri')).toBe("'none'");
    expect(meta.get('form-action')).toBe("'none'");
  });

  it('never allows inline code, JS eval, wildcards or remote schemes', () => {
    expect(CSP_HEADER).not.toContain("'unsafe-inline'");
    expect(CSP_HEADER).not.toContain("'unsafe-eval'");
    expect(CSP_HEADER).not.toContain("'unsafe-hashes'");
    expect(CSP_HEADER).not.toMatch(/(?:^|\s)\*(?:\s|;|$)/);
    expect(CSP_HEADER).not.toMatch(/\b(?:https?|wss?):/);
  });

  it('only allows network requests to our own origin', () => {
    expect(meta.get('connect-src')).toBe("'self'");
    expect(meta.get('script-src')).toBe("'self' 'wasm-unsafe-eval'");
  });

  it('enforces Trusted Types with no default policy', () => {
    expect(meta.get('require-trusted-types-for')).toBe("'script'");
    const policies = (meta.get('trusted-types') ?? '').split(/\s+/);
    expect(policies).not.toContain('default');
    expect(policies).not.toContain("'allow-duplicates'");
    expect(policies).not.toContain('*');
  });

  it('keeps frame-ancestors out of the meta tag (ignored there) but in the header', () => {
    expect(meta.has('frame-ancestors')).toBe(false);
    expect(directiveMap(CSP_HEADER).get('frame-ancestors')).toBe("'none'");
  });

  it('has no duplicated directives', () => {
    expect(new Set(CSP_DIRECTIVES.map(([name]) => name)).size).toBe(CSP_DIRECTIVES.length);
  });
});

describe('dev-only policy', () => {
  it('differs from production only by the documented relaxations', () => {
    const dev = directiveMap(CSP_DEV);
    const prod = directiveMap(CSP_META);
    expect(dev.has('require-trusted-types-for')).toBe(false);
    expect(dev.get('style-src')).toBe("'self' 'unsafe-inline'");
    expect(dev.get('connect-src')).toBe("'self' ws://localhost:* ws://127.0.0.1:*");
    for (const [name, value] of prod) {
      if (['require-trusted-types-for', 'trusted-types', 'style-src', 'connect-src'].includes(name)) continue;
      expect(dev.get(name)).toBe(value);
    }
  });
});

describe('public/_headers', () => {
  it('matches config/securityHeaders.ts exactly', () => {
    const lines = headersFile.split('\n').filter((line) => line.trim() !== '' && !line.startsWith('#'));
    expect(lines[0]).toBe('/*');
    const parsed = lines.slice(1).map((line) => {
      const match = /^ {2}([A-Za-z-]+): (.+)$/.exec(line);
      expect(match, `malformed line: ${line}`).not.toBeNull();
      return [match?.[1], match?.[2]];
    });
    expect(parsed).toEqual(Object.entries(SECURITY_HEADERS));
  });
});

describe('vite preview headers', () => {
  it('serves the full security header set', () => {
    expect(viteConfig.preview?.headers).toEqual(SECURITY_HEADERS);
  });

  it('includes the obsolete-free Permissions-Policy', () => {
    expect(SECURITY_HEADERS['Permissions-Policy']).not.toContain('interest-cohort');
  });
});
