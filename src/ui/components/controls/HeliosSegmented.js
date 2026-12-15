import { activeElementOf } from '../../core/focus.js';
import { icon } from '../../core/icons.js';
import { setInternal } from '../../core/properties.js';
import { HeliosControl } from './HeliosControl.js';
import { segmentedStyles } from './HeliosSegmented.styles.js';
import { normalizeOptions, optionIndex } from '../../core/options.js';

/**
 * A row of exclusive choices, all visible. For two to five short options.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }`
 * @example
 * <helios-segmented label="Visibility" options='["Auto labels","All labels","Hidden"]' value="Auto labels"></helios-segmented>
 */
export class HeliosSegmented extends HeliosControl {
  static tag = 'helios-segmented';

  static styles = [segmentedStyles];

  static properties = {
    /** The choices: `[value, label]` pairs, `{ value, label, icon?, hint?, disabled? }` objects or plain strings. */
    options: { type: Array, attribute: 'options', default: null },
    /** The value of one option. Default: the first option's. */
    value: { type: Object, attribute: 'value' },
  };

  #options = [];
  #segments = [];

  renderControl() {
    this.setAttribute('role', 'radiogroup');
  }

  connected() {
    this.listen(this, 'click', (event) => {
      const segment = event.target.closest?.('.helios-segmented__option');
      if (!segment || !this.contains(segment)) return;
      this.#choose(this.#segments.indexOf(segment), false);
    });
    this.listen(this, 'keydown', (event) => {
      const count = this.#options.length;
      if (!count) return;
      const current = Math.max(0, this.#indexOf(this.value));
      const rtl = getComputedStyle(this).direction === 'rtl';
      const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
      const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
      let index;
      if (event.key === forward || event.key === 'ArrowDown') index = this.#step(current, 1);
      else if (event.key === backward || event.key === 'ArrowUp') index = this.#step(current, -1);
      else if (event.key === 'Home') index = this.#step(-1, 1);
      else if (event.key === 'End') index = this.#step(count, -1);
      else if (event.key === ' ' || event.key === 'Enter') index = this.#segments.indexOf(event.target);
      else return;
      event.preventDefault();
      if (index >= 0) this.#choose(index, true);
    });
  }

  /** The host is a group; the selected segment takes the focus. */
  get focusTarget() {
    return this.#segments[Math.max(0, this.#indexOf(this.value))] ?? this;
  }

  /** The group carries the name; a segment is named by its own text. */
  get nameTarget() {
    return this;
  }

  get accessibleLabel() {
    // With no label the group is named by its options.
    return super.accessibleLabel || this.#options.map((option) => option.label).join(' / ');
  }

  update(changed) {
    if (changed.has('options') || (this.#segments.length === 0 && this.options)) this.#rebuild();
    super.update(changed);
  }

  updateControl() {
    // A group with no option yet takes the focus itself. Once it has segments, one of them is the tab stop.
    if (this.#segments.length) this.removeAttribute('tabindex');
    const selected = this.#indexOf(this.value);
    const blocked = this.blocked;
    this.#segments.forEach((segment, index) => {
      const option = this.#options[index];
      const checked = index === selected;
      segment.setAttribute('aria-checked', String(checked));
      segment.setAttribute('aria-disabled', String(blocked || Boolean(option.disabled)));
      // One tab stop: the selected segment, or the first when none is selected.
      segment.tabIndex = !blocked && (checked || (selected < 0 && index === 0)) ? 0 : -1;
    });
  }

  normalizeValue(value) {
    const options = this.#options.length ? this.#options : normalizeOptions(this.options);
    if (!options.length) return value;
    const index = optionIndex(options, value);
    if (index >= 0) return options[index].value;
    const fallback = optionIndex(options, this.defaultValue);
    return options[fallback >= 0 ? fallback : 0].value;
  }

  /**
   * Fills one segment. Override to add an icon, a count or a colour chip.
   * @protected
   * @param {import('./options.js').ControlOption} option
   * @param {number} index
   * @returns {Node[]} The segment's content.
   */
  // eslint-disable-next-line no-unused-vars
  renderOption(option, index) {
    const content = [];
    if (option.icon) content.push(icon(option.icon, { icons: this.context('registry')?.icons, document: this.ownerDocument }));
    content.push(this.el('span', { class: 'helios-segmented__label', text: option.label }));
    return content;
  }

  #indexOf(value) {
    return optionIndex(this.#options, value);
  }

  // The next option that is not disabled, wrapping.
  #step(from, direction) {
    const count = this.#options.length;
    for (let offset = 1; offset <= count; offset += 1) {
      const index = ((from + direction * offset) % count + count) % count;
      if (!this.#options[index].disabled) return index;
    }
    return -1;
  }

  #choose(index, moveFocus) {
    const option = this.#options[index];
    if (!option || option.disabled || this.blocked || this.readOnly) return;
    this.commit(option.value);
    if (moveFocus) this.#segments[this.#indexOf(this.value)]?.focus();
  }

  #rebuild() {
    const hadFocus = this.contains(activeElementOf(this));
    this.#options = normalizeOptions(this.options);
    this.#segments = this.#options.map((option, index) => {
      const segment = this.el('span', { class: 'helios-segmented__option', role: 'radio' });
      if (option.hint) {
        segment.setAttribute('data-helios-tooltip', option.hint);
        // The tooltip of a segment is its description too, unless it only repeats the segment's name.
        if (option.hint !== (option.ariaLabel || option.label)) segment.setAttribute('aria-description', option.hint);
      }
      if (option.ariaLabel) segment.setAttribute('aria-label', option.ariaLabel);
      segment.append(...this.renderOption(option, index));
      return segment;
    });
    this.replaceChildren(...this.#segments);
    if (this.#options.length && this.#indexOf(this.value) < 0) setInternal(this, 'value', this.normalizeValue(this.value));
    if (hadFocus) this.focusTarget.focus();
  }
}
