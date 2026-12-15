import { colorToHex, colorsEqual, readColor, writeColor } from './color.js';
import { HeliosControl } from './HeliosControl.js';
import { colorFieldStyles } from './HeliosColorField.styles.js';
import { HeliosNumberField } from './HeliosNumberField.js';

const BLACK = Object.freeze({ r: 0, g: 0, b: 0, a: 1, hasAlpha: false });

/**
 * A colour: a swatch that opens the platform's colour picker, and a field
 * for the opacity when the colour has one.
 *
 * The value keeps the form the store uses: hexadecimal text, or an array of
 * three or four numbers. An array is copied on every read and write.
 *
 * @public
 * @fires input - `{ value, key }` while the picker is open
 * @fires change - `{ value, previous, key }` when the picker closes
 * @example
 * <helios-color-field label="Background" value="#10151c"></helios-color-field>
 * <helios-color-field key="behaviors.appearance.background"></helios-color-field>
 */
export class HeliosColorField extends HeliosControl {
  static tag = 'helios-color-field';

  static styles = [colorFieldStyles];

  static properties = {
    /** The colour, in the form `format` names. As an attribute: hexadecimal text, or a JSON array. */
    value: { type: Object, attribute: 'value', default: '#000000' },
    /** `'hex'`, `'rgb01'` (numbers from 0 to 1) or `'rgb255'`. Empty: `'rgb01'` for an array value, `'hex'` otherwise. */
    format: { type: String, default: '' },
    /** Shows the opacity field. It is also shown when the value has an alpha component. */
    alpha: { type: Boolean, default: false },
    /** Shows no opacity field, whatever the value: the opacity is kept, and edited by a control of the host's. */
    hideAlpha: { type: Boolean, attribute: 'hide-alpha', default: false },
    /** Suggested colours, shown as chips after the swatch. */
    swatches: { type: Array, attribute: 'swatches', default: null },
  };

  #swatch;
  #color;
  #native;
  #alpha;
  #chips;

