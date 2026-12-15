import { activeElementOf } from '../../core/focus.js';
import { icon, setIcon } from '../../core/icons.js';
import { hasString } from '../../core/strings.js';
import { attachScrollHints } from '../surfaces/scrollHints.js';
import { HeliosBar } from './HeliosBar.js';
import { HeliosStatusBar } from './HeliosStatusBar.js';
import { navigationRailStyles } from './HeliosNavigationRail.styles.js';

/** The settings key that holds whether the rail shows names (01, section 7.4). */
export const RAIL_EXPANDED_KEY = 'ui.rail.expanded';

/**
 * A button of the rail that runs a command and opens no panel.
 * @typedef {object} RailAction
 * @property {string} id - `'network.open'`; a host's own start with its prefix: `'lab.snapshot'`.
 * @property {string} [command] - The command it runs. Default: the id.
 * @property {string} [icon] - An icon name.
 * @property {string} [iconPath] - Path data for a 24 by 24 view box, in place of a named icon.
 * @property {string} [label] - The name. The string key `rail.action.<id>.label` wins over it.
 * @property {string} [shortLabel] - The face in the collapsed rail and in the strip. Default: the name. The string key `rail.action.<id>.short` wins over it.
 * @property {string[]} [requires] - Capabilities the action needs. Without them it is not shown.
 */

/**
 * The actions of a rail unless a host names others (08, section 6.4). Their
 * names are the string keys `rail.action.<id>.label`.
 * @type {ReadonlyArray<Readonly<RailAction>>}
 */
export const RAIL_ACTIONS = Object.freeze([
  Object.freeze({ id: 'network.open', command: 'network.open', icon: 'open-network', requires: Object.freeze(['files']) }),
  Object.freeze({ id: 'network.save', command: 'network.save', icon: 'save-network', requires: Object.freeze(['files']) }),
]);

// The panel that is first whenever it is registered, and that stays usable without a network.
const HOME = 'workspace';
// The group of a panel that names none.
const DEFAULT_GROUP = 'View';

// Writes the text of an element into the text node it has: nothing is removed from under the pointer.
function setText(element, text) {
  const node = element.firstChild;
  if (node && node.nodeType === 3 && !node.nextSibling) {
    if (node.data !== text) node.data = text;
  } else {
    element.textContent = text;
  }
}

function setAttribute(element, name, value) {
  if (value === null || value === undefined || value === false) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  } else if (element.getAttribute(name) !== String(value)) {
    element.setAttribute(name, String(value));
  }
}

// Makes the children of `parent` the nodes of `wanted`, in order. A node that is in place is not touched,
// so the button that has focus keeps it.
function arrange(parent, wanted) {
  let cursor = parent.firstChild;
  for (const node of wanted) {
    if (node === cursor) cursor = cursor.nextSibling;
    else parent.insertBefore(node, cursor);
  }
  while (cursor) {
    const next = cursor.nextSibling;
    cursor.remove();
    cursor = next;
  }
}

