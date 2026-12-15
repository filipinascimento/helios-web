import { activeElementOf } from '../../core/focus.js';
import { HeliosMenuItem } from './HeliosMenuItem.js';
import { HeliosPopover } from './HeliosPopover.js';
import { menuStyles } from './HeliosMenu.styles.js';

const ITEM_PROPERTIES = Object.freeze(['label', 'icon', 'hint', 'checked', 'group', 'disabled', 'danger', 'href', 'target', 'keepOpen', 'items', 'run']);
const DEFAULTS = Object.freeze({ label: '', icon: '', hint: '', checked: false, group: '', disabled: false, danger: false, href: '', target: '', keepOpen: false, items: null, run: null });

/**
 * @typedef {object} MenuItemSpec
 * @property {string} [id] - What `helios-select` reports.
 * @property {string} [label]
 * @property {string} [icon] - An icon name from the registry.
 * @property {string} [hint] - A shortcut or a short note at the end of the row.
 * @property {'item' | 'radio' | 'checkbox' | 'link' | 'separator' | 'heading'} [type] - Default: `'link'` with an `href`, else `'item'`.
 * @property {boolean} [checked] - For `radio` and `checkbox`.
 * @property {string} [group] - The radio group.
 * @property {boolean} [disabled]
 * @property {boolean} [danger]
 * @property {string} [href] - For a link.
 * @property {string} [target] - For a link. Default: a new tab.
 * @property {boolean} [keepOpen] - For a checkbox: the menu stays open when it is chosen.
 * @property {string} [command] - The id of a command of the scope. The item shows the command's label and its shortcut (unless `label` and `hint` say otherwise), is disabled while the command is, and runs it when chosen. Without that command in scope the item is disabled.
 * @property {unknown} [argument] - What the command is run with. Default: the event of the choice.
 * @property {(event: Event) => (void | Promise<void>)} [run] - Called when the item is chosen, after the menu closed.
 * @property {MenuItemSpec[]} [items] - A submenu.
 */

/**
 * Whether a menu of these items is a list of links: every item that can be
 * chosen is a link. Such a menu is a navigation, and what opens it is a
 * button that shows and hides it, not the button of a menu.
 * @param {Array<{ type?: string, href?: string } | null | undefined>} items - `MenuItemSpec`s, or item elements.
 * @returns {boolean}
 */
export function isLinkList(items) {
  let links = 0;
  for (const item of items ?? []) {
    const type = item?.type ?? (item?.href ? 'link' : 'item');
    if (type === 'separator' || type === 'heading') continue;
    if (type !== 'link') return false;
    links += 1;
  }
  return links > 0;
}

/**
 * A list of commands and choices that opens from a button. It is a popover:
 * it is placed against its anchor, a press outside and Escape close it, and
 * focus returns to the anchor.
 *
 * The items come from `items`, or are `<helios-menu-item>` children (written
 * in the page, or given to `HeliosMenu.open` as its content). Choosing
 * one closes the menu (and the menus it was opened from), announces
 * `helios-select` and calls the item's `run`. While a `run` that returns a
 * promise is at work, the anchor has `aria-busy`. An item with `command`
 * runs that command of the scope, and shows its name, its shortcut and
 * whether it can run now.
 *
 * A menu whose items are all links is a list of links: it has the role
 * `navigation`, the links keep their place in the tab order, and its anchor
 * has no `aria-haspopup`: it shows and hides the list (`aria-expanded`,
 * `aria-controls`).
 *
 * @public
 * @fires helios-select - `{ id, item, checked }` on the menu that was opened first, after an item was chosen: `item` is its `MenuItemSpec` (or the element, for an item written in the page)
 * @fires helios-open - after the menu was shown
 * @fires helios-close - `{ reason }`: `'select'`, `'tab'`, `'back'` (a submenu left with the arrow key) and those of a popover
 * @example
 * const menu = HeliosMenu.open(button, [
 *   { id: '2d', label: '2D', type: 'radio', checked: true },
 *   { id: '3d', label: '3D', type: 'radio' },
 * ], { label: 'Dimensions' });
 * menu.addEventListener('helios-select', (event) => setDimensions(event.detail.id));
 */
export class HeliosMenu extends HeliosPopover {
  static tag = 'helios-menu';

  static styles = [menuStyles];

  static role = 'menu';

  static popupKind = 'menu';

  static properties = {
    /** The items: `MenuItemSpec[]`. Without it, the `<helios-menu-item>` children are the items. */
    items: { type: Array, attribute: false, default: null },
    /** The accessible name. Default: `heading`. */
    label: { type: String, default: '' },
    /** `'vertical'`, or `'horizontal'` for items that lie in a row beside a tool. */
    orientation: { type: String, default: 'vertical', values: ['vertical', 'horizontal'] },
  };

