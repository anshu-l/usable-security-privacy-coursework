// Entry point of @pixelproof/wm-core. The stable surface is ./api; the extra
// exports below are for the harness, tests and debugging screens.

export * from './api';
export {
  A_MAX_MOVE, A_SOFT_CLIP, BLOCK_SIZE, DEFAULT_WHATSAPP_SIM, DITHER_SEED, F_RATIO, GAIN_PEAKS, LADDER_A, LADDER_B, PAYLOAD_BITS, PERM_SEED, PROTECT_RUNGS_A, PROTECT_RUNGS_B,
  REPETITION, SLOT_COUNT, SUBBAND_SIZE, USED_SLOTS, VERIFY_MAX_BER, WHITEN_SEED,
} from './constants';
export { flattenAlpha, ssim } from './image';
export { buildCodeword, isValidPhotoId, parseCodeword, whiten, whiteningBits } from './payload';
export { crc32 } from './crc32';
export { prngBits, seededPermutation, splitmix32, xoshiro128ss } from './prng';
export { dct1d, dct2, dct2Block, idct1d, idct2, idct2Padded } from './dct';
export { dwt1d, dwt2, idwt1d, idwt2 } from './dwt';
export { areaPlane } from './resample';
export { findPhotoRects, refineRect, type Rect } from './resync';
export {
  TooSmallError, analyzePlane, gainCandidates, detectDetailed, ladder, modulate, readSlots, slotTables, softValue, workingPlane,
  type DetectDetail, type DetectOptions, type RungTrace,
} from './watermark';
