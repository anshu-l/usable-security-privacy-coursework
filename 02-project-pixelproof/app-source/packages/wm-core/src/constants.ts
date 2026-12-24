// Frozen DSP constants of wm_version 1. Changing any value here changes every
// mark ever embedded, so treat them as part of the wire format (CONTRACTS §4).

import type { SchemeId } from './api';

export const WM_VERSION = 1 as const;
export const WORK_SIZE = 512 as const;
export const MIN_SHORT_EDGE = 512 as const;

/** Top-left DCT block kept for the DWT. */
export const BLOCK_SIZE = 256;
/** Each one-level DWT subband of the block. */
export const SUBBAND_SIZE = 128;
/** cH1 followed by cV1. */
export const SLOT_COUNT = 2 * SUBBAND_SIZE * SUBBAND_SIZE; // 32768

export const VERSION_BITS = 4;
export const ID_BITS = 64;
export const CRC_BITS = 32;
export const PAYLOAD_BITS = VERSION_BITS + ID_BITS + CRC_BITS; // 100
/** Slots per payload bit. */
export const REPETITION = 64;
export const USED_SLOTS = PAYLOAD_BITS * REPETITION; // 6400

// Seeds are ASCII tags so they are easy to recognise in a debugger.
/** xoshiro128** seed for the 100-bit whitening sequence (CONTRACTS §4). */
export const WHITEN_SEED = 0x50585731; // "PXW1"
/** Seed of the Fisher–Yates permutation that maps slots to cH1∪cV1 coefficients. */
export const PERM_SEED = 0x50585031; // "PXP1"
/** Seed of the per-slot QIM dither (scheme B). */
export const DITHER_SEED = 0x50584431; // "PXD1"

/**
 * Scheme A (threshold) ladder of T, in orthonormal-DCT units of the red plane.
 * F = F_RATIO · T. Calibrated by harness/ on the tuning set; see README.
 */
export const LADDER_A: readonly number[] = [10, 13, 16, 20, 24, 28, 32, 40];
export const F_RATIO = 0.25;
/**
 * Scheme A deviation from B3 (needs G1 sign-off): a bit-0 slot whose |c|
 * exceeds T − F by more than A_MAX_MOVE·T is left alone instead of being
 * crushed to T − F. Those few large low-frequency coefficients would
 * otherwise dominate the distortion (≈36 dB PSNR at any T); the repetition
 * code absorbs the resulting slot errors. Infinity = literal B3 behaviour.
 */
export const A_MAX_MOVE = 2;
/** Scheme A soft value |c| − T is clipped to ±A_SOFT_CLIP·T so untouched large slots cannot outvote. */
export const A_SOFT_CLIP = 0.5;

/**
 * Scheme B (dither QIM) ladder of Δ, in orthonormal-DCT units of the Y plane.
 * Calibrated by harness/ on the tuning set; see README.
 */
export const LADDER_B: readonly number[] = [12, 14, 16, 20];

/**
 * Scheme B gain search (detect only, no wire change): effective step range
 * scanned, log-grid spacing, how many non-nominal peaks get a CRC attempt,
 * the minimum lattice-fit score for a peak, and bookkeeping tolerances.
 * FP bound per image = (|LADDER_B| + GAIN_PEAKS) · 2^-32.
 */
export const GAIN_MIN_STEP = 7;
export const GAIN_MAX_STEP = 34;
export const GAIN_GRID = 0.01;
export const GAIN_COARSE_STRIDE = 2;
export const GAIN_PEAKS = 3;
export const GAIN_MIN_SCORE = 0.04;
export const GAIN_SUPPRESS = 3;
export const GAIN_NOMINAL_TOL = 0.004;

/** Candidate photo rectangles tried by detect() when the whole image fails (scheme B). */
export const RESYNC_RECTS = 2;

/** Rungs tried by protect(), one per round, weakest first. */
export const PROTECT_RUNGS_A: readonly number[] = [3, 5, 6, 7];
export const PROTECT_RUNGS_B: readonly number[] = [0, 1, 2, 3];

/**
 * protect() accepts a rung before the last one only if the simulated WhatsApp
 * copy decodes with a raw slot error rate at or below this, leaving margin for
 * real pipelines that are harsher than the on-phone simulation. The last
 * round accepts any correct decode.
 */
export const VERIFY_MAX_BER = 0.12;

/** Chosen by the S3 harness run (PRD 8 rule); see harness/REPORT.md. */
export const DEFAULT_SCHEME: SchemeId = 'B';

export const DEFAULT_OUTPUT_QUALITY = 92;
export const DEFAULT_MAX_ROUNDS = 4;
export const DEFAULT_MAX_LONG_EDGE = 4096;
export const DEFAULT_MIN_PSNR_DB = 40;
export const DEFAULT_WHATSAPP_SIM = { longEdge: 1600, quality: 60 } as const;

/** Rec. 601 luma weights used for scheme B, dHash and SSIM. */
export const LUMA_R = 0.299;
export const LUMA_G = 0.587;
export const LUMA_B = 0.114;