  /**
   * Creates a menu for an anchor from a list of items and opens it. The menu leaves the page when it closes.
   * @overload
   * @param {Element} anchor - The element the menu belongs to.
   * @param {MenuItemSpec[]} [items] - The items. Default: none.
   * @param {object} [options] - Properties of the menu: `label`, `orientation`, `placement`, `offset`.
   * @returns {HeliosMenu} The menu, of the class this is called on.
   */
  /**
   * Creates a menu for an anchor from content, as a popover is made, and opens it: the
   * `<helios-menu-item>` elements of the content are its items. The menu leaves the page when it closes.
   * @overload
   * @param {Element} anchor - The element the menu belongs to.
   * @param {Node | string | Array<Node | string> | null} [content] - What the list holds: `HeliosMenuItem` elements, and anything else, which is shown as it is and is not an item.
   * @param {object} [options] - Properties of the menu: `label`, `orientation`, `placement`, `offset`.
   * @returns {HeliosMenu} The menu, of the class this is called on.
   */
  /**
   * @param {Element} anchor
   * @param {MenuItemSpec[] | Node | string | Array<Node | string> | null} [items] - A list of `MenuItemSpec`, or content: a node, a text or a list that holds one.
   * @param {object} [options]
   * @returns {HeliosMenu}
   */
  static open(anchor, items = [], options = {}) {
    // Content goes into the list as children, which are then the items; a list of specs becomes `items`.
    const content = !Array.isArray(items) || items.some((entry) => typeof entry === 'string' || typeof entry?.nodeType === 'number');
    return /** @type {HeliosMenu} */ (content ? super.open(anchor, items, options) : super.open(anchor, null, { ...options, items }));
  }

  #list = null;
  #navigation = null;         // whether the menu is a list of links (the role `navigation`); `null` until the items are built
  #parentMenu = null;
  #submenu = null;
  #stopCommands = null;
  #commandsOf = null;

  renderBody() {
    // The list lays the items out and is nothing to a reader: the items are the children of the menu. It carries
    // listeners, which would keep it in the accessibility tree, and the platform then gives a menu whose children
    // are no items as a plain group. For the same reason it does not scroll: the menu does (HeliosMenu.styles.js).
    this.#list = this.el('div', { class: 'helios-menu__list', role: 'none' });
    return this.#list;
  }

