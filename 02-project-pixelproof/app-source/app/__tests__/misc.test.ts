import { jpegFrameSize, needsManualOrientation } from '@/image/jpegFrame';
import { isPhoneScreenSize, looksLikeScreenshot } from '@/image/screenshot';
import { fitLongEdge } from '@/image/fitLongEdge';
import { emailHint, normaliseEmail } from '@/lib/email';
import { formatDate } from '@/lib/format';
import { displayNameProblem, validDisplayName } from '@/lib/validate';
import { parseProofFile } from '@/verify/proofFile';
import * as fs from 'fs';
import * as path from 'path';

const asset = (n: string) => new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../assets/selftest', n)));

describe('JPEG frame size and orientation decision', () => {
  test('reads SOF of the bundled fixtures', () => {
    expect(jpegFrameSize(asset('sample.jpg'))).toEqual({ width: 1024, height: 768 });
    expect(jpegFrameSize(asset('orient6.jpg'))).toEqual({ width: 768, height: 1024 });
    expect(jpegFrameSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeNull();
  });

  test('orientation 6: decoded size tells whether the decoder rotated', () => {
    const frame = { width: 768, height: 1024 };
    expect(needsManualOrientation(6, { width: 1024, height: 768 }, frame, false)).toBe(false);
    expect(needsManualOrientation(6, { width: 768, height: 1024 }, frame, true)).toBe(true);
  });

  test('orientations 1–4 follow the config flag', () => {
    expect(needsManualOrientation(1, { width: 10, height: 20 }, null, false)).toBe(false);
    expect(needsManualOrientation(3, { width: 10, height: 20 }, null, false)).toBe(true);
    expect(needsManualOrientation(3, { width: 10, height: 20 }, null, true)).toBe(false);
  });
});

describe('long-edge cap', () => {
  test('caps at 4096 and keeps aspect', () => {
    expect(fitLongEdge(8000, 6000, 4096)).toEqual({ width: 4096, height: 3072 });
    expect(fitLongEdge(1000, 800, 4096)).toEqual({ width: 1000, height: 800 });
  });
});

describe('screenshot rule (FR-05)', () => {
  test('file name', () => {
    expect(looksLikeScreenshot({ fileName: 'Screenshot_20261018-104207.png', format: 'png', hasCameraExif: false, width: 10, height: 10 })).toBe(true);
    expect(looksLikeScreenshot({ fileName: 'screen shot 2.jpg', format: 'jpeg', hasCameraExif: true, width: 10, height: 10 })).toBe(true);
  });
  test('PNG without camera EXIF at a phone screen size', () => {
    expect(looksLikeScreenshot({ fileName: 'IMG_1.png', format: 'png', hasCameraExif: false, width: 2400, height: 1080 })).toBe(true);
    expect(looksLikeScreenshot({ fileName: 'IMG_1.png', format: 'png', hasCameraExif: true, width: 1080, height: 2400 })).toBe(false);
    expect(looksLikeScreenshot({ fileName: 'IMG_1.jpg', format: 'jpeg', hasCameraExif: false, width: 1080, height: 2400 })).toBe(false);
    expect(isPhoneScreenSize(4000, 3000)).toBe(false);
  });
});

describe('formatting and validation', () => {
  test('dates are UTC and locale-free', () => {
    expect(formatDate('2026-10-18T23:59:59Z')).toBe('18 Oct 2026');
    expect(formatDate(null)).toBe('');
  });
  test('email hint matches the server (first letter and domain)', () => {
    expect(emailHint('kabir.mehta@iiitd.ac.in')).toBe('k***@iiitd.ac.in');
    expect(emailHint('x@iiitd.ac.in')).toBe('x***@iiitd.ac.in');
  });

  test('email typo check mirrors the server rules', () => {
    expect(normaliseEmail('  Kabir.Mehta@IIITD.AC.IN ', 'iiitd.ac.in')).toBe('kabir.mehta@iiitd.ac.in');
    for (const bad of [
      'kabir@gmail.com',
      'kabir@students.iiitd.ac.in',
      'kabir+x@iiitd.ac.in',
      'kabir..m@iiitd.ac.in',
      '.kabir@iiitd.ac.in',
      'a@b@iiitd.ac.in',
      'k\u0430bir@iiitd.ac.in',
      'kabir@iiitd.ac.in\nBcc: x@y.z',
      'k'.repeat(65) + '@iiitd.ac.in',
    ]) {
      expect(normaliseEmail(bad, 'iiitd.ac.in')).toBeNull();
    }
  });
  test('display names', () => {
    expect(validDisplayName('Kabir Mehta')).toBe(true);
    expect(validDisplayName('  ')).toBe(false);
    expect(validDisplayName('a'.repeat(41))).toBe(false);
    expect(validDisplayName('bad\u0007name')).toBe(false);
    // Same verdicts as server clean_display_name.
    expect(validDisplayName('a\u200db')).toBe(false); // ZWJ (Cf)
    expect(validDisplayName('a\u202eb')).toBe(false); // bidi override (Cf)
    expect(validDisplayName('a\u2028b')).toBe(false); // Zl
    expect(validDisplayName('\u3164')).toBe(false); // blank filler
    expect(validDisplayName('\u0301a')).toBe(false); // leading mark
    expect(validDisplayName('x\u0301\u0301\u0301\u0301\u0301')).toBe(false); // Zalgo
    expect(validDisplayName('Zoë')).toBe(true);
    expect(validDisplayName('कबीर मेहता')).toBe(true);
    expect(displayNameProblem('a\u200db')).toBe('invisible');
    expect(displayNameProblem('')).toBe('length');
  });
});

describe('proof file parsing', () => {
  const good = {
    format: 'pixelproof-proof',
    version: 1,
    record: {
      photo_id: '9f3a1c20b7d84e55',
      image_sha256: 'e1f3be3580dfe268f232f4be6ef2e770537d0e973a2f83f8471f10b5f02e126c',
      phash_alg: 'dhash64',
      phash: 'a5f0c3d1e2b49687',
      width: 1600,
      height: 1200,
      wm_version: 1,
      signed_at: '2026-10-18T10:42:07Z',
      key_id: 'KEY_8F2K9Q1ZP3TA',
    },
    public_key: '11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=',
    signature: 'yiWNNO8ve9vgrsZDpr0EiH2pDe3z0DqoWJmuGwkDlkohiygN5MesXsH7rtNEf3fh9je38l8CW6xUmsSwbJHcDg==',
  };
  test('accepts a valid file', () => {
    expect(parseProofFile(JSON.stringify(good))).toEqual(good);
  });
  test.each([
    ['not json', 'nope'],
    ['wrong format', JSON.stringify({ ...good, format: 'x' })],
    ['bad photo id', JSON.stringify({ ...good, record: { ...good.record, photo_id: '0000000000000000' } })],
    ['bad key id', JSON.stringify({ ...good, record: { ...good.record, key_id: 'KEY_lower' } })],
    ['phash without alg', JSON.stringify({ ...good, record: { ...good.record, phash_alg: null } })],
  ])('rejects %s', (_n, text) => {
    expect(parseProofFile(text)).toBeNull();
  });
});
