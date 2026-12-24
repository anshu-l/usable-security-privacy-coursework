// Screenshot rule (PRD 6, FR-05): warn when the name says "Screenshot", or
// when it is a PNG without camera EXIF whose size matches a phone screen.
// The warning never blocks protection.

const PHONE_SCREENS: [number, number][] = [
  [720, 1280], [720, 1520], [720, 1600], [750, 1334], [828, 1792],
  [1080, 1920], [1080, 2160], [1080, 2220], [1080, 2280], [1080, 2340], [1080, 2400],
  [1080, 2408], [1080, 2412], [1080, 2460], [1080, 2520], [1170, 2532], [1179, 2556],
  [1220, 2712], [1242, 2208], [1242, 2688], [1260, 2800], [1284, 2778], [1290, 2796],
  [1440, 2560], [1440, 2960], [1440, 3040], [1440, 3088], [1440, 3120], [1440, 3200],
];

export function isPhoneScreenSize(width: number, height: number): boolean {
  const s = Math.min(width, height);
  const l = Math.max(width, height);
  return PHONE_SCREENS.some(([a, b]) => a === s && b === l);
}

export function looksLikeScreenshot(input: {
  fileName: string | null;
  format: string;
  hasCameraExif: boolean;
  width: number;
  height: number;
}): boolean {
  if (input.fileName && /screen[\s_-]?shot/i.test(input.fileName)) return true;
  return input.format === 'png' && !input.hasCameraExif && isPhoneScreenSize(input.width, input.height);
}
