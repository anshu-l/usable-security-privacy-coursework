/**
 * Page shell shared by all pages: finds the mount point and builds the header.
 */
import { el } from '../../shared/el';
import { STRINGS } from '../../shared/strings.en';

/** Returns the #app element, or throws if the HTML shell is broken. */
export function getMountPoint(): HTMLElement {
  const root = document.getElementById('app');
  if (!root) {
    throw new Error('Missing #app mount point');
  }
  return root;
}

/** Product name + privacy badge. The "How this works" link is only shown on the Check page. */
export function renderHeader(options: { howLinkHref?: string }): HTMLElement {
  return el('header', { class: 'site-header' }, [
    el('p', { class: 'site-name' }, [STRINGS.app.name]),
    el('p', { class: 'privacy-badge' }, [STRINGS.app.badge]),
    options.howLinkHref === undefined
      ? null
      : el('a', { class: 'how-link', href: options.howLinkHref }, [STRINGS.app.howLink]),
  ]);
}
