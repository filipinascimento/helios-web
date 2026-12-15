import { HeliosElement } from '../../core/HeliosElement.js';
import { watchChildren } from '../../core/children.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosSwitch } from '../controls/HeliosSwitch.js';
import { HeliosSettingMark } from './HeliosSettingMark.js';
import { HeliosSettingRow } from './HeliosSettingRow.js';
import { settingGroupStyles } from './HeliosSettingGroup.styles.js';

/**
 * The keys of the bound controls inside an element, in document order.
 * @param {Element} root
 * @returns {string[]}
 */
export function boundKeysIn(root) {
  const keys = new Set();
  for (const control of root.querySelectorAll('.helios-control')) {
    const key = control.bindingKey ?? control.key;
    if (key) keys.add(key);
  }
  return [...keys];
}

const toKebab = (text) => String(text ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * A titled set of settings rows. With `toggle-key` its first row is a switch
 * that enables the rest; with `section` it can open as a panel of its own.
 *
 * With a heading it is a group (`role="group"`) named by it. The heading is
 * an `<h3>` that holds the title and nothing else: the mark and the button
 * that opens the group as a panel stand beside it in the heading bar. Without
 * a heading it is a group only when it is given a name (`label`, the
 * attribute `aria-label`): rows that nothing names have no role.
 *
 * @public
 * @fires helios-section-detach - `{ section }` when the detach button is pressed
 * @example
 * <helios-setting-group heading="Shading" section="shading" toggle-key="behaviors.appearance.shadedEnabled">
 *   <helios-setting key="behaviors.appearance.shadedDiffuseStrength"></helios-setting>
 * </helios-setting-group>
 */
export class HeliosSettingGroup extends HeliosElement {
  static tag = 'helios-setting-group';

  static styles = [settingGroupStyles];

  static properties = {
    /** The title. Empty draws no heading bar. */
    heading: { type: String, default: '' },
    /** The name of a group without a heading, for a reader: it is not drawn. A heading names the group before it. */
    label: { type: String, attribute: 'aria-label', default: '' },
    /** The group's id within its tab. Default: `section`, else the heading in kebab case. */
    groupId: { type: String, attribute: 'group-id', default: '' },
    /** A section id of the view. When set, the group can open as its own panel and shows the detach button. */
    section: { type: String, default: '' },
    /** A boolean key that enables the group. */
    toggleKey: { type: String, attribute: 'toggle-key', default: '' },
    /** The label of the row with the switch. Default: "Enable" and the heading in lower case. */
    toggleLabel: { type: String, attribute: 'toggle-label', default: '' },
    /** The keys or prefixes the group's mark covers. Default: the keys of the settings inside. */
    keys: { type: Array, attribute: 'keys', default: null },
    /** Hides the heading bar: set by a panel that shows this section alone. */
    headingHidden: { type: Boolean, attribute: 'heading-hidden', default: false },
  };

  #heading;
  #title;
  #mark;
  #detach = null;
  #power = null;
  #switch = null;
  #state = null;
  #body;
  #settings = null;
  #watchedKey = '';
  #stopToggle = null;
  #stopWatching = [];
  #keysStale = true;
  #covered = '';

  render() {
    const own = [...this.childNodes];
    // The heading is the title alone. What can be pressed in the bar stands beside it: inside it, a reader would
    // get the names of the buttons as the text of the heading.
    this.#title = this.el('h3', { class: 'helios-setting-group__title', id: this.uid('heading') });
    this.#mark = this.el(HeliosSettingMark, { keys: [] });
    this.#heading = this.el('div', { class: 'helios-setting-group__heading' });
    this.#body = this.el('div', { class: 'helios-setting-group__body', id: this.uid('body') });
    this.renderHeading(this.#heading, this.#title, this.#mark);
    this.append(this.#heading, this.#body);
    this.#body.append(...own);
  }

  connected() {
    this.#stopWatching = [
      // Content given after the group was built goes to the body.
      watchChildren(this, () => this.#collect()),
      watchChildren(this.#body, () => this.#keysChanged()),
    ];
    this.#collect();
    // A control inside that became changed, or default again, may be one the mark did not cover yet.
    this.listen(this.#body, 'helios-status', () => this.#keysChanged());
  }

  disconnected() {
    for (const stop of this.#stopWatching) stop();
    this.#stopWatching = [];
    this.#stopToggle?.();
    this.#stopToggle = null;
    this.#settings = null;
    this.#watchedKey = '';
  }

  contextChanged(key) {
    if (key === 'settings') this.requestUpdate();
  }

  update(changed) {
    const heading = this.heading;
    const bar = Boolean(heading) && !this.headingHidden;
    if (this.#title.textContent !== heading) this.#title.textContent = heading;
    this.#heading.hidden = !bar;
    this.toggleAttribute('data-heading', bar);
    // A group has a name: its heading, or the label it was given. Rows that nothing names are no group.
    if (heading) this.setAttribute('aria-labelledby', this.#title.id);
    else this.removeAttribute('aria-labelledby');
    if (heading || this.label) this.setAttribute('role', 'group');
    else this.removeAttribute('role');
    const id = this.resolvedGroupId;
    if (id) this.setAttribute('data-group', id);
    else this.removeAttribute('data-group');
    this.#mark.name = heading;

    if (changed.has('section') || changed.has('heading') || changed.has('headingHidden')) this.#syncDetach();
    if (changed.has('toggleKey') || changed.has('toggleLabel') || changed.has('heading')) this.#syncPower();
    this.#watchToggle();
    if (this.#keysStale || changed.has('keys') || changed.has('toggleKey')) this.#cover();
  }

  /** The body: where the group's rows go. @returns {HTMLElement} */
  get contentRoot() {
    this.prepare();
    return this.#body;
  }

  /** The heading bar: the row that holds the heading (an `<h3>` with the title), the mark and the detach button. @returns {HTMLElement} */
  get headingElement() {
    this.prepare();
    return this.#heading;
  }

  /** The scope mark in the heading bar, beside the heading. @returns {HeliosSettingMark} */
  get markElement() {
    this.prepare();
    return this.#mark;
  }

  /** The group's id within its tab: `groupId`, else `section`, else the heading in kebab case. @returns {string} */
  get resolvedGroupId() {
    return this.groupId || this.section || toKebab(this.heading);
  }

  /** Whether the group is switched on. `true` for a group without a switch. @returns {boolean} */
  get enabled() {
    if (!this.toggleKey || !this.#settings) return true;
    return Boolean(this.#settings.get(this.toggleKey));
  }

  /**
   * Fills the heading bar. The default places the title, then the mark; the
   * detach button follows at the end. Override to add a count, a help link or
   * a preset menu: beside the title, not inside it, so that the heading reads
   * as its title alone.
   * @protected
   * @param {HTMLElement} heading - The heading bar, a `<div>`.
   * @param {HTMLElement} title - The `<h3>` that holds the heading text and names the group.
   * @param {HeliosSettingMark} mark - The group's mark.
   */
  renderHeading(heading, title, mark) {
    heading.append(title, mark);
  }

  /**
   * Creates the row that enables the group. The default is a row with the
   * state text and a switch bound to `toggleKey`. Override for a different
   * enabling control; return the row and the control that is bound to the key.
   * @protected
   * @returns {{ row: HTMLElement, control: HTMLElement, state: HTMLElement | null }}
   */
  renderPower() {
    const state = this.el('span', { class: 'helios-setting-group__state', 'aria-hidden': 'true' });
    const control = this.el(HeliosSwitch, { key: this.toggleKey });
    const row = this.el(HeliosSettingRow, { class: 'helios-setting-group__power', layout: 'spread', for: control },
      this.el('div', { class: 'helios-setting-group__switch' }, state, control));
    return { row, control, state };
  }

  #collect() {
    const moved = [];
    for (const node of [...this.childNodes]) {
      if (node === this.#heading || node === this.#body || node === this.#power) continue;
      moved.push(node);
    }
    if (moved.length) this.#body.append(...moved);
    this.#keysChanged();
  }

  #keysChanged() {
    if (Array.isArray(this.keys)) return;
    this.#keysStale = true;
    this.requestUpdate();
  }

  // Tells the mark what it covers.
  #cover() {
    this.#keysStale = false;
    const keys = Array.isArray(this.keys) ? [...this.keys] : boundKeysIn(this.#body);
    if (this.toggleKey && !keys.includes(this.toggleKey)) keys.unshift(this.toggleKey);
    const signature = keys.join('\n');
    if (signature === this.#covered) return;
    this.#covered = signature;
    this.#mark.keys = keys;
  }

  #syncDetach() {
    const wanted = Boolean(this.section) && Boolean(this.heading) && !this.headingHidden;
    if (!wanted) {
      this.#detach?.remove();
      this.#detach = null;
      return;
    }
    const label = this.t('group.detach', { heading: this.heading });
    if (!this.#detach) {
      this.#detach = this.el(HeliosIconButton, {
        class: 'helios-setting-group__detach',
        icon: 'detach',
        label,
        on: { click: () => this.emit('helios-section-detach', { section: this.section }) },
      });
      this.#heading.append(this.#detach);
    } else if (this.#detach.label !== label) {
      this.#detach.label = label;
    }
  }

  #syncPower() {
    if (!this.toggleKey) {
      this.#power?.remove();
      this.#power = null;
      this.#switch = null;
      this.#state = null;
      return;
    }
    if (!this.#power) {
      const { row, control, state } = this.renderPower();
      this.#power = row;
      this.#switch = control;
      this.#state = state;
      this.#body.before(row);
    }
    if (this.#switch.key !== this.toggleKey) this.#switch.key = this.toggleKey;
    this.#switch.setAttribute('aria-controls', this.#body.id);
    this.#power.label = this.toggleLabel || this.t('group.enable', { heading: this.heading.toLowerCase() });
  }

  // Follows the key that enables the group.
  #watchToggle() {
    const key = this.toggleKey;
    const settings = key ? this.context('settings') ?? null : null;
    if (settings !== this.#settings || key !== this.#watchedKey) {
      this.#stopToggle?.();
      this.#stopToggle = null;
      this.#settings = settings;
      this.#watchedKey = key;
      if (settings && key) this.#stopToggle = settings.subscribe(key, () => this.requestUpdate());
    }
    const on = this.enabled;
    if (this.#body.hidden === on) this.#body.hidden = !on;
    this.toggleAttribute('data-off', !on);
    if (this.#state) {
      this.#state.textContent = this.t(on ? 'switch.on' : 'switch.off');
      this.#state.toggleAttribute('data-on', on);
    }
  }
}
