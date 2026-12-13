import { HeliosControl } from './HeliosControl.js';
import { checkListStyles } from './HeliosCheckList.styles.js';
import { optionalNumber } from './numeric.js';
import { normalizeOptions, optionIndex, orderByOptions } from '../../core/options.js';

/**
 * Several independent choices: which columns a table shows, which attributes
 * an export includes. The value lists the checked values in option order.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }`
 * @example
 * <helios-check-list label="Columns" options='["Name","Degree","Community"]' value='["Name"]' all-label="All columns"></helios-check-list>
 */
export class HeliosCheckList extends HeliosControl {
  static tag = 'helios-check-list';

  static styles = [checkListStyles];

  static properties = {
    /** The choices: `{ value, label, hint?, disabled? }` objects, `[value, label]` pairs or plain strings. */
    options: { type: Array, attribute: 'options', default: null },
    /** The checked values, in option order. */
    value: { type: Array, attribute: 'value', reflect: false, default: null },
    /** The fewest that may be checked. */
    min: { type: Number, default: 0 },
    /** The most that may be checked. Empty for no limit. */
    max: { type: Number },
    /** When set, a first row with this text checks or clears all. */
    allLabel: { type: String, attribute: 'all-label', default: '' },
  };

  /**
   * The value after one option is checked or cleared: the checked values in
   * option order, whatever order they were pressed in.
   * @param {unknown} options
   * @param {unknown[]} value - The checked values before.
   * @param {unknown} changed - The option's value.
   * @param {boolean} checked
   * @returns {unknown[]}
   */
  static toggle(options, value, changed, checked) {
    const list = normalizeOptions(options);
    const current = Array.isArray(value) ? value : [];
    const without = current.filter((entry) => optionIndex([{ value: entry }], changed) < 0);
    return orderByOptions(list, checked ? [...without, changed] : without);
  }

  #options = [];
  #boxes = [];
  #all = null;

  renderControl() {
    this.setAttribute('role', 'group');
  }

  connected() {
    this.listen(this, 'change', (event) => {
      const box = event.target;
      if (!box.classList?.contains('helios-check-list__box')) return;
      event.stopPropagation();
      if (box === this.#all) this.#toggleAll();
      else this.commit(HeliosCheckList.toggle(this.#options, this.value, this.#options[this.#boxes.indexOf(box)].value, box.checked));
      // The boxes show the value the control holds, also when the change was refused.
      this.requestUpdate('boxes');
    });
    this.listen(this, 'input', (event) => {
      if (event.target.classList?.contains('helios-check-list__box')) event.stopPropagation();
    });
  }

  get focusTarget() {
    return this.#all ?? this.#boxes[0] ?? this;
  }

  /** The group carries the name; each box is named by its own text. */
  get nameTarget() {
    return this;
  }

  update(changed) {
    if (changed.has('options') || changed.has('allLabel') || (this.#boxes.length === 0 && this.options)) this.#rebuild();
    super.update(changed);
  }

  updateControl() {
    this.removeAttribute('tabindex');
    const checked = this.#checked();
    const count = checked.length;
    const least = Math.max(0, optionalNumber(this.min) ?? 0);
    const most = optionalNumber(this.max) ?? Infinity;
    const blocked = this.blocked || this.readOnly;
    this.#boxes.forEach((box, index) => {
      const option = this.#options[index];
      const on = optionIndex(checked.map((value) => ({ value })), option.value) >= 0;
      box.checked = on;
      // At a limit, the boxes that would break it are disabled.
      const disabled = blocked || Boolean(option.disabled) || (on ? count <= least : count >= most);
      box.disabled = disabled;
      box.parentElement.toggleAttribute('data-disabled', disabled);
    });
    if (this.#all) {
      const available = this.#options.filter((option) => !option.disabled).length;
      const mixed = count > 0 && count < available;
      this.#all.checked = available > 0 && count >= available;
      this.#all.indeterminate = mixed;
      if (mixed) this.#all.setAttribute('aria-checked', 'mixed');
      else this.#all.removeAttribute('aria-checked');
      this.#all.disabled = blocked;
      this.#all.parentElement.toggleAttribute('data-disabled', blocked);
    }
  }

  normalizeValue(value) {
    const options = this.#options.length ? this.#options : normalizeOptions(this.options);
    return orderByOptions(options, Array.isArray(value) ? value : []);
  }

  #checked() {
    return this.normalizeValue(this.value);
  }

  #toggleAll() {
    const selectable = this.#options.filter((option) => !option.disabled);
    const checked = this.#checked();
    const least = Math.max(0, optionalNumber(this.min) ?? 0);
    const most = optionalNumber(this.max) ?? Infinity;
    // Disabled options keep their state either way.
    const fixed = checked.filter((value) => this.#options[optionIndex(this.#options, value)]?.disabled);
    const allOn = selectable.every((option) => optionIndex(checked.map((value) => ({ value })), option.value) >= 0);
    const wanted = allOn ? selectable.slice(0, Math.max(0, least - fixed.length)) : selectable.slice(0, Math.max(0, most - fixed.length));
    this.commit(orderByOptions(this.#options, [...fixed, ...wanted.map((option) => option.value)]));
  }

  #row(text, all) {
    const box = this.el('input', { class: 'helios-check-list__box', attrs: { type: 'checkbox' } });
    const row = this.el('label', { class: 'helios-check-list__item' }, box, this.el('span', { class: 'helios-check-list__text', text }));
    row.toggleAttribute('data-all', all);
    return [row, box];
  }

  #rebuild() {
    this.#options = normalizeOptions(this.options);
    const rows = [];
    this.#all = null;
    if (this.allLabel) {
      const [row, box] = this.#row(this.allLabel, true);
      this.#all = box;
      rows.push(row);
    }
    this.#boxes = this.#options.map((option) => {
      const [row, box] = this.#row(option.label, false);
      if (option.hint) {
        row.setAttribute('data-helios-tooltip', option.hint);
        row.setAttribute('data-helios-tooltip-kind', 'hint');
        box.setAttribute('aria-description', option.hint);
      }
      rows.push(row);
      return box;
    });
    this.replaceChildren(...rows);
  }
}
