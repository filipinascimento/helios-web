import { icon, setIcon } from '../../core/icons.js';
import { setInternal } from '../../core/properties.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosBar } from './HeliosBar.js';
import { tabBarStyles } from './HeliosTabBar.styles.js';

/**
 * @typedef {object} TabSpec
 * @property {string} id
 * @property {string} label - The name of the tab. Also its accessible name and, when only its icon shows, its tooltip.
 * @property {string} [icon] - An icon name from the registry.
 * @property {string} [iconPath] - Path data for a 24 by 24 view box, in place of a named icon.
 * @property {boolean} [disabled]
 * @property {boolean} [hidden]
 */

/**
 * A tab list that keeps every tab reachable at any width: with labels when
 * they fit, as icons with their names in tooltips when they do not, and
 * scrolling sideways when even the icons do not fit.
 *
 * The bar shows no content: it says which tab is chosen. Whoever owns the
 * content listens to `helios-change` and sets `controls` to the element the
 * tabs control.
 *
 * @public
 * @fires helios-change - `{ value, previous }` after the user chose a tab. Not fired by setting `value`.
 * @example
 * const tabs = document.createElement('helios-tab-bar');
 * tabs.label = 'Scene';
 * tabs.tabs = [{ id: 'canvas', label: 'Scene', icon: 'scene-tab' }, { id: 'camera', label: 'Camera', icon: 'camera' }];
 * tabs.addEventListener('helios-change', (event) => show(event.detail.value));
 */
export class HeliosTabBar extends HeliosBar {
  static tag = 'helios-tab-bar';

  static styles = [tabBarStyles];

  static role = 'tablist';

  static wrapFocus = true;

  static properties = {
    /** The tabs: `{ id, label, icon?, iconPath?, disabled?, hidden? }`. */
    tabs: { type: Array, attribute: 'tabs', default: null },
    /** The id of the selected tab. Default: the first tab that can be chosen. */
    value: { type: String, default: '' },
    /** `'auto'` hides the labels when they do not fit; `'labels'` and `'icons'` fix what shows. */
    display: { type: String, default: 'auto', values: ['auto', 'labels', 'icons'] },
    /** The element the tabs control, or its id. Written as `aria-controls` on each tab. */
    controls: { type: Object, attribute: 'controls', default: null },
    /** Whether the labels are hidden now. Decided by the bar when `display` is `auto`. */
    compact: { type: Boolean, attribute: 'data-icons-only', default: false },
    /**
     * Set by a container that decides the layout together with the bar (the
     * panel header): the bar then does not fit itself. It dispatches
     * `helios-fit-request` when its tabs changed, and the container calls
     * `setCompact()`.
     */
    managed: { type: Boolean, attribute: false, default: false },
    overflow: { type: String, default: 'scroll', values: ['none', 'wrap', 'scroll'] },
  };

  #buttons = new Map();   // tab id to its button
  #sizes = null;
  #measured = -1;
  #releaseTooltips = null;
  #fitSoon = frameThrottle(() => this.fit());

  connected() {
    this.listen(this, 'click', (event) => {
      const button = event.target.closest?.('.helios-tab-bar__tab');
      if (button && this.contains(button)) this.#choose(button.dataset.itemId);
    });
    // The tab is chosen as focus moves to it.
    this.listen(this, 'focusin', (event) => {
      const button = event.target.closest?.('.helios-tab-bar__tab');
      if (button && this.contains(button)) this.#choose(button.dataset.itemId);
    });
    const fonts = this.ownerDocument.fonts;
    if (fonts?.addEventListener) this.listen(fonts, 'loadingdone', () => this.requestFit());
    this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    this.#observe();
  }

