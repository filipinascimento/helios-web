import { HeliosElement } from '../../core/HeliosElement.js';
import { icon, setIcon } from '../../core/icons.js';
import { menuItemStyles } from './HeliosMenuItem.styles.js';

const ROLES = Object.freeze({ item: 'menuitem', radio: 'menuitemradio', checkbox: 'menuitemcheckbox', link: 'menuitem' });

/**
 * One row of a menu: a command, a choice that can be checked, a link, a
 * separator or a heading. A `HeliosMenu` creates its items from `items`; they
 * can also be written as children of a `<helios-menu>`.
 *
 * @public
 * @example
 * <helios-menu anchor="more">
 *   <helios-menu-item item-id="rename" label="Rename…" icon="attributes"></helios-menu-item>
 *   <helios-menu-item type="separator"></helios-menu-item>
 *   <helios-menu-item item-id="remove" label="Remove" danger></helios-menu-item>
 * </helios-menu>
 */
export class HeliosMenuItem extends HeliosElement {
  static tag = 'helios-menu-item';

  static styles = [menuItemStyles];

  static properties = {
    /** What the menu reports when the item is chosen. */
    itemId: { type: String, attribute: 'item-id', default: '' },
    /** The text of the row. */
    label: { type: String, default: '' },
    /** An icon name from the registry. */
    icon: { type: String, default: '' },
    /** A shortcut or a short note at the end of the row. */
    hint: { type: String, default: '' },
    /** `'item'`, `'radio'`, `'checkbox'`, `'link'`, `'separator'` or `'heading'`. */
    type: { type: String, default: 'item', values: ['item', 'radio', 'checkbox', 'link', 'separator', 'heading'] },
    /** For `radio` and `checkbox`. */
    checked: { type: Boolean, default: false },
    /** The radio group: choosing an item unchecks the others of its group. */
    group: { type: String, default: '' },
    /** A disabled item is shown, is skipped by the keyboard and cannot be chosen. */
    disabled: { type: Boolean, default: false },
    /** Marks an action that removes something. */
    danger: { type: Boolean, default: false },
    /** For `link`: where it leads. */
    href: { type: String, default: '' },
    /** For `link`: where it opens. Default: a new tab. */
    target: { type: String, default: '' },
    /** For `checkbox`: the menu stays open when the item is chosen. */
    keepOpen: { type: Boolean, attribute: 'keep-open', default: false },
    /** The items of a submenu: `MenuItemSpec[]`. */
    items: { type: Array, attribute: false, default: null },
    /** Called with the event when the item is chosen, after the menu closed. */
    run: { type: Object, attribute: false, default: null },
    /** Set by the menu whose items lie in a row: the item is a square, and a checked one looks pressed. */
    compact: { type: Boolean, attribute: false, default: false },
    /** Set by a menu that is a list of links: the link has no menu role and keeps its place in the tab order. */
    plain: { type: Boolean, attribute: false, default: false },
  };

  /** The description the item was made from, when a menu made it from `items`. @type {object | null} */
  spec = null;

  #mark = null;
  #check = null;
  #dot = null;
  #icon = null;
  #label = null;
  #hint = null;
  #more = null;
  #link = null;
  #target = null;

