/**
 * Component style sheets. A sheet is written with `css` and adopted into the
 * document or shadow root an element lives in. No `<style>` element is created,
 * so a strict Content Security Policy needs no `style-src 'unsafe-inline'`.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 5.
 */
import { baseStylesText } from '../theme/base.styles.js';
import { themeSheetFor } from '../theme/Theme.js';

const SHEETS = Symbol('helios.styles');
const adopted = new WeakMap();

/**
 * A style sheet that is created on first use, once per document.
 */
export class StyleHolder {
  #text;
  #sheets = new WeakMap();

  /** @param {string} text */
  constructor(text) {
    this.#text = text;
  }

  /** The CSS source. @returns {string} */
  get text() { return this.#text; }

  /**
   * The constructable sheet for a document. `null` where they do not exist (Node).
   * @param {Document} doc
   * @returns {CSSStyleSheet | null}
   */
  sheetFor(doc) {
    const Sheet = doc?.defaultView?.CSSStyleSheet ?? globalThis.CSSStyleSheet;
    if (!doc || typeof Sheet !== 'function') return null;
    let sheet = this.#sheets.get(doc);
    if (!sheet) {
      sheet = new Sheet();
      sheet.replaceSync(this.#text);
      this.#sheets.set(doc, sheet);
    }
    return sheet;
  }
}

/**
 * Writes a style sheet.
 * @example
 * export const switchStyles = css`
 *   .helios-switch { display: inline-flex; color: var(--helios-ui-fg); }
 * `;
 * @param {TemplateStringsArray | string} strings
 * @param {...unknown} values
 * @returns {StyleHolder}
 */
/* #__NO_SIDE_EFFECTS__ */
export function css(strings, ...values) {
  if (typeof strings === 'string') return new StyleHolder(strings);
  let text = '';
  strings.forEach((part, index) => {
    text += part;
    if (index < values.length) text += values[index] instanceof StyleHolder ? values[index].text : String(values[index]);
  });
  return new StyleHolder(text);
}

/** The rules shared by every theme, as a sheet. */
export const baseStyles = new StyleHolder(baseStylesText);

function classSheets(Class) {
  if (Object.hasOwn(Class, SHEETS)) return Class[SHEETS];
  const parent = Object.getPrototypeOf(Class);
  const list = typeof parent === 'function' && parent.prototype ? [...classSheets(parent)] : [];
  if (Object.hasOwn(Class, 'styles')) {
    for (const holder of [Class.styles ?? []].flat()) {
      if (holder && !list.includes(holder)) list.push(holder);
    }
  }
  Object.defineProperty(Class, SHEETS, { value: list });
  return list;
}

function knownSheets(root) {
  let known = adopted.get(root);
  if (!known) {
    known = new Set();
    adopted.set(root, known);
  }
  return known;
}

/**
 * Adopts the theme sheet, the base sheet and the sheets of a class and its
 * ancestors (base first) into a document or shadow root. Sheets are added once
 * and never removed.
 * @param {Document | ShadowRoot} root - `element.getRootNode()`.
 * @param {Function} [Class] - An element class; without it only the theme and base sheets are adopted.
 */
export function adoptStyles(root, Class = null) {
  if (!root || !('adoptedStyleSheets' in root)) return;
  const doc = root.nodeType === 9 ? root : root.ownerDocument;
  const known = knownSheets(root);
  const wanted = [];
  if (!known.has(baseStyles)) {
    const theme = themeSheetFor(doc);
    if (theme) wanted.push(theme);
    const base = baseStyles.sheetFor(doc);
    if (base) wanted.push(base);
    known.add(baseStyles);
  }
  for (const holder of Class ? classSheets(Class) : []) {
    if (known.has(holder)) continue;
    known.add(holder);
    const sheet = holder.sheetFor(doc);
    if (sheet) wanted.push(sheet);
  }
  if (wanted.length) root.adoptedStyleSheets = [...root.adoptedStyleSheets, ...wanted];
}

/**
 * Adopts single sheets into a document or shadow root, once each: for the
 * sheet of something that is not an element class (the scroll hints), and for
 * a shadow root that holds layout boxes only and needs neither the theme sheet
 * nor the base sheet.
 * @param {Document | ShadowRoot} root
 * @param {StyleHolder[]} holders
 */
export function adoptSheets(root, holders) {
  if (!root || !('adoptedStyleSheets' in root)) return;
  const doc = root.nodeType === 9 ? root : root.ownerDocument;
  const known = knownSheets(root);
  const wanted = [];
  for (const holder of holders) {
    if (!holder || known.has(holder)) continue;
    known.add(holder);
    const sheet = holder.sheetFor(doc);
    if (sheet) wanted.push(sheet);
  }
  if (wanted.length) root.adoptedStyleSheets = [...root.adoptedStyleSheets, ...wanted];
}
