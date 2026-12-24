/**
 * C2: dynamic text is always rendered as text; dangerous attributes, tags and URLs are refused.
 * (SPEC §10.5 "XSS payloads rendered as text". Payloads from metadata, file names, study
 * packs etc. reach the DOM only through el()/setText(), so testing those covers every page.)
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { el, isSafeUrl, replaceChildrenSafe, setSafeAttr, setText, UnsafeDomError } from '../../src/shared/el';
import { createObjectUrl, revokeAllObjectUrls } from '../../src/shared/objectUrls';
import { installFakeObjectUrls } from '../helpers/blobUrls';
import { XSS_PAYLOADS } from '../helpers/payloads';

beforeEach(() => {
  document.body.replaceChildren();
});

describe('payloads in text children', () => {
  it.each(XSS_PAYLOADS)('renders %j as literal text with no elements created', (payload) => {
    const node = el('div', {}, [el('p', {}, [payload]), payload]);
    document.body.append(node);
    expect(node.textContent).toBe(payload + payload);
    expect(node.querySelectorAll('*')).toHaveLength(1); // only the <p> we built
    expect(document.querySelector('img, script, svg, iframe, a')).toBeNull();
  });

  it.each(XSS_PAYLOADS)('setText and replaceChildrenSafe keep %j as text', (payload) => {
    const node = el('p');
    setText(node, payload);
    expect(node.textContent).toBe(payload);
    expect(node.children).toHaveLength(0);
    replaceChildrenSafe(node, [payload]);
    expect(node.textContent).toBe(payload);
    expect(node.children).toHaveLength(0);
  });
});

describe('payloads in attribute values', () => {
  it.each(XSS_PAYLOADS)('stores %j in title as an inert string', (payload) => {
    const node = el('span', { title: payload, 'data-raw': payload, alt: payload });
    document.body.append(node);
    expect(node.getAttribute('title')).toBe(payload);
    expect(node.children).toHaveLength(0);
    expect(document.querySelector('img, script, svg, iframe')).toBeNull();
  });
});

describe('dangerous attribute names are refused', () => {
  it.each([
    'onclick', 'onerror', 'onload', 'ONCLICK', 'onClick', 'style', 'srcdoc', 'srcset',
    'formaction', 'action', 'target', 'xlink:href', 'is', 'ping', 'background', 'aria-', 'data-',
    'data-X', 'aria-label onclick',
  ])('%s throws', (name) => {
    expect(() => el('div', { [name]: 'x' })).toThrow(UnsafeDomError);
  });
});

describe('dangerous tags are refused', () => {
  it.each(['script', 'iframe', 'style', 'object', 'embed', 'base', 'link', 'meta', 'template', 'svg', 'form', 'frame'])(
    '<%s> throws',
    (tag) => {
      expect(() => el(tag as never)).toThrow(UnsafeDomError);
    },
  );
});

describe('href/src URLs', () => {
  beforeEach(() => {
    installFakeObjectUrls();
    revokeAllObjectUrls();
  });

  it.each([
    'javascript:alert(1)',
    ' javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.example/',
    'http://evil.example/',
    '//evil.example/x',
    '\\\\evil.example\\x',
    '/\\evil.example',
    'blob:https://evil.example/1234',
    'blob:http://localhost:3000/not-created-by-us',
    '',
    `/${'a'.repeat(3000)}`,
  ])('refuses %j', (url) => {
    expect(isSafeUrl(url)).toBe(false);
    expect(() => el('a', { href: url })).toThrow(UnsafeDomError);
    expect(() => el('img', { src: url })).toThrow(UnsafeDomError);
  });

  it.each(['/lab.html', './docs/x.html', 'index.html', '#how-this-works', '#'])('accepts %j', (url) => {
    expect(isSafeUrl(url)).toBe(true);
    expect(el('a', { href: url }).getAttribute('href')).toBe(url);
  });

  it('refuses a fragment with odd characters', () => {
    expect(isSafeUrl('#a"b')).toBe(false);
  });

  it('accepts a blob: URL only while this page owns it', () => {
    const url = createObjectUrl(new Blob(['x']));
    expect(el('img', { src: url }).getAttribute('src')).toBe(url);
    revokeAllObjectUrls();
    expect(() => el('img', { src: url })).toThrow(UnsafeDomError);
  });
});

describe('download file names', () => {
  it('accepts safe names', () => {
    expect(el('a', { download: 'is-this-ai_results_2026.csv' }).getAttribute('download')).toBe(
      'is-this-ai_results_2026.csv',
    );
  });

  it.each(['../x.csv', 'a/b.csv', '.hidden', 'x y.csv', '=cmd.csv', ''])('refuses %j', (name) => {
    expect(() => el('a', { download: name })).toThrow(UnsafeDomError);
  });
});

describe('setSafeAttr values', () => {
  it('handles boolean and empty values', () => {
    const input = el('input', { disabled: true, required: false, title: null, 'aria-busy': 'true' });
    expect(input.hasAttribute('disabled')).toBe(true);
    expect(input.hasAttribute('required')).toBe(false);
    expect(input.hasAttribute('title')).toBe(false);
    setSafeAttr(input, 'disabled', false);
    expect(input.hasAttribute('disabled')).toBe(false);
    expect(el('p', {}, [0, null, false, undefined, 'x']).textContent).toBe('0x');
  });

  it('rejects non-finite numbers and over-long values', () => {
    const node = el('div');
    expect(() => {
      setSafeAttr(node, 'tabindex', Number.NaN);
    }).toThrow(UnsafeDomError);
    expect(() => {
      setSafeAttr(node, 'title', 'x'.repeat(5000));
    }).toThrow(UnsafeDomError);
  });
});
