import { HeliosElement } from '../../core/HeliosElement.js';
import { watchChildren } from '../../core/children.js';
import { activeElementOf, rovingFocus } from '../../core/focus.js';
import { frameThrottle } from '../../core/timing.js';
import { attachScrollHints } from '../surfaces/scrollHints.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosMenu } from '../windows/HeliosMenu.js';
import { barStyles } from './HeliosBar.styles.js';

/**
 * A row or column of items that is one stop in the Tab order: Tab enters the
 * bar at the item that had focus last and leaves it; the arrow keys along the
 * orientation move between items; Home and End go to the first and the last.
 *
 * The toolbar, the canvas toolbar, the navigation rail, the status bar and
 * the tab bar extend this class. A subclass sets `static role`, and builds
 * its items in `renderItems()` or takes them as children. An item is any
 * descendant that matches `static itemSelector`.
 *
 * With `overflow="menu"` the items that do not fit leave the bar, and a last
 * item "More" opens a menu of them. `menuItemFor(item)` says how an item is
 * shown in that menu.
 *
 * @public
 * @abstract
 * @example
 * class LabToolbar extends HeliosBar {
 *   static tag = 'lab-toolbar';
 *   static role = 'toolbar';
 *   renderItems() {
 *     return ['Fit', 'Reset'].map((label) => this.el(HeliosButton, { label, dataset: { barItem: '' } }));
 *   }
 * }
 */
export class HeliosBar extends HeliosElement {
  static abstract = true;

  static styles = [barStyles];

  /** Which descendants are items. */
  static itemSelector = '[data-bar-item]';

  /** The role of the bar: `toolbar`, `tablist`, `navigation` or `status`. */
  static role = 'toolbar';

  /** Whether the arrow keys lead from the last item back to the first. */
  static wrapFocus = false;

  /**
   * Whether the bars inside this one are its parts: the whole is one stop in
   * the Tab order, and this bar moves the focus between the items of all of
   * them (`moveFocus`). The canvas toolbar is one.
   */
  static composite = false;

  static properties = {
    /** The direction items flow in: `'horizontal'` or `'vertical'`. */
    orientation: { type: String, default: 'horizontal', values: ['horizontal', 'vertical'] },
    /** The accessible name of the bar. */
    label: { type: String, default: '' },
    /**
     * What happens when the items do not fit: `'none'` (they shrink, or are
     * clipped), `'wrap'` (further lines), `'scroll'` (the bar scrolls along
     * its orientation, with scroll hints and no scrollbar) or `'menu'` (the
     * items that do not fit move into the menu of a last item "More").
     */
    overflow: { type: String, default: 'none', values: ['none', 'wrap', 'scroll', 'menu'] },
  };

  #track = null;
  #outer = null;         // the composite bar this one is a part of: its tab stop and its arrow keys are that bar's
  #roving = null;
  #hints = null;
  #hintAxis = '';
  #stopWatching = null;
  #more = null;          // the item that opens the menu of the items that do not fit
  #moved = [];           // the items that are in that menu, in order
  #menu = null;
  #sizes = null;
  #room = -1;
  #fitSoon = frameThrottle(() => this.#refit());

