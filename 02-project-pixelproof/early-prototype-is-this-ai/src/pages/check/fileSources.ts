/**
 * Getting one image from the file picker, drag-and-drop or paste (SPEC §4.2 rule 1).
 * - Exactly one file at a time.
 * - Paste: only files in the paste event are read; clipboard text is never read (SPEC C14).
 * - File names and browser-reported types are ignored here; intake checks the bytes.
 */
import type { ErrorCode } from '../../shared/errors';

export type FilePick = { readonly file: File } | { readonly error: ErrorCode };

/** From <input type=file> or a drop: null if nothing was chosen. */
export function pickFromList(files: ArrayLike<File> | null | undefined): FilePick | null {
  if (!files || files.length === 0) return null;
  if (files.length > 1) return { error: 'one_at_a_time' };
  const file = files[0];
  return file ? { file } : null;
}

/** From a paste event's clipboardData. */
export function pickFromClipboard(data: DataTransfer | null): FilePick {
  if (!data) return { error: 'no_image_in_paste' };
  const direct = pickFromList(data.files);
  if (direct) return direct;
  const fromItems: File[] = [];
  for (const item of Array.from(data.items)) {
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) fromItems.push(file);
    }
  }
  return pickFromList(fromItems) ?? { error: 'no_image_in_paste' };
}
