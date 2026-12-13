/**
 * `PanelStack` of 0.12, as a thin class over `HeliosDisclosure` elements.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 3;
 * docs/ui/spec/04_settings.md, section 6.
 */
import { createElement } from '../core/HeliosElement.js';
import { adoptSheets, adoptStyles } from '../core/styles.js';
import { HeliosDisclosure } from '../components/settings/HeliosDisclosure.js';
import { notice } from './notice.js';
import { compatLayoutStyles } from './compatLayout.styles.js';

// What 0.12 accepted as content: a node, a list of them, or anything that is shown as text.
function contentNodes(doc, content) {
  if (content == null) return [];
  if (Array.isArray(content)) return content.flatMap((entry) => contentNodes(doc, entry));
  if (typeof content === 'object' && typeof content.nodeType === 'number') return [content];
  return [createElement(doc, 'div', { text: String(content) })];
}

/**
 * A column of sections that open and close, each a `HeliosDisclosure`.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-disclosure>` elements
 * in a view, or `<helios-setting-group>` for a titled group.
 * @public
 * @apiSection User Interface
 * @example
 * const stack = new PanelStack({ items: [{ id: 'shading', title: 'Shading', content: rows, collapsed: true }] });
 * panel.body.append(stack.element);
 */
export class PanelStack {
  /**
   * @param {object} [options] - Stack options.
   * @param {Array<{ id: string, title?: string, content?: Node | string, collapsed?: boolean }>} [options.items] - Initial sections, as `add()` takes them.
   * @param {Document} [options.document] - The document the elements are made in. Default: the page's.
   */
  constructor(options = {}) {
    notice('PanelStack', '<helios-disclosure>');
    const doc = options.document ?? globalThis.document;
    adoptStyles(doc);
    adoptSheets(doc, [compatLayoutStyles]);
    /** The element to place in a page. @type {HTMLElement} */
    this.element = createElement(doc, 'div', { class: 'helios-compat-stack' });
    this._document = doc;
    this._items = new Map();
    for (const item of options.items ?? []) this.add(item);
  }

  /**
   * Adds a section at the end.
   * @param {{ id: string, title?: string, content?: Node | string, collapsed?: boolean }} options - `title` is the text of its line (default: the id); `collapsed` starts it closed.
   * @returns {string} The section's id.
   * @throws {Error} When the section has no id, or its id is taken.
   */
  add(options) {
    if (!options?.id) throw new Error('PanelStack.add requires id');
    if (this._items.has(options.id)) throw new Error(`Stack item "${options.id}" already exists`);
    const disclosure = createElement(this._document, HeliosDisclosure, {
      heading: String(options.title ?? options.id),
      open: !options.collapsed,
      dataset: { stackId: String(options.id) },
    }, contentNodes(this._document, options.content));
    this.element.append(disclosure);
    this._items.set(options.id, disclosure);
    return options.id;
  }

  /**
   * The disclosure of a section.
   * @param {string} id
   * @returns {HeliosDisclosure | null}
   */
  item(id) {
    return this._items.get(id) ?? null;
  }

  /**
   * Kept for 0.12 code: the status dot of a section is gone, and the call
   * does nothing. A closed disclosure shows a mark when a setting inside it
   * is changed.
   * @param {string} id
   * @param {string} status
   * @returns {void}
   */
  // eslint-disable-next-line no-unused-vars
  setStatus(id, status) {
    notice('panelStack.setStatus()', '', { ignored: true });
  }

  /**
   * Removes the element and forgets the sections.
   * @returns {void}
   */
  destroy() {
    this.element.remove();
    this._items.clear();
  }
}
