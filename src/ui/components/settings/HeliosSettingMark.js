import { HeliosElement } from '../../core/HeliosElement.js';
import { setInternal } from '../../core/properties.js';
import { settingMarkStyles } from './HeliosSettingMark.styles.js';

const STATES = Object.freeze(['default', 'changed', 'partial']);

/**
 * The dot after a label. It shows that a setting was changed. A press opens a
 * menu at the mark whose item restores the default; the press itself changes
 * nothing. With `scope` or `keys` it covers several settings, and the item
 * says how many would change.
 *
 * @public
 * @fires helios-before-reset - `{ key, scope, keys }` before the reset; cancelling it prevents the reset
 * @fires helios-reset - `{ key, scope, keys }` after the reset, or instead of it when the mark has no store
 * @example
 * <helios-setting-mark key="behaviors.appearance.nodeSizeScale"></helios-setting-mark>
 * <helios-setting-mark key="behaviors.appearance" scope name="Appearance"></helios-setting-mark>
 */
export class HeliosSettingMark extends HeliosElement {
  static tag = 'helios-setting-mark';

  static styles = [settingMarkStyles];

  static properties = {
    /** A key of the settings store, or a prefix when `scope` is set. */
    key: { type: String, default: '' },
    /** Treat `key` as a prefix: the mark covers every key under it. */
    scope: { type: Boolean, default: false },
    /** Several keys or prefixes to cover, instead of `key`. */
    keys: { type: Array, attribute: 'keys', default: null },
    /** What the mark covers, for its name and its menu: the setting of a row's mark ("Node size", which its row sets), or what a scope mark covers ("Shading"). */
    name: { type: String, default: '' },
    /** `'default'`, `'changed'` or `'partial'`. Follows the store; set it by hand when there is none. */
    state: { type: String, attribute: 'data-state', default: 'default', values: STATES },
  };

  /**
   * The element that takes focus after a reset that was made with the
   * keyboard, when the mark hides. A row sets its control.
   * @type {HTMLElement | null}
   */
  returnFocusTo = null;

  #settings = null;
  #boundTo = null;
  #stops = [];
  #stale = false;
  #releaseTip = null;
  #shownState = null;
  #drawn = true;
  #menu = null;

  render() {
    this.setAttribute('role', 'button');
  }

