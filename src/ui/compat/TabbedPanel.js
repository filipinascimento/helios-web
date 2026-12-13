/**
 * `TabbedPanel` of 0.12, as a thin class over a `HeliosTabBar` and a content
 * element.
 *
 * Specification: docs/ui/spec/14_compatibility.md, sections 3 and 9;
 * docs/ui/spec/05_panels.md, "Compatibility with TabbedPanel".
 */
import { createElement } from '../core/HeliosElement.js';
import { adoptSheets, adoptStyles } from '../core/styles.js';
import { HeliosTabBar } from '../components/bars/HeliosTabBar.js';
import { notice } from './notice.js';
import { compatLayoutStyles } from './compatLayout.styles.js';

// What 0.12 accepted as content: an element, or anything that is shown as text.
function contentNode(doc, content) {
  if (content?.nodeType === 1) return content;
  return createElement(doc, 'div', { text: content == null ? '' : String(content) });
}

// A 0.12 tab icon is an element. An icon made by the library names itself; any other SVG gives its paths.
function iconOf(icon) {
  if (!icon) return {};
  if (typeof icon === 'string') return { icon };
  const named = icon.dataset?.icon;
  if (named) return { icon: named };
  const path = [...(icon.querySelectorAll?.('path') ?? [])].map((shape) => shape.getAttribute('d') ?? '').join(' ').trim();
  return path ? { iconPath: path } : {};
}

/**
 * A tab bar over a stack of contents, one shown at a time.
 *
 * @deprecated Since 0.13; removed in 1.0. A view declares its tabs and the
 * panel shows a `HeliosTabBar` (docs/ui/spec/15_extending_and_reuse.md,
 * section 6); a host that only wants the bar uses `<helios-tab-bar>`.
 * @public
 * @apiSection User Interface
 * @example
 * const tabs = new TabbedPanel({ tabs: [{ id: 'a', title: 'First', content: first }, { id: 'b', title: 'Second', content: second }] });
 * panel.body.append(tabs.element);
 * tabs.setActive('b');
 */
export class TabbedPanel {
  /**
   * @param {object} [options] - Tab panel options.
   * @param {Array<{ id: string, title?: string, icon?: Element | string, content?: Node | string }>} [options.tabs] - Initial tabs. A tab with an icon shows its title in a tooltip when the bar is narrow, and is named by it.
   * @param {string} [options.activeId] - The tab shown first. Default: the first tab.
   * @param {Node | string} [options.barRight] - Content placed at the end of the bar.
   * @param {(id: string) => void} [options.onActiveChanged] - Called with the id of the tab shown, after each change.
   * @param {string} [options.variant] - Kept for 0.12 code; the bar has one look.
   * @param {Document} [options.document] - The document the elements are made in. Default: the page's.
   */
  constructor(options = {}) {
    notice('TabbedPanel', 'a view with tabs, or <helios-tab-bar>');
    const doc = options.document ?? globalThis.document;
    adoptStyles(doc);
    adoptSheets(doc, [compatLayoutStyles]);
    /** The bar: a `HeliosTabBar`. @type {HeliosTabBar} */
    this.bar = createElement(doc, HeliosTabBar, { class: 'helios-compat-tabs__bar', overflow: 'scroll' });
    /** The end of the bar, for host content. @type {HTMLElement} */
    this.barRight = createElement(doc, 'div', { class: 'helios-compat-tabs__end' });
    /** The element that holds the contents of the tabs. @type {HTMLElement} */
    this.content = createElement(doc, 'div', { class: 'helios-compat-tabs__content' });
    /** The element to place in a page. @type {HTMLElement} */
    this.element = createElement(doc, 'div', { class: 'helios-compat-tabs' },
      [createElement(doc, 'div', { class: 'helios-compat-tabs__head' }, [this.bar, this.barRight]), this.content]);
    this.bar.controls = this.content;
    this._document = doc;
    this._tabs = new Map();
    this._specs = [];
    this._activeId = null;
    this._onActiveChanged = typeof options.onActiveChanged === 'function' ? options.onActiveChanged : null;
    this._onChange = (event) => this.setActive(event.detail?.value);
    this.bar.addEventListener('helios-change', this._onChange);
    if (options.barRight != null) this.barRight.append(contentNode(doc, options.barRight));
    const tabs = options.tabs ?? [];
    for (const tab of tabs) this.addTab(tab);
    if (options.activeId) this.setActive(options.activeId);
    if (!this._activeId && tabs.length) this.setActive(tabs[0].id);
  }

  /**
   * Adds a tab at the end. The first tab added is shown.
   * @param {{ id: string, title?: string, icon?: Element | string, content?: Node | string }} tab
   * @returns {string} The tab's id.
   * @throws {Error} When the tab has no id, or its id is taken.
   */
  addTab(tab) {
    if (!tab?.id) throw new Error('TabbedPanel.addTab requires tab.id');
    if (this._tabs.has(tab.id)) throw new Error(`Tab "${tab.id}" already exists`);
    const id = String(tab.id);
    const panel = createElement(this._document, 'div', {
      class: 'helios-compat-tabs__panel', role: 'tabpanel', hidden: true, dataset: { tabId: id },
      'aria-labelledby': this.bar.tabElementId(id),
    }, [contentNode(this._document, tab.content)]);
    this.content.append(panel);
    this._tabs.set(id, { id, panel });
    this._specs = [...this._specs, { id, label: String(tab.title ?? id), ...iconOf(tab.icon) }];
    this.bar.tabs = this._specs;
    if (!this._activeId) this.setActive(id);
    return id;
  }

  /**
   * Shows a tab, and calls `onActiveChanged`. An unknown id does nothing.
   * @param {string} id
   * @returns {void}
   */
  setActive(id) {
    if (!this._tabs.has(id)) return;
    this._activeId = id;
    if (this.bar.value !== id) this.bar.value = id;
    for (const [tabId, tab] of this._tabs) {
      const active = tabId === id;
      tab.panel.hidden = !active;
      tab.panel.dataset.active = String(active);
    }
    if (!this._onActiveChanged) return;
    try {
      this._onActiveChanged(id);
    } catch (error) {
      console.warn('[HeliosUI][TabbedPanel] Active tab callback failed.', error);
    }
  }

  /**
   * The id of the tab shown.
   * @returns {string | null}
   */
  activeId() {
    return this._activeId;
  }

  /**
   * Removes the element and forgets the tabs.
   * @returns {void}
   */
  destroy() {
    this.bar.removeEventListener('helios-change', this._onChange);
    this.element.remove();
    this._tabs.clear();
    this._specs = [];
    this._activeId = null;
  }
}
