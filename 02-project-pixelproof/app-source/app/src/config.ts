// Tunables that S0/S3 decide. Keep this file free of native imports so the
// pure modules (verify/decide.ts) and Jest can read it.

/** dHash threshold τ in bits (PRD 9, step 5). S3 sets it; starts at 10 of 64. */
export const DHASH_TAU = 11; // measured on WhatsApp-like copies, harness/REPORT.md
/** Aspect ratio must be within 2% of the record for state 2. */
export const ASPECT_TOLERANCE = 0.02;
/** Long-edge cap for decoded photos (PRD 6, memory pitfall). */
export const MAX_LONG_EDGE = 4096;
/** JPEG quality of protected output (PRD 8, step 9). */
export const OUTPUT_QUALITY = 92;
export const API_TIMEOUT_MS = 10_000;
/** Profile shows a note when the phone clock is more than this far off (PRD 12). */
export const CLOCK_SKEW_NOTE_S = 600;
/**
 * S0 picker spike: set true only once the image picker is shown to hand over
 * the original bytes. Until then protect uses the document picker too.
 */
export const IMAGE_PICKER_PRESERVES_BYTES = false;
/**
 * S0 Skia spike: whether Skia's decoder already applies EXIF orientation.
 * Skia's codec image generator honours the EXIF origin, so default true; when
 * false the codec rotates with wm-core applyOrientation. For orientations
 * 5–8 the codec also double-checks using the JPEG frame size.
 */
export const SKIA_APPLIES_EXIF_ORIENTATION = true;
/** A/B wording test (S2): which state-2 headline ships. */
export const STATE2_HEADLINE_VARIANT: 'file_changed' | 'quality_changed' = 'file_changed';
/** Thumbnail long edge for "My protected photos". */
export const THUMB_LONG_EDGE = 256;
/**
 * Accepted email domain for sign-up (the server's ALLOWED_EMAIL_DOMAINS decides;
 * this only shapes the hint text and the typo check). Set at build time.
 */
export const EMAIL_DOMAIN = (process.env.EXPO_PUBLIC_EMAIL_DOMAIN ?? 'iiitd.ac.in').toLowerCase();