  connected() {
    // The press stays in the mark: a row must not take it for a press on its label.
    // A press while the menu is open closes it, as the button of a menu does.
    const press = () => {
      if (this.#menu) this.#menu.close('trigger');
      else this.activate();
    };
    this.listen(this, 'click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      press();
    });
    this.listen(this, 'keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      press();
    });
  }

  disconnected() {
    this.#menu?.close('removed');
    this.#unbind();
    this.#releaseTip?.();
    this.#releaseTip = null;
  }

  contextChanged(key) {
    if (key === 'settings' || key === 'marks') this.requestUpdate();
  }

  /**
   * Whether the mark is drawn: `false` inside a workspace whose `marks` is
   * `false` (the context `marks`). A mark that is not drawn is hidden and
   * follows no settings.
   * @returns {boolean}
   */
  get drawn() {
    return this.context('marks') !== false;
  }

  update() {
    const drawn = this.drawn;
    // Written when it changes only: a mark a host hid stays hidden.
    if (drawn !== this.#drawn) {
      this.#drawn = drawn;
      this.hidden = !drawn;
    }
    this.#bind();
    if (this.#stale) {
      this.#stale = false;
      const next = this.#read();
      if (next !== this.state) {
        // The assignment schedules the update that shows the new state.
        setInternal(this, 'state', next);
        return;
      }
    }
    const state = this.state;
    const shown = drawn && state !== 'default';
    if (shown) {
      this.tabIndex = 0;
      this.removeAttribute('aria-hidden');
      this.setAttribute('aria-label', this.accessibleLabel);
      // The menu sets `aria-expanded` while it is open.
      this.setAttribute('aria-haspopup', 'menu');
      if (!this.#menu) this.setAttribute('aria-expanded', 'false');
      if (this.#releaseTip) this.context('tooltips')?.refresh(this);
      else this.#releaseTip = this.context('tooltips')?.attach(this, { text: () => this.hintText, kind: 'hint' }) ?? null;
    } else {
      // A mark that hides has nothing left to offer: its menu closes.
      this.#menu?.close('api');
      this.removeAttribute('tabindex');
      this.setAttribute('aria-hidden', 'true');
      this.removeAttribute('aria-haspopup');
      this.removeAttribute('aria-expanded');
      this.#releaseTip?.();
      this.#releaseTip = null;
    }
    if (state !== this.#shownState) {
      this.#shownState = state;
      this.renderGlyph(state);
    }
  }

  /** Whether the mark covers several settings. @returns {boolean} */
  get covering() {
    return this.scope || Array.isArray(this.keys);
  }

  /** The mark's accessible name: what changed, such as "Node size: changed from the default". @returns {string} */
  get accessibleLabel() {
    // A row's mark says which setting changed: two marks of one panel do not have the same name.
    if (!this.covering) return this.name ? this.t('mark.changedNamed', { name: this.name }) : this.t('mark.changed');
    return this.name ? this.t('mark.changedScope', { name: this.name }) : this.t('mark.changedAll');
  }

  /** The text of the mark's tooltip. @returns {string} */
  get hintText() {
    return this.covering ? this.accessibleLabel : this.t('mark.changed');
  }

  /**
   * The registered keys the mark covers.
   * @returns {string[]}
   */
  coveredKeys() {
    const settings = this.#settings;
    if (!settings) return [];
    if (!this.covering) return this.key && settings.entry(this.key) ? [this.key] : [];
    const found = new Set();
    for (const item of this.#items()) {
      for (const [key] of settings.entries(item)) found.add(key);
    }
    return [...found];
  }

  /**
   * The covered keys that differ from their defaults.
   * @returns {string[]}
   */
  changedKeys() {
    const settings = this.#settings;
    return this.coveredKeys().filter((key) => settings.status(key).state === 'changed');
  }

  /**
   * Opens the menu of the mark, anchored to it: what a press, Enter and Space
   * do. The menu holds `menuItems()`; the item that restores calls
   * `restore()`. Escape or a press outside closes it and changes nothing.
   * The menu is the component registered as `menu` (the context `menus`).
   * @returns {HTMLElement | null} The open menu; `null` when the mark is at its default.
   */
  activate() {
    if (this.state === 'default') return null;
    if (this.#menu) return this.#menu;
    const menus = this.context('menus');
    if (typeof menus?.open !== 'function') {
      throw new Error('Helios UI: a setting mark opens a menu, and no menu is available. Call defineHeliosUI() or registerBuiltins(), or provide the context "menus".');
    }
    const menu = menus.open(this, this.menuItems(), { label: this.accessibleLabel });
    this.#menu = menu;
    menu.addEventListener('helios-close', (event) => {
      if (event.target === menu && this.#menu === menu) this.#menu = null;
    });
    return menu;
  }

  /**
   * The items of the mark's menu. The default is one item, which calls
   * `restore()`: "Reset to default" for a row's mark; for a mark over several
   * settings, what it covers and how many would change ("Reset 3 settings of
   * Shading to defaults"). Override to add items.
   * @protected
   * @returns {import('../windows/HeliosMenu.js').MenuItemSpec[]}
   */
  menuItems() {
    let label;
    if (!this.covering) label = this.t('mark.reset');
    else {
      const count = this.#settings ? this.changedKeys().length : 0;
      if (!count) label = this.t('mark.resetAll');
      else label = this.name ? this.t('mark.resetScope', { count, name: this.name }) : this.t('mark.resetScopeUnnamed', { count });
    }
    return [{ id: 'reset', label, run: () => { this.restore(); } }];
  }

  /**
   * Restores the defaults of what the mark covers, without asking: what the
   * item of the menu does. A mark over several settings resets them in one
   * transaction. When the mark has focus, as it has once its menu closed
   * after a choice, focus goes to `returnFocusTo`, since the mark hides.
   * @returns {boolean} Whether the reset was made: `false` at the default, or when `helios-before-reset` was cancelled.
   */
  restore() {
    if (this.state === 'default') return false;
    const settings = this.#settings;
    const keys = settings ? this.changedKeys() : [];
    const detail = { key: this.key, scope: this.covering, keys };
    if (!this.emit('helios-before-reset', detail, { cancelable: true })) return false;
    const hadFocus = this.matches(':focus');
    if (settings) {
      if (this.covering) settings.transaction(() => { for (const item of this.#items()) settings.reset(item); });
      else settings.reset(this.key);
    }
    this.emit('helios-reset', detail);
    // The mark is about to hide; focus must not be left on nothing.
    if (hadFocus && this.returnFocusTo?.isConnected) this.returnFocusTo.focus();
    return true;
  }

  /**
   * Draws the mark for a state. The default draws nothing: the element is the
   * dot. Override for a different shape per state.
   * @protected
   * @param {'default' | 'changed' | 'partial'} state
   */
  // eslint-disable-next-line no-unused-vars
  renderGlyph(state) {}

  #items() {
    if (Array.isArray(this.keys)) return this.keys.filter((item) => typeof item === 'string' && item);
    return this.key ? [this.key] : [];
  }

  #bind() {
    const items = this.#items();
    const settings = items.length && this.drawn ? this.context('settings') ?? null : null;
    const wanted = settings ? `${this.covering ? 's' : 'k'}:${items.join('\n')}` : null;
    if (settings === this.#settings && wanted === this.#boundTo) return;
    this.#unbind();
    this.#settings = settings;
    this.#boundTo = wanted;
    if (!settings) return;
    const changed = () => this.#storeChanged();
    this.#stops = items.map((item) => settings.subscribe(item, changed));
    this.#stale = true;
  }

  #unbind() {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#settings = null;
    this.#boundTo = null;
  }

  #storeChanged() {
    if (this.covering) {
      // Several keys may change in one task; they are counted once.
      this.#stale = true;
      this.requestUpdate();
    } else {
      setInternal(this, 'state', this.#read());
    }
  }

  #read() {
    const settings = this.#settings;
    if (!settings) return this.state;
    if (!this.covering) return settings.status(this.key).state === 'changed' ? 'changed' : 'default';
    const keys = this.coveredKeys();
    let changed = 0;
    for (const key of keys) if (settings.status(key).state === 'changed') changed += 1;
    if (changed === 0) return 'default';
    return changed === keys.length ? 'changed' : 'partial';
  }
}