  renderControl() {
    this.#color = this.el('span', { class: 'helios-color-field__color' });
    this.#native = this.el('input', { class: 'helios-color-field__native', attrs: { type: 'color', tabindex: '-1', 'aria-hidden': 'true' } });
    this.#swatch = this.el('button', { class: 'helios-color-field__swatch', attrs: { type: 'button', id: this.uid('swatch') } }, this.#color, this.#native);
    this.#alpha = this.el(HeliosNumberField, { embedded: true, min: 0, max: 1, step: 0.01 });
    this.#alpha.classList.add('helios-color-field__alpha');
    this.#chips = this.el('span', { class: 'helios-color-field__swatches' });
    this.append(this.#swatch, this.#alpha, this.#chips);
  }

  connected() {
    this.listen(this.#swatch, 'click', (event) => {
      if (event.target === this.#native) return;
      if (!this.blocked && !this.readOnly && !this.busy) this.openPicker();
    });
    this.listen(this.#native, 'input', (event) => {
      event.stopPropagation();
      this.commit(this.fromHex(this.#native.value, this.#current().a), { final: false });
    });
    this.listen(this.#native, 'change', (event) => {
      event.stopPropagation();
      this.commit(this.fromHex(this.#native.value, this.#current().a));
    });
    this.listen(this.#native, 'click', (event) => event.stopPropagation());
    this.listen(this.#alpha, 'helios-commit', (event) => {
      this.commit(this.fromHex(this.toHex(this.value), event.detail.value), { final: event.detail.final });
      this.requestUpdate('parts');
    });
    for (const type of ['input', 'change', 'helios-error']) this.listen(this.#alpha, type, (event) => event.stopPropagation());
    this.listen(this.#chips, 'click', (event) => {
      const chip = event.target.closest?.('.helios-color-field__chip');
      if (!chip) return;
      const picked = readColor(this.#swatchList()[Number(chip.dataset.index)], this.effectiveFormat);
      if (picked) this.commit(this.#write({ ...picked, a: picked.hasAlpha ? picked.a : this.#current().a }));
    });
  }

  get focusTarget() {
    return this.#swatch ?? this;
  }

  /** The swatch is named with the colour; the control sets the name itself. */
  get nameTarget() {
    return null;
  }

  /** The swatch, the first part, carries the description; the opacity field after it does not repeat it. @returns {HTMLElement | null} */
  get descriptionTarget() {
    return this.#swatch ?? null;
  }

  /** The form the value is kept in. @returns {import('./color.js').ColorFormat} */
  get effectiveFormat() {
    if (this.format === 'hex' || this.format === 'rgb01' || this.format === 'rgb255') return this.format;
    return typeof this.value === 'string' ? 'hex' : 'rgb01';
  }

  /** Whether the value carries an opacity. @returns {boolean} */
  get hasAlpha() {
    return this.alpha || Boolean(readColor(this.value, this.effectiveFormat)?.hasAlpha);
  }

  updateControl(changed) {
    const color = this.#current();
    const hex = this.toHex(this.value);
    const blocked = this.blocked;
    const label = this.accessibleLabel;
    this.#color.style.setProperty('--h-color', `rgb(${Math.round(color.r * 255)} ${Math.round(color.g * 255)} ${Math.round(color.b * 255)} / ${color.a})`);
    this.#swatch.toggleAttribute('data-translucent', color.a < 1);
    this.#swatch.disabled = blocked;
    // The name is "{label}, {hex}" (03, section 13). A row's label names the swatch, and the swatch adds its colour.
    if (this.labelledBy) {
      this.#swatch.setAttribute('aria-labelledby', `${this.labelledBy} ${this.#swatch.id}`);
      this.#swatch.setAttribute('aria-label', hex);
    } else {
      this.#swatch.removeAttribute('aria-labelledby');
      this.#swatch.setAttribute('aria-label', label ? this.t('color.name', { label, value: hex }) : hex);
    }
    if (this.#native.value !== hex) this.#native.value = hex;
    this.#native.disabled = blocked;
    const withAlpha = this.hasAlpha;
    this.#alpha.hidden = !withAlpha || this.hideAlpha;
    Object.assign(this.#alpha, {
      value: color.a,
      disabled: blocked,
      readOnly: this.readOnly,
      busy: this.busy,
      label: label ? this.t('color.opacity', { label }) : this.t('color.opacity', { label: hex }),
    });
    if (changed.has('swatches') || changed.has('format')) this.#renderChips();
  }

  normalizeValue(value) {
    const format = this.effectiveFormatFor(value);
    const color = readColor(value, format) ?? readColor(this.defaultValue, format) ?? BLACK;
    return writeColor(color, format, this.alpha || color.hasAlpha);
  }

  valuesEqual(a, b) {
    return colorsEqual(a, b, this.effectiveFormat);
  }

  formatValue(value) {
    return this.toHex(value);
  }

  /**
   * The form a given value is kept in: `format`, or the form of the value itself.
   * @protected
   * @param {unknown} value
   * @returns {import('./color.js').ColorFormat}
   */
  effectiveFormatFor(value) {
    if (this.format === 'hex' || this.format === 'rgb01' || this.format === 'rgb255') return this.format;
    return typeof value === 'string' ? 'hex' : 'rgb01';
  }

  /**
   * Opens the colour picker. The default opens the platform's own. Override
   * for a custom picker.
   * @protected
   */
  openPicker() {
    const native = this.#native;
    if (typeof native.showPicker === 'function') {
      try {
        native.showPicker();
        return;
      } catch { /* not allowed here: fall through to a click */ }
    }
    native.click();
  }

  /**
   * The `#rrggbb` text of a value, without its opacity.
   * @param {unknown} value
   * @returns {string}
   */
  toHex(value) {
    return colorToHex(readColor(value, this.effectiveFormatFor(value)) ?? BLACK);
  }

  /**
   * A value in the control's form, from `#rrggbb` text and an opacity.
   * @param {string} text
   * @param {number} [alpha=1]
   * @returns {string | number[]}
   */
  fromHex(text, alpha = 1) {
    const color = readColor(text, 'hex') ?? BLACK;
    return this.#write({ ...color, a: alpha });
  }

  #current() {
    return readColor(this.value, this.effectiveFormat) ?? BLACK;
  }

  #write(color) {
    return writeColor(color, this.effectiveFormat, this.hasAlpha);
  }

  #swatchList() {
    return Array.isArray(this.swatches) ? this.swatches : [];
  }

  #renderChips() {
    const format = this.effectiveFormat;
    const chips = this.#swatchList().map((value, index) => {
      const color = readColor(value, format);
      if (!color) return null;
      const hex = colorToHex(color);
      const chip = this.el('button', { class: 'helios-color-field__chip', attrs: { type: 'button', 'aria-label': hex }, dataset: { index: String(index) } });
      chip.style.setProperty('--h-color', hex);
      return chip;
    }).filter(Boolean);
    this.#chips.replaceChildren(...chips);
  }
}
