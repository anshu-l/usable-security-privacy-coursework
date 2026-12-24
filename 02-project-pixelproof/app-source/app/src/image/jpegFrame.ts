// Reads the stored (pre-orientation) frame size from a JPEG's SOFn marker.
// Used only to tell whether the decoder already applied EXIF orientation.

export function jpegFrameSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (i + 9 > bytes.length) return null;
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      return { width, height };
    }
    if (marker === 0xda || marker === 0xd9) return null;
    i += 2 + len;
  }
  return null;
}

/** Orientations 5–8 swap width and height. */
export function orientationSwapsAxes(orientation: number): boolean {
  return orientation >= 5 && orientation <= 8;
}

/**
 * Decide whether we must rotate ourselves. For 5–8 the decoded size tells us
 * for sure; for 2–4 we trust the S0 finding in config.
 */
export function needsManualOrientation(
  orientation: number,
  decoded: { width: number; height: number },
  frame: { width: number; height: number } | null,
  decoderAppliesOrientation: boolean,
): boolean {
  if (orientation <= 1 || orientation > 8) return false;
  if (orientationSwapsAxes(orientation) && frame && frame.width !== frame.height) {
    const swapped = decoded.width === frame.height && decoded.height === frame.width;
    return !swapped;
  }
  return !decoderAppliesOrientation;
}
