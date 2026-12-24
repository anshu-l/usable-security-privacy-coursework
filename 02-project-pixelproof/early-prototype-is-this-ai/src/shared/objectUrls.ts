/**
 * Registry of the blob: URLs this page created (SPEC §7.1 step 5, P2, C2).
 *
 * - el() only accepts a blob: URL for href/src if it was created here, so attacker-supplied
 *   blob: strings (e.g. from metadata or a study pack) can never be used as a link or image.
 * - Every URL created here must be revoked when it is no longer shown; revokeAll() is called
 *   when the page is hidden so image data does not linger in memory.
 */
const created = new Set<string>();

export function createObjectUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob);
  created.add(url);
  return url;
}

export function revokeObjectUrl(url: string): void {
  if (created.delete(url)) {
    URL.revokeObjectURL(url);
  }
}

export function revokeAllObjectUrls(): void {
  for (const url of created) {
    URL.revokeObjectURL(url);
  }
  created.clear();
}

export function isOwnObjectUrl(url: string): boolean {
  return created.has(url);
}
