/**
 * Image-quality flags that make the detectors less reliable (SPEC §7.3).
 *
 *  - too_small:          shorter side under 256 px.
 *  - heavily_compressed: JPEG quality estimate under 60 (method below).
 *  - likely_screenshot:  no camera EXIF AND (the size matches a common phone/computer screen,
 *                        either orientation, OR it is a PNG with exactly a screen's aspect ratio).
 *
 * JPEG quality estimate: libjpeg (IJG) builds its luminance table from the standard table
 * (JPEG Annex K) scaled by S % (S = 5000/q for q < 50, else 200 − 2q), rounded and clamped
 * to 1–255. We rebuild libjpeg's table for every quality 1–100 and pick the quality whose
 * table is closest to the file's (smallest total absolute difference). This is exact for
 * libjpeg-made files (most software and messaging apps), including low qualities where
 * values clamp at 255, and gives a sensible "equivalent quality" for other encoders.
 * Documented in DECISIONS D-026.
 */
import { STRINGS } from '../shared/strings.en';
import { ParseError } from './formats/bytes';
import { jpegQuantTables, readJpegStructure } from './formats/jpeg';
import type { ImageFormat } from './intake';

export type QualityFlag = 'too_small' | 'heavily_compressed' | 'likely_screenshot';

export interface QualityReport {
  readonly flags: readonly { readonly flag: QualityFlag; readonly reason: string }[];
  readonly reliability: 'normal' | 'reduced';
  /** Estimated JPEG quality 1–100, or null (not a JPEG, or no readable table). */
  readonly jpegQuality: number | null;
}

export const MIN_SHORT_SIDE = 256;
export const HEAVY_COMPRESSION_BELOW = 60;

/** JPEG Annex K standard luminance quantisation table, in natural (row-major) order. */
const IJG_LUMINANCE = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51,
  87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99,
] as const;

/** The luminance table libjpeg writes for quality q (jcparam.c, baseline tables). */
export function ijgTable(quality: number): number[] {
  const scale = quality < 50 ? Math.floor(5000 / quality) : 200 - quality * 2;
  return IJG_LUMINANCE.map((v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

/**
 * JPEG files store tables in zigzag order: file position k holds natural index
 * ZIGZAG_TO_NATURAL[k] (libjpeg's jpeg_natural_order).
 */
export const ZIGZAG_TO_NATURAL = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55,
  62, 63,
] as const;

/** libjpeg's table for each quality 1–100, in file (zigzag) order. */
const IJG_TABLES_ZIGZAG: readonly (readonly number[])[] = Array.from({ length: 100 }, (_, i) => {
  const natural = ijgTable(i + 1);
  return ZIGZAG_TO_NATURAL.map((n) => natural[n] ?? 0);
});

/** Estimated IJG quality (1–100) from a luminance table of 64 values in file (zigzag) order. */
export function estimateJpegQuality(table: readonly number[]): number | null {
  if (table.length !== 64 || table.some((v) => !Number.isFinite(v) || v < 1)) return null;
  let best = 1;
  let bestDistance = Infinity;
  // Scan from high to low quality so ties resolve to the higher quality.
  for (let q = 100; q >= 1; q--) {
    const reference = IJG_TABLES_ZIGZAG[q - 1] ?? [];
    let distance = 0;
    for (let i = 0; i < 64; i++) distance += Math.abs((table[i] ?? 0) - (reference[i] ?? 0));
    if (distance < bestDistance) {
      bestDistance = distance;
      best = q;
    }
  }
  return best;
}

/** Estimated quality of a JPEG file from its luminance table (id 0), or null. */
export function jpegQualityOf(bytes: Uint8Array): number | null {
  try {
    const table = jpegQuantTables(bytes, readJpegStructure(bytes)).get(0);
    return table ? estimateJpegQuality(table) : null;
  } catch (error) {
    if (error instanceof ParseError) return null;
    throw error;
  }
}

/** Common screen sizes in pixels (width × height, portrait or landscape both accepted). */
export const SCREEN_SIZES: readonly (readonly [number, number])[] = [
  // iPhone
  [750, 1334], [828, 1792], [1125, 2436], [1242, 2688], [1080, 1920], [1170, 2532], [1284, 2778],
  [1179, 2556], [1290, 2796], [1206, 2622], [1320, 2868], [1242, 2208],
  // Android
  [720, 1600], [1080, 2340], [1080, 2400], [1080, 2280], [1440, 3200], [1440, 3088], [1440, 2960], [1440, 3120],
  // iPad
  [1620, 2160], [1640, 2360], [1668, 2388], [2048, 2732], [1536, 2048], [1668, 2224],
  // Mac and PC
  [1280, 800], [1440, 900], [1680, 1050], [1920, 1200], [2560, 1600], [2880, 1800], [2560, 1664], [2880, 1864],
  [2940, 1912], [3024, 1964], [3456, 2234], [1470, 956], [1512, 982], [1728, 1117], [1366, 768], [1536, 864],
  [1600, 900], [1920, 1080], [2560, 1440], [3840, 2160], [5120, 2880],
];

const gcd = (a: number, b: number): number => {
  let x = a;
  let y = b;
  while (y !== 0) [x, y] = [y, x % y];
  return x;
};

/** "short:long" in lowest terms, so orientation doesn't matter. */
function ratioKey(width: number, height: number): string {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  const d = gcd(short, long);
  return `${String(short / d)}:${String(long / d)}`;
}
const sizeKey = (width: number, height: number): string => `${String(Math.min(width, height))}x${String(Math.max(width, height))}`;

const SCREEN_SIZE_KEYS: ReadonlySet<string> = new Set(SCREEN_SIZES.map(([w, h]) => sizeKey(w, h)));
const SCREEN_RATIO_KEYS: ReadonlySet<string> = new Set(SCREEN_SIZES.map(([w, h]) => ratioKey(w, h)));

export function isLikelyScreenshot(width: number, height: number, format: ImageFormat, hasCameraExif: boolean): boolean {
  if (hasCameraExif || width < 1 || height < 1) return false;
  if (SCREEN_SIZE_KEYS.has(sizeKey(width, height))) return true;
  return format === 'png' && SCREEN_RATIO_KEYS.has(ratioKey(width, height));
}

export interface QualityInput {
  readonly bytes: Uint8Array;
  readonly format: ImageFormat;
  /** Original (declared) size, before any downscaling for processing. */
  readonly width: number;
  readonly height: number;
  readonly hasCameraExif: boolean;
}

export function assessQuality(input: QualityInput): QualityReport {
  const flags: { flag: QualityFlag; reason: string }[] = [];
  if (Math.min(input.width, input.height) < MIN_SHORT_SIDE) {
    flags.push({ flag: 'too_small', reason: STRINGS.quality.too_small });
  }
  const jpegQuality = input.format === 'jpeg' ? jpegQualityOf(input.bytes) : null;
  if (jpegQuality !== null && jpegQuality < HEAVY_COMPRESSION_BELOW) {
    flags.push({ flag: 'heavily_compressed', reason: STRINGS.quality.heavily_compressed });
  }
  if (isLikelyScreenshot(input.width, input.height, input.format, input.hasCameraExif)) {
    flags.push({ flag: 'likely_screenshot', reason: STRINGS.quality.likely_screenshot });
  }
  return { flags, reliability: flags.length > 0 ? 'reduced' : 'normal', jpegQuality };
}