  render() {
    const own = [...this.childNodes];
    this.classList.add('helios-bar');
    // The track lays the items out and is nothing to a reader: the items are the children of the bar.
    this.#track = this.el('div', { class: 'helios-bar__track', role: 'presentation' });
    this.append(this.#track);
    if (own.length) this.#track.append(...own);
    const items = this.renderItems();
    if (items) this.#track.append(...[items].flat());
  }

  connectedCallback() {
    this.#outer = this.#compositeAround();
    super.connectedCallback();
    // Items given after the bar was built go to the track.
    this.#stopWatching = watchChildren(this, () => this.#collect());
    this.#collect();
    this.#startRoving();
    this.#syncHints();
    this.#syncOverflow();
  }

  disconnectedCallback() {
    this.#stopWatching?.();
    this.#stopWatching = null;
    this.#sizes?.disconnect();
    this.#sizes = null;
    this.#fitSoon.cancel();
    // The "More" item and its menu are built again when the bar is back in a page.
    this.#menu?.dismiss('removed');
    this.#menu = null;
    for (const item of this.#moved) {
      item.hidden = false;
      item.removeAttribute('data-bar-moved');
    }
    this.#moved = [];
    this.#more?.remove();
    this.#more = null;
    this.#room = -1;
    this.#outer = null;
    this.#roving = null;   // its listeners went with the element's signal
    this.#hints?.release();
    this.#hints = null;
    super.disconnectedCallback();
  }

  update(changed) {
    // A part of a composite bar is a group of that bar's items.
    const role = this.#outer ? 'group' : this.constructor.role;
    if (role) this.setAttribute('role', role);
    // A composite bar has arms of both orientations.
    if ((role === 'toolbar' || role === 'tablist') && !this.constructor.composite) this.setAttribute('aria-orientation', this.orientation);
    else this.removeAttribute('aria-orientation');
    if (this.label) this.setAttribute('aria-label', this.label);
    else this.removeAttribute('aria-label');
    this.#track.setAttribute('data-orientation', this.orientation);
    this.#track.setAttribute('data-overflow', this.overflow);
    // A track that scrolls is not a tab stop of its own (Firefox, and Chromium when its items are all -1): the
    // items are. Only such a track takes the attribute: an element that can take focus stays in the accessibility
    // tree, between the bar and its items.
    if (this.overflow === 'scroll') this.#track.setAttribute('tabindex', '-1');
    else this.#track.removeAttribute('tabindex');
    if (changed.has('orientation') && changed.get('orientation') !== undefined) this.#startRoving();
    if (changed.has('overflow') || changed.has('orientation')) {
      this.#syncHints();
      this.#syncOverflow();
    }
    this.refreshItems();
  }

  contextChanged(key) {
    if (key === 'tooltips' && this.isConnected) this.#syncHints(true);
  }

  /** The element that holds the items, and scrolls when `overflow` is `scroll`. @returns {HTMLElement} */
  get trackElement() {
    this.prepare();
    return this.#track;
  }

  /** Where children given to the bar go: its track. @returns {HTMLElement} */
  get contentRoot() {
    this.prepare();
    return this.#track;
  }

  /** The items that can take focus, in order: not disabled, not hidden. @returns {HTMLElement[]} */
  get items() {
    if (this.#roving) return this.#roving.items();
    const outer = this.#outer?.#roving;
    if (outer) return outer.items().filter((item) => this.contains(item));
    return [...this.trackElement.querySelectorAll(this.constructor.itemSelector)];
  }

  /**
   * The items that do not fit and are listed in the menu of the "More" item,
   * in order. Empty unless `overflow` is `'menu'`. Each carries `data-bar-moved`.
   * @returns {HTMLElement[]}
   */
  get movedItems() {
    return [...this.#moved];
  }

  /** The "More" item, while some items do not fit. @returns {HTMLElement | null} */
  get moreElement() {
    return this.#moved.length ? this.#more : null;
  }

  /**
   * Moves focus to an item.
   * @param {number | string} [item] - An index among `items`, or the `id` or `data-item-id` of an item. Default: the item that is the tab stop.
   */
  focusItem(item) {
    const items = this.items;
    const target = typeof item === 'number'
      ? items[item]
      : item == null ? undefined : items.find((entry) => entry.id === item || entry.dataset.itemId === item);
    if (item != null && !target) return;
    if (this.#roving) this.#roving.focus(target);
    // A part of a composite bar: the tab stop is that bar's. Without an item, the first of this part.
    else this.#outer?.#roving?.focus(target ?? items[0]);
  }

  /**
   * Tells the bar that its items changed: one of them was added, removed,
   * hidden, disabled or selected. The tab stop and the separators follow.
   */
  refreshItems() {
    if (this.overflow === 'menu' || this.#moved.length) this.#refit();
    else {
      this.#syncSeparators();
      this.#roving?.update();
    }
    // The items of a part are items of the composite bar it stands in.
    this.#outer?.refreshItems();
    this.#hints?.refresh();
  }

  /**
   * Makes an item the tab stop without moving focus: for a subclass whose
   * selected item is the one Tab enters at.
   * @protected
   * @param {HTMLElement | null} item
   */
  setTabStop(item) {
    (this.#roving ?? this.#outer?.#roving)?.setCurrent(item);
  }

  /**
   * Says where an arrow key, Home or End leads from an item. The default
   * gives no answer, and the focus moves along the orientation. A bar whose
   * items are not in one line answers itself.
   * @protected
   * @param {KeyboardEvent} event
   * @param {HTMLElement} item - The item that has focus.
   * @param {HTMLElement[]} items - The items that can take focus, in order.
   * @returns {HTMLElement | null | undefined} The item to move to (the same one to stay); `null` to leave the key alone; `undefined` for the move along the orientation.
   */
  // eslint-disable-next-line no-unused-vars
  moveFocus(event, item, items) {
    return undefined;
  }

  /**
   * Builds the items. Called once, by `render()`. The default bar takes its
   * items as children.
   * @protected
   * @returns {Node[] | Node | void}
   */
  renderItems() {}

  /**
   * Describes an item that does not fit, for the menu of the "More" item.
   * The default reads the item: its name, its icon, and whether it is
   * disabled or pressed; choosing the entry presses the item. A subclass
   * that knows more about its items (a command, a submenu) overrides this.
   * @protected
   * @param {HTMLElement} item
   * @returns {import('../windows/HeliosMenu.js').MenuItemSpec}
   */
  menuItemFor(item) {
    const state = item.getAttribute('aria-pressed') ?? item.getAttribute('aria-checked');
    const spec = {
      id: item.dataset.itemId || item.id || '',
      label: (typeof item.label === 'string' && item.label) || item.getAttribute('aria-label') || item.textContent.trim(),
      disabled: item.disabled === true || item.getAttribute('aria-disabled') === 'true',
      run: () => item.click(),
    };
    if (typeof item.icon === 'string' && item.icon) spec.icon = item.icon;
    if (state !== null) {
      spec.type = 'checkbox';
      spec.checked = state === 'true';
    }
    return spec;
  }

  /**
   * Builds the "More" item. Called once, when items first do not fit.
   * @protected
   * @returns {HTMLElement} An element that matches `static itemSelector`.
   */
  renderMore() {
    return this.el(HeliosIconButton, { icon: 'more', label: this.t('action.more'), variant: 'quiet', expanded: false, dataset: { barItem: '', barMore: '' } });
  }

  // With `overflow="menu"` the bar watches its own size, and fits once a frame.
  #syncOverflow() {
    const wanted = this.isConnected && this.overflow === 'menu';
    if (wanted && !this.#sizes) {
      const view = this.ownerDocument.defaultView;
      this.#sizes = new view.ResizeObserver(() => {
        if (this.#roomNow() !== this.#room) this.#fitSoon();
      });
      this.#sizes.observe(this);
    } else if (!wanted && this.#sizes) {
      this.#sizes.disconnect();
      this.#sizes = null;
      this.#fitSoon.cancel();
    }
  }

  #roomNow() {
    return this.orientation === 'horizontal' ? this.#track.clientWidth : this.#track.clientHeight;
  }

  #refit() {
    const target = this.#fit();
    this.#syncSeparators();
    this.#roving?.update();
    // Focus was on an item that left the bar, or on a "More" item that is not needed any more.
    if (target) this.#roving?.focus(target === this ? this.#roving.items().at(-1) : target);
  }

  // Decides which items stay in the bar: as many, from the first, as fit
  // together with the "More" item. One measurement, with every item shown.
  // Returns where focus goes when the item that had it is not shown any more.
  #fit() {
    if (!this.isConnected) return null;
    const track = this.#track;
    const before = this.#moved;
    const active = activeElementOf(this);
    for (const item of before) {
      item.hidden = false;
      item.removeAttribute('data-bar-moved');
    }
    this.#moved = [];
    let moved = [];
    this.#room = -1;
    if (this.overflow === 'menu') {
      const horizontal = this.orientation === 'horizontal';
      const shown = [...track.querySelectorAll(`:scope > ${this.constructor.itemSelector}`)].filter((item) => item !== this.#more && !item.hidden);
      this.#syncSeparators();   // the lines between groups, with every item shown
      const room = this.#roomNow();
      this.#room = room;
      if (shown.length) {
        const box = track.getBoundingClientRect();
        const style = this.ownerDocument.defaultView.getComputedStyle(track);
        // Boxes are measured on screen; the room is in layout pixels.
        const scale = (horizontal ? box.width / track.offsetWidth : box.height / track.offsetHeight) || 1;
        const rtl = horizontal && style.direction === 'rtl';
        const ends = shown.map((item) => {
          const rect = item.getBoundingClientRect();
          if (!horizontal) return (rect.bottom - box.top) / scale;
          return (rtl ? box.right - rect.left : rect.right - box.left) / scale;
        });
        if (ends.at(-1) > room + 0.5) {
          if (!this.#more) {
            this.#more = this.renderMore();
            this.#more.setAttribute('aria-haspopup', 'menu');
            this.#more.setAttribute('aria-expanded', 'false');
            this.listen(this.#more, 'click', () => this.#toggleMenu());
          }
          const more = this.#more;
          more.hidden = false;
          if (track.lastElementChild !== more) track.append(more);
          const gap = Number.parseFloat(horizontal ? style.columnGap : style.rowGap) || 0;
          const moreBox = more.getBoundingClientRect();
          const moreSize = (horizontal ? moreBox.width : moreBox.height) / scale;
          let kept = 0;
          while (kept < shown.length && ends[kept] + gap + moreSize <= room + 0.5) kept += 1;
          moved = shown.slice(kept);
          // The "More" item belongs to the group of the item before it: no line between them.
          const group = kept ? shown[kept - 1].dataset.group : undefined;
          if (group === undefined) delete more.dataset.group;
          else more.dataset.group = group;
        }
      }
    }
    for (const item of moved) {
      item.hidden = true;
      item.setAttribute('data-bar-moved', '');
    }
    this.#moved = moved;
    const more = this.#more;
    if (more && !moved.length) {
      if (this.overflow === 'menu') more.hidden = true;
      else {
        more.remove();
        this.#more = null;
      }
    }
    // The menu lists what did not fit when it was opened.
    if (this.#menu && (moved.length !== before.length || moved.some((item, index) => item !== before[index]))) this.#menu.close('api');
    if (!active || !track.contains(active)) return null;
    if (moved.some((item) => item.contains(active))) return more;
    if (more && !moved.length && more.contains(active)) return this;
    return null;
  }

  #toggleMenu() {
    if (this.#menu) {
      this.#menu.close('trigger');
      return;
    }
    const items = [];
    let group = null;
    for (const item of this.#moved) {
      const itemGroup = item.dataset.group ?? '';
      if (group !== null && itemGroup !== group) items.push({ type: 'separator' });
      group = itemGroup;
      items.push(this.menuItemFor(item));
    }
    const menu = HeliosMenu.open(this.#more, items, {
      label: this.t('action.more'),
      placement: this.orientation === 'horizontal' ? 'bottom-end' : 'end',
    });
    this.#menu = menu;
    menu.addEventListener('helios-close', (event) => {
      if (event.target === menu && this.#menu === menu) this.#menu = null;
    });
  }

  #startRoving() {
    this.#roving?.destroy();
    this.#roving = null;
    // A part of a composite bar keeps no tab stop of its own.
    if (this.#outer) {
      this.#outer.#roving?.update();
      return;
    }
    this.#roving = rovingFocus(this.#track, {
      selector: this.constructor.itemSelector,
      orientation: this.orientation,
      wrap: this.constructor.wrapFocus,
      move: (event, item, items) => this.moveFocus(event, item, items),
      signal: this.signal,
    });
  }

