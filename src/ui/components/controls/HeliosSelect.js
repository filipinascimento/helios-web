import { setInternal } from '../../core/properties.js';
import { HeliosControl } from './HeliosControl.js';
import { selectStyles } from './HeliosSelect.styles.js';
import { normalizeOptions, optionIndex } from '../../core/options.js';

/**
 * A choice from a list, on a native `<select>`: the platform's own list on
 * phones, type-ahead, and correct behaviour inside scrolling panels.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }`
 * @example
 * <helios-select label="Blending" options='[["alpha","Alpha"],["additive","Additive"]]'></helios-select>
 */
export class HeliosSelect extends HeliosControl {
  static tag = 'helios-select';

  static styles = [selectStyles];

  static properties = {
    /** The choices: `[value, label]` pairs, `{ value, label, disabled?, group? }` objects or plain strings. Options with the same `group` share an `<optgroup>`. */
    options: { type: Array, attribute: 'options', default: null },
    /** The value of one option. A value that is not among the options is kept, and shown as unavailable. */
    value: { type: Object, attribute: 'value' },
    /** Shown when the value is empty. */
    placeholder: { type: String, default: '' },
    /** Sizes the control to its content. */
    compact: { type: Boolean, default: false },
  };

  /**
   * The value an option list gives back for a value read from the element:
   * the option's own value (a number stays a number), or the value itself
   * when no option holds it.
   * @param {unknown} options
   * @param {unknown} value
   * @returns {unknown}
   */
  static resolveValue(options, value) {
    const list = normalizeOptions(options);
    const index = optionIndex(list, value);
    return index >= 0 ? list[index].value : value;
  }

  /**
   * The value to show after the options are replaced: the current value when
   * an option still holds it, otherwise the wanted value or the first option's.
   * @param {unknown} options - The new options.
   * @param {unknown} current
   * @param {unknown} [wanted]
   * @returns {unknown}
   */
  static keepValue(options, current, wanted) {
    const list = normalizeOptions(options);
    if (wanted !== undefined) return HeliosSelect.resolveValue(list, wanted);
    if (optionIndex(list, current) >= 0) return HeliosSelect.resolveValue(list, current);
    return list.length ? list[0].value : current;
  }

  #input;
  #options = [];

  renderControl() {
    // The 0.12 class name, kept for host style sheets until 1.0 (14, section 10).
    this.classList.add('helios-ui-select');
    this.#input = this.el('select', { class: 'helios-select__input' });
    this.append(this.#input);
  }

  connected() {
    this.listen(this.#input, 'change', (event) => {
      event.stopPropagation();
      const option = this.#options[Number(this.#input.selectedOptions[0]?.dataset.index)];
      if (option) this.commit(option.value);
      // A refused change (read only) puts the selection back.
      this.#select();
    });
    this.listen(this.#input, 'input', (event) => event.stopPropagation());
  }

  get focusTarget() {
    return this.#input ?? this;
  }

  /**
   * Replaces the options, keeping the value when an option still holds it.
   * @param {unknown[]} options
   * @param {unknown} [value] - A value to select instead.
   */
  setOptions(options, value) {
    const next = HeliosSelect.keepValue(options, this.value, value);
    this.options = options;
    setInternal(this, 'value', next);
  }

  updateControl(changed) {
    if (changed.has('options') || changed.has('placeholder') || (this.#options.length === 0 && this.options)) this.#rebuild();
    this.#input.disabled = this.blocked;
    this.#select();
  }

  normalizeValue(value) {
    const options = this.#options.length ? this.#options : normalizeOptions(this.options);
    if (value === undefined || value === null) return options.length && !this.placeholder ? options[0].value : value;
    return HeliosSelect.resolveValue(options, value);
  }

  #rebuild() {
    this.#options = normalizeOptions(this.options);
    const doc = this.ownerDocument;
    const nodes = [];
    if (this.placeholder) {
      const empty = doc.createElement('option');
      empty.value = '';
      empty.textContent = this.placeholder;
      empty.disabled = true;
      empty.hidden = true;
      empty.dataset.role = 'placeholder';
      nodes.push(empty);
    }
    const groups = new Map();
    this.#options.forEach((option, index) => {
      const node = doc.createElement('option');
      node.textContent = option.label;
      node.dataset.index = String(index);
      node.disabled = Boolean(option.disabled);
      if (!option.group) {
        nodes.push(node);
        return;
      }
      let group = groups.get(option.group);
      if (!group) {
        group = doc.createElement('optgroup');
        group.label = option.group;
        groups.set(option.group, group);
        nodes.push(group);
      }
      group.append(node);
    });
    this.#input.replaceChildren(...nodes);
    // With no value and no placeholder, the value is the first option's.
    const empty = this.value === undefined || this.value === null;
    if (empty && this.#options.length && !this.placeholder) setInternal(this, 'value', this.#options[0].value);
  }

  // Shows the value: its option, the placeholder for an empty value, or an
  // extra disabled option for a value no option holds.
  #select() {
    const input = this.#input;
    input.querySelector('[data-role="unknown"]')?.remove();
    const index = optionIndex(this.#options, this.value);
    if (index >= 0) {
      const node = input.querySelector(`[data-index="${index}"]`);
      if (node) node.selected = true;
      return;
    }
    const empty = this.value === undefined || this.value === null || this.value === '';
    const placeholder = input.querySelector('[data-role="placeholder"]');
    if (empty && placeholder) {
      placeholder.selected = true;
      return;
    }
    if (empty) {
      input.selectedIndex = -1;
      return;
    }
    const unknown = this.ownerDocument.createElement('option');
    unknown.dataset.role = 'unknown';
    unknown.disabled = true;
    unknown.textContent = this.t('select.unknown', { value: String(this.value) });
    input.prepend(unknown);
    unknown.selected = true;
  }
}