  connected() {
    super.connected();
    this.listen(this.#list, 'click', (event) => this.#onClick(event));
    this.listen(this, 'keydown', (event) => this.#onKeydown(event));
    // The item under the pointer has focus: the pointer and the keyboard move one highlight.
    this.listen(this.#list, 'pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      const target = this.#itemOf(event.target)?.focusTarget;
      if (target && target.getAttribute('aria-disabled') !== 'true' && activeElementOf(target) !== target) target.focus({ preventScroll: true });
    });
  }

  disconnected() {
    super.disconnected();
    this.#stopCommands?.();
    this.#stopCommands = null;
    this.#commandsOf = null;
  }

  contextChanged(key) {
    super.contextChanged?.(key);
    if ((key === 'commands' || key === 'shortcuts') && this.rendered) this.requestUpdate();
  }

  childrenChanged() {
    this.#syncItems();
  }

  update(changed) {
    super.update(changed);
    this.#syncItems();
    this.setAttribute('data-orientation', this.orientation);
    this.#list.setAttribute('data-orientation', this.orientation);
  }

  applyHeading() {
    this.#name();
  }

  // The button of a menu says "menu"; the button of a list of links only shows and hides it. Which of the two this
  // is follows the role, once the items are built; before that, the items it was given.
  get anchorPopup() {
    const links = this.#navigation ?? isLinkList(this.items);
    return links ? '' : this.constructor.popupKind;
  }

  /** The item elements, in order. @returns {HeliosMenuItem[]} */
  get itemElements() {
    this.prepare();
    return [...this.#list.children].filter((child) => child instanceof HeliosMenuItem);
  }

  /** The menu this one was opened from, as a submenu; `null` for a menu of its own. @returns {HeliosMenu | null} */
  get parentMenu() {
    return this.#parentMenu;
  }

  /**
   * Chooses an item, as a press on it does.
   * @param {string | HeliosMenuItem} item - An item, or the id of one.
   * @param {Event} [event] - Passed to the item's `run`.
   */
  choose(item, event = null) {
    const element = typeof item === 'string' ? this.itemElements.find((candidate) => candidate.itemId === item) : item;
    if (element) this.#choose(element, event);
  }

  focusTargetOnOpen() {
    const targets = this.#targets();
    return targets.find((target) => target.getAttribute('aria-checked') === 'true' && target.getAttribute('role') === 'menuitemradio') ?? targets[0] ?? this;
  }

  /**
   * Hides the surface: called when it closes.
   * @param {string} reason - Why it closes.
   * @param {boolean} [wasShown] - `false` when the surface was still waiting to be shown.
   */
  hideSurface(reason, wasShown) {
    this.#submenu = null;
    super.hideSurface(reason, wasShown);
  }

  // The item elements follow `items`: each is kept and given what differs.
  #syncItems() {
    const specs = this.items;
    if (specs) {
      const existing = this.itemElements;
      const bound = specs.some((spec) => spec?.command);
      const commands = bound ? this.context('commands') ?? null : null;
      const shortcuts = bound ? this.context('shortcuts') ?? null : null;
      this.#followCommands(commands);
      specs.forEach((spec, index) => {
        let element = existing[index];
        if (!element) {
          element = this.el(HeliosMenuItem);
          this.#list.append(element);
        }
        const shown = spec.command ? this.#commandItem(spec, commands, shortcuts) : spec;
        element.spec = spec;
        element.itemId = spec.id ?? spec.command ?? '';
        element.type = spec.type ?? (spec.href ? 'link' : 'item');
        for (const name of ITEM_PROPERTIES) element[name] = shown[name] ?? DEFAULTS[name];
      });
      for (const extra of existing.slice(specs.length)) extra.remove();
    }
    const items = this.itemElements;
    // A list of links is navigation, not a menu.
    const links = isLinkList(items);
    const compact = this.orientation === 'horizontal';
    for (const item of items) {
      item.plain = links;
      item.compact = compact;
    }
    // A role the host gave is kept.
    const role = this.getAttribute('role');
    if (!role || role === 'navigation' || role === this.constructor.role) this.setAttribute('role', links ? 'navigation' : this.constructor.role);
    if (compact && !links) this.setAttribute('aria-orientation', 'horizontal');
    else this.removeAttribute('aria-orientation');
    this.#navigation = this.getAttribute('role') === 'navigation';
    this.announceToAnchor();
    this.#name();
  }

  // An item of a command: what the item does not say itself comes from the command.
  #commandItem(spec, commands, shortcuts) {
    const id = spec.command;
    const command = commands?.get(id) ?? null;
    return {
      ...spec,
      label: spec.label ?? command?.label ?? id,
      hint: spec.hint ?? shortcuts?.faceOf?.(id) ?? '',
      disabled: Boolean(spec.disabled) || !command || !commands.enabled(id),
      run: (event) => {
        spec.run?.(event);
        // What the command does wrong is told by the collection, to who listens for errors.
        return commands.run(id, spec.argument !== undefined ? spec.argument : event).then(() => {}, () => {});
      },
    };
  }