  // The composite bar this one stands in, if any.
  #compositeAround() {
    for (let node = this.parentElement; node; node = node.parentElement) {
      if (node instanceof HeliosBar) return node.constructor.composite ? node : null;
    }
    return null;
  }

  // A line between two groups of items (`data-group`), when the bar shows more than one group.
  #syncSeparators() {
    const items = [...this.#track.querySelectorAll(`:scope > ${this.constructor.itemSelector}`)].filter((item) => !item.hidden);
    const wanted = new Set();
    let previous = null;
    for (const item of items) {
      const group = item.dataset.group ?? '';
      if (previous !== null && group !== previous) wanted.add(item);
      previous = group;
    }
    // A separator crosses the bar.
    const across = this.orientation === 'horizontal' ? 'vertical' : 'horizontal';
    for (const separator of [...this.#track.querySelectorAll(':scope > .helios-bar__separator')]) {
      const next = separator.nextElementSibling;
      if (wanted.has(next)) {
        wanted.delete(next);
        if (separator.getAttribute('aria-orientation') !== across) separator.setAttribute('aria-orientation', across);
      } else {
        separator.remove();
      }
    }
    for (const item of wanted) {
      item.before(this.el('span', { class: 'helios-bar__separator', role: 'separator', 'aria-orientation': across }));
    }
  }

  #syncHints(again = false) {
    const wanted = this.isConnected && this.overflow === 'scroll';
    if (this.#hints && (!wanted || again || this.#hintAxis !== this.orientation)) {
      this.#hints.release();
      this.#hints = null;
    }
    if (!wanted || this.#hints) return;
    this.#hintAxis = this.orientation;
    this.#hints = attachScrollHints(this.#track, {
      host: this,
      container: this,
      axes: [this.orientation === 'horizontal' ? 'x' : 'y'],
      label: (edge) => this.t(`scroll.${edge}`),
      tooltips: this.context('tooltips') ?? null,
    });
  }

  #collect() {
    const moved = [];
    for (const node of this.childNodes) {
      if (node === this.#track) continue;
      if (node.nodeType === 1 && node.classList.contains('helios-scroll-hint')) continue;
      moved.push(node);
    }
    if (moved.length) {
      this.#track.append(...moved);
      this.refreshItems();
    }
  }
}
