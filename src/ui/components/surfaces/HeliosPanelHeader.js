import { HeliosElement } from '../../core/HeliosElement.js';
import { icon, setIcon } from '../../core/icons.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosTabBar } from '../bars/HeliosTabBar.js';
import { panelHeaderStyles } from './HeliosPanelHeader.styles.js';

/**
 * @typedef {object} PanelActionSpec
 * @property {string} id
 * @property {string} icon - An icon name.
 * @property {string} label - The accessible name: "Close Scene & effects".
 * @property {string} [hint] - The tooltip, when it differs from the name: "Close".
 * @property {boolean | null} [expanded] - Whether the content of a disclosure button is visible.
 * @property {boolean | null} [pressed] - `true` or `false` makes the button a toggle.
 * @property {boolean} [disabled]
 * @property {boolean} [hidden]
 */

/** The narrowest header that may put title, tabs and actions on one line. */
const INLINE_MIN = 580;

/** What a press in the header must not start a drag from. */
const NOT_A_HANDLE = 'button, a, input, select, textarea, [role="button"], [role="tab"], .helios-button, .helios-bar, .helios-panel-header__actions';

/**
 * The header of a panel: what the panel is (a grip, an icon, a title), its
 * tabs, and its actions. It is also the handle a container drags the panel by.
 *
 * It has two layouts and chooses between them from the rendered sizes of its
 * own parts: `stacked` has the tabs on a line of their own; `inline` has
 * title, tabs and actions on one line, in a header at least 580 pixels wide
 * whose panel allows it (`inlineAllowed`: a top or bottom dock). The title
 * shrinks first, then the tabs lose their labels; the actions keep their size.
 *
 * The header starts nothing: it reports. A press on an action dispatches
 * `helios-action`; a chosen tab dispatches `helios-change`.
 *
 * @public
 * @fires helios-action - `{ id, pressed }` after an action button was pressed.
 * @fires helios-change - `{ value, previous }` from the tab bar, after the user chose a tab.
 * @fires helios-header-layout - `{ layout, previous }` after the layout changed.
 * @example
 * const header = document.createElement('helios-panel-header');
 * header.heading = 'Scene & effects';
 * header.icon = 'scene';
 * header.tabs = [{ id: 'canvas', label: 'Scene', icon: 'scene-tab' }, { id: 'camera', label: 'Camera', icon: 'camera' }];
 * header.actions = [{ id: 'close', icon: 'close', label: 'Close Scene & effects', hint: 'Close' }];
 */
export class HeliosPanelHeader extends HeliosElement {
  static tag = 'helios-panel-header';

  static styles = [panelHeaderStyles];

  static properties = {
    /** The title. */
    heading: { type: String, default: '' },
    /** An icon name, shown before the title. */
    icon: { type: String, default: '' },
    /** Path data for a 24 by 24 view box, drawn in place of a named icon. */
    iconPath: { type: String, attribute: false, default: '' },
    /** The level of the title heading. */
    headingLevel: { type: Number, attribute: 'heading-level', default: 2 },
    /** The tabs, as for `HeliosTabBar`. With fewer than two there is no tab bar. */
    tabs: { type: Array, attribute: 'tabs', default: null },
    /** The id of the selected tab. */
    tab: { type: String, default: '' },
    /** The element the tabs control, or its id. */
    controls: { type: Object, attribute: false, default: null },
    /** The action buttons at the end: `{ id, icon, label, hint?, pressed?, expanded?, disabled?, hidden? }`. */
    actions: { type: Array, attribute: false, default: null },
    /** Whether the one-line layout may be used. The panel sets it in a top or bottom dock on a desktop layout. */
    inlineAllowed: { type: Boolean, attribute: 'inline-allowed', default: false },
    /** Whether a container moves the panel by this header: shows the grip and the grab cursor. */
    movable: { type: Boolean, default: false },
    /** `'full'`, or `'tabs'` to show only the tab bar. */
    mode: { type: String, default: 'full', values: ['full', 'tabs'] },
  };

  #identity = null;
  #grip = null;
  #icon = null;
  #title = null;
  #actions = null;
  #tabBar = null;
  #buttons = new Map();   // action id to its button
  #layout = 'stacked';
  #sizes = null;
  #measured = -1;
  #releaseTooltips = null;
  #fitSoon = frameThrottle(() => this.fit());