  disconnected() {
    this.#sizes?.disconnect();
    this.#sizes = null;
    this.#fitSoon.cancel();
    this.#releaseTooltips?.();
    this.#releaseTooltips = null;
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'tooltips' && this.isConnected) {
      this.#releaseTooltips?.();
      this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    }
  }

  update(changed) {
    if (changed.has('tabs')) this.#syncTabs();
    if (changed.has('tabs') || changed.has('value')) this.#syncValue();
    if (changed.has('controls') || changed.has('tabs')) this.#syncControls();
    if (changed.has('managed')) this.#observe();
    if (changed.has('display') || changed.has('tabs') || changed.has('managed')) {
      if (this.display !== 'auto') this.setCompact(this.display === 'icons');
      else this.requestFit();
    }
    if (changed.has('compact') || changed.has('tabs')) this.#syncNames();
    super.update(changed);
  }

  /** The button of a tab. @param {string} id @returns {HTMLElement | null} */
  tabElement(id) {
    return this.#buttons.get(id) ?? null;
  }

  /**
   * The `id` attribute the button of a tab has, or will have once it is
   * drawn: what the tab controls names it with `aria-labelledby`.
   * @param {string} id - A tab id.
   * @returns {string}
   */
  tabElementId(id) {
    return this.uid(`tab-${id}`);
  }

  /** The tabs that can be chosen now: not hidden, not disabled. @returns {TabSpec[]} */
  get availableTabs() {
    return (this.tabs ?? []).filter((tab) => tab && !tab.hidden && !tab.disabled);
  }

  /**
   * Whether the tabs, as they are shown now, need more room than the bar has.
   * Reads layout.
   * @returns {boolean}
   */
  get overflowing() {
    const track = this.trackElement;
    return track.scrollWidth > track.clientWidth + 1;
  }

  /**
   * Shows or hides the labels at once, without waiting for the next update:
   * for the fit, which measures right after.
   * @param {boolean} compact
   */
  setCompact(compact) {
    const value = Boolean(compact);
    setInternal(this, 'compact', value);
    this.toggleAttribute('data-icons-only', value);
  }

  /**
   * Fits now: hides the labels when the tabs do not fit with them. Does
   * nothing when `display` fixes what shows, when a container manages the
   * bar, or while the bar has no width. Runs by itself, at most once per
   * frame, when the width of the bar's parent changes, when the tabs change
   * and when fonts finish loading.
   */
  fit() {
    if (!this.isConnected || this.managed || this.display !== 'auto') return;
    if (!this.clientWidth) return;
    this.setCompact(false);
    this.setCompact(this.overflowing);
  }

  /**
   * Asks for a fit at the next frame. A managed bar asks its container
   * (`helios-fit-request`).
   */
  requestFit() {
    if (this.managed) this.dispatchEvent(new CustomEvent('helios-fit-request', { bubbles: true }));
    else this.#fitSoon();
  }

  // The available width belongs to what holds the bar. The bar itself changes
  // width when its labels go, so observing it would feed its own layout back in.
  #observe() {
    this.#sizes?.disconnect();
    this.#sizes = null;
    this.#measured = -1;
    const parent = this.parentElement;
    const view = this.ownerDocument.defaultView;
    if (this.managed || !parent || !view?.ResizeObserver || !this.isConnected) return;
    this.#sizes = new view.ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width === this.#measured) return;
      this.#measured = width;
      this.#fitSoon();
    });
    this.#sizes.observe(parent);
  }

  #choose(id) {
    const tab = this.availableTabs.find((entry) => entry.id === id);
    if (!tab || id === this.value) return;
    const previous = this.value;
    setInternal(this, 'value', id);
    this.#syncValue();
    this.emit('helios-change', { value: id, previous });
  }

  // Buttons are kept by id: a changed list creates and removes only what differs.
  #syncTabs() {
    const track = this.trackElement;
    const icons = this.context('registry')?.icons ?? null;
    const seen = new Set();
    let cursor = null;
    for (const tab of this.tabs ?? []) {
      if (!tab || tab.id == null || seen.has(String(tab.id))) continue;
      const id = String(tab.id);
      seen.add(id);
      let button = this.#buttons.get(id);
      if (!button) {
        button = this.el('button', { class: 'helios-tab-bar__tab', type: 'button', role: 'tab', dataset: { barItem: '', itemId: id } },
          this.el('span', { class: 'helios-tab-bar__label' }));
        // What a tab controls is labelled by the tab: it needs an id.
        button.id = this.tabElementId(id);
        this.#buttons.set(id, button);
      }
      const label = button.querySelector('.helios-tab-bar__label');
      if (label.textContent !== tab.label) label.textContent = tab.label ?? '';
      const hasIcon = Boolean(tab.icon || tab.iconPath);
      let svg = button.querySelector('.helios-icon');
      if (hasIcon && !svg) {
        svg = icon(tab.icon ?? '', { icons, document: this.ownerDocument, path: tab.iconPath ?? null });
        button.prepend(svg);
      } else if (hasIcon) {
        setIcon(svg, tab.icon ?? '', { icons, path: tab.iconPath ?? null });
      } else if (svg) {
        svg.remove();
      }
      button.toggleAttribute('data-has-icon', hasIcon);
      // Only a tab with an icon can lose its label.
      label.toggleAttribute('data-hideable', hasIcon);
      button.hidden = Boolean(tab.hidden);
      button.setAttribute('aria-disabled', String(Boolean(tab.disabled)));
      // Each button is put after the one before it, and moved only when it is not there already.
      const expected = cursor ? cursor.nextElementSibling : track.firstElementChild;
      if (expected !== button) {
        if (cursor) cursor.after(button);
        else track.prepend(button);
      }
      cursor = button;
    }
    for (const [id, button] of this.#buttons) {
      if (seen.has(id)) continue;
      button.remove();
      this.#buttons.delete(id);
    }
  }

  #syncValue() {
    const available = this.availableTabs;
    if (available.length && !available.some((tab) => String(tab.id) === this.value)) {
      setInternal(this, 'value', String(available[0].id));
    }
    for (const [id, button] of this.#buttons) button.setAttribute('aria-selected', String(id === this.value));
    // Tab enters the bar at the selected tab.
    this.setTabStop(this.#buttons.get(this.value) ?? null);
  }

  #syncControls() {
    let id = '';
    const controls = this.controls;
    if (typeof controls === 'string') id = controls;
    else if (controls?.nodeType === 1) {
      if (!controls.id) controls.id = this.uid('content');
      id = controls.id;
    }
    for (const button of this.#buttons.values()) {
      if (id) button.setAttribute('aria-controls', id);
      else button.removeAttribute('aria-controls');
    }
  }

  // A tab with an icon is named by aria-label, so that its name does not
  // depend on the label being shown; while only the icon shows, the name is
  // its tooltip too.
  #syncNames() {
    for (const tab of this.tabs ?? []) {
      const button = tab && this.#buttons.get(String(tab.id));
      if (!button) continue;
      const hasIcon = button.hasAttribute('data-has-icon');
      if (hasIcon) button.setAttribute('aria-label', tab.label ?? '');
      else button.removeAttribute('aria-label');
      if (hasIcon && this.compact && tab.label) button.setAttribute('data-helios-tooltip', tab.label);
      else button.removeAttribute('data-helios-tooltip');
    }
    // A caption that is shown for a tab whose label is back goes.
    const tooltips = this.context('tooltips');
    const anchor = tooltips?.anchor;
    if (anchor && this.contains(anchor) && !anchor.hasAttribute('data-helios-tooltip')) tooltips.hide();
  }
}