/**
 * The launcher of panels: one button per registered panel, in groups, with
 * the actions of the workspace under them, and at the foot the Arrange
 * button and the status bar with the save state. It stands as a column at
 * the start edge of a workspace, 68 pixels wide, or 173 with names; with
 * `orientation="horizontal"` it is a strip along an edge, as on a phone.
 *
 * It reads everything from its scope: the panels from the registry, what is
 * open and in focus from the arrangement of the workspace, whether a panel
 * can be used from the capabilities: one that requires a missing capability
 * has no button, and while the instance has no network every panel but
 * `workspace` is disabled. Pressing a button dispatches
 * `helios-rail-select`, and then runs a command of the scope (`panel.open`
 * with `focus: true`, so that keyboard focus moves into the panel; the
 * command of an action; `arrange.open`). A host that keeps its panels
 * somewhere else listens to the event, and cancels it to do the work itself.
 *
 * Whether the rail shows names is the settings key `ui.rail.expanded` of the
 * scope, so it is kept with the settings of the user. Without a settings
 * store it is the `expanded` property alone.
 *
 * The buttons are kept while their panels stay registered: a panel that is
 * registered later gets a button without the others being built again.
 *
 * A child with `slot="switch"` stands under the brand: the workspace switch.
 *
 * @public
 * @fires helios-rail-select - A button was pressed. `detail`: `{ kind: 'panel' | 'action' | 'arrange', id, tab, spec }`. Cancelable: a cancelled event runs no command.
 * @fires helios-rail-toggle - The rail was expanded or collapsed. `detail`: `{ expanded }`.
 * @example
 * <helios-scope id="scope">
 *   <helios-navigation-rail></helios-navigation-rail>
 * </helios-scope>
 * @example
 * const rail = document.createElement('helios-navigation-rail');
 * rail.brand = { icon: 'lab.mark', label: 'Lab' };
 * rail.panelFilter = (panel) => panel.group !== 'Output';
 * rail.actions = [...RAIL_ACTIONS, { id: 'lab.snapshot', icon: 'export', label: 'Save a snapshot', shortLabel: 'Snapshot' }];
 * rail.addEventListener('helios-rail-select', (event) => {
 *   if (event.detail.kind !== 'panel') return;
 *   event.preventDefault();
 *   showInMyLayout(event.detail.id);
 * });
 */
export class HeliosNavigationRail extends HeliosBar {
  static tag = 'helios-navigation-rail';

  static styles = [navigationRailStyles];

  static role = 'navigation';

  static itemSelector = '[data-rail-item]';

  static properties = {
    /** `'vertical'`: a column. `'horizontal'`: a strip, which a workspace uses in the phone layout. */
    orientation: { type: String, default: 'vertical', values: ['horizontal', 'vertical'] },
    /** The column scrolls as a whole when it is short, with scroll hints. */
    overflow: { type: String, default: 'scroll', values: ['none', 'wrap', 'scroll', 'menu'] },
    /**
     * Whether the column shows names beside the icons. Inside a scope with a
     * settings store this is the key `ui.rail.expanded`: the key decides when
     * the rail enters the page, and setting the property writes it.
     */
    expanded: { type: Boolean, default: false },
    /** The mark and the word at the top: `{ icon, label }` for a host's own, `false` for none. Default: the Helios mark and "Helios". */
    brand: { type: Object, attribute: false, default: null },
    /** `(spec) => boolean`: which of the registered panels get a button. Default: all. */
    panelFilter: { type: Object, attribute: false, default: null },
    /** The actions under the panels (`RailAction[]`). Default: `RAIL_ACTIONS`. An empty list: none. */
    actions: { type: Array, attribute: false, default: null },
    /**
     * Whether the foot holds the status bar: the save state always, and the
     * counts and the selection, which are drawn in the expanded rail and
     * are in the page for a screen reader alone in the collapsed rail and in
     * the strip.
     */
    showStatus: { type: Boolean, attribute: 'show-status', default: true },
  };

  #brand = null;
  #mark = null;
  #markIcon = null;
  #markKey = '';
  #word = null;
  #fold = null;
  #foldIcon = null;
  #switch = null;
  #tools = null;
  #scroll = null;
  #foot = null;
  #arrange = null;
  #arrangeLabel = null;
  #status = null;
  #panels = new Map();       // panel id → { button, icon, label, iconKey, spec }
  #actionItems = new Map();  // action id → { button, icon, label, iconKey, action }
  #separators = [];
  #stops = [];
  #followed = null;
  #stopSettings = null;
  #settingsOf = null;
  #stripHints = null;
  #releaseTooltips = null;
  #stateKey = '';
  #announced = null;         // the state the last `helios-rail-toggle` told, or the first one

