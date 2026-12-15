import { activeElementOf } from '../../core/focus.js';
import { isExplicit } from '../../core/properties.js';
import { HeliosControl } from './HeliosControl.js';
import { numberFieldStyles } from './HeliosNumberField.styles.js';
import { clamp, clean, formatNumber, isInteger, lastDigitStep, optionalNumber, parseNumber } from './numeric.js';

/**
 * A number typed as text. Typing does not commit: Enter or leaving the field
 * does. The mouse wheel never changes the value.
 *
 * @public
 * @fires input - `{ value, key }`
 * @fires change - `{ value, previous, key }` on Enter, on blur and on an arrow key
 * @example
 * <helios-number-field label="Semantic zoom exponent" min="0" max="4" step="0.05" value="0.5"></helios-number-field>
 */
export class HeliosNumberField extends HeliosControl {
  static tag = 'helios-number-field';

  static styles = [numberFieldStyles];

  static properties = {
    /** The value. */
    value: { type: Number, reflect: false, default: 0 },
    /** The least value. A typed value below it is clamped on commit. Empty for none. */
    min: { type: Number },
    /** The greatest value. Empty for none. */
    max: { type: Number },
    /** The amount an arrow key changes the value. Empty (or `any`): an arrow changes the last shown digit. */
    step: { type: Number },
    /** Rounds on commit. Set by itself when `step` is a whole number of 1 or more. */
    integer: { type: Boolean, default: false },
    /** Shown after the number, for example `px` or `°`. Not part of the value. */
    unit: { type: String, default: '' },
    /** Significant digits shown when not editing. */
    digits: { type: Number, default: 4 },
    /** Shows the value rounded to this many decimals when not editing, instead of `digits` significant digits: 3 shows -113.243 and 0.577. */
    decimals: { type: Number },
    /**
     * The field may be empty: its value is then `null`, and clearing the text
     * commits `null`. A field bound to a key whose default is `null` (a width
     * that follows something else until one is given) is optional by itself.
     */
    optional: { type: Boolean, default: false },
    /** Shown while an optional field is empty. */
    placeholder: { type: String, default: '' },
  };

  #input;
  #editing = false;
  #typedInvalid = false;

