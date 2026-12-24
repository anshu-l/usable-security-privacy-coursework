// Public API of @pixelproof/wm-core. The app (app/) and the harness (harness/)
// code against these signatures ONLY. The implementation lives in the other
// files of this package. Spec: docs/PRD.md section 8, spec/CONTRACTS.md 4-5.
//
// Rules: no React, no Skia, no Node built-ins in src/. Pure TypeScript on
// typed arrays so it runs on Hermes and in Node unchanged.

/** 8-bit sRGB RGBA, row-major, length = width * height * 4, orientation already applied. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export type SchemeId = 'A' | 'B'; // A = DCT-DWT threshold (paper), B = DCT-DWT QIM on luminance

/** Platform codec injected by the caller: Skia on the phone, CanvasKit/sharp in the harness. */
export interface Codec {
  /** Decode bytes to RGBA with EXIF orientation applied and sRGB output. */
  decode(bytes: Uint8Array): Promise<RgbaImage>;
  /** Encode RGBA to JPEG at quality 1-100 (no metadata). */
  encodeJpeg(img: RgbaImage, quality: number): Promise<Uint8Array>;
  /** Area-average / high-quality resize so the long edge equals longEdge (no-op if already smaller). */
  resizeLongEdge(img: RgbaImage, longEdge: number): Promise<RgbaImage>;
}

export interface EmbedOptions {
  scheme?: SchemeId;      // default DEFAULT_SCHEME
  rung: number;           // index into the scheme's strength ladder
}

export interface DetectResult {
  found: boolean;
  photoId: string | null;   // 16 lowercase hex when found
  version: number | null;
  scheme: SchemeId | null;
  rung: number | null;
  bitErrorRate: number | null; // raw per-slot error rate vs re-encoded codeword, 0..1
  /** Scheme B: effective gain of the winning lattice (1 = unedited; 0.8 = darkened 20%). Additive field. */
  gain?: number | null;
}

export type ProtectStage = 'prepare' | 'embed' | 'encode' | 'verify-exact' | 'verify-whatsapp' | 'done';

export interface ProtectOptions {
  scheme?: SchemeId;
  outputQuality?: number;        // default 92
  maxRounds?: number;            // default 4
  whatsappSim?: { longEdge: number; quality: number }; // default { longEdge: 1600, quality: 60 }
  maxLongEdge?: number;          // default 4096
  minPsnrDb?: number;            // default 40, mark's own cost vs unmarked same-quality JPEG
  onProgress?: (stage: ProtectStage, round: number) => void;
}

export interface ProtectResult {
  ok: boolean;                   // false => "Photo is hard to protect"
  bytes: Uint8Array | null;      // final JPEG bytes (sign THESE)
  width: number;
  height: number;
  rung: number | null;
  rounds: number;
  psnrDb: number | null;
  reason?: 'too-small' | 'not-detectable' | 'quality-floor';
}

export interface MetadataSummary { format: 'jpeg' | 'png' | 'webp' | 'heic' | 'unknown'; hasExif: boolean; hasGps: boolean; make: string | null; model: string | null; }

// Implementations. Kept as re-exports here so `import { embed } from '.../api'`
// and `from '@pixelproof/wm-core'` (src/index.ts) give the same functions.
export { WM_VERSION, DEFAULT_SCHEME, WORK_SIZE, MIN_SHORT_EDGE } from './constants';
export { embed, detect } from './watermark';
/** Full protect pipeline with the two-way verify loop (PRD 8, step 10). Yields between stages. */
export { protect } from './protect';
export { dhash64, hamming64, applyOrientation, photoIdFromBytes, psnr } from './image';
/**
 * estimateJpegQuality: IJG quality 1-100 from the DQT luma table, or null if not a JPEG with one.
 * readExifOrientation: EXIF orientation 1-8 (1 when absent).
 * readMetadata: format sniffing + EXIF Make/Model/GPS presence. Never throw.
 */
export { estimateJpegQuality, readExifOrientation, readMetadata } from './meta';
