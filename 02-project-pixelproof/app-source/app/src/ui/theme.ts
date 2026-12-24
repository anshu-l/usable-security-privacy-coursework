// Theme tokens. No red anywhere (PRD 6); every status is colour + icon + words.
// Contrast pairs are checked against WCAG AA in __tests__/theme.test.ts.
import type { StateKey } from '@/copy';

export const colors = {
  bg: '#FFFFFF',
  surface: '#F4F6F8',
  text: '#1A1D21',
  textMuted: '#4A535C',
  border: '#C9D1D9',
  primary: '#1F4E8C',
  onPrimary: '#FFFFFF',
  focus: '#1F4E8C',
  green: '#1B6B3A',
  amber: '#8A5300',
  teal: '#0E6670',
  grey: '#4B5563',
  orange: '#9C4A00',
  onStatus: '#FFFFFF',
  greenTint: '#E7F3EC',
  amberTint: '#FBF1DF',
  tealTint: '#E2F2F3',
  greyTint: '#EEF0F2',
  orangeTint: '#FCEBDD',
} as const;

export type StatusTone = 'green' | 'amber' | 'teal' | 'grey' | 'orange';

export const stateTone: Record<StateKey, StatusTone> = { 1: 'green', 2: 'amber', 3: 'teal', 4: 'grey', 5: 'orange' };

/** Text-only glyphs keep icons crisp at any font scale without an icon font. */
export const stateGlyph: Record<StateKey, string> = { 1: '✓', 2: 'i', 3: '▤', 4: '?', 5: '!' };

export function toneColors(tone: StatusTone): { band: string; tint: string; onBand: string } {
  return { band: colors[tone], tint: colors[`${tone}Tint`], onBand: colors.onStatus };
}

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 6, md: 12, lg: 18 } as const;
export const font = { body: 16, small: 14, title: 24, headline: 20, button: 17 } as const;
/** Android minimum touch target. */
export const minTouch = 48;
