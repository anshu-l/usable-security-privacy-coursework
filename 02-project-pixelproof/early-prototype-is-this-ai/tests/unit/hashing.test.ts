// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bytesToHex, hashMatches, isSha256Hex, sha256Hex, sha256HexOfText } from '../../src/shared/hashing';

const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const ABC = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

describe('sha256', () => {
  it('matches known test vectors', async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(EMPTY);
    expect(await sha256HexOfText('abc')).toBe(ABC);
    expect(await sha256Hex(new TextEncoder().encode('abc').buffer)).toBe(ABC);
  });

  it('formats bytes as lower-case hex', () => {
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe('000fff');
  });
});

describe('hashMatches', () => {
  it('accepts only an identical well-formed digest', () => {
    expect(hashMatches(ABC, ABC)).toBe(true);
    expect(hashMatches(ABC, EMPTY)).toBe(false);
    expect(hashMatches(ABC, ABC.toUpperCase())).toBe(false);
    expect(hashMatches(ABC, '')).toBe(false);
    expect(hashMatches('', '')).toBe(false);
    expect(hashMatches('xyz', 'xyz')).toBe(false);
  });

  it('validates the digest format', () => {
    expect(isSha256Hex(ABC)).toBe(true);
    expect(isSha256Hex(`${ABC}0`)).toBe(false);
    expect(isSha256Hex('g'.repeat(64))).toBe(false);
  });
});
