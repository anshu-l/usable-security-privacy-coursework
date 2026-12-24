/**
 * Intake: the first line of defence for files people open (SPEC §7.1, control C4).
 *
 *  1. Refuse empty files and files over 25 MB (before reading them).
 *  2. Identify the type by magic bytes only, never by file name or browser-reported type.
 *     JPEG, PNG and WebP are accepted; HEIC gets a specific tip; everything else is refused.
 *  3. Read the declared width/height from the header BEFORE decoding, and refuse sizes over
 *     12,000 px on a side or 40 million pixels (decompression-bomb protection).
 *  4. Decode with createImageBitmap under a 15 s timeout, check the decoded size agrees
 *     with the header, and downscale to at most 2048 px on the longest side.
 *
 * The file name is never read. Bytes stay in memory only.
 */
import { AppError } from '../shared/errors';
import { matchesAscii, ParseError } from './formats/bytes';
import { isJpeg, jpegFrameSize, readJpegStructure } from './formats/jpeg';
import { isPng, pngSize } from './formats/png';
import { isWebp, readWebpStructure, webpSize } from './formats/webp';

export const INTAKE_LIMITS = {
  maxBytes: 25 * 1024 * 1024,
  maxSide: 12_000,
  maxPixels: 40_000_000,
  decodeTimeoutMs: 15_000,
  processingMaxSide: 2048,
} as const;

export type ImageFormat = 'jpeg' | 'png' | 'webp';

export const MIME_TYPES: Readonly<Record<ImageFormat, string>> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** ISO-BMFF brands used by HEIC/HEIF photos (iPhone). AVIF uses 'avif'/'avis' instead. */
const HEIC_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);

/** Identifies the format from the first bytes. 'heic' is recognised only to give a tip. */
export function sniffFormat(bytes: Uint8Array): ImageFormat | 'heic' | null {
  if (isJpeg(bytes)) return 'jpeg';
  if (isPng(bytes)) return 'png';
  if (isWebp(bytes)) return 'webp';
  if (bytes.length >= 12 && matchesAscii(bytes, 4, 'ftyp')) {
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    if (HEIC_BRANDS.has(brand)) {
      // mif1/msf1 are generic HEIF brands also used by AVIF; check the compatible brands.
      const header = String.fromCharCode(...bytes.subarray(8, Math.min(bytes.length, 64)));
      return (brand === 'mif1' || brand === 'msf1') && /avi[fs]/.test(header) ? null : 'heic';
    }
  }
  return null;
}

export interface DeclaredSize {
  readonly width: number;
  readonly height: number;
}

/** Width/height declared in the file header, or null if missing/unreadable. Never decodes. */
export function readDeclaredSize(bytes: Uint8Array, format: ImageFormat): DeclaredSize | null {
  try {
    if (format === 'png') return pngSize(bytes);
    if (format === 'webp') return webpSize(bytes, readWebpStructure(bytes));
    const structure = readJpegStructure(bytes);
    const frame = jpegFrameSize(bytes, structure);
    // More than one frame header (hierarchical JPEG) is refused: ambiguous size.
    if (!frame || frame.frames !== 1) return null;
    return { width: frame.width, height: frame.height };
  } catch (error) {
    if (error instanceof ParseError) return null;
    throw error;
  }
}

/** Throws the right AppError if the declared size is missing or too large. */
export function checkDeclaredSize(size: DeclaredSize | null): DeclaredSize {
  if (!size || size.width < 1 || size.height < 1) throw new AppError('dimensions_missing');
  const { maxSide, maxPixels } = INTAKE_LIMITS;
  if (size.width > maxSide || size.height > maxSide || size.width * size.height > maxPixels) {
    throw new AppError('dimensions_too_large');
  }
  return size;
}

export interface AcceptedFile {
  /** The file's bytes, in memory only (for metadata and quality checks). */
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly format: ImageFormat;
  readonly declared: DeclaredSize;
}

/** Steps 1–3: validates a file without decoding it. The file name is never read. */
export async function acceptFile(file: Blob): Promise<AcceptedFile> {
  if (file.size === 0) throw new AppError('empty_file');
  if (file.size > INTAKE_LIMITS.maxBytes) throw new AppError('too_large');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) throw new AppError('empty_file');
  if (bytes.length > INTAKE_LIMITS.maxBytes) throw new AppError('too_large');
  const format = sniffFormat(bytes);
  if (format === 'heic') throw new AppError('heic');
  if (format === null) throw new AppError('unsupported_format');
  return { bytes, format, declared: checkDeclaredSize(readDeclaredSize(bytes, format)) };
}

// ---------------------------------------------------------------------------
// Step 4: decoding
// ---------------------------------------------------------------------------

export interface DecodeDeps {
  readonly createImageBitmap: (image: ImageBitmapSource, options?: ImageBitmapOptions) => Promise<ImageBitmap>;
  /** Downscales a bitmap (default: OffscreenCanvas). Must not close its input. */
  readonly scale: (bitmap: ImageBitmap, width: number, height: number) => Promise<ImageBitmap>;
  readonly timeoutMs: number;
}

async function scaleWithCanvas(bitmap: ImageBitmap, width: number, height: number): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new AppError('decode_failed');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  return Promise.resolve(canvas.transferToImageBitmap());
}

export function defaultDecodeDeps(): DecodeDeps {
  return {
    createImageBitmap: (image, options) => createImageBitmap(image, options),
    scale: scaleWithCanvas,
    timeoutMs: INTAKE_LIMITS.decodeTimeoutMs,
  };
}

/** Size after limiting the longest side to `maxSide` (never upscales). */
export function processingSize(width: number, height: number, maxSide: number = INTAKE_LIMITS.processingMaxSide): DeclaredSize {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const scale = maxSide / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Decodes an accepted file and returns a bitmap no larger than 2048 px on its longest side.
 * The decode can't be cancelled, so on timeout its late result is closed when it arrives.
 */
export async function decodeAccepted(accepted: AcceptedFile, deps: DecodeDeps = defaultDecodeDeps()): Promise<ImageBitmap> {
  // The Blob's type comes from the magic bytes, not from the file.
  const blob = new Blob([accepted.bytes], { type: MIME_TYPES[accepted.format] });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const decoding = deps.createImageBitmap(blob, {
    imageOrientation: 'from-image',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new AppError('decode_timeout'));
    }, deps.timeoutMs);
  });

  let bitmap: ImageBitmap;
  try {
    bitmap = await Promise.race([decoding, timeout]);
  } catch (error) {
    if (error instanceof AppError && error.code === 'decode_timeout') {
      decoding.then((late) => { late.close(); }, () => undefined);
      throw error;
    }
    throw new AppError('decode_failed', { cause: error });
  } finally {
    clearTimeout(timer);
  }

  // The decoder must agree with the header (rotation by EXIF orientation may swap sides).
  const { width, height } = accepted.declared;
  const matches =
    (bitmap.width === width && bitmap.height === height) || (bitmap.width === height && bitmap.height === width);
  if (!matches) {
    bitmap.close();
    throw new AppError('decode_failed');
  }

  const target = processingSize(bitmap.width, bitmap.height);
  if (target.width === bitmap.width && target.height === bitmap.height) return bitmap;
  try {
    return await deps.scale(bitmap, target.width, target.height);
  } finally {
    bitmap.close();
  }
}