  renderControl() {
    // The 0.12 class name, kept for host style sheets until 1.0 (14, section 10).
    this.classList.add('helios-ui-number');
    this.#input = this.el('input', {
      class: 'helios-number-field__input',
      attrs: { type: 'text', inputmode: 'decimal', role: 'spinbutton', autocomplete: 'off', spellcheck: 'false' },
    });
    this.append(this.#input);
  }

  connected() {
    const input = this.#input;
    this.listen(input, 'focus', () => {
      // The full number replaces the rounded one once the focus has settled:
      // whatever focused the field (the Tab key, a script that selects and
      // then focuses) has made its selection by then, and it is kept.
      queueMicrotask(() => this.#show());
    });
    this.listen(input, 'input', (event) => {
      event.stopPropagation();
      this.#editing = true;
      const value = this.parseValue(input.value);
      // Invalid only while the text typed is not a number (03, section 1, the states); an empty field is being retyped.
      this.#markTyped(value === undefined && input.value.trim() !== '');
      this.#say();
      this.#draft(value);
    });
    this.listen(input, 'change', (event) => event.stopPropagation());
    this.listen(input, 'blur', () => {
      this.#commitText();
      this.#show();
    });
    this.listen(input, 'keydown', (event) => this.#onKey(event));
    this.listen(input, 'paste', (event) => {
      // Lets a composite (a vector field) take a pasted list of numbers.
      const text = event.clipboardData?.getData('text') ?? '';
      const taken = !this.dispatchEvent(new CustomEvent('helios-paste', { detail: { text }, cancelable: true }));
      if (taken) event.preventDefault();
    });
  }

  get focusTarget() {
    return this.#input ?? this;
  }

  /** Whether the step, or `integer`, makes this a field of whole numbers. @returns {boolean} */
  get wholeNumbers() {
    // A composite may compute a whole step for a continuous range.
    if (this.embedded && isExplicit(this, 'integer')) return this.integer;
    return this.integer || isInteger(optionalNumber(this.step));
  }

  /** The value of the text being typed, or `undefined` when the field is not being edited or the text is not a number. @returns {number | undefined} */
  get draftValue() {
    return this.#editing ? this.parseValue(this.#input.value) : undefined;
  }

  updateControl() {
    const input = this.#input;
    this.toggleAttribute('data-scientific', /e[-+]?\d/i.test(this.formatValue(this.value)));
    const min = optionalNumber(this.min);
    const max = optionalNumber(this.max);
    input.disabled = this.blocked;
    input.readOnly = this.readOnly || this.busy;
    input.placeholder = this.placeholder;
    if (min === undefined) input.removeAttribute('aria-valuemin');
    else input.setAttribute('aria-valuemin', String(min));
    if (max === undefined) input.removeAttribute('aria-valuemax');
    else input.setAttribute('aria-valuemax', String(max));
    this.#show();
  }

  normalizeValue(value) {
    let number = optionalNumber(value);
    if (number === undefined && this.optional) return null;
    if (number === undefined) number = optionalNumber(this.defaultValue) ?? 0;
    if (this.wholeNumbers) number = Math.round(number);
    return clean(clamp(number, optionalNumber(this.min), optionalNumber(this.max)));
  }

  formatValue(value) {
    if (this.optional && optionalNumber(value) === undefined) return '';
    const number = optionalNumber(value) ?? 0;
    const decimals = optionalNumber(this.decimals);
    const text = decimals === undefined
      ? formatNumber(number, this.digits, this.wholeNumbers)
      : String(clean(Number(number.toFixed(Math.min(20, Math.max(0, Math.round(decimals)))))));
    if (!this.unit) return text;
    // A sign such as ° or % follows the number at once; a word follows a space.
    return /^[a-z]/i.test(this.unit) ? `${text} ${this.unit}` : `${text}${this.unit}`;
  }

  parseValue(text) {
    return parseNumber(text, this.unit);
  }

  #fullText() {
    const value = optionalNumber(this.value);
    return value === undefined ? '' : String(value);
  }

  // The text: what is being typed while editing, the full value with focus, the formatted value otherwise.
  #show() {
    if (!this.#editing) {
      this.#markTyped(false);
      const focused = activeElementOf(this) === this.#input;
      const text = focused ? this.#fullText() : this.formatValue(this.value);
      const input = this.#input;
      if (input.value !== text) {
        // Replacing the text drops the selection. A field with all of its text
        // selected stays that way, so that typing replaces the number.
        const all = focused && input.value !== '' && input.selectionStart === 0 && input.selectionEnd === input.value.length;
        input.value = text;
        if (all) input.select();
      }
    }
    this.#say();
  }

  // The value the field says. Its text (`aria-valuetext`) is the text the field shows, so that reading the field
  // again says what is on the screen: the full number with the focus, the formatted one with its unit otherwise,
  // and the draft while one is typed. Its number (`aria-valuenow`) is the value; while a draft is typed, the
  // number the draft parses to, and none while it does not parse. An empty field says no value.
  #say() {
    const input = this.#input;
    const text = input.value;
    let number;
    if (this.#editing) number = this.parseValue(text);
    else if (!(this.optional && optionalNumber(this.value) === undefined)) number = optionalNumber(this.value) ?? 0;
    if (number === undefined) input.removeAttribute('aria-valuenow');
    else input.setAttribute('aria-valuenow', String(number));
    if (text === '') input.removeAttribute('aria-valuetext');
    else input.setAttribute('aria-valuetext', text);
  }

  // The mark of text that is not a number. A mark a host set (a form that refused the value) is left alone.
  #markTyped(invalid) {
    if (invalid === this.#typedInvalid) return;
    this.#typedInvalid = invalid;
    if (invalid) this.#input.setAttribute('aria-invalid', 'true');
    else this.#input.removeAttribute('aria-invalid');
  }

  #draft(value) {
    this.dispatchEvent(new CustomEvent('helios-draft', { detail: { value } }));
  }

  #commitText() {
    if (!this.#editing) return;
    this.#editing = false;
    const parsed = this.parseValue(this.#input.value);
    // An optional field that was cleared holds nothing.
    if (parsed === undefined && this.optional && this.#input.value.trim() === '') this.commit(null);
    // Text that is not a number restores the stored value and dispatches nothing.
    else if (parsed === undefined) this.#draft(undefined);
    else this.commit(parsed);
  }

  #onKey(event) {
    if (event.key === 'Enter') {
      this.#commitText();
      this.#show();
      return;
    }
    if (event.key === 'Escape') {
      if (!this.#editing) return;
      // The first Escape cancels the edit; it does not also close the surface around the field.
      event.stopPropagation();
      event.preventDefault();
      this.#editing = false;
      this.#draft(undefined);
      this.#show();
      return;
    }
    let count = 0;
    if (event.key === 'ArrowUp') count = 1;
    else if (event.key === 'ArrowDown') count = -1;
    else if (event.key === 'PageUp') count = 10;
    else if (event.key === 'PageDown') count = -10;
    else return;
    event.preventDefault();
    if (this.blocked || this.readOnly || this.busy) return;
    const typed = this.#editing ? this.parseValue(this.#input.value) : undefined;
    // An empty optional field starts from its least value.
    const base = typed ?? optionalNumber(this.value) ?? optionalNumber(this.min) ?? 0;
    let step = optionalNumber(this.step);
    if (step === undefined || step <= 0) step = this.wholeNumbers ? 1 : lastDigitStep(base, this.digits);
    if (event.shiftKey && Math.abs(count) === 1) step = this.wholeNumbers ? 1 : step / 10;
    this.#editing = false;
    this.commit(base + count * step);
    this.#show();
  }
}
