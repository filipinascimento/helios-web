import { HeliosControl } from './HeliosControl.js';
import { switchStyles } from './HeliosSwitch.styles.js';

/**
 * An on and off control.
 *
 * @public
 * @fires input - `{ value, key }` when the value changes
 * @fires change - `{ value, previous, key }` when the value is committed
 * @example
 * <helios-switch label="Show labels" value></helios-switch>
 * <helios-switch key="behaviors.appearance.shadedEnabled"></helios-switch>
 */
export class HeliosSwitch extends HeliosControl {
  static tag = 'helios-switch';

  static styles = [switchStyles];

  static properties = {
    value: { type: Boolean, default: false },
    defaultValue: { type: Boolean, attribute: 'default-value', reflect: false },
    /** Text shown beside the track while on. Empty shows none. */
    onLabel: { type: String, attribute: 'on-label', default: '' },
    /** Text shown beside the track while off. Empty shows none. */
    offLabel: { type: String, attribute: 'off-label', default: '' },
  };

  #text;
  #thumb;

  renderControl() {
    this.setAttribute('role', 'switch');
    this.#text = this.el('span', { class: 'helios-switch__text' });
    this.#thumb = this.el('span', { class: 'helios-switch__thumb' });
    const track = this.el('span', { class: 'helios-switch__track' }, this.#thumb);
    this.renderThumb(this.#thumb);
    this.append(track, this.#text);
  }

  connected() {
    this.listen(this, 'click', () => this.#toggle());
    this.listen(this, 'keydown', (event) => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      this.#toggle();
    });
  }

  updateControl() {
    this.setAttribute('aria-checked', String(Boolean(this.value)));
    this.#text.textContent = this.value ? this.onLabel : this.offLabel;
  }

  normalizeValue(value) {
    return Boolean(value);
  }

  /**
   * Fills the thumb. Override to put an icon inside it.
   * @param {HTMLElement} thumb
   */
  // eslint-disable-next-line no-unused-vars
  renderThumb(thumb) {}

  // A press on the label of a switch operates it, as with a native checkbox.
  labelPressed() {
    if (this.blocked) return;
    this.focus();
    this.#toggle();
  }

  #toggle() {
    this.commit(!this.value);
  }
}
