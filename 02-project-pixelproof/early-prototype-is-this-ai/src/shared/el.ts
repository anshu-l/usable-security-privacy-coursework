/**
 * Safe DOM building (SPEC §5.2, control C2).
 *
 * This is the ONLY module allowed to call setAttribute (enforced by ESLint).
 * - Text is only ever added as Text nodes / textContent, never parsed as HTML.
 * - Tags and attributes come from allowlists. Event-handler attributes (on*), style,
 *   srcdoc, srcset, formaction, target etc. are impossible to set.
 * - href/src accept only same-origin paths, #fragments, or blob: URLs this page created.
 *
 * Tag and attribute NAMES always come from our own code, so a disallowed name is a
 * programming error and throws. Attribute VALUES may be hostile and are validated.
 */
import { isOwnObjectUrl } from './objectUrls';

const ALLOWED_TAGS = [
  'a', 'abbr', 'article', 'aside', 'blockquote', 'br', 'button', 'caption', 'code', 'dd',
  'details', 'div', 'dl', 'dt', 'em', 'fieldset', 'figcaption', 'figure', 'footer', 'h1',
  'h2', 'h3', 'h4', 'header', 'hr', 'img', 'input', 'kbd', 'label', 'legend', 'li', 'main',
  'meter', 'nav', 'ol', 'option', 'output', 'p', 'pre', 'progress', 'section', 'select',
  'small', 'span', 'strong', 'summary', 'table', 'tbody', 'td', 'textarea', 'th', 'thead',
  'time', 'tr', 'ul',
] as const;

export type AllowedTag = (typeof ALLOWED_TAGS)[number];

const ALLOWED_TAG_SET: ReadonlySet<string> = new Set(ALLOWED_TAGS);

const ALLOWED_ATTRS: ReadonlySet<string> = new Set([
  'accept', 'alt', 'autocomplete', 'checked', 'class', 'colspan', 'cols', 'datetime',
  'decoding', 'dir', 'disabled', 'download', 'draggable', 'for', 'height', 'hidden', 'href',
  'id', 'inputmode', 'lang', 'loading', 'max', 'maxlength', 'min', 'multiple', 'name', 'open',
  'placeholder', 'readonly', 'required', 'role', 'rows', 'rowspan', 'scope', 'selected',
  'spellcheck', 'src', 'step', 'tabindex', 'title', 'type', 'value', 'webkitdirectory', 'width',
]);

const ARIA_OR_DATA = /^(?:aria|data)-[a-z][a-z0-9-]{0,40}$/;
const URL_ATTRS: ReadonlySet<string> = new Set(['href', 'src']);
const SAFE_DOWNLOAD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MAX_ATTR_LENGTH = 4096;

export type AttrValue = string | number | boolean | null | undefined;
export type Attrs = Readonly<Record<string, AttrValue>>;
export type Child = Node | string | number | null | undefined | false;

export class UnsafeDomError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeDomError';
  }
}

/**
 * True if `value` may be used as href/src: a same-origin relative path, a #fragment,
 * or a blob: URL created by this page. Everything else (http(s) to other origins,
 * javascript:, data:, protocol-relative //host, backslash tricks, control chars) is refused.
 */
export function isSafeUrl(value: string): boolean {
  if (value.length === 0 || value.length > 2048) return false;
  // Whitespace, control characters and backslashes are used to smuggle schemes past parsers.
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x5c) return false;
  }
  if (value.startsWith('blob:')) return isOwnObjectUrl(value);
  if (value.startsWith('#')) return /^#[A-Za-z0-9_-]{0,100}$/.test(value);
  if (value.startsWith('//')) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return false;
  try {
    return new URL(value, document.baseURI).origin === window.location.origin;
  } catch {
    return false;
  }
}

function isAllowedAttrName(name: string): boolean {
  return ALLOWED_ATTRS.has(name) || ARIA_OR_DATA.test(name);
}

/** Sets one attribute after allowlist and value checks. */
export function setSafeAttr(node: Element, name: string, value: AttrValue): void {
  if (!isAllowedAttrName(name)) {
    throw new UnsafeDomError(`Attribute not allowed: ${name}`);
  }
  if (value === null || value === undefined || value === false) {
    node.removeAttribute(name);
    return;
  }
  if (value === true) {
    node.setAttribute(name, '');
    return;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new UnsafeDomError(`Non-finite number for attribute: ${name}`);
  }
  const text = String(value);
  if (text.length > MAX_ATTR_LENGTH) {
    throw new UnsafeDomError(`Attribute value too long: ${name}`);
  }
  if (URL_ATTRS.has(name) && !isSafeUrl(text)) {
    throw new UnsafeDomError(`Unsafe URL refused for attribute: ${name}`);
  }
  if (name === 'download' && !SAFE_DOWNLOAD_NAME.test(text)) {
    throw new UnsafeDomError('Unsafe download file name');
  }
  node.setAttribute(name, text);
}

function toNode(child: Exclude<Child, null | undefined | false>): Node {
  if (typeof child === 'string') return document.createTextNode(child);
  if (typeof child === 'number') return document.createTextNode(String(child));
  return child;
}

/**
 * Creates an element. Strings in `children` always become text, never markup:
 * el('p', {}, ['<img src=x onerror=alert(1)>']) shows those characters literally.
 */
export function el<K extends AllowedTag>(
  tag: K,
  attrs: Attrs = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  if (!ALLOWED_TAG_SET.has(tag)) {
    throw new UnsafeDomError(`Tag not allowed: ${tag}`);
  }
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    setSafeAttr(node, name, value);
  }
  appendChildren(node, children);
  return node;
}

/** Appends children, turning strings/numbers into Text nodes. */
export function appendChildren(parent: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(toNode(child));
  }
}

/** Replaces all children of `parent` (strings become Text nodes). */
export function replaceChildrenSafe(parent: Element, children: readonly Child[]): void {
  parent.replaceChildren();
  appendChildren(parent, children);
}

/** Sets text content. The single sanctioned way to put dynamic text into an existing node. */
export function setText(node: Node, value: string | number): void {
  node.textContent = String(value);
}
