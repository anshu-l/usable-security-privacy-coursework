/**
 * Small shared building blocks for lab tabs (all text goes through el()).
 */
import { el, type Child } from '../../shared/el';
import { createObjectUrl, revokeObjectUrl } from '../../shared/objectUrls';

export function section(heading: string, children: readonly Child[]): HTMLElement {
  return el('section', { class: 'lab-section' }, [el('h2', {}, [heading]), ...children]);
}

export function statusLine(): HTMLParagraphElement {
  return el('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
}

export function table(headers: readonly string[], rows: readonly (readonly Child[])[]): HTMLTableElement {
  return el('table', { class: 'data-table' }, [
    el('thead', {}, [el('tr', {}, headers.map((h) => el('th', { scope: 'col' }, [h])))]),
    el('tbody', {}, rows.map((row) => el('tr', {}, row.map((cell) => el('td', {}, [cell]))))),
  ]);
}

/**
 * Saves a Blob as a file: a blob: URL created by this page, a temporary <a download> with a
 * safe file name (checked by el()), then the URL is revoked.
 */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = createObjectUrl(blob);
  const link = el('a', { href: url, download: fileName, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    revokeObjectUrl(url);
  }, 10_000);
}