  render() {
    const doc = this.ownerDocument;
    this.#check = icon('check', { document: doc });
    this.#check.classList.add('helios-menu-item__check');
    this.#dot = this.el('span', { class: 'helios-menu-item__dot' });
    this.#mark = this.el('span', { class: 'helios-menu-item__mark', 'aria-hidden': 'true' }, this.#check, this.#dot);
    this.#icon = icon('panel', { document: doc });
    this.#icon.classList.add('helios-menu-item__icon');
    this.#label = this.el('span', { class: 'helios-menu-item__label' });
    this.#hint = this.el('span', { class: 'helios-menu-item__hint' });
    this.#more = icon('chevron-right', { document: doc });
    this.#more.classList.add('helios-menu-item__more');
    this.replaceChildren(this.#mark, this.#icon, this.#label, this.#hint, this.#more);
  }

  /** The element that takes focus and carries the role: the link of a link, else the item; `null` for a separator and a heading. @returns {HTMLElement | null} */
  get focusTarget() {
    this.prepare();
    if (this.type === 'separator' || this.type === 'heading') return null;
    return this.type === 'link' ? this.#link : this;
  }

  /** Whether the item can be chosen. @returns {boolean} */
  get actionable() {
    return !this.disabled && this.type !== 'separator' && this.type !== 'heading';
  }

  update() {
    const { type } = this;
    const row = type === 'link' ? this.#linkElement() : this;
    // The parts lie in the link of a link, else in the item.
    if (this.#mark.parentNode !== row) row.append(this.#mark, this.#icon, this.#label, this.#hint, this.#more);
    if (type !== 'link' && this.#link) {
      this.#link.remove();
      this.#link = null;
    }
    this.setAttribute('data-type', type);
    this.toggleAttribute('data-danger', this.danger);
    this.toggleAttribute('data-compact', this.compact);
    // A row of a list of links: taller than an item of a menu, as a link of a page is.
    this.toggleAttribute('data-plain', this.plain && type === 'link');
    this.toggleAttribute('data-disabled', this.disabled);

    const checkable = type === 'radio' || type === 'checkbox';
    this.#mark.hidden = !checkable || this.compact;
    this.#check.toggleAttribute('hidden', !(type === 'checkbox' && this.checked));
    this.#dot.hidden = !(type === 'radio' && this.checked);
    this.#icon.toggleAttribute('hidden', !this.icon);
    if (this.icon) setIcon(this.#icon, this.icon, { icons: this.context('registry')?.icons ?? null });
    this.#label.textContent = this.label;
    this.#hint.textContent = type === 'separator' ? '' : this.hint;
    this.#more.toggleAttribute('hidden', !this.items?.length);

    const target = this.focusTarget;
    if (this.#target && this.#target !== target) this.#clear(this.#target);
    this.#target = target;
    if (!target) {
      // A separator separates; a heading is read with the items after it.
      this.setAttribute('role', type === 'separator' ? 'separator' : 'presentation');
      this.removeAttribute('data-menu-target');
      return;
    }
    if (target !== this) this.setAttribute('role', 'none');
    target.setAttribute('data-menu-target', '');
    if (this.plain && type === 'link') {
      target.removeAttribute('role');
      target.removeAttribute('tabindex');
    } else {
      target.setAttribute('role', ROLES[type]);
      target.tabIndex = -1;
    }
    if (checkable) target.setAttribute('aria-checked', String(this.checked));
    else target.removeAttribute('aria-checked');
    if (this.disabled) target.setAttribute('aria-disabled', 'true');
    else target.removeAttribute('aria-disabled');
    // An item that opens a submenu says so before it is opened. The submenu keeps `aria-expanded` up to date.
    if (this.items?.length) {
      target.setAttribute('aria-haspopup', 'menu');
      if (!target.hasAttribute('aria-expanded')) target.setAttribute('aria-expanded', 'false');
    } else if (!target.hasAttribute('aria-controls')) {
      target.removeAttribute('aria-haspopup');
      target.removeAttribute('aria-expanded');
    }
    if (type === 'link') {
      // A disabled link leads nowhere.
      if (this.href && !this.disabled) target.setAttribute('href', this.href);
      else target.removeAttribute('href');
      target.setAttribute('target', this.target || '_blank');
      target.setAttribute('rel', 'noopener');
    }
  }

  #linkElement() {
    this.#link ??= this.el('a', { class: 'helios-menu-item__link' });
    if (this.#link.parentNode !== this) this.append(this.#link);
    return this.#link;
  }

  // The item is no longer what takes focus: its link is, or nothing.
  #clear(target) {
    for (const name of ['data-menu-target', 'aria-checked', 'aria-disabled', 'tabindex', 'aria-haspopup', 'aria-expanded', 'aria-controls']) target.removeAttribute(name);
    if (target === this) this.removeAttribute('role');
  }
}