  /**
   * Builds the items of the bar. Called once, by `render()`.
   * @protected
   * @returns {Node[]}
   */
  renderItems() {
    this.classList.add('helios-navigation-rail');
    this.#markIcon = icon('helios', { document: this.ownerDocument });
    this.#mark = this.el('span', { class: 'helios-navigation-rail__mark' }, this.#markIcon);
    this.#word = this.el('span', { class: 'helios-navigation-rail__brand-name' });
    this.#foldIcon = icon('chevron-right', { document: this.ownerDocument });
    this.#fold = this.el('button', { class: 'helios-navigation-rail__fold', type: 'button', 'aria-expanded': 'false' }, this.#foldIcon);
    this.#brand = this.el('div', { class: 'helios-navigation-rail__brand' }, this.#mark, this.#word, this.#fold);
    this.#switch = this.el('div', { class: 'helios-navigation-rail__switch', hidden: true });
    // Not a tab stop of its own: a browser makes a scrolling box whose buttons are all -1 (the toolbar's roving
    // focus) focusable, as a nameless group that reads every label. The arrow keys bring a button into view.
    this.#scroll = this.el('div', { class: 'helios-navigation-rail__scroll', role: 'presentation', attrs: { tabindex: '-1' } });
    this.#tools = this.el('div', { class: 'helios-navigation-rail__tools', role: 'toolbar' }, this.#scroll);
    this.#arrangeLabel = this.el('span', { class: 'helios-navigation-rail__arrange-label' });
    this.#arrange = this.el('button', { class: 'helios-navigation-rail__arrange', type: 'button' },
      this.el('span', { class: 'helios-navigation-rail__arrange-icon' }, icon('arrange', { document: this.ownerDocument })),
      this.#arrangeLabel);
    this.#foot = this.el('div', { class: 'helios-navigation-rail__foot' }, this.#arrange);
    return [this.#brand, this.#switch, this.#tools, this.#foot];
  }

  connected() {
    this.listen(this.#fold, 'click', () => this.toggle());
    this.listen(this.#arrange, 'click', () => this.#select({ kind: 'arrange', id: 'arrange.open', command: 'arrange.open' }));
    // One listener for every panel button and action.
    this.listen(this.#tools, 'click', (event) => {
      const button = event.target.closest?.('[data-rail-item]');
      if (!button || !this.#tools.contains(button) || button.disabled) return;
      if (button.dataset.panel) this.#openPanel(button.dataset.panel);
      else if (button.dataset.action) this.#runAction(button.dataset.action);
    });
    this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    this.#followSettings();
    this.#follow();
  }

  disconnected() {
    this.#unfollow();
    this.#stopSettings?.();
    this.#stopSettings = null;
    this.#settingsOf = null;
    this.#stripHints?.release();
    this.#stripHints = null;
    this.#releaseTooltips?.();
    this.#releaseTooltips = null;
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (!this.isConnected) return;
    if (key === 'tooltips') {
      this.#releaseTooltips?.();
      this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
      this.#stripHints?.release();
      this.#stripHints = null;
    }
    if (key === 'settings') this.#followSettings();
    if (['registry', 'capabilities', 'arrangement', 'commands'].includes(key)) this.#follow();
    this.requestUpdate();
  }

  update(changed) {
    const store = this.context('settings') ?? null;
    // A host that sets the property changes the setting of the user.
    if (changed.has('expanded') && store && this.#settingsOf === store && store.get(RAIL_EXPANDED_KEY) !== this.expanded) {
      store.set(RAIL_EXPANDED_KEY, this.expanded, { source: 'api' });
    }
    const wide = this.#wide();
    this.dataset.orientation = this.orientation;
    this.toggleAttribute('data-expanded', wide);
    const layout = this.context('layout') ?? null;
    setAttribute(this, 'data-layout', layout?.mode === 'phone' && layout.landscape ? 'phone-landscape' : null);
    // The track is the bar's: the rail gives it its paddings.
    this.trackElement.classList.add('helios-navigation-rail__track');
    super.update(changed);
    if (!this.label) this.setAttribute('aria-label', this.t('rail.label'));
    setAttribute(this.#tools, 'aria-label', this.t('rail.tools'));
    setAttribute(this.#tools, 'aria-orientation', this.orientation);
    this.#syncBrand(wide);
    this.#syncItems(wide);
    this.#stateKey = '';
    this.#syncStates();
    this.#syncEnabled();
    this.#syncFoot(wide);
    this.#syncStripHints();
    if (this.#announced !== null && this.#announced !== this.expanded) this.emit('helios-rail-toggle', { expanded: this.expanded });
    this.#announced = this.expanded;
  }

  /**
   * Expands the rail, or collapses it: what the fold button does. Inside a
   * scope with a settings store the key `ui.rail.expanded` is written, as an
   * edit of the user.
   * @param {boolean} [expanded] - Default: the other state.
   * @returns {this}
   */
  toggle(expanded = !this.expanded) {
    const next = expanded === true;
    const store = this.context('settings') ?? null;
    if (store && this.#settingsOf === store) store.set(RAIL_EXPANDED_KEY, next, { source: 'ui' });
    else this.expanded = next;
    return this;
  }

  /**
   * The button of a panel.
   * @param {string} id - A panel id.
   * @returns {HTMLButtonElement | null} `null` for a panel that has no button.
   */
  panelButton(id) {
    return this.#panels.get(id)?.button ?? null;
  }

  /**
   * The button of an action.
   * @param {string} id - The id of a `RailAction`.
   * @returns {HTMLButtonElement | null}
   */
  actionButton(id) {
    return this.#actionItems.get(id)?.button ?? null;
  }

  /** The button that expands and collapses the rail. @returns {HTMLButtonElement | null} `null` before the rail was built. */
  get foldElement() {
    return this.#fold;
  }

  /** The Arrange button. @returns {HTMLButtonElement | null} `null` before the rail was built. */
  get arrangeElement() {
    return this.#arrange;
  }

  /** The status bar at the foot, while `showStatus` is on. @returns {HeliosStatusBar | null} */
  get statusElement() {
    return this.#status;
  }

  /** Where a child with `slot="switch"` stands. @returns {HTMLElement | null} `null` before the rail was built. */
  get switchElement() {
    return this.#switch;
  }

  // Children given to the rail: the one with slot="switch" goes under the brand.
  refreshItems() {
    if (this.#switch) {
      for (const node of [...this.trackElement.children]) {
        if (node.getAttribute('slot') === 'switch') this.#switch.append(node);
      }
      this.#switch.hidden = this.#switch.childElementCount === 0;
    }
    super.refreshItems();
  }

  // --- what the rail follows ----------------------------------------------------------

  #wide() {
    return this.expanded && this.orientation === 'vertical';
  }

  // The settings key is the state: registered when the store has not heard of it, then followed.
  #followSettings() {
    const store = this.context('settings') ?? null;
    if (store === this.#settingsOf) return;
    this.#stopSettings?.();
    this.#stopSettings = null;
    this.#settingsOf = store;
    if (!store) return;
    if (!store.entry?.(RAIL_EXPANDED_KEY)) {
      store.register?.(RAIL_EXPANDED_KEY, { type: 'boolean', default: false, scope: 'user', description: 'Whether the navigation rail shows names.' });
    }
    const read = () => {
      const value = store.get(RAIL_EXPANDED_KEY) === true;
      if (this.expanded !== value) this.expanded = value;
    };
    this.#stopSettings = store.subscribe?.(RAIL_EXPANDED_KEY, read) ?? null;
    read();
  }

  #follow() {
    const registry = this.context('registry') ?? null;
    const capabilities = this.context('capabilities') ?? null;
    const arrangement = this.context('arrangement') ?? null;
    const commands = this.context('commands') ?? null;
    const followed = this.#followed;
    if (followed && followed.registry === registry && followed.capabilities === capabilities && followed.arrangement === arrangement && followed.commands === commands) return;
    this.#unfollow();
    this.#followed = { registry, capabilities, arrangement, commands };
    const later = () => this.requestUpdate();
    const keep = (stop) => { if (typeof stop === 'function') this.#stops.push(stop); };
    keep(registry?.panels?.subscribe?.(later));
    keep(capabilities?.subscribe?.(later));
    // What is open and in focus changes often, and touches two attributes: no update of the rail for it.
    keep(arrangement?.subscribe?.(() => this.#syncStates()));
    // Whether a command is enabled is read again after every change of the commands.
    keep(commands?.subscribe?.((change) => (change?.type === 'refresh' ? this.#syncEnabled() : later())));
  }

  #unfollow() {
    for (const stop of this.#stops.splice(0)) stop();
    this.#followed = null;
  }

  // --- the brand and the fold button ----------------------------------------------------

  #syncBrand(wide) {
    const brand = this.brand;
    const shown = brand !== false;
    const given = brand && typeof brand === 'object' ? brand : {};
    this.#mark.hidden = !shown;
    this.#word.hidden = !shown;
    if (shown) {
      const name = given.icon || 'helios';
      const key = `${name}|${given.iconPath ?? ''}`;
      if (key !== this.#markKey) {
        this.#markKey = key;
        setIcon(this.#markIcon, name, { icons: this.context('registry')?.icons ?? null, path: given.iconPath || null });
      }
      setText(this.#word, given.label || this.t('rail.brand'));
    }
    // The chevron points the way the rail will move.
    setIcon(this.#foldIcon, wide ? 'chevron-left' : 'chevron-right');
    const name = this.t(wide ? 'rail.collapse' : 'rail.expand');
    setAttribute(this.#fold, 'aria-label', name);
    setAttribute(this.#fold, 'data-helios-tooltip', name);
    setAttribute(this.#fold, 'aria-expanded', wide ? 'true' : 'false');
  }

  // --- the panel buttons and the actions -------------------------------------------------

  // The panels that get a button, in the order of the rail: the home panel first, then group by group in the
  // order the groups first appear, each group by `order` and then by registration.
  #panelList() {
    const registry = this.context('registry') ?? null;
    const capabilities = this.context('capabilities') ?? null;
    const filter = typeof this.panelFilter === 'function' ? this.panelFilter : null;
    const registered = registry?.panels?.list?.() ?? [];
    const shown = registered.filter((spec) => {
      // Without a network a panel is disabled, not absent.
      const needs = (spec.requires ?? []).filter((name) => name !== 'network');
      if (capabilities && needs.length && !capabilities.allows(needs)) return false;
      return !filter || filter(spec) !== false;
    });
    const home = shown.find((spec) => spec.id === HOME);
    const ordered = home ? [home, ...shown.filter((spec) => spec !== home)] : shown;
    const groups = new Map();
    ordered.forEach((spec, index) => {
      const group = spec.group || DEFAULT_GROUP;
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push({ spec, index });
    });
    const place = ({ spec }) => (spec.id === HOME ? -Infinity : Number.isFinite(spec.order) ? spec.order : Infinity);
    return [...groups.entries()].flatMap(([group, members]) => members
      .sort((a, b) => (place(a) === place(b) ? a.index - b.index : place(a) < place(b) ? -1 : 1))
      .map(({ spec }) => ({ spec, group })));
  }

  #actionList() {
    const capabilities = this.context('capabilities') ?? null;
    const commands = this.context('commands') ?? null;
    const seen = new Set();
    return (this.actions ?? RAIL_ACTIONS).filter((action) => {
      if (!action || typeof action.id !== 'string' || !action.id || seen.has(action.id)) return false;
      seen.add(action.id);
      if (capabilities && action.requires?.length && !capabilities.allows(action.requires)) return false;
      // A scope whose commands do not include the one of the action has nothing the button could run.
      return !commands || commands.has(action.command || action.id);
    });
  }

  #makeItem(dataset) {
    const glyph = icon('panel', { document: this.ownerDocument });
    const label = this.el('span', { class: 'helios-navigation-rail__item-label' });
    const button = this.el('button', { class: 'helios-navigation-rail__item', type: 'button', dataset: { railItem: '', ...dataset } },
      this.el('span', { class: 'helios-navigation-rail__item-icon' }, glyph), label);
    return { button, icon: glyph, label, iconKey: 'panel|' };
  }

  #paint(item, { name, face, iconName, iconPath }) {
    setText(item.label, face);
    setAttribute(item.button, 'aria-label', name);
    setAttribute(item.button, 'data-helios-tooltip', name);
    const key = `${iconName}|${iconPath ?? ''}`;
    if (key !== item.iconKey) {
      item.iconKey = key;
      setIcon(item.icon, iconName, { icons: this.context('registry')?.icons ?? null, path: iconPath || null });
    }
  }

  // One button per panel and per action, kept while it stays. Only what is new is built, and only what is
  // out of place is moved.
  #syncItems(wide) {
    const strings = this.context('strings') ?? null;
    const panels = this.#panelList();
    const actions = this.#actionList();
    const wanted = [];
    let separators = 0;
    const separator = () => {
      this.#separators[separators] ??= this.el('span', { class: 'helios-navigation-rail__separator', role: 'separator', 'aria-orientation': 'horizontal' });
      separators += 1;
      return this.#separators[separators - 1];
    };

    const panelIds = new Set(panels.map(({ spec }) => spec.id));
    for (const [id, item] of [...this.#panels]) {
      if (panelIds.has(id)) continue;
      item.button.remove();
      this.#panels.delete(id);
    }
    let first = null;
    let previous = null;
    for (const { spec, group } of panels) {
      let item = this.#panels.get(spec.id);
      if (!item) {
        item = this.#makeItem({ panel: spec.id });
        this.#panels.set(spec.id, item);
      }
      item.spec = spec;
      this.#paint(item, { name: spec.name, face: wide ? spec.name : spec.shortName || spec.name, iconName: spec.icon || 'panel', iconPath: spec.iconPath });
      if (previous !== null && group !== previous) wanted.push(separator());
      previous = group;
      if (!first) first = item.button;
      else wanted.push(item.button);
    }

    const actionIds = new Set(actions.map((action) => action.id));
    for (const [id, item] of [...this.#actionItems]) {
      if (actionIds.has(id)) continue;
      item.button.remove();
      this.#actionItems.delete(id);
    }
    actions.forEach((action, index) => {
      let item = this.#actionItems.get(action.id);
      if (!item) {
        item = this.#makeItem({ action: action.id });
        this.#actionItems.set(action.id, item);
      }
      item.action = action;
      const text = (suffix, given) => (hasString(strings, `rail.action.${action.id}.${suffix}`) ? this.t(`rail.action.${action.id}.${suffix}`) : given);
      const name = text('label', action.label) || action.id;
      const short = text('short', action.shortLabel) || name;
      this.#paint(item, { name, face: wide ? name : short, iconName: action.icon || 'panel', iconPath: action.iconPath });
      if (index === 0 && panels.length) wanted.push(separator());
      if (!first) first = item.button;
      else wanted.push(item.button);
    });

    // The first button stands before the part that scrolls in the strip, so it stays in view.
    for (const node of [...this.#tools.children]) {
      if (node !== first && node !== this.#scroll && node.matches('[data-rail-item]')) node.remove();
    }
    if (first && (first.parentNode !== this.#tools || first.nextSibling !== this.#scroll)) this.#tools.insertBefore(first, this.#scroll);
    arrange(this.#scroll, wanted);
    this.refreshItems();
    this.#stripHints?.refresh();
  }

  // Which panel is in focus, and which are open: two attributes, written only when they change.
  #syncStates() {
    if (!this.rendered) return;
    const arrangement = this.context('arrangement') ?? null;
    const focus = arrangement?.focus ?? null;
    const open = [...this.#panels.keys()].filter((id) => arrangement?.isOpen?.(id) === true);
    const key = `${focus ?? ''}|${open.join(',')}`;
    if (key === this.#stateKey) return;
    this.#stateKey = key;
    for (const [id, item] of this.#panels) {
      const current = id === focus;
      setAttribute(item.button, 'aria-current', current ? 'true' : null);
      item.button.toggleAttribute('data-open', !current && open.includes(id));
    }
    // Tab enters at the panel in focus, unless the keyboard is in the rail already.
    const current = focus ? this.#panels.get(focus)?.button : null;
    if (current && !current.disabled && !this.contains(activeElementOf(this))) this.setTabStop(current);
  }

  // What cannot be pressed now: a panel while the instance has no network, an action or Arrange whose command
  // is not enabled. A scope without an instance has panels of the host's own, which need no network.
  #syncEnabled() {
    if (!this.rendered) return;
    const capabilities = this.context('capabilities') ?? null;
    const commands = this.context('commands') ?? null;
    const empty = Boolean(capabilities) && capabilities.has('helios') && !capabilities.has('network');
    let changed = false;
    const set = (button, disabled) => {
      if (button.disabled === disabled) return;
      button.disabled = disabled;
      changed = true;
    };
    for (const [id, item] of this.#panels) set(item.button, empty && id !== HOME);
    for (const item of this.#actionItems.values()) {
      set(item.button, Boolean(commands) && !commands.enabled(item.action.command || item.action.id));
    }
    // A workspace whose panels cannot be arranged has the command, and it is not enabled.
    this.#arrange.hidden = Boolean(commands) && !commands.has('arrange.open');
    this.#arrange.disabled = Boolean(commands) && commands.has('arrange.open') && !commands.enabled('arrange.open');
    if (changed) this.refreshItems();
  }

  // --- the foot -----------------------------------------------------------------------

  #syncFoot(wide) {
    setAttribute(this.#arrange, 'aria-label', this.t('arrange.workspace'));
    setAttribute(this.#arrange, 'data-helios-tooltip', this.t('arrange.workspace'));
    setText(this.#arrangeLabel, this.t('rail.arrange'));
    if (!this.showStatus) {
      this.#status?.remove();
      this.#status = null;
      return;
    }
    if (!this.#status) {
      this.#status = this.el(HeliosStatusBar, { class: 'helios-navigation-rail__status' });
      this.#foot.append(this.#status);
    }
    // The facts need the width of the expanded column: elsewhere they are not drawn, and stay in the page as the
    // live region, so that a change of the selection is said in every layout. The save state is the last item
    // of every rail.
    this.#status.orientation = this.orientation;
    this.#status.compact = !wide;
    this.#status.saveFace = wide ? 'beside' : 'stacked';
  }

  // In the strip the panel buttons scroll sideways, with hints at the edges of the part that scrolls.
  #syncStripHints() {
    const wanted = this.isConnected && this.orientation === 'horizontal';
    if (!wanted) {
      this.#stripHints?.release();
      this.#stripHints = null;
      return;
    }
    this.#stripHints ??= attachScrollHints(this.#scroll, {
      host: this.#tools,
      axes: ['x'],
      label: (edge) => this.t(`scroll.${edge}`),
      tooltips: this.context('tooltips') ?? null,
    });
  }

  // --- pressing ------------------------------------------------------------------------

  #openPanel(id) {
    const spec = this.#panels.get(id)?.spec ?? null;
    if (!spec) return;
    const tab = typeof spec.openTab === 'string' && spec.openTab ? spec.openTab : null;
    // Keyboard focus follows into the panel, which a screen reader then names.
    this.#select({ kind: 'panel', id, tab, spec, command: 'panel.open', argument: tab ? { id, tab, focus: true } : { id, focus: true } });
  }

  #runAction(id) {
    const action = this.#actionItems.get(id)?.action ?? null;
    if (!action) return;
    this.#select({ kind: 'action', id, spec: action, command: action.command || action.id, argument: { source: this } });
  }

  // Tells the host, and then runs the command when the scope has it.
  #select({ kind, id, tab = null, spec = null, command, argument = { source: this } }) {
    if (!this.emit('helios-rail-select', { kind, id, tab, spec }, { cancelable: true })) return;
    const commands = this.context('commands') ?? null;
    if (!commands?.has(command)) return;
    // A command that fails has told the listeners of the commands: nothing more to do here.
    commands.run(command, argument).catch(() => {});
  }
}
