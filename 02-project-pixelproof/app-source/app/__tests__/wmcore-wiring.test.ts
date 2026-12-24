// Proves Jest resolves the real @pixelproof/wm-core source (not the shim) and
// that the functions the check flow injects into decide() behave as expected.
import { dhash64, hamming64, photoIdFromBytes } from '@pixelproof/wm-core';

function gradient(w: number, h: number) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data[i] = (x * 255) / w;
      data[i + 1] = (y * 255) / h;
      data[i + 2] = ((x ^ y) & 255) as number;
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
}

test('wm-core is wired in', () => {
  const id = photoIdFromBytes(new Uint8Array([0x9f, 0x3a, 0x1c, 0x20, 0xb7, 0xd8, 0x4e, 0x55]));
  expect(id).toBe('9f3a1c20b7d84e55');
  const a = dhash64(gradient(90, 80));
  expect(a).toMatch(/^[0-9a-f]{16}$/);
  expect(hamming64(a, a)).toBe(0);
  expect(hamming64('0000000000000000', '000000000000000f')).toBe(4);
});
