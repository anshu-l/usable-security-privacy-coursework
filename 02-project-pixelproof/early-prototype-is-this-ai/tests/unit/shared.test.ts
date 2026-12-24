import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError, ERROR_CODES, isAppError, toAppError, userMessage } from '../../src/shared/errors';
import { fill } from '../../src/shared/format';
import { devInfo, devWarn } from '../../src/shared/log';
import {
  createObjectUrl,
  isOwnObjectUrl,
  revokeAllObjectUrls,
  revokeObjectUrl,
} from '../../src/shared/objectUrls';
import { STRINGS } from '../../src/shared/strings.en';
import { getMountPoint, renderHeader } from '../../src/pages/common/shell';
import { installFakeObjectUrls } from '../helpers/blobUrls';

describe('fill', () => {
  it('replaces placeholders with plain text', () => {
    expect(fill('v{version} on {date}', { version: '0.1.0', date: '2026-09-30' })).toBe('v0.1.0 on 2026-09-30');
    expect(fill('{n}%', { n: 42 })).toBe('42%');
  });

  it('throws on a missing value instead of showing a raw placeholder', () => {
    expect(() => fill('{missing}', {})).toThrow('Missing template value: missing');
  });

  it('fills the real footer template completely', () => {
    const footer = fill(STRINGS.check.footer, { version: '0.1.0', date: '2026-09-30' });
    expect(footer).not.toMatch(/[{}]/);
  });
});

describe('errors (C13)', () => {
  it('has a non-empty plain-English message for every code', () => {
    for (const code of ERROR_CODES) {
      expect(userMessage(code).length).toBeGreaterThan(5);
    }
  });

  it('never exposes the cause in the message', () => {
    const error = new AppError('decode_failed', { cause: new Error('secret-file-name.jpg at line 3') });
    expect(error.message).toBe('decode_failed');
    expect(userMessage(error.code)).not.toContain('secret-file-name');
  });

  it('turns unknown throws into internal errors', () => {
    expect(toAppError(new TypeError('boom')).code).toBe('internal');
    expect(toAppError('string').code).toBe('internal');
    const known = new AppError('too_large');
    expect(toAppError(known)).toBe(known);
    expect(isAppError(known)).toBe(true);
    expect(isAppError(new Error('x'))).toBe(false);
  });
});

describe('objectUrls', () => {
  afterEach(() => {
    revokeAllObjectUrls();
  });

  it('tracks and revokes the URLs it created', () => {
    const { revoke } = installFakeObjectUrls();
    const a = createObjectUrl(new Blob(['a']));
    const b = createObjectUrl(new Blob(['b']));
    expect(isOwnObjectUrl(a)).toBe(true);
    revokeObjectUrl(a);
    expect(isOwnObjectUrl(a)).toBe(false);
    expect(revoke).toHaveBeenCalledWith(a);
    revokeObjectUrl('blob:http://localhost:3000/foreign');
    expect(revoke).toHaveBeenCalledTimes(1);
    revokeAllObjectUrls();
    expect(isOwnObjectUrl(b)).toBe(false);
    expect(revoke).toHaveBeenCalledTimes(2);
  });
});

describe('log (P5)', () => {
  it('logs only in development builds', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    devWarn('hello');
    devInfo('hi');
    expect(warn).toHaveBeenCalledTimes(import.meta.env.DEV ? 1 : 0);
    expect(info).toHaveBeenCalledTimes(import.meta.env.DEV ? 1 : 0);
  });
});

describe('page shell', () => {
  it('throws if the mount point is missing', () => {
    document.body.replaceChildren();
    expect(() => getMountPoint()).toThrow();
  });

  it('finds the mount point', () => {
    const app = document.createElement('div');
    app.id = 'app';
    document.body.replaceChildren(app);
    expect(getMountPoint()).toBe(app);
  });

  it('shows the privacy badge and an optional How-this-works link', () => {
    const withLink = renderHeader({ howLinkHref: '#how-this-works' });
    expect(withLink.textContent).toContain(STRINGS.app.badge);
    expect(withLink.querySelector('a')?.getAttribute('href')).toBe('#how-this-works');
    expect(renderHeader({}).querySelector('a')).toBeNull();
  });
});