  render() {
    this.classList.add('helios-panel-header');
    this.#grip = this.el('span', { class: 'helios-panel-header__grip', 'aria-hidden': 'true' });
    this.#icon = icon('panel', { document: this.ownerDocument });
    this.#icon.classList.add('helios-panel-header__icon');
    this.#title = this.el('div', { class: 'helios-panel-header__title', role: 'heading' });
    this.#identity = this.el('div', { class: 'helios-panel-header__identity' }, this.#grip, this.#icon, this.#title);
    this.#actions = this.el('div', { class: 'helios-panel-header__actions' });
    // Made now and attached when there are two tabs, so that its ids can be named before it shows.
    this.#tabBar = this.el(HeliosTabBar, { class: 'helios-panel-header__tabs', managed: true });
    // The order of the document is the order of the Tab key: actions, then tabs.
    this.append(this.#identity, this.#actions);
    this.setAttribute('data-tab-layout', this.#layout);
  }

  connected() {
    this.listen(this, 'helios-press', (event) => {
      const button = event.target;
      const id = button?.dataset?.actionId;
      if (!id || button.parentNode !== this.#actions) return;
      this.emit('helios-action', { id, pressed: event.detail?.pressed ?? null });
    });
    this.listen(this, 'helios-fit-request', (event) => {
      event.stopPropagation();
      this.requestFit();
    });
    const fonts = this.ownerDocument.fonts;
    if (fonts?.addEventListener) this.listen(fonts, 'loadingdone', () => this.requestFit());
    this.#releaseTooltips = this.context('tooltips')?.delegate(this.#identity) ?? null;
    const view = this.ownerDocument.defaultView;
    this.#measured = -1;
    // The header is as wide as its panel, whatever it shows: only its height follows its layout.
    this.#sizes = new view.ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width === this.#measured) return;
      this.#measured = width;
      this.#fitSoon();
    });
    this.#sizes.observe(this);
  }

  disconnected() {
    this.#sizes?.disconnect();
    this.#sizes = null;
    this.#fitSoon.cancel();
    this.#releaseTooltips?.();
    this.#releaseTooltips = null;
  }

  contextChanged(key) {
    if (key !== 'tooltips' || !this.isConnected) return;
    this.#releaseTooltips?.();
    this.#releaseTooltips = this.context('tooltips')?.delegate(this.#identity) ?? null;
  }

  update(changed) {
    if (changed.has('heading')) this.#title.textContent = this.heading;
    this.#title.setAttribute('aria-level', String(Math.min(6, Math.max(1, Math.round(this.headingLevel) || 2))));
    if (changed.has('icon') || changed.has('iconPath')) {
      const shown = Boolean(this.icon || this.iconPath);
      this.#icon.toggleAttribute('hidden', !shown);
      if (shown) setIcon(this.#icon, this.icon || 'custom', { icons: this.context('registry')?.icons ?? null, path: this.iconPath || null });
    }
    this.#grip.hidden = !this.movable;
    this.toggleAttribute('data-movable', this.movable);
    this.setAttribute('data-mode', this.mode);
    this.#identity.hidden = this.mode === 'tabs';
    this.#actions.hidden = this.mode === 'tabs';
    if (changed.has('actions')) this.#syncActions();
    if (changed.has('tabs') || changed.has('tab') || changed.has('heading') || changed.has('controls')) this.#syncTabs();
    this.requestFit();
  }

  /** `'stacked'` or `'inline'`. Also the attribute `data-tab-layout`. @returns {'stacked' | 'inline'} */
  get layout() {
    return this.#layout;
  }

  /** The tab bar, or `null` when there are fewer than two tabs. @returns {HeliosTabBar | null} */
  get tabBar() {
    return this.#tabBar?.parentNode === this ? this.#tabBar : null;
  }

  /**
   * The `id` attribute of the button of a tab, also before the tab is drawn:
   * the panel's content names it with `aria-labelledby`.
   * @param {string} id - A tab id.
   * @returns {string}
   */
  tabElementId(id) {
    this.prepare();
    return this.#tabBar.tabElementId(id);
  }

  /** The element of the title. A panel is named by it. @returns {HTMLElement} */
  get titleElement() {
    this.prepare();
    return this.#title;
  }

  /**
   * The element that holds the action buttons. A host may append a button of
   * its own: the header keeps its own buttons first, in their order, and the
   * others follow them.
   * @returns {HTMLElement}
   */
  get actionsElement() {
    this.prepare();
    return this.#actions;
  }

  /**
   * The element a container uses as the drag handle of the panel. A press
   * there counts when `canDragFrom(event.target)` says so.
   * @returns {HTMLElement}
   */
  get dragArea() {
    return this;
  }

  /**
   * Whether a press on `target` may start a drag of the panel: anywhere in
   * the header except a button, a tab or the actions.
   * @param {EventTarget | null} target
   * @returns {boolean}
   */
  canDragFrom(target) {
    return Boolean(target?.closest) && this.contains(target) && !target.closest(NOT_A_HANDLE);
  }

  /** The button of an action. @param {string} id @returns {HTMLElement | null} */
  actionElement(id) {
    return this.#buttons.get(id) ?? null;
  }

  /**
   * The height of the first line of the header: the title and the actions,
   * without the line of tabs below them. Reading it measures the header.
   * @returns {number}
   */
  get titleRowHeight() {
    this.prepare();
    const top = this.getBoundingClientRect().top;
    const bottom = Math.max(this.#identity.getBoundingClientRect().bottom, this.#actions.getBoundingClientRect().bottom);
    return Math.max(0, Math.ceil(bottom - top));
  }

  /** Asks for a fit at the next frame. */
  requestFit() {
    if (this.isConnected) this.#fitSoon();
  }

  /**
   * Chooses the layout and whether the tabs show their labels, from the
   * rendered sizes. Runs by itself, at most once per frame, when the width
   * of the header changes, when what it shows changes and when fonts finish
   * loading. Does nothing while the header has no width.
   */
  fit() {
    if (!this.isConnected || !this.clientWidth) return;
    const previous = this.#layout;
    const bar = this.tabBar;
    const fitsBar = bar && bar.display === 'auto';
    const wide = this.mode === 'full' && this.inlineAllowed && this.clientWidth >= INLINE_MIN;
    this.#setLayout(wide ? 'inline' : 'stacked');
    if (fitsBar) bar.setCompact(false);
    if (wide && this.scrollWidth > this.clientWidth) {
      if (fitsBar) bar.setCompact(true);
      // Still too wide with icons only: the tabs get their own line.
      if (this.scrollWidth > this.clientWidth) this.#setLayout('stacked');
    }
    if (this.#layout === 'stacked' && fitsBar) {
      bar.setCompact(false);
      bar.setCompact(bar.overflowing);
    }
    // A title that is cut shows its full text in a tooltip.
    const cut = this.#title.scrollWidth > this.#title.clientWidth + 1;
    if (cut) {
      this.#title.setAttribute('data-helios-tooltip', this.heading);
      this.#title.setAttribute('data-helios-tooltip-kind', 'hint');
    } else if (this.#title.hasAttribute('data-helios-tooltip')) {
      this.#title.removeAttribute('data-helios-tooltip');
      this.#title.removeAttribute('data-helios-tooltip-kind');
    }
    if (this.#layout !== previous) this.emit('helios-header-layout', { layout: this.#layout, previous });
  }

  #setLayout(layout) {
    if (this.#layout === layout) return;
    this.#layout = layout;
    this.setAttribute('data-tab-layout', layout);
  }

  // Buttons are kept by id: a changed list creates and removes only what differs.
  #syncActions() {
    const seen = new Set();
    let cursor = null;
    for (const action of this.actions ?? []) {
      if (!action?.id || seen.has(action.id) || action.hidden) continue;
      seen.add(action.id);
      let button = this.#buttons.get(action.id);
      if (!button) {
        button = this.el(HeliosIconButton, { size: 'header', label: action.label, dataset: { actionId: action.id } });
        this.#buttons.set(action.id, button);
      }
      button.icon = action.icon ?? '';
      button.label = action.label ?? '';
      button.hint = action.hint ?? '';
      button.pressed = action.pressed ?? null;
      button.expanded = action.expanded ?? null;
      button.disabled = Boolean(action.disabled);
      const expected = cursor ? cursor.nextElementSibling : this.#actions.firstElementChild;
      if (expected !== button) {
        if (cursor) cursor.after(button);
        else this.#actions.prepend(button);
      }
      cursor = button;
    }
    for (const [id, button] of this.#buttons) {
      if (seen.has(id)) continue;
      button.remove();
      this.#buttons.delete(id);
    }
  }

  #syncTabs() {
    const shown = (this.tabs ?? []).filter((tab) => tab && !tab.hidden);
    if (shown.length < 2) {
      // A panel with one view has no tab list at all.
      this.#tabBar.remove();
      return;
    }
    const bar = this.#tabBar;
    bar.label = this.heading;
    bar.tabs = this.tabs;
    if (this.tab) bar.value = this.tab;
    bar.controls = this.controls;
    if (bar.parentNode !== this) this.append(bar);
  }
}
