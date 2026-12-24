import { colors, stateTone, toneColors } from '@/ui/theme';

function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}
function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function hue(hex: string): { h: number; s: number } {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return { h: 0, s: 0 };
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max };
}

describe('theme', () => {
  test.each([1, 2, 3, 4, 5] as const)('state %i band meets WCAG AA (4.5:1) for text', (s) => {
    const t = toneColors(stateTone[s]);
    expect(contrast(t.band, t.onBand)).toBeGreaterThanOrEqual(4.5);
    // Band colour as text on its tint (used for badges).
    expect(contrast(t.band, t.tint)).toBeGreaterThanOrEqual(4.5);
  });

  test('body text and buttons meet AA', () => {
    expect(contrast(colors.text, colors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.textMuted, colors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.onPrimary, colors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.primary, colors.bg)).toBeGreaterThanOrEqual(4.5);
  });

  test('no red anywhere in the palette', () => {
    for (const [name, hex] of Object.entries(colors)) {
      const { h, s } = hue(hex);
      const reddish = s > 0.25 && (h < 20 || h > 340);
      expect({ name, reddish }).toEqual({ name, reddish: false });
    }
  });

  test('five distinct tones', () => {
    expect(new Set(Object.values(stateTone)).size).toBe(5);
  });
});