  // While it shows commands, the menu follows them: one that can run again is enabled again.
  #followCommands(commands) {
    if (commands === this.#commandsOf) return;
    this.#stopCommands?.();
    this.#commandsOf = commands;
    this.#stopCommands = commands?.subscribe?.(() => {
      if (this.isConnected) this.requestUpdate();
    }) ?? null;
  }

  #name() {
    const name = this.label || this.heading;
    if (name) this.setAttribute('aria-label', name);
    else this.removeAttribute('aria-label');
  }

  #itemOf(node) {
    const item = node?.closest?.('.helios-menu-item') ?? null;
    return item && item.parentNode === this.#list ? item : null;
  }

  // Focus that a key moved: the menu scrolls, and nothing around it does, until the item is in view. (Focus that
  // follows the pointer never scrolls: the item is under the pointer already.)
  #focusByKey(target) {
    target.focus({ preventScroll: true });
    const box = this.getBoundingClientRect();
    const item = (target.closest('helios-menu-item') ?? target).getBoundingClientRect();
    // The padding around the items stays around the item: the first item scrolls the menu to its start, the last to
    // its end.
    const style = this.ownerDocument.defaultView.getComputedStyle(this.#list);
    const top = box.top + this.clientTop + parseFloat(style.paddingTop);
    const bottom = box.top + this.clientTop + this.clientHeight - parseFloat(style.paddingBottom);
    const left = box.left + this.clientLeft + parseFloat(style.paddingLeft);
    const right = box.left + this.clientLeft + this.clientWidth - parseFloat(style.paddingRight);
    if (item.top < top) this.scrollTop -= top - item.top;
    else if (item.bottom > bottom) this.scrollTop += item.bottom - bottom;
    if (item.left < left) this.scrollLeft -= left - item.left;
    else if (item.right > right) this.scrollLeft += item.right - right;
  }

  // What the keyboard moves between: the items that can be chosen.
  #targets() {
    return this.itemElements.filter((item) => item.actionable).map((item) => item.focusTarget).filter(Boolean);
  }

  #root() {
    let menu = this;
    while (menu.#parentMenu) menu = menu.#parentMenu;
    return menu;
  }

  #onClick(event) {
    const item = this.#itemOf(event.target);
    if (!item) return;
    if (!item.actionable) {
      event.preventDefault();
      return;
    }
    this.#choose(item, event);
  }

  #choose(item, event) {
    if (!item.actionable) return;
    if (item.items?.length) {
      this.#openSubmenu(item);
      return;
    }
    if (item.type === 'checkbox') item.checked = !item.checked;
    else if (item.type === 'radio') {
      for (const other of this.itemElements) {
        if (other.type === 'radio' && other.group === item.group) other.checked = other === item;
      }
    }
    const root = this.#root();
    const anchor = root.anchorElement;
    const stays = item.type === 'checkbox' && item.keepOpen;
    // The menu closes at once; what the choice does is the work of who made the item.
    if (!stays) root.close('select');
    root.emit('helios-select', { id: item.itemId, item: item.spec ?? item, checked: item.checked });
    const result = item.run?.(event);
    if (typeof result?.then === 'function' && anchor) {
      // A choice that takes time: the anchor says so until the work is done.
      anchor.setAttribute('aria-busy', 'true');
      const done = () => anchor.removeAttribute('aria-busy');
      result.then(done, done);
    }
  }

  // Items in a row lie level with the tool that opened them.
  mountOptions(rtl) {
    const options = super.mountOptions(rtl);
    if (this.orientation === 'horizontal' && (this.placement === 'start' || this.placement === 'end')) {
      options.placement = options.placement.replace('-start', '-center');
    }
    return options;
  }

  #openSubmenu(item) {
    const target = item.focusTarget;
    if (this.#submenu?.opened && this.#submenu.anchorElement === target) return;
    this.#submenu?.close('parent');
    const child = this.constructor.open(target, item.items, { placement: 'end', offset: 2, label: item.label });
    child.#parentMenu = this;
    this.#submenu = child;
  }

  #onKeydown(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    // A key in a submenu is the submenu's: it lies beside this menu in the page, so this is for nested content only.
    if (event.target.closest?.('.helios-menu') !== this) return;
    const targets = this.#targets();
    const current = targets.indexOf(event.target.closest('[data-menu-target]'));
    const item = this.#itemOf(event.target);
    const rtl = this.ownerDocument.defaultView.getComputedStyle(this).direction === 'rtl';
    const horizontal = this.orientation === 'horizontal';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    const nextKey = horizontal ? forward : 'ArrowDown';
    const previousKey = horizontal ? back : 'ArrowUp';
    const focus = (index) => {
      event.preventDefault();
      if (!targets.length) return;
      this.#focusByKey(targets[(index + targets.length) % targets.length]);
    };
    switch (event.key) {
      case nextKey: focus(current + 1); return;
      case previousKey: focus(current < 0 ? -1 : current - 1); return;
      case 'Home': focus(0); return;
      case 'End': focus(-1); return;
      case 'Tab':
        // Closes the menu, and the key moves on from the anchor. A list of links is walked with Tab.
        if (this.getAttribute('role') !== 'navigation') this.#root().close('tab');
        return;
      case 'Enter':
      case ' ':
        if (!item) return;
        // Enter follows a link by itself.
        if (item.type === 'link' && event.key === 'Enter') return;
        event.preventDefault();
        if (item.type === 'link') item.focusTarget.click();
        else this.#choose(item, event);
        return;
      default:
    }
    if (!horizontal && event.key === forward && item?.items?.length && item.actionable) {
      event.preventDefault();
      this.#openSubmenu(item);
      return;
    }
    if (!horizontal && event.key === back && this.#parentMenu) {
      event.preventDefault();
      this.close('back');
      return;
    }
    // A letter: the next item whose label starts with it.
    if (event.key.length === 1 && event.key !== ' ') {
      const letter = event.key.toLocaleLowerCase();
      const actionable = this.itemElements.filter((candidate) => candidate.actionable);
      const from = actionable.indexOf(item);
      for (let step = 1; step <= actionable.length; step += 1) {
        const candidate = actionable[(from + step + actionable.length) % actionable.length];
        if (candidate.label.trim().toLocaleLowerCase().startsWith(letter)) {
          event.preventDefault();
          this.#focusByKey(candidate.focusTarget);
          return;
        }
      }
    }
  }
}
